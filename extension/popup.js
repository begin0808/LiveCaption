// Elements
const toggleBtn = document.getElementById('toggle-btn');
const connectionStatus = document.getElementById('connection-status');
const captureStatus = document.getElementById('capture-status');
const ollamaUrlInput = document.getElementById('ollama-url');
const modelNameInput = document.getElementById('model-name');
const deepseekKeyInput = document.getElementById('deepseek-key');
const minSilenceInput = document.getElementById('min-silence');
const maxSpeechInput = document.getElementById('max-speech');
const uiLangInput = document.getElementById('ui-lang');
const sourceLangInput = document.getElementById('source-lang');
const targetLangInput = document.getElementById('target-lang');
const showBilingualInput = document.getElementById('show-bilingual');
const strictOfflineInput = document.getElementById('strict-offline');
const saveTranscriptInput = document.getElementById('save-transcript');
const engineStatusRow = document.getElementById('engine-status-row');
const engineStatus = document.getElementById('engine-status');
const backendWarning = document.getElementById('backend-warning');
const bgColorInput = document.getElementById('bg-color');
const textColorInput = document.getElementById('text-color');
const fontSizeInput = document.getElementById('font-size');
const historyLinesInput = document.getElementById('history-lines');
const backendPortInput = document.getElementById('backend-port');

let isCapturing = false;

// UI Localization dictionary
const i18n = {
  'zh-TW': {
    subtitleDesc: '即時影片語音翻譯字幕',
    langNotice: '⚠️ 語音辨識僅支援：中文（含粵語）、英語、日語、韓語',
    labelConnection: '連線狀態:',
    labelCapture: '擷取狀態:',
    statusDisconnected: '未連線',
    statusConnected: '已連線',
    statusConnecting: '連線中...',
    statusInactive: '未啟動',
    statusCapturing: '擷取中',
    labelUiLang: '介面語言 (UI Language)',
    titleControlPanel: '控制面板',
    btnStart: '啟動即時字幕',
    btnStop: '停止即時字幕',
    labelSourceLang: '影片來源語言',
    optSourceAuto: '自動偵測 (Auto)',
    labelTargetLang: '字幕翻譯語言',
    optTargetNone: '僅顯示原文',
    labelShowBilingual: '雙語對照模式 (Bilingual Mode)',
    labelStrictOffline: '嚴格離線模式（僅用本機，不送雲端）',
    labelSaveTranscript: '自動儲存逐字稿紀錄 (.md)',
    labelEngineStatus: '翻譯引擎:',
    engineDeepseek: 'DeepSeek 雲端',
    engineOllama: '本機 Ollama',
    engineGoogle: 'Google 翻譯',
    engineOpencc: '本機 OpenCC',
    engineNone: '僅顯示原文',
    engineOfflineFailed: '本機翻譯失敗',
    engineFailed: '翻譯失敗',
    titleOllama: '本機翻譯設定 (Ollama)',
    noticeOllama: '⚠️ Ollama 需另行安裝，並自行下載 qwen2.5:3b-instruct 模型（約 2GB）。未安裝時系統會自動改用免費的 Google 翻譯，字幕仍可正常運作。',
    linkOllamaGuide: '安裝教學 →',
    labelOllamaUrl: 'Ollama 伺服器網址',
    labelModelName: '翻譯模型名稱',
    titleDeepseek: '雲端翻譯備用 (選填)',
    noticeDeepseek: '需自行至 DeepSeek 開放平台申請金鑰並儲值，屬使用者付費服務（用量計費，日常看片一般每月不到 1 美元）。留空即不啟用。',
    linkDeepseekGuide: '申請教學 →',
    labelDeepseekKey: 'DeepSeek API 金鑰',
    titleAppearance: '字幕外觀設定',
    labelBgColor: '底框顏色',
    labelTextColor: '文字顏色',
    labelFontSize: '字幕文字大小',
    optSizeSmall: '小 (Small)',
    optSizeMedium: '中 (Medium)',
    optSizeLarge: '大 (Large)',
    optSizeXlarge: '特大 (X-Large)',
    labelHistoryLines: '歷史字幕保留行數',
    optHistory0: '僅顯示最新單行 (0 行歷史)',
    optHistory1: '顯示最新 + 前 1 句 (1 行歷史)',
    optHistory2: '顯示最新 + 前 2 句 (2 行歷史)',
    titleVad: '進階語音切分設定 (VAD)',
    labelMinSilence: '斷句靜音時間:',
    labelMaxSpeech: '單句最長上限:',
    titleBackend: '本機後端伺服器設定',
    labelBackendPort: '後端連接埠 (Port，預設 8000)',
    footerText: '本機語音辨識 • 可選全離線翻譯 • Studio0808',
    second: '秒',
    alertPermission: '無法取得音訊擷取權限，請確認頁面為可播放媒體的網頁。\n錯誤資訊: '
  },
  'zh-CN': {
    subtitleDesc: '实时影片语音翻译字幕',
    langNotice: '⚠️ 语音识别仅支持：中文（含粤语）、英语、日语、韩语',
    labelConnection: '连接状态:',
    labelCapture: '捕获状态:',
    statusDisconnected: '未连接',
    statusConnected: '已连接',
    statusConnecting: '连接中...',
    statusInactive: '未启动',
    statusCapturing: '捕获中',
    labelUiLang: '界面语言 (UI Language)',
    titleControlPanel: '控制面板',
    btnStart: '启动实时字幕',
    btnStop: '停止实时字幕',
    labelSourceLang: '视频来源语言',
    optSourceAuto: '自动侦测 (Auto)',
    labelTargetLang: '字幕翻译语言',
    optTargetNone: '仅显示原文',
    labelShowBilingual: '双语对照模式 (Bilingual Mode)',
    labelStrictOffline: '严格离线模式（仅用本地，不发云端）',
    labelSaveTranscript: '自动保存逐字稿记录 (.md)',
    labelEngineStatus: '翻译引擎:',
    engineDeepseek: 'DeepSeek 云端',
    engineOllama: '本地 Ollama',
    engineGoogle: 'Google 翻译',
    engineOpencc: '本地 OpenCC',
    engineNone: '仅显示原文',
    engineOfflineFailed: '本地翻译失败',
    engineFailed: '翻译失败',
    titleOllama: '本地翻译设置 (Ollama)',
    noticeOllama: '⚠️ Ollama 需另行安装，并自行下载 qwen2.5:3b-instruct 模型（约 2GB）。未安装时系统会自动改用免费的 Google 翻译，字幕仍可正常运作。',
    linkOllamaGuide: '安装教程 →',
    labelOllamaUrl: 'Ollama 服务器网址',
    labelModelName: '翻译模型名称',
    titleDeepseek: '云端翻译备用 (选填)',
    noticeDeepseek: '需自行至 DeepSeek 开放平台申请密钥并充值，属用户付费服务（按用量计费，日常看片一般每月不到 1 美元）。留空即不启用。',
    linkDeepseekGuide: '申请教程 →',
    labelDeepseekKey: 'DeepSeek API 密钥',
    titleAppearance: '字幕外观设置',
    labelBgColor: '底框颜色',
    labelTextColor: '文字颜色',
    labelFontSize: '字幕文字大小',
    optSizeSmall: '小 (Small)',
    optSizeMedium: '中 (Medium)',
    optSizeLarge: '大 (Large)',
    optSizeXlarge: '特大 (X-Large)',
    labelHistoryLines: '历史字幕保留行数',
    optHistory0: '仅显示最新单行 (0 行历史)',
    optHistory1: '显示最新 + 前 1 句 (1 行历史)',
    optHistory2: '显示最新 + 前 2 句 (2 行历史)',
    titleVad: '高级语音切分设置 (VAD)',
    labelMinSilence: '断句静音时间:',
    labelMaxSpeech: '单句最长上限:',
    titleBackend: '本地后端服务器设置',
    labelBackendPort: '后端端口 (Port，默认 8000)',
    footerText: '本地语音识别 • 可选全离线翻译 • Studio0808',
    second: '秒',
    alertPermission: '无法获取音频捕获权限，请确认页面为可播放媒体的网页。\n错误信息: '
  },
  'en': {
    subtitleDesc: 'Real-time Video Speech Translation Subtitles',
    langNotice: '⚠️ Speech recognition supports: Chinese (incl. Cantonese), English, Japanese, Korean only',
    labelConnection: 'Connection:',
    labelCapture: 'Capture:',
    statusDisconnected: 'Disconnected',
    statusConnected: 'Connected',
    statusConnecting: 'Connecting...',
    statusInactive: 'Inactive',
    statusCapturing: 'Capturing',
    labelUiLang: 'UI Language',
    titleControlPanel: 'Control Panel',
    btnStart: 'Start Live Caption',
    btnStop: 'Stop Live Caption',
    labelSourceLang: 'Video Source Language',
    optSourceAuto: 'Auto Detect (Auto)',
    labelTargetLang: 'Subtitle Translation Language',
    optTargetNone: 'Original Only',
    labelShowBilingual: 'Bilingual Mode',
    labelStrictOffline: 'Strict Offline Mode (local only, never cloud)',
    labelSaveTranscript: 'Auto-save Transcript (.md)',
    labelEngineStatus: 'Engine:',
    engineDeepseek: 'DeepSeek Cloud',
    engineOllama: 'Local Ollama',
    engineGoogle: 'Google Translate',
    engineOpencc: 'Local OpenCC',
    engineNone: 'Original Only',
    engineOfflineFailed: 'Local Translation Failed',
    engineFailed: 'Translation Failed',
    titleOllama: 'Local Translation (Ollama)',
    noticeOllama: '⚠️ Ollama must be installed separately, along with the qwen2.5:3b-instruct model (~2GB). Without it, the system automatically falls back to free Google Translate and captions still work.',
    linkOllamaGuide: 'Setup guide →',
    labelOllamaUrl: 'Ollama Server URL',
    labelModelName: 'Translation Model Name',
    titleDeepseek: 'Cloud Translation Backup (Optional)',
    noticeDeepseek: 'Requires your own key and prepaid balance from the DeepSeek Open Platform — a paid, pay-per-use service (typically under US$1/month for casual viewing). Leave blank to disable.',
    linkDeepseekGuide: 'How to apply →',
    labelDeepseekKey: 'DeepSeek API Key',
    titleAppearance: 'Subtitle Appearance',
    labelBgColor: 'Background Color',
    labelTextColor: 'Text Color',
    labelFontSize: 'Subtitle Font Size',
    optSizeSmall: 'Small',
    optSizeMedium: 'Medium',
    optSizeLarge: 'Large',
    optSizeXlarge: 'X-Large',
    labelHistoryLines: 'Subtitle History Lines',
    optHistory0: 'Show latest only (0 history lines)',
    optHistory1: 'Show latest + 1 line (1 history line)',
    optHistory2: 'Show latest + 2 lines (2 history lines)',
    titleVad: 'Advanced Speech Segmentation (VAD)',
    labelMinSilence: 'Silence Threshold:',
    labelMaxSpeech: 'Max Speech Duration:',
    titleBackend: 'Local Backend Server',
    labelBackendPort: 'Backend Port (default: 8000)',
    footerText: 'Local ASR • Optional Offline Translation • Studio0808',
    second: 's',
    alertPermission: 'Failed to acquire audio capture permission. Please ensure the page contains playable media.\nError: '
  },
  'ja': {
    subtitleDesc: 'リアルタイムのビデオ音声翻訳字幕',
    langNotice: '⚠️ 音声認識対応言語：中国語（広東語含む）、英語、日本語、韓国語のみ',
    labelConnection: '接続状態:',
    labelCapture: 'キャプチャ状態:',
    statusDisconnected: '未接続',
    statusConnected: '接続済み',
    statusConnecting: '接続中...',
    statusInactive: '未起動',
    statusCapturing: 'キャプチャ中',
    labelUiLang: '画面言語 (UI Language)',
    titleControlPanel: 'コントロールパネル',
    btnStart: 'リアルタイム字幕を開始',
    btnStop: 'リアルタイム字幕を停止',
    labelSourceLang: 'ビデオのソース言語',
    optSourceAuto: '自動検出 (Auto)',
    labelTargetLang: '字幕翻訳言語',
    optTargetNone: '原文のみ表示',
    labelShowBilingual: '二言語表示モード',
    labelStrictOffline: '完全オフラインモード（クラウド送信なし）',
    labelSaveTranscript: '文字起こし自動保存 (.md)',
    labelEngineStatus: '翻訳エンジン:',
    engineDeepseek: 'DeepSeek クラウド',
    engineOllama: 'ローカル Ollama',
    engineGoogle: 'Google 翻訳',
    engineOpencc: 'ローカル OpenCC',
    engineNone: '原文のみ',
    engineOfflineFailed: 'ローカル翻訳失敗',
    engineFailed: '翻訳失敗',
    titleOllama: 'ローカル翻訳設定 (Ollama)',
    noticeOllama: '⚠️ Ollama は別途インストールが必要で、qwen2.5:3b-instruct モデル（約 2GB）もご自身でダウンロードしてください。未導入の場合は自動的に無料の Google 翻訳に切り替わり、字幕は正常に動作します。',
    linkOllamaGuide: 'インストール手順 →',
    labelOllamaUrl: 'Ollama サーバー URL',
    labelModelName: '翻訳モデル名',
    titleDeepseek: 'クラウド翻訳バックアップ (任意)',
    noticeDeepseek: 'DeepSeek オープンプラットフォームでキーの取得とチャージが必要な有料サービスです（従量課金。通常の視聴なら月 1 米ドル未満）。空欄なら無効です。',
    linkDeepseekGuide: '申請手順 →',
    labelDeepseekKey: 'DeepSeek API キー',
    titleAppearance: '字幕外観設定',
    labelBgColor: '背景色',
    labelTextColor: '文字色',
    labelFontSize: '字幕文字サイズ',
    optSizeSmall: '小 (Small)',
    optSizeMedium: '中 (Medium)',
    optSizeLarge: '大 (Large)',
    optSizeXlarge: '特大 (X-Large)',
    labelHistoryLines: '履歴字幕表示行数',
    optHistory0: '最新の1行のみ (履歴なし)',
    optHistory1: '最新 + 前の1行 (履歴1行)',
    optHistory2: '最新 + 前の2行 (履歴2行)',
    titleVad: '高度な音声セグメンテーション (VAD)',
    labelMinSilence: '無音判定時間:',
    labelMaxSpeech: '単句最大時間:',
    titleBackend: 'ローカルバックエンド設定',
    labelBackendPort: 'バックエンドポート (既定: 8000)',
    footerText: 'ローカル音声認識 • オフライン翻訳対応 • Studio0808',
    second: '秒',
    alertPermission: '音声キャプチャ権限を取得できませんでした。メディア再生可能なページであることを確認してください。\nエラー情報: '
  },
  'ko': {
    subtitleDesc: '실시간 비디오 음성 번역 자막',
    langNotice: '⚠️ 음성 인식 지원: 중국어(광동어 포함), 영어, 일본어, 한국어만 지원',
    labelConnection: '연결 상태:',
    labelCapture: '캡처 상태:',
    statusDisconnected: '미연결',
    statusConnected: '연결됨',
    statusConnecting: '연결 중...',
    statusInactive: '미실행',
    statusCapturing: '캡처 중',
    labelUiLang: '인터페이스 언어 (UI Language)',
    titleControlPanel: '제어판',
    btnStart: '실시간 자막 시작',
    btnStop: '실시간 자막 중지',
    labelSourceLang: '비디오 원본 언어',
    optSourceAuto: '자동 감지 (Auto)',
    labelTargetLang: '자막 번역 언어',
    optTargetNone: '원본만 표시',
    labelShowBilingual: '이중 언어 대조 모드',
    labelStrictOffline: '완전 오프라인 모드 (클라우드 전송 안 함)',
    labelSaveTranscript: '녹취록 자동 저장 (.md)',
    labelEngineStatus: '번역 엔진:',
    engineDeepseek: 'DeepSeek 클라우드',
    engineOllama: '로컬 Ollama',
    engineGoogle: 'Google 번역',
    engineOpencc: '로컬 OpenCC',
    engineNone: '원본만 표시',
    engineOfflineFailed: '로컬 번역 실패',
    engineFailed: '번역 실패',
    titleOllama: '로컬 번역 설정 (Ollama)',
    noticeOllama: '⚠️ Ollama는 별도로 설치해야 하며, qwen2.5:3b-instruct 모델(약 2GB)도 직접 내려받아야 합니다. 설치하지 않으면 무료 Google 번역으로 자동 전환되어 자막은 정상 작동합니다.',
    linkOllamaGuide: '설치 가이드 →',
    labelOllamaUrl: 'Ollama 서버 주소',
    labelModelName: '번역 모델 이름',
    titleDeepseek: '클라우드 번역 백업 (선택)',
    noticeDeepseek: 'DeepSeek 오픈 플랫폼에서 직접 키를 발급받고 충전해야 하는 유료 서비스입니다(사용량 과금, 일반적인 시청은 월 1달러 미만). 비워 두면 사용하지 않습니다.',
    linkDeepseekGuide: '신청 가이드 →',
    labelDeepseekKey: 'DeepSeek API 키',
    titleAppearance: '자막 모양 설정',
    labelBgColor: '배경 색상',
    labelTextColor: '텍스트 색상',
    labelFontSize: '자막 텍스트 크기',
    optSizeSmall: '작게 (Small)',
    optSizeMedium: '중간 (Medium)',
    optSizeLarge: '크게 (Large)',
    optSizeXlarge: '아주 크게 (X-Large)',
    labelHistoryLines: '이전 자막 표시 줄 수',
    optHistory0: '최신 한 줄만 표시 (0개 기록)',
    optHistory1: '최신 + 이전 1줄 표시 (1개 기록)',
    optHistory2: '최신 + 이전 2줄 표시 (2개 기록)',
    titleVad: '고급 음성 분할 설정 (VAD)',
    labelMinSilence: '문장 분리 무음 시간:',
    labelMaxSpeech: '한 줄 최대 시간:',
    titleBackend: '로컬 백엔드 서버 설정',
    labelBackendPort: '백엔드 포트 (기본값: 8000)',
    footerText: '로컬 음성 인식 • 오프라인 번역 지원 • Studio0808',
    second: '초',
    alertPermission: '오디오 캡처 권한을 가져오지 못했습니다. 미디어가 재생 가능한 페이지인지 확인하십시오.\n오류 정보: '
  }
};

function getTranslation(lang, key) {
  const dict = i18n[lang] || i18n['en'];
  return dict[key] || i18n['en'][key] || '';
}

function updateVadLabels(lang) {
  const minVal = minSilenceInput.value;
  const maxVal = maxSpeechInput.value;
  const minLabel = getTranslation(lang, 'labelMinSilence');
  const maxLabel = getTranslation(lang, 'labelMaxSpeech');
  const secUnit = getTranslation(lang, 'second');

  document.getElementById('min-silence-label-text').textContent = minLabel;
  document.getElementById('min-silence-val').textContent = minVal;
  document.getElementById('min-silence-unit').textContent = secUnit;

  document.getElementById('max-speech-label-text').textContent = maxLabel;
  document.getElementById('max-speech-val').textContent = maxVal;
  document.getElementById('max-speech-unit').textContent = secUnit;
}

function applyLanguage(lang) {
  document.getElementById('subtitle-desc').textContent = getTranslation(lang, 'subtitleDesc');
  document.getElementById('lang-notice').textContent = getTranslation(lang, 'langNotice');
  
  const labels = document.querySelectorAll('.status-item .label');
  if (labels.length >= 2) {
    labels[0].textContent = getTranslation(lang, 'labelConnection');
    labels[1].textContent = getTranslation(lang, 'labelCapture');
  }
  
  document.getElementById('label-ui-lang').textContent = getTranslation(lang, 'labelUiLang');
  document.getElementById('title-control-panel').textContent = getTranslation(lang, 'titleControlPanel');
  
  document.getElementById('label-source-lang').textContent = getTranslation(lang, 'labelSourceLang');
  document.getElementById('opt-source-auto').textContent = getTranslation(lang, 'optSourceAuto');
  document.getElementById('label-target-lang').textContent = getTranslation(lang, 'labelTargetLang');
  document.getElementById('opt-target-none').textContent = getTranslation(lang, 'optTargetNone');
  document.getElementById('label-show-bilingual').textContent = getTranslation(lang, 'labelShowBilingual');
  document.getElementById('label-strict-offline').textContent = getTranslation(lang, 'labelStrictOffline');
  document.getElementById('label-save-transcript').textContent = getTranslation(lang, 'labelSaveTranscript');
  document.getElementById('label-engine-status').textContent = getTranslation(lang, 'labelEngineStatus');
  
  document.getElementById('title-ollama').textContent = getTranslation(lang, 'titleOllama');
  document.getElementById('notice-ollama').textContent = getTranslation(lang, 'noticeOllama');
  document.getElementById('link-ollama-guide').textContent = getTranslation(lang, 'linkOllamaGuide');
  document.querySelector('label[for="ollama-url"]').textContent = getTranslation(lang, 'labelOllamaUrl');
  document.querySelector('label[for="model-name"]').textContent = getTranslation(lang, 'labelModelName');

  document.getElementById('title-deepseek').textContent = getTranslation(lang, 'titleDeepseek');
  document.getElementById('notice-deepseek').textContent = getTranslation(lang, 'noticeDeepseek');
  document.getElementById('link-deepseek-guide').textContent = getTranslation(lang, 'linkDeepseekGuide');
  document.querySelector('label[for="deepseek-key"]').textContent = getTranslation(lang, 'labelDeepseekKey');
  
  document.getElementById('title-appearance').textContent = getTranslation(lang, 'titleAppearance');
  document.querySelector('label[for="bg-color"]').textContent = getTranslation(lang, 'labelBgColor');
  document.querySelector('label[for="text-color"]').textContent = getTranslation(lang, 'labelTextColor');
  document.querySelector('label[for="font-size"]').textContent = getTranslation(lang, 'labelFontSize');
  
  const fontOptions = document.getElementById('font-size').options;
  fontOptions[0].textContent = getTranslation(lang, 'optSizeSmall');
  fontOptions[1].textContent = getTranslation(lang, 'optSizeMedium');
  fontOptions[2].textContent = getTranslation(lang, 'optSizeLarge');
  fontOptions[3].textContent = getTranslation(lang, 'optSizeXlarge');
  
  document.querySelector('label[for="history-lines"]').textContent = getTranslation(lang, 'labelHistoryLines');
  const historyOptions = document.getElementById('history-lines').options;
  historyOptions[0].textContent = getTranslation(lang, 'optHistory0');
  historyOptions[1].textContent = getTranslation(lang, 'optHistory1');
  historyOptions[2].textContent = getTranslation(lang, 'optHistory2');
  
  document.getElementById('title-vad').textContent = getTranslation(lang, 'titleVad');
  updateVadLabels(lang);

  document.getElementById('title-backend').textContent = getTranslation(lang, 'titleBackend');
  document.querySelector('label[for="backend-port"]').textContent = getTranslation(lang, 'labelBackendPort');
  
  document.getElementById('footer-text').textContent = getTranslation(lang, 'footerText');
}

function parseBackendPort(value) {
  const parsed = parseInt(value, 10);
  return (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) ? parsed : 8000;
}

function normalizeSourceLang(value) {
  if (value === 'zh-TW' || value === 'zh-CN' || value === 'zh') return 'zh';
  if (['auto', 'yue', 'en', 'ja', 'ko'].includes(value)) return value;
  return 'auto';
}

// Load settings from storage
chrome.storage.local.get([
  'ollamaUrl', 'modelName', 'deepseekKey', 'minSilence', 'maxSpeech',
  'uiLang', 'sourceLang', 'targetLang', 'showBilingual', 'strictOffline', 'saveTranscript',
  'bgColor', 'textColor', 'fontSize', 'historyLines', 'backendPort'
], (result) => {
  if (result.ollamaUrl) ollamaUrlInput.value = result.ollamaUrl;
  if (result.modelName) modelNameInput.value = result.modelName;
  if (result.deepseekKey) deepseekKeyInput.value = result.deepseekKey;
  if (result.minSilence !== undefined) {
    minSilenceInput.value = result.minSilence;
  }
  if (result.maxSpeech !== undefined) {
    maxSpeechInput.value = result.maxSpeech;
  }
  if (result.uiLang && i18n[result.uiLang]) {
    uiLangInput.value = result.uiLang;
  } else if (result.uiLang) {
    uiLangInput.value = 'en';
  } else {
    uiLangInput.value = 'zh-TW';
  }
  if (result.sourceLang) sourceLangInput.value = normalizeSourceLang(result.sourceLang);
  if (result.targetLang) targetLangInput.value = result.targetLang;
  if (result.showBilingual !== undefined) {
    showBilingualInput.checked = result.showBilingual;
  } else {
    showBilingualInput.checked = true;
  }
  strictOfflineInput.checked = result.strictOffline === true;
  saveTranscriptInput.checked = result.saveTranscript !== false;
  if (result.bgColor) bgColorInput.value = result.bgColor;
  if (result.textColor) textColorInput.value = result.textColor;
  if (result.fontSize) fontSizeInput.value = result.fontSize;
  if (result.historyLines !== undefined) historyLinesInput.value = result.historyLines;
  if (result.backendPort !== undefined) backendPortInput.value = parseBackendPort(result.backendPort);

  // Apply localization initially
  applyLanguage(uiLangInput.value);
  updateStatus();
});

// Update settings in storage; only propagate to backend when backend-relevant settings change
const saveSettings = ({ notifyBackend = true } = {}) => {
  const settings = {
    ollamaUrl: ollamaUrlInput.value,
    modelName: modelNameInput.value,
    deepseekKey: deepseekKeyInput.value,
    minSilence: parseFloat(minSilenceInput.value),
    maxSpeech: parseFloat(maxSpeechInput.value),
    uiLang: uiLangInput.value,
    sourceLang: sourceLangInput.value,
    targetLang: targetLangInput.value,
    showBilingual: showBilingualInput.checked,
    strictOffline: strictOfflineInput.checked,
    saveTranscript: saveTranscriptInput.checked,
    bgColor: bgColorInput.value,
    textColor: textColorInput.value,
    fontSize: fontSizeInput.value,
    historyLines: parseInt(historyLinesInput.value),
    backendPort: parseBackendPort(backendPortInput.value)
  };
  chrome.storage.local.set(settings);
  
  if (notifyBackend) {
    // Propagate backend-relevant config to offscreen / backend if currently active
    chrome.runtime.sendMessage({
      type: 'update-config',
      config: settings
    });
  } else {
    // Keep captured tab's subtitle mode in sync even when popup is opened on another tab
    chrome.runtime.sendMessage({
      type: 'update-ui-config',
      config: settings
    });
  }

  // Notify content script in the active tab to update styles, lines, and mode in real-time
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs && tabs[0]) {
      chrome.tabs.sendMessage(tabs[0].id, {
        type: 'update-styles',
        bgColor: settings.bgColor,
        textColor: settings.textColor,
        fontSize: settings.fontSize
      }).catch(() => {});

      chrome.tabs.sendMessage(tabs[0].id, {
        type: 'update-history-lines',
        historyLines: settings.historyLines
      }).catch(() => {});

      chrome.tabs.sendMessage(tabs[0].id, {
        type: 'update-subtitle-mode',
        targetLang: settings.targetLang,
        showBilingual: settings.showBilingual
      }).catch(() => {});
    }
  });
};

let textInputDebounceTimer = null;
const scheduleBackendTextSave = () => {
  if (textInputDebounceTimer) clearTimeout(textInputDebounceTimer);
  textInputDebounceTimer = setTimeout(() => {
    saveSettings({ notifyBackend: true });
  }, 400);
};
const flushBackendTextSave = () => {
  if (textInputDebounceTimer) clearTimeout(textInputDebounceTimer);
  saveSettings({ notifyBackend: true });
};

ollamaUrlInput.addEventListener('input', scheduleBackendTextSave);
ollamaUrlInput.addEventListener('change', flushBackendTextSave);
modelNameInput.addEventListener('input', scheduleBackendTextSave);
modelNameInput.addEventListener('change', flushBackendTextSave);
deepseekKeyInput.addEventListener('input', scheduleBackendTextSave);
deepseekKeyInput.addEventListener('change', flushBackendTextSave);

uiLangInput.addEventListener('change', () => {
  applyLanguage(uiLangInput.value);
  saveSettings({ notifyBackend: false });
  updateStatus();
});
sourceLangInput.addEventListener('change', () => saveSettings({ notifyBackend: true }));
targetLangInput.addEventListener('change', () => saveSettings({ notifyBackend: true }));
showBilingualInput.addEventListener('change', () => saveSettings({ notifyBackend: false }));
strictOfflineInput.addEventListener('change', () => saveSettings({ notifyBackend: true }));
saveTranscriptInput.addEventListener('change', () => saveSettings({ notifyBackend: true }));

bgColorInput.addEventListener('input', () => saveSettings({ notifyBackend: false }));
textColorInput.addEventListener('input', () => saveSettings({ notifyBackend: false }));
fontSizeInput.addEventListener('change', () => saveSettings({ notifyBackend: false }));
historyLinesInput.addEventListener('change', () => saveSettings({ notifyBackend: false }));

minSilenceInput.addEventListener('input', () => {
  updateVadLabels(uiLangInput.value);
});
minSilenceInput.addEventListener('change', () => {
  updateVadLabels(uiLangInput.value);
  saveSettings({ notifyBackend: true });
});

maxSpeechInput.addEventListener('input', () => {
  updateVadLabels(uiLangInput.value);
});
maxSpeechInput.addEventListener('change', () => {
  updateVadLabels(uiLangInput.value);
  saveSettings({ notifyBackend: true });
});

let backendPortDebounceTimer = null;
backendPortInput.addEventListener('input', () => {
  if (backendPortDebounceTimer) clearTimeout(backendPortDebounceTimer);
  backendPortDebounceTimer = setTimeout(() => {
    const parsed = parseInt(backendPortInput.value, 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
      saveSettings({ notifyBackend: true });
    }
  }, 500);
});

backendPortInput.addEventListener('change', () => {
  if (backendPortDebounceTimer) clearTimeout(backendPortDebounceTimer);
  backendPortInput.value = parseBackendPort(backendPortInput.value);
  saveSettings({ notifyBackend: true });
});

// Query status on popup open
const updateStatus = () => {
  const lang = uiLangInput.value;
  chrome.runtime.sendMessage({ type: 'get-status' }, (response) => {
    if (chrome.runtime.lastError) {
      console.warn("Could not communicate with background script:", chrome.runtime.lastError.message);
      return;
    }
    if (response) {
      isCapturing = response.isCapturing;
      
      // Update toggle button
      if (isCapturing) {
        toggleBtn.textContent = getTranslation(lang, 'btnStop');
        toggleBtn.className = 'btn btn-stop';
        captureStatus.textContent = getTranslation(lang, 'statusCapturing');
        captureStatus.className = 'status active';
      } else {
        toggleBtn.textContent = getTranslation(lang, 'btnStart');
        toggleBtn.className = 'btn btn-start';
        captureStatus.textContent = getTranslation(lang, 'statusInactive');
        captureStatus.className = 'status inactive';
      }
      
      // Update connection status
      if (response.isConnected) {
        connectionStatus.textContent = getTranslation(lang, 'statusConnected');
        connectionStatus.className = 'status online';
      } else {
        connectionStatus.textContent = isCapturing ? getTranslation(lang, 'statusConnecting') : getTranslation(lang, 'statusDisconnected');
        connectionStatus.className = 'status offline';
      }

      // Update active translation engine & backend warning/error banner
      const statusInfo = response.backendStatus || null;
      const engineKeyMap = {
        deepseek: 'engineDeepseek',
        ollama: 'engineOllama',
        google: 'engineGoogle',
        opencc: 'engineOpencc',
        none: 'engineNone',
        offline_failed: 'engineOfflineFailed',
        failed: 'engineFailed'
      };
      if (statusInfo && statusInfo.engine && engineKeyMap[statusInfo.engine] && isCapturing) {
        engineStatusRow.style.display = 'flex';
        engineStatus.textContent = getTranslation(lang, engineKeyMap[statusInfo.engine]);
        engineStatus.className = (statusInfo.engine === 'offline_failed' || statusInfo.engine === 'failed')
          ? 'status offline'
          : 'status online';
      } else {
        engineStatusRow.style.display = 'none';
      }

      if (statusInfo && (statusInfo.error || statusInfo.warning)) {
        backendWarning.style.display = 'block';
        backendWarning.textContent = statusInfo.error || statusInfo.warning;
        backendWarning.className = statusInfo.error ? 'status-warning error' : 'status-warning';
      } else {
        backendWarning.style.display = 'none';
        backendWarning.textContent = '';
      }
    }
  });
};

// Initial update and periodic polling while popup is open
updateStatus();
const intervalId = setInterval(updateStatus, 1000);
window.addEventListener('unload', () => clearInterval(intervalId));

// Button toggle
toggleBtn.addEventListener('click', async () => {
  if (isCapturing) {
    chrome.runtime.sendMessage({ type: 'stop-capture' }, () => {
      setTimeout(updateStatus, 200);
    });
  } else {
    if (textInputDebounceTimer) clearTimeout(textInputDebounceTimer);
    if (backendPortDebounceTimer) clearTimeout(backendPortDebounceTimer);
    backendPortInput.value = parseBackendPort(backendPortInput.value);
    saveSettings({ notifyBackend: false });
    try {
      // 1. Get active tab
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs.length === 0) return;
      const tab = tabs[0];
      
      // 2. Request stream ID under user gesture
      chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id }, (streamId) => {
        if (chrome.runtime.lastError) {
          console.error("無法取得音訊擷取 ID:", chrome.runtime.lastError.message);
          const alertText = getTranslation(uiLangInput.value, 'alertPermission');
          alert(alertText + chrome.runtime.lastError.message);
          return;
        }
        
        // 3. Send message to background
        chrome.runtime.sendMessage({
          type: 'start-capture',
          streamId: streamId,
          tabId: tab.id
        }, () => {
          setTimeout(updateStatus, 200);
        });
      });
    } catch (err) {
      console.error("啟動擷取失敗:", err);
    }
  }
});
