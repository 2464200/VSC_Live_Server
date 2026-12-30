(function () {
  "use strict";

  const STATE_KEY = "vsc-countdown-state-v1";
  const MINI_KEY = "vsc-countdown-mini-v1";
  const CHANNEL_NAME = "vsc-countdown-sync";
  const role = document.body?.dataset?.countdownRole;
  if (role === "operator" || role === "display") return;

  const style = document.createElement("style");
  style.textContent = `
    #global-countdown-overlay {
      position: fixed;
      right: 24px;
      bottom: 24px;
      z-index: 2147483647;
      min-width: 190px;
      padding: 14px 18px;
      border: 2px solid #ff7f00;
      border-radius: 10px;
      background: rgba(18,18,18,.92);
      color: #fff;
      box-shadow: 0 8px 24px rgba(0,0,0,.32);
      cursor: move;
      touch-action: none;
      user-select: none;
      font: 800 2.2rem/1.1 "Segoe UI",Tahoma,sans-serif;
      font-variant-numeric: tabular-nums;
      text-align: center;
    }
  `;
  document.head.appendChild(style);

  const overlay = document.createElement("div");
  overlay.id = "global-countdown-overlay";
  overlay.hidden = true;
  overlay.setAttribute("aria-live", "polite");
  document.body.appendChild(overlay);

  const readJson = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  };

  const formatDuration = (milliseconds) => {
    const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
  };

  const getRemaining = (state) => {
    if (state.state === "PAUSED" || state.state === "STOPPED") return Math.max(0, Number(state.remainingMs) || 0);
    if (state.deadline) return Math.max(0, Number(state.deadline) - Date.now());
    return Math.max(0, Number(state.remainingMs) || 0);
  };

  const render = () => {
    const state = readJson(STATE_KEY) || {};
    const preferences = readJson(MINI_KEY) || {};
    const completedAt = state.state === "COMPLETED" ? Number(state.updatedAt) || 0 : 0;
    const shouldHideAfterCompletion = completedAt && Date.now() >= completedAt + 5000;
    const enabled = preferences.enabled === true && preferences.hidden !== true;
    const visible = enabled && !shouldHideAfterCompletion && ["RUNNING", "PAUSED", "SCHEDULED", "COMPLETED"].includes(state.state);
    overlay.hidden = !visible;
    overlay.textContent = state.state === "COMPLETED"
      ? formatDuration(0)
      : formatDuration(getRemaining(state));
  };

  let drag = null;
  overlay.addEventListener("pointerdown", (event) => {
    drag = {
      x: event.clientX - overlay.offsetLeft,
      y: event.clientY - overlay.offsetTop,
    };
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener("pointermove", (event) => {
    if (!drag) return;
    overlay.style.left = `${event.clientX - drag.x}px`;
    overlay.style.top = `${event.clientY - drag.y}px`;
    overlay.style.right = "auto";
    overlay.style.bottom = "auto";
  });
  overlay.addEventListener("pointerup", () => {
    drag = null;
  });

  window.addEventListener("storage", (event) => {
    if (event.key === STATE_KEY || event.key === MINI_KEY) render();
  });

  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.addEventListener("message", (event) => {
      if (event.data?.type === "countdown-state") render();
    });
  }

  render();
  window.setInterval(render, 250);
})();
