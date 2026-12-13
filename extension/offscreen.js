let mediaStream = null;
let audioContext = null;
let playbackContext = null;
let processor = null;
let ws = null;
let config = {};
let reconnectTimer = null;
let reconnectDelay = 1000;
let fatalBackendError = false;

function getBackendPort(cfg) {
  const port = parseInt(cfg && cfg.backendPort, 10);
  return (Number.isInteger(port) && port >= 1 && port <= 65535) ? port : 8000;
}

chrome.runtime.onMessage.addListener(async (message) => {
  if (message.target !== 'offscreen') return;
  
  if (message.type === 'init-recording') {
    config = message.config;
    await startRecording(message.streamId);
  }
  
  if (message.type === 'update-config') {
    const prevPort = getBackendPort(config);
    config = message.config;
    const nextPort = getBackendPort(config);
    if (prevPort !== nextPort && mediaStream) {
      reconnectDelay = 1000;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        ws.onclose = null;
        try {
          ws.close();
        } catch (e) {
          console.warn("Error closing WebSocket during port change:", e);
        }
        ws = null;
      }
      connectWebSocket();
    } else {
      sendConfigToBackend();
    }
  }
});

async function startRecording(streamId) {
  try {
    // Proactively clean up any previous recording resources/connections
    cleanup();
    
    // Wait 200ms to allow Chrome to release previous streams
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // 1. Capture stream with retry logic
    const maxRetries = 3;
    let attempt = 0;
    
    while (attempt < maxRetries) {
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            mandatory: {
              chromeMediaSource: 'tab',
              chromeMediaSourceId: streamId
            }
          }
        });
        break; // Success, exit retry loop
      } catch (err) {
        attempt++;
        console.warn(`Attempt ${attempt} to capture tab audio failed:`, err);
        if (attempt >= maxRetries) {
          throw err; // Re-throw error if all retries failed
        }
        // Wait 300ms before retrying
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }
    
    // Notify background if captured audio track ends (e.g., tab closed or navigated away)
    mediaStream.getAudioTracks().forEach(track => {
      track.onended = () => {
        console.log("Captured audio track ended.");
        chrome.runtime.sendMessage({
          target: 'background',
          type: 'offscreen-stream-ended'
        });
      };
    });

    // 2. Play original audio stream back to user so they hear it
    playbackContext = new AudioContext();
    const playbackSource = playbackContext.createMediaStreamSource(mediaStream);
    playbackSource.connect(playbackContext.destination);
    
    // 3. Connect to WebSocket backend
    connectWebSocket();
    
    // 4. Downsample captured stream to 16kHz for SenseVoice ASR
    audioContext = new AudioContext({ sampleRate: 16000 });
    const source = audioContext.createMediaStreamSource(mediaStream);
    
    // Buffer size of 1024 frames (~64ms at 16kHz for lower latency)
    processor = audioContext.createScriptProcessor(1024, 1, 1);
    
    source.connect(processor);
    processor.connect(audioContext.destination); // Required to trigger onaudioprocess
    
    processor.onaudioprocess = (e) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      
      const inputData = e.inputBuffer.getChannelData(0); // Float32 Array
      
      // Convert Float32 to 16-bit PCM (Int16)
      const int16Buffer = new Int16Array(inputData.length);
      for (let i = 0; i < inputData.length; i++) {
        let s = Math.max(-1, Math.min(1, inputData[i]));
        int16Buffer[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
      }
      
      // Send binary data over WS
      ws.send(int16Buffer.buffer);
    };
    
  } catch (err) {
    console.error("Offscreen capture failure:", err);
    chrome.runtime.sendMessage({
      target: 'background',
      type: 'offscreen-error',
      error: err.message
    });
  }
}

function connectWebSocket() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  fatalBackendError = false;
  
  // Connect to local backend (offline/local security; port configurable)
  const port = getBackendPort(config);
  ws = new WebSocket(`ws://127.0.0.1:${port}/stream`);
  
  ws.onopen = () => {
    console.log("WebSocket backend connected successfully.");
    reconnectDelay = 1000; // Reset delay
    chrome.runtime.sendMessage({
      target: 'background',
      type: 'websocket-connected'
    });
    
    // Send configuration instantly after connection opens
    sendConfigToBackend();
  };
  
  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.event === 'subtitle') {
        // Forward ASR & translation subtitles to background worker
        chrome.runtime.sendMessage({
          target: 'background',
          type: 'subtitle-data',
          data: data
        });
      } else if (data.event === 'status') {
        chrome.runtime.sendMessage({
          target: 'background',
          type: 'backend-status',
          engine: data.engine || '',
          warning: data.warning || ''
        });
      } else if (data.event === 'error') {
        fatalBackendError = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        chrome.runtime.sendMessage({
          target: 'background',
          type: 'backend-error',
          code: data.code || 'backend_error',
          message: data.message || '後端發生錯誤'
        });
      }
    } catch (e) {
      console.warn("Failed to parse backend message:", e);
    }
  };
  
  ws.onclose = () => {
    console.warn("WebSocket closed.");
    chrome.runtime.sendMessage({
      target: 'background',
      type: 'websocket-disconnected'
    });
    
    // Attempt auto-reconnect if capture is active and not terminated by fatal backend error
    if (mediaStream && !fatalBackendError) {
      console.log(`WebSocket disconnected. Retrying in ${reconnectDelay / 1000}s...`);
      reconnectTimer = setTimeout(() => {
        reconnectDelay = Math.min(reconnectDelay * 2, 16000);
        connectWebSocket();
      }, reconnectDelay);
    }
  };
  
  ws.onerror = (err) => {
    console.error("WebSocket error:", err);
  };
}

function sendConfigToBackend() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      event: 'config',
      ollama_url: config.ollamaUrl,
      model_name: config.modelName,
      deepseek_key: config.deepseekKey,
      min_silence: config.minSilence,
      max_speech: config.maxSpeech,
      source_lang: config.sourceLang,
      target_lang: config.targetLang,
      strict_offline: config.strictOffline === true,
      save_transcript: config.saveTranscript !== false
    }));
  }
}

// Ensure cleanup on window unload
window.addEventListener('unload', () => {
  cleanup();
});

function cleanup() {
  console.log("Cleaning up offscreen contexts...");
  
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  reconnectDelay = 1000;
  
  if (processor) {
    try {
      processor.disconnect();
    } catch (e) {
      console.warn("Error disconnecting processor:", e);
    }
    processor = null;
  }
  
  if (audioContext) {
    try {
      audioContext.close();
    } catch (e) {
      console.warn("Error closing audioContext:", e);
    }
    audioContext = null;
  }
  
  if (playbackContext) {
    try {
      playbackContext.close();
    } catch (e) {
      console.warn("Error closing playbackContext:", e);
    }
    playbackContext = null;
  }
  
  if (mediaStream) {
    try {
      mediaStream.getTracks().forEach(track => {
        try {
          track.onended = null;
          track.stop();
        } catch (err) {
          console.warn("Error stopping track:", err);
        }
      });
    } catch (e) {
      console.warn("Error stopping mediaStream tracks:", e);
    }
    mediaStream = null;
  }
  
  if (ws) {
    try {
      ws.close();
    } catch (e) {
      console.warn("Error closing WebSocket:", e);
    }
    ws = null;
  }
}
