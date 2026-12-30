const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');
const { pickDisplayTargets, resolveDisplayTargetsForWindows, buildDisplayLayoutConfig } = require('../electron/display-manager');

function loadElectronMainFor(tempDir) {
  const mainSource = fs.readFileSync(path.join(__dirname, '..', 'electron', 'main.js'), 'utf8');

  const createdWindows = [];
  const ipcListeners = {};
  const ipcHandlers = {};
  let displayProfiles = [
    { id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
    { id: 2, isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
  ];
  const sandbox = {
    console,
    process: {
      env: {
        ELECTRON_CONTROL_PORT: String(process.env.ELECTRON_CONTROL_PORT || '5514')
      },
      versions: { electron: '1.0.0' },
      cwd: () => tempDir,
      platform: process.platform,
      arch: process.arch,
      execPath: process.execPath,
      stdout: { write() {} },
      stderr: { write() {} },
      kill() {},
    },
    __dirname: tempDir,
    __filename: path.join(tempDir, 'main.js'),
    module: { exports: {} },
    exports: {},
    require: (name) => {
      if (name === 'http') {
        return {
          createServer() {
            return {
              listen(_port, _host, callback) {
                callback?.();
                return this;
              },
              on() { return this; },
            };
          },
        };
      }

      if (name === 'electron') {
        return {
          app: {
            commandLine: { appendSwitch() {} },
            requestSingleInstanceLock() { return true; },
            on() {},
            once() {},
            whenReady() { return new Promise(() => {}); },
            quit() {},
            exit() {},
            isQuitting: false,
          },
          BrowserWindow: class {
            static getAllWindows() { return createdWindows; }

            constructor(options = {}) {
              this.options = options;
              this.events = {};
              this.boundsCalls = [];
              this.bounds = {
                x: options.x || 0,
                y: options.y || 0,
                width: options.width || 0,
                height: options.height || 0
              };
              this.fullscreenCalls = [];
              this.fullScreen = Boolean(options.fullscreen);
              let currentUrl = options.url || '';
              this.zoomCalls = [];
              const webContentsEvents = {};
              this.webContents = {
                events: webContentsEvents,
                on(event, callback) { webContentsEvents[event] = callback; },
                send() {},
                getURL() { return currentUrl; },
                loadURL(url) { currentUrl = url; return Promise.resolve(); },
                setZoomFactor: (value) => { this.zoomCalls.push(value); },
                setWindowOpenHandler(handler) {
                  this.windowOpenHandler = handler;
                  return { action: 'allow' };
                },
              };
              this.closed = false;
              this.visible = false;
              this.focused = false;
              this.isDestroyed = () => this.closed;
              createdWindows.push(this);
            }
            loadURL(url) { return this.webContents.loadURL(url); }
            setMenuBarVisibility() {}
            setVisibleOnAllWorkspaces() {}
            setAlwaysOnTop() {}
            setFullScreen(value) { this.fullScreen = value; this.fullscreenCalls.push(value); }
            isFullScreen() { return this.fullScreen; }
            getBounds() { return this.bounds; }
            setBounds(bounds) { this.bounds = bounds; this.boundsCalls.push(bounds); }
            show() { this.visible = true; }
            hide() { this.visible = false; }
            focus() { this.focused = true; }
            on(event, callback) { this.events[event] = callback; }
            once(_event, callback) { if (_event === 'closed') this.onClosed = callback; }
            close() { this.closed = true; this.onClosed?.(); }
            destroy() { this.closed = true; }
          },
          ipcMain: {
            handle(event, handler) { ipcHandlers[event] = handler; },
            on(event, handler) { ipcListeners[event] = handler; },
            once() {}
          },
          screen: {
            getAllDisplays() { return displayProfiles; },
            on() {}
          },
          dialog: { showMessageBox() { return { response: 0 }; } },
        };
      }

      if (name === './display-manager') {
        return {
          resolveDisplayTargetsForWindows(displays, options = {}) {
            const primary = displays.find(d => d.isPrimary) || displays[0];
            const secondary = displays.find(d => !d.isPrimary) || displays[0];
            return {
              mainDisplay: options.swapPrimarySecondary ? secondary : primary,
              monitorDisplay: options.swapPrimarySecondary ? primary : secondary,
            };
          },
          buildDisplayLayoutConfig(display) {
            return {
              x: display.bounds.x, y: display.bounds.y,
              width: display.bounds.width, height: display.bounds.height,
              zoomFactor: Math.max(0.7, Math.min(1.25, 1 / (display.scaleFactor || 1)))
            };
          },
          buildElectronAppConfig() {
            return {
              primaryUrl: 'http://localhost:5500/Bordero/pages/bordero.html',
              secondaryUrl: 'http://localhost:5500/Bordero/pages/display.html',
              windowOptions: {},
            };
          },
        };
      }

      if (name === './google-auth-popup') {
        return require('../electron/google-auth-popup');
      }

      if (name === './course-program-files') {
        return require('../electron/course-program-files');
      }

      if (name === './ui-preferences') return require('../electron/ui-preferences');
      if (name === './webcam-media-recorder') return require('../electron/webcam-media-recorder');
      if (name === './webcam-recorder-ipc') return require('../electron/webcam-recorder-ipc');
      if (name === '../config/machine-ui-preferences') return require('../config/machine-ui-preferences');

      if (name === './webcam-recorder') {
        return {
          createWebcamRecorder() {
            return { getState() {}, start() {}, stop() {}, stopForShutdown() {} };
          }
        };
      }

      if (name === '../config/local-config') {
        return {
          getLocalConfigPath(relativePath, legacyPaths = []) {
            const destination = path.join(tempDir, '.local', relativePath);
            if (fs.existsSync(destination)) return destination;
            const legacyPath = legacyPaths.find((candidate) => fs.existsSync(candidate));
            if (legacyPath) {
              fs.mkdirSync(path.dirname(destination), { recursive: true });
              fs.copyFileSync(legacyPath, destination);
            }
            return destination;
          }
        };
      }

      return require(name);
    },
    Buffer,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    Date,
    Math,
    JSON,
    String,
    Number,
    Array,
    Object,
    RegExp,
    Boolean,
    Promise,
    fs,
    path,
  };

  vm.runInNewContext(mainSource, sandbox, { filename: 'electron-main.js' });
  return { sandbox, createdWindows, ipcListeners, ipcHandlers, setDisplays: (value) => { displayProfiles = value; } };
}

test('pickDisplayTargets chooses the primary display and a secondary one', () => {
  const displays = [
    { id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    { id: 2, isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } }
  ];

  const result = pickDisplayTargets(displays);

  assert.equal(result.primary.id, 1);
  assert.equal(result.secondary.id, 2);
});

test('pickDisplayTargets falls back to the primary display when no secondary display exists', () => {
  const displays = [
    { id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } }
  ];

  const result = pickDisplayTargets(displays);

  assert.equal(result.primary.id, 1);
  assert.equal(result.secondary.id, 1);
});

test('resolveDisplayTargetsForWindows swaps displays when requested', () => {
  const displays = [
    { id: 10, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
    { id: 20, isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 } }
  ];

  const normal = resolveDisplayTargetsForWindows(displays, { swapPrimarySecondary: false });
  const swapped = resolveDisplayTargetsForWindows(displays, { swapPrimarySecondary: true });

  assert.equal(normal.mainDisplay.id, 10);
  assert.equal(normal.monitorDisplay.id, 20);
  assert.equal(swapped.mainDisplay.id, 20);
  assert.equal(swapped.monitorDisplay.id, 10);
});

test('buildDisplayLayoutConfig uses the actual monitor size and DPI-aware zoom', () => {
  const display = {
    id: 20,
    isPrimary: false,
    bounds: { x: 2560, y: 0, width: 2560, height: 1440 },
    scaleFactor: 1.25
  };

  const layout = buildDisplayLayoutConfig(display, { width: 1280, height: 720, fullscreen: true });

  assert.equal(layout.width, 2560);
  assert.equal(layout.height, 1440);
  assert.equal(layout.zoomFactor, 0.8);
  assert.equal(layout.scaleFactor, 1.25);
});

test('primary-only navigation preserves active video playback on the secondary monitor', () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-video-navigation');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox } = loadElectronMainFor(tempDir);
    let navigate;
    sandbox.testPrimaryWindow = {
      isDestroyed: () => false,
      webContents: {
        setWindowOpenHandler() {},
        on(event, handler) {
          if (event === 'will-navigate') navigate = handler;
        },
      },
    };
    vm.runInContext('primaryWindow = testPrimaryWindow; ensureSecondaryDisplayPage = async () => true; enforcePrimaryNavigationPolicy();', sandbox);

    let playerClosed = false;
    sandbox.testVideoPlayerWindow = {
      isDestroyed: () => playerClosed,
      close() { playerClosed = true; },
    };
    vm.runInContext('videoPlayerWindow = testVideoPlayerWindow;', sandbox);
    navigate({ preventDefault() {} }, 'http://localhost:5500/Bordero/pages/bordero.html');
    assert.equal(playerClosed, false, 'Returning to Bordero must preserve the active video player.');

    playerClosed = false;
    sandbox.testVideoPlayerWindow = {
      isDestroyed: () => playerClosed,
      close() { playerClosed = true; },
    };
    vm.runInContext('videoPlayerWindow = testVideoPlayerWindow;', sandbox);
    navigate({ preventDefault() {} }, 'http://localhost:5500/Bordero/pages/videoclip.html');
    assert.equal(playerClosed, false, 'Navigating to another primary-only page must preserve the active video player.');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('natural video completion closes the Electron player and restores DISPLAY', () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-video-completion');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, ipcListeners } = loadElectronMainFor(tempDir);
    let playerClosed = false;
    const playerWindow = {
      isDestroyed: () => playerClosed,
      close() { playerClosed = true; },
      webContents: { send() {} },
    };
    sandbox.testVideoPlayerWindow = playerWindow;
    vm.runInContext('videoPlayerWindow = testVideoPlayerWindow;', sandbox);
    sandbox.ensureSecondaryDisplayPage = async () => true;

    ipcListeners['bordero-video-player:ended']({}, { url: 'https://example.test/clip.mp4' });

    assert.equal(playerClosed, true, 'Natural completion must close the video player window.');
    assert.equal(playerWindow.restoreDisplayOnClose, true, 'Closing after completion must restore the DISPLAY page.');
    assert.equal(
      vm.runInContext('electronVideoPlayerState.lastEvent', sandbox),
      'window-closed',
      'The completion flow must end with the player window closed.'
    );
    assert.ok(
      vm.runInContext('electronVideoPlayerState.lastCompletedAt', sandbox),
      'The completion event must still record the completion timestamp.'
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Electron player playback events update the secondary player playing state', () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-video-playing-state');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, ipcListeners } = loadElectronMainFor(tempDir);
    sandbox.testVideoPlayerWindow = { isDestroyed: () => false };
    vm.runInContext('videoPlayerWindow = testVideoPlayerWindow;', sandbox);

    ipcListeners['bordero-video-player:playback-state']({}, { isPlaying: true });
    assert.equal(vm.runInContext('electronVideoPlayerState.isPlaying', sandbox), true);

    ipcListeners['bordero-video-player:playback-state']({}, { isPlaying: false });
    assert.equal(vm.runInContext('electronVideoPlayerState.isPlaying', sandbox), false);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Electron player resume command reaches the existing secondary player window', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-video-resume');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows, ipcHandlers } = loadElectronMainFor(tempDir);
    const messages = [];
    createdWindows.push({
      isDestroyed: () => false,
      webContents: {
        send(channel) {
          messages.push(channel);
        }
      }
    });
    sandbox.testVideoPlayerWindow = createdWindows.at(-1);
    vm.runInContext('videoPlayerWindow = testVideoPlayerWindow;', sandbox);

    const result = await ipcHandlers['bordero-video-player:resume']();
    assert.equal(result.success, true);
    assert.deepEqual(messages, ['bordero-video-player:resume']);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Electron player exposes opt-in decode diagnostics and marks media errors inactive', () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-video-diagnostics');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows, ipcListeners } = loadElectronMainFor(tempDir);
    const playerUrl = vm.runInContext(
      "getVideoPlayerUrl({ url: 'http://localhost:5500/videos/sample.mp4', diagnostics: true })",
      sandbox
    );
    assert.equal(new URL(playerUrl).searchParams.get('diagnostics'), '1');

    const notifications = [];
    createdWindows.push({
      isDestroyed: () => false,
      webContents: {
        send(channel, payload) {
          notifications.push({ channel, payload });
        }
      }
    });
    sandbox.testVideoPlayerWindow = createdWindows.at(-1);
    vm.runInContext('videoPlayerWindow = testVideoPlayerWindow;', sandbox);
    vm.runInContext('electronVideoPlayerState.active = true;', sandbox);

    ipcListeners['bordero-video-player:playback-state']({}, {
      isPlaying: false,
      event: 'waiting',
      diagnostics: { bufferingCount: 2, droppedFrames: 5, totalFrames: 120, bufferedAheadSeconds: 0.4 }
    });
    assert.equal(vm.runInContext('electronVideoPlayerState.active', sandbox), true, 'buffering must not be treated as completion');
    assert.equal(vm.runInContext('electronVideoPlayerState.diagnostics.bufferingCount', sandbox), 2);

    ipcListeners['bordero-video-player:playback-state']({}, {
      isPlaying: false,
      event: 'error',
      errorCode: 3,
      diagnostics: { errorCode: 3 }
    });
    assert.equal(vm.runInContext('electronVideoPlayerState.active', sandbox), false);
    assert.equal(vm.runInContext('electronVideoPlayerState.lastEvent', sandbox), 'error');
    assert.equal(notifications.at(-1).channel, 'bordero-video-player:error');
    assert.equal(notifications.at(-1).payload.errorCode, 3);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('ensureWindows recreates a missing secondary window when primary already exists', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-window-repair');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.primaryWindow = {
      isDestroyed: () => false,
      webContents: { on() {}, send() {}, getURL() { return 'http://localhost:5500/Bordero/pages/bordero.html'; }, loadURL() { return Promise.resolve(); }, setZoomFactor() {} },
      setMenuBarVisibility() {},
      setVisibleOnAllWorkspaces() {},
      setAlwaysOnTop() {},
      setFullScreen() {},
      setBounds() {},
      show() {},
      focus() {},
      once() {},
      destroy() {},
    };
    sandbox.secondaryWindow = null;
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext('ensureWindows();', sandbox);

    const hasPrimary = vm.runInContext('Boolean(primaryWindow && !primaryWindow.isDestroyed())', sandbox);
    const hasSecondary = vm.runInContext('Boolean(secondaryWindow && !secondaryWindow.isDestroyed())', sandbox);

    assert.ok(hasPrimary, 'primaryWindow should remain available');
    assert.ok(hasSecondary, 'secondaryWindow should be recreated');
    assert.equal(createdWindows.length >= 2, true, 'ensureWindows should create both windows');
    const secondary = createdWindows.find((window) => window.options.kiosk);
    assert.ok(secondary, 'secondary monitor window should be created in kiosk mode');
    assert.equal(secondary.fullScreen, true, 'secondary monitor window should start fullscreen');
    secondary.setFullScreen(false);
    secondary.events['leave-full-screen']();
    assert.equal(secondary.fullScreen, true, 'secondary monitor window should return to fullscreen after leaving it');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('fullscreen windows move when their current bounds do not match the assigned monitor', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-fullscreen-monitor-bounds');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext('ensureWindows();', sandbox);

    const secondary = createdWindows.find((window) => window.options.kiosk);
    assert.ok(secondary, 'secondary monitor window should exist');
    secondary.bounds = { x: 0, y: 0, width: 1920, height: 1080 };
    const fullscreenCallsBefore = secondary.fullscreenCalls.length;

    vm.runInContext('applyWindowLayout();', sandbox);

    assert.deepEqual(secondary.fullscreenCalls.slice(fullscreenCallsBefore), [false, true, true]);
    assert.equal(secondary.bounds.x, 1920);
    assert.equal(secondary.bounds.width, 1920);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('a missing secondary display does not cover the primary and is restored when detected', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-missing-secondary-display');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows, setDisplays } = loadElectronMainFor(tempDir);
    setDisplays([
      { id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
    ]);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext('ensureWindows();', sandbox);
    assert.equal(createdWindows.filter((window) => window.options.kiosk).length, 0);
    assert.equal(await vm.runInContext('ensureSecondaryDisplayPage();', sandbox), false);
    assert.equal(await vm.runInContext('loadInTemporarySecondaryWindow("http://localhost:5500/Bordero/pages/display.html");', sandbox), false);

    setDisplays([
      { id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 },
      { id: 2, isPrimary: false, bounds: { x: 1920, y: 0, width: 1920, height: 1080 }, scaleFactor: 1 }
    ]);
    await vm.runInContext('ensureWindows();', sandbox);

    const secondary = createdWindows.find((window) => window.options.kiosk);
    assert.ok(secondary, 'secondary window should be created when a second display appears');
    assert.equal(secondary.bounds.x, 1920);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('manual Display closure persists across navigation until Display is explicitly reopened', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-manual-display-close');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows, ipcHandlers } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext('ensureWindows();', sandbox);
    const initialDisplayStatus = await ipcHandlers['bordero-window:display-status']();
    assert.equal(initialDisplayStatus.closed, false);
    const closeResult = await ipcHandlers['bordero-window:close-display']();
    assert.equal(closeResult.success, true);
    assert.equal(closeResult.closed, true);
    assert.equal((await ipcHandlers['bordero-window:display-status']()).closed, true);
    assert.equal(vm.runInContext('secondaryWindow', sandbox), null, 'the persistent Display window should close');

    await vm.runInContext("routeUrlByPolicy('http://localhost:5500/Bordero/pages/bordero.html', 'test-after-manual-display-close');", sandbox);
    assert.equal(vm.runInContext('secondaryWindow', sandbox), null, 'ordinary navigation must not recreate the manually closed Display');

    await vm.runInContext("routeUrlByPolicy('http://localhost:5500/Bordero/pages/display.html', 'test-reopen-display');", sandbox);
    assert.match(
      vm.runInContext('secondaryWindow.webContents.getURL()', sandbox),
      /Bordero\/pages\/display\.html/i,
      'explicitly opening Display should recreate the secondary window'
    );
    assert.equal((await ipcHandlers['bordero-window:display-status']()).closed, false);
    assert.equal(createdWindows.filter((window) => window.options.kiosk).length, 2, 'Display should only be recreated on explicit request');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('monitor swap deferred by Google auth popup is applied when the popup closes', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-auth-monitor-swap');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });
    await vm.runInContext('ensureWindows();', sandbox);

    const primary = createdWindows.find((window) => !window.options.kiosk);
    const secondary = createdWindows.find((window) => window.options.kiosk);
    const primaryBoundsBefore = primary.boundsCalls.length;
    const secondaryBoundsBefore = secondary.boundsCalls.length;
    const primaryFullscreenBefore = primary.fullscreenCalls.length;
    const secondaryFullscreenBefore = secondary.fullscreenCalls.length;

    vm.runInContext('activeAuthPopups = 1; currentSwapMonitors = true; applyWindowLayout({ relocateFullscreenWindows: true });', sandbox);
    assert.equal(vm.runInContext('pendingWindowLayout', sandbox), true);
    assert.equal(primary.boundsCalls.length, primaryBoundsBefore);
    assert.equal(secondary.boundsCalls.length, secondaryBoundsBefore);

    vm.runInContext('activeAuthPopups = 0; if (pendingWindowLayout) applyWindowLayout({ relocateFullscreenWindows: pendingFullscreenRelocation });', sandbox);

    assert.equal(vm.runInContext('pendingWindowLayout', sandbox), false);
    assert.equal(primary.boundsCalls.at(-1).x, 1920);
    assert.equal(secondary.boundsCalls.at(-1).x, 0);
    assert.deepEqual(primary.fullscreenCalls.slice(primaryFullscreenBefore), [false, true, true]);
    assert.deepEqual(secondary.fullscreenCalls.slice(secondaryFullscreenBefore), [false, true, true]);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('display resolution and DPI changes relocate fullscreen windows to the new monitor bounds', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-display-change');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });
  try {
    const { sandbox, createdWindows, setDisplays } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false, autoConfigureDisplay: true, dpiAutoScale: true,
    });
    await vm.runInContext('ensureWindows();', sandbox);
    const primary = createdWindows.find((window) => !window.options.kiosk);
    const secondary = createdWindows.find((window) => window.options.kiosk);
    const primaryFullscreenBefore = primary.fullscreenCalls.length;
    const secondaryFullscreenBefore = secondary.fullscreenCalls.length;
    setDisplays([
      { id: 1, isPrimary: true, bounds: { x: 0, y: 0, width: 2560, height: 1440 }, scaleFactor: 1.25 },
      { id: 2, isPrimary: false, bounds: { x: -3840, y: 0, width: 3840, height: 2160 }, scaleFactor: 1.5 },
    ]);
    vm.runInContext("handleDisplayChange({}, {}, ['bounds', 'scaleFactor']);", sandbox);
    assert.deepEqual(JSON.parse(JSON.stringify(primary.boundsCalls.at(-1))), { x: 0, y: 0, width: 2560, height: 1440 });
    assert.deepEqual(JSON.parse(JSON.stringify(secondary.boundsCalls.at(-1))), { x: -3840, y: 0, width: 3840, height: 2160 });
    assert.deepEqual(primary.fullscreenCalls.slice(primaryFullscreenBefore), [false, true, true]);
    assert.deepEqual(secondary.fullscreenCalls.slice(secondaryFullscreenBefore), [false, true, true]);
    assert.equal(primary.zoomCalls.at(-1), 0.8);
    assert.equal(secondary.zoomCalls.at(-1), 0.7);
    const boundsCallsBefore = primary.boundsCalls.length;
    vm.runInContext("handleDisplayChange({}, {}, ['workArea']);", sandbox);
    assert.equal(primary.boundsCalls.length, boundsCallsBefore, 'work-area-only events must not cause a fullscreen relocation loop');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('secondary display remains loaded while a temporary secondary page is foregrounded', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-temporary-secondary');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext('ensureWindows();', sandbox);
    const result = await vm.runInContext("loadInTemporarySecondaryWindow('http://localhost:5500/userform/pages/servizio.html?mode=display&output=text&text=debug');", sandbox);
    const state = vm.runInContext('({ secondary: secondaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow && temporarySecondaryWindow.webContents.getURL() })', sandbox);

    assert.equal(result, true, `temporary secondary load failed: ${JSON.stringify(result)}`);
    assert.match(state.secondary, /Bordero\/pages\/display\.html/i, `persistent secondary URL: ${state.secondary}`);
    assert.match(state.temporary, /userform\/pages\/servizio\.html\?mode=display/i, `temporary secondary URL: ${state.temporary}`);

    vm.runInContext('closeTemporarySecondaryWindow();', sandbox);
    assert.equal(vm.runInContext('Boolean(!temporarySecondaryWindow)', sandbox), true, 'temporary secondary page should close and reveal the persistent Display window');
    assert.equal(vm.runInContext('Boolean(secondaryWindow && secondaryWindow.focused)', sandbox), true, 'persistent Display window should be restored to the foreground');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('opening a new page closes any unmanaged local HTML window but keeps DISPLAY', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-close-unmanaged-pages');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });
    await vm.runInContext('ensureWindows();', sandbox);

    let childClosed = false;
    createdWindows.push({
      isDestroyed: () => childClosed,
      webContents: {
        getURL: () => 'http://localhost:5500/Bordero/pages/lista-serata.html',
        send() {},
      },
      close() { childClosed = true; },
    });

    await vm.runInContext(
      "routeUrlByPolicy('http://localhost:5500/Bordero/pages/bordero.html', 'test-new-primary-page');",
      sandbox,
    );

    assert.equal(childClosed, true, 'a secondary HTML child window should be explicitly closed');
    assert.match(
      vm.runInContext('secondaryWindow.webContents.getURL()', sandbox),
      /Bordero\/pages\/display\.html/i,
      'the persistent DISPLAY page should remain available on monitor 2',
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('temporary secondary pages route new links instead of leaving child windows open', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-secondary-overlay-navigation');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext(
      "routeUrlByPolicy('http://localhost:5500/pdf/viewers/pdf-viewer.html?file=first.pdf', 'test-first-overlay');",
      sandbox,
    );
    const firstOverlay = vm.runInContext('temporarySecondaryWindow', sandbox);
    assert.equal(typeof firstOverlay.webContents.windowOpenHandler, 'function');

    const result = firstOverlay.webContents.windowOpenHandler({
      url: 'http://localhost:5500/Bordero/pages/lista-serata.html',
    });
    assert.equal(result.action, 'deny', 'an app link must not create an unmanaged child window');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const currentOverlay = vm.runInContext('temporarySecondaryWindow', sandbox);
    assert.notEqual(currentOverlay, firstOverlay, 'the selected page should replace the previous overlay');
    assert.equal(firstOverlay.isDestroyed(), true, 'the previous secondary page should be closed');
    assert.match(currentOverlay.webContents.getURL(), /Bordero\/pages\/lista-serata\.html/i);
    assert.equal(
      createdWindows.filter((win) => win.options.alwaysOnTop && !win.isDestroyed()).length,
      1,
      'only one temporary fullscreen HTML page should remain on monitor 2',
    );

    let navigationPrevented = false;
    currentOverlay.webContents.events['will-navigate'](
      { preventDefault() { navigationPrevented = true; } },
      'http://localhost:5500/Bordero/pages/bordero.html',
    );
    assert.equal(navigationPrevented, true, 'same-window app navigation must be routed through the close policy');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(
      vm.runInContext('temporarySecondaryWindow', sandbox),
      null,
      'the previous secondary page should close after navigating to a primary-only page',
    );
    assert.match(
      vm.runInContext('secondaryWindow.webContents.getURL()', sandbox),
      /Bordero\/pages\/display\.html/i,
      'DISPLAY should be restored behind the primary-only page',
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('a late close event cannot lose the reference to the newly opened secondary page', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-secondary-overlay-close-race');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext(
      "routeUrlByPolicy('http://localhost:5500/pdf/viewers/pdf-viewer.html?file=first.pdf', 'test-first-overlay');",
      sandbox,
    );
    const firstOverlay = vm.runInContext('temporarySecondaryWindow', sandbox);
    firstOverlay.close = function delayCloseEvent() {
      this.closeRequested = true;
    };

    await vm.runInContext(
      "routeUrlByPolicy('http://localhost:5500/Bordero/pages/lista-serata.html', 'test-second-overlay');",
      sandbox,
    );
    const secondOverlay = vm.runInContext('temporarySecondaryWindow', sandbox);
    assert.notEqual(secondOverlay, firstOverlay);

    firstOverlay.closed = true;
    firstOverlay.onClosed();
    assert.equal(
      vm.runInContext('temporarySecondaryWindow', sandbox),
      secondOverlay,
      'closing an old window must not clear the active window reference',
    );

    await vm.runInContext(
      "routeUrlByPolicy('http://localhost:5500/pdf/viewers/pdf-viewer.html?file=third.pdf', 'test-third-overlay');",
      sandbox,
    );
    const thirdOverlay = vm.runInContext('temporarySecondaryWindow', sandbox);
    assert.notEqual(thirdOverlay, secondOverlay);
    assert.equal(secondOverlay.isDestroyed(), true, 'the prior active page should close before opening the next one');
    assert.match(thirdOverlay.webContents.getURL(), /pdf\/viewers\/pdf-viewer\.html\?file=third\.pdf/i);
    assert.equal(
      createdWindows.filter((win) => win.options.alwaysOnTop && !win.isDestroyed()).length,
      1,
      'only the latest temporary page should remain open',
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('explicit Display closure closes the persistent page behind a temporary secondary page', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-display-close-behind-overlay');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox, createdWindows, ipcHandlers } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    await vm.runInContext('ensureWindows();', sandbox);
    await vm.runInContext("loadInTemporarySecondaryWindow('http://localhost:5500/userform/pages/servizio.html?mode=display');", sandbox);
    const closeResult = await ipcHandlers['bordero-window:close-display']();

    assert.equal(closeResult.success, true);
    assert.equal(closeResult.closed, true);
    assert.equal(vm.runInContext('secondaryWindow', sandbox), null, 'the persistent Display should close');
    assert.equal(
      vm.runInContext('Boolean(temporarySecondaryWindow && !temporarySecondaryWindow.isDestroyed())', sandbox),
      true,
      'the foreground temporary page should remain open'
    );
    assert.equal(
      vm.runInContext('displayManuallyClosed', sandbox),
      true,
      'ordinary navigation must not recreate the manually closed Display'
    );
    assert.equal(createdWindows.filter((window) => window.options.kiosk).length, 2);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('SERVIZIO keeps operator controls primary and sends publication modes only to the secondary monitor', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-servizio-unified');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    const openResult = await vm.runInContext("routeUrlByPolicy('http://localhost:5500/USERFORM/pages/SERVIZIO.html', 'test-service-operator');", sandbox);
    const initialState = vm.runInContext('({ primary: primaryWindow.webContents.getURL(), secondary: secondaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow?.webContents.getURL() || null })', sandbox);
    const outputResult = await vm.runInContext("routeUrlByPolicy('http://localhost:5500/USERFORM/pages/SERVIZIO.html?mode=display&output=logo&id=logo-1', 'test-service-logo');", sandbox);
    const outputState = vm.runInContext('({ primary: primaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow?.webContents.getURL() || null })', sandbox);

    assert.equal(openResult.primaryUpdated, true);
    assert.equal(openResult.secondaryUpdated, true);
    assert.match(initialState.primary, /USERFORM\/pages\/SERVIZIO\.html$/i);
    assert.match(initialState.secondary, /Bordero\/pages\/display\.html/i);
    assert.equal(initialState.temporary, null, 'Opening the operator page must not publish the default message automatically.');
    assert.equal(outputResult.primaryUpdated, false, 'A display-mode update must not reload the operator window.');
    assert.equal(outputResult.secondaryUpdated, true);
    assert.equal(outputState.primary, initialState.primary);
    assert.match(outputState.temporary, /mode=display&output=logo&id=logo-1/i);

    vm.runInContext('closeTemporarySecondaryWindow();', sandbox);
    assert.match(vm.runInContext('secondaryWindow.webContents.getURL()', sandbox), /Bordero\/pages\/display\.html/i);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('QRCODE keeps operator navigation primary and opens a clean presentation on the secondary monitor', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-qrcode-secondary');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    const result = await vm.runInContext("routeUrlByPolicy('http://localhost:5500/USERFORM/pages/QRCODE.html', 'test-qrcode-route');", sandbox);
    const state = vm.runInContext('({ primary: primaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow?.webContents.getURL() || null })', sandbox);
    const secondaryUrl = new URL(state.temporary);

    assert.equal(result.primaryUpdated, true, 'The operator QRCODE page should stay on the primary monitor.');
    assert.equal(result.secondaryUpdated, true, 'A separate QRCODE presentation should open on the secondary monitor.');
    assert.equal(new URL(state.primary).searchParams.has('display'), false, 'The operator page should retain its navigation controls.');
    assert.equal(secondaryUrl.searchParams.get('display'), 'secondary', 'The secondary presentation should be explicitly marked.');

    const primary = vm.runInContext('primaryWindow', sandbox);
    let navigationPrevented = false;
    primary.webContents.events['will-navigate'](
      { preventDefault() { navigationPrevented = true; } },
      'http://localhost:5500/USERFORM/pages/PAGINA04.html',
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const afterNavigation = vm.runInContext('({ secondary: secondaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow })', sandbox);
    assert.equal(navigationPrevented, false, 'Primary-only navigation should continue in the primary window.');
    assert.equal(afterNavigation.temporary, null, 'Navigating to another project page should close the QRCODE secondary page.');
    assert.match(afterNavigation.secondary, /Bordero\/pages\/display\.html/i, 'The persistent DISPLAY page should remain loaded on the secondary monitor.');

    await vm.runInContext("routeUrlByPolicy('http://localhost:5500/USERFORM/pages/QRCODE.html', 'test-qrcode-reopen');", sandbox);
    const qrcodeWindow = vm.runInContext('temporarySecondaryWindow', sandbox);
    await vm.runInContext('ensureVideoPlayerWindow({ url: "https://example.test/video.mp4" });', sandbox);
    assert.equal(qrcodeWindow.isDestroyed(), true, 'Opening the video player should close the previous QRCODE secondary page.');
    assert.equal(vm.runInContext('temporarySecondaryWindow', sandbox), null, 'The previous temporary page should not remain open behind video.');
    const beforeVideoClose = vm.runInContext('videoPlayerWindow', sandbox);
    assert.ok(beforeVideoClose && !beforeVideoClose.isDestroyed(), 'The video player should open on the secondary monitor.');
    primary.webContents.events['will-navigate'](
      { preventDefault() {} },
      'http://localhost:5500/Bordero/pages/bordero.html',
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(
      vm.runInContext('videoPlayerWindow', sandbox),
      beforeVideoClose,
      'Returning to Bordero should preserve the player above the persistent DISPLAY page.',
    );
    primary.webContents.events['will-navigate'](
      { preventDefault() {} },
      'http://localhost:5500/USERFORM/pages/PAGINA09.html',
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    const afterVideoNavigation = vm.runInContext('({ secondary: secondaryWindow.webContents.getURL(), video: videoPlayerWindow })', sandbox);
    assert.equal(afterVideoNavigation.video, null, 'Navigating to another project page should close the video player.');
    assert.equal(beforeVideoClose.isDestroyed(), true, 'the previous secondary HTML page should be closed');
    assert.match(afterVideoNavigation.secondary, /Bordero\/pages\/display\.html/i, 'DISPLAY must remain loaded beneath the new page.');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('ScriptPDF management stays primary while its PDF viewer overlays the persistent Display page', async () => {
  const tempDir = path.join(__dirname, '..', '.tmp-electron-scriptpdf-secondary');
  fs.rmSync(tempDir, { recursive: true, force: true });
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const { sandbox } = loadElectronMainFor(tempDir);
    sandbox.ensureUnifiedServer = async () => {};
    sandbox.ensurePrimaryMonitorSelectionPreference = async () => ({
      swapPrimarySecondary: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
    });

    const result = await vm.runInContext("routeUrlByPolicy('http://localhost:5500/USERFORM/pages/SCRIPT-PDF.html', 'test-scriptpdf-route');", sandbox);
    const state = vm.runInContext('({ primary: primaryWindow.webContents.getURL(), secondary: secondaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow?.webContents.getURL() || null, options: temporarySecondaryWindow?.options || null })', sandbox);

    assert.equal(result.primaryUpdated, true, 'ScriptPDF management should open on the primary monitor.');
    assert.equal(result.secondaryUpdated, true, 'The persistent Display should stay available on the secondary monitor.');
    assert.match(state.primary, /USERFORM\/pages\/SCRIPT-PDF\.html/i, 'The ScriptPDF USERFORM page should be primary.');
    assert.match(state.secondary, /Bordero\/pages\/display\.html/i, 'Persistent Display should remain underneath the temporary page.');
    assert.equal(state.temporary, null, 'Opening ScriptPDF management should not create a temporary secondary window.');

    const pdfResult = await vm.runInContext("routeUrlByPolicy('http://localhost:5500/pdf/viewers/pdf-viewer.html?file=C%3A%5CVSC_SCRIPT_PDF%5Ctest.pdf&name=test.pdf', 'test-pdf-overlay');", sandbox);
    const pdfState = vm.runInContext('({ primary: primaryWindow.webContents.getURL(), secondary: secondaryWindow.webContents.getURL(), temporary: temporarySecondaryWindow.webContents.getURL(), options: temporarySecondaryWindow.options })', sandbox);
    assert.equal(pdfResult.secondaryUpdated, true, 'The PDF viewer should route to the managed secondary display.');
    assert.match(pdfState.primary, /USERFORM\/pages\/SCRIPT-PDF\.html/i, 'ScriptPDF management should remain open on the primary monitor.');
    assert.match(pdfState.secondary, /Bordero\/pages\/display\.html/i, 'DISPLAY should remain underneath the PDF viewer.');
    assert.match(pdfState.temporary, /pdf\/viewers\/pdf-viewer\.html\?file=/i, 'The selected PDF should load in the temporary window.');
    assert.equal(pdfState.options.alwaysOnTop, true, 'The PDF viewer should remain above DISPLAY.');

    vm.runInContext('closeTemporarySecondaryWindow();', sandbox);
    assert.equal(vm.runInContext('Boolean(!temporarySecondaryWindow)', sandbox), true, 'Closing ScriptPDF should close its temporary window.');
    assert.match(vm.runInContext('secondaryWindow.webContents.getURL()', sandbox), /Bordero\/pages\/display\.html/i, 'Closing ScriptPDF should restore Display.');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('webcam control stays out of managed USERFORM routes while standard pages remain managed', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'USERFORM', 'js', 'userform-page.js'), 'utf8');
  const start = source.indexOf('function normalizeRouteTarget');
  const end = source.indexOf('function openManagedPage');
  const snippet = source.slice(start, end);
  const context = {
    window: { location: { href: 'http://localhost:5500/' } },
    URL,
    console,
  };

  vm.runInNewContext(`${snippet}\nthis.isCanonicalUserFormRoute = isCanonicalUserFormRoute;`, context);

  assert.equal(context.isCanonicalUserFormRoute('http://localhost:5500/USERFORM/pages/WEBCAM.html'), false, 'webcam should not be routed to the secondary monitor');
  assert.equal(context.isCanonicalUserFormRoute('http://localhost:5500/USERFORM/pages/webcam.html?mode=preview#camera'), false, 'webcam must remain excluded with query strings and fragments');
  assert.equal(context.isCanonicalUserFormRoute('http://localhost:5500/USERFORM/pages/countdown.html'), true, 'COUNTDOWN should be routed');
  assert.equal(context.isCanonicalUserFormRoute('http://localhost:5500/USERFORM/pages/countdown-display.html'), true, 'COUNTDOWN display should be routed');
});
