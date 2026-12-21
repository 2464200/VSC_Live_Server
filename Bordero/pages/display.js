/**
 * BORDERÒ - Display Monitor Secondario Logic
 * Monitor secondario che mostra tabella live (read-only)
 */

class DisplayMonitor {
  constructor() {
    this.allBrani = [];
    this.serata = {
      dj: '',
      data: '',
      luogo: '',
      evento: '',
    };
    this.lastRefresh = null;
    this.refreshInterval = null;
    this.catalogRefreshInterval = null;
    this.catalogRefreshInProgress = false;
    this.scrollDirection = 1; // 1 = down, -1 = up
    this.scrollSpeedPxPerStep = 1;
    this.scrollStepMs = 16;
    this.pauseAtEdgesMs = 1000;
    this.scrollPauseUntil = 0;
    this.scrollLastStepTime = 0;
    this.scrollRunning = true;
    this.scrollSettingsStorageKey = BORDERO_CONFIG?.DISPLAY_SCROLL_SETTINGS_STORAGE_KEY || 'BORDERO_DISPLAY_SCROLL_SETTINGS';
    this.clockInterval = null;
    this.nextCoreoInterval = null;
    this.lastNextCoreoAnnouncementId = null;
    this.nextCoreoAnnouncementTimer = null;
    this.lastCloudNextCoreo = null;
    this.scrollAnimationFrame = null;
    this.scrollWatchdogInterval = null;
    this.scrollLastObservedTop = 0;
    this.scrollLastObservedAt = 0;
    this.lastRenderedSignature = '';
    this.lastDisplayCsvLoadAt = 0;
    this.lastDisplayCsvLoadResult = null;
    this.lastPublishedDisplaySignature = '';
    this.lastFailedDisplayCsvSignature = '';
    this.lastDisplayCsvPublishAttemptAt = 0;
    this.displayCsvPublishInProgress = false;
    this.displayCsvPublishRetryMs = 30000;
    this.hasRequestedBrani = false;
    this.footerRollingHint = 'Parametri rolling: configura da ADMIN';
    this.scrollCommandStorageKey = BORDERO_CONFIG?.DISPLAY_SCROLL_COMMAND_STORAGE_KEY || 'BORDERO_DISPLAY_SCROLL_COMMAND';
    this.lastHandledScrollCommandTs = 0;
    this.nextCoreoSelectionStorageKey = 'bordero_next_coreo_selection';
    this.nextCoreoBroadcastChannel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('bordero-next-coreo')
      : null;
    this.executedIds = new Set();
    this.secondaryScreenGuardActive = false;
    this.screenDetails = null;
    this.screenDetailsListenerAttached = false;

    this.init();
  }

  async refreshBraniCatalog() {
    if (this.catalogRefreshInProgress || document.hidden) return;

    this.catalogRefreshInProgress = true;
    try {
      const brani = await dataLoader.loadBrani({ silent: true });
      if (!Array.isArray(brani) || brani.length === 0) return;

      this.allBrani = brani;
      this.refresh();
    } finally {
      this.catalogRefreshInProgress = false;
    }
  }

  async init() {
    logger.info('DisplayMonitor initializing...');

    try {
      this.applyScrollSettings(this.readScrollSettings());

      // Carica dati
      this.allBrani = await dataLoader.loadBrani();
      const csvDisplay = await this.loadDisplayCsvData();
      if (Array.isArray(csvDisplay) && csvDisplay.length > 0) {
        this.displayCsvBrani = csvDisplay;
      }

      // Auto-refresh ogni 1 secondo
      this.refreshInterval = setInterval(() => this.refresh(), 1000);
      this.catalogRefreshInterval = setInterval(() => {
        this.refreshBraniCatalog().catch((error) => {
          logger.error('Errore aggiornamento catalogo display', error);
        });
      }, 30000);

      // Refresh iniziale
      this.refresh();

      this.setupControls();
      this.setupDateTimeClock();
      this.setupNextCoreoSync();
      this.clearPublishedLogoState();
      this.loadNextCoreo({ initialize: true });
      this.nextCoreoInterval = setInterval(() => {
        this.loadNextCoreo({ announce: true });
        this.reloadDisplayCsvIfNoSerata();
      }, 3000);

      // Deve restare sul monitor secondario (best effort con fallback UX)
      await this.setupSecondaryMonitorGuard();

      // Avvia auto-scroll tabella (giu/su)
      this.startAutoScroll();
      this.startScrollWatchdog();

      logger.info('✓ DisplayMonitor inizializzato');
    } catch (error) {
      logger.error('Errore inizializzazione', error);
    }
  }

  getDefaultScrollSettings() {
    return {
      stepMs: Number(BORDERO_CONFIG?.DISPLAY_SCROLL_DEFAULT_STEP_MS ?? 16),
      pauseSec: Number(BORDERO_CONFIG?.DISPLAY_SCROLL_DEFAULT_PAUSE_SEC ?? 1),
      stepPx: Number(BORDERO_CONFIG?.DISPLAY_SCROLL_DEFAULT_STEP_PX ?? 1),
    };
  }

  readScrollSettings() {
    const defaults = this.getDefaultScrollSettings();
    const raw = localStorage.getItem(this.scrollSettingsStorageKey);

    if (!raw) {
      return defaults;
    }

    try {
      const parsed = JSON.parse(raw);
      return {
        stepMs: Number.isFinite(Number(parsed?.stepMs)) ? Number(parsed.stepMs) : defaults.stepMs,
        pauseSec: Number.isFinite(Number(parsed?.pauseSec)) ? Number(parsed.pauseSec) : defaults.pauseSec,
        stepPx: Number.isFinite(Number(parsed?.stepPx)) ? Number(parsed.stepPx) : defaults.stepPx,
      };
    } catch (error) {
      logger.warn('Scroll settings non valide in localStorage, uso default', error?.message || error);
      return defaults;
    }
  }

  applyScrollSettings(settings) {
    const defaults = this.getDefaultScrollSettings();
    const stepMs = Number(settings?.stepMs);
    const pauseSec = Number(settings?.pauseSec);
    const stepPx = Number(settings?.stepPx);

    this.scrollStepMs = Number.isFinite(stepMs) ? Math.min(50, Math.max(1, stepMs)) : defaults.stepMs;
    this.pauseAtEdgesMs = Number.isFinite(pauseSec) ? Math.min(20000, Math.max(0, pauseSec * 1000)) : defaults.pauseSec * 1000;
    this.scrollSpeedPxPerStep = Number.isFinite(stepPx) ? Math.min(5, Math.max(1, stepPx)) : defaults.stepPx;
    this.scrollLastStepTime = 0;
    this.scrollPauseUntil = 0;
  }

  /**
   * Aggiorna lo snapshot locale dai dati presenti in storage.
   * Così il display si aggiorna anche quando un'altra finestra/ scheda modifica la serata o i brani.
   */
  syncDataSnapshot() {
    const cachedBrani = Storage.get(BORDERO_CONFIG?.CACHE_KEY_BRANI) || Storage.get('BORDERO_BRANI_DATA') || dataLoader.brani || [];
    if (Array.isArray(cachedBrani) && cachedBrani.length > 0) {
      this.allBrani = typeof dataLoader.normalizeBraniList === 'function'
        ? dataLoader.normalizeBraniList(cachedBrani)
        : cachedBrani;
    } else if (Array.isArray(dataLoader.brani) && dataLoader.brani.length > 0) {
      this.allBrani = dataLoader.brani;
    }
  }

  /**
   * Refresh - aggiorna tabella da storage
   */
  refresh() {
    this.syncDataSnapshot();

    const currentSerata = dataLoader.getCurrentSerata();

    if (currentSerata && currentSerata.metadata) {
      this.serata = currentSerata.metadata || this.serata;
    } else {
      this.serata = {
        dj: '',
        data: this.displayCsvDate || '',
        luogo: '',
        evento: '',
      };
    }

    const brani = this.buildDisplaySourceBrani(currentSerata);
    this.executedIds = this.buildExecutedIdSet(currentSerata, brani);
    this.hasRequestedBrani = false;

    if (!Array.isArray(brani) || brani.length === 0) {
      this.lastRenderedSignature = '';
      this.showEmptyState();
      return;
    }

    const requestedBrani = this.filterRequestedBrani(brani);
    if (!Array.isArray(requestedBrani) || requestedBrani.length === 0) {
      this.lastRenderedSignature = '';
      this.showEmptyState('Nessun brano richiesto da visualizzare');
      return;
    }

    this.hasRequestedBrani = true;

    const orderedBrani = this.orderRequestedBrani(requestedBrani);
    const annotatedBrani = annotateBraniByTitleVisibility(orderedBrani, {
      isExecuted: (brano) => this.isBranoExecuted(brano),
      isRequested: (brano) => this.isBranoRequested(brano),
    });
    const displayBrani = this.orderDisplayByState(annotatedBrani);
    this.syncDisplayCsv(displayBrani);

    // Aggiorna header
    this.updateHeader(displayBrani);

    const executedCount = displayBrani.filter((item) => this.isBranoExecuted(item)).length;
    this.setFooterStatus(`Brani richiesti: ${displayBrani.length} | Eseguiti: ${executedCount}`);

    // Renderizza solo quando i dati visualizzati cambiano, per mantenere lo scroll fluido.
    const nextSignature = this.buildRenderSignature(displayBrani);
    if (nextSignature !== this.lastRenderedSignature) {
      this.renderTable(displayBrani);
      this.lastRenderedSignature = nextSignature;
    }

    // Update timestamp
    this.lastRefresh = new Date();
    document.getElementById('footer-timestamp').textContent = 
      `Ultimo aggiornamento: ${DateUtils.formatTime(this.lastRefresh)}`;
  }

  buildDisplayCsvRows(brani) {
    return brani.slice(0, 1000).map((brano) => ({
      id: brano?.id ?? '',
      coreografia: brano?.titolo ?? brano?.coreografia ?? '',
      brano: brano?.brano ?? brano?.song ?? '',
      autore: brano?.autore ?? brano?.author ?? '',
      coreografo: brano?.coreografo ?? '',
      executed: this.isBranoExecuted(brano),
    }));
  }

  async syncDisplayCsv(brani) {
    const hostname = window.location?.hostname?.toLowerCase();
    if (!['localhost', '127.0.0.1', '::1'].includes(hostname)) return;
    if (!Array.isArray(brani) || brani.length === 0 || this.displayCsvPublishInProgress) return;

    const rows = this.buildDisplayCsvRows(brani);
    const dateKey = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome' }).format(new Date());
    const signature = JSON.stringify({ dateKey, rows });
    if (signature === this.lastPublishedDisplaySignature) return;

    const now = Date.now();
    if (signature === this.lastFailedDisplayCsvSignature
        && now - this.lastDisplayCsvPublishAttemptAt < this.displayCsvPublishRetryMs) {
      return;
    }

    this.displayCsvPublishInProgress = true;
    this.lastDisplayCsvPublishAttemptAt = now;
    try {
      const response = await fetch('/api/bordero/display-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
        cache: 'no-store',
      });
      const result = await response.json();
      if (!response.ok || !result?.ok) {
        throw new Error(result?.error || `HTTP ${response.status}`);
      }
      this.lastPublishedDisplaySignature = signature;
      this.lastFailedDisplayCsvSignature = '';
    } catch (error) {
      this.lastFailedDisplayCsvSignature = signature;
      logger.error('Errore aggiornamento display.csv', error);
    } finally {
      this.displayCsvPublishInProgress = false;
    }
  }

  buildRenderSignature(brani) {
    const list = Array.isArray(brani) ? brani.slice(0, 1000) : [];
    return list
      .map((item) => {
        const id = String(item?.id ?? '');
        const flag = this.isBranoExecuted(item) ? 'X' : '-';
        const richieste = String(item?.richieste ?? '');
        const state = item?.displayState || 'available';
        return `${id}|${flag}|${richieste}|${state}`;
      })
      .join('~');
  }

  /**
   * Aggiorna header
   */
  updateHeader(brani) {
    document.getElementById('header-dj').textContent = this.serata.dj || '--';
    document.getElementById('header-data').textContent = this.serata.data || '--';
    document.getElementById('header-luogo').textContent = this.serata.luogo || '--';
    document.getElementById('header-evento').textContent = this.serata.evento || '--';

    const hiddenBrani = typeof window.getHiddenBraniByTitle === 'function'
      ? new Set(window.getHiddenBraniByTitle(brani, { isExecuted: (brano) => this.isBranoExecuted(brano) }))
      : new Set();
    const countedBrani = brani.filter((brano) => !hiddenBrani.has(brano));
    const completed = countedBrani.filter((brano) => this.isBranoExecuted(brano)).length;
    document.getElementById('header-completed').textContent = `${completed}/${countedBrani.length}`;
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

  normalizeBranoIdKey(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';

    const digitsOnly = raw.replace(/\D+/g, '');
    if (digitsOnly) {
      return String(Number(digitsOnly));
    }

    return raw.toLowerCase();
  }

  buildDisplaySourceBrani(currentSerata) {
    const hasCurrentSerata = Array.isArray(currentSerata?.brani) && currentSerata.brani.length > 0;
    const hasCatalog = Array.isArray(this.allBrani) && this.allBrani.length > 0;
    if (!hasCurrentSerata && !hasCatalog && Array.isArray(this.displayCsvBrani) && this.displayCsvBrani.length > 0) {
      return this.displayCsvBrani;
    }

    const baseBrani = Array.isArray(this.allBrani) ? this.allBrani : [];
    const serataBrani = Array.isArray(currentSerata?.brani) ? currentSerata.brani : [];
    const serataById = new Map(
      serataBrani
        .map((item) => [this.normalizeBranoIdKey(item?.id), item])
        .filter(([key]) => Boolean(key))
    );

    const mergedMap = new Map(
      baseBrani
        .map((item) => {
          const key = this.normalizeBranoIdKey(item.id);
          const serataBrano = serataById.get(key);
          const executionSource = serataBrano || item;
          return [
            key,
            {
              ...item,
              flag: this.hasExecutedMarker(executionSource) ? 'X' : '',
              timestamp: executionSource.timestamp || item.timestamp || ''
            }
          ];
        })
        .filter(([key]) => Boolean(key))
    );

    serataBrani.forEach((item) => {
      const id = this.normalizeBranoIdKey(item?.id);
      if (!id) return;
      if (window.isVideoOnlyBrano?.(item)) return;

      const base = mergedMap.get(id);
      if (!base) {
        // Mantiene i brani della serata anche se mancano dal catalogo corrente.
        mergedMap.set(id, {
          ...item,
          id: String(item?.id ?? id),
          flag: this.hasExecutedMarker(item) ? 'X' : ''
        });
      }
    });

    return Array.from(mergedMap.values());
  }

  getQuickRequestForBrano(brano) {
    const state = window.firebaseCloudClient?.latestCloudState;
    const cloud = window.firebaseCloudClient;
    if (!brano || !state || !cloud?.getSerataKey || !cloud?.getBranoRequestKey) return null;
    const serataKey = cloud.getSerataKey(state.serata);
    if (!serataKey) return null;
    const requestKey = cloud.getBranoRequestKey(brano.id);
    return state.quickRequestsBySerata?.[serataKey]?.[requestKey] || null;
  }

  isBranoRequested(brano) {
    return Boolean(brano && (
      !this.isRichiesteZeroValue(brano.richieste)
      || this.getQuickRequestForBrano(brano)
    ));
  }

  hasExecutedMarker(brano) {
    if (brano && Object.prototype.hasOwnProperty.call(brano, 'flag')) {
      return String(brano.flag || '').toUpperCase() === 'X';
    }

    return brano?.eseguito === true
      || String(brano?.eseguito || '').toUpperCase() === 'X'
      || brano?.executed === true
      || String(brano?.executed || '').toUpperCase() === 'X';
  }

  buildExecutedIdSet(currentSerata, sourceBrani) {
    const ids = new Set();
    const fromSerata = Array.isArray(currentSerata?.brani) ? currentSerata.brani : [];

    fromSerata.forEach((brano) => {
      if (window.isVideoOnlyBrano?.(brano)) return;
      if (this.hasExecutedMarker(brano)) {
        const key = this.normalizeBranoIdKey(brano.id);
        if (key) ids.add(key);
      }
    });

    if (fromSerata.length === 0 && Array.isArray(sourceBrani)) {
      sourceBrani.forEach((brano) => {
        if (window.isVideoOnlyBrano?.(brano)) return;
        if (this.hasExecutedMarker(brano)) {
          const key = this.normalizeBranoIdKey(brano.id);
          if (key) ids.add(key);
        }
      });
    }

    return ids;
  }

  filterRequestedBrani(brani) {
    if (!Array.isArray(brani)) return [];

    // Un brano eseguito deve restare visibile anche se richieste=0 (es. selezione diretta DJ).
    const requestedBrani = brani.filter((brano) => this.isBranoRequested(brano) || this.isBranoExecuted(brano));
    return requestedBrani;
  }

  orderRequestedBrani(brani) {
    if (!Array.isArray(brani)) return [];

    const pending = [];
    const executed = [];

    brani.forEach((brano) => {
      if (this.isBranoExecuted(brano)) {
        executed.push(brano);
      } else {
        pending.push(brano);
      }
    });

    return pending.concat(executed);
  }

  orderDisplayByState(brani) {
    if (!Array.isArray(brani)) return [];

    const stateRank = {
      available: 0,
      executed: 1,
      blocked: 2,
    };

    return brani
      .map((item, index) => ({ item, index }))
      .sort((a, b) => {
        const rankA = stateRank[a.item?.displayState || 'available'] ?? 0;
        const rankB = stateRank[b.item?.displayState || 'available'] ?? 0;

        if (rankA !== rankB) return rankA - rankB;
        return a.index - b.index;
      })
      .map((entry) => entry.item);
  }

  isBranoExecuted(brano) {
    if (!brano || typeof brano !== 'object') return false;
    if (window.isVideoOnlyBrano?.(brano)) return false;
    const id = this.normalizeBranoIdKey(brano.id);
    if (id && this.executedIds.has(id)) {
      return true;
    }
    return this.hasExecutedMarker(brano);
  }

  /**
   * Renderizza tabella
   */
  renderTable(brani) {
    const tbody = document.getElementById('display-tbody');
    const emptyState = document.getElementById('empty-state');
    const tableLive = document.querySelector('.table-live');

    if (!brani || brani.length === 0) {
      tbody.innerHTML = '';
      emptyState?.classList.add('show');
      DOMUtils.show(emptyState);
      if (tableLive) {
        tableLive.scrollTop = 0;
      }
      return;
    }

    emptyState?.classList.remove('show');
    DOMUtils.hide(emptyState);

    const previousTop = tableLive ? tableLive.scrollTop : 0;

    // Renderizza tutte le righe (limite 1000 per performance)
    const displayBrani = brani.slice(0, 1000);
    tbody.innerHTML = displayBrani
      .map(brano => this.createBranoRow(brano))
      .join('');

    // Mantiene auto-scroll coerente dopo ogni rerender.
    if (tableLive) {
      const maxScroll = Math.max(0, tableLive.scrollHeight - tableLive.clientHeight);
      if (maxScroll <= 0) {
        tableLive.scrollTop = 0;
        this.scrollDirection = 1;
      } else if (tableLive.scrollTop >= maxScroll) {
        tableLive.scrollTop = Math.min(previousTop, maxScroll);
        if (tableLive.scrollTop >= maxScroll) {
          this.scrollDirection = -1;
        }
      } else {
        tableLive.scrollTop = Math.min(previousTop, maxScroll);
      }
    }

    logger.debug(`Tabella aggiornata: ${displayBrani.length} righe`);
  }

  /**
   * Avvia loop di auto-scroll bidirezionale
   */
  startAutoScroll() {
    if (this.scrollAnimationFrame) {
      cancelAnimationFrame(this.scrollAnimationFrame);
    }

    const tick = (timestamp) => {
      if (!this.scrollRunning) {
        this.scrollAnimationFrame = requestAnimationFrame(tick);
        return;
      }

      const tableLive = document.querySelector('.table-live');

      if (!tableLive) {
        this.scrollAnimationFrame = requestAnimationFrame(tick);
        return;
      }

      const maxScroll = Math.max(0, tableLive.scrollHeight - tableLive.clientHeight);
      if (maxScroll <= 0) {
        tableLive.scrollTop = 0;
        this.scrollDirection = 1;
        this.scrollLastStepTime = timestamp;
        this.scrollAnimationFrame = requestAnimationFrame(tick);
        return;
      }

      if (timestamp < this.scrollPauseUntil) {
        this.scrollAnimationFrame = requestAnimationFrame(tick);
        return;
      }

      if (!this.scrollLastStepTime) {
        this.scrollLastStepTime = timestamp;
      }

      if (timestamp - this.scrollLastStepTime >= this.scrollStepMs) {
        const atBottom = (tableLive.scrollTop + tableLive.clientHeight) >= (tableLive.scrollHeight - 1);
        const atTop = tableLive.scrollTop <= 0;

        if (atBottom && this.scrollDirection === 1) {
          this.scrollDirection = -1;
          this.scrollPauseUntil = timestamp + this.pauseAtEdgesMs;
        } else if (atTop && this.scrollDirection === -1) {
          this.scrollDirection = 1;
          this.scrollPauseUntil = timestamp + this.pauseAtEdgesMs;
        } else {
          tableLive.scrollTop += this.scrollDirection * this.scrollSpeedPxPerStep;
        }

        this.scrollLastStepTime = timestamp;
      }

      this.scrollAnimationFrame = requestAnimationFrame(tick);
    };

    this.scrollAnimationFrame = requestAnimationFrame(tick);
  }

  startScrollWatchdog() {
    if (this.scrollWatchdogInterval) {
      clearInterval(this.scrollWatchdogInterval);
    }

    this.scrollWatchdogInterval = setInterval(() => {
      if (!this.scrollRunning) return;

      const tableLive = document.querySelector('.table-live');
      if (!tableLive) return;

      const maxScroll = Math.max(0, tableLive.scrollHeight - tableLive.clientHeight);
      if (maxScroll <= 0) return;

      const now = Date.now();

      // Se il loop rAF non e attivo, lo riavvia.
      if (!this.scrollAnimationFrame) {
        this.restartAutoScroll();
        this.setFooterStatus('Scroll ripristinato automaticamente');
        return;
      }

      // Se la posizione non cambia per troppo tempo fuori dalla finestra di pausa, prova restart.
      if (this.scrollLastObservedAt === 0) {
        this.scrollLastObservedAt = now;
        this.scrollLastObservedTop = tableLive.scrollTop;
        return;
      }

      const topDelta = Math.abs(tableLive.scrollTop - this.scrollLastObservedTop);
      const inPauseWindow = performance.now() < this.scrollPauseUntil;

      if (topDelta < 0.5 && !inPauseWindow && (now - this.scrollLastObservedAt) > 4000) {
        this.restartAutoScroll();
        this.scrollLastObservedAt = now;
        this.scrollLastObservedTop = tableLive.scrollTop;
        this.setFooterStatus('Scroll sbloccato automaticamente');
        return;
      }

      if (topDelta >= 0.5) {
        this.scrollLastObservedAt = now;
        this.scrollLastObservedTop = tableLive.scrollTop;
      }
    }, 2000);
  }

  restartAutoScroll() {
    this.scrollLastStepTime = 0;
    this.scrollPauseUntil = 0;
    this.scrollLastObservedAt = 0;
    this.startAutoScroll();
  }

  /**
   * Crea HTML riga brano
   */
  createBranoRow(brano) {
    const isCompleted = this.isBranoExecuted(brano);
    const displayState = brano?.displayState || 'available';
    const rowClass = displayState === 'executed' ? 'completed' : displayState === 'blocked' ? 'blocked' : '';
    const flagIcon = isCompleted ? '✅' : '';

    return `
      <tr class="brano-row ${rowClass}">
        <td class="col-flag ${rowClass}">${flagIcon}</td>
        <td class="col-id">${brano.id}</td>
        <td class="col-titolo">${brano.titolo || brano.coreografia || '--'}</td>
        <td class="col-autore">${brano.brano || '--'}${brano.autore ? ` / ${brano.autore}` : ''}</td>
        <td class="col-coreografo">${brano.coreografo || '--'}</td>
      </tr>
    `;
  }

  setupControls() {
    const stopBtn = document.getElementById('stopScroll');
    const resumeBtn = document.getElementById('resumeScroll');
    const fullscreenBtn = document.getElementById('btn-fullscreen');
    const closeBtn = document.getElementById('btn-close-display');

    stopBtn?.addEventListener('click', () => {
      this.scrollRunning = false;
      this.setFooterStatus('Scroll fermato');
    });

    resumeBtn?.addEventListener('click', () => {
      this.scrollRunning = true;
      this.restartAutoScroll();
      this.setFooterStatus('Scroll attivo');
    });

    fullscreenBtn?.addEventListener('click', () => {
      this.toggleFullscreen();
    });

    closeBtn?.addEventListener('click', () => {
      this.closeDisplayWindow();
    });

    document.addEventListener('fullscreenchange', () => {
      setTimeout(() => {
        this.restartAutoScroll();
      }, 100);
    });

    window.addEventListener('storage', (event) => {
      if (event.key === this.scrollCommandStorageKey && event.newValue) {
        this.handleRemoteScrollCommand(event.newValue);
        return;
      }

      const dataKeys = [
        BORDERO_CONFIG?.CACHE_KEY_CURRENT_SERATA,
        BORDERO_CONFIG?.CACHE_KEY_BRANI,
        'BORDERO_BRANI_DATA',
        this.scrollSettingsStorageKey,
      ];

      if (dataKeys.includes(event.key)) {
        if (event.key === this.scrollSettingsStorageKey) {
          this.applyScrollSettings(this.readScrollSettings());
          this.restartAutoScroll();
          this.setFooterStatus('Parametri scroll aggiornati da ADMIN');
        } else {
          this.refresh();
          this.setFooterStatus('Dati display aggiornati');
        }
        return;
      }
    });

    window.addEventListener('focus', () => {
      this.refresh();
      this.refreshBraniCatalog().catch((error) => {
        logger.error('Errore aggiornamento catalogo display al focus', error);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        this.refresh();
        this.refreshBraniCatalog().catch((error) => {
          logger.error('Errore aggiornamento catalogo display alla riattivazione', error);
        });
      }
    });
  }

  handleRemoteScrollCommand(rawValue) {
    let payload = null;

    try {
      payload = JSON.parse(rawValue);
    } catch (error) {
      logger.debug('Comando rolling remoto non valido', error?.message || error);
      return;
    }

    const ts = Number(payload?.ts || 0);
    if (!Number.isFinite(ts) || ts <= this.lastHandledScrollCommandTs) {
      return;
    }
    this.lastHandledScrollCommandTs = ts;

    const action = String(payload?.action || '').trim().toLowerCase();
    if (action === 'stop') {
      this.scrollRunning = false;
      this.setFooterStatus('Scroll fermato da Bordero');
      return;
    }

    if (action === 'resume') {
      this.scrollRunning = true;
      this.restartAutoScroll();
      this.setFooterStatus('Scroll ripreso da Bordero');
    }
  }

  setFooterStatus(text) {
    const status = document.getElementById('footer-status');
    if (status) {
      if (text && text.trim()) {
        status.textContent = `${text} | ${this.footerRollingHint}`;
      } else {
        status.textContent = this.footerRollingHint;
      }
    }
  }

  setupDateTimeClock() {
    const update = () => {
      const el = document.getElementById('data-ora');
      if (!el) return;
      const now = new Date();
      const date = now.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const time = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      el.textContent = `Data: ${date} - Ore: ${time}`;
    };

    update();
    if (this.clockInterval) clearInterval(this.clockInterval);
    this.clockInterval = setInterval(update, 60000);
  }

  setupNextCoreoSync() {
    window.addEventListener('storage', (event) => {
      if (!event.key || event.key !== this.nextCoreoSelectionStorageKey) return;
      this.loadNextCoreo({ announce: true });
    });

    window.addEventListener('bordero:next-coreo-updated', () => {
      this.loadNextCoreo({ announce: true });
    });

    this.nextCoreoBroadcastChannel?.addEventListener('message', (event) => {
      if (!event?.data) return;
      if (event.data.type === 'update' && event.data.payload) {
        Storage.set(this.nextCoreoSelectionStorageKey, event.data.payload);
      } else if (event.data.type === 'clear') {
        Storage.remove(this.nextCoreoSelectionStorageKey);
      }
      this.loadNextCoreo({ announce: true });
    });
  }

  clearPublishedLogoState() {
    const overlay = document.getElementById('logo-overlay');
    const image = document.getElementById('logo-overlay-image');
    overlay?.setAttribute('hidden', '');
    overlay?.setAttribute('aria-hidden', 'true');
    image?.removeAttribute('src');

    try {
      localStorage.removeItem('userform-servizio-logo:last');
    } catch (error) {
      logger.warn('Impossibile rimuovere lo stato logo precedente', error?.message || error);
    }
  }

  showNextCoreoAnnouncement(title, id) {
    const announcementId = String(id || title || '').trim();
    const overlay = document.getElementById('next-coreo-announcement');
    const announcementTitle = document.getElementById('next-coreo-announcement-title');
    if (!announcementId || !overlay || !announcementTitle || announcementId === this.lastNextCoreoAnnouncementId) return;

    this.lastNextCoreoAnnouncementId = announcementId;
    announcementTitle.textContent = title;
    overlay.setAttribute('aria-hidden', 'false');
    overlay.classList.remove('is-active');
    void overlay.offsetWidth;
    overlay.classList.add('is-active');

    if (this.nextCoreoAnnouncementTimer) clearTimeout(this.nextCoreoAnnouncementTimer);
    this.nextCoreoAnnouncementTimer = setTimeout(() => {
      overlay.classList.remove('is-active');
      overlay.setAttribute('aria-hidden', 'true');
      this.nextCoreoAnnouncementTimer = null;
    }, 15000);
  }

  hideNextCoreoAnnouncement() {
    const overlay = document.getElementById('next-coreo-announcement');
    if (this.nextCoreoAnnouncementTimer) {
      clearTimeout(this.nextCoreoAnnouncementTimer);
      this.nextCoreoAnnouncementTimer = null;
    }
    if (overlay) {
      overlay.classList.remove('is-active');
      overlay.setAttribute('aria-hidden', 'true');
    }
    this.lastNextCoreoAnnouncementId = null;
  }

  getFirstNonEmptyNextCoreoText(...candidates) {
    for (const candidate of candidates) {
      if (candidate === null || candidate === undefined) continue;
      const text = String(candidate).trim();
      if (text && text !== '--') return text;
    }
    return '';
  }

  normalizeNextCoreoId(value) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    if (/^\d+$/.test(raw)) {
      return String(Number(raw));
    }
    return raw.toLowerCase();
  }

  nextCoreoIdsMatch(left, right) {
    const leftRaw = String(left ?? '').trim();
    const rightRaw = String(right ?? '').trim();
    if (!leftRaw || !rightRaw) return false;
    if (leftRaw === rightRaw) return true;

    return this.normalizeNextCoreoId(leftRaw) === this.normalizeNextCoreoId(rightRaw);
  }

  resolveNextCoreoTitleFromBrano(brano) {
    if (!brano || typeof brano !== 'object') return '';

    return this.getFirstNonEmptyNextCoreoText(
      brano.titolo,
      brano.coreografia,
      brano.brano,
      brano.next_coreo,
      brano.nextCoreo,
      brano['next coreo']
    );
  }

  findBranoByNextCoreoId(targetId) {
    const normalizedTargetId = String(targetId ?? '').trim();
    if (!normalizedTargetId) return null;

    const collections = [
      this.allBrani,
      this.displayCsvBrani,
      dataLoader?.getCurrentSerata?.()?.brani
    ];

    for (const collection of collections) {
      if (!Array.isArray(collection)) continue;
      const match = collection.find((item) => this.nextCoreoIdsMatch(item?.id, normalizedTargetId));
      if (match) return match;
    }

    return null;
  }

  resolveStoredNextCoreoTitle(storedSelection) {
    if (!storedSelection || typeof storedSelection !== 'object') return '';
    if (!['next-checkbox', 'dj-preselezione'].includes(storedSelection.source) || !String(storedSelection.id ?? '').trim()) return '';

    const fromPayload = this.getFirstNonEmptyNextCoreoText(storedSelection.title, storedSelection.nextValue);
    if (window.isVideoOnlyBrano?.(fromPayload)) return '';
    if (fromPayload) return fromPayload;

    const selectedBrano = this.findBranoByNextCoreoId(storedSelection.id);
    if (window.isVideoOnlyBrano?.(selectedBrano)) return '';
    const fromId = this.resolveNextCoreoTitleFromBrano(selectedBrano);
    if (fromId) return fromId;

    return '';
  }

  async loadNextCoreo({ announce = false, initialize = false } = {}) {
    const target = document.getElementById('next-coreo');
    if (!target) return;

    const cloudClient = window.firebaseCloudClient;
    if (cloudClient?.isCloudHost && cloudClient.hasFreshCloudState) {
      const cloudTitle = cloudClient.latestNextCoreo || '--';
      const storedSelection = Storage.get(this.nextCoreoSelectionStorageKey, null);
      const resolvedTitle = this.resolveStoredNextCoreoTitle(storedSelection);
      const effectiveTitle = resolvedTitle || (cloudTitle !== '--' ? cloudTitle : '--');
      target.textContent = effectiveTitle;
      // Il primo valore cloud inizializza il display; gli annunci partono solo
      // quando cambia davvero il brano, senza ripetersi ai successivi refresh.
      if (initialize) {
        this.lastCloudNextCoreo = effectiveTitle;
        if (announce) {
          if (effectiveTitle === '--') {
            this.hideNextCoreoAnnouncement();
          } else {
            this.showNextCoreoAnnouncement(effectiveTitle, `cloud:${effectiveTitle}`);
          }
        }
      } else if (this.lastCloudNextCoreo === null) {
        this.lastCloudNextCoreo = effectiveTitle;
        if (announce && effectiveTitle !== '--') {
          this.showNextCoreoAnnouncement(effectiveTitle, `cloud:${effectiveTitle}`);
        } else if (effectiveTitle === '--') {
          this.hideNextCoreoAnnouncement();
        }
      } else if (effectiveTitle !== this.lastCloudNextCoreo) {
        this.lastCloudNextCoreo = effectiveTitle;
        if (effectiveTitle === '--') {
          this.hideNextCoreoAnnouncement();
        } else {
          this.showNextCoreoAnnouncement(effectiveTitle, `cloud:${effectiveTitle}`);
        }
      }
      return;
    }

    const storedSelection = Storage.get(this.nextCoreoSelectionStorageKey, null);
    const resolvedTitle = this.resolveStoredNextCoreoTitle(storedSelection);
    if (!resolvedTitle) {
      this.hideNextCoreoAnnouncement();
      target.textContent = '--';
      return;
    }

    target.textContent = resolvedTitle;
    const selectionId = storedSelection.timestamp || storedSelection.id;
    if (initialize) this.lastNextCoreoAnnouncementId = String(selectionId);
    if (announce) this.showNextCoreoAnnouncement(resolvedTitle, selectionId);
  }

  async loadDisplayCsvData() {
    const now = Date.now();
    if (now - this.lastDisplayCsvLoadAt < 30000) {
      return this.lastDisplayCsvLoadResult;
    }
    this.lastDisplayCsvLoadAt = now;

    const candidates = [
      '/display.csv',
      '/public/display.csv',
      '../../display.csv',
      '../display.csv',
      `${window.location.origin}/display.csv`,
      `${window.location.origin}/public/display.csv`
    ];

    for (const baseUrl of candidates) {
      try {
        const response = await fetch(`${baseUrl}?t=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) continue;
        const text = (await response.text()).replace(/^\uFEFF/, '').trim();
        if (!text) continue;

        const lines = text.split(/\r?\n/);
        if (lines.length >= 3) {
          const metaLine = lines[1] || '';
          const dataMatch = metaLine.match(/Data:\s*([0-9]{1,2}[\/\-][0-9]{1,2}[\/\-][0-9]{2,4})/i);
          if (dataMatch) {
            const [day, month, rawYear] = dataMatch[1].split(/[\/\-]/).map(Number);
            const year = rawYear < 100 ? 2000 + rawYear : rawYear;
            const csvDate = new Date(year, month - 1, day, 12, 0, 0);
            const ageMs = now - csvDate.getTime();
            if (!Number.isFinite(csvDate.getTime()) || ageMs > 48 * 60 * 60 * 1000 || ageMs < -24 * 60 * 60 * 1000) {
              logger.warn('CSV Display ignorato: data non aggiornata', { date: dataMatch[1] });
              this.lastDisplayCsvLoadResult = null;
              return null;
            }
          }

          if (dataMatch && (!this.serata.data || this.serata.data === '--')) {
            this.serata.data = dataMatch[1];
          }
          if (dataMatch) {
            this.displayCsvDate = dataMatch[1];
          }

          const items = [];
          for (let i = 3; i < lines.length; i++) {
            const line = lines[i].trim();
            if (!line) continue;
            const cols = line.split(',').map((c) => c.replace(/^"+|"+$/g, '').trim());
            if (cols.length < 3) continue;
            const id = cols[1] || '';
            const titolo = cols[2] || '';
            const flag = !window.isVideoOnlyBrano?.(titolo) && String(cols[0] || '').toUpperCase().startsWith('X') ? 'X' : '';
            const brano = cols[3] || '';
            const autore = cols[4] || '';
            const coreografo = cols[5] || '';

            if (titolo) {
              items.push({
                flag,
                id,
                titolo,
                brano,
                autore,
                coreografo,
                richieste: '1'
              });
            }
          }

          if (items.length > 0) {
            this.lastDisplayCsvLoadResult = items;
            return this.lastDisplayCsvLoadResult;
          }
        }
      } catch (err) {
        logger.debug('loadDisplayCsvData candidate failed', { baseUrl, message: err?.message || err });
      }
    }
    return null;
  }

  async reloadDisplayCsvIfNoSerata() {
    const currentSerata = typeof dataLoader !== 'undefined' && dataLoader.getCurrentSerata
      ? dataLoader.getCurrentSerata()
      : null;
    if (!currentSerata || !Array.isArray(currentSerata.brani) || currentSerata.brani.length === 0) {
      const csvDisplay = await this.loadDisplayCsvData();
      if (Array.isArray(csvDisplay) && csvDisplay.length > 0) {
        this.displayCsvBrani = csvDisplay;
        this.refresh();
      }
    }
  }

  toggleFullscreen() {
    const elem = document.documentElement;

    if (!document.fullscreenElement) {
      if (elem.requestFullscreen) {
        try {
          const p = elem.requestFullscreen();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        } catch (error) {
          logger.debug('requestFullscreen failed', error?.message || error);
        }
      }
      return;
    }

    if (document.exitFullscreen) {
      try {
        const p = document.exitFullscreen();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      } catch (error) {
        logger.debug('exitFullscreen failed', error?.message || error);
      }
    }
  }

  closeDisplayWindow() {
    this.stop();

    try {
      window.close();
    } catch (error) {
      logger.warn('window.close non disponibile', error?.message || error);
    }

    setTimeout(() => {
      if (!window.closed) {
        this.setFooterStatus('Chiusura bloccata dal browser: chiudi manualmente la scheda/finestra');
      }
    }, 200);
  }

  getDisplayPageUrl() {
    return `${window.location.origin}${window.location.pathname}${window.location.search || ''}${window.location.hash || ''}`;
  }

  setSecondaryGuardState(active, message = '') {
    const guard = document.getElementById('secondary-monitor-guard');
    const guardMessage = document.getElementById('secondary-monitor-guard-msg');
    const body = document.body;

    this.secondaryScreenGuardActive = Boolean(active);

    if (!guard || !body) {
      this.secondaryScreenGuardActive = false;
      return;
    }

    if (this.secondaryScreenGuardActive) {
      guard.hidden = false;
      body.classList.add('guard-active');
      if (guardMessage && message) {
        guardMessage.textContent = message;
      }
      return;
    }

    guard.hidden = true;
    body.classList.remove('guard-active');
  }

  async openCurrentPageOnSecondaryScreen() {
    const fallbackMessage = 'Apertura automatica non supportata da questo browser. Usa lo script PowerShell di apertura su monitor secondario.';

    if (!this.screenDetails || !Array.isArray(this.screenDetails.screens)) {
      this.setSecondaryGuardState(true, fallbackMessage);
      return;
    }

    const secondary = this.screenDetails.screens.find(screen => !screen.isPrimary);
    if (!secondary) {
      this.setSecondaryGuardState(false);
      return;
    }

    const left = Number(secondary.availLeft ?? secondary.left ?? 0);
    const top = Number(secondary.availTop ?? secondary.top ?? 0);
    const width = Number(secondary.availWidth ?? secondary.width ?? 1280);
    const height = Number(secondary.availHeight ?? secondary.height ?? 720);
    const features = `popup=yes,left=${Math.round(left)},top=${Math.round(top)},width=${Math.round(width)},height=${Math.round(height)}`;

    const popup = window.open(this.getDisplayPageUrl(), 'bordero-display-secondary', features);

    if (popup) {
      try {
        popup.focus();
      } catch (error) {
        logger.debug('Impossibile forzare focus popup', error?.message || error);
      }
      this.setSecondaryGuardState(true, 'Pagina aperta su un nuovo pannello: verifica che sia sul monitor secondario e chiudi questa finestra primaria.');
      return;
    }

    this.setSecondaryGuardState(true, 'Popup bloccato dal browser: consenti l\'apertura popup e riprova, oppure usa lo script PowerShell per il monitor secondario.');
  }

  evaluateSecondaryMonitorPlacement() {
    if (!this.screenDetails || !Array.isArray(this.screenDetails.screens)) {
      this.setSecondaryGuardState(false);
      return;
    }

    const screens = this.screenDetails.screens;
    const hasSecondary = screens.some(screen => !screen.isPrimary);

    if (!hasSecondary) {
      this.setSecondaryGuardState(false);
      return;
    }

    const current = this.screenDetails.currentScreen;
    if (current && current.isPrimary) {
      this.setSecondaryGuardState(true, 'Display rilevato sul monitor principale: per la pubblicazione spostalo sul monitor secondario.');
      return;
    }

    this.setSecondaryGuardState(false);
  }

  async setupSecondaryMonitorGuard() {
    const openButton = document.getElementById('btn-open-on-secondary');
    openButton?.addEventListener('click', () => {
      this.openCurrentPageOnSecondaryScreen();
    });

    if (typeof window.getScreenDetails !== 'function') {
      this.setSecondaryGuardState(true, 'API monitor non disponibile: apri questa pagina tramite script di posizionamento sul monitor secondario.');
      return;
    }

    try {
      this.screenDetails = await window.getScreenDetails();
      this.evaluateSecondaryMonitorPlacement();

      if (!this.screenDetailsListenerAttached) {
        this.screenDetails.addEventListener('currentscreenchange', () => this.evaluateSecondaryMonitorPlacement());
        this.screenDetails.addEventListener('screenschange', () => this.evaluateSecondaryMonitorPlacement());
        this.screenDetailsListenerAttached = true;
      }
    } catch (error) {
      this.setSecondaryGuardState(true, 'Permesso monitor negato: per obbligare il monitor secondario usa il launcher PowerShell dedicato.');
      logger.warn('Monitor API non disponibile o non autorizzata', error?.message || error);
    }
  }

  /**
   * Mostra empty state
   */
  showEmptyState(message = 'Nessun dato da visualizzare') {
    const tbody = document.getElementById('display-tbody');
    const emptyState = document.getElementById('empty-state');
    const emptyMessage = emptyState?.querySelector('p');

    tbody.innerHTML = '';
    emptyState?.classList.add('show');
    DOMUtils.show(emptyState);
    if (emptyMessage) {
      emptyMessage.textContent = message;
    }

    document.getElementById('header-dj').textContent = '--';
    document.getElementById('header-data').textContent = '--';
    document.getElementById('header-luogo').textContent = '--';
    document.getElementById('header-evento').textContent = '--';
    document.getElementById('header-completed').textContent = '0/0';

    logger.debug('Nessuna serata in corso');
  }

  clearNextCoreo() {
    const target = document.getElementById('next-coreo');
    if (target) target.textContent = '';
    this.hideNextCoreoAnnouncement();
  }

  /**
   * Stop monitor
   */
  stop() {
    this.scrollRunning = false;

    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
      this.refreshInterval = null;
    }
    if (this.catalogRefreshInterval) {
      clearInterval(this.catalogRefreshInterval);
      this.catalogRefreshInterval = null;
    }
    if (this.clockInterval) {
      clearInterval(this.clockInterval);
      this.clockInterval = null;
    }
    if (this.nextCoreoInterval) {
      clearInterval(this.nextCoreoInterval);
      this.nextCoreoInterval = null;
    }
    if (this.scrollAnimationFrame) {
      cancelAnimationFrame(this.scrollAnimationFrame);
      this.scrollAnimationFrame = null;
    }
    if (this.scrollWatchdogInterval) {
      clearInterval(this.scrollWatchdogInterval);
      this.scrollWatchdogInterval = null;
    }
  }
}

// Inizializza quando DOM è pronto
document.addEventListener('DOMContentLoaded', () => {
  window.displayMonitor = new DisplayMonitor();
});

// Cleanup al chiudere pagina
window.addEventListener('beforeunload', () => {
  if (window.displayMonitor) {
    window.displayMonitor.stop();
  }
});

logger.info('✓ Display.js caricato');
