(function () {
  if (window.machineUiTheme) return;
  const native = window.electronAPI?.uiPreferences;
  const local = ['http:', 'https:'].includes(window.location.protocol)
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const page = window.location.pathname.toLowerCase();
  // Native window identity takes precedence over paths: several pages belong to both monitors.
  const browserRole = window.name === 'bordero-display-secondary'
    || /\/bordero\/pages\/(display|video-player)\.html$/.test(page)
    || page.startsWith('/led-display/') ? 'secondary' : 'primary';
  let current = {
    primaryTheme: 'night',
    nextCoreoTextScale: 100,
    nextCoreoHandScale: 100,
    windowRole: native ? 'unknown' : browserRole
  };
  let refreshPending = null;

  function isDedicatedSecondaryPresentation() {
    const query = new URLSearchParams(window.location.search);
    return /\/bordero\/pages\/(display|video-player)\.html$/.test(page)
      || /\/pdf\/viewers\/pdf-viewer\.html$/.test(page)
      || page.startsWith('/led-display/')
      || page.startsWith('/leddisplay/server/static/')
      || (page.endsWith('/userform/pages/servizio.html') && query.get('mode') === 'display')
      || (page.endsWith('/userform/pages/qrcode.html') && query.get('display') === 'secondary');
  }

  function applyMonitorWidth(role) {
    const layoutRole = role === 'primary' || (role === 'secondary' && !isDedicatedSecondaryPresentation())
      ? role : '';
    if (!layoutRole) {
      document.documentElement.removeAttribute('data-monitor-role');
      return;
    }
    if (!document.getElementById('primary-monitor-layout-css')) {
      const link = document.createElement('link');
      link.id = 'primary-monitor-layout-css';
      link.rel = 'stylesheet';
      const stylesheetPath = '/Bordero/assets/css/primary-monitor-layout.css';
      link.href = window.resolveAppUrl ? window.resolveAppUrl(stylesheetPath) : stylesheetPath;
      document.head.appendChild(link);
    }
    document.documentElement.setAttribute('data-monitor-role', layoutRole);
  }

  function apply(preferences) {
    current = {
      primaryTheme: preferences.primaryTheme === 'day' ? 'day' : 'night',
      nextCoreoTextScale: Number(preferences.nextCoreoTextScale) || 100,
      nextCoreoHandScale: Number(preferences.nextCoreoHandScale) || 100,
      windowRole: native ? preferences.windowRole : browserRole
    };
    document.documentElement.style.setProperty('--next-coreo-text-scale', String(current.nextCoreoTextScale / 100));
    document.documentElement.style.setProperty('--next-coreo-hand-scale', String(current.nextCoreoHandScale / 100));
    applyMonitorWidth(current.windowRole);
    if (current.windowRole === 'primary' && current.primaryTheme === 'day') {
      if (!document.getElementById('machine-ui-theme-css')) {
        const link = document.createElement('link');
        link.id = 'machine-ui-theme-css';
        link.rel = 'stylesheet';
        const stylesheetPath = '/Bordero/assets/css/machine-ui-theme.css';
        link.href = window.resolveAppUrl ? window.resolveAppUrl(stylesheetPath) : stylesheetPath;
        document.head.appendChild(link);
      }
      document.documentElement.setAttribute('data-primary-theme', 'day');
    } else {
      document.documentElement.removeAttribute('data-primary-theme');
    }
    window.dispatchEvent(new CustomEvent('bordero:primary-theme-changed', { detail: { ...current } }));
    return { ...current };
  }

  async function request(method, payload = {}) {
    let result;
    if (native) {
      result = await (method === 'POST' ? native.set(payload) : native.get());
    } else {
      if (!local) throw new Error('Impostazione disponibile nell’app locale di questa macchina.');
      const response = await fetch('/api/local-ui/preferences', {
        method, cache: 'no-store',
        ...(method === 'POST' ? {
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
        } : {})
      });
      result = await response.json();
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    }
    if (!result?.ok) throw new Error(result?.error || 'Impostazione non disponibile.');
    return apply(result);
  }

  function refresh() {
    if (!refreshPending) refreshPending = request('GET').finally(() => { refreshPending = null; });
    return refreshPending;
  }

  window.machineUiTheme = {
    refresh,
    getCurrent: () => ({ ...current }),
    setTheme: (theme) => request('POST', { primaryTheme: theme }),
    setNextCoreoDisplaySettings: (settings) => request('POST', {
      nextCoreoTextScale: settings?.textScale,
      nextCoreoHandScale: settings?.handScale
    })
  };
  native?.onChanged?.(apply);
  if (!native && local) applyMonitorWidth(browserRole);
  if (native || local) {
    const quietlyRefresh = () => refresh().catch(() => {});
    quietlyRefresh();
    window.addEventListener('focus', quietlyRefresh);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) quietlyRefresh();
    });
    // Also picks up settings saved by ADMIN in another browser on this same PC.
    window.setInterval(() => { if (!document.hidden) quietlyRefresh(); }, 5000);
  }
})();
