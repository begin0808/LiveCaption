import os
import sys
import shutil
import tarfile
import urllib.request
import urllib.error

# Target directory
MODEL_DIR = os.path.dirname(os.path.abspath(__file__))

# Model download URLs
SENSE_VOICE_DIR_NAME = "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17"
SENSE_VOICE_URL = (
    f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{SENSE_VOICE_DIR_NAME}.tar.bz2"
)
VAD_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx"

MIN_VAD_BYTES = 100 * 1024  # silero_vad.onnx 約 600KB，低於 100KB 必為不完整殘檔


def remove_if_exists(path: str):
    try:
        if os.path.isdir(path):
            shutil.rmtree(path, ignore_errors=True)
        elif os.path.exists(path):
            os.remove(path)
    except OSError:
        pass


def download_file_atomic(url: str, dest_path: str):
    part_path = dest_path + ".part"
    remove_if_exists(part_path)
    print(f"正在下載: {url}")
    print(f"目標路徑: {dest_path}")

    req = urllib.request.Request(url, headers={"User-Agent": "Studio0808-LiveCaption/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            content_length_hdr = resp.headers.get("Content-Length")
            expected_size = int(content_length_hdr) if content_length_hdr and content_length_hdr.isdigit() else 0
            downloaded = 0
            chunk_size = 256 * 1024

            with open(part_path, "wb") as out:
                while True:
                    chunk = resp.read(chunk_size)
                    if not chunk:
                        break
                    out.write(chunk)
                    downloaded += len(chunk)
                    if expected_size > 0:
                        percent = min(100, (downloaded * 100) // expected_size)
                        print(
                            f"\r進度: {percent}% ({downloaded / (1024 * 1024):.1f}MB / {expected_size / (1024 * 1024):.1f}MB)",
                            end="",
                            flush=True,
                        )
                    else:
                        print(f"\r已下載: {downloaded / (1024 * 1024):.1f}MB", end="", flush=True)
        print()

        if expected_size > 0 and downloaded != expected_size:
            raise IOError(f"檔案大小不符（預期 {expected_size} bytes，實際僅下載 {downloaded} bytes），可能因網路中斷。")
        if downloaded == 0:
            raise IOError("下載到的檔案為空，請稍後重試。")

        os.replace(part_path, dest_path)
        print("下載與完整性檢查完成！")
    except (urllib.error.URLError, TimeoutError, OSError, IOError) as e:
        remove_if_exists(part_path)
        print(f"\n[錯誤] 下載失敗：{e}")
        print("建議排查方式：")
        print("  1. 請檢查網路連線，或確認能否存取 github.com。")
        print("  2. 不完整的暫存檔已自動清除，重新執行 python download_models.py 即可重試。")
        sys.exit(1)


def is_sense_voice_complete(dir_path: str) -> bool:
    return (
        os.path.isfile(os.path.join(dir_path, "model.int8.onnx"))
        and os.path.isfile(os.path.join(dir_path, "tokens.txt"))
    )


def extract_tar_atomic(archive_path: str, final_dir: str):
    tmp_extract_root = final_dir + ".extracting"
    remove_if_exists(tmp_extract_root)
    os.makedirs(tmp_extract_root, exist_ok=True)
    print("正在解壓縮 SenseVoice-Small (這可能需要一些時間)...")

    try:
        with tarfile.open(archive_path, "r:bz2") as tar:
            if sys.version_info >= (3, 12):
                tar.extractall(path=tmp_extract_root, filter="data")
            else:
                tar.extractall(path=tmp_extract_root)

        extracted_subdir = os.path.join(tmp_extract_root, SENSE_VOICE_DIR_NAME)
        if not is_sense_voice_complete(extracted_subdir):
            raise RuntimeError("解壓縮後缺少 model.int8.onnx 或 tokens.txt，壓縮檔可能已損壞。")

        remove_if_exists(final_dir)
        os.replace(extracted_subdir, final_dir)
        remove_if_exists(tmp_extract_root)
        print("解壓縮與檔案檢查完成！")
    except Exception as e:
        remove_if_exists(tmp_extract_root)
        remove_if_exists(archive_path)
        print(f"\n[錯誤] 解壓縮失敗：{e}")
        print("已自動清除損壞的壓縮檔與暫存目錄，請重新執行 python download_models.py 重新下載。")
        sys.exit(1)


def main():
    # 1. 下載並設定 Silero VAD
    vad_dest = os.path.join(MODEL_DIR, "silero_vad.onnx")
    if os.path.isfile(vad_dest) and os.path.getsize(vad_dest) >= MIN_VAD_BYTES:
        print("Silero VAD 已存在且完整，跳過。")
    else:
        if os.path.exists(vad_dest):
            print("偵測到不完整的 Silero VAD 殘檔，將重新下載...")
            remove_if_exists(vad_dest)
        print("--- 下載 Silero VAD ---")
        download_file_atomic(VAD_URL, vad_dest)

    # 2. 下載並解壓縮 SenseVoice-Small ONNX
    sense_voice_archive = os.path.join(MODEL_DIR, "sense_voice.tar.bz2")
    sense_voice_dir = os.path.join(MODEL_DIR, SENSE_VOICE_DIR_NAME)

    if is_sense_voice_complete(sense_voice_dir):
        print("SenseVoice-Small 資料夾已存在且完整，跳過。")
    else:
        if os.path.exists(sense_voice_dir):
            print("偵測到不完整的 SenseVoice-Small 資料夾，將清除並重新安裝...")
            remove_if_exists(sense_voice_dir)
        print("--- 下載 SenseVoice-Small ---")
        if not os.path.isfile(sense_voice_archive) or os.path.getsize(sense_voice_archive) == 0:
            remove_if_exists(sense_voice_archive)
            download_file_atomic(SENSE_VOICE_URL, sense_voice_archive)

        extract_tar_atomic(sense_voice_archive, sense_voice_dir)
        remove_if_exists(sense_voice_archive)
        print("已清除臨時壓縮檔。")

    print("\n所有模型均已下載、驗證且設定完成！")


if __name__ == "__main__":
    main()
