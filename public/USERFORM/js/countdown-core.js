(function (global) {
  "use strict";

  const STATES = Object.freeze({
    IDLE: "IDLE",
    READY: "READY",
    SCHEDULED: "SCHEDULED",
    RUNNING: "RUNNING",
    PAUSED: "PAUSED",
    COMPLETED: "COMPLETED",
    STOPPED: "STOPPED",
    ERROR: "ERROR",
  });

  const MODES = Object.freeze({
    ABSOLUTE: "absolute",
    DURATION: "duration",
    SCHEDULED: "scheduled",
    SEQUENCE: "sequence",
  });

  const clone = (value) => JSON.parse(JSON.stringify(value));

  class CountdownCore {
    constructor(initialState) {
      this.state = this.normalize(initialState || {});
    }

    normalize(value) {
      const now = Date.now();
      const state = {
        version: 1,
        state: STATES.IDLE,
        mode: MODES.DURATION,
        eventName: "",
        eventType: "Altro",
        durationMs: 0,
        remainingMs: 0,
        deadline: null,
        scheduledStart: null,
        scheduledEnd: null,
        startedAt: null,
        pausedAt: null,
        pausedAccumulatedMs: 0,
        sequence: [],
        sequenceIndex: 0,
        autoAdvance: false,
        completedActionFired: false,
        warningThresholds: [300000, 120000, 60000, 10000],
        initialMessage: "",
        finalMessage: "",
        publicVisible: false,
        displayMode: "fullscreen",
        audioEnabled: false,
        overtimeEnabled: false,
        updatedAt: now,
        ...clone(value || {}),
      };

      state.sequence = Array.isArray(state.sequence) ? state.sequence : [];
      state.state = Object.values(STATES).includes(state.state) ? state.state : STATES.ERROR;
      state.mode = Object.values(MODES).includes(state.mode) ? state.mode : MODES.DURATION;
      state.durationMs = Math.max(0, Number(state.durationMs) || 0);
      state.remainingMs = Math.max(0, Number(state.remainingMs) || 0);
      state.sequenceIndex = Math.max(0, Math.min(state.sequence.length - 1, Number(state.sequenceIndex) || 0));
      state.updatedAt = now;
      return state;
    }

    configure(config) {
      const next = this.normalize({
        ...this.state,
        ...config,
        state: STATES.READY,
        remainingMs: 0,
        startedAt: null,
        pausedAt: null,
        completedActionFired: false,
        sequenceIndex: 0,
      });

      if (next.mode === MODES.DURATION) {
        next.remainingMs = next.durationMs;
      } else if (next.mode === MODES.ABSOLUTE) {
        next.deadline = Number(next.deadline);
        next.remainingMs = Math.max(0, next.deadline - Date.now());
      } else if (next.mode === MODES.SCHEDULED) {
        next.scheduledStart = Number(next.scheduledStart);
        next.scheduledEnd = Number(next.scheduledEnd);
        next.remainingMs = Math.max(0, next.scheduledEnd - Date.now());
        next.state = STATES.SCHEDULED;
      } else if (next.mode === MODES.SEQUENCE && next.sequence.length) {
        next.durationMs = Math.max(0, Number(next.sequence[0].durationMs) || 0);
        next.remainingMs = next.durationMs;
        next.eventName = next.sequence[0].name || next.eventName;
      }

      this.state = next;
      return this.snapshot();
    }

    start(now = Date.now()) {
      const state = this.state;
      if (state.mode === MODES.SCHEDULED && now < state.scheduledStart) {
        state.state = STATES.SCHEDULED;
      } else if (state.mode === MODES.ABSOLUTE) {
        state.deadline = Number(state.deadline);
        state.remainingMs = Math.max(0, state.deadline - now);
        state.startedAt = state.startedAt || now;
        state.state = state.remainingMs > 0 ? STATES.RUNNING : STATES.COMPLETED;
      } else {
        state.remainingMs = state.remainingMs > 0 ? state.remainingMs : state.durationMs;
        state.startedAt = now;
        state.deadline = now + state.remainingMs;
        state.state = state.remainingMs > 0 ? STATES.RUNNING : STATES.COMPLETED;
      }
      state.pausedAt = null;
      state.updatedAt = now;
      return this.snapshot(now);
    }

    pause(now = Date.now()) {
      if (this.state.state !== STATES.RUNNING) return this.snapshot(now);
      this.state.remainingMs = this.getRemaining(now);
      this.state.deadline = null;
      this.state.pausedAt = now;
      this.state.state = STATES.PAUSED;
      this.state.updatedAt = now;
      return this.snapshot(now);
    }

    resume(now = Date.now()) {
      if (this.state.state !== STATES.PAUSED) return this.snapshot(now);
      this.state.startedAt = this.state.startedAt || now;
      this.state.deadline = now + this.state.remainingMs;
      this.state.pausedAt = null;
      this.state.state = STATES.RUNNING;
      this.state.updatedAt = now;
      return this.snapshot(now);
    }

    adjust(milliseconds, now = Date.now()) {
      const delta = Number(milliseconds) || 0;
      if (delta === 0) return this.snapshot(now);

      if (this.state.mode === MODES.ABSOLUTE) {
        this.state.deadline = Math.max(0, Number(this.state.deadline || now) + delta);
      } else if (this.state.state === STATES.PAUSED) {
        this.state.remainingMs = Math.max(0, this.state.remainingMs + delta);
      } else if (this.state.state === STATES.RUNNING) {
        this.state.remainingMs = Math.max(0, this.getRemaining(now) + delta);
        this.state.deadline = now + this.state.remainingMs;
      } else {
        this.state.remainingMs = Math.max(0, this.state.remainingMs + delta);
      }

      this.state.updatedAt = now;
      return this.snapshot(now);
    }

    stop(now = Date.now()) {
      this.state.state = STATES.STOPPED;
      this.state.deadline = null;
      this.state.pausedAt = now;
      this.state.updatedAt = now;
      return this.snapshot(now);
    }

    reset(now = Date.now()) {
      const state = this.state;
      state.state = STATES.READY;
      state.remainingMs = state.mode === MODES.DURATION ? state.durationMs : 0;
      state.deadline = null;
      state.startedAt = null;
      state.pausedAt = null;
      state.completedActionFired = false;
      state.sequenceIndex = 0;
      state.updatedAt = now;
      return this.snapshot(now);
    }

    getRemaining(now = Date.now()) {
      if (this.state.state === STATES.PAUSED || this.state.state === STATES.STOPPED) {
        return Math.max(0, Number(this.state.remainingMs) || 0);
      }
      if (this.state.deadline) {
        return Math.max(0, Number(this.state.deadline) - now);
      }
      return Math.max(0, Number(this.state.remainingMs) || 0);
    }

    snapshot(now = Date.now()) {
      const remainingMs = this.getRemaining(now);
      if (this.state.state === STATES.RUNNING && remainingMs <= 0) {
        this.state.state = STATES.COMPLETED;
        this.state.remainingMs = 0;
      }
      if (this.state.mode === MODES.SCHEDULED && this.state.state === STATES.SCHEDULED && now >= this.state.scheduledStart) {
        this.state.deadline = this.state.scheduledEnd;
        this.state.state = STATES.RUNNING;
      }
      if (this.state.mode === MODES.SEQUENCE && this.state.state === STATES.RUNNING && remainingMs <= 0) {
        this.state.state = STATES.COMPLETED;
      }
      return {
        ...clone(this.state),
        remainingMs: this.getRemaining(now),
        now,
      };
    }

    nextSequence(now = Date.now()) {
      const sequence = this.state.sequence;
      if (!sequence.length || this.state.sequenceIndex >= sequence.length - 1) {
        this.state.state = STATES.COMPLETED;
        this.state.remainingMs = 0;
        this.state.deadline = null;
        return this.snapshot(now);
      }

      this.state.sequenceIndex += 1;
      const item = sequence[this.state.sequenceIndex];
      this.state.eventName = item.name || `Evento ${this.state.sequenceIndex + 1}`;
      this.state.durationMs = Math.max(0, Number(item.durationMs) || 0);
      this.state.remainingMs = this.state.durationMs;
      this.state.deadline = now + this.state.durationMs;
      this.state.startedAt = now;
      this.state.state = STATES.RUNNING;
      this.state.updatedAt = now;
      return this.snapshot(now);
    }
  }

  global.CountdownCore = CountdownCore;
  global.COUNTDOWN_STATES = STATES;
  global.COUNTDOWN_MODES = MODES;
})(window);
