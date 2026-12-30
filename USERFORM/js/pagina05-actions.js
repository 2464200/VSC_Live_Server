(function () {
  const cameraNode = document.getElementById("camera-name-05");
  const recListNode = document.getElementById("recording-list-05");
  const playbackListNode = document.getElementById("recordings-play-list-05");
  const playbackPlayButton = document.getElementById("btn-play-recording-05");
  const playbackPauseButton = document.getElementById("btn-pause-recording-05");
  const playbackStopButton = document.getElementById("btn-stop-recording-05");
  const playbackDeleteButton = document.getElementById("btn-delete-recording-05");
  const webcamShellNode = document.getElementById("webcam-shell-05");
  const webcamSlideNode = document.getElementById("webcam-slide-05");
  const webcamPreviewNode = document.getElementById("webcam-preview-05");
  const webcamSignalNode = document.getElementById("webcam-signal-05");
  const webcamSignalTextNode = document.getElementById("webcam-signal-text-05");
  const secondaryPlayerStateNode = document.getElementById("secondary-player-state-05");
  const recordingElapsedNode = document.getElementById("recording-elapsed-05");
  const recordingSizeNode = document.getElementById("recording-size-05");
  const codecChip = document.getElementById("cam-codec-chip");
  const sizeChip = document.getElementById("cam-size-chip");
  const fpsChip = document.getElementById("cam-fps-chip");
  const vlcChip = document.getElementById("vlc-state-chip");
  const recChip = document.getElementById("rec-state-chip-05");
  const statusNode = document.getElementById("pagina05-status");

  let recording = false;
  let vlcRunning = false;
  let cameraProfiles = [];
  let preferredCameraName = "";
  let availableRecordings = [];
  let selectedRecordingName = "";
  let localPreviewStream = null;
  let localPreviewCameraName = "";
  let previewSuspendedForLive = false;
  let previewSuspendedForRecording = false;
  let secondaryPlayerPollTimer = null;
  let indicatorWarningReason = "";
  let recordingStartedAt = 0;
  let recordingCounterTimer = null;
  let mediaRecorderInstance = null;
  let mediaRecorderStream = null;
  let mediaRecorderOwnedAudioStream = null;
  let mediaRecorderWriteQueue = Promise.resolve();
  let mediaRecorderWriteError = null;
  let mediaRecorderStartedAt = 0;

  const setStatus = (msg) => {
    if (statusNode) {
      statusNode.innerHTML = `<strong>Stato:</strong> ${msg}`;
    }
  };

  const normalizeCell = (value) => String(value ?? "").replace(/^\uFEFF/, "").replace(/\s+/g, " ").trim();

  const normalizeDeviceLabel = (value) => {
    let text = normalizeCell(value).toLowerCase();
    try {
      text = text.normalize("NFD").replace(/\p{Diacritic}/gu, "");
    } catch (_) {
      text = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }
    return text
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  };

  const tokenizeLabel = (value) => normalizeDeviceLabel(value)
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);

  const parseResolution = (value) => {
    const raw = normalizeCell(value);
    const match = raw.match(/^(\d{2,5})\s*[xX]\s*(\d{2,5})$/);
    if (!match) return null;

    const width = Number(match[1]);
    const height = Number(match[2]);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      return null;
    }

    return { width, height };
  };

  const formatRecordingElapsed = (ms) => {
    const safeMs = Math.max(0, Number(ms || 0));
    const totalSeconds = Math.floor(safeMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    if (hours > 0) {
      return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
    }
    return [minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
  };

  const formatMegabytes = (bytes) => {
    const safeBytes = Number(bytes || 0);
    if (!Number.isFinite(safeBytes) || safeBytes <= 0) {
      return "0.00 MB";
    }
    return `${(safeBytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const renderRecordingCounter = ({ elapsedMs = 0, sizeBytes = null, live = false } = {}) => {
    if (recordingElapsedNode) {
      recordingElapsedNode.textContent = formatRecordingElapsed(elapsedMs);
      recordingElapsedNode.classList.toggle("is-live", Boolean(live));
    }
    if (recordingSizeNode && sizeBytes !== null) {
      recordingSizeNode.textContent = formatMegabytes(sizeBytes);
    }
  };

  const stopRecordingCounterTimer = () => {
    if (recordingCounterTimer) {
      clearInterval(recordingCounterTimer);
      recordingCounterTimer = null;
    }
  };

  const startRecordingCounterTimer = () => {
    stopRecordingCounterTimer();
    if (!recording || !recordingStartedAt) {
      renderRecordingCounter({ elapsedMs: 0, live: false });
      return;
    }

    const tick = () => {
      renderRecordingCounter({ elapsedMs: Date.now() - recordingStartedAt, live: true });
    };

    tick();
    recordingCounterTimer = setInterval(tick, 1000);
  };

  const setWebcamSignal = (state, text, warningReason = "") => {
    if (webcamSignalNode) {
      webcamSignalNode.dataset.state = state;
      webcamSignalNode.setAttribute("aria-label", `Spia stato webcam secondaria: ${text}`);
      if (warningReason) {
        webcamSignalNode.title = warningReason;
      } else {
        webcamSignalNode.removeAttribute("title");
      }
    }
    if (webcamSignalTextNode) {
      webcamSignalTextNode.textContent = text;
    }
    indicatorWarningReason = warningReason;
  };

  const refreshWebcamSignal = ({ warningReason = indicatorWarningReason } = {}) => {
    if (warningReason) {
      setWebcamSignal("warning", "Anomalia", warningReason);
      return;
    }

    if (vlcRunning) {
      setWebcamSignal("live", "Live monitor 2");
      return;
    }

    setWebcamSignal("idle", "Riposo");
  };

  const parseCsvRows = (text) => {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      const next = text[i + 1];

      if (ch === '"') {
        if (inQuotes && next === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }

      if (ch === "," && !inQuotes) {
        row.push(cell);
        cell = "";
        continue;
      }

      if ((ch === "\n" || ch === "\r") && !inQuotes) {
        if (ch === "\r" && next === "\n") i += 1;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
        continue;
      }

      cell += ch;
    }

    if (cell.length || row.length) {
      row.push(cell);
      rows.push(row);
    }

    return rows;
  };

  const mapCameraCsvToProfiles = (csvText) => {
    const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ""));
    if (!rows.length) return [];

    const headers = rows[0].map((h) => normalizeCell(h).toLowerCase());
    const byHeader = (source, names) => {
      for (const name of names) {
        const idx = headers.indexOf(name);
        if (idx >= 0) return normalizeCell(source[idx]);
      }
      return "";
    };

    return rows
      .slice(1)
      .map((source) => {
        const name = byHeader(source, ["value"]);
        if (!name) return null;

        const isDefaultRaw = byHeader(source, ["is-default", "isdefault"]);
        const isEnabledRaw = byHeader(source, ["is-enabled", "isenabled"]);
        const isEnabled = !["0", "false", "no", "n"].includes(normalizeCell(isEnabledRaw).toLowerCase());
        if (!isEnabled) return null;

        return {
          name,
          codec: byHeader(source, ["codifica", "codec", "last-codec"]),
          size: byHeader(source, ["dshow-size", "size", "dshowsize", "last-size"]),
          fps: byHeader(source, ["dshow-fps", "fps", "dshowfps", "last-fps"]),
          label: byHeader(source, ["elenco webcam", "label", "descrizione"]),
          isDefault: ["1", "true", "yes", "y", "si"].includes(normalizeCell(isDefaultRaw).toLowerCase())
        };
      })
      .filter(Boolean);
  };

  const fetchJson = async (url, options = {}) => {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      ...options
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false || data?.success === false) {
      const err = data?.error || `HTTP ${response.status}`;
      throw new Error(err);
    }
    return data;
  };

  const isElectronVideoPlayerAvailable = () => {
    return Boolean(window.electronAPI && window.electronAPI.videoPlayer && typeof window.electronAPI.videoPlayer.play === "function");
  };

  const setPreviewMode = (live) => {
    if (webcamShellNode) {
      webcamShellNode.classList.toggle("is-live", Boolean(live));
      webcamShellNode.classList.toggle("is-suspended", Boolean(previewSuspendedForLive || previewSuspendedForRecording));
    }
    if (webcamSlideNode) {
      webcamSlideNode.classList.toggle("p05-hidden", Boolean(live));
    }
    if (webcamPreviewNode) {
      webcamPreviewNode.classList.toggle("p05-hidden", !live);
    }
  };

  const stopLocalPreview = () => {
    if (localPreviewStream) {
      localPreviewStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (_) {
          // Ignore track stop errors.
        }
      });
      localPreviewStream = null;
    }

    if (webcamPreviewNode) {
      webcamPreviewNode.pause();
      webcamPreviewNode.srcObject = null;
    }
    localPreviewCameraName = "";
    setPreviewMode(false);
    refreshWebcamSignal();
  };

  const suspendPreviewForElectronLive = () => {
    previewSuspendedForLive = true;
    stopLocalPreview();
    if (webcamShellNode) {
      webcamShellNode.classList.add("is-suspended");
    }
  };

  const resumePreviewAfterElectronLive = async () => {
    previewSuspendedForLive = false;
    if (webcamShellNode) {
      webcamShellNode.classList.remove("is-suspended");
    }
    return ensurePreviewForSelectedCamera({ silent: true });
  };

  const suspendPreviewForRecording = () => {
    previewSuspendedForRecording = true;
    stopLocalPreview();
    webcamShellNode?.classList.add("is-suspended");
  };

  const resumePreviewAfterRecording = async () => {
    previewSuspendedForRecording = false;
    setPreviewMode(false);
    if (previewSuspendedForLive || vlcRunning) return false;
    return ensurePreviewForSelectedCamera({ silent: true });
  };

  const setSecondaryPlayerState = (text) => {
    if (!secondaryPlayerStateNode) return;
    secondaryPlayerStateNode.innerHTML = `<strong>Monitor secondario:</strong><br />${text}`;
  };

  const refreshSecondaryPlayerState = async () => {
    try {
      const out = await fetchJson("/api/userform/pagina05/electron/player/state");
      const playerState = out?.playerState || {};
      if (playerState.active) {
        const detail = playerState.mode === "webcam-live"
          ? `Live Electron attivo${playerState.cameraName ? ` (${playerState.cameraName})` : ""}.`
          : `Riproduzione file attiva${playerState.url ? ` (${String(playerState.url).split("/").pop()})` : ""}.`;
        setSecondaryPlayerState(detail);
        vlcRunning = playerState.mode === "webcam-live";
        if (vlcChip) {
          vlcChip.textContent = vlcRunning ? "LIVE: ON (ELECTRON)" : "VLC: OFF";
        }
        refreshWebcamSignal({ warningReason: "", vlcRunning });
      } else if (playerState.lastEvent === "stop-requested") {
        setSecondaryPlayerState("Player Electron fermato correttamente.");
        vlcRunning = false;
        if (vlcChip) vlcChip.textContent = "LIVE: OFF";
        refreshWebcamSignal({ warningReason: "", vlcRunning: false });
      } else if (playerState.lastEvent === "ended") {
        setSecondaryPlayerState("Riproduzione su monitor secondario completata.");
        vlcRunning = false;
        if (vlcChip) vlcChip.textContent = "LIVE: OFF";
        refreshWebcamSignal({ warningReason: "", vlcRunning: false });
      } else {
        setSecondaryPlayerState("Stato player Electron in attesa.");
        vlcRunning = false;
        if (vlcChip) vlcChip.textContent = "LIVE: OFF";
        refreshWebcamSignal({ warningReason: "", vlcRunning: false });
      }
    } catch (error) {
      setSecondaryPlayerState("Player Electron non raggiungibile.");
      vlcRunning = false;
      if (vlcChip) vlcChip.textContent = "VLC: OFF";
      refreshWebcamSignal({ warningReason: error?.message || "Player Electron non raggiungibile" });
    }
  };

  const startSecondaryPlayerPolling = () => {
    if (secondaryPlayerPollTimer) {
      clearInterval(secondaryPlayerPollTimer);
    }
    secondaryPlayerPollTimer = setInterval(() => {
      refreshSecondaryPlayerState().catch(() => null);
    }, 2000);
  };

  const findMatchingVideoDevice = async (cameraName, cameraLabel = "") => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const videos = devices.filter((item) => item.kind === "videoinput");
    if (!videos.length) {
      return { deviceId: "", label: "", confidence: 0 };
    }

    const candidates = [cameraName, cameraLabel]
      .map((item) => normalizeCell(item))
      .filter(Boolean);

    if (!candidates.length) {
      return {
        deviceId: videos[0].deviceId,
        label: normalizeCell(videos[0].label),
        confidence: 0.2
      };
    }

    const candidateTokens = [...new Set(candidates.flatMap((item) => tokenizeLabel(item)))];
    const candidateNormalized = candidates.map((item) => normalizeDeviceLabel(item)).filter(Boolean);

    const scored = videos.map((item) => {
      const label = normalizeCell(item.label);
      const normalizedLabel = normalizeDeviceLabel(label);
      const labelTokens = tokenizeLabel(label);

      let score = 0;
      if (normalizedLabel && candidateNormalized.includes(normalizedLabel)) {
        score += 120;
      }

      if (normalizedLabel && candidateNormalized.some((src) => normalizedLabel.includes(src) || src.includes(normalizedLabel))) {
        score += 45;
      }

      if (candidateTokens.length && labelTokens.length) {
        const shared = labelTokens.filter((token) => candidateTokens.includes(token)).length;
        const ratio = shared / Math.max(candidateTokens.length, labelTokens.length);
        score += Math.round(ratio * 100);
      }

      return {
        deviceId: item.deviceId,
        label,
        score
      };
    }).sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (best && best.score > 0) {
      return {
        deviceId: best.deviceId,
        label: best.label,
        confidence: Math.min(1, best.score / 120)
      };
    }

    return {
      deviceId: videos[0].deviceId,
      label: normalizeCell(videos[0].label),
      confidence: 0.2
    };
  };

  const getUserMediaWithTimeout = async (constraints, timeoutMs = 5000) => {
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error("timeout accesso webcam"));
      }, timeoutMs);
    });
    return Promise.race([
      navigator.mediaDevices.getUserMedia(constraints),
      timeoutPromise
    ]);
  };

  const getElectronWebcamRecorder = () => {
    const api = window.electronAPI?.webcamRecorder;
    return api
      && typeof api.startCapture === "function"
      && typeof api.writeChunk === "function"
      && typeof api.stopCapture === "function"
      && typeof api.cancelCapture === "function"
      ? api
      : null;
  };

  const findMatchingAudioDevice = async (cameraName, cameraLabel = "") => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const audios = devices.filter((item) => item.kind === "audioinput");
    if (!audios.length) return { deviceId: "", label: "", confidence: 0 };

    const candidates = [cameraName, cameraLabel]
      .map((item) => normalizeCell(item))
      .filter(Boolean);
    const candidateTokens = [...new Set(candidates.flatMap((item) => tokenizeLabel(item)))];
    const candidateNormalized = candidates.map((item) => normalizeDeviceLabel(item)).filter(Boolean);
    const scored = audios.map((item) => {
      const label = normalizeCell(item.label);
      const normalizedLabel = normalizeDeviceLabel(label);
      const labelTokens = tokenizeLabel(label);
      let score = 0;
      if (normalizedLabel && candidateNormalized.some((source) => normalizedLabel.includes(source) || source.includes(normalizedLabel))) {
        score += 100;
      }
      score += labelTokens.filter((token) => candidateTokens.includes(token)).length * 20;
      return { deviceId: item.deviceId, label, score };
    }).sort((left, right) => right.score - left.score);
    const best = scored[0];
    return best?.score > 0
      ? { deviceId: best.deviceId, label: best.label, confidence: Math.min(1, best.score / 100) }
      : { deviceId: audios[0].deviceId, label: normalizeCell(audios[0].label), confidence: 0.2 };
  };

  const stopMediaRecorder = (recorder) => {
    if (!recorder || recorder.state === "inactive") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        recorder.removeEventListener("stop", onStop);
        reject(new Error("Timeout durante l'arresto di MediaRecorder."));
      }, 10000);
      const onStop = () => {
        clearTimeout(timeout);
        resolve();
      };
      recorder.addEventListener("stop", onStop, { once: true });
      try {
        recorder.stop();
      } catch (error) {
        clearTimeout(timeout);
        recorder.removeEventListener("stop", onStop);
        reject(error);
      }
    });
  };

  const startElectronMediaCapture = async (payload) => {
    const api = getElectronWebcamRecorder();
    if (!api) throw new Error("Registrazione MediaRecorder Electron non disponibile.");
    if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
      throw new Error("Acquisizione webcam e microfono non supportata in questo runtime.");
    }
    if (typeof window.MediaRecorder !== "function") {
      throw new Error("MediaRecorder non disponibile in questo runtime Electron.");
    }

    let videoTrack = localPreviewStream?.getVideoTracks?.().find((track) => track.readyState === "live");
    if (!videoTrack) {
      await ensurePreviewForSelectedCamera({ silent: false });
      videoTrack = localPreviewStream?.getVideoTracks?.().find((track) => track.readyState === "live");
    }
    if (!videoTrack) throw new Error("La preview non contiene una traccia video attiva della webcam selezionata.");

    const warmupAudioStream = await getUserMediaWithTimeout({ video: false, audio: true });
    warmupAudioStream.getTracks().forEach((track) => track.stop());
    const cameraMatch = await findMatchingVideoDevice(payload.cameraName, payload.label);
    if (!cameraMatch.deviceId || cameraMatch.confidence <= 0.2) {
      throw new Error(`Non è stato possibile identificare con certezza la webcam selezionata: ${payload.cameraName}.`);
    }
    const previewDeviceId = videoTrack.getSettings?.().deviceId || "";
    if (previewDeviceId && previewDeviceId !== cameraMatch.deviceId) {
      throw new Error(`La preview attiva non corrisponde alla webcam selezionata: ${payload.cameraName}.`);
    }
    const audioMatch = await findMatchingAudioDevice(payload.cameraName, payload.label);
    if (!audioMatch.deviceId) {
      throw new Error(`Nessun microfono disponibile per la webcam selezionata: ${payload.cameraName}.`);
    }

    const audioStream = await getUserMediaWithTimeout({
      video: false,
      audio: {
        deviceId: { exact: audioMatch.deviceId },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true
      }
    }, 10000);
    const audioTrack = audioStream.getAudioTracks()[0];
    if (!audioTrack) {
      audioStream.getTracks().forEach((track) => track.stop());
      throw new Error("Il microfono selezionato non ha fornito una traccia audio.");
    }

    let stream;
    try {
      stream = new window.MediaStream([videoTrack, audioTrack]);
    } catch (error) {
      audioStream.getTracks().forEach((track) => track.stop());
      throw new Error(`Impossibile combinare le tracce selezionate: ${error.message}`);
    }
    const Recorder = window.MediaRecorder;
    const mimeType = [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=avc1,mp4a.40.2",
      "video/mp4",
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9,opus",
      "video/webm"
    ].find((candidate) => Recorder.isTypeSupported(candidate));
    if (!mimeType) {
      audioStream.getTracks().forEach((track) => track.stop());
      throw new Error("MediaRecorder non supporta un formato MP4 o WebM con audio.");
    }

    let sinkStarted = false;
    let recorder = null;
    try {
      const sink = await api.startCapture({
        cameraName: normalizeCell(videoTrack.label) || payload.cameraName,
        audioDeviceName: normalizeCell(audioTrack.label) || audioMatch.label,
        mimeType
      });
      if (!sink?.ok) throw new Error(sink?.error || "Impossibile inizializzare il file di registrazione.");
      sinkStarted = true;

      let resolveFirstChunk;
      let rejectFirstChunk;
      let firstChunkWritten = false;
      const firstChunkPersisted = new Promise((resolve, reject) => {
        resolveFirstChunk = resolve;
        rejectFirstChunk = reject;
      });
      mediaRecorderWriteQueue = Promise.resolve();
      mediaRecorderWriteError = null;
      mediaRecorderOwnedAudioStream = audioStream;
      recorder = new Recorder(stream, {
        mimeType,
        videoBitsPerSecond: 4000000,
        audioBitsPerSecond: 128000
      });
      mediaRecorderInstance = recorder;
      mediaRecorderStream = stream;
      recorder.addEventListener("dataavailable", (event) => {
        if (!event.data?.size) return;
        mediaRecorderWriteQueue = mediaRecorderWriteQueue.then(async () => {
          if (mediaRecorderWriteError) throw mediaRecorderWriteError;
          const result = await api.writeChunk(await event.data.arrayBuffer());
          if (!result?.ok) throw new Error(result?.error || "Scrittura chunk MediaRecorder non riuscita.");
          if (!firstChunkWritten) {
            firstChunkWritten = true;
            resolveFirstChunk();
          }
        }).catch((error) => {
          mediaRecorderWriteError = error;
          rejectFirstChunk(error);
          if (recorder.state !== "inactive") {
            try {
              recorder.stop();
            } catch (stopError) {
              mediaRecorderWriteError = new Error(`${error.message} Arresto MediaRecorder non riuscito: ${stopError.message}`);
            }
          }
        });
      });
      recorder.addEventListener("error", (event) => {
        const error = new Error(event.error?.message || "MediaRecorder ha segnalato un errore.");
        mediaRecorderWriteError = error;
        rejectFirstChunk(error);
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch (stopError) {
            mediaRecorderWriteError = new Error(`${error.message} Arresto MediaRecorder non riuscito: ${stopError.message}`);
          }
        }
      });
      recorder.start(500);
      mediaRecorderStartedAt = Date.now();

      let firstChunkTimeout;
      try {
        await Promise.race([
          firstChunkPersisted,
          new Promise((_, reject) => {
            firstChunkTimeout = setTimeout(() => reject(new Error("Nessun chunk video/audio ricevuto da MediaRecorder.")), 10000);
          })
        ]);
      } finally {
        clearTimeout(firstChunkTimeout);
      }
      return {
        ...sink,
        startedAt: mediaRecorderStartedAt,
        recordingMode: "electron-media-recorder",
        mimeType,
        cameraName: normalizeCell(videoTrack.label) || payload.cameraName,
        audioDeviceName: normalizeCell(audioTrack.label) || audioMatch.label
      };
    } catch (error) {
      const cleanupErrors = [];
      try { await stopMediaRecorder(recorder); } catch (cleanupError) { cleanupErrors.push(cleanupError.message); }
      try { await mediaRecorderWriteQueue; } catch (cleanupError) { cleanupErrors.push(cleanupError.message); }
      audioStream.getTracks().forEach((track) => track.stop());
      if (sinkStarted) {
        try {
          const result = await api.cancelCapture();
          if (!result?.ok) throw new Error(result?.error || "Annullamento del file incompleto non riuscito.");
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError.message);
        }
      }
      mediaRecorderInstance = null;
      mediaRecorderStream = null;
      mediaRecorderOwnedAudioStream = null;
      mediaRecorderStartedAt = 0;
      mediaRecorderWriteError = null;
      if (cleanupErrors.length) {
        throw new Error(`${error.message} Pulizia registrazione incompleta: ${cleanupErrors.join("; ")}`);
      }
      throw error;
    }
  };

  const stopElectronMediaCapture = async () => {
    const api = getElectronWebcamRecorder();
    if (!api) throw new Error("Registrazione MediaRecorder Electron non disponibile.");
    const recorder = mediaRecorderInstance;
    try {
      await stopMediaRecorder(recorder);
      await mediaRecorderWriteQueue;
      const writeError = mediaRecorderWriteError;
      const result = await api.stopCapture();
      if (!result?.ok) throw new Error(result?.error || "Finalizzazione MP4 non riuscita.");
      if (writeError) throw new Error(`Errore scrittura chunk: ${writeError.message}`);
      return result;
    } finally {
      mediaRecorderOwnedAudioStream?.getTracks().forEach((track) => track.stop());
      mediaRecorderInstance = null;
      mediaRecorderStream = null;
      mediaRecorderOwnedAudioStream = null;
      mediaRecorderStartedAt = 0;
      mediaRecorderWriteError = null;
    }
  };

  const startLocalPreview = async (payload) => {
    if (!webcamPreviewNode || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Anteprima webcam non supportata in questo browser/runtime.");
    }

    stopLocalPreview();

    // Warmup permission ensures device labels are available for matching by name.
    const warmupStream = await getUserMediaWithTimeout({ video: true, audio: false });
    warmupStream.getTracks().forEach((track) => track.stop());

    const resolution = parseResolution(payload.size);
    const match = await findMatchingVideoDevice(payload.cameraName, payload.label);
    const baseVideoConstraints = {
      ...(Number(payload.fps) > 0 ? { frameRate: { ideal: Number(payload.fps) } } : {}),
      ...(resolution ? { width: { ideal: resolution.width }, height: { ideal: resolution.height } } : {})
    };

    const candidateConstraints = [
      {
        audio: false,
        video: {
          ...baseVideoConstraints,
          ...(match.deviceId ? { deviceId: { exact: match.deviceId } } : {})
        }
      },
      {
        audio: false,
        video: {
          ...(Number(payload.fps) > 0 ? { frameRate: { ideal: Number(payload.fps) } } : {}),
          ...(match.deviceId ? { deviceId: { exact: match.deviceId } } : {})
        }
      },
      {
        audio: false,
        video: {
          ...(match.deviceId ? { deviceId: { exact: match.deviceId } } : {})
        }
      },
      {
        audio: false,
        video: {
          ...baseVideoConstraints
        }
      },
      {
        audio: false,
        video: true
      }
    ];

    localPreviewStream = null;
    let lastError = null;

    for (const constraints of candidateConstraints) {
      try {
        localPreviewStream = await getUserMediaWithTimeout(constraints);
        break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!localPreviewStream) {
      throw new Error(lastError?.message || "Impossibile avviare anteprima webcam");
    }

    const selectedTrack = localPreviewStream.getVideoTracks?.()[0];
    const selectedLabel = normalizeCell(selectedTrack?.label || match.label || payload.cameraName);

    webcamPreviewNode.srcObject = localPreviewStream;
    await webcamPreviewNode.play().catch(() => null);
    localPreviewCameraName = selectedLabel || normalizeCell(payload.cameraName);
    setPreviewMode(true);
  };

  const buildProbeConstraints = async (payload) => {
    const resolution = parseResolution(payload.size);
    const match = await findMatchingVideoDevice(payload.cameraName, payload.label);
    return {
      audio: false,
      video: {
        ...(Number(payload.fps) > 0 ? { frameRate: { ideal: Number(payload.fps) } } : {}),
        ...(resolution ? { width: { ideal: resolution.width }, height: { ideal: resolution.height } } : {}),
        ...(match.deviceId ? { deviceId: { exact: match.deviceId } } : {})
      }
    };
  };

  const refreshProfile = () => {
    const selected = cameraProfiles.find((c) => c.name === cameraNode?.value);
    if (!selected) {
      return;
    }
    if (codecChip) codecChip.textContent = `Codec: ${selected.codec}`;
    if (sizeChip) sizeChip.textContent = `Size: ${selected.size}`;
    if (fpsChip) fpsChip.textContent = `FPS: ${selected.fps}`;
    setStatus(`ComboBox2_Change: profilo camera applicato a ${selected.name}`);
  };

  const renderRecordingList = (mkv = []) => {
    if (!recListNode) return;
    recListNode.innerHTML = "";
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = mkv.length ? "Seleziona file" : "Nessun file MKV";
    recListNode.appendChild(empty);
    mkv.forEach((item) => {
      const o = document.createElement("option");
      o.value = item.name;
      o.textContent = item.name;
      recListNode.appendChild(o);
    });
  };

  const markSelectedRecording = (fileName) => {
    selectedRecordingName = fileName || "";

    if (playbackListNode) {
      playbackListNode.querySelectorAll("li[data-name]").forEach((li) => {
        li.classList.toggle("is-active", li.dataset.name === selectedRecordingName);
      });
    }

    if (recListNode && selectedRecordingName) {
      const option = Array.from(recListNode.options).find((item) => item.value === selectedRecordingName);
      if (option) {
        recListNode.value = selectedRecordingName;
      }
    }
    [playbackPlayButton, playbackDeleteButton].forEach((button) => {
      if (button) button.disabled = !selectedRecordingName;
    });
  };

  const playRecordingOnSecondary = async (fileName) => {
    const entry = availableRecordings.find((item) => item.name === fileName);
    if (!entry) {
      setStatus("File registrazione non trovato nella lista aggiornata.");
      return;
    }

    const fileUrl = entry.publicUrl
      ? `${window.location.origin}${entry.publicUrl}`
      : `${window.location.origin}/userform-recordings/${encodeURIComponent(entry.name)}`;

    const result = isElectronVideoPlayerAvailable()
      ? await window.electronAPI.videoPlayer.play({ url: fileUrl })
      : await fetchJson("/api/userform/pagina05/electron/player/play", {
          method: "POST",
          body: JSON.stringify({ url: fileUrl })
        });

    if (!result?.success) {
      throw new Error(result?.error || "Riproduzione Electron non riuscita");
    }
  };

  const renderPlaybackList = (files = []) => {
    if (!playbackListNode) return;

    playbackListNode.innerHTML = "";
    if (!files.length) {
      selectedRecordingName = "";
      [playbackPlayButton, playbackDeleteButton].forEach((button) => {
        if (button) button.disabled = true;
      });
      const li = document.createElement("li");
      li.textContent = "Nessuna registrazione disponibile";
      li.style.cursor = "default";
      playbackListNode.appendChild(li);
      return;
    }

    files.forEach((item) => {
      const li = document.createElement("li");
      li.dataset.name = item.name;
      const when = item.mtimeMs ? new Date(item.mtimeMs).toLocaleString("it-IT") : "";
      li.title = when ? `${item.name} | ${when}` : item.name;
      li.textContent = when ? `${item.name} - ${when}` : item.name;

      li.addEventListener("click", () => {
        markSelectedRecording(item.name);
      });

      li.addEventListener("dblclick", async () => {
        try {
          markSelectedRecording(item.name);
          await playRecordingOnSecondary(item.name);
          await refreshSecondaryPlayerState();
          setStatus(`Riproduzione su monitor secondario avviata: ${item.name}`);
        } catch (error) {
          setStatus(`Errore riproduzione secondaria: ${error.message}`);
        }
      });

      playbackListNode.appendChild(li);
    });

    const currentStillExists = files.some((item) => item.name === selectedRecordingName);
    if (!currentStillExists) {
      selectedRecordingName = files[0].name;
    }
    markSelectedRecording(selectedRecordingName);
  };

  const syncState = async () => {
    const state = await fetchJson("/api/userform/pagina05/state");
    const recorderApi = window.electronAPI?.webcamRecorder;
    if (typeof recorderApi?.getState === "function") {
      const mediaState = await recorderApi.getState();
      if (!mediaState?.ok) throw new Error(mediaState?.error || "Impossibile leggere lo stato MediaRecorder.");
      state.recording = mediaState.recording;
    }
    recording = Boolean(state?.recording?.recording);
    recordingStartedAt = Number(mediaRecorderStartedAt || state?.recording?.startedAt || 0);
    vlcRunning = Boolean(state?.liveVlc?.alive);
    if (recChip) recChip.textContent = recording ? "REC: ON" : "REC: OFF";
    if (vlcChip) vlcChip.textContent = vlcRunning ? "VLC: ON" : "VLC: OFF";
    if (recording && recordingStartedAt) {
      startRecordingCounterTimer();
    } else {
      stopRecordingCounterTimer();
      renderRecordingCounter({ elapsedMs: 0, live: false });
    }
    refreshWebcamSignal({ warningReason: "" });
    return state;
  };

  const refreshRecList = async () => {
    const files = await fetchJson("/api/userform/pagina05/files");
    renderRecordingList(files?.mkvFiles || []);
    availableRecordings = files?.allFiles || [];
    renderPlaybackList(availableRecordings);
    return files;
  };

  playbackPlayButton?.addEventListener("click", async () => {
    if (!selectedRecordingName) return setStatus("Seleziona prima una registrazione.");
    try {
      await playRecordingOnSecondary(selectedRecordingName);
      await refreshSecondaryPlayerState();
      setStatus(`Riproduzione avviata: ${selectedRecordingName}`);
    } catch (error) {
      setStatus(`Errore riproduzione: ${error.message}`);
    }
  });

  playbackPauseButton?.addEventListener("click", async () => {
    try {
      const result = isElectronVideoPlayerAvailable()
        ? await window.electronAPI.videoPlayer.pause()
        : await fetchJson("/api/userform/pagina05/electron/player/pause", { method: "POST", body: "{}" });
      if (result?.success === false || result?.ok === false) throw new Error(result.error || "Pausa non riuscita");
      setStatus("Pausa/ripresa richiesta al player sul monitor secondario.");
    } catch (error) {
      setStatus(`Errore pausa: ${error.message}`);
    }
  });

  playbackStopButton?.addEventListener("click", async () => {
    try {
      const result = isElectronVideoPlayerAvailable()
        ? await window.electronAPI.videoPlayer.stop()
        : await fetchJson("/api/userform/pagina05/electron/live/stop", { method: "POST", body: "{}" });
      if (result?.success === false || result?.ok === false) throw new Error(result.error || "Stop non riuscito");
      await refreshSecondaryPlayerState();
      setStatus("Riproduzione fermata.");
    } catch (error) {
      setStatus(`Errore stop: ${error.message}`);
    }
  });

  playbackDeleteButton?.addEventListener("click", async () => {
    if (!selectedRecordingName) return setStatus("Seleziona prima una registrazione da cancellare.");
    const fileName = selectedRecordingName;
    if (!(await window.AppDialog.confirm(`Cancellare definitivamente la registrazione "${fileName}"?`))) return;
    try {
      await fetchJson(`/api/userform/pagina05/files/${encodeURIComponent(fileName)}`, { method: "DELETE" });
      selectedRecordingName = "";
      await refreshRecList();
      setStatus(`Registrazione cancellata: ${fileName}`);
    } catch (error) {
      setStatus(`Errore cancellazione: ${error.message}`);
    }
  });

  const loadCameraProfiles = async () => {
    let cameras = [];
    let defaultCameraName = "";

    try {
      const data = await fetchJson("/api/userform/pagina05/cameras");
      cameras = data?.cameras || [];
      defaultCameraName = normalizeCell(data?.defaultCameraName || "");
    } catch (_) {
      cameras = [];
      defaultCameraName = "";
    }

    if (!cameras.length) {
      const csvCandidates = [
        "/Bordero/data/get-camera-name.csv",
        "../../Bordero/data/get-camera-name.csv",
        "../Bordero/data/get-camera-name.csv"
      ];

      for (const csvUrl of csvCandidates) {
        try {
          const response = await fetch(`${csvUrl}?t=${Date.now()}`, { cache: "no-store" });
          if (!response.ok) continue;
          const csvText = await response.text();
          const parsed = mapCameraCsvToProfiles(csvText);
          if (parsed.length) {
            cameras = parsed;
            break;
          }
        } catch (_) {
          // Try next candidate path.
        }
      }
    }

    cameraProfiles = cameras;
    const csvDefault = cameraProfiles.find((item) => item.isDefault)?.name || "";
    preferredCameraName = defaultCameraName || csvDefault;

    if (!cameraNode) return;
    cameraNode.innerHTML = "";
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = cameraProfiles.length ? "Seleziona telecamera" : "Nessuna telecamera disponibile";
    cameraNode.appendChild(placeholder);

    cameraProfiles.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.name;
      opt.textContent = c.label ? `${c.name} - ${c.label}` : c.name;
      cameraNode.appendChild(opt);
    });

    if (cameraProfiles.length) {
      const hasPreferred = preferredCameraName && cameraProfiles.some((item) => item.name === preferredCameraName);
      cameraNode.value = hasPreferred ? preferredCameraName : cameraProfiles[0].name;
    } else {
      cameraNode.value = "";
    }

    refreshProfile();

    if (!cameraProfiles.length) {
      setStatus("Impossibile caricare le webcam da API/CSV.");
      refreshWebcamSignal({ warningReason: "Nessuna webcam disponibile da API o CSV" });
    }
  };

  const selectedProfilePayload = () => {
    const profile = cameraProfiles.find((c) => c.name === cameraNode?.value) || {};
    return {
      cameraName: cameraNode?.value || "",
      codec: profile.codec || "",
      size: profile.size || "",
      fps: profile.fps || "",
      label: profile.label || "",
      recordingMode: "native-then-mp4"
    };
  };

  const persistSelectedCameraProfile = async ({ asDefault = true, lastStatus = "selected", lastMode = "preview" } = {}) => {
    const payload = selectedProfilePayload();
    if (!payload.cameraName) {
      return;
    }
    await fetchJson("/api/userform/pagina05/cameras/profile/save", {
      method: "POST",
      body: JSON.stringify({
        cameraName: payload.cameraName,
        codec: payload.codec,
        size: payload.size,
        fps: payload.fps,
        label: payload.label,
        isDefault: asDefault,
        lastMode,
        lastStatus,
        lastSize: payload.size,
        lastFps: payload.fps,
        lastCodec: payload.codec,
        touchNow: true
      })
    }).catch(() => ({}));
  };

  const ensurePreviewForSelectedCamera = async ({ silent = true } = {}) => {
    const payload = selectedProfilePayload();
    if (!payload.cameraName) {
      stopLocalPreview();
      refreshWebcamSignal({ warningReason: "" });
      return false;
    }

    const hasLiveTrack = Boolean(localPreviewStream?.getTracks?.().some((track) => track.readyState === "live"));
    const alreadyMatching = hasLiveTrack && normalizeCell(localPreviewCameraName) === normalizeCell(payload.cameraName);
    if (alreadyMatching) {
      setPreviewMode(true);
      if (!silent) {
        setStatus(`Preview webcam attiva: ${payload.cameraName}`);
      }
      refreshWebcamSignal({ warningReason: "" });
      return true;
    }

    try {
      await startLocalPreview(payload);
      if (!silent) {
        setStatus(`Preview webcam attiva: ${payload.cameraName}`);
      }
      refreshWebcamSignal({ warningReason: "" });
      return true;
    } catch (error) {
      if (!silent) {
        setStatus(`Preview webcam non disponibile per ${payload.cameraName}: ${error.message}`);
      }
      refreshWebcamSignal({ warningReason: `Preview webcam non disponibile: ${error.message}` });
      return false;
    }
  };

  const probeSelectedCameraLocally = async () => {
    const payload = selectedProfilePayload();
    if (!payload.cameraName) {
      return {
        ok: false,
        skipped: false,
        message: "nessuna webcam selezionata"
      };
    }

    if (previewSuspendedForLive || vlcRunning) {
      return {
        ok: true,
        skipped: true,
        message: "verifica camera saltata per non interferire con il live sul monitor 2"
      };
    }

    const hasLiveTrack = Boolean(localPreviewStream?.getTracks?.().some((track) => track.readyState === "live"));
    const alreadyMatching = hasLiveTrack && normalizeCell(localPreviewCameraName) === normalizeCell(payload.cameraName);
    if (alreadyMatching) {
      return {
        ok: true,
        skipped: false,
        message: `preview locale gia attiva su ${payload.cameraName}`
      };
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      return {
        ok: false,
        skipped: false,
        message: "getUserMedia non disponibile in questo runtime"
      };
    }

    const constraints = await buildProbeConstraints(payload);

    const probeStream = await getUserMediaWithTimeout(constraints, 3500);
    probeStream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch (_) {
        // Ignore track stop errors.
      }
    });

    return {
      ok: true,
      skipped: false,
      message: `accesso locale webcam OK (${payload.cameraName})`
    };
  };

  if (cameraNode) {
    cameraNode.addEventListener("change", async () => {
      refreshProfile();
      await ensurePreviewForSelectedCamera({ silent: false });
      await persistSelectedCameraProfile({ asDefault: true, lastStatus: "preview-active" });
    });
  }

  document.getElementById("btn-rec-start-05")?.addEventListener("click", async () => {
    try {
      if (recording) {
        setStatus("Registrazione gia attiva.");
        return;
      }
      if (vlcRunning || previewSuspendedForLive) {
        setStatus("Ferma prima la ripresa video in diretta sul monitor secondario.");
        return;
      }
      const payload = selectedProfilePayload();
      let out;
      if (getElectronWebcamRecorder()) {
        out = await startElectronMediaCapture(payload);
      } else {
        suspendPreviewForRecording();
        out = await fetchJson("/api/userform/pagina05/recording/start", {
            method: "POST",
            body: JSON.stringify(payload)
          });
      }
      recording = true;
      recordingStartedAt = Number(out?.startedAt || Date.now());
      if (recChip) recChip.textContent = "REC: ON";
      startRecordingCounterTimer();
      await refreshRecList();
      const modeText = out.recordingMode === "electron-media-recorder"
        ? "Electron MediaRecorder, conversione verificata in MP4 allo stop"
        : out.recordingMode === "native-then-mp4"
          ? "nativo con conversione automatica in MP4 allo stop"
          : "MP4 diretto";
      const audioText = out.audioDeviceName ? ` Audio: ${out.audioDeviceName}.` : "";
      setStatus(`Registrazione avviata (${modeText}): ${out.fileName}.${audioText} Destinazione: ${out.recordingDir || out.targetFilePath || "cartella VSC_WEBCAM"}`);
    } catch (error) {
      const state = await syncState().catch(() => null);
      if (!state?.recording?.recording) await resumePreviewAfterRecording().catch(() => null);
      await refreshRecList().catch(() => null);
      setStatus(`Errore StartRecording: ${error.message}`);
    }
  });

  document.getElementById("btn-rec-stop-05")?.addEventListener("click", async () => {
    try {
      const out = getElectronWebcamRecorder()
        ? await stopElectronMediaCapture()
        : await fetchJson("/api/userform/pagina05/recording/stop", {
            method: "POST",
            body: JSON.stringify({})
          });
      recording = false;
      stopRecordingCounterTimer();
      if (recChip) recChip.textContent = "REC: OFF";
      await resumePreviewAfterRecording();
      await persistSelectedCameraProfile({ asDefault: true, lastStatus: out.stopped ? "completed" : "not-active", lastMode: "recording" });
      await refreshRecList();
      if (out.stopped) {
        const finalPath = String(out.finalFilePath || out.filePath || out.targetFilePath || "");
        const savedName = String(out.finalFileName || finalPath.split(/[\\/]/).pop() || "file registrato");
        const sizeKb = Number(out.fileSizeBytes || 0) > 0 ? ` (${Math.max(1, Math.round(Number(out.fileSizeBytes || 0) / 1024))} KB)` : "";
        const elapsedMs = Number(out.durationMs || (recordingStartedAt ? Date.now() - recordingStartedAt : 0));
        renderRecordingCounter({ elapsedMs, sizeBytes: Number(out.fileSizeBytes || 0), live: false });
        recordingStartedAt = 0;
        const verifyNote = out.verificationNote ? ` ${out.verificationNote}` : "";
        const durationNote = out.durationVerified
          ? ` Durata misurata: ${formatRecordingElapsed(Number(out.mediaDurationMs || 0))}; timer ripresa: ${formatRecordingElapsed(elapsedMs)}.`
          : "";
        if (out.conversion?.ok && out.fileVerified && (out.recordingMode !== "electron-media-recorder" || out.durationVerified)) {
          setStatus(`Registrazione terminata. MP4 con audio/video verificati: ${savedName}${sizeKb} in ${finalPath}.${durationNote}${verifyNote}`);
        } else if (out.recordingMode === "direct-mp4" && out.fileVerified && out.graceful) {
          setStatus(`Registrazione terminata. File MP4 salvato: ${savedName}${sizeKb} in ${finalPath}.${verifyNote}`);
        } else if (out.recordingMode === "direct-mp4" && out.fileVerified && !out.graceful) {
          setStatus(`Registrazione fermata con stop forzato. File MP4 rilevato: ${savedName}${sizeKb} in ${finalPath}. Verificare integrita.${verifyNote}`);
        } else if (out.recordingMode === "native-then-mp4" && out.conversion?.ok === false) {
          const srcName = String(out.sourceFilePath || "").split(/[\\/]/).pop() || "file nativo";
          setStatus(`Registrazione fermata. Conversione MP4 non riuscita (${out.conversion.error}). Disponibile: ${srcName}`);
        } else if (!out.fileVerified) {
          setStatus(`Registrazione fermata ma file finale non verificato su disco: ${savedName || "file registrato"}. ${finalPath || "Percorso non disponibile."}${verifyNote}`);
        } else {
          setStatus(`Registrazione terminata. File salvato: ${savedName}${sizeKb} in ${finalPath}.${verifyNote}`);
        }
      } else {
        recordingStartedAt = 0;
        renderRecordingCounter({ elapsedMs: 0, live: false });
        setStatus("Nessuna registrazione webcam attiva rilevata.");
      }
    } catch (error) {
      const state = await syncState().catch(() => null);
      if (!state?.recording?.recording) await resumePreviewAfterRecording().catch(() => null);
      await refreshRecList().catch(() => null);
      setStatus(`Errore StopRecording: ${error.message}`);
    }
  });

  document.getElementById("btn-convert-play-05")?.addEventListener("click", async () => {
    try {
      const selected = recListNode?.value || "";
      if (!selected) {
        setStatus("Seleziona un file dal ComboBox1 prima di convertire.");
        return;
      }
      const out = await fetchJson("/api/userform/pagina05/convert-play", {
        method: "POST",
        body: JSON.stringify({ fileName: selected })
      });
      const outputName = out.outputFile?.split(/[\\/]/).pop() || out.outputFile;
      setStatus(`Conversione completata e riproduzione VLC avviata: ${outputName}`);
    } catch (error) {
      setStatus(`Errore ConvertAndPlay: ${error.message}`);
    }
  });

  document.getElementById("btn-vlc-start")?.addEventListener("click", async () => {
    try {
      if (recording) {
        setStatus("Ferma prima la registrazione webcam.");
        return;
      }
      if (vlcRunning) {
        setStatus("Ripresa video gia in esecuzione.");
        return;
      }

      const payload = selectedProfilePayload();

      if (!payload.cameraName) {
        setStatus("Seleziona una telecamera prima di avviare la ripresa live.");
        return;
      }

      suspendPreviewForElectronLive();
      await persistSelectedCameraProfile({ asDefault: true, lastStatus: "live-start" });

      const result = isElectronVideoPlayerAvailable()
        ? await window.electronAPI.videoPlayer.play({
            mode: "webcam-live",
            cameraName: payload.cameraName,
            size: payload.size,
            fps: payload.fps
          })
        : await fetchJson("/api/userform/pagina05/electron/live/start", {
            method: "POST",
            body: JSON.stringify({
              cameraName: payload.cameraName,
              size: payload.size,
              fps: payload.fps
            })
          });

      if (!result?.success) {
        throw new Error(result?.error || "Avvio live Electron non riuscito");
      }

      vlcRunning = true;
      if (vlcChip) vlcChip.textContent = "LIVE: ON (ELECTRON)";
      refreshWebcamSignal({ warningReason: "", vlcRunning: true });
      await refreshSecondaryPlayerState();
      setStatus("Ripresa attiva: preview locale sospesa per evitare conflitti hardware, fullscreen live su monitor secondario (Electron).");
    } catch (error) {
      setStatus(`Errore avvio ripresa live: ${error.message}`);
      refreshWebcamSignal({ warningReason: `Errore avvio live: ${error.message}` });
      await resumePreviewAfterElectronLive();
    }
  });

  document.getElementById("btn-vlc-stop")?.addEventListener("click", async () => {
    let stopElectronError = null;
    try {
      if (isElectronVideoPlayerAvailable()) {
        try {
          await window.electronAPI.videoPlayer.stop();
        } catch (error) {
          stopElectronError = error;
        }
      } else {
        try {
          await fetchJson("/api/userform/pagina05/electron/live/stop", {
            method: "POST",
            body: JSON.stringify({})
          });
        } catch (error) {
          stopElectronError = error;
        }
      }

      // Stop VLC as well, so old live sessions are always terminated.
      await fetchJson("/api/userform/pagina05/vlc/live/stop", {
        method: "POST",
        body: JSON.stringify({})
      }).catch(() => ({}));

      vlcRunning = false;
      if (vlcChip) vlcChip.textContent = "LIVE: OFF";
      refreshWebcamSignal({
        warningReason: stopElectronError ? String(stopElectronError.message || stopElectronError) : "",
        vlcRunning: false
      });
      await refreshSecondaryPlayerState();
      if (stopElectronError) {
        setStatus(`Ripresa live locale fermata, ma stop Electron ha restituito errore: ${stopElectronError.message || stopElectronError}`);
      } else {
        setStatus("Ripresa video in diretta fermata. Riattivazione preview locale webcam.");
      }
    } catch (error) {
      setStatus(`Errore stop ripresa live: ${error.message}`);
    } finally {
      await resumePreviewAfterElectronLive();
      await persistSelectedCameraProfile({ asDefault: true, lastStatus: "live-stop" });
    }
  });

  document.getElementById("btn-autotest-tools")?.addEventListener("click", async () => {
    try {
      const out = await fetchJson("/api/userform/pagina05/autotest", {
        method: "POST",
        body: JSON.stringify({})
      });
      const checks = out?.checks || {};
      const summary = out?.summary || {};
      const liveOnSecondary = Boolean(summary?.liveVlcState?.alive) || previewSuspendedForLive || vlcRunning;
      const localProbe = liveOnSecondary
        ? {
            ok: true,
            skipped: true,
            message: "verifica camera locale saltata per non mostrare nulla sul monitor secondario"
          }
        : await probeSelectedCameraLocally();

      if (!localProbe.ok && !localProbe.skipped) {
        refreshWebcamSignal({ warningReason: `AutoTest webcam locale: ${localProbe.message}` });
      } else {
        refreshWebcamSignal({ warningReason: "" });
      }

      setStatus(
        `AutoTestTools OK - cam:${summary.cameras ?? 0}, mkv:${summary.mkvFiles ?? 0}, ffmpeg:${checks.ffmpegFound ? "OK" : "KO"}, vlc:${checks.vlcFound ? "OK" : "KO"}, preview locale:${localProbe.ok ? "OK" : "KO"}${localProbe.skipped ? " (SKIP SICURO)" : ""}. ${localProbe.message}. Monitor 2 non toccato.`
      );
      await syncState();
      await refreshRecList();
      await refreshSecondaryPlayerState();
    } catch (error) {
      setStatus(`Errore AutoTestTools: ${error.message}`);
    }
  });

  document.getElementById("btn-close-pagina05")?.addEventListener("click", () => {
    const referrer = document.referrer || "";
    if (referrer.includes("/USERFORM/")) {
      window.history.back();
      return;
    }
    window.location.href = "../index.html";
  });

  const bootstrap = async () => {
    try {
      stopLocalPreview();
      await loadCameraProfiles();
      await syncState();
      await refreshRecList();
      await refreshSecondaryPlayerState();
      startSecondaryPlayerPolling();
      const previewActive = await ensurePreviewForSelectedCamera({ silent: false });
      await persistSelectedCameraProfile({ asDefault: true, lastStatus: "bootstrap-preview" });
      if (previewActive) {
        setStatus("PAGINA05 pronta: preview webcam attiva e runtime backend attivo.");
      } else {
        setStatus("PAGINA05 pronta: preview webcam non disponibile (usa la combo per verificare altre telecamere).");
      }
    } catch (error) {
      setStatus(`Errore inizializzazione PAGINA05: ${error.message}`);
      refreshWebcamSignal({ warningReason: `Errore inizializzazione: ${error.message}` });
    }
  };

  bootstrap();
})();
