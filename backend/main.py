import os
import re
import sys
import json
import time
import shutil
import asyncio
import datetime
import tempfile
import contextlib
from contextlib import asynccontextmanager
import numpy as np
import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
import sherpa_onnx
from opencc import OpenCC

# 防止 Windows 主控台或輸出重導向至 cp950 檔案時，印出日韓字元造成 UnicodeEncodeError
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(errors="replace")
    except Exception:
        pass
if hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(errors="replace")
    except Exception:
        pass

# 初始化簡繁體轉換器
cc_s2t = OpenCC('s2t')
cc_t2s = OpenCC('t2s')

# Paths
if getattr(sys, 'frozen', False):
    # 打包後的執行檔路徑（LiveCaptionServer.exe 所在的目錄）
    BASE_DIR = os.path.dirname(sys.executable)
else:
    # 開發模式下的 Python 檔案路徑
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

VAD_MODEL_PATH = os.path.join(BASE_DIR, "silero_vad.onnx")

# Find SenseVoice directory
SENSE_VOICE_DIR = os.path.join(BASE_DIR, "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17")
SENSE_VOICE_MODEL = os.path.join(SENSE_VOICE_DIR, "model.int8.onnx")
SENSE_VOICE_TOKENS = os.path.join(SENSE_VOICE_DIR, "tokens.txt")

# Global ASR model & lifecycle state
asr_recognizer = None
model_load_error = None
model_init_lock = None
active_connections = 0
last_active_time = None


def resolve_ascii_path(path: str, cache_name: str = None) -> str:
    """
    在 Windows 上若模型或 tokens.txt 路徑包含中文等非 ASCII 字元，
    優先嘗試轉換為 8.3 短路徑，或將小型檔案（如 tokens.txt）複製至純 ASCII 暫存目錄，
    以避免 sherpa-onnx C++ 底層出現 invalid unordered_map 錯誤（FAQ 14）。
    """
    if path.isascii():
        return path

    if sys.platform == "win32":
        try:
            import ctypes
            buf = ctypes.create_unicode_buffer(1024)
            length = ctypes.windll.kernel32.GetShortPathNameW(path, buf, len(buf))
            if 0 < length < len(buf) and buf.value.isascii():
                return buf.value
        except Exception:
            pass

    if cache_name and os.path.exists(path):
        temp_base = tempfile.gettempdir()
        if temp_base.isascii():
            try:
                cache_dir = os.path.join(temp_base, "studio0808_livecaption_cache")
                os.makedirs(cache_dir, exist_ok=True)
                cached_path = os.path.join(cache_dir, cache_name)
                if (
                    not os.path.exists(cached_path)
                    or os.path.getsize(cached_path) != os.path.getsize(path)
                ):
                    shutil.copy2(path, cached_path)
                print(f"[路徑兼容] 偵測到非英文路徑，已自動將 {cache_name} 映射至 ASCII 暫存路徑：{cached_path}")
                return cached_path
            except Exception as copy_err:
                print(f"[警告] 建立 {cache_name} 暫存副本失敗：{copy_err}")

    print(
        f"[警告] 偵測到路徑含非英文字元：{path}\n"
        "       若辨識時出現錯誤，請將程式移至純英文路徑（例如 C:\\LiveCaption），詳見線上說明書 FAQ 14。"
    )
    return path


def resolve_transcripts_dir() -> str:
    """
    解析可寫入的逐字稿存檔目錄：
    - 打包版預設存放於 LiveCaptionServer/transcripts
    - 開發版預設存放於專案根目錄 transcripts
    - 若無寫入權限（例如 Program Files），自動改存至 ~/Documents/LiveCaption/transcripts
    """
    if getattr(sys, 'frozen', False):
        primary_dir = os.path.join(BASE_DIR, "transcripts")
    else:
        primary_dir = os.path.join(os.path.dirname(BASE_DIR), "transcripts")

    try:
        os.makedirs(primary_dir, exist_ok=True)
        probe_path = os.path.join(primary_dir, ".write_test")
        with open(probe_path, "w", encoding="utf-8") as f:
            f.write("")
        os.remove(probe_path)
        return primary_dir
    except Exception:
        fallback_dir = os.path.join(os.path.expanduser("~"), "Documents", "LiveCaption", "transcripts")
        try:
            os.makedirs(fallback_dir, exist_ok=True)
            return fallback_dir
        except Exception:
            return primary_dir


def create_vad(min_silence: float = 0.5, max_speech: float = 6.0):
    vad_model = resolve_ascii_path(VAD_MODEL_PATH)
    vad_config = sherpa_onnx.VadModelConfig(
        silero_vad=sherpa_onnx.SileroVadModelConfig(
            model=vad_model,
            threshold=0.4,
            min_silence_duration=min_silence,
            min_speech_duration=0.15,
            max_speech_duration=max_speech,
        ),
        sample_rate=16000,
    )
    return sherpa_onnx.VoiceActivityDetector(vad_config, buffer_size_in_seconds=30)


def decode_audio_sync(samples) -> str:
    if asr_recognizer is None:
        return ""
    stream = asr_recognizer.create_stream()
    stream.accept_waveform(16000, samples)
    asr_recognizer.decode_stream(stream)
    return stream.result.text


def init_models():
    global asr_recognizer, model_load_error
    if asr_recognizer is not None:
        return

    if not os.path.exists(VAD_MODEL_PATH):
        model_load_error = f"找不到 VAD 模型 ({VAD_MODEL_PATH})，請先執行 download_models.py"
        raise FileNotFoundError(model_load_error)
    if not os.path.exists(SENSE_VOICE_MODEL):
        model_load_error = f"找不到 SenseVoice 模型 ({SENSE_VOICE_MODEL})，請先執行 download_models.py"
        raise FileNotFoundError(model_load_error)
    if not os.path.exists(SENSE_VOICE_TOKENS):
        model_load_error = f"找不到 SenseVoice 詞表 ({SENSE_VOICE_TOKENS})，請先執行 download_models.py"
        raise FileNotFoundError(model_load_error)

    model_path = resolve_ascii_path(SENSE_VOICE_MODEL)
    tokens_path = resolve_ascii_path(SENSE_VOICE_TOKENS, cache_name="sensevoice_tokens.txt")

    print("正在初始化 SenseVoice ASR 模型...")
    recognizer = sherpa_onnx.OfflineRecognizer.from_sense_voice(
        model=model_path,
        tokens=tokens_path,
        num_threads=4,
        use_itn=True,
    )

    # 啟動自我測試：解碼 0.5 秒靜音，讓中文路徑等「假載入成功」在啟動時立即現形
    try:
        test_stream = recognizer.create_stream()
        test_stream.accept_waveform(16000, np.zeros(8000, dtype=np.float32))
        recognizer.decode_stream(test_stream)
    except Exception as test_err:
        err_msg = (
            f"SenseVoice 啟動自檢失敗：{test_err}。"
            "若程式資料夾路徑含中文或特殊字元，請移至純英文路徑（如 C:\\LiveCaption），詳見 FAQ 14。"
        )
        model_load_error = err_msg
        raise RuntimeError(err_msg) from test_err

    asr_recognizer = recognizer
    model_load_error = None
    print("所有離線 AI 模型載入並通過啟動自檢！")


async def ensure_models_loaded():
    global model_init_lock
    if asr_recognizer is not None:
        return
    if model_init_lock is None:
        model_init_lock = asyncio.Lock()
    async with model_init_lock:
        if asr_recognizer is None:
            await asyncio.to_thread(init_models)


async def monitor_idle_timeout():
    global asr_recognizer, active_connections, last_active_time
    import gc
    # 閒置超時時間設定為 10 分鐘 (600 秒)
    IDLE_TIMEOUT = 600

    while True:
        await asyncio.sleep(30)  # 每 30 秒檢查一次
        if active_connections == 0 and last_active_time is not None:
            elapsed = time.time() - last_active_time
            if elapsed >= IDLE_TIMEOUT and asr_recognizer is not None:
                print(f"後端閒置已達 {IDLE_TIMEOUT // 60} 分鐘，開始主動釋放 AI 模型資源...")
                asr_recognizer = None
                gc.collect()
                print("後端 AI 模型資源釋放完成！")


@asynccontextmanager
async def lifespan(app: FastAPI):
    global model_load_error
    app.state.http = httpx.AsyncClient(
        limits=httpx.Limits(max_keepalive_connections=6, max_connections=10)
    )
    app.state.transcripts_dir = resolve_transcripts_dir()
    print(f"逐字稿存檔目錄：{app.state.transcripts_dir}")

    try:
        await ensure_models_loaded()
    except Exception as e:
        model_load_error = str(e)
        print(f"啟動初始化失敗: {e}")

    idle_task = asyncio.create_task(monitor_idle_timeout())
    try:
        yield
    finally:
        idle_task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await idle_task
        await app.state.http.aclose()


app = FastAPI(
    title="Studio0808_LiveCaption Backend",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
    lifespan=lifespan,
)


def clean_sense_voice_text(text: str) -> str:
    # 移除 SenseVoice 的特有標籤，例如 <|zh|>, <|NEUTRAL|>, <|speech|> 等
    cleaned = re.sub(r'<\|.*?\|>', '', text)
    # 清理多餘空白
    return cleaned.strip()


OLLAMA_TIMEOUT = httpx.Timeout(connect=0.5, read=15.0, write=5.0, pool=1.0)
CLOUD_TIMEOUT = httpx.Timeout(connect=1.5, read=4.0, write=3.0, pool=1.0)


def is_valid_http_url(url: str) -> bool:
    return isinstance(url, str) and url.startswith(("http://", "https://"))


def normalize_source_lang(lang: str) -> str:
    if not isinstance(lang, str):
        return "auto"
    lang = lang.strip()
    if lang in ("zh-TW", "zh-CN", "zh"):
        return "zh"
    if lang in ("yue", "en", "ja", "ko"):
        return lang
    return "auto"


def to_google_source_lang(lang: str) -> str:
    if lang == "zh":
        return "zh-CN"
    if lang == "yue":
        return "zh-TW"
    if lang in ("en", "ja", "ko"):
        return lang
    return "auto"


LANG_MAP = {
    "zh-TW": "繁體中文 (Traditional Chinese)",
    "zh-CN": "簡體中文 (Simplified Chinese)",
    "en": "英文 (English)",
    "ja": "日文 (Japanese)",
    "ko": "韓文 (Korean)",
    "es": "西班牙文 (Spanish)",
    "fr": "法文 (French)",
    "de": "德文 (German)",
    "ru": "俄文 (Russian)",
}


async def translate_text(
    text: str,
    target_lang: str,
    ollama_url: str,
    model_name: str,
    deepseek_key: str = None,
    conn_state: dict = None,
    http_client: httpx.AsyncClient = None,
    strict_offline: bool = False,
    source_lang_hint: str = "auto",
) -> tuple[str, str, str]:
    """
    三軌翻譯引擎：支援線上 DeepSeek API、本機 Ollama、以及免費的 Google Translate API (終極備用)。
    回傳 (translated_text, engine_used, warning_message)。
    若 strict_offline=True，僅允許本機 Ollama，絕對不發送任何文字至 DeepSeek 或 Google。
    """
    if conn_state is None:
        conn_state = {"ollama_online": True, "deepseek_disabled": False}

    target_name = LANG_MAP.get(target_lang, "繁體中文")
    ds_key_clean = deepseek_key.strip() if isinstance(deepseek_key, str) else ""
    warnings = []

    owns_client = http_client is None
    client = httpx.AsyncClient() if owns_client else http_client

    try:
        # 1. 優先嘗試 DeepSeek API (僅非嚴格離線模式且有金鑰)
        if not strict_offline and len(ds_key_clean) > 10 and not conn_state.get("deepseek_disabled", False):
            try:
                response = await client.post(
                    "https://api.deepseek.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {ds_key_clean}",
                        "Content-Type": "application/json"
                    },
                    json={
                        # 舊模型代號 deepseek-chat 已於 2026-07-24 停用，改用 V4-Flash
                        "model": "deepseek-v4-flash",
                        "messages": [
                            {"role": "system", "content": f"你是一個專業的影片字幕即時翻譯官。請將輸入的影片語音字幕，翻譯成簡短流暢的{target_name}。請只輸出翻譯後的文字，不要包含任何解釋、引言或額外標記，保持字數與原句差不多。"},
                            {"role": "user", "content": text}
                        ],
                        "temperature": 0.3
                    },
                    timeout=CLOUD_TIMEOUT,
                )
                if response.status_code == 200:
                    res_json = response.json()
                    translated = res_json["choices"][0]["message"]["content"].strip()
                    if translated:
                        return translated, "deepseek", ""
                    print("DeepSeek 回傳空白內容，改用備援翻譯引擎。")
                    warnings.append("DeepSeek 回傳空白")
                else:
                    err_preview = response.text[:200].replace("\n", " ")
                    print(f"DeepSeek 翻譯失敗 (HTTP {response.status_code}): {err_preview}")
                    if response.status_code in (401, 402):
                        print("偵測到 DeepSeek 金鑰無效或餘額不足，本工作階段將暫停呼叫 DeepSeek，改用備援翻譯。")
                        conn_state["deepseek_disabled"] = True
                        warnings.append(f"DeepSeek 錯誤 (HTTP {response.status_code}，請檢查金鑰/餘額)")
                    else:
                        warnings.append(f"DeepSeek 失敗 (HTTP {response.status_code})")
            except Exception as e:
                print(f"DeepSeek 翻譯失敗: {e}")
                warnings.append("DeepSeek 連線逾時或失敗")

        # 2. 本機離線 Ollama 翻譯
        if is_valid_http_url(ollama_url) and conn_state.get("ollama_online", True):
            try:
                prompt = (
                    f"你是一個專業的影片字幕即時翻譯官。請將輸入的影片語音字幕，翻譯成簡短流暢的{target_name}。請只輸出翻譯後的文字，不要包含任何解釋、引言或額外標記。\n\n"
                    f"原文字幕：{text}\n"
                    f"翻譯結果："
                )
                response = await client.post(
                    f"{ollama_url}/api/generate",
                    json={
                        "model": model_name,
                        "prompt": prompt,
                        "stream": False,
                        "options": {
                            "temperature": 0.3,
                            "num_predict": 100
                        }
                    },
                    timeout=OLLAMA_TIMEOUT,
                )
                if response.status_code == 200:
                    res_json = response.json()
                    translated = res_json.get("response", "").strip()
                    if translated:
                        return translated, "ollama", "；".join(warnings)
                    print("本機 Ollama 回傳空白內容，改用備援翻譯引擎。")
                    warnings.append("Ollama 回傳空白")
                else:
                    err_preview = response.text[:200].replace("\n", " ")
                    print(f"本機 Ollama 翻譯失敗 (HTTP {response.status_code}): {err_preview}")
                    warnings.append(f"Ollama 錯誤 (HTTP {response.status_code})")
            except httpx.ConnectError:
                print("偵測到本機 Ollama 未啟動或無法連線，本工作階段後續將自動跳過 Ollama，避免連線延遲。")
                conn_state["ollama_online"] = False
                warnings.append("本機 Ollama 未啟動")
            except httpx.ReadTimeout:
                print("本機 Ollama 回應逾時（可能正在冷啟動載入模型），本句暫時改用備援翻譯，不會停用 Ollama。")
                warnings.append("Ollama 回應逾時（冷啟動中）")
            except Exception as e:
                print(f"本機 Ollama 翻譯異常: {e}")
                warnings.append("Ollama 翻譯異常")
        elif strict_offline:
            warnings.append("本機 Ollama 未啟動或網址無效")

        # 嚴格離線模式：絕不呼叫雲端 Google Translate
        if strict_offline:
            warn_msg = "嚴格離線模式：" + ("；".join(warnings) if warnings else "本機 Ollama 無法使用")
            return f"[本機翻譯失敗] {text}", "offline_failed", warn_msg

        # 3. 終極備用：免費 Google Translate Web API (免 Key、免配置、即開即用)
        try:
            url = "https://translate.googleapis.com/translate_a/single"
            params = {
                "client": "gtx",
                "sl": to_google_source_lang(source_lang_hint),
                "tl": target_lang,
                "dt": "t",
                "q": text
            }
            response = await client.get(url, params=params, timeout=CLOUD_TIMEOUT)
            if response.status_code == 200:
                res_json = response.json()
                translated = "".join([part[0] for part in res_json[0] if part[0]]).strip()
                if translated:
                    return translated, "google", "；".join(warnings)
            else:
                print(f"Google 翻譯失敗 (HTTP {response.status_code})")
                warnings.append(f"Google 翻譯失敗 (HTTP {response.status_code})")
        except Exception as e:
            print(f"Google 翻譯失敗: {e}")
            warnings.append("Google 翻譯連線失敗")

        return f"[未翻譯] {text}", "failed", "；".join(warnings)
    finally:
        if owns_client:
            await client.aclose()


@app.websocket("/stream")
async def websocket_endpoint(websocket: WebSocket):
    global active_connections, asr_recognizer, last_active_time

    # 安全檢查：只允許來自 Chrome 擴充功能的連線，防止惡意網站 CSWSH / SSRF
    origin = websocket.headers.get("origin", "")
    if not origin.startswith("chrome-extension://"):
        print(f"[安全攔截] 拒絕非擴充功能來源的 WebSocket 連線: Origin='{origin}'")
        await websocket.close(code=1008)
        return

    await websocket.accept()
    active_connections += 1
    print(f"WebSocket 客戶端已連線。當前連線數: {active_connections}")

    sender_task = None

    try:
        # 確保模型已載入（於背景執行緒載入，避免阻塞其他連線）
        if asr_recognizer is None:
            print("檢測到模型尚未載入或已釋放，正在重新載入模型...")
            try:
                await ensure_models_loaded()
            except Exception as load_err:
                err_text = str(load_err)
                print(f"模型載入失敗，終止連線：{err_text}")
                with contextlib.suppress(Exception):
                    await websocket.send_json({
                        "event": "error",
                        "code": "model_load_failed",
                        "message": err_text,
                    })
                await websocket.close(code=1011)
                return

        # 建立連線專用的獨立 VAD 實例以避免不同連線互相干擾
        cur_min_silence = 0.5
        cur_max_speech = 6.0
        local_vad = create_vad(cur_min_silence, cur_max_speech)
        samples_offset = 0
        vad_samples_fed = 0

        # 設定選項 (每條連線獨立追蹤狀態)
        ollama_url = "http://localhost:11434"
        model_name = "qwen2.5:3b-instruct"
        deepseek_key = None
        source_lang = "auto"
        target_lang = "none"
        strict_offline = False
        save_transcript = True
        conn_state = {"ollama_online": True, "deepseek_disabled": False}

        # 逐字稿採延遲建檔（有第一句辨識結果且啟用儲存時才建立，避免產生空檔案）
        transcripts_dir = getattr(app.state, "transcripts_dir", None) or resolve_transcripts_dir()
        transcript_file_path = None
        last_sent_status = None

        def append_transcript_line(raw_text: str, translated_text: str, start_time: float, tgt_lang: str):
            nonlocal transcript_file_path
            try:
                if transcript_file_path is None:
                    os.makedirs(transcripts_dir, exist_ok=True)
                    now_str = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
                    transcript_file_path = os.path.join(transcripts_dir, f"transcript_{now_str}.md")
                    with open(transcript_file_path, "w", encoding="utf-8") as f:
                        f.write("# LiveCaption 語音辨識與翻譯會議紀錄\n\n")
                        f.write(f"*   **開始時間**：{datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')}\n")
                        f.write(f"*   **存檔路徑**：{transcript_file_path}\n")
                        f.write("---\n\n")
                    print(f"已建立本次會議/影片紀錄存檔：{transcript_file_path}")

                abs_time = datetime.datetime.now().strftime("%H:%M:%S")
                m, s = divmod(int(start_time), 60)
                h, m = divmod(m, 60)
                rel_time = f"{h:02d}:{m:02d}:{s:02d}"

                with open(transcript_file_path, "a", encoding="utf-8") as f:
                    f.write(f"### 🕒 [{abs_time} | 影片 {rel_time}]\n")
                    f.write(f"*   **原文**：{raw_text}\n")
                    if tgt_lang != "none" and translated_text != raw_text:
                        target_label = LANG_MAP.get(tgt_lang, tgt_lang)
                        f.write(f"*   **{target_label}**：{translated_text}\n")
                    f.write("\n")
            except Exception as file_err:
                print(f"寫入紀錄檔失敗: {file_err}")

        # 非阻塞翻譯與推播佇列：確保翻譯等待期間不會阻塞音訊接收迴圈
        segment_queue: asyncio.Queue = asyncio.Queue(maxsize=16)

        async def segment_worker():
            nonlocal last_sent_status
            http_client = getattr(app.state, "http", None)
            while True:
                item = await segment_queue.get()
                try:
                    raw_text = item["raw_text"]
                    full_asr_text = item["full_asr_text"]
                    start_time = item["start_time"]
                    duration = item["duration"]
                    cfg_target_lang = item["target_lang"]
                    cfg_source_lang = item["source_lang"]
                    cfg_ollama_url = item["ollama_url"]
                    cfg_model_name = item["model_name"]
                    cfg_deepseek_key = item["deepseek_key"]
                    cfg_strict_offline = item["strict_offline"]
                    cfg_save_transcript = item["save_transcript"]

                    # 偵測 ASR 識別語音標籤
                    recognized_lang = "auto"
                    if "<|zh|>" in full_asr_text:
                        recognized_lang = "zh"
                    elif "<|yue|>" in full_asr_text:
                        recognized_lang = "yue"
                    elif "<|en|>" in full_asr_text:
                        recognized_lang = "en"
                    elif "<|ja|>" in full_asr_text:
                        recognized_lang = "ja"
                    elif "<|ko|>" in full_asr_text:
                        recognized_lang = "ko"

                    # 若使用者明確指定來源語言，優先以指定語種作為提示與路由依據
                    effective_source = cfg_source_lang if cfg_source_lang != "auto" else recognized_lang
                    is_chinese_source = effective_source in ("zh", "yue") or recognized_lang in ("zh", "yue")

                    engine_used = "none"
                    warning_msg = ""

                    # 判定是否需要翻譯
                    if cfg_target_lang == "none":
                        translated_text = raw_text
                        engine_used = "none"
                        print(f"ASR 識別 [{start_time:.2f}s] (僅顯示原文): {raw_text}")
                    elif cfg_target_lang == effective_source:
                        translated_text = raw_text
                        engine_used = "none"
                        print(f"ASR 識別 [{start_time:.2f}s] (來源與目標一致 '{cfg_target_lang}'，跳過翻譯): {raw_text}")
                    elif is_chinese_source and cfg_target_lang in ("zh-TW", "zh-CN"):
                        if cfg_target_lang == "zh-TW":
                            translated_text = cc_s2t.convert(raw_text)
                            raw_text = translated_text
                        else:
                            translated_text = cc_t2s.convert(raw_text)
                            raw_text = translated_text
                        engine_used = "opencc"
                        print(f"ASR 識別 [{start_time:.2f}s] (中文本地 CC 轉換): {translated_text}")
                    else:
                        print(f"ASR 識別 [{start_time:.2f}s] (目標語言 '{cfg_target_lang}'): {raw_text}")
                        translated_text, engine_used, warning_msg = await translate_text(
                            raw_text,
                            cfg_target_lang,
                            cfg_ollama_url,
                            cfg_model_name,
                            cfg_deepseek_key,
                            conn_state=conn_state,
                            http_client=http_client,
                            strict_offline=cfg_strict_offline,
                            source_lang_hint=effective_source,
                        )
                        print(f"翻譯結果 [{engine_used}]: {translated_text}")

                    await websocket.send_json({
                        "event": "subtitle",
                        "text_raw": raw_text,
                        "text_zh": translated_text,
                        "start": start_time,
                        "duration": duration,
                        "engine": engine_used,
                    })

                    status_tuple = (engine_used, warning_msg)
                    if status_tuple != last_sent_status:
                        last_sent_status = status_tuple
                        await websocket.send_json({
                            "event": "status",
                            "engine": engine_used,
                            "warning": warning_msg,
                        })

                    if cfg_save_transcript:
                        append_transcript_line(raw_text, translated_text, start_time, cfg_target_lang)
                except asyncio.CancelledError:
                    raise
                except Exception as worker_err:
                    print(f"處理或送出字幕段落失敗: {worker_err}")
                finally:
                    segment_queue.task_done()

        sender_task = asyncio.create_task(segment_worker())

        while True:
            # 接收前端發送的封包
            message = await websocket.receive()

            # 正確處理正常斷線封包，避免再次呼叫 receive() 引發 RuntimeError
            if message.get("type") == "websocket.disconnect":
                print("WebSocket 客戶端已正常中斷連線。")
                break

            # 如果收到的是文字設定訊息
            if message.get("text") is not None:
                try:
                    config_data = json.loads(message["text"])
                    if config_data.get("event") == "config":
                        new_ollama_url = config_data.get("ollama_url", ollama_url)
                        new_ollama_url = new_ollama_url.strip().rstrip("/") if isinstance(new_ollama_url, str) else ""
                        if new_ollama_url and not is_valid_http_url(new_ollama_url):
                            print(f"[警告] 略過無效的 Ollama URL（必須為 http:// 或 https://）：{new_ollama_url}")
                            new_ollama_url = ollama_url

                        new_model_name = config_data.get("model_name", model_name)
                        new_deepseek_key = config_data.get("deepseek_key", deepseek_key)
                        source_lang = normalize_source_lang(config_data.get("source_lang", source_lang))
                        target_lang = config_data.get("target_lang", target_lang)
                        strict_offline = bool(config_data.get("strict_offline", strict_offline))
                        save_transcript = bool(config_data.get("save_transcript", save_transcript))

                        # 只有當 Ollama 網址、模型或離線模式變更時，才重設本連線的 Ollama 在線狀態
                        if new_ollama_url != ollama_url or new_model_name != model_name:
                            conn_state["ollama_online"] = True
                        ollama_url = new_ollama_url
                        model_name = new_model_name

                        # 只有當 DeepSeek 金鑰變更時，才重新啟用 DeepSeek 嘗試
                        if new_deepseek_key != deepseek_key:
                            conn_state["deepseek_disabled"] = False
                        deepseek_key = new_deepseek_key

                        # 只有當 VAD 參數真的改變時才重建 VAD，避免拖動其他設定時丟失正在累積的語音
                        min_silence = float(config_data.get("min_silence", cur_min_silence))
                        max_speech = float(config_data.get("max_speech", cur_max_speech))
                        if (min_silence, max_speech) != (cur_min_silence, cur_max_speech):
                            samples_offset += vad_samples_fed
                            vad_samples_fed = 0
                            cur_min_silence = min_silence
                            cur_max_speech = max_speech
                            local_vad = create_vad(cur_min_silence, cur_max_speech)
                            print(f"已動態更新 VAD 設定: min_silence={cur_min_silence}s, max_speech={cur_max_speech}s")

                        ds_key_clean = deepseek_key.strip() if isinstance(deepseek_key, str) else ""
                        ds_status = f"已啟用 (sk-...{ds_key_clean[-4:]})" if len(ds_key_clean) > 10 else "未配置 (走本地/備用)"
                        print(
                            f"已更新後端設定: DeepSeek={ds_status}, Ollama={ollama_url}, Model={model_name}, "
                            f"SourceLang={source_lang}, TargetLang={target_lang}, StrictOffline={strict_offline}, "
                            f"SaveTranscript={save_transcript}"
                        )
                except Exception as e:
                    print(f"解析設定訊息或更新 VAD 失敗: {e}")
                continue

            # 如果收到的是二進位音訊數據
            if message.get("bytes"):
                audio_bytes = message["bytes"]

                # 轉成 16kHz float32 NumPy 陣列 (16-bit signed PCM)
                pcm_data = np.frombuffer(audio_bytes, dtype=np.int16).astype(np.float32) / 32768.0
                vad_samples_fed += len(pcm_data)

                # 餵給 VAD
                local_vad.accept_waveform(pcm_data)

                # 檢查是否有切分好的語音段落
                while not local_vad.empty():
                    speech_segment = local_vad.front
                    samples = list(speech_segment.samples)
                    # sherpa-onnx SpeechSegment.start 為樣本索引，除以 16000 轉換為秒數
                    start_time = (samples_offset + speech_segment.start) / 16000.0
                    local_vad.pop()

                    if len(samples) > 0 and asr_recognizer is not None:
                        # 將 CPU 密集的 ASR 解碼移出事件迴圈，避免阻塞 WebSocket 收發
                        full_asr_text = await asyncio.to_thread(decode_audio_sync, samples)
                        raw_text = clean_sense_voice_text(full_asr_text)

                        if raw_text:
                            payload = {
                                "raw_text": raw_text,
                                "full_asr_text": full_asr_text,
                                "start_time": start_time,
                                "duration": len(samples) / 16000.0,
                                "target_lang": target_lang,
                                "source_lang": source_lang,
                                "ollama_url": ollama_url,
                                "model_name": model_name,
                                "deepseek_key": deepseek_key,
                                "strict_offline": strict_offline,
                                "save_transcript": save_transcript,
                            }
                            if segment_queue.full():
                                with contextlib.suppress(asyncio.QueueEmpty):
                                    segment_queue.get_nowait()
                                    segment_queue.task_done()
                                print("[警告] 翻譯佇列已滿，已略過最舊待翻譯句子以維持低延遲。")
                            segment_queue.put_nowait(payload)

    except WebSocketDisconnect:
        print("WebSocket 客戶端已中斷連線。")
    except Exception as e:
        print(f"WebSocket 發生錯誤: {e}")
    finally:
        if sender_task is not None:
            sender_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await sender_task
        active_connections = max(0, active_connections - 1)
        last_active_time = time.time()
        print(f"WebSocket 客戶端已中斷連線。當前連線數: {active_connections}")


def resolve_port() -> int:
    import argparse
    parser = argparse.ArgumentParser(description="Studio0808 LiveCaption 後端伺服器")
    parser.add_argument(
        "--port", "-p",
        type=int,
        default=None,
        help="伺服器監聽的連接埠（預設 8000，亦可透過環境變數 LIVECAPTION_PORT 指定）",
    )
    args, _ = parser.parse_known_args()

    if args.port is not None:
        port = args.port
    else:
        env_port = os.environ.get("LIVECAPTION_PORT", "").strip()
        if env_port:
            try:
                port = int(env_port)
            except ValueError:
                print(f"[警告] 環境變數 LIVECAPTION_PORT='{env_port}' 格式無效，將改用預設 Port 8000。")
                port = 8000
        else:
            port = 8000

    if not (1 <= port <= 65535):
        print(f"[錯誤] 無效的 Port 編號：{port}，請指定 1~65535 之間的整數。")
        sys.exit(1)

    return port


def ensure_port_available(host: str, port: int):
    import socket
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((host, port))
        except OSError as e:
            print(f"\n[錯誤] 無法監聽 {host}:{port}（{e}）")
            print("可能原因與解決方式：")
            print(f"  1. Port {port} 可能已被 Windows (Hyper-V / WSL2 / Docker) 系統保留，或正被其他程式佔用。")
            print("  2. 您可以改用其他未被佔用的 Port 啟動，例如：")
            if getattr(sys, "frozen", False):
                print("       LiveCaptionServer.exe --port 8080")
            else:
                print("       python main.py --port 8080")
            print("     （或先設定環境變數 LIVECAPTION_PORT=8080 後再啟動）")
            print("  3. 啟動後，請在 Chrome 外掛面板的「後端連接埠 (Port)」填入相同的 Port（例如 8080）。\n")
            sys.exit(1)


if __name__ == "__main__":
    import uvicorn
    host = "127.0.0.1"
    port = resolve_port()
    ensure_port_available(host, port)
    print(f"正在啟動 LiveCaption 後端伺服器：http://{host}:{port}")
    uvicorn.run(app, host=host, port=port)
