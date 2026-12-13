let isCapturing = false;
let isConnected = false;
let activeTabId = null;
let lastBackendStatus = null;

// Sync variables from storage on startup; await this promise before handling messages
// to prevent MV3 Service Worker cold-start race conditions (e.g., activeTabId === null).
const storageReady = (async () => {
  try {
    const result = await chrome.storage.local.get(['isCapturing', 'isConnected', 'activeTabId', 'lastBackendStatus']);
    isCapturing = result.isCapturing || false;
    isConnected = result.isConnected || false;
    activeTabId = result.activeTabId || null;
    lastBackendStatus = result.lastBackendStatus || null;

    const hasDoc = await chrome.offscreen.hasDocument();
    if (!hasDoc && isCapturing) {
      isCapturing = false;
      isConnected = false;
      activeTabId = null;
      await chrome.storage.local.set({ isCapturing: false, isConnected: false, activeTabId: null });
    }
  } catch (err) {
    console.warn("Failed to restore background state:", err);
  }
})();

// Automatically clean up if the captured tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
  storageReady.then(() => {
    if (isCapturing && tabId === activeTabId) {
      console.log(`Captured tab ${tabId} was closed. Stopping capture...`);
      stopCapture();
    }
  });
});

// Listen to messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  storageReady.then(async () => {
    if (message.type === 'get-status') {
      const hasDoc = await chrome.offscreen.hasDocument();
      if (!hasDoc && (isCapturing || isConnected || activeTabId !== null)) {
        isCapturing = false;
        isConnected = false;
        activeTabId = null;
        await chrome.storage.local.set({ isCapturing: false, isConnected: false, activeTabId: null });
      }
      sendResponse({ isCapturing, isConnected, backendStatus: lastBackendStatus });
      return;
    }

    if (message.type === 'start-capture') {
      await startCapture(message.streamId, message.tabId);
      sendResponse({ success: true });
      return;
    }

    if (message.type === 'stop-capture') {
      await stopCapture();
      sendResponse({ success: true });
      return;
    }

    if (message.type === 'update-config') {
      // Forward backend-relevant config updates to offscreen if active
      const hasDoc = await chrome.offscreen.hasDocument();
      if (hasDoc) {
        chrome.runtime.sendMessage({
          type: 'update-config',
          target: 'offscreen',
          config: message.config
        });

        const tabId = activeTabId;
        if (tabId) {
          chrome.tabs.sendMessage(tabId, {
            type: 'update-subtitle-mode',
            targetLang: message.config.targetLang,
            showBilingual: message.config.showBilingual
          }).catch(() => {});
        }
      }
      sendResponse({ success: true });
      return;
    }

    if (message.type === 'update-ui-config') {
      // Forward appearance/UI-only updates to captured tab without touching backend/VAD
      const tabId = activeTabId;
      if (isCapturing && tabId && message.config) {
        chrome.tabs.sendMessage(tabId, {
          type: 'update-styles',
          bgColor: message.config.bgColor,
          textColor: message.config.textColor,
          fontSize: message.config.fontSize
        }).catch(() => {});
        chrome.tabs.sendMessage(tabId, {
          type: 'update-history-lines',
          historyLines: message.config.historyLines
        }).catch(() => {});
        chrome.tabs.sendMessage(tabId, {
          type: 'update-subtitle-mode',
          targetLang: message.config.targetLang,
          showBilingual: message.config.showBilingual
        }).catch(() => {});
      }
      sendResponse({ success: true });
      return;
    }

    // Messages from Offscreen
    if (message.target === 'background') {
      if (message.type === 'websocket-connected') {
        isConnected = true;
        await chrome.storage.local.set({ isConnected: true });
      }

      if (message.type === 'websocket-disconnected') {
        isConnected = false;
        await chrome.storage.local.set({ isConnected: false });
      }

      if (message.type === 'subtitle-data') {
        // Forward subtitle translation to content script in the active tab
        const tabId = activeTabId;
        if (tabId) {
          const result = await chrome.storage.local.get(['targetLang', 'showBilingual']);
          const targetLang = result.targetLang || 'none';
          const showBilingual = result.showBilingual !== false;
          chrome.tabs.sendMessage(tabId, {
            type: 'render-subtitle',
            data: message.data,
            targetLang: targetLang,
            showBilingual: showBilingual
          }).catch(err => {
            console.warn("Failed to send subtitle to content script (tab might have been closed or reloaded):", err);
          });
        }
      }

      if (message.type === 'backend-status') {
        lastBackendStatus = {
          engine: message.engine || '',
          warning: message.warning || '',
          error: ''
        };
        await chrome.storage.local.set({ lastBackendStatus });
      }

      if (message.type === 'backend-error') {
        console.error("Backend fatal error:", message.message);
        lastBackendStatus = {
          engine: '',
          warning: '',
          error: message.message || '後端發生錯誤，請檢查後端視窗。'
        };
        await chrome.storage.local.set({ lastBackendStatus });
        await stopCapture({ preserveStatus: true });
      }

      if (message.type === 'offscreen-error') {
        console.error("Offscreen capture error:", message.error);
        lastBackendStatus = {
          engine: '',
          warning: '',
          error: `音訊擷取失敗：${message.error || '未知錯誤'}`
        };
        await chrome.storage.local.set({ lastBackendStatus });
        await stopCapture({ preserveStatus: true });
      }

      if (message.type === 'offscreen-stream-ended') {
        console.log("Captured audio stream ended. Stopping capture...");
        await stopCapture();
      }
    }
  }).catch(err => {
    console.error("Error handling background message:", err);
  });

  // Keep message channel open for async responses
  if (
    message.type === 'get-status' ||
    message.type === 'start-capture' ||
    message.type === 'stop-capture' ||
    message.type === 'update-config' ||
    message.type === 'update-ui-config'
  ) {
    return true;
  }
});

async function startCapture(streamId, tabId) {
  const hasDoc = await chrome.offscreen.hasDocument();
  if (hasDoc) {
    console.log("Offscreen document already exists. Stopping before restarting...");
    await stopCapture();
  }
  
  try {
    activeTabId = tabId;
    isCapturing = true;
    lastBackendStatus = null;
    await chrome.storage.local.set({ isCapturing: true, activeTabId: tabId, lastBackendStatus: null });
    
    // 3. Load config from storage
    const storage = await chrome.storage.local.get([
      'ollamaUrl', 'modelName', 'deepseekKey', 'minSilence', 'maxSpeech',
      'showBilingual', 'sourceLang', 'targetLang', 'backendPort', 'strictOffline', 'saveTranscript'
    ]);
    const config = {
      ollamaUrl: storage.ollamaUrl || 'http://localhost:11434',
      modelName: storage.modelName || 'qwen2.5:3b-instruct',
      deepseekKey: storage.deepseekKey || '',
      minSilence: storage.minSilence !== undefined ? storage.minSilence : 0.5,
      maxSpeech: storage.maxSpeech !== undefined ? storage.maxSpeech : 6.0,
      sourceLang: storage.sourceLang || 'auto',
      targetLang: storage.targetLang || 'none',
      backendPort: storage.backendPort || 8000,
      strictOffline: storage.strictOffline === true,
      saveTranscript: storage.saveTranscript !== false
    };
    const showBilingual = storage.showBilingual !== false;
    
    // 4. Create Offscreen Document if it doesn't exist
    const hasDocument = await chrome.offscreen.hasDocument();
    if (!hasDocument) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['USER_MEDIA'],
        justification: 'Capture tab audio for real-time speech transcription'
      });
    }
    
    // 5. Ensure content script is present (handles tabs opened before extension install/reload)
    let contentReady = false;
    try {
      await chrome.tabs.sendMessage(activeTabId, { type: 'ping' });
      contentReady = true;
    } catch {
      try {
        await chrome.scripting.executeScript({
          target: { tabId: activeTabId },
          files: ['content.js']
        });
        contentReady = true;
      } catch (injectErr) {
        console.warn("Could not inject content script into tab:", injectErr);
        lastBackendStatus = {
          engine: '',
          warning: '此分頁尚未載入字幕腳本，請重新整理分頁（F5）後再啟動。',
          error: ''
        };
        await chrome.storage.local.set({ lastBackendStatus });
      }
    }

    if (contentReady) {
      chrome.tabs.sendMessage(activeTabId, { 
        type: 'show-subtitles',
        targetLang: config.targetLang,
        showBilingual: showBilingual
      }).catch(() => {});
    }
    
    // 6. Tell Offscreen Document to start recording and connect WebSocket
    // We add a tiny delay to ensure the offscreen document is ready to listen
    setTimeout(() => {
      chrome.runtime.sendMessage({
        type: 'init-recording',
        target: 'offscreen',
        streamId: streamId,
        config: config
      });
    }, 300);
    
    console.log(`Started tab audio capture on tab: ${activeTabId}`);
    
  } catch (err) {
    console.error("Failed to start capture:", err);
    isCapturing = false;
    isConnected = false;
    activeTabId = null;
    await chrome.storage.local.set({ isCapturing: false, isConnected: false, activeTabId: null });
  }
}

async function stopCapture({ preserveStatus = false } = {}) {
  try {
    // 1. Close Offscreen Document
    const hasDocument = await chrome.offscreen.hasDocument();
    if (hasDocument) {
      await chrome.offscreen.closeDocument();
    }
    
    // 2. Tell Content Script to hide subtitles
    const tabId = activeTabId;
    if (tabId) {
      chrome.tabs.sendMessage(tabId, { type: 'hide-subtitles' }).catch(() => {});
    }
    
  } catch (err) {
    console.error("Failed to stop capture safely:", err);
  } finally {
    isCapturing = false;
    isConnected = false;
    activeTabId = null;
    if (!preserveStatus) {
      lastBackendStatus = null;
    }
    await chrome.storage.local.set({
      isCapturing: false,
      isConnected: false,
      activeTabId: null,
      lastBackendStatus: lastBackendStatus
    });
    console.log("Stopped tab audio capture");
  }
}
