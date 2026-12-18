/**
 * BORDERÒ - Elenco Richieste
 * Mostra solo i brani richiesti e permette di gestire lo stato eseguito.
 */

class ElencoRichiestePage {
  constructor() {
    this.brani = [];
    this.requested = [];
    this.serata = {};
    this.videoClipFiles = [];
    this.videoClipCatalog = [];
    this.videoClipAvailableMap = new Map();
    this.requestDetailsByBranoId = new Map();
    this.cloudState = null;
    this.autoRefreshIntervalMs = 60 * 1000;
    this.autoRefreshTimer = null;
    this.autoRefreshInProgress = false;
    this.init();
  }

  async waitForInitialGoogleSync() {
    let response;
    try {
      response = await fetch('/api/bordero/sync-google/status', { cache: 'no-store' });
    } catch (error) {
      logger.warn('Stato sync Google non disponibile; carico i dati locali', error?.message || error);
      return;
    }

    if (!response.ok) {
      logger.warn(`Stato sync Google non disponibile (HTTP ${response.status}); carico i dati locali`);
      return;
    }

    let state = (await response.json())?.state;
    if (state?.inProgress) {
      try {
        const waitOptions = { cache: 'no-store' };
        if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
          waitOptions.signal = AbortSignal.timeout(60 * 1000);
        }
        const waitResponse = await fetch('/api/bordero/sync-google/wait', waitOptions);
        if (!waitResponse.ok) throw new Error(`HTTP ${waitResponse.status}`);
        const waitResult = await waitResponse.json();
        if (waitResult?.ok) state = waitResult.state || state;
      } catch (error) {
        logger.warn('Attesa sincronizzazione Google non disponibile; carico l’ultimo CSV valido', error?.message || error);
        return;
      }
    }

    if (state?.lastError) {
      logger.warn('Sync Google non completata; carico l’ultimo CSV valido', state.lastError);
    }
  }

  async init() {
    try {
      await this.waitForInitialGoogleSync();
      await dataLoader.initialize();
      await this.refreshFromCurrentData({ forceRemote: true, silent: true });
      this.cloudState = window.firebaseCloudClient?.latestCloudState || null;
      this.applyCloudSnapshotToBrani();
      await this.refreshSyncDiagnostic();
      this.render();
      this.setupAutoRefresh();
      this.setupStorageSync();
      this.setupListeners();
    } catch (error) {
      logger.error('Errore inizializzazione ElencoRichiestePage', error);
      Toast.error('Errore caricamento elenco richieste: ' + error.message);
    }
  }

  setupAutoRefresh() {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }

    this.autoRefreshTimer = setInterval(() => {
      if (document.hidden) return;
      this.refreshFromCurrentData({ forceRemote: true, silent: true })
        .then(() => this.refreshSyncDiagnostic())
        .then(() => this.render())
        .catch((error) => logger.error('Errore auto-refresh elenco richieste', error));
    }, this.autoRefreshIntervalMs);

    window.addEventListener('pagehide', () => {
      if (this.autoRefreshTimer) {
        clearInterval(this.autoRefreshTimer);
        this.autoRefreshTimer = null;
      }
    }, { once: true });
  }

  async refreshFromCurrentData(options = {}) {
    const { forceRemote = false, silent = true } = options;

    if (this.autoRefreshInProgress) {
      return;
    }

    this.autoRefreshInProgress = true;

    try {
      // Usa prima la cache aggiornata da Bordero (include eventuale sync Google),
      // poi fallback a loadBrani se la cache non e disponibile.
      const cachedBrani = Storage.get(BORDERO_CONFIG.CACHE_KEY_BRANI, []);
      const latestBrani = forceRemote
        ? await dataLoader.loadBrani({ silent })
        : (
          Array.isArray(cachedBrani) && cachedBrani.length > 0
            ? dataLoader.normalizeBraniList(cachedBrani)
            : await dataLoader.loadBrani({ silent })
        );

      const originalBrani = latestBrani.map((brano, index) => ({
        ...brano,
        originalIndex: index,
      }));

      const currentSerata = dataLoader.getCurrentSerata();
      if (currentSerata) {
        this.serata = currentSerata.metadata;

        if (Array.isArray(currentSerata.brani) && currentSerata.brani.length > 0) {
          const executedMap = new Map(currentSerata.brani.map((b) => [String(b.id), b]));
          this.brani = originalBrani.map((brano) => {
            const saved = executedMap.get(String(brano.id));
            if (saved && String(saved.flag || '').toUpperCase() === 'X') {
              return {
                ...brano,
                flag: 'X',
                timestamp: saved.timestamp || brano.timestamp,
              };
            }
            return brano;
          });
        } else {
          this.brani = originalBrani;
        }
      } else {
        this.brani = originalBrani;
      }

      await this.refreshVideoClipAvailability();
      this.applyVideoClipAvailabilityToBrani();

      await this.loadRequestersFromAccoda();
      this.requested = this.getUniqueRequestedBrani(this.brani);
    } finally {
      this.autoRefreshInProgress = false;
    }
  }

  isRichiesteZeroValue(value) {
    const text = String(value ?? '').trim();
    if (!text || text === '-') return true;

    const normalizedNumeric = text.replace(',', '.');
    if (/^-?\d+(\.\d+)?$/.test(normalizedNumeric)) {
      return Number(normalizedNumeric) === 0;
    }

    return false;
  }

  getQuickRequestForBrano(brano) {
    const state = this.cloudState || window.firebaseCloudClient?.latestCloudState;
    const cloud = window.firebaseCloudClient;
    if (!brano || !state || !cloud?.getSerataKey || !cloud?.getBranoRequestKey) return null;
    const serataKey = cloud.getSerataKey(state.serata);
    if (!serataKey) return null;
    return state.quickRequestsBySerata?.[serataKey]?.[cloud.getBranoRequestKey(brano.id)] || null;
  }

  isBranoRequested(brano) {
    return Boolean(brano && (
      !this.isRichiesteZeroValue(brano.richieste)
      || this.getQuickRequestForBrano(brano)
      || this.requestDetailsByBranoId.has(String(brano.id ?? '').trim())
    ));
  }

  applyCloudSnapshotToBrani() {
    const stateBrani = new Map((Array.isArray(this.cloudState?.brani) ? this.cloudState.brani : [])
      .map((brano) => [String(brano?.id ?? '').trim(), brano]));
    const catalogBrani = new Map((Array.isArray(this.cloudState?.catalogBrani) ? this.cloudState.catalogBrani : [])
      .map((brano) => [String(brano?.id ?? '').trim(), brano]));
    this.brani = this.brani.map((brano) => {
      const stateBrano = stateBrani.get(String(brano.id ?? '').trim());
      const catalogBrano = catalogBrani.get(String(brano.id ?? '').trim());
      if (!stateBrano && !catalogBrano) return brano;
      return {
        ...brano,
        richieste: catalogBrano?.richieste ?? brano.richieste,
        flag: stateBrano?.flag ?? brano.flag,
        timestamp: stateBrano?.timestamp || brano.timestamp,
        next_selected: stateBrano?.next_selected ?? brano.next_selected,
        executed: stateBrano?.executed ?? brano.executed
      };
    });
    if (this.cloudState?.serata) this.serata = this.cloudState.serata;
    this.requested = this.getUniqueRequestedBrani(this.brani);
  }

  async loadRequestersFromAccoda() {
    this.requestDetailsByBranoId = new Map();

    try {
      const accodaUrl = new URL('../data/Accoda 8+12.csv', window.location.href).href + '?t=' + Date.now();
      const response = await fetch(accodaUrl, { cache: 'no-store' });
      if (!response.ok) return;

      const csvText = await response.text();
      const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
      if (lines.length < 2) return;

      const rows = lines.slice(1).map((line) => CSVParser.parseCSVLine(line));
      const requestDetails = new Map();

      for (const row of rows) {
        const requester = String(row[1] || '').trim();
        const timestamp = String(row[0] || '').trim();
        const relevantCells = row.slice(3).filter((cell) => typeof cell === 'string' && cell.trim().length > 0);
        for (const brano of this.brani) {
          const variants = [brano.titolo, brano.coreografia, brano.brano, brano.song, brano.canzone]
            .filter(Boolean)
            .map((value) => this.normalizeForMatch(value));

          const matched = relevantCells.some((cell) => {
            const cellText = String(cell).trim();
            const normalizedCell = this.normalizeForMatch(cellText);
            return variants.some((variant) => variant && variant === normalizedCell);
          });

          if (!matched) continue;

          const key = String(brano.id || '').trim();
          if (!key) continue;

          const current = requestDetails.get(key) || [];
          current.push({ name: requester, timestamp });
          requestDetails.set(key, current);
        }
      }

      this.requestDetailsByBranoId = requestDetails;
    } catch (error) {
      logger.debug('Nessun mapping richiedenti da Accoda CSV disponibile', error?.message || error);
      this.requestDetailsByBranoId = new Map();
    }
  }

  isExecutedBrano(brano) {
    return String(brano?.flag || '').toUpperCase() === 'X';
  }

  applyVideoClipAvailabilityToBrani() {
    const markerFor = (brano) => this.videoClipAvailableMap.has(String(brano?.id ?? '')) ? '🎬' : '';

    this.brani = this.brani.map((brano) => ({
      ...brano,
      videoclip: markerFor(brano)
    }));
  }

  async refreshVideoClipAvailability() {
    this.videoClipFiles = [];
    this.videoClipCatalog = [];
    this.videoClipAvailableMap = new Map();

    const attempts = [
      window.location.origin + '/api/videoclip/list',
      'http://localhost:5500/api/videoclip/list',
      'http://127.0.0.1:5500/api/videoclip/list',
      '/api/videoclip/list'
    ];

    for (const url of attempts) {
      try {
        const resp = await fetch(url, { cache: 'no-store' });
        if (!resp.ok) continue;
        const json = await resp.json();
        if (json && Array.isArray(json.files) && json.files.length > 0) {
          this.videoClipFiles = json.files
            .map(f => String(f || '').trim())
            .filter(Boolean);
          logger.info('Videoclip list ottenuta da', url, this.videoClipFiles.length);
          break;
        }
      } catch (err) {
        logger.debug('Video list fetch failed for', url, err.message || err);
      }
    }

    const basenames = this.videoClipFiles.map((f) => {
      const idx = f.lastIndexOf('.');
      return idx > 0 ? f.slice(0, idx) : f;
    });

    this.videoClipCatalog = this.videoClipFiles.map((fullName, index) => {
      const baseName = basenames[index] || fullName;
      const parsed = this.parseVideoFileReference(baseName);
      const normalizedName = this.normalizeForMatch(parsed.name || baseName);
      return {
        fullName,
        baseName,
        prefix: parsed.prefix || '',
        name: parsed.name || baseName,
        normalizedName,
        tokens: this.tokenizeForMatch(normalizedName)
      };
    });

    this.brani.forEach((brano) => {
      const matched = this.findMatchingVideoFile(brano);
      if (matched) this.videoClipAvailableMap.set(String(brano.id), matched);
    });
  }

  parseVideoFileReference(fileName) {
    const rawName = String(fileName || '').trim();
    if (!rawName) return { prefix: '', name: '' };

    const withoutExtension = rawName.replace(/\.[^.]+$/, '');
    const match = withoutExtension.match(/^(\d{3})[\s_-]+(.+)$/);

    if (match) {
      return {
        prefix: match[1],
        name: match[2].trim()
      };
    }

    return {
      prefix: '',
      name: withoutExtension
    };
  }

  normalizeForMatch(value) {
    let text = String(value || '').trim();
    if (!text) return '';

    try {
      text = text.normalize('NFD').replace(/\p{Diacritic}/gu, '');
    } catch (e) {
      text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    }

    return text
      .toLowerCase()
      .replace(/&/g, ' e ')
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[character]);
  }

  tokenizeForMatch(normalizedText) {
    return String(normalizedText || '')
      .split(' ')
      .map(token => token.trim())
      .filter(token => token.length >= 2);
  }

  buildBranoMatchProfile(brano) {
    const idDigits = String(brano?.id ?? '').replace(/\D+/g, '');
    const idPrefix = idDigits ? idDigits.padStart(3, '0') : '';

    const rawNames = [
      brano?.coreografia,
      brano?.titolo,
      brano?.brano,
      brano?.song,
      brano?.canzone
    ].map(value => String(value || '').trim()).filter(Boolean);

    const normalizedNames = [...new Set(rawNames
      .map(name => this.normalizeForMatch(name))
      .filter(name => name.length >= 3))];

    const tokenSet = new Set();
    normalizedNames.forEach(name => {
      this.tokenizeForMatch(name).forEach(token => tokenSet.add(token));
    });

    return {
      idPrefix,
      normalizedNames,
      tokens: [...tokenSet]
    };
  }

  scoreVideoCandidate(profile, candidate) {
    let score = 0;

    const hasPrefix = Boolean(profile.idPrefix);
    if (hasPrefix && candidate.prefix === profile.idPrefix) {
      score += 1000;
    }

    if (profile.normalizedNames.includes(candidate.normalizedName)) {
      score += 450;
    }

    const includesName = profile.normalizedNames.some(name =>
      candidate.normalizedName.includes(name) || name.includes(candidate.normalizedName)
    );
    if (includesName) {
      score += 120;
    }

    if (profile.tokens.length > 0 && candidate.tokens.length > 0) {
      const shared = candidate.tokens.filter(token => profile.tokens.includes(token)).length;
      const ratio = shared / Math.max(profile.tokens.length, candidate.tokens.length);
      score += Math.round(ratio * 100);
    }

    return score;
  }

  findMatchingVideoFile(brano) {
    if (!Array.isArray(this.videoClipCatalog) || this.videoClipCatalog.length === 0) return null;

    const profile = this.buildBranoMatchProfile(brano);
    const hasNames = profile.normalizedNames.length > 0;

    let pool = this.videoClipCatalog;
    if (profile.idPrefix) {
      const byPrefix = this.videoClipCatalog.filter(item => item.prefix === profile.idPrefix);
      if (byPrefix.length > 0) {
        pool = byPrefix;
      }
    }

    const scored = pool
      .map(item => ({ item, score: this.scoreVideoCandidate(profile, item) }))
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0 || scored[0].score <= 0) {
      return null;
    }

    const best = scored[0];
    const second = scored[1];

    if (profile.idPrefix && pool.length > 1 && hasNames) {
      const ambiguous = second && (best.score - second.score) < 80;
      if (ambiguous) {
        logger.warn('Match videoclip ambiguo: prefisso ID duplicato senza differenza significativa', {
          branoId: brano?.id,
          best: best.item.fullName,
          second: second.item.fullName,
          bestScore: best.score,
          secondScore: second.score
        });
        return null;
      }
    }

    if (!profile.idPrefix) {
      const exactNameMatches = scored.filter(entry => profile.normalizedNames.includes(entry.item.normalizedName));
      if (exactNameMatches.length === 1) {
        return exactNameMatches[0].item.fullName;
      }

      if (exactNameMatches.length > 1) {
        logger.warn('Match videoclip ambiguo: titolo coincide con più file senza prefisso ID', {
          branoId: brano?.id,
          matches: exactNameMatches.map(entry => entry.item.fullName)
        });
        return null;
      }

      if (best.score < 260) {
        return null;
      }
    }

    return best.item.fullName;
  }

  getUniqueRequestedBrani(collection = []) {
    const uniqueById = new Map();

    collection.forEach((brano) => {
      if (!brano || !this.isBranoRequested(brano)) return;
      const key = String(brano.id ?? '').trim();
      if (!key || uniqueById.has(key)) return;
      uniqueById.set(key, brano);
    });

    return [...uniqueById.values()];
  }

  render() {
    this.updateSerataMeta();
    this.updateStats();
    this.renderSyncDiagnostic();
    this.renderRequested();
  }

  async refreshSyncDiagnostic() {
    this.syncDiagnostic = null;

    const endpoints = [
      '/api/bordero/sync-google/status',
      'http://localhost:5500/api/bordero/sync-google/status',
      'http://127.0.0.1:5500/api/bordero/sync-google/status',
    ];

    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint, { cache: 'no-store' });
        if (!response.ok) continue;

        const payload = await response.json().catch(() => ({}));
        const state = payload?.state;
        const results = Array.isArray(state?.lastSummary?.results) ? state.lastSummary.results : [];
        const accoda = results.find((item) => String(item?.sheet || '').toLowerCase() === 'accoda 8+12');
        const diag = accoda?.richiesteDiagnostics;

        if (!diag) continue;

        this.syncDiagnostic = {
          syncedAt: state?.lastSummary?.syncedAt || state?.lastCompletedAt || '',
          totalResponseRows: Number(diag.totalResponseRows || 0),
          skippedTestRows: Number(diag.skippedTestRows || 0),
          effectiveResponseRows: Number(diag.effectiveResponseRows || 0),
        };
        return;
      } catch (error) {
        logger.debug('Sync diagnostic endpoint non disponibile', { endpoint, error: error?.message || error });
      }
    }
  }

  renderSyncDiagnostic() {
    const el = document.getElementById('sync-diagnostic');
    if (!el) return;

    const diag = this.syncDiagnostic;
    if (!diag || !diag.totalResponseRows) {
      el.hidden = true;
      el.textContent = '';
      return;
    }

    const when = diag.syncedAt
      ? `, sync ${DateUtils.formatDate(diag.syncedAt)}`
      : '';

    el.textContent = `Diagnostica richieste: ${diag.totalResponseRows} righe, escluse test ${diag.skippedTestRows}, effettive ${diag.effectiveResponseRows}${when}`;
    el.hidden = false;
  }

  updateSerataMeta() {
    document.getElementById('info-dj').textContent = this.serata.dj || '--';
    document.getElementById('info-data').textContent = this.serata.data || '--';
    document.getElementById('info-luogo').textContent = this.serata.luogo || '--';
    document.getElementById('info-evento').textContent = this.serata.evento || '--';
  }

  updateStats() {
    const totalRequested = this.requested.length;
    const executedRequested = this.requested.filter((b) => this.isExecutedBrano(b)).length;
    const percent = totalRequested > 0 ? Math.round((executedRequested / totalRequested) * 100) : 0;

    document.getElementById('stat-richieste').textContent = totalRequested;
    document.getElementById('stat-executed').textContent = executedRequested;
    document.getElementById('stat-percent').textContent = `${percent}%`;
  }

  renderRequested() {
    const tbody = document.getElementById('richieste-tbody');
    const empty = document.getElementById('empty-richieste');
    const count = document.getElementById('richieste-count');

    if (!tbody || !empty || !count) return;

    if (this.requested.length === 0) {
      tbody.innerHTML = '';
      empty.style.display = 'block';
      count.textContent = '0 brani unici';
      return;
    }

    empty.style.display = 'none';
    count.textContent = `${this.requested.length} brani unici`;

    tbody.innerHTML = this.requested
      .map((brano, index) => {
        const isExecuted = this.isExecutedBrano(brano);
        const titolo = brano.titolo || brano.coreografia || brano.brano || '--';
        const statoClass = isExecuted ? 'executed-status' : 'pending-status';
        const statoLabel = isExecuted ? 'Eseguito' : 'Da eseguire';
        const quickRequest = this.getQuickRequestForBrano(brano);
        const requestDetails = this.requestDetailsByBranoId.get(String(brano.id || '')) || [];
        const requestNames = [...new Set(requestDetails.map((request) => request.name).filter(Boolean))];
        const requestDates = [...new Set(requestDetails.map((request) => request.timestamp).filter(Boolean))];
        const requestCount = requestDetails.length > 0 && this.isRichiesteZeroValue(brano.richieste)
          ? requestDetails.length
          : brano.richieste || '--';
        const onlineRequest = requestDetails.length > 0 || !this.isRichiesteZeroValue(brano.richieste);
        const requestSources = `${onlineRequest ? `<span class="quick-source-label is-online">ONLINE × ${requestCount}</span>` : ''}${quickRequest ? '<span class="quick-source-label">VOCALE</span>' : ''}`;
        const videoButtonDisabledClass = isExecuted ? ' is-disabled' : '';
        const videoButtonDisabledAttr = isExecuted ? ' disabled aria-disabled="true" tabindex="-1"' : '';
        const videoButtonTitle = isExecuted ? 'Brano eseguito: VideoClip non disponibile' : 'Apri VideoClip';
        const videoClipMarker = brano.videoclip
          ? `<button type="button" class="videoclip-open${videoButtonDisabledClass}" data-brano-id="${brano.id}" aria-label="Apri VideoClip per ${String(brano.titolo || brano.id || 'brano')}" title="${videoButtonTitle}"${videoButtonDisabledAttr}>🎬</button>`
          : '-';

        const richiedenteNome = requestNames.join(', ') || brano.nome || brano.requester || brano.richiedente || brano.requestedBy ||
          (quickRequest ? 'Richiesta a voce' : '--');
        const requestTimestamp = requestDates.join(', ') || brano.timestamp || quickRequest?.createdAt || '--';

        return `
          <tr class="requested-row" data-brano-id="${brano.id}">
            <td class="col-number">${index + 1}</td>
            <td class="col-titolo">${titolo}</td>
            <td class="col-autore">${brano.autore || '--'}</td>
            <td class="col-coreografo">${brano.coreografo || '--'}</td>
            <td class="col-richieste">${requestCount} ${requestSources}</td>
            <td class="col-nome">${this.escapeHtml(richiedenteNome)}</td>
            <td class="col-timestamp">${this.escapeHtml(requestTimestamp)}</td>
            <td>
              <span class="action-inline ${statoClass}" aria-live="polite">
                ${isExecuted ? '✅' : '⬜'} ${statoLabel}
              </span>
            </td>
            <td class="col-videoclip">${videoClipMarker}</td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('.videoclip-open').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (button.disabled || button.classList.contains('is-disabled')) {
          return;
        }
        const branoId = button.dataset.branoId;
        if (!branoId) return;
        window.location.href = `videoclip.html?branoId=${encodeURIComponent(String(branoId))}`;
      });
    });
  }

  setupStorageSync() {
    window.addEventListener('storage', (event) => {
      if (!event.key) return;
      if (event.key !== BORDERO_CONFIG.CACHE_KEY_CURRENT_SERATA && event.key !== BORDERO_CONFIG.CACHE_KEY_BRANI) return;

      logger.info('Storage event: aggiornamento dati Bordero rilevato (elenco richieste)');
      this.refreshFromCurrentData()
        .then(async () => {
          await this.refreshSyncDiagnostic();
          this.render();
          Toast.info('Elenco richieste aggiornato dalla sessione');
        })
        .catch((error) => {
          logger.error('Errore aggiornamento elenco richieste da storage event', error);
        });
    });
  }

  setupListeners() {
    document.getElementById('btn-bordero')?.addEventListener('click', () => {
      window.location.href = 'bordero.html';
    });
    const handleCloudState = (state) => {
      this.cloudState = state || null;
      this.applyCloudSnapshotToBrani();
      this.render();
    };
    window.addEventListener('bordero:request-state-updated', (event) => handleCloudState(event.detail));
    window.addEventListener('bordero:cloud-updated', (event) => handleCloudState(event.detail));
    if (window.firebaseCloudClient?.latestCloudState) {
      handleCloudState(window.firebaseCloudClient.latestCloudState);
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.elencoRichiestePage = new ElencoRichiestePage();
});

logger.info('✓ ElencoRichieste.js caricato');
