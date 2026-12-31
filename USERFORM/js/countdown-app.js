(function () {
  "use strict";

  const STATE_KEY = "vsc-countdown-state-v1";
  const EVENT_KEY = "vsc-countdown-event-v1";
  const MINI_KEY = "vsc-countdown-mini-v1";
  const CHANNEL_NAME = "vsc-countdown-sync";
  const role = document.body.dataset.countdownRole;
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL_NAME) : null;
  let core;
  let rafId = 0;
  let lastActionState = "";
  let audioContext;
  let browserPublicWindow = null;
  let floatingCloseTimer = null;

  const readStorage = (key) => {
    try {
      return localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  };

  const writeStorage = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch (error) {
      setStatus(`Persistenza locale non disponibile: ${error.message}`);
    }
  };

  const setStatus = (message) => {
    const node = document.getElementById("operator-status");
    if (node) node.textContent = message;
  };

  const loadState = () => {
    try {
      const parsed = JSON.parse(readStorage(STATE_KEY));
      return parsed || {};
    } catch (error) {
      return {};
    }
  };

  const persistState = (broadcast = true) => {
    const snapshot = core.snapshot();
    writeStorage(STATE_KEY, JSON.stringify(snapshot));
    if (broadcast) channel?.postMessage({ type: "countdown-state", state: snapshot });
    return snapshot;
  };

  const applyExternalState = (state) => {
    if (!state || state.updatedAt < (core?.state.updatedAt || 0)) return;
    core = new CountdownCore(state);
    render();
  };

  const formatDuration = (milliseconds) => {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
  };

  const getWarningClass = (milliseconds) => {
    if (milliseconds <= 10000) return "warning-red";
    if (milliseconds <= 60000) return "warning-orange";
    if (milliseconds <= 120000) return "warning-orange";
    if (milliseconds <= 300000) return "warning-yellow";
    return "";
  };

  const playTone = () => {
    if (!core.state.audioEnabled) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.2, audioContext.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.45);
      oscillator.connect(gain).connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.46);
    } catch (error) {
      setStatus(`Audio non disponibile: ${error.message}`);
    }
  };

  const runFinalActions = (snapshot) => {
    if (snapshot.state !== "COMPLETED" || snapshot.completedActionFired) return;
    snapshot.completedActionFired = true;
    core.state.completedActionFired = true;
    persistState();
    playTone();
  };

  const render = () => {
    const snapshot = core.snapshot();
    const remaining = snapshot.remainingMs;
    const overtime = snapshot.state === "COMPLETED" && snapshot.overtimeEnabled;
    const displayValue = overtime ? `+${formatDuration(Math.max(0, Date.now() - (snapshot.deadline || snapshot.updatedAt)))}` : formatDuration(remaining);

    document.querySelectorAll("#countdown-value").forEach((node) => {
      node.textContent = displayValue;
      node.className = `countdown-value ${getWarningClass(remaining)}${overtime ? " overtime" : ""}`;
    });

    const miniValue = document.getElementById("countdown-mini-value");
    if (miniValue) miniValue.textContent = displayValue;
    const stateNode = document.getElementById("countdown-state");
    if (stateNode) stateNode.textContent = snapshot.state;
    const modeNode = document.getElementById("countdown-mode-label");
    if (modeNode) modeNode.textContent = snapshot.mode;
    const eventNode = document.getElementById("countdown-event-label");
    if (eventNode) eventNode.textContent = snapshot.eventName || "-";
    const messageNode = document.getElementById("countdown-message");
    if (messageNode) {
      messageNode.textContent = snapshot.state === "COMPLETED"
        ? snapshot.finalMessage
        : snapshot.initialMessage;
    }

    const displayEvent = document.getElementById("display-event");
    const displayMessage = document.getElementById("display-message");
    if (displayEvent) displayEvent.textContent = snapshot.eventName || "";
    if (displayMessage) displayMessage.textContent = snapshot.state === "COMPLETED" ? snapshot.finalMessage : snapshot.initialMessage;

    const params = new URLSearchParams(window.location.search);
    const preview = params.has("preview");
    const mini = params.get("mode") === "mini";
    const isVisible = preview || snapshot.publicVisible;
    document.body.dataset.mode = snapshot.displayMode;
    document.body.classList.toggle("display-mini", mini);
    document.body.style.visibility = role === "display" && !isVisible && !mini ? "hidden" : "visible";

    const start = document.getElementById("start-btn");
    const pause = document.getElementById("pause-btn");
    const resume = document.getElementById("resume-btn");
    const stop = document.getElementById("stop-btn");
    const next = document.getElementById("next-btn");
    if (start) start.disabled = !["READY", "SCHEDULED", "STOPPED"].includes(snapshot.state);
    if (pause) pause.disabled = snapshot.state !== "RUNNING";
    if (resume) resume.disabled = snapshot.state !== "PAUSED";
    if (stop) stop.disabled = !["RUNNING", "PAUSED", "SCHEDULED"].includes(snapshot.state);
    if (next) next.disabled = snapshot.mode !== "sequence" || snapshot.sequenceIndex >= snapshot.sequence.length - 1;
    updatePublicButton();
    closeFloatingAfterCompletion(snapshot);

    runFinalActions(snapshot);
  };

  const tick = () => {
    const snapshot = core.snapshot();
    if (snapshot.state === "SCHEDULED" && snapshot.scheduledStart && Date.now() >= snapshot.scheduledStart) {
      core.start();
      persistState();
    } else if (snapshot.state === "RUNNING" && snapshot.remainingMs <= 0) {
      if (snapshot.mode === "sequence" && snapshot.autoAdvance && snapshot.sequenceIndex < snapshot.sequence.length - 1) {
        core.nextSequence();
      } else {
        core.state.state = "COMPLETED";
      }
      persistState();
    }
    render();
    rafId = requestAnimationFrame(tick);
  };

  const openDisplay = (preview = false) => {
    const url = new URL("COUNTDOWN_DISPLAY.html", window.location.href);
    if (preview) url.searchParams.set("preview", "1");
    const target = url.href;
    if (window.electronAPI?.windowManager?.openSecondaryPage && typeof openManagedPage === "function") {
      openManagedPage(target);
    } else {
      if (browserPublicWindow && !browserPublicWindow.closed) {
        browserPublicWindow.location.href = target;
        browserPublicWindow.focus();
      } else {
        browserPublicWindow = window.open(target, "vsc-countdown-public", "noopener,noreferrer");
      }
    }
  };

  const closeDisplay = async () => {
    const stopCountdown = window.electronAPI?.windowManager?.stopCountdownPublication;
    if (typeof stopCountdown === "function") {
      try {
        const result = await stopCountdown();
        if (result?.success) {
          if (browserPublicWindow && !browserPublicWindow.closed) {
            browserPublicWindow.close();
            browserPublicWindow = null;
          }
          return true;
        }
        const restoreSecondary = window.electronAPI?.windowManager?.restoreSecondaryPage;
        if (typeof restoreSecondary === "function") {
          const restored = await restoreSecondary();
          if (restored?.success) return true;
        }
        setStatus("Ripristino Display richiesto; attendere la conferma della finestra secondaria.");
      } catch (error) {
        setStatus(`Errore visualizzazione pubblica: ${error.message}`);
      }
    }
    if (browserPublicWindow && !browserPublicWindow.closed) {
      browserPublicWindow.close();
      browserPublicWindow = null;
    }
    return true;
  };

  const updatePublicButton = () => {
    const button = document.getElementById("open-public-btn");
    if (!button) return;
    button.textContent = core.state.publicVisible ? "Nascondi al pubblico" : "Mostra al pubblico";
  };

  const stopPublicPresentation = async (message) => {
    core.state.publicVisible = false;
    persistState();
    render();
    updatePublicButton();
    const closed = await closeDisplay();
    if (closed) setStatus(message);
  };

  const closeFloatingAfterCompletion = (snapshot) => {
    const isFloatingDisplay = role === "display"
      && new URLSearchParams(window.location.search).get("mode") === "mini";
    if (!isFloatingDisplay || snapshot.state !== "COMPLETED" || floatingCloseTimer) return;

    const completedAt = Number(snapshot.updatedAt) || Date.now();
    const delay = Math.max(0, completedAt + 5000 - Date.now());
    floatingCloseTimer = window.setTimeout(() => {
      if (window.parent && window.parent !== window) {
        window.parent.close();
      }
    }, delay);
  };

  const configureFromForm = () => {
    const mode = document.getElementById("countdown-mode").value;
    const minutes = Number(document.getElementById("duration-minutes").value) || 0;
    const seconds = Number(document.getElementById("duration-seconds").value) || 0;
    const deadlineInput = document.getElementById("absolute-deadline").value;
    const scheduledStartInput = document.getElementById("scheduled-start").value;
    const scheduledEndInput = document.getElementById("scheduled-end").value;
    const sequence = core.state.sequence || [];
    const durationMs = minutes * 60000 + seconds * 1000;
    const config = {
      mode,
      eventName: document.getElementById("event-name").value.trim(),
      eventType: document.getElementById("event-type").value,
      eventAuthor: document.getElementById("event-author").value.trim(),
      durationMs,
      remainingMs: durationMs,
      deadline: mode === "absolute" && deadlineInput ? new Date(deadlineInput).getTime() : null,
      scheduledStart: mode === "scheduled" && scheduledStartInput ? new Date(scheduledStartInput).getTime() : null,
      scheduledEnd: mode === "scheduled" && scheduledEndInput ? new Date(scheduledEndInput).getTime() : null,
      sequence,
      autoAdvance: document.getElementById("auto-advance").checked,
      initialMessage: document.getElementById("initial-message").value,
      finalMessage: document.getElementById("final-message").value,
      displayMode: document.getElementById("display-mode").value,
      audioEnabled: document.getElementById("audio-enabled").checked,
      overtimeEnabled: document.getElementById("overtime-enabled").checked,
      publicVisible: false,
    };

    if (mode === "sequence" && sequence.length) {
      config.durationMs = sequence[0].durationMs;
      config.remainingMs = sequence[0].durationMs;
    }

    core.configure(config);
    persistState();
    render();
    setStatus("Evento configurato.");
  };

  const syncFormFromState = () => {
    const state = core.state;
    const setValue = (id, value) => {
      const node = document.getElementById(id);
      if (node) node.value = value ?? "";
    };
    setValue("event-name", state.eventName);
    setValue("event-type", state.eventType);
    setValue("countdown-mode", state.mode);
    setValue("event-author", state.eventAuthor);
    setValue("duration-minutes", Math.floor((state.durationMs || 0) / 60000));
    setValue("duration-seconds", Math.floor(((state.durationMs || 0) % 60000) / 1000));
    setValue("initial-message", state.initialMessage);
    setValue("final-message", state.finalMessage);
    setValue("display-mode", state.displayMode);
    document.getElementById("audio-enabled").checked = Boolean(state.audioEnabled);
    document.getElementById("overtime-enabled").checked = Boolean(state.overtimeEnabled);
    document.getElementById("auto-advance").checked = Boolean(state.autoAdvance);
  };

  const updateDynamicFields = () => {
    const mode = document.getElementById("countdown-mode").value;
    document.getElementById("absolute-fields").hidden = mode !== "absolute";
    document.getElementById("duration-fields").hidden = mode !== "duration";
    document.getElementById("scheduled-fields").hidden = mode !== "scheduled";
    document.getElementById("sequence-fields").hidden = mode !== "sequence";
  };

  const renderSequence = () => {
    const list = document.getElementById("sequence-list");
    if (!list) return;
    list.innerHTML = core.state.sequence.map((item, index) => `
      <div class="sequence-row ${index === core.state.sequenceIndex ? "is-current" : ""}">
        <strong>${index + 1}</strong>
        <span>${escapeHtml(item.name)}</span>
        <span>${formatDuration(item.durationMs)}</span>
      </div>
    `).join("");
  };

  const escapeHtml = (value) => String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

  const bindOperator = () => {
    document.getElementById("countdown-mode").addEventListener("change", updateDynamicFields);
    document.getElementById("configure-btn").addEventListener("click", configureFromForm);
    document.getElementById("start-btn").addEventListener("click", () => {
      core.start();
      persistState();
      render();
    });
    document.getElementById("pause-btn").addEventListener("click", () => {
      core.pause();
      persistState();
      render();
    });
    document.getElementById("resume-btn").addEventListener("click", () => {
      core.resume();
      persistState();
      render();
    });
    document.getElementById("stop-btn").addEventListener("click", () => {
      if (!confirm("Interrompere il countdown?")) return;
      core.stop();
      persistState();
      render();
      stopPublicPresentation("Countdown interrotto; visualizzazione pubblica terminata.");
    });
    document.getElementById("reset-btn").addEventListener("click", () => {
      if (!confirm("Ripristinare il countdown?")) return;
      core.reset();
      persistState();
      render();
    });
    document.getElementById("finish-btn").addEventListener("click", () => {
      if (!confirm("Terminare anticipatamente l'evento?")) return;
      core.state.state = "COMPLETED";
      core.state.remainingMs = 0;
      core.state.deadline = null;
      persistState();
      render();
      stopPublicPresentation("Evento terminato; visualizzazione pubblica terminata.");
    });
    document.getElementById("next-btn").addEventListener("click", () => {
      core.nextSequence();
      persistState();
      render();
      renderSequence();
    });
    document.querySelectorAll("[data-adjust]").forEach((button) => {
      button.addEventListener("click", () => {
        core.adjust(Number(button.dataset.adjust));
        persistState();
        render();
      });
    });
    document.getElementById("open-public-btn").addEventListener("click", () => {
      if (core.state.publicVisible) {
        stopPublicPresentation("Visualizzazione pubblica terminata.");
        return;
      }
      core.state.publicVisible = true;
      persistState();
      updatePublicButton();
      openDisplay(false);
      setStatus("Visualizzazione pubblica attiva.");
    });
    document.getElementById("preview-btn").addEventListener("click", () => openDisplay(true));
    document.getElementById("hide-public-btn").addEventListener("click", () => {
      stopPublicPresentation("Visualizzazione pubblica terminata.");
    });
    document.getElementById("show-mini-btn").addEventListener("click", () => {
      const mini = document.getElementById("countdown-mini");
      mini.hidden = !mini.hidden;
      writeStorage(MINI_KEY, JSON.stringify({ enabled: !mini.hidden, hidden: mini.hidden }));
    });
    document.getElementById("pip-btn").addEventListener("click", async () => {
      if (!window.documentPictureInPicture) {
        setStatus("Document Picture-in-Picture non supportata: uso Mini Countdown interno.");
        document.getElementById("countdown-mini").hidden = false;
        return;
      }
      try {
        const pipWindow = await window.documentPictureInPicture.requestWindow({ width: 320, height: 180 });
        const iframe = pipWindow.document.createElement("iframe");
        iframe.src = new URL("COUNTDOWN_DISPLAY.html?mode=mini", window.location.href).href;
        iframe.style.cssText = "border:0;width:100%;height:100%;";
        pipWindow.document.body.style.margin = "0";
        pipWindow.document.body.appendChild(iframe);
      } catch (error) {
        setStatus(`Finestra flottante non disponibile: ${error.message}`);
      }
    });
    document.getElementById("fullscreen-btn").addEventListener("click", () => {
      document.documentElement.requestFullscreen?.();
    });
    document.getElementById("audio-btn").addEventListener("click", () => {
      core.state.audioEnabled = !core.state.audioEnabled;
      persistState();
      render();
      setStatus(`Audio ${core.state.audioEnabled ? "attivo" : "disattivato"}.`);
    });
    document.getElementById("add-sequence-btn").addEventListener("click", () => {
      const name = document.getElementById("sequence-name").value.trim();
      const minutes = Math.max(1, Number(document.getElementById("sequence-duration").value) || 1);
      if (!name) return;
      core.state.sequence.push({ name, durationMs: minutes * 60000 });
      persistState();
      renderSequence();
    });
    document.getElementById("save-btn").addEventListener("click", () => {
      writeStorage(EVENT_KEY, JSON.stringify(core.state));
      setStatus("Evento salvato localmente.");
    });
    document.getElementById("load-btn").addEventListener("click", () => {
      try {
        const saved = JSON.parse(readStorage(EVENT_KEY));
        if (!saved) throw new Error("Nessun evento salvato.");
        core = new CountdownCore(saved);
        persistState();
        syncFormFromState();
        updateDynamicFields();
        renderSequence();
        render();
        setStatus("Evento caricato.");
      } catch (error) {
        setStatus(error.message);
      }
    });
    document.getElementById("reset-config-btn").addEventListener("click", () => {
      if (!confirm("Ripristinare le impostazioni predefinite?")) return;
      localStorage.removeItem(EVENT_KEY);
      core = new CountdownCore({});
      persistState();
      syncFormFromState();
      updateDynamicFields();
      render();
      setStatus("Impostazioni predefinite.");
    });

    const mini = document.getElementById("countdown-mini");
    let drag = null;
    mini.addEventListener("pointerdown", (event) => {
      drag = { x: event.clientX - mini.offsetLeft, y: event.clientY - mini.offsetTop };
      mini.setPointerCapture(event.pointerId);
    });
    mini.addEventListener("pointermove", (event) => {
      if (!drag) return;
      mini.style.left = `${event.clientX - drag.x}px`;
      mini.style.top = `${event.clientY - drag.y}px`;
      mini.style.right = "auto";
      mini.style.bottom = "auto";
    });
    mini.addEventListener("pointerup", () => {
      drag = null;
      writeStorage(MINI_KEY, JSON.stringify({ left: mini.style.left, top: mini.style.top, hidden: mini.hidden }));
    });
  };

  core = new CountdownCore(loadState());
  if (role === "operator") {
    try {
      const miniPreferences = JSON.parse(readStorage(MINI_KEY));
      const mini = document.getElementById("countdown-mini");
      if (mini && miniPreferences) mini.hidden = miniPreferences.hidden !== false;
    } catch {
      // Invalid preferences are ignored.
    }
    bindOperator();
    syncFormFromState();
    updateDynamicFields();
    renderSequence();
  }

  if (role === "display") {
    document.getElementById("close-countdown-display")?.addEventListener("click", () => window.close());
  }

  channel?.addEventListener("message", (event) => {
    if (event.data?.type === "countdown-state") applyExternalState(event.data.state);
  });
  window.addEventListener("storage", (event) => {
    if (event.key === STATE_KEY) applyExternalState(loadState());
  });
  window.addEventListener("beforeunload", () => cancelAnimationFrame(rafId));
  rafId = requestAnimationFrame(tick);
  render();
})();
