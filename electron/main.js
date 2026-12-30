const { app, BrowserWindow, ipcMain, screen, dialog } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { projectConfig } = require('../config/config');
const { createChoreoProgramFileStore } = require('../Bordero/server/choreo-program-files');
const { registerCourseProgramFileHandlers } = require('./course-program-files');
const { createMachineUiPreferencesStore } = require('../config/machine-ui-preferences');
const { registerUiPreferencesHandlers } = require('./ui-preferences');
const { createWebcamRecorder } = require('./webcam-recorder');
const { createWebcamMediaRecorder } = require('./webcam-media-recorder');
const { registerWebcamRecorderIpc } = require('./webcam-recorder-ipc');
const { getLocalConfigPath } = require('../config/local-config');
const { resolveDisplayTargetsForWindows, buildDisplayLayoutConfig, buildElectronAppConfig } = require('./display-manager');
const {
  isFirebaseGoogleAuthPopupUrl,
  buildFirebaseGoogleAuthPopupOptions,
  focusFirebaseGoogleAuthPopup
} = require('./google-auth-popup');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const PAGE_POLICY_FILE = getLocalConfigPath('electron/page-policy.json', [path.join(__dirname, 'page-policy.json')]);

let primaryWindow;
let secondaryWindow;
let displayManuallyClosed = false;
let temporarySecondaryWindow;
let videoPlayerWindow;
let serverProcess;
let electronControlServer = null;
let ensureUnifiedServerPromise = null;
let currentSwapMonitors = false;
let currentAutoConfigureDisplay = true;
let currentDpiAutoScale = true;
let lastSecondaryDisplayAvailability = null;
let monitorPreferenceWatcher = null;
let isProgrammaticPrimaryLoad = false;
let isProgrammaticSecondaryLoad = false;
const programmaticSecondaryLoads = new WeakSet();
let secondaryPageBeforeLedDisplay = '';
let lastMonitorRouteEvent = null;
let electronVideoPlayerState = {
  active: false,
  isPlaying: false,
  mode: '',
  url: '',
  cameraName: '',
  diagnostics: {
    enabled: false,
    bufferingCount: 0,
    stalledCount: 0,
    totalFrames: 0,
    droppedFrames: 0,
    readyState: 0,
    networkState: 0,
    bufferedAheadSeconds: 0,
    errorCode: 0
  },
  lastPlayRequestedAt: '',
  lastStoppedAt: '',
  lastCompletedAt: '',
  lastEvent: 'idle'
};
const webcamRecorder = createWebcamRecorder({
  recordingDir: projectConfig.userformRecordingsDir,
  ffmpegCandidates: projectConfig.ffmpegCandidates
});
const webcamMediaRecorder = createWebcamMediaRecorder({
  recordingDir: projectConfig.userformRecordingsDir,
  ffmpegCandidates: projectConfig.ffmpegCandidates
});

const MONITOR_PREFERENCES_FILE = getLocalConfigPath('electron/monitor-preferences.json', [path.join(__dirname, 'monitor-preferences.json')]);
const ELECTRON_CONTROL_PORT = process.env.ELECTRON_CONTROL_PORT ? parseInt(process.env.ELECTRON_CONTROL_PORT, 10) : 5512;
const DISPLAY_PAGE_PATH = '/Bordero/pages/display.html';
const PRIMARY_DEFAULT_PAGE_PATH = '/Bordero/pages/bordero.html';
const PRIMARY_ONLY_PREFIXES = ['/userform/', '/operatore/', '/operator/'];
const PAGE_POLICY = new Map([
  ['/bordero/pages/admin.html', { primary: true, secondary: false }],
  ['/bordero/pages/bordero-presentazione.html', { primary: true, secondary: true }],
  ['/bordero/pages/bordero.html', { primary: true, secondary: false }],
  ['/bordero/pages/dj-preselezione.html', { primary: true, secondary: false }],
  ['/bordero/pages/brani-nascosti.html', { primary: true, secondary: false }],
  ['/bordero/index.html', { primary: true, secondary: false }],
  ['/bordero/pages/brani-eseguiti.html', { primary: true, secondary: true }],
  ['/bordero/pages/coreografie-stampa.html', { primary: true, secondary: false }],
  ['/bordero/pages/coreografie-corsi.html', { primary: true, secondary: false }],
  ['/bordero/pages/richieste-veloci.html', { primary: true, secondary: false }],
  ['/bordero/pages/display.html', { primary: false, secondary: true }],
  ['/bordero/pages/elenco-richieste.html', { primary: true, secondary: false }],
  ['/bordero/pages/lista-serata.html', { primary: true, secondary: true }],
  ['/bordero/pages/location.html', { primary: true, secondary: false }],
  ['/bordero/pages/next-coreo.html', { primary: true, secondary: true }],
  ['/bordero/pages/risultati.html', { primary: true, secondary: true }],
  ['/bordero/pages/video-player.html', { primary: false, secondary: true }],
  ['/bordero/pages/videoclip.html', { primary: true, secondary: false }],
  ['/eventi/eventi.html', { primary: true, secondary: false }],
  ['/eventi/public/eventi.html', { primary: true, secondary: false }],
  ['/eventi/admin.html', { primary: true, secondary: false }],
  ['/eventi/coreografie-aggiuntive.html', { primary: true, secondary: false }],
  ['/eventi/dj-manager.html', { primary: true, secondary: false }],
  ['/eventi/documentation.html', { primary: true, secondary: false }],
  ['/eventi/non-spuntati.html', { primary: true, secondary: false }],
  ['/eventi/prenotati.html', { primary: true, secondary: false }],
  ['/eventi/qr.html', { primary: true, secondary: false }],
  ['/eventi/spuntati.html', { primary: true, secondary: false }],
  ['/eventi/statistiche-dj.html', { primary: true, secondary: false }],
  ['/eventi/tutti.html', { primary: true, secondary: false }],
  ['/eventi/visualizer.html', { primary: false, secondary: true }],
  ['/diagnostica.html', { primary: true, secondary: false }],
  ['/USERFORM/pages/SCRIPT-PDF.html', { primary: true, secondary: false }],
  ['/pdf/pages/script-pdf-gestione.html', { primary: true, secondary: false }],
  ['/pdf/viewers/pdf-viewer.html', { primary: false, secondary: true }],
  ['/pdf/viewers/scriptpdf1.html', { primary: true, secondary: false }],
  ['/scriptpdf1.html', { primary: true, secondary: false }],
  ['/prova/scriptpdf1.html', { primary: true, secondary: false }],
  ['/prova/report.html', { primary: true, secondary: false }],
  ['/prova/report_black.html', { primary: true, secondary: false }],
  ['/prova/report_white.html', { primary: true, secondary: false }],
  ['/prova/logo.html', { primary: true, secondary: false }],
  ['/prova/image.html', { primary: true, secondary: false }],
  ['/vdj/test-vdj.html', { primary: true, secondary: false }],
  ['/led-display/', { primary: false, secondary: true }],
  ['/leddisplay/server/static/index.html', { primary: false, secondary: true }],
  ['/led-display/off.html', { primary: false, secondary: true }],
  ['/leddisplay.html', { primary: true, secondary: false }],
  ['/userform/pages/qrcode.html', { primary: true, secondary: true }],
  ['/userform/pages/servizio.html', { primary: true, secondary: false }],
  ['/userform/pages/countdown.html', { primary: true, secondary: false }],
  ['/userform/pages/report.html', { primary: true, secondary: false }],
  ['/userform/pages/countdown-display.html', { primary: false, secondary: true }],
  ['/userform/pages/pagina04.html', { primary: true, secondary: false }],
  ['/userform/pages/collegamenti.html', { primary: true, secondary: false }],
  ['/userform/pages/pagina07.html', { primary: true, secondary: false }],
  ['/userform/pages/pagina09.html', { primary: true, secondary: false }],
  ['/userform/pages/pagina10.html', { primary: true, secondary: false }],
  ['/userform/pages/pagina11.html', { primary: true, secondary: false }],
  ['/userform/pages/scaletta.html', { primary: true, secondary: false }]
]);

const FORCED_PAGE_POLICY = new Map([
  ['/eventi/visualizer.html', { primary: false, secondary: true }],
  ['/eventi/public/visualizer.html', { primary: false, secondary: true }]
]);

let currentPagePolicy = new Map(PAGE_POLICY);

function keepSecondaryWindowFullscreen(win) {
  if (!win || typeof win.on !== 'function') {
    return;
  }

  win.on('leave-full-screen', () => {
    if (win.isDestroyed()) {
      return;
    }

    try {
      win.setFullScreen(true);
    } catch (error) {
      console.warn('Unable to restore fullscreen on secondary monitor:', error?.message || error);
    }
  });
}

function normalizePolicyPath(pagePath) {
  const normalized = normalizePathname(pagePath || '');
  return normalized || String(pagePath || '').trim().toLowerCase();
}

function sanitizePagePolicyEntry(value) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const primary = Boolean(value.primary);
  const secondary = Boolean(value.secondary);

  if (!primary && !secondary) {
    return { primary: true, secondary: false };
  }

  return { primary, secondary };
}

function discoverManagedPagePolicies() {
  const discovered = new Map();
  const roots = [
    { directory: path.join(__dirname, '..'), prefix: '', excludePublicDirectory: true },
    { directory: path.join(__dirname, '..', 'public'), prefix: '', excludePublicDirectory: false }
  ];

  const visit = (directory, prefix, excludePublicDirectory = false) => {
    if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) return;

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      if (excludePublicDirectory && !prefix && entry.name === 'public') continue;

      const absolutePath = path.join(directory, entry.name);
      const relativePath = path.posix.join(prefix, entry.name).replace(/^\/+/, '');
      if (entry.isDirectory()) {
        visit(absolutePath, relativePath);
        continue;
      }

      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.html')) continue;
      const routePath = `/${relativePath.replace(/\\/g, '/').toLowerCase()}`;
      discovered.set(routePath, { primary: true, secondary: false });
    }
  };

  for (const root of roots) {
    visit(root.directory, root.prefix, root.excludePublicDirectory);
  }

  return discovered;
}

function readElectronPagePolicy() {
  try {
    const merged = new Map(discoverManagedPagePolicies());
    for (const [pathKey, policy] of PAGE_POLICY.entries()) {
      merged.set(pathKey, policy);
    }

    const applyForcedPolicies = () => {
      for (const [pathKey, policy] of FORCED_PAGE_POLICY.entries()) {
        merged.set(pathKey, policy);
      }
      return merged;
    };

    if (!fs.existsSync(PAGE_POLICY_FILE)) return applyForcedPolicies();

    const raw = fs.readFileSync(PAGE_POLICY_FILE, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!raw) return applyForcedPolicies();

    const parsed = JSON.parse(raw);
    const persisted = new Map();

    if (parsed && typeof parsed === 'object') {
      for (const [pathKey, value] of Object.entries(parsed)) {
        const normalized = normalizePolicyPath(pathKey);
        if (!normalized) continue;

        const sanitized = sanitizePagePolicyEntry(value);
        if (!sanitized) continue;

        persisted.set(normalized, sanitized);
      }
    }

    for (const [pathKey, policy] of persisted.entries()) {
      merged.set(pathKey, policy);
    }
    return applyForcedPolicies();
  } catch (error) {
    console.warn('Unable to read page policy file:', error?.message || error);
    return new Map([...PAGE_POLICY, ...FORCED_PAGE_POLICY]);
  }
}

function writeElectronPagePolicy(policyMap) {
  const payload = {};
  for (const [pathKey, value] of policyMap.entries()) {
    payload[pathKey] = {
      primary: Boolean(value.primary),
      secondary: Boolean(value.secondary)
    };
  }

  try {
    fs.writeFileSync(PAGE_POLICY_FILE, JSON.stringify(payload, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.warn('Unable to write page policy file:', error?.message || error);
    return false;
  }
}

function loadElectronPagePolicy() {
  currentPagePolicy = readElectronPagePolicy();
  return currentPagePolicy;
}

function updateElectronPagePolicy(pathname, primary, secondary) {
  const normalized = normalizePolicyPath(pathname);
  if (!normalized) {
    throw new Error('Invalid page path');
  }

  if (FORCED_PAGE_POLICY.has(normalized)) {
    const forcedPolicy = FORCED_PAGE_POLICY.get(normalized);
    currentPagePolicy.set(normalized, forcedPolicy);
    writeElectronPagePolicy(currentPagePolicy);
    return forcedPolicy;
  }

  const existingPolicy = currentPagePolicy.has(normalized)
    ? currentPagePolicy.get(normalized)
    : (PAGE_POLICY.get(normalized) || { primary: true, secondary: false });

  let effectivePrimary = primary !== undefined ? Boolean(primary) : Boolean(existingPolicy.primary);
  const effectiveSecondary = secondary !== undefined ? Boolean(secondary) : Boolean(existingPolicy.secondary);

  if (!effectivePrimary && !effectiveSecondary) {
    effectivePrimary = true;
  }

  currentPagePolicy.set(normalized, {
    primary: effectivePrimary,
    secondary: effectiveSecondary
  });
  writeElectronPagePolicy(currentPagePolicy);
  return currentPagePolicy.get(normalized);
}

function getPagePolicyEntries() {
  return Array.from(currentPagePolicy.entries()).map(([pathKey, policy]) => ({
    path: pathKey,
    primary: Boolean(policy.primary),
    secondary: Boolean(policy.secondary)
  }));
}

loadElectronPagePolicy();

function sanitizeMonitorPreferences(parsed = {}) {
  const explicitChoice = Number(parsed?.primaryMonitorChoice);
  const hasValidExplicitChoice = explicitChoice === 1 || explicitChoice === 2;
  const primaryMonitorChoice = hasValidExplicitChoice ? explicitChoice : 1;
  const swapPrimarySecondary = hasValidExplicitChoice ? primaryMonitorChoice === 2 : false;

  return {
    swapPrimarySecondary,
    primaryMonitorChoice,
    selectionConfirmed: Boolean(parsed && parsed.selectionConfirmed),
    autoConfigureDisplay: parsed?.autoConfigureDisplay !== false,
    dpiAutoScale: parsed?.dpiAutoScale !== false,
    secondaryMonitorAutoScale: parsed?.secondaryMonitorAutoScale !== false
  };
}

function readMonitorPreferences() {
  try {
    if (!fs.existsSync(MONITOR_PREFERENCES_FILE)) {
      return {
        swapPrimarySecondary: false,
        primaryMonitorChoice: 1,
        selectionConfirmed: false,
        autoConfigureDisplay: true,
        dpiAutoScale: true,
        secondaryMonitorAutoScale: true
      };
    }
    const raw = fs.readFileSync(MONITOR_PREFERENCES_FILE, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!raw) {
      return {
        swapPrimarySecondary: false,
        primaryMonitorChoice: 1,
        selectionConfirmed: false,
        autoConfigureDisplay: true,
        dpiAutoScale: true,
        secondaryMonitorAutoScale: true
      };
    }
    const parsed = JSON.parse(raw);
    return sanitizeMonitorPreferences(parsed);
  } catch (error) {
    console.warn('Failed to read monitor preferences, using default:', error.message || error);
    return {
      swapPrimarySecondary: false,
      primaryMonitorChoice: 1,
      selectionConfirmed: false,
      autoConfigureDisplay: true,
      dpiAutoScale: true,
      secondaryMonitorAutoScale: true
    };
  }
}

let activeAuthPopups = 0;
let pendingWindowLayout = false;
let pendingFullscreenRelocation = false;

function applyWindowLayout({ relocateFullscreenWindows = false } = {}) {
  if (activeAuthPopups > 0) {
    pendingWindowLayout = true;
    pendingFullscreenRelocation = pendingFullscreenRelocation || relocateFullscreenWindows;
    return;
  }

  pendingWindowLayout = false;
  pendingFullscreenRelocation = false;

  const displays = screen.getAllDisplays();
  const targets = resolveDisplayTargetsForWindows(displays, {
    swapPrimarySecondary: currentSwapMonitors
  });
  const hasSecondaryDisplay = Boolean(
    targets.mainDisplay
    && targets.monitorDisplay
    && targets.mainDisplay.id !== targets.monitorDisplay.id
  );
  const secondaryDisplayBecameAvailable = hasSecondaryDisplay && lastSecondaryDisplayAvailability === false;

  const primaryLayout = currentAutoConfigureDisplay
    ? buildDisplayLayoutConfig(targets.mainDisplay, { width: 1400, height: 900, fullscreen: true })
    : { x: 0, y: 0, width: 1400, height: 900, zoomFactor: 1 };
  const secondaryLayout = currentAutoConfigureDisplay
    ? buildDisplayLayoutConfig(targets.monitorDisplay, { width: 1280, height: 720, fullscreen: true })
    : { x: 0, y: 0, width: 1280, height: 720, zoomFactor: 1 };

  const applyLayout = (win, layout) => {
    if (!win || win.isDestroyed()) {
      return;
    }

    try {
      const wasFullscreen = win.isFullScreen();
      const bounds = {
        x: layout.x,
        y: layout.y,
        width: layout.width,
        height: layout.height
      };
      const currentBounds = typeof win.getBounds === 'function' ? win.getBounds() : null;
      const boundsChanged = currentBounds && (
        currentBounds.x !== bounds.x
        || currentBounds.y !== bounds.y
        || currentBounds.width !== bounds.width
        || currentBounds.height !== bounds.height
      );
      const restoreFullscreen = wasFullscreen && (relocateFullscreenWindows || boundsChanged);

      if (restoreFullscreen) {
        win.setFullScreen(false);
      }

      win.setBounds(bounds);

      if (restoreFullscreen) {
        win.setFullScreen(true);
      }
    } catch (error) {
      console.warn('Unable to set window bounds:', error?.message || error);
    }

    try {
      win.setFullScreen(true);
    } catch (error) {
      console.warn('Unable to set fullscreen for window:', error?.message || error);
    }

    try {
      win.webContents.setZoomFactor(layout.zoomFactor);
    } catch (error) {
      console.warn('Unable to apply zoom factor:', error?.message || error);
    }
  };

  if (primaryWindow && !primaryWindow.isDestroyed()) {
    applyLayout(primaryWindow, primaryLayout);
  }

  const secondaryWindows = [secondaryWindow, videoPlayerWindow, temporarySecondaryWindow]
    .filter((win) => win && !win.isDestroyed());
  if (hasSecondaryDisplay) {
    secondaryWindows.forEach((win) => applyLayout(win, secondaryLayout));
    if (secondaryDisplayBecameAvailable) {
      if (!displayManuallyClosed && secondaryWindow && !secondaryWindow.isDestroyed()) {
        secondaryWindow.show();
      }
      [videoPlayerWindow, temporarySecondaryWindow]
        .filter((win) => win && !win.isDestroyed())
        .forEach((win) => win.show());
    }
  } else {
    if (lastSecondaryDisplayAvailability !== false) {
      console.warn('Electron did not detect a secondary display; keeping secondary windows hidden.');
    }
    secondaryWindows.forEach((win) => win.hide());
  }

  lastSecondaryDisplayAvailability = hasSecondaryDisplay;
}

function buildMonitorPreferencesPayload(preferences = {}, defaults = {}) {
  const explicitChoice = Number(preferences?.primaryMonitorChoice);
  const fallbackChoice = Number(defaults?.primaryMonitorChoice) === 2 ? 2 : 1;

  const primaryMonitorChoice = (explicitChoice === 1 || explicitChoice === 2)
    ? explicitChoice
    : fallbackChoice;

  const swapPrimarySecondary = primaryMonitorChoice === 2;
  const selectionConfirmed = Object.prototype.hasOwnProperty.call(preferences, 'selectionConfirmed')
    ? Boolean(preferences.selectionConfirmed)
    : Boolean(defaults.selectionConfirmed);

  const payload = {
    primaryMonitorChoice,
    swapPrimarySecondary,
    selectionConfirmed,
    autoConfigureDisplay: Object.prototype.hasOwnProperty.call(preferences, 'autoConfigureDisplay') ? Boolean(preferences.autoConfigureDisplay !== false) : true,
    dpiAutoScale: Object.prototype.hasOwnProperty.call(preferences, 'dpiAutoScale') ? Boolean(preferences.dpiAutoScale !== false) : true,
    secondaryMonitorAutoScale: Object.prototype.hasOwnProperty.call(preferences, 'secondaryMonitorAutoScale') ? Boolean(preferences.secondaryMonitorAutoScale !== false) : true,
    updatedAt: new Date().toISOString()
  };

  if (preferences?.source) {
    payload.source = String(preferences.source);
  }

  return payload;
}

function writeMonitorPreferences(preferences = {}, defaults = {}) {
  const payload = buildMonitorPreferencesPayload(preferences, defaults);
  fs.mkdirSync(path.dirname(MONITOR_PREFERENCES_FILE), { recursive: true });
  fs.writeFileSync(MONITOR_PREFERENCES_FILE, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

async function ensurePrimaryMonitorSelectionPreference() {
  const current = readMonitorPreferences();
  if (current.selectionConfirmed && (current.primaryMonitorChoice === 1 || current.primaryMonitorChoice === 2)) {
    return current;
  }

  try {
    const response = await dialog.showMessageBox({
      type: 'question',
      title: 'Bordero - Selezione Monitor Principale',
      message: 'Monitor principale su cui eseguire Bordero?',
      detail: 'Scegli 1 o 2. Il monitor 1 e predefinito.',
      buttons: ['1 (predefinito)', '2 (scambia monitor)'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      normalizeAccessKeys: true
    });

    const primaryMonitorChoice = response?.response === 1 ? 2 : 1;
    const saved = writeMonitorPreferences({
      primaryMonitorChoice,
      selectionConfirmed: true,
      source: 'electron-prompt'
    }, current);

    console.log(`Primary monitor selected via prompt: ${saved.primaryMonitorChoice}`);
    return saved;
  } catch (error) {
    console.warn('Monitor selection prompt failed, using default monitor 1:', error?.message || error);
    const saved = writeMonitorPreferences({
      primaryMonitorChoice: 1,
      selectionConfirmed: true,
      source: 'electron-prompt-fallback'
    }, current);
    return saved;
  }
}

function syncMonitorPreferencesFromDisk() {
  const preferences = readMonitorPreferences();
  const shouldSwap = Boolean(preferences.swapPrimarySecondary);
  const nextAutoConfigure = Boolean(preferences.autoConfigureDisplay !== false);
  const nextDpiAutoScale = Boolean(preferences.dpiAutoScale !== false);
  const monitorAssignmentChanged = shouldSwap !== currentSwapMonitors;
  const changed = monitorAssignmentChanged
    || nextAutoConfigure !== currentAutoConfigureDisplay
    || nextDpiAutoScale !== currentDpiAutoScale;
  if (shouldSwap !== currentSwapMonitors) {
    currentSwapMonitors = shouldSwap;
    console.log(`Monitor swap preference changed: ${currentSwapMonitors ? 'ON' : 'OFF'}`);
  }

  currentAutoConfigureDisplay = nextAutoConfigure;
  currentDpiAutoScale = nextDpiAutoScale;
  if (changed) {
    applyWindowLayout({ relocateFullscreenWindows: monitorAssignmentChanged });
  }
}

function watchMonitorPreferences() {
  if (monitorPreferenceWatcher) {
    return;
  }

  monitorPreferenceWatcher = setInterval(syncMonitorPreferencesFromDisk, 1000);
}

function stopWatchMonitorPreferences() {
  if (monitorPreferenceWatcher) {
    clearInterval(monitorPreferenceWatcher);
    monitorPreferenceWatcher = null;
  }
}

function waitForServer(url, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();

    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });

      req.on('error', () => {
        if (Date.now() - startedAt > timeoutMs) {
          reject(new Error(`Server did not respond at ${url} within ${timeoutMs}ms`));
          return;
        }

        setTimeout(attempt, 1000);
      });
    };

    attempt();
  });
}

function ensureUnifiedServer() {
  if (ensureUnifiedServerPromise) {
    return ensureUnifiedServerPromise;
  }

  ensureUnifiedServerPromise = waitForServer('http://127.0.0.1:5500', 1500)
    .then(() => {
      console.log('Unified server already available');
    })
    .catch(() => {
      const serverScript = path.join(__dirname, '..', 'unified-server.js');
      serverProcess = spawn(process.execPath, [serverScript], {
        cwd: path.join(__dirname, '..'),
        windowsHide: false,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        stdio: ['ignore', 'pipe', 'pipe']
      });

      serverProcess.stdout.on('data', (chunk) => {
        process.stdout.write(chunk);
      });

      serverProcess.stderr.on('data', (chunk) => {
        process.stderr.write(chunk);
      });

      serverProcess.on('exit', (code) => {
        if (code !== 0 && !app.isQuitting) {
          console.warn(`Unified server exited with code ${code}`);
        }
        if (serverProcess && serverProcess.exitCode !== null) {
          serverProcess = null;
        }
      });

      return waitForServer('http://127.0.0.1:5500', 120000);
    })
    .finally(() => {
      ensureUnifiedServerPromise = null;
    });

  return ensureUnifiedServerPromise;
}

function createWindow(url, options = {}) {
  const win = new BrowserWindow({
    ...options,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  if (win && typeof win.loadURL === 'function') {
    win.loadURL(url).catch((error) => {
      if (!isNavigationAborted(error)) {
        console.warn('Unable to load initial window URL:', error?.message || error);
      }
    });
  } else if (win && win.webContents && typeof win.webContents.loadURL === 'function') {
    win.webContents.loadURL(url).catch((error) => {
      if (!isNavigationAborted(error)) {
        console.warn('Unable to load initial window URL:', error?.message || error);
      }
    });
  }

  return win;
}

function isNavigationAborted(error) {
  return error?.code === 'ERR_ABORTED' || /\bERR_ABORTED\b/.test(String(error?.message || error));
}

async function loadUrlInWindow(targetWindow, url) {
  if (!targetWindow || targetWindow.isDestroyed && targetWindow.isDestroyed()) {
    return false;
  }

  const loader = targetWindow.webContents && typeof targetWindow.webContents.loadURL === 'function'
    ? targetWindow.webContents
    : targetWindow;

  if (!loader || typeof loader.loadURL !== 'function') {
    return false;
  }

  try {
    await loader.loadURL(url);
    return true;
  } catch (error) {
    if (isNavigationAborted(error)) {
      return false;
    }
    throw error;
  }
}

function toAbsoluteAppUrl(pagePath) {
  const raw = typeof pagePath === 'string' && pagePath.trim().length > 0
    ? pagePath.trim()
    : DISPLAY_PAGE_PATH;

  try {
    return new URL(raw, 'http://localhost:5500').toString();
  } catch (_) {
    return `http://localhost:5500${DISPLAY_PAGE_PATH}`;
  }
}

function tryParseUrl(candidateUrl) {
  try {
    return new URL(String(candidateUrl || ''), 'http://localhost:5500');
  } catch (_) {
    return null;
  }
}

function normalizePathname(candidateUrl) {
  const parsed = tryParseUrl(candidateUrl);
  if (!parsed) {
    return '';
  }

  return String(parsed.pathname || '').toLowerCase();
}

function isManagedHtmlAppUrl(candidateUrl) {
  const parsed = tryParseUrl(candidateUrl);
  if (!parsed) {
    return false;
  }

  const host = (parsed.hostname || '').toLowerCase();
  if (host && host !== 'localhost' && host !== '127.0.0.1') {
    return false;
  }

  return normalizePathname(parsed.toString()).endsWith('.html');
}

function isCanonicalUserFormPage(candidateUrl) {
  const normalizedPath = normalizePathname(candidateUrl);
  return /^\/userform\/pages\/[^/]+\.html$/i.test(normalizedPath);
}

function getMonitorPolicyForUrl(candidateUrl) {
  const normalizedPath = normalizePathname(candidateUrl);
  const parsedUrl = tryParseUrl(candidateUrl);

  if (normalizedPath === '/userform/pages/servizio.html' && parsedUrl?.searchParams.get('mode') === 'display') {
    return { primary: false, secondary: true };
  }

  if (currentPagePolicy.has(normalizedPath)) {
    return currentPagePolicy.get(normalizedPath);
  }

  if (PAGE_POLICY.has(normalizedPath)) {
    return PAGE_POLICY.get(normalizedPath);
  }

  if (isCanonicalUserFormPage(candidateUrl)) {
    return { primary: true, secondary: false };
  }

  if (PRIMARY_ONLY_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))) {
    return { primary: true, secondary: false };
  }

  return { primary: true, secondary: false };
}

function broadcastMonitorPolicyRouteEvent(payload = {}) {
  const eventPayload = {
    timestamp: new Date().toISOString(),
    ...payload
  };

  lastMonitorRouteEvent = eventPayload;

  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed()) {
      win.webContents.send('bordero-monitor-policy:routed', eventPayload);
    }
  });
}

function isDisplayPageUrl(candidateUrl) {
  return normalizePathname(candidateUrl).endsWith(DISPLAY_PAGE_PATH.toLowerCase());
}

function isLedDisplayPageUrl(candidateUrl) {
  const pathname = normalizePathname(candidateUrl);
  return pathname === '/led-display' || pathname === '/led-display/' || pathname === '/leddisplay/server/static/index.html';
}

function getPrimaryDefaultUrl() {
  return `http://localhost:5500${PRIMARY_DEFAULT_PAGE_PATH}`;
}

function hasDistinctSecondaryDisplay() {
  const targets = resolveDisplayTargetsForWindows(screen.getAllDisplays(), {
    swapPrimarySecondary: currentSwapMonitors
  });
  return Boolean(
    targets.mainDisplay
    && targets.monitorDisplay
    && targets.mainDisplay.id !== targets.monitorDisplay.id
  );
}

async function loadInPrimaryWindow(url) {
  if (!primaryWindow || primaryWindow.isDestroyed()) {
    await ensureWindows();
  }

  if (!primaryWindow || primaryWindow.isDestroyed()) {
    return false;
  }

  try {
    isProgrammaticPrimaryLoad = true;
    const loaded = await loadUrlInWindow(primaryWindow, url || getPrimaryDefaultUrl());
    if (!loaded) {
      return false;
    }
    primaryWindow.setFullScreen(true);
    primaryWindow.show();
    primaryWindow.focus();
    applyWindowLayout();
    return true;
  } catch (error) {
    console.warn('Unable to load URL in primary window:', error?.message || error);
    return false;
  } finally {
    isProgrammaticPrimaryLoad = false;
  }
}

async function loadInSecondaryWindow(url) {
  if (!secondaryWindow || secondaryWindow.isDestroyed()) {
    await ensureWindows();
  }

  if (
    !secondaryWindow
    || secondaryWindow.isDestroyed()
    || !hasDistinctSecondaryDisplay()
  ) {
    return false;
  }

  const targetWindow = secondaryWindow;
  try {
    const targetUrl = url || `http://localhost:5500${DISPLAY_PAGE_PATH}`;
    const currentUrl = targetWindow.webContents.getURL();
    if (isLedDisplayPageUrl(targetUrl) && currentUrl && !isLedDisplayPageUrl(currentUrl)) {
      secondaryPageBeforeLedDisplay = currentUrl;
    }
    isProgrammaticSecondaryLoad = true;
    programmaticSecondaryLoads.add(targetWindow.webContents);
    const loaded = await loadUrlInWindow(targetWindow, targetUrl);
    if (!loaded) {
      return false;
    }
    targetWindow.setFullScreen(true);
    targetWindow.show();
    targetWindow.focus();
    applyWindowLayout();
    return true;
  } catch (error) {
    console.warn('Unable to load URL in secondary window:', error?.message || error);
    return false;
  } finally {
    isProgrammaticSecondaryLoad = false;
    programmaticSecondaryLoads.delete(targetWindow.webContents);
  }
}

async function closeTemporarySecondaryWindow() {
  if (temporarySecondaryWindow && !temporarySecondaryWindow.isDestroyed()) {
    temporarySecondaryWindow.close();
  }
  temporarySecondaryWindow = null;

  if (!secondaryWindow || secondaryWindow.isDestroyed()) {
    return;
  }

  if (!hasDistinctSecondaryDisplay()) {
    secondaryWindow.hide();
    return;
  }

  const currentUrl = secondaryWindow.webContents.getURL();
  if (!isDisplayPageUrl(currentUrl)) {
    const loaded = await loadUrlInWindow(secondaryWindow, `http://localhost:5500${DISPLAY_PAGE_PATH}`);
    if (!loaded) {
      return;
    }
  }

  secondaryWindow.setFullScreen(true);
  secondaryWindow.show();
  secondaryWindow.focus();
  applyWindowLayout();
}

async function closeSecondaryPageOverlays({ preserveVideoPlayer = false } = {}) {
  const protectedWindows = new Set(
    [primaryWindow, secondaryWindow, temporarySecondaryWindow, videoPlayerWindow].filter(Boolean),
  );
  if (temporarySecondaryWindow) {
    await closeTemporarySecondaryWindow();
  }
  if (!preserveVideoPlayer && videoPlayerWindow && !videoPlayerWindow.isDestroyed()) {
    closeVideoPlayerWindow({ restoreDisplay: false });
  }

  BrowserWindow.getAllWindows().forEach((win) => {
    if (
      protectedWindows.has(win)
      || win.isDestroyed()
      || !win.webContents
      || typeof win.webContents.getURL !== 'function'
    ) {
      return;
    }

    if (isManagedHtmlAppUrl(win.webContents.getURL())) {
      win.close();
    }
  });
}

function isPersistentSecondaryPageUrl(candidateUrl) {
  return isDisplayPageUrl(candidateUrl);
}

async function loadInTemporarySecondaryWindow(url) {
  await ensureSecondaryDisplayPage();
  if (!hasDistinctSecondaryDisplay()) {
    return false;
  }

  if (!temporarySecondaryWindow || temporarySecondaryWindow.isDestroyed()) {
    const targets = resolveDisplayTargetsForWindows(screen.getAllDisplays(), {
      swapPrimarySecondary: currentSwapMonitors
    });
    const layout = buildDisplayLayoutConfig(targets.monitorDisplay, { width: 1280, height: 720, fullscreen: true });

    const overlayWindow = createWindow(url, {
      width: layout.width,
      height: layout.height,
      x: layout.x,
      y: layout.y,
      show: false,
      fullscreen: true,
      kiosk: true,
      autoHideMenuBar: true,
      alwaysOnTop: true
    });
    temporarySecondaryWindow = overlayWindow;
    keepSecondaryWindowFullscreen(overlayWindow);
    overlayWindow.setMenuBarVisibility(false);
    overlayWindow.setFullScreen(true);
    overlayWindow.once('closed', () => {
      if (temporarySecondaryWindow === overlayWindow) {
        temporarySecondaryWindow = null;
      }
    });
    enforceSecondaryNavigationPolicy(overlayWindow);
  } else {
    const overlayWindow = temporarySecondaryWindow;
    programmaticSecondaryLoads.add(overlayWindow.webContents);
    try {
      await loadUrlInWindow(overlayWindow, url);
    } finally {
      programmaticSecondaryLoads.delete(overlayWindow.webContents);
    }
  }

  temporarySecondaryWindow.show();
  temporarySecondaryWindow.focus();
  applyWindowLayout();
  return true;
}

async function ensureSecondaryDisplayPage() {
  if (displayManuallyClosed) {
    return false;
  }

  if (!secondaryWindow || secondaryWindow.isDestroyed()) {
    await ensureWindows();
  }

  if (!secondaryWindow || secondaryWindow.isDestroyed()) {
    return false;
  }

  if (!hasDistinctSecondaryDisplay()) {
    secondaryWindow.hide();
    return false;
  }

  const currentUrl = secondaryWindow.webContents.getURL();
  if (!isDisplayPageUrl(currentUrl)) {
    const loaded = await loadUrlInWindow(secondaryWindow, `http://localhost:5500${DISPLAY_PAGE_PATH}`);
    if (!loaded) {
      return false;
    }
  }

  secondaryWindow.setFullScreen(true);
  secondaryWindow.show();
  applyWindowLayout();
  return true;
}

async function restoreSecondaryPageBeforeLedDisplay() {
  if (temporarySecondaryWindow && !temporarySecondaryWindow.isDestroyed()) {
    await closeTemporarySecondaryWindow();
    secondaryPageBeforeLedDisplay = '';
    return true;
  }

  const restoreUrl = secondaryPageBeforeLedDisplay || `http://localhost:5500${DISPLAY_PAGE_PATH}`;
  secondaryPageBeforeLedDisplay = '';
  return loadInSecondaryWindow(restoreUrl);
}

async function routeUrlByPolicy(targetUrl, source = 'unknown') {
  const absoluteTargetUrl = toAbsoluteAppUrl(targetUrl);
  if (isDisplayPageUrl(absoluteTargetUrl)) {
    displayManuallyClosed = false;
  }

  await ensureWindows();

  const policy = getMonitorPolicyForUrl(absoluteTargetUrl);
  await closeSecondaryPageOverlays({
    // Il player video vive sul monitor secondario: le pagine Bordero che
    // occupano solo il monitor principale (tabella, elenco richieste, ecc.)
    // non devono interrompere la riproduzione in corso.
    preserveVideoPlayer: Boolean(
      policy.primary
      && !policy.secondary
      && normalizePathname(absoluteTargetUrl).startsWith('/bordero/')
    )
  });

  const result = {
    url: absoluteTargetUrl,
    source,
    policy,
    primaryUpdated: false,
    secondaryUpdated: false
  };

  if (policy.primary) {
    await closeTemporarySecondaryWindow();
    result.primaryUpdated = await loadInPrimaryWindow(absoluteTargetUrl);
  }

  if (policy.secondary) {
    const secondaryTargetUrl = normalizePathname(absoluteTargetUrl) === '/userform/pages/qrcode.html'
      ? `${absoluteTargetUrl}${absoluteTargetUrl.includes('?') ? '&' : '?'}display=secondary`
      : normalizePathname(absoluteTargetUrl) === '/userform/pages/servizio.html' && !new URL(absoluteTargetUrl).searchParams.has('mode')
        ? `${absoluteTargetUrl}?mode=display&output=text`
      : absoluteTargetUrl;
    if (isPersistentSecondaryPageUrl(absoluteTargetUrl)) {
      await closeTemporarySecondaryWindow();
      result.secondaryUpdated = await loadInSecondaryWindow(absoluteTargetUrl);
    } else {
      result.secondaryUpdated = await loadInTemporarySecondaryWindow(secondaryTargetUrl);
    }
  } else {
    result.secondaryUpdated = await ensureSecondaryDisplayPage();
  }

  broadcastMonitorPolicyRouteEvent({
    source,
    url: absoluteTargetUrl,
    path: normalizePathname(absoluteTargetUrl),
    policy,
    primaryUpdated: Boolean(result.primaryUpdated),
    secondaryUpdated: Boolean(result.secondaryUpdated),
    swapPrimarySecondary: Boolean(currentSwapMonitors)
  });

  return result;
}

function attachFirebaseAuthPopupFocus(ownerWindow) {
  ownerWindow.webContents.on('did-create-window', (childWindow, details) => {
    if (!isFirebaseGoogleAuthPopupUrl(details?.url)) {
      return;
    }

    childWindow.once('ready-to-show', () => focusFirebaseGoogleAuthPopup(childWindow));
    focusFirebaseGoogleAuthPopup(childWindow);
    activeAuthPopups += 1;
    const chromeUserAgent = childWindow.webContents.getUserAgent()
      .replace(/\s*Electron\/\S+/i, '')
      .replace(/\s*bordero\S*\/\S+/i, '');
    childWindow.webContents.setUserAgent(chromeUserAgent);
    childWindow.webContents.on('did-fail-load', (_e, code, desc, failedUrl) => {
      console.warn('[auth-popup] did-fail-load', code, desc, failedUrl);
    });
    childWindow.webContents.on('did-navigate', (_e, navUrl) => {
      console.log('[auth-popup] navigate', navUrl);
      focusFirebaseGoogleAuthPopup(childWindow);
    });
    childWindow.once('closed', () => {
      console.log('[auth-popup] closed');
      activeAuthPopups = Math.max(0, activeAuthPopups - 1);
      if (activeAuthPopups === 0 && pendingWindowLayout) {
        applyWindowLayout({ relocateFullscreenWindows: pendingFullscreenRelocation });
      }
      if (primaryWindow && !primaryWindow.isDestroyed()) {
        primaryWindow.show();
        primaryWindow.focus();
      }
    });
  });
}

function enforceSecondaryNavigationPolicy(ownerWindow = secondaryWindow) {
  if (!ownerWindow || ownerWindow.isDestroyed()) {
    return;
  }

  ownerWindow.webContents.setWindowOpenHandler(({ url }) => {
    const authPopupOptions = buildFirebaseGoogleAuthPopupOptions(url, primaryWindow);
    if (authPopupOptions) {
      return { action: 'allow', overrideBrowserWindowOptions: authPopupOptions };
    }

    if (!isManagedHtmlAppUrl(url)) {
      return { action: 'allow' };
    }

    routeUrlByPolicy(url, 'secondary-window-open').catch((error) => {
      console.warn('Unable to route secondary window.open URL by policy:', error?.message || error);
    });
    return { action: 'deny' };
  });

  attachFirebaseAuthPopupFocus(ownerWindow);

  ownerWindow.webContents.on('will-navigate', (event, url) => {
    if (
      (ownerWindow === secondaryWindow && isProgrammaticSecondaryLoad)
      || programmaticSecondaryLoads.has(ownerWindow.webContents)
    ) {
      return;
    }

    if (!isManagedHtmlAppUrl(url)) {
      return;
    }

    const policy = getMonitorPolicyForUrl(url);
    if (policy.secondary && !policy.primary && isPersistentSecondaryPageUrl(url)) {
      closeSecondaryPageOverlays().catch((error) => {
        console.warn('Unable to close secondary page overlays:', error?.message || error);
      });
      return;
    }

    event.preventDefault();
    routeUrlByPolicy(url, 'secondary-will-navigate').catch((error) => {
      console.warn('Unable to route secondary navigation by policy:', error?.message || error);
    });
  });
}

function enforcePrimaryNavigationPolicy() {
  if (!primaryWindow || primaryWindow.isDestroyed()) {
    return;
  }

  primaryWindow.webContents.setWindowOpenHandler(({ url }) => {
    const authPopupOptions = buildFirebaseGoogleAuthPopupOptions(url, primaryWindow);
    if (authPopupOptions) {
      return { action: 'allow', overrideBrowserWindowOptions: authPopupOptions };
    }

    if (!isManagedHtmlAppUrl(url)) {
      return { action: 'allow' };
    }

    routeUrlByPolicy(url, 'primary-window-open').catch((error) => {
      console.warn('Unable to route primary window.open URL by policy:', error?.message || error);
    });
    return { action: 'deny' };
  });

  attachFirebaseAuthPopupFocus(primaryWindow);

  primaryWindow.webContents.on('will-navigate', (event, url) => {
    if (isProgrammaticPrimaryLoad) {
      return;
    }

    if (!isManagedHtmlAppUrl(url)) {
      return;
    }

    const policy = getMonitorPolicyForUrl(url);
    if (policy.primary && !policy.secondary) {
      closeSecondaryPageOverlays({
        // Navigazione tra pagine Bordero solo-primarie: il player video sul
        // monitor secondario continua la riproduzione senza interruzioni.
        preserveVideoPlayer: normalizePathname(url).startsWith('/bordero/')
      }).then(() => ensureSecondaryDisplayPage()).catch((error) => {
        console.warn('Unable to keep secondary monitor in display state:', error?.message || error);
      });
      return;
    }

    event.preventDefault();
    routeUrlByPolicy(url, 'primary-will-navigate').catch((error) => {
      console.warn('Unable to route primary navigation by policy:', error?.message || error);
    });
  });
}

function getVideoPlayerUrl(payload = {}) {
  const videoUrl = typeof payload === 'string' ? payload : payload?.url;
  const mode = typeof payload === 'object' && payload?.mode === 'webcam-live' ? 'webcam-live' : 'video';
  const playerUrl = new URL('http://localhost:5500/Bordero/pages/video-player.html');
  if (mode === 'webcam-live') {
    if (payload?.cameraName) {
      playerUrl.searchParams.set('camera', String(payload.cameraName));
    }
    if (payload?.size) {
      playerUrl.searchParams.set('size', String(payload.size));
    }
    if (payload?.fps) {
      playerUrl.searchParams.set('fps', String(payload.fps));
    }
    playerUrl.searchParams.set('mode', 'webcam-live');
  } else {
    playerUrl.searchParams.set('src', videoUrl);
  }
  if (payload?.diagnostics === true) {
    playerUrl.searchParams.set('diagnostics', '1');
  }
  playerUrl.searchParams.set('ts', String(Date.now()));
  return playerUrl.toString();
}

function createVideoPlayerWindow() {
  const config = buildElectronAppConfig({ baseUrl: 'http://localhost:5500', pageUrl: '/Bordero/pages/video-player.html', displayUrl: '/Bordero/pages/display.html' });
  const targets = resolveDisplayTargetsForWindows(screen.getAllDisplays(), {
    swapPrimarySecondary: currentSwapMonitors
  });
  const secondaryLayout = buildDisplayLayoutConfig(targets.monitorDisplay, { width: 1280, height: 720, fullscreen: true });

  const win = new BrowserWindow({
    ...config.windowOptions,
    x: secondaryLayout.x,
    y: secondaryLayout.y,
    width: secondaryLayout.width,
    height: secondaryLayout.height,
    show: false,
    fullscreen: true,
    kiosk: true,
    frame: false,
    autoHideMenuBar: true,
    skipTaskbar: true,
    backgroundColor: '#000000',
    alwaysOnTop: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  win.setMenuBarVisibility(false);
  keepSecondaryWindowFullscreen(win);
  win.setVisibleOnAllWorkspaces(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.once('closed', () => {
    if (videoPlayerWindow === win) {
      videoPlayerWindow = null;
    }

    if (!app.isQuitting && win.restoreDisplayOnClose !== false) {
      ensureSecondaryDisplayPage().catch((error) => {
        console.warn('Unable to restore display page after video player closed:', error?.message || error);
      });
    }
  });

  win.webContents.on('did-finish-load', () => {
    if (!win.isDestroyed()) {
      win.show();
      win.focus();
      win.setAlwaysOnTop(true, 'screen-saver');
    }
  });

  return win;
}

async function ensureVideoPlayerWindow(payload = {}) {
  await ensureUnifiedServer();
  if (temporarySecondaryWindow) {
    await closeTemporarySecondaryWindow();
  }
  await ensureSecondaryDisplayPage();
  if (!hasDistinctSecondaryDisplay()) {
    throw new Error('Second monitor not available');
  }

  if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
    videoPlayerWindow = createVideoPlayerWindow();
  }

  const playerUrl = getVideoPlayerUrl(payload);
  const mode = typeof payload === 'object' && payload?.mode === 'webcam-live' ? 'webcam-live' : 'video';
  // Stato impostato PRIMA di loadURL: la pagina player può segnalare "playing"
  // già durante il caricamento (DOMContentLoaded precede did-finish-load) e il
  // report non deve essere sovrascritto da questo baseline.
  electronVideoPlayerState = {
    ...electronVideoPlayerState,
    active: true,
    isPlaying: false,
    mode,
    url: typeof payload === 'string' ? payload : (payload?.url || ''),
    cameraName: payload?.cameraName || '',
    diagnostics: {
      enabled: payload?.diagnostics === true,
      bufferingCount: 0,
      stalledCount: 0,
      totalFrames: 0,
      droppedFrames: 0,
      readyState: 0,
      networkState: 0,
      bufferedAheadSeconds: 0,
      errorCode: 0
    },
    lastPlayRequestedAt: new Date().toISOString(),
    lastEvent: 'play-requested'
  };
  await videoPlayerWindow.loadURL(playerUrl);
  if (!videoPlayerWindow.isDestroyed()) {
    videoPlayerWindow.setAlwaysOnTop(true, 'screen-saver');
    videoPlayerWindow.show();
    videoPlayerWindow.focus();
  }
  applyWindowLayout();
  return videoPlayerWindow;
}

function closeVideoPlayerWindow({ restoreDisplay = true } = {}) {
  electronVideoPlayerState = {
    ...electronVideoPlayerState,
    active: false,
    isPlaying: false,
    lastStoppedAt: new Date().toISOString(),
    lastEvent: 'window-closed'
  };
  if (videoPlayerWindow && !videoPlayerWindow.isDestroyed()) {
    videoPlayerWindow.restoreDisplayOnClose = restoreDisplay;
    videoPlayerWindow.close();
  }
}

function sendElectronControlJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += String(chunk || '');
      if (raw.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function startElectronControlServer() {
  if (electronControlServer) {
    return electronControlServer;
  }

  electronControlServer = http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', `http://127.0.0.1:${ELECTRON_CONTROL_PORT}`);

      if (req.method === 'GET' && requestUrl.pathname === '/health') {
        sendElectronControlJson(res, 200, { ok: true, pid: process.pid, hasVideoPlayerWindow: Boolean(videoPlayerWindow && !videoPlayerWindow.isDestroyed()), playerState: electronVideoPlayerState });
        return;
      }

      if (req.method === 'GET' && requestUrl.pathname === '/page-policy') {
        sendElectronControlJson(res, 200, { ok: true, policy: getPagePolicyEntries() });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/page-policy') {
        const payload = await readJsonBody(req);
        const pagePath = String(payload?.path || '').trim();
        const primary = payload?.primary !== undefined ? Boolean(payload.primary) : undefined;
        const secondary = payload?.secondary !== undefined ? Boolean(payload.secondary) : undefined;

        if (!pagePath) {
          sendElectronControlJson(res, 400, { success: false, error: 'path obbligatorio' });
          return;
        }

        try {
          const policy = updateElectronPagePolicy(pagePath, primary, secondary);
          sendElectronControlJson(res, 200, { ok: true, policy });
        } catch (error) {
          sendElectronControlJson(res, 400, { success: false, error: error?.message || String(error) });
        }
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/open-page') {
        const payload = await readJsonBody(req);
        const pagePath = String(payload?.path || '').trim();
        if (!pagePath) {
          sendElectronControlJson(res, 400, { success: false, error: 'path obbligatorio' });
          return;
        }

        const routeResult = await routeUrlByPolicy(toAbsoluteAppUrl(pagePath), 'http-open-page');
        sendElectronControlJson(res, 200, {
          success: Boolean(routeResult.primaryUpdated || routeResult.secondaryUpdated),
          url: routeResult.url,
          policy: routeResult.policy,
          primaryUpdated: routeResult.primaryUpdated,
          secondaryUpdated: routeResult.secondaryUpdated
        });
        return;
      }

      if (req.method === 'GET' && requestUrl.pathname === '/video-player/state') {
        sendElectronControlJson(res, 200, { ok: true, pid: process.pid, hasVideoPlayerWindow: Boolean(videoPlayerWindow && !videoPlayerWindow.isDestroyed()), playerState: electronVideoPlayerState });
        return;
      }

      if (req.method === 'GET' && requestUrl.pathname === '/webcam-recorder/state') {
        const legacyState = webcamRecorder.getState();
        const mediaState = webcamMediaRecorder.getState();
        const recording = mediaState.recording?.recording ? mediaState.recording : legacyState.recording;
        sendElectronControlJson(res, 200, { ...legacyState, recording, mediaRecording: mediaState.recording });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/webcam-recorder/start') {
        const payload = await readJsonBody(req);
        const result = await webcamRecorder.start(payload);
        sendElectronControlJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/webcam-recorder/stop') {
        const result = await webcamRecorder.stop();
        sendElectronControlJson(res, 200, result);
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/video-player/play') {
        const payload = await readJsonBody(req);
        const mode = typeof payload === 'object' && payload?.mode === 'webcam-live' ? 'webcam-live' : 'video';
        const videoUrl = typeof payload === 'string' ? payload : payload?.url;
        if (mode === 'video' && !videoUrl) {
          sendElectronControlJson(res, 400, { success: false, error: 'Missing video url' });
          return;
        }
        await ensureVideoPlayerWindow(payload || { url: videoUrl });
        sendElectronControlJson(res, 200, { success: true, mode, url: videoUrl || '', cameraName: payload?.cameraName || '' });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/video-player/stop') {
        if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
          sendElectronControlJson(res, 200, { success: true, stopped: false });
          return;
        }
        electronVideoPlayerState = {
          ...electronVideoPlayerState,
          active: false,
          isPlaying: false,
          lastStoppedAt: new Date().toISOString(),
          lastEvent: 'stop-requested'
        };
        videoPlayerWindow.webContents.send('bordero-video-player:stop');
        sendElectronControlJson(res, 200, { success: true, stopped: true });
        return;
      }

      if (req.method === 'POST' && requestUrl.pathname === '/video-player/pause') {
        if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
          sendElectronControlJson(res, 404, { success: false, error: 'Video player window not available' });
          return;
        }
        videoPlayerWindow.webContents.send('bordero-video-player:pause');
        sendElectronControlJson(res, 200, { success: true });
        return;
      }

      sendElectronControlJson(res, 404, { success: false, error: 'Not found' });
    } catch (error) {
      sendElectronControlJson(res, 500, { success: false, error: error?.message || String(error) });
    }
  });

  electronControlServer.listen(ELECTRON_CONTROL_PORT, '127.0.0.1', () => {
    console.log(`Electron control bridge listening on http://127.0.0.1:${ELECTRON_CONTROL_PORT}`);
  });

  electronControlServer.on('error', (error) => {
    console.warn('Electron control bridge error:', error?.message || error);
  });

  return electronControlServer;
}

ipcMain.handle('bordero-video-player:play', async (_event, payload) => {
  const mode = typeof payload === 'object' && payload?.mode === 'webcam-live' ? 'webcam-live' : 'video';
  const videoUrl = typeof payload === 'string' ? payload : payload?.url;

  if (mode === 'video' && !videoUrl) {
    return { success: false, error: 'Missing video url' };
  }

  await ensureVideoPlayerWindow(payload || { url: videoUrl });
  return { success: true, url: videoUrl || '', mode, cameraName: payload?.cameraName || '' };
});

ipcMain.handle('bordero-video-player:pause', async () => {
  if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
    return { success: false, error: 'Video player window not available' };
  }

  videoPlayerWindow.webContents.send('bordero-video-player:pause');
  return { success: true };
});

ipcMain.handle('bordero-video-player:resume', async () => {
  if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
    return { success: false, error: 'Video player window not available' };
  }

  videoPlayerWindow.webContents.send('bordero-video-player:resume');
  return { success: true };
});

ipcMain.handle('bordero-video-player:stop', async () => {
  if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
    return { success: true, stopped: false };
  }

  electronVideoPlayerState = {
    ...electronVideoPlayerState,
    active: false,
    isPlaying: false,
    lastStoppedAt: new Date().toISOString(),
    lastEvent: 'stop-requested'
  };
  videoPlayerWindow.webContents.send('bordero-video-player:stop');
  return { success: true, stopped: true };
});

ipcMain.handle('bordero-window:open-secondary', async (_event, payload) => {
  try {
    const targetUrl = toAbsoluteAppUrl(payload?.path);
    const routeResult = await routeUrlByPolicy(targetUrl, 'ipc-open-secondary');
    return {
      success: Boolean(routeResult.primaryUpdated || routeResult.secondaryUpdated),
      url: targetUrl,
      policy: routeResult.policy,
      primaryUpdated: routeResult.primaryUpdated,
      secondaryUpdated: routeResult.secondaryUpdated
    };
  } catch (error) {
    return { success: false, error: error?.message || String(error) };
  }
});

ipcMain.handle('bordero-window:open-primary', async (_event, payload) => {
  try {
    const targetUrl = toAbsoluteAppUrl(payload?.path);
    if (!isManagedHtmlAppUrl(targetUrl)) {
      throw new Error('Pagina locale non valida');
    }
    const routeResult = await routeUrlByPolicy(targetUrl, 'ipc-open-primary');
    return {
      success: Boolean(routeResult.primaryUpdated),
      url: targetUrl,
      primaryUpdated: routeResult.primaryUpdated,
      secondaryUpdated: routeResult.secondaryUpdated
    };
  } catch (error) {
    return { success: false, error: error?.message || String(error) };
  }
});

ipcMain.handle('bordero-window:close-display', async () => {
  if (!secondaryWindow || secondaryWindow.isDestroyed()) {
    return { success: true, closed: false };
  }

  if (!isDisplayPageUrl(secondaryWindow.webContents.getURL())) {
    return { success: false, reason: 'display-not-active' };
  }

  displayManuallyClosed = true;
  secondaryWindow.close();
  return { success: true, closed: true };
});

ipcMain.handle('bordero-window:display-status', () => ({
  success: true,
  closed: displayManuallyClosed
}));

ipcMain.handle('bordero-window:stop-service-publication', async () => {
  if (!temporarySecondaryWindow || temporarySecondaryWindow.isDestroyed()) {
    return { success: false, reason: 'secondary-window-unavailable' };
  }

  const currentUrl = temporarySecondaryWindow.webContents.getURL();
  const parsedUrl = tryParseUrl(currentUrl);
  if (
    normalizePathname(currentUrl) !== '/userform/pages/servizio.html'
    || parsedUrl?.searchParams.get('mode') !== 'display'
  ) {
    return { success: false, reason: 'service-publication-not-active' };
  }

  await closeTemporarySecondaryWindow();
  return { success: true };
});

ipcMain.handle('bordero-window:stop-countdown-publication', async () => {
  const temporaryUrl = temporarySecondaryWindow && !temporarySecondaryWindow.isDestroyed()
    ? temporarySecondaryWindow.webContents.getURL()
    : '';
  const persistentUrl = secondaryWindow && !secondaryWindow.isDestroyed()
    ? secondaryWindow.webContents.getURL()
    : '';
  const temporaryIsCountdown = normalizePathname(temporaryUrl) === '/userform/pages/countdown-display.html';
  const persistentIsCountdown = normalizePathname(persistentUrl) === '/userform/pages/countdown-display.html';

  if (temporaryIsCountdown) {
    await closeTemporarySecondaryWindow();
  } else if (!persistentIsCountdown && temporarySecondaryWindow && !temporarySecondaryWindow.isDestroyed()) {
    return { success: false, reason: 'countdown-publication-not-active' };
  }

  if (secondaryWindow && !secondaryWindow.isDestroyed()) {
    displayManuallyClosed = false;
    const restored = await loadInSecondaryWindow(`http://localhost:5500${DISPLAY_PAGE_PATH}`);
    if (!restored) {
      return { success: false, reason: 'display-restoration-failed' };
    }
  } else {
    await ensureWindows();
    if (secondaryWindow && !secondaryWindow.isDestroyed()) {
      const restored = await loadInSecondaryWindow(`http://localhost:5500${DISPLAY_PAGE_PATH}`);
      if (!restored) {
        return { success: false, reason: 'display-restoration-failed' };
      }
    }
  }

  return { success: true, restoredDisplay: true };
});

ipcMain.handle('bordero-window:restore-secondary', async () => {
  try {
    const success = await restoreSecondaryPageBeforeLedDisplay();
    const url = secondaryWindow && !secondaryWindow.isDestroyed()
      ? secondaryWindow.webContents.getURL()
      : '';
    broadcastMonitorPolicyRouteEvent({
      source: 'ipc-restore-secondary',
      url,
      path: normalizePathname(url),
      policy: getMonitorPolicyForUrl(url),
      primaryUpdated: false,
      secondaryUpdated: success
    });
    return { success };
  } catch (error) {
    return { success: false, error: error?.message || String(error) };
  }
});

ipcMain.on('bordero-video-player:ended', (_event, payload) => {
  electronVideoPlayerState = {
    ...electronVideoPlayerState,
    active: false,
    isPlaying: false,
    lastCompletedAt: new Date().toISOString(),
    lastEvent: 'ended',
    url: payload?.url || electronVideoPlayerState.url
  };
  BrowserWindow.getAllWindows().forEach((win) => {
    if (!win.isDestroyed()) {
      win.webContents.send('bordero-video-player:ended', payload);
    }
  });
  // A fine riproduzione naturale chiude il player e ripristina il DISPLAY
  // delle coreografie sul monitor secondario.
  closeVideoPlayerWindow({ restoreDisplay: true });
});

ipcMain.on('bordero-video-player:playback-state', (_event, payload) => {
  if (!videoPlayerWindow || videoPlayerWindow.isDestroyed()) {
    return;
  }

  const isPlaying = payload?.isPlaying === true;
  const event = typeof payload?.event === 'string' ? payload.event : '';
  const diagnostics = payload?.diagnostics;
  electronVideoPlayerState = {
    ...electronVideoPlayerState,
    active: event === 'error' ? false : electronVideoPlayerState.active,
    isPlaying,
    lastEvent: event || (isPlaying ? 'playing' : 'paused'),
    ...(diagnostics && typeof diagnostics === 'object' ? {
      diagnostics: {
        ...electronVideoPlayerState.diagnostics,
        bufferingCount: Number.isFinite(diagnostics.bufferingCount) ? diagnostics.bufferingCount : 0,
        stalledCount: Number.isFinite(diagnostics.stalledCount) ? diagnostics.stalledCount : 0,
        totalFrames: Number.isFinite(diagnostics.totalFrames) ? diagnostics.totalFrames : 0,
        droppedFrames: Number.isFinite(diagnostics.droppedFrames) ? diagnostics.droppedFrames : 0,
        readyState: Number.isFinite(diagnostics.readyState) ? diagnostics.readyState : 0,
        networkState: Number.isFinite(diagnostics.networkState) ? diagnostics.networkState : 0,
        bufferedAheadSeconds: Number.isFinite(diagnostics.bufferedAheadSeconds) ? diagnostics.bufferedAheadSeconds : 0,
        errorCode: Number.isFinite(diagnostics.errorCode) ? diagnostics.errorCode : 0,
        updatedAt: new Date().toISOString()
      }
    } : {}),
    ...(event === 'error' ? {
      diagnostics: {
        ...electronVideoPlayerState.diagnostics,
        errorCode: Number(payload?.errorCode || diagnostics?.errorCode || 0),
        updatedAt: new Date().toISOString()
      }
    } : {})
  };

  if (event === 'error') {
    BrowserWindow.getAllWindows().forEach((win) => {
      if (!win.isDestroyed()) {
        win.webContents.send('bordero-video-player:error', {
          errorCode: Number(payload?.errorCode || payload?.diagnostics?.errorCode || 0),
          url: electronVideoPlayerState.url,
          diagnostics: electronVideoPlayerState.diagnostics
        });
      }
    });
  }
});

ipcMain.handle('bordero-monitor-policy:last-event', async () => {
  return {
    ok: true,
    event: lastMonitorRouteEvent
  };
});

registerCourseProgramFileHandlers({
  ipcMain, dialog, BrowserWindow,
  store: createChoreoProgramFileStore(projectConfig.choreoProgramDir)
});

registerUiPreferencesHandlers({
  ipcMain,
  store: createMachineUiPreferencesStore(getLocalConfigPath('bordero/ui-preferences.json')),
  getWindowRole: (sender) => {
    if (primaryWindow?.webContents === sender) return 'primary';
    if ([secondaryWindow, temporarySecondaryWindow, videoPlayerWindow].some((win) => win?.webContents === sender)) return 'secondary';
    return 'unknown';
  },
  onChanged: (preferences) => {
    if (primaryWindow && !primaryWindow.isDestroyed()) primaryWindow.webContents.send('bordero-ui-preferences:changed', preferences);
  }
});

registerWebcamRecorderIpc({ ipcMain, recorder: webcamMediaRecorder });

ipcMain.handle('bordero-file-picker:pick-directory', async () => {
  try {
    const { dialog } = require('electron');
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory', 'createDirectory', 'showHiddenFiles']
    });

    if (result.canceled) {
      return '';
    }

    const selected = result.filePaths && result.filePaths[0] ? result.filePaths[0] : '';
    return selected;
  } catch (error) {
    console.warn('Unable to open directory picker:', error?.message || error);
    return '';
  }
});

ipcMain.handle('bordero-file-picker:list-directory', async (_event, targetPath = '') => {
  try {
    const candidate = String(targetPath || '').trim();
    const resolved = candidate && fs.existsSync(candidate) ? candidate : (process.env.HOMEDRIVE && process.env.HOMEPATH ? path.join(process.env.HOMEDRIVE, process.env.HOMEPATH) : 'C:\\');
    const stats = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() ? fs.statSync(resolved) : null;
    if (!stats) {
      return { entries: [] };
    }

    const entries = fs.readdirSync(resolved, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => ({
        name: entry.name,
        path: path.join(resolved, entry.name),
        isDirectory: true
      }))
      .sort((left, right) => left.name.localeCompare(right.name));

    return { entries };
  } catch (error) {
    console.warn('Unable to list directory for picker:', error?.message || error);
    return { entries: [] };
  }
});

let isShuttingDown = false;

app.on('before-quit', (event) => {
  if (isShuttingDown) return;
  event.preventDefault();
  isShuttingDown = true;
  Promise.all([
    webcamRecorder.stopForShutdown(),
    webcamMediaRecorder.stopForShutdown()
  ]).finally(() => app.quit());
});

function runShutdownScript() {
  return new Promise((resolve) => {
    const scriptPath = path.join(__dirname, '..', 'shutdown.ps1');
    if (!fs.existsSync(scriptPath)) {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      resolve(result);
    };

    const timeoutHandle = setTimeout(() => finish(false), 15000);

    try {
      const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
        cwd: path.join(__dirname, '..'),
        windowsHide: true,
        stdio: 'ignore'
      });

      child.on('exit', () => finish(true));
      child.on('error', (error) => {
        console.warn('Unable to run shutdown script:', error?.message || error);
        finish(false);
      });
    } catch (error) {
      console.warn('Unable to spawn shutdown script:', error?.message || error);
      finish(false);
    }
  });
}

ipcMain.handle('bordero-app:shutdown', async () => {
  if (isShuttingDown) {
    return { ok: true, alreadyShuttingDown: true };
  }
  isShuttingDown = true;
  app.isQuitting = true;

  await Promise.all([
    webcamRecorder.stopForShutdown(),
    webcamMediaRecorder.stopForShutdown()
  ]);

  // Ferma i server (locali e avviati dal task di startup) e consolida i CSV prima di chiudere.
  await runShutdownScript();

  try {
    if (serverProcess && !serverProcess.killed) {
      serverProcess.kill();
    }
  } catch (error) {
    console.warn('Unable to stop unified server process:', error?.message || error);
  }

  stopWatchMonitorPreferences();
  if (electronControlServer) {
    try {
      electronControlServer.close();
    } catch (error) {
      console.warn('Unable to close electron control server:', error?.message || error);
    }
    electronControlServer = null;
  }

  [primaryWindow, secondaryWindow, temporarySecondaryWindow, videoPlayerWindow].forEach((win) => {
    if (win && !win.isDestroyed()) {
      win.destroy();
    }
  });

  setImmediate(() => {
    app.quit();
    setTimeout(() => app.exit(0), 1000);
  });

  return { ok: true };
});

async function ensureWindows() {
  await ensureUnifiedServer();
  const monitorPreferences = await ensurePrimaryMonitorSelectionPreference();
  currentSwapMonitors = Boolean(monitorPreferences.swapPrimarySecondary);
  currentAutoConfigureDisplay = Boolean(monitorPreferences.autoConfigureDisplay !== false);
  currentDpiAutoScale = Boolean(monitorPreferences.dpiAutoScale !== false);

  const config = buildElectronAppConfig({ baseUrl: 'http://localhost:5500' });
  const displays = screen.getAllDisplays();
  const targets = resolveDisplayTargetsForWindows(displays, {
    swapPrimarySecondary: currentSwapMonitors
  });
  const hasSecondaryDisplay = Boolean(
    targets.mainDisplay
    && targets.monitorDisplay
    && targets.mainDisplay.id !== targets.monitorDisplay.id
  );

  if (!primaryWindow || primaryWindow.isDestroyed()) {
    const primaryLayout = buildDisplayLayoutConfig(targets.mainDisplay, { width: 1400, height: 900, fullscreen: true });

    primaryWindow = createWindow(config.primaryUrl, {
      ...config.windowOptions,
      x: primaryLayout.x,
      y: primaryLayout.y,
      width: primaryLayout.width,
      height: primaryLayout.height,
      show: false,
      fullscreen: true,
      autoHideMenuBar: true
    });

    primaryWindow.setMenuBarVisibility(false);
    primaryWindow.setVisibleOnAllWorkspaces(false);
    primaryWindow.setAlwaysOnTop(false);
    primaryWindow.once('closed', () => {
      primaryWindow = null;
    });

    primaryWindow.webContents.on('did-finish-load', () => {
      primaryWindow.show();
    });
  }

  if (hasSecondaryDisplay && (!secondaryWindow || secondaryWindow.isDestroyed()) && !displayManuallyClosed) {
    const secondaryLayout = buildDisplayLayoutConfig(targets.monitorDisplay, { width: 1280, height: 720, fullscreen: true });

    secondaryWindow = createWindow(config.secondaryUrl, {
      ...config.windowOptions,
      x: secondaryLayout.x,
      y: secondaryLayout.y,
      width: secondaryLayout.width,
      height: secondaryLayout.height,
      show: false,
      fullscreen: true,
      kiosk: true,
      autoHideMenuBar: true
    });

    keepSecondaryWindowFullscreen(secondaryWindow);
    secondaryWindow.setMenuBarVisibility(false);
    secondaryWindow.setFullScreen(true);
    secondaryWindow.once('closed', () => {
      secondaryWindow = null;
    });
    secondaryWindow.webContents.on('did-finish-load', () => {
      secondaryWindow.show();
    });
  }

  enforcePrimaryNavigationPolicy();
  enforceSecondaryNavigationPolicy();
  applyWindowLayout();
}

function handleDisplayChange(_event, _display, changedMetrics) {
  if (Array.isArray(changedMetrics)
      && !changedMetrics.some((metric) => ['bounds', 'scaleFactor', 'rotation'].includes(metric))) {
    return;
  }

  const targets = resolveDisplayTargetsForWindows(screen.getAllDisplays(), {
    swapPrimarySecondary: currentSwapMonitors
  });
  const hasSecondaryDisplay = Boolean(
    targets.mainDisplay
    && targets.monitorDisplay
    && targets.mainDisplay.id !== targets.monitorDisplay.id
  );
  const needsWindowCreation = !primaryWindow
    || primaryWindow.isDestroyed()
    || (hasSecondaryDisplay && (!secondaryWindow || secondaryWindow.isDestroyed()) && !displayManuallyClosed);

  if (needsWindowCreation) {
    return ensureWindows().catch((error) => {
      console.error('Failed to update windows after a display change:', error);
    });
  }

  applyWindowLayout({ relocateFullscreenWindows: true });
}

if (!app.requestSingleInstanceLock()) {
  console.warn('Un\'altra istanza di Electron è già attiva: uscita.');
  app.quit();
} else app.whenReady().then(() => {
  ensureWindows().catch((error) => {
    console.error('Failed to initialize dual-monitor windows:', error);
  });
  startElectronControlServer();
  watchMonitorPreferences();

  if (screen && typeof screen.on === 'function') {
    screen.on('display-added', handleDisplayChange);
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-metrics-changed', handleDisplayChange);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      ensureWindows().catch((error) => {
        console.error('Failed to restore dual-monitor windows:', error);
      });
    }
  });
});

app.on('window-all-closed', () => {
  stopWatchMonitorPreferences();
  if (electronControlServer) {
    electronControlServer.close();
    electronControlServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
