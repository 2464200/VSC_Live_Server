/**
 * BORDERÒ - Tabella Principale Logic
 * Core functionality per la gestione brani, filtri, sort, marking
 */

const BORDERO_GENERAL_SEARCH_FIELDS = [
  'flag',
  'next_coreo',
  'id',
  'timestamp',
  'coreografia',
  'brano',
  'autore',
  'richieste',
  'info_livello',
  'course_week',
  'info_coreo_1',
  'info_coreo_2',
  'coreografo',
  'collaboratori',
  'videoclip',
  'durata',
  'nome',
  'genere',
  'studiate',
  'descrizione coreo',
  'Colonna 1',
  'Colonna 2'
];

const BORDERO_SEARCH_FIELD_LABELS = {
  flag: 'Flag',
  next_coreo: 'NEXT',
  id: 'ID',
  timestamp: 'Timestamp',
  coreografia: 'Coreografia',
  brano: 'Titolo brano',
  autore: 'Performer',
  richieste: 'Richieste',
  info_livello: 'Info Livello',
  course_week: 'Settimana',
  info_coreo_1: 'Info Coreo 1',
  info_coreo_2: 'Info Coreo 2',
  coreografo: 'Coreografo',
  collaboratori: 'Collaboratori',
  videoclip: 'VideoClip',
  durata: 'Durata',
  nome: 'Nome',
  genere: 'Genere',
  studiate: 'Studiate',
  'descrizione coreo': 'Descrizione Coreo',
  'Colonna 1': 'Colonna 1',
  'Colonna 2': 'Colonna 2'
};

class BorderoTableManager {
  constructor() {
    this.allBrani = [];
    this.filteredBrani = [];
    this.displayedBrani = [];
    this.currentSort = null;
    this.currentSortDirection = 'asc';
    this.lastHeaderSortField = null;
    this.keepExecutedAtBottom = false;
    this.currentFilters = {};
    this.currentSearch = '';
    this.searchMode = 'general';
    this.searchMode = 'general';
    this.currentPage = 1;
    this.itemsPerPage = BORDERO_CONFIG.ITEMS_PER_PAGE;
    this.lastActionTime = null;
    this.serataMetaStorageKey = 'bordero_serata_meta';
    this.locationData = [];
    this.activeFilterPicker = null;
    this.filterButtonClickTimers = new Map();
    this.sortButtonClickTimers = new Map();
    this.headerSortClickTimers = new Map();
    this.moveExecutedBottomClickTimer = null;
    this.searchButtonsResizeScheduled = false;
    this.webcamSignalPollTimer = null;
    this.webcamSignalWarningReason = '';
    this.secondaryVideoPlayerState = null;
    this.virtualDjConsolePollTimer = null;
    this.virtualDjConsolePollInProgress = false;
    this.virtualDjCompletionTracker = null;
    this.isClosingDisplayWindow = false;
    this.displayWindowManuallyClosed = false;
    this.videoClipFiles = [];
    this.videoClipCatalog = [];
    this.videoClipAvailableMap = new Map();
    this.autoRefreshIntervalMs = 60 * 1000;
    this.autoRefreshTimer = null;
    this.autoRefreshInProgress = false;
    this.displayScrollCommandStorageKey = BORDERO_CONFIG?.DISPLAY_SCROLL_COMMAND_STORAGE_KEY || 'BORDERO_DISPLAY_SCROLL_COMMAND';
    this.ledDisplayActiveStorageKey = 'bordero_led_display_active';
    this.deselectionConfirmState = null;
    this.musicMatchSelectionState = null;
    this.nextCoreoBroadcastChannel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel('bordero-next-coreo')
      : null;
    // Serata info
    this.serata = {
      dj: '',
      data: new Date().toISOString().split('T')[0],
      luogo: 'Bergamo',
      evento: '',
      regione: 'Lombardia',
      citta: 'Bergamo',
      paese: '',
    };

    this.init();
  }

  async init() {
    logger.info('BorderoTableManager initializing...');

    try {
      // Prima sincronizza da Excel solo se il file Excel è già stato selezionato, altrimenti usa il CSV locale
      await dataLoader.initialize(false);

      // Poi carica dati, mantenendo l’ordine originale e lo stato dei brani eseguiti
      const allBrani = await dataLoader.loadBrani();
      const originalBrani = allBrani.map((brano, index) => ({
        ...brano,
        originalIndex: index,
      }));

      const currentSerata = dataLoader.getCurrentSerata();
      if (currentSerata && Array.isArray(currentSerata.brani) && currentSerata.brani.length > 0) {
        const executedMap = new Map(currentSerata.brani.map(b => [String(b.id), b]));
        this.allBrani = originalBrani.map((brano) => {
          const saved = executedMap.get(String(brano.id));
          if (saved && (String(saved.flag).toUpperCase() === 'X' || saved.availability_restored === true)) {
            return {
              ...brano,
              ...(String(saved.flag).toUpperCase() === 'X' ? {
                flag: 'X',
                timestamp: saved.timestamp || brano.timestamp,
              } : {}),
              ...(saved.availability_restored === true ? { availability_restored: true } : {}),
            };
          }
          return brano;
        });
      } else {
        this.allBrani = originalBrani;
      }

      this.normalizeVideoOnlyBraniState(currentSerata);
      this.reorderBraniByOriginalIndex();

      await this.refreshVideoClipAvailability();
      this.applyVideoClipAvailabilityToBrani();

      this.filteredBrani = [...this.allBrani];
      this.restoreNextCoreoSelection();

      // Nessun sort di default: preserva l'ordine naturale con eseguiti in fondo.
      this.currentSort = null;
      this.currentSortDirection = 'asc';
      this.lastHeaderSortField = null;

      // Setup UI
      await this.syncDisplayWindowButtonState();
      this.setupEventListeners();
      this.setupCourseProgramFilter();
      this.setupSerataMeta();
      this.setupDataRefreshListeners();
      this.setupAutoRefresh();
      this.setupStorageSync();
      this.updateRemoteDisplayIndicators();
      this.setupLedDisplayMonitorSync();
      this.updateSearchPlaceholder();
      this.equalizeSearchActionButtons();
      this.setupWebcamSignalBox();
      this.renderTable();

      logger.info(`✓ Inizializzato con ${this.allBrani.length} brani`);
      Toast.success(`Caricati ${this.allBrani.length} brani`);
    } catch (error) {
      logger.error('Errore inizializzazione', error);
      Toast.error('Errore caricamento tabella: ' + error.message);
    }
  }

  setupCourseProgramFilter() {
    const store = window.choreoProgramStore;
    const level = document.getElementById('course-board-level');
    const week = document.getElementById('course-board-week');
    const course = document.getElementById('course-board-course');
    const archiveSelect = document.getElementById('course-board-archive');
    if (!store || !level || !week || !course || this.courseProgramFilterReady) return;
    this.courseProgramFilterReady = true;
    week.replaceChildren(...Array.from({ length: 53 }, (_, index) =>
      new Option(index === 52 ? '53 · Tutte le settimane' : String(index + 1), String(index + 1))));
    this.courseSelection = Storage.get(BORDERO_CONFIG.CACHE_KEY_CHOREO_LEVEL_SELECTION, null);
    const updateSelection = () => {
      const selectedWeek = Number(week.value);
      if (!Number.isInteger(selectedWeek) || selectedWeek < 1 || selectedWeek > 53) {
        week.reportValidity();
        return;
      }
      this.courseSelection = { seasonId: store.getState().activeSeason, archiveId: 'external', level: level.value, course: course.value, week: selectedWeek };
      Storage.set(BORDERO_CONFIG.CACHE_KEY_CHOREO_LEVEL_SELECTION, this.courseSelection);
      this.refreshCourseProgramFilter();
    };
    level.addEventListener('change', updateSelection);
    course.addEventListener('change', updateSelection);
    week.addEventListener('change', updateSelection);
    if (archiveSelect && window.courseArchives) {
      archiveSelect.value = window.courseArchives.getActive();
      archiveSelect.addEventListener('change', () => {
        window.courseArchives.setActive(archiveSelect.value);
        this.refreshCourseProgramFilter();
      });
      window.addEventListener('bordero:course-archive-changed', () => this.refreshCourseProgramFilter());
      window.addEventListener('bordero:course-archive-updated', () => this.refreshCourseProgramFilter());
    }
    window.addEventListener('bordero:choreo-program-updated', () => this.refreshCourseProgramFilter());
    window.addEventListener('bordero:temporary-course-resolution', () => this.renderTable());
    this.refreshCourseProgramFilter();
    store.load({ force: true }).then(() => this.refreshCourseProgramFilter());
    store.startPolling();
  }

  refreshCourseProgramFilter() {
    const state = window.choreoProgramStore?.getState();
    const archive = 'external';
    const archiveSelect = document.getElementById('course-board-archive');
    if (archiveSelect) archiveSelect.value = archive;
    const level = document.getElementById('course-board-level');
    const course = document.getElementById('course-board-course');
    const week = document.getElementById('course-board-week');
    if (!state || !level || !week || !course) return;
    const season = state.seasons[state.activeSeason];
    if (!this.courseSelection || this.courseSelection.seasonId !== state.activeSeason) {
      this.courseSelection = { seasonId: state.activeSeason, archiveId: archive, level: '', course: '', week: 53 };
    }
    if (this.courseSelection.archiveId !== archive) {
      this.courseSelection.archiveId = archive;
      this.courseSelection.level = '';
      this.courseSelection.course = '';
    }
    const isExternal = true;
    const currentRecords = isExternal ? window.courseArchives?.getRecords(archive, state) || [] : [];
    level.replaceChildren(new Option('Tutto il catalogo', ''));
    const levelOptions = isExternal
      ? [...new Set([
          ...BORDERO_CONFIG.LIVELLI,
          ...currentRecords.filter((record) => this.isTeachingCourseActivity(record)).map((record) => this.normalizeCourseLevel(record.level)).filter(Boolean)
        ])]
      : BORDERO_CONFIG.LIVELLI;
    levelOptions.forEach((value) => level.add(new Option(value, value)));
    level.value = this.courseSelection.level || '';
    this.courseSelection.level = level.value;
    const normalizeSeason = (value) => String(value || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
    const activeSeason = normalizeSeason(season?.label || state.activeSeason);
    const archiveSeasons = [...new Set(currentRecords.map((record) => String(record.season || '').trim()).filter(Boolean))];
    const rememberedArchiveSeason = this.courseSelection.archiveSeason;
    const archiveSeason = isExternal
      ? archiveSeasons.find((value) => normalizeSeason(value) === activeSeason)
        || archiveSeasons.find((value) => normalizeSeason(value) === normalizeSeason(rememberedArchiveSeason))
        || archiveSeasons.sort((a, b) => Number((b.match(/\d{4}/) || [0])[0]) - Number((a.match(/\d{4}/) || [0])[0]))[0]
        || ''
      : '';
    if (isExternal) this.courseSelection.archiveSeason = archiveSeason;
    const selectedSeason = normalizeSeason(archiveSeason);
    const courseNames = [...new Set(currentRecords.filter((record) => this.isTeachingCourseActivity(record) && record.course && this.normalizeCourseLevel(record.level) === level.value && normalizeSeason(record.season) === selectedSeason).map((record) => String(record.course).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
    course.replaceChildren(new Option('Seleziona corso / sede', ''));
    courseNames.forEach((value) => course.add(new Option(value, value)));
    if (this.courseSelection.course && !courseNames.includes(this.courseSelection.course)) this.courseSelection.course = '';
    if (isExternal && !this.courseSelection.course && courseNames.length === 1) this.courseSelection.course = courseNames[0];
    course.value = this.courseSelection.course || '';
    course.disabled = !isExternal || !level.value || courseNames.length === 0;
    week.value = Number.isInteger(this.courseSelection.week) && this.courseSelection.week >= 1 && this.courseSelection.week <= 53 ? this.courseSelection.week : 53;
    this.courseSelection.week = Number(week.value);
    level.disabled = false;
    week.disabled = !archiveSeason || (level.value && courseNames.length > 1 && !course.value);
    document.getElementById('course-board-season').textContent = isExternal
      ? archiveSeason ? `· ${archiveSeason} · archivio ${archive}` : '· Nessuna stagione acquisita'
      : season ? `· ${season.label || season.id}` : '· Nessuna stagione attiva';
    const ids = this.courseProgramTrackIds();
    const externalRecords = window.courseArchives?.getRecords(archive, state) || [];
    document.getElementById('course-board-status').textContent = !externalRecords.length
      ? 'L’archivio VSC_REGISTRO non contiene dati acquisiti.'
      : isExternal && level.value && courseNames.length > 1 && !course.value ? 'Seleziona il corso / la sede per distinguere le settimane.'
      : isExternal && !level.value ? `Archivio ${archiveSeason}: le settimane sono visibili nella colonna SETTIMANA; seleziona un livello o corso per restringere il contesto.`
      : ids ? `${ids.size} coreografie per ${level.value}, ${course.value || 'tutti i corsi'}, fino alla settimana ${week.value}. Gli altri filtri e la ricerca si applicano a questo elenco.`
        : 'Seleziona un livello per mostrare le coreografie insegnate fino alla settimana scelta.';
    Storage.set(BORDERO_CONFIG.CACHE_KEY_CHOREO_LEVEL_SELECTION, this.courseSelection);
    this.applyFilters();
  }

  courseProgramTrackIds() {
    if (!this.courseSelection?.level) return null;
    const state = window.choreoProgramStore?.getState();
    if (window.courseArchives && window.courseArchives.getActive() !== 'manual') {
      const archive = window.courseArchives.getActive();
      const records = window.courseArchives.getRecords(archive, state);
      const activeSeason = state?.seasons?.[state.activeSeason];
      const expectedSeason = String(this.courseSelection.archiveSeason || activeSeason?.label || state?.activeSeason || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
      const normalizeTitle = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('it');
      const courses = new Set(records.filter((record) => this.isTeachingCourseActivity(record) && record.course && this.normalizeCourseLevel(record.level) === this.courseSelection.level && String(record.season || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-') === expectedSeason).map((record) => String(record.course).trim()));
      if (!this.courseSelection.course && courses.size > 1) return new Set();
      const ids = new Set();
      records.filter((record) => {
        const recordSeason = String(record.season || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
        return Boolean(this.isTeachingCourseActivity(record) && record.course && this.normalizeCourseLevel(record.level) === this.courseSelection.level && expectedSeason && recordSeason === expectedSeason && (!this.courseSelection.course || String(record.course).trim() === this.courseSelection.course)) && Number(record.week) <= this.courseSelection.week;
      }).forEach((record) => {
        if (record.branoId) { ids.add(String(record.branoId)); return; }
        const title = normalizeTitle(record.title);
        const matches = (this.allBrani || []).filter((brano) => normalizeTitle(brano.titolo || brano.coreografia || brano.brano) === title);
        if (title && matches.length === 1) ids.add(String(matches[0].id));
      });
      return ids;
    }
    const season = state?.seasons[state.activeSeason];
    if (!season) return null;
    return new Set(season.records
      .filter((record) => record.level === this.courseSelection.level && Number(record.week) <= this.courseSelection.week)
      .map((record) => String(record.branoId)));
  }

  normalizeCourseLevel(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLocaleUpperCase('it')
      .replace(/^CORSO\s+/, '');
  }

  isTeachingCourseActivity(record) {
    const activity = String(record.activity || record.raw?.activity || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLocaleUpperCase('it');
    return !activity || activity === 'COREOGRAFIA SPIEGATA' || activity === 'COREOGRAFIA JOLLY';
  }

  applyCourseWeeksToBrani() {
    const state = window.choreoProgramStore?.getState();
    const archive = window.courseArchives?.getActive() || 'manual';
    if (archive !== 'manual') {
      const records = window.courseArchives.getRecords(archive, state).filter((record) => this.isTeachingCourseActivity(record));
      const season = state?.seasons?.[state.activeSeason];
      const expectedSeason = String(this.courseSelection?.archiveSeason || season?.label || state?.activeSeason || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
      const level = this.courseSelection?.level || '';
      const byId = new Map();
      const byTitle = new Map();
      const normalizeTitle = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('it');
      const catalogTitleCounts = new Map();
      for (const item of this.allBrani || []) {
        const catalogTitle = normalizeTitle(item.titolo || item.coreografia || item.brano);
        if (catalogTitle) catalogTitleCounts.set(catalogTitle, (catalogTitleCounts.get(catalogTitle) || 0) + 1);
      }
      for (const record of records) {
        const id = String(record.branoId || '').trim();
        if (id) {
          if (!byId.has(id)) byId.set(id, []);
          byId.get(id).push(record);
        } else {
          const recordTitle = normalizeTitle(record.title);
          if (!recordTitle) continue;
          if (!byTitle.has(recordTitle)) byTitle.set(recordTitle, []);
          byTitle.get(recordTitle).push(record);
        }
      }
      for (const brano of new Set([...(this.allBrani || []), ...(this.filteredBrani || [])])) {
        const catalogTitle = normalizeTitle(brano.titolo || brano.coreografia || brano.brano);
        const titleCandidates = byTitle.get(catalogTitle) || [];
        const idMatches = byId.get(String(brano.id)) || [];
        const titleAmbiguous = !idMatches.length && titleCandidates.length > 0 && (catalogTitleCounts.get(catalogTitle) || 0) > 1;
        const matches = idMatches.length ? idMatches : (titleAmbiguous ? [] : titleCandidates);
        const contextual = matches.filter((r) => {
          const gotSeason = String(r.season || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
          return Boolean(expectedSeason && gotSeason === expectedSeason && r.course && (!level || this.normalizeCourseLevel(r.level) === level) && (!this.courseSelection?.course || String(r.course).trim() === this.courseSelection.course));
        });
        const matchingCourses = new Set(matches.filter((r) => this.normalizeCourseLevel(r.level) === level && String(r.season || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-') === expectedSeason && r.course).map((r) => String(r.course).trim()));
        const courseAmbiguous = Boolean(level && !this.courseSelection?.course && matchingCourses.size > 1);
        const selectedCourse = this.courseSelection?.course || '';
        const possibleContext = (titleAmbiguous ? titleCandidates : matches).filter((r) => {
          const recordSeason = String(r.season || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
          const recordLevel = this.normalizeCourseLevel(r.level);
          const recordCourse = String(r.course || '').trim();
          return (!r.season || recordSeason === expectedSeason)
            && (!level || !recordLevel || recordLevel === level)
            && (!selectedCourse || !recordCourse || recordCourse === selectedCourse);
        });
        const missingContext = possibleContext.some((r) => !r.season || !r.course || !r.level);
        const weeks = courseAmbiguous ? [] : [...new Set(contextual.map((r) => Number(r.week)).filter((v) => Number.isInteger(v) && v >= 1 && v <= 53))].sort((a, b) => a - b);
        brano.course_weeks = weeks;
        brano.course_week = weeks.join(', ');
        brano.course_week_details = weeks.length
          ? `${archive === 'external' ? 'Archivio esterno' : 'Archivio unificato'} · ${level || 'tutti i livelli'}: ${contextual.map((r) => `${r.course || 'corso non specificato'} · ${r.level || 'livello mancante'} · settimana ${r.week}${r.season ? ` · ${r.season}` : ' · periodo mancante'}`).join('; ')}`
          : matches.length && !level ? 'Seleziona il livello del corso per risolvere il contesto dell’archivio.'
          : courseAmbiguous ? 'La coreografia risulta in più corsi o sedi: seleziona corso / sede per vedere le settimane.'
          : titleAmbiguous ? 'Titolo presente più volte nel catalogo: nessuna settimana assegnata senza associazione manuale.'
          : matches.length && missingContext ? 'Dati presenti ma incompleti: manca corso, livello o periodo.'
            : matches.length ? 'Coreografia presente in altri periodi o contesti, ma non in quello selezionato.'
              : records.length ? 'Coreografia non trovata nell’archivio e nel periodo selezionati.' : 'Archivio non acquisito o non disponibile.';
        if (matches.length && missingContext && weeks.length) {
          brano.course_week_details += ' · Altri record compatibili hanno dati incompleti: settimana non attribuibile con certezza.';
        }
        if (weeks.length && contextual.some((r) => !r.branoId)) brano.course_week_details = `Corrispondenza per titolo univoco · ${brano.course_week_details}`;
        if (titleAmbiguous || courseAmbiguous || (matches.length && missingContext)) {
          const possibleWeeks = [...new Set(possibleContext.map((r) => Number(r.week))
            .filter((week) => Number.isInteger(week) && week >= 1 && week <= 53))].sort((a, b) => a - b);
          const reasons = [
            titleAmbiguous ? 'Titolo presente più volte nel catalogo: associazione all’ID non confermata.' : '',
            courseAmbiguous ? 'Più corsi o sedi: seleziona corso / sede per distinguere le settimane.' : '',
            missingContext ? 'Dati incompleti: stagione, corso o livello mancanti.' : ''
          ].filter(Boolean);
          const details = possibleContext.map((r) =>
            `${r.course || 'corso mancante'} · ${r.level || 'livello mancante'} · settimana ${r.week} · ${r.season || 'stagione mancante'}`);
          brano.course_week = possibleWeeks.length ? `${possibleWeeks.join(', ')} ⚠` : '?';
          brano.course_week_details = [
            'Settimane possibili, non tutte attribuibili con certezza.',
            ...reasons,
            ...details
          ].join(' ');
        }
      }
      return;
    }
    const season = state?.seasons[state.activeSeason];
    const selectedLevel = this.courseSelection?.level || '';
    const assignments = new Map();
    for (const record of season?.records || []) {
      const week = Number(record.week);
      if (!Number.isInteger(week) || week < 1 || week > 53 || (selectedLevel && record.level !== selectedLevel)) continue;
      const id = String(record.branoId);
      if (!assignments.has(id)) assignments.set(id, []);
      assignments.get(id).push({ week, level: String(record.level || '') });
    }
    for (const brano of new Set([...(this.allBrani || []), ...(this.filteredBrani || [])])) {
      const lessons = assignments.get(String(brano.id)) || [];
      brano.course_weeks = [...new Set(lessons.map((lesson) => lesson.week))].sort((a, b) => a - b);
      brano.course_week = brano.course_weeks.join(', ');
      brano.course_week_details = lessons.length
        ? `${season.label || season.id}: ${lessons.map((lesson) => `${lesson.level} · settimana ${lesson.week}`).join('; ')}`
        : 'Coreografia non prevista nel programma della stagione attiva';
    }
  }

  restoreNextCoreoSelection() {
    const stored = Storage.get('bordero_next_coreo_selection', null);
    if (!stored || typeof stored !== 'object') return;

    const targetId = String(stored.id || '').trim();
    if (!targetId) return;

    const selectedBrano = this.allBrani.find((item) => this.nextCoreoIdsMatch(item.id, targetId));
    if (
      this.isVideoOnlyBrano(selectedBrano) ||
      window.isVideoOnlyBrano?.(stored.title || stored.nextValue) ||
      this.isExecutedBrano(selectedBrano)
    ) {
      Storage.remove('bordero_next_coreo_selection');
      this.allBrani.forEach((item) => { item.next_selected = false; });
      this.filteredBrani.forEach((item) => { item.next_selected = false; });
      return;
    }

    this.allBrani.forEach((item) => {
      item.next_selected = this.nextCoreoIdsMatch(item.id, targetId);
    });
    this.filteredBrani.forEach((item) => {
      item.next_selected = this.nextCoreoIdsMatch(item.id, targetId);
    });
  }

  isVideoOnlyBrano(brano) {
    return Boolean(brano && window.isVideoOnlyBrano?.(brano));
  }

  normalizeVideoOnlyBraniState(currentSerata = null) {
    let changed = false;

    this.allBrani.forEach((brano) => {
      if (!this.isVideoOnlyBrano(brano)) return;

      if (
        String(brano.flag || '').toUpperCase() === 'X' ||
        brano.eseguito === true ||
        String(brano.eseguito || '').toUpperCase() === 'X' ||
        brano.executed === true ||
        String(brano.executed || '').toUpperCase() === 'X' ||
        brano.timestamp ||
        brano.next_selected
      ) {
        changed = true;
      }

      brano.flag = '';
      brano.eseguito = false;
      brano.executed = false;
      brano.timestamp = '';
      brano.next_selected = false;
    });

    if (!changed) return;

    Storage.set('BORDERO_BRANI_DATA', this.allBrani);
    Storage.set(BORDERO_CONFIG.CACHE_KEY_BRANI, this.allBrani);
    if (currentSerata && Array.isArray(currentSerata.brani)) {
      dataLoader.saveCurrentSerata(currentSerata.metadata || {}, this.allBrani);
    }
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

  getFirstNonEmptyNextCoreoValue(...candidates) {
    for (const candidate of candidates) {
      if (candidate === null || candidate === undefined) continue;
      const text = String(candidate).trim();
      if (text) return text;
    }
    return '';
  }

  getNextCoreoLabelForBrano(brano) {
    if (!brano || typeof brano !== 'object') return '';

    return this.getFirstNonEmptyNextCoreoValue(
      brano.titolo,
      brano.coreografia,
      brano.next_coreo,
      brano.nextCoreo,
      brano['next coreo'],
      brano.brano
    );
  }

  getStoredSerataMeta() {
    const stored = Storage.get(this.serataMetaStorageKey, null);
    if (stored && typeof stored === 'object') {
      return {
        dj: stored.dj || '',
        data: stored.data || '',
        luogo: stored.luogo || '',
        evento: stored.evento || '',
        regione: stored.regione || '',
        citta: stored.citta || '',
        paese: stored.paese || '',
      };
    }

    return {
      dj: Storage.get('bordero_selected_dj', ''),
      data: Storage.get('bordero_serata_data', ''),
      luogo: Storage.get('bordero_selected_luogo', ''),
      evento: Storage.get('bordero_serata_evento', ''),
      regione: Storage.get('bordero_selected_regione', ''),
      citta: Storage.get('bordero_selected_citta', ''),
      paese: Storage.get('bordero_selected_paese', ''),
    };
  }

  getLocationDisplayValue() {
    if (this.serata.paese) return this.serata.paese;
    if (this.serata.citta) return this.serata.citta;
    if (this.serata.regione) return this.serata.regione;
    return 'Bergamo';
  }

  persistSerataMeta() {
    this.serata.luogo = this.getLocationDisplayValue();
    Storage.set(this.serataMetaStorageKey, { ...this.serata });

    if (this.serata.dj) {
      Storage.set('bordero_selected_dj', this.serata.dj);
    } else {
      Storage.remove('bordero_selected_dj');
    }

    if (this.serata.data) {
      Storage.set('bordero_serata_data', this.serata.data);
    } else {
      Storage.remove('bordero_serata_data');
    }

    if (this.serata.regione) {
      Storage.set('bordero_selected_regione', this.serata.regione);
    } else {
      Storage.remove('bordero_selected_regione');
    }

    if (this.serata.citta) {
      Storage.set('bordero_selected_citta', this.serata.citta);
    } else {
      Storage.remove('bordero_selected_citta');
    }

    if (this.serata.paese) {
      Storage.set('bordero_selected_paese', this.serata.paese);
    } else {
      Storage.remove('bordero_selected_paese');
    }

    if (this.serata.luogo) {
      Storage.set('bordero_selected_luogo', this.serata.luogo);
    } else {
      Storage.remove('bordero_selected_luogo');
    }

    if (this.serata.evento) {
      Storage.set('bordero_serata_evento', this.serata.evento);
    } else {
      Storage.remove('bordero_serata_evento');
    }

    if (Array.isArray(this.allBrani) && this.allBrani.length > 0) {
      dataLoader.saveCurrentSerata(this.serata, this.allBrani);
    }
  }

  clearPersistedSerataMeta() {
    Storage.remove(this.serataMetaStorageKey);
    Storage.remove('bordero_selected_dj');
    Storage.remove('bordero_selected_luogo');
    Storage.remove('bordero_selected_regione');
    Storage.remove('bordero_selected_citta');
    Storage.remove('bordero_selected_paese');
    Storage.remove('bordero_serata_data');
    Storage.remove('bordero_serata_evento');
  }

  resetSerataMetaFields() {
    const persistentMeta = {
      dj: this.serata.dj || '',
      luogo: this.serata.luogo || this.getLocationDisplayValue(),
      evento: this.serata.evento || '',
      regione: this.serata.regione || '',
      citta: this.serata.citta || '',
      paese: this.serata.paese || '',
    };

    this.serata = {
      ...persistentMeta,
      data: new Date().toISOString().split('T')[0],
    };

    const dataInput = document.getElementById('data-serata');
    if (dataInput) {
      dataInput.value = this.serata.data;
    }

    const eventoInput = document.getElementById('evento-text');
    if (eventoInput) {
      eventoInput.value = this.serata.evento;
    }

    const djSelect = document.getElementById('dj-select');
    if (djSelect) {
      djSelect.value = this.serata.dj;
    }

    const locationButton = document.getElementById('luogo-picker-button');
    if (locationButton) {
      locationButton.textContent = this.serata.luogo;
    }

    this.persistSerataMeta();
  }

  /**
   * Setup serata metadata (D2:D5)
   */
  setupSerataMeta() {
    const storedMeta = this.getStoredSerataMeta();
    this.serata = {
      dj: storedMeta.dj || '',
      data: storedMeta.data || new Date().toISOString().split('T')[0],
      luogo: storedMeta.luogo || this.getLocationDisplayValue(),
      evento: storedMeta.evento || '',
      regione: storedMeta.regione || 'Lombardia',
      citta: storedMeta.citta || 'Bergamo',
      paese: storedMeta.paese || '',
    };

    const dataInput = document.getElementById('data-serata');
    if (dataInput) {
      dataInput.value = this.serata.data;
    }

    // DJ dropdown da dBase
    this.populateDJSelect();

    // Data
    dataInput?.addEventListener('change', (e) => {
      this.serata.data = e.target.value;
      this.persistSerataMeta();
      logger.debug('Data serata:', this.serata.data);
    });

    // Luogo: scelta a cascata
    this.setupLocationPicker();

    const eventoInput = document.getElementById('evento-text');
    if (eventoInput) {
      eventoInput.value = this.serata.evento || '';
    }

    // Evento libero
    document.getElementById('evento-text')?.addEventListener('input', (e) => {
      this.serata.evento = e.target.value;
      this.persistSerataMeta();
      logger.debug('Evento:', this.serata.evento);
    });

    document.getElementById('luogo-picker-button')?.addEventListener('click', () => this.openLocationPicker());
    document.getElementById('luogo-picker-close')?.addEventListener('click', () => this.closeLocationPicker());
    document.getElementById('luogo-picker-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'luogo-picker-modal') {
        this.closeLocationPicker();
      }
    });

    document.getElementById('luogo-regione-select')?.addEventListener('change', (e) => {
      this.updateLocationSelection('regione', e.target.value);
    });

    document.getElementById('luogo-citta-select')?.addEventListener('change', (e) => {
      this.updateLocationSelection('citta', e.target.value);
    });

    document.getElementById('luogo-paese-select')?.addEventListener('change', (e) => {
      this.updateLocationSelection('paese', e.target.value);
    });

    document.getElementById('luogo-picker-confirm')?.addEventListener('click', () => {
      const fallbackLocation = this.serata.paese || this.serata.citta || this.serata.regione || 'Bergamo';
      this.serata.paese = fallbackLocation;

      const confirmButton = document.getElementById('luogo-picker-confirm');
      if (confirmButton) {
        confirmButton.classList.add('confirmed');
      }
      this.persistSerataMeta();
      this.updateLocationPickerSelection();
      this.closeLocationPicker();

      window.setTimeout(() => {
        this.closeLocationPicker();
        const modal = document.getElementById('luogo-picker-modal');
        if (modal) {
          modal.hidden = true;
          modal.style.display = 'none';
        }
      }, 200);
    });

    window.setTimeout(() => {
      this.closeLocationPicker();
    }, 0);
    this.updateLocationPickerSelection();
  }

  /**
   * Popola il select dei DJ
   */
  async populateDJSelect() {
    const djSelect = document.getElementById('dj-select');
    
    try {
      const dj = await dataLoader.loadDJ();
      djSelect.innerHTML = '<option value="">-- Seleziona DJ --</option>';
      
      dj.forEach(item => {
        const nome = item.nome || item.name || '';
        if (!nome) return;

        const option = document.createElement('option');
        option.value = nome;
        option.textContent = nome;
        djSelect.appendChild(option);
      });

      const savedDj = this.serata.dj || '';
      if (savedDj) {
        djSelect.value = savedDj;
      }

      if (!djSelect.dataset.boundChange) {
        djSelect.addEventListener('change', (e) => {
          const value = e.target.value.trim();
          this.serata.dj = value;
          this.persistSerataMeta();
          logger.debug('DJ selezionato:', this.serata.dj);
        });
        djSelect.dataset.boundChange = 'true';
      }

      logger.debug(`DJ select popolato con ${dj.length} opzioni`);
    } catch (error) {
      logger.error('Errore popolo DJ', error);
    }
  }

  async setupLocationPicker() {
    const regionSelect = document.getElementById('luogo-regione-select');
    const citySelect = document.getElementById('luogo-citta-select');
    const countrySelect = document.getElementById('luogo-paese-select');

    if (!regionSelect || !citySelect || !countrySelect) return;

    try {
      const comuni = await dataLoader.loadComuni();
      this.locationData = Array.isArray(comuni) ? comuni : [];

      const regions = [...new Set(this.locationData.map(item => item.regione).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, 'it'));

      regionSelect.innerHTML = '<option value="">-- Seleziona Regione --</option>' + regions.map(region => `<option value="${region}">${region}</option>`).join('');

      if (this.serata.regione) {
        regionSelect.value = this.serata.regione;
      } else {
        regionSelect.value = 'Lombardia';
        this.serata.regione = 'Lombardia';
      }

      this.renderLocationCascades();
      this.updateLocationPickerSelection();
      logger.debug(`Location picker popolato con ${this.locationData.length} comuni`);
    } catch (error) {
      logger.error('Errore popolo location picker', error);
    }
  }

  renderLocationCascades() {
    const regionSelect = document.getElementById('luogo-regione-select');
    const citySelect = document.getElementById('luogo-citta-select');
    const countrySelect = document.getElementById('luogo-paese-select');

    if (!regionSelect || !citySelect || !countrySelect) return;

    const availableRegions = [...new Set(this.locationData.map(item => item.regione).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'it'));

    const fallbackRegion = availableRegions.includes('Lombardia') ? 'Lombardia' : (availableRegions[0] || '');
    const selectedRegion = (this.serata.regione && availableRegions.includes(this.serata.regione))
      ? this.serata.regione
      : fallbackRegion;

    this.serata.regione = selectedRegion;
    regionSelect.innerHTML = '<option value="">-- Seleziona Regione --</option>' + availableRegions.map(region => `<option value="${region}">${region}</option>`).join('');
    regionSelect.value = selectedRegion || '';

    const cityOptions = [...new Set(this.locationData
      .filter(item => !selectedRegion || item.regione === selectedRegion)
      .map(item => item.citta)
      .filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'it'));

    const fallbackCity = cityOptions.includes('Bergamo') ? 'Bergamo' : (cityOptions[0] || '');
    const selectedCity = (this.serata.citta && cityOptions.includes(this.serata.citta))
      ? this.serata.citta
      : fallbackCity;

    citySelect.innerHTML = '<option value="">-- Seleziona Città --</option>' + cityOptions.map(city => `<option value="${city}">${city}</option>`).join('');
    citySelect.disabled = !selectedRegion;
    citySelect.value = selectedCity || '';
    this.serata.citta = selectedCity || '';

    const countryOptions = [...new Set(this.locationData
      .filter(item => (!selectedRegion || item.regione === selectedRegion) && (!selectedCity || item.citta === selectedCity))
      .map(item => item.nome)
      .filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'it'));

    const fallbackCountry = countryOptions[0] || '';
    const selectedCountry = (this.serata.paese && countryOptions.includes(this.serata.paese))
      ? this.serata.paese
      : fallbackCountry;

    countrySelect.innerHTML = '<option value="">-- Seleziona Paese --</option>' + countryOptions.map(paese => `<option value="${paese}">${paese}</option>`).join('');
    countrySelect.disabled = !selectedCity;
    countrySelect.value = selectedCountry || '';
    this.serata.paese = selectedCountry || '';

    this.updateLocationPickerSelection();
  }

  updateLocationSelection(field, value) {
    const trimmedValue = String(value || '').trim();
    const confirmButton = document.getElementById('luogo-picker-confirm');

    if (confirmButton) {
      confirmButton.classList.remove('confirmed');
    }

    if (field === 'regione') {
      this.serata.regione = trimmedValue;
      this.serata.citta = '';
      this.serata.paese = '';
    } else if (field === 'citta') {
      this.serata.citta = trimmedValue;
      this.serata.paese = '';
    } else if (field === 'paese') {
      this.serata.paese = trimmedValue;
    }

    this.persistSerataMeta();
    this.renderLocationCascades();
    this.updateLocationPickerSelection();

    if (field === 'paese') {
      this.updateLocationPickerSelection();
    }
  }

  updateLocationPickerSelection() {
    const button = document.getElementById('luogo-picker-button');
    const locationText = this.getLocationDisplayValue();

    if (button) {
      button.textContent = locationText;
    }
  }

  openLocationPicker() {
    const modal = document.getElementById('luogo-picker-modal');
    const button = document.getElementById('luogo-picker-button');
    const confirmButton = document.getElementById('luogo-picker-confirm');
    if (modal) {
      modal.hidden = false;
      modal.style.display = 'flex';
      modal.setAttribute('aria-hidden', 'false');
    }
    if (button) {
      button.setAttribute('aria-expanded', 'true');
    }
    if (confirmButton) {
      confirmButton.classList.remove('confirmed');
    }

    this.renderLocationCascades();
    this.setupLocationPicker().catch(() => {});
  }

  closeLocationPicker() {
    const modal = document.getElementById('luogo-picker-modal');
    const button = document.getElementById('luogo-picker-button');
    if (modal) {
      modal.hidden = true;
      modal.style.display = 'none';
      modal.setAttribute('aria-hidden', 'true');
    }
    if (button) {
      button.setAttribute('aria-expanded', 'false');
    }
  }

  setupDataRefreshListeners() {
    this.quickRequestState = window.firebaseCloudClient?.latestCloudState || null;
    this.refreshQuickRequestsButton(this.quickRequestState);

    window.removeEventListener('bordero:data-updated', this.handleDataRefreshBound);
    this.handleDataRefreshBound = () => {
      this.refreshFromCurrentData({ silent: true });
    };
    window.addEventListener('bordero:data-updated', this.handleDataRefreshBound);

    window.removeEventListener('storage', this.handleStorageRefreshBound);
    this.handleStorageRefreshBound = (event) => {
      if (event.key && event.key.startsWith('BORDERO_')) {
        this.refreshFromCurrentData({ silent: true });
      }
    };
    window.addEventListener('storage', this.handleStorageRefreshBound);

    window.removeEventListener('bordero:request-state-updated', this.handleRequestStateRefreshBound);
    this.handleRequestStateRefreshBound = (event) => {
      this.refreshQuickRequestState(event.detail);
    };
    window.addEventListener('bordero:request-state-updated', this.handleRequestStateRefreshBound);

    window.removeEventListener('bordero:cloud-updated', this.handleCloudRequestRefreshBound);
    this.handleCloudRequestRefreshBound = (event) => {
      this.refreshQuickRequestState(event.detail || window.firebaseCloudClient?.latestCloudState);
    };
    window.addEventListener('bordero:cloud-updated', this.handleCloudRequestRefreshBound);
  }

  refreshQuickRequestState(state) {
    this.quickRequestState = state || null;
    this.refreshQuickRequestsButton(this.quickRequestState);
    const catalogBrani = Array.isArray(state?.catalogBrani)
      ? state.catalogBrani
      : (Array.isArray(state?.brani) ? state.brani : []);
    if (catalogBrani.length) {
      const catalogById = new Map(catalogBrani.map((brano) => [String(brano?.id ?? '').trim(), brano]));
      this.allBrani = this.allBrani.map((brano) => {
        const latest = catalogById.get(String(brano.id ?? '').trim());
        return latest && latest.richieste !== undefined
          ? { ...brano, richieste: latest.richieste }
          : brano;
      });
    }
    this.applyFilters();
  }

  refreshQuickRequestsButton(state) {
    const button = document.getElementById('btn-richieste-veloci');
    if (!button) return;

    const cloud = window.firebaseCloudClient;
    const serataKey = state && cloud?.getSerataKey?.(state.serata);
    const requests = serataKey ? state.quickRequestsBySerata?.[serataKey] : null;
    const brani = Array.isArray(state?.brani) ? state.brani : [];
    const pendingCount = Object.values(requests || {}).filter((request) => {
      if (!request || typeof request !== 'object') return false;
      const requestId = String(request.id ?? '').trim();
      const brano = brani.find((item) => String(item?.id ?? '').trim() === requestId);
      return !brano || !cloud?.isBranoExecuted?.(brano);
    }).length;
    const hasPendingRequests = pendingCount > 0;
    const pendingLabel = pendingCount === 1
      ? '1 richiesta veloce non ancora eseguita'
      : `${pendingCount} richieste veloci non ancora eseguite`;

    button.classList.toggle('quick-requests-pending-blink', hasPendingRequests);
    button.title = hasPendingRequests
      ? `${pendingLabel} · Apri Richieste Veloci`
      : 'Apri Richieste Veloci';
    button.setAttribute('aria-label', hasPendingRequests
      ? `Richieste Veloci: ${pendingLabel}`
      : 'Richieste Veloci');
  }

  setupAutoRefresh() {
    if (this.autoRefreshTimer) {
      clearInterval(this.autoRefreshTimer);
      this.autoRefreshTimer = null;
    }

    this.autoRefreshTimer = setInterval(() => {
      this.refreshFromCurrentData({ silent: true, source: 'timer' });
    }, this.autoRefreshIntervalMs);

    window.addEventListener('pagehide', () => {
      if (this.autoRefreshTimer) {
        clearInterval(this.autoRefreshTimer);
        this.autoRefreshTimer = null;
      }
    }, { once: true });
  }

  async refreshFromCurrentData(options = {}) {
    const { silent = true, source = 'runtime' } = options;

    if (this.autoRefreshInProgress) {
      logger.debug('Refresh dati saltato: aggiornamento già in corso', { source });
      return;
    }

    this.autoRefreshInProgress = true;

    try {
      const allBrani = await dataLoader.loadBrani({ silent });
      const originalBrani = allBrani.map((brano, index) => ({
        ...brano,
        originalIndex: index,
      }));

      const currentSerata = dataLoader.getCurrentSerata();
      if (currentSerata && Array.isArray(currentSerata.brani) && currentSerata.brani.length > 0) {
        const executedMap = new Map(currentSerata.brani.map(b => [String(b.id), b]));
        this.allBrani = originalBrani.map((brano) => {
          const saved = executedMap.get(String(brano.id));
          if (saved && (String(saved.flag).toUpperCase() === 'X' || saved.availability_restored === true)) {
            return {
              ...brano,
              ...(String(saved.flag).toUpperCase() === 'X' ? {
                flag: 'X',
                timestamp: saved.timestamp || brano.timestamp,
              } : {}),
              ...(saved.availability_restored === true ? { availability_restored: true } : {}),
            };
          }
          return brano;
        });
        this.reorderBraniByOriginalIndex();
      } else {
        this.allBrani = originalBrani;
      }

      await this.refreshVideoClipAvailability();
      this.applyVideoClipAvailabilityToBrani();

      this.filteredBrani = [...this.allBrani];
      this.restoreNextCoreoSelection();
      this.currentPage = 1;
      await this.populateDJSelect();
      await this.setupLocationPicker();
      this.applyFilters();
      logger.info('✓ Dati aggiornati dopo sincronizzazione', { source });
    } catch (error) {
      logger.error('Errore aggiornamento dati dopo sincronizzazione', error);
    } finally {
      this.autoRefreshInProgress = false;
    }
  }

  /**
   * Setup event listeners
   */
  setupEventListeners() {
    this.setupFilterValuePicker();
    this.setupDeselectionConfirmModal();
    this.setupMusicMatchModal();
    this.updateConsoleStatus('idle', null, 'STATO CONSOLE');
    this.setupVirtualDjConsolePolling();
    document.getElementById('bordero-page-select')?.addEventListener('change', async (event) => {
      const destination = event.currentTarget.value;
      if (!destination) return;
      const selector = event.currentTarget;
      if (window.electronAPI?.windowManager?.openPrimaryPage) {
        try {
          const path = new URL(destination, window.location.href).pathname;
          const result = await window.electronAPI.windowManager.openPrimaryPage({ path });
          if (!result?.success) throw new Error(result?.error || 'Apertura della pagina non riuscita.');
        } catch (error) {
          console.error('Errore apertura pagina sul monitor principale:', error);
          window.Toast?.error?.(error.message || 'Apertura della pagina non riuscita.');
        } finally {
          selector.value = '';
        }
        return;
      }
      window.location.assign(destination);
    });

    // Sort buttons (esclusivi)
    this.bindSortButton('btn-sort-id', 'id', 'ID');
    this.bindSortButton('btn-sort-coreografo', 'coreografo', 'COREOGRAFO');
    this.bindSortButton('btn-sort-autore', 'autore', 'PERFORMER');
    this.bindSortButton('btn-sort-richieste', 'richieste', 'RICHIESTE');
    this.setupColumnHeaderSorting();
    this.bindMoveExecutedBottomButton('btn-move-executed-bottom', 'SPOSTA IN FONDO GLI ESEGUITI');
    document.getElementById('btn-view-executed')?.addEventListener('click', () => {
      window.location.href = 'brani-eseguiti.html';
    });
    document.getElementById('btn-view-richieste')?.addEventListener('click', () => {
      window.location.href = 'elenco-richieste.html';
    });
    document.getElementById('btn-view-hidden')?.addEventListener('click', () => {
      window.location.href = 'brani-nascosti.html';
    });
    document.getElementById('btn-view-preselected')?.addEventListener('click', () => {
      window.location.href = 'dj-preselezione.html';
    });

    // Filter buttons
    this.bindFilterPopupButton('btn-filter-coreografia', 'info_livello', 'LIVELLO');
    this.bindFilterPopupButton('btn-filter-settimana', 'course_week', 'SETTIMANA');
    this.bindFilterPopupButton('btn-filter-livello', 'coreografo', 'COREOGRAFO');
    this.bindFilterPopupButton('btn-filter-altro', 'autore', 'PERFORMER');
    this.bindFilterPopupButton('btn-filter-richieste', 'richieste', 'RICHIESTE');

    // Search
    document.getElementById('search-box')?.addEventListener('input', (e) => {
      this.currentSearch = e.target.value;
      this.applyFilters();
    });

    document.getElementById('btn-search-general')?.addEventListener('click', () => {
      this.searchMode = 'general';
      this.updateSearchButtons();
      this.updateSearchPlaceholder();
      this.applyFilters();
    });

    document.getElementById('btn-search-title')?.addEventListener('click', () => {
      this.searchMode = 'title';
      this.updateSearchButtons();
      this.updateSearchPlaceholder();
      this.applyFilters();
    });

    document.getElementById('btn-search-id')?.addEventListener('click', () => {
      this.searchMode = 'id';
      this.updateSearchButtons();
      this.updateSearchPlaceholder();
      this.applyFilters();
    });

    document.getElementById('btn-search-song-title')?.addEventListener('click', () => {
      this.searchMode = 'songTitle';
      this.updateSearchButtons();
      this.updateSearchPlaceholder();
      this.applyFilters();
    });

    window.addEventListener('resize', () => {
      this.scheduleSearchButtonsResize();
    });

    // Reset filters
    document.getElementById('btn-reset-filters')?.addEventListener('click', () => {
      this.resetSearch();
    });
    document.getElementById('btn-load-deck-1')?.addEventListener('click', () => this.loadSelectedBranoToDeck(1));
    document.getElementById('btn-load-deck-2')?.addEventListener('click', () => this.loadSelectedBranoToDeck(2));
    document.getElementById('btn-reset-filters-empty')?.addEventListener('click', () => {
      this.resetFilters();
    });
    document.getElementById('btn-reset-filters-stats')?.addEventListener('click', () => {
      this.resetFilters({ sortById: true });
    });

    // Azioni
    document.getElementById('btn-userform')?.addEventListener('click', () => this.showUserForm());
    document.getElementById('btn-export')?.addEventListener('click', () => this.exportSerataToSIAE());
    document.getElementById('btn-sync-richieste-google')?.addEventListener('click', () => this.syncRichiesteFromGoogle());
    document.getElementById('btn-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-print-coreografie')?.addEventListener('click', (event) => {
      event.preventDefault();
      const target = event.currentTarget.dataset.printCoreografieUrl || 'coreografie-stampa.html';
      window.location.assign(new URL(target, window.location.href).href);
    });
    document.getElementById('btn-finish-serata')?.addEventListener('click', () => this.finishSerata());
    document.getElementById('btn-webcam-live-toggle')?.addEventListener('click', () => {
      const button = document.getElementById('btn-webcam-live-toggle');
      const action = (button?.dataset?.action || 'start').toLowerCase();
      this.sendWebcamLiveCommand(action).catch((error) => {
        Toast.error(`Errore ${action === 'stop' ? 'ferma' : 'avvio'} webcam: ${error?.message || error}`);
      });
    });
    document.getElementById('btn-stop-rolling-remote')?.addEventListener('click', () => this.sendDisplayRollingCommand('stop'));
    document.getElementById('btn-resume-rolling-remote')?.addEventListener('click', () => this.sendDisplayRollingCommand('resume'));
    document.getElementById('btn-enable-led-remote')?.addEventListener('click', () => this.sendLedDisplayCommand('enable'));
    document.getElementById('btn-stop-videoclip-remote')?.addEventListener('click', () => {
      this.stopSecondaryVideoClip().catch((error) => {
        console.error('Errore arrestando il videoclip secondario:', error);
        Toast.error(`Errore arresto videoclip: ${error?.message || error}`);
      });
    });
    document.getElementById('btn-close-display-remote')?.addEventListener('click', () => {
      this.closeDisplayWindow().catch((error) => {
        console.error('Errore chiudendo il Display:', error);
        Toast.error(`Errore chiusura Display: ${error?.message || error}`);
      });
    });
    document.getElementById('btn-disable-led-remote')?.addEventListener('click', () => this.sendLedDisplayCommand('disable'));

    // Pagination
    document.getElementById('btn-first-page')?.addEventListener('click', () => this.firstPage());
    document.getElementById('btn-prev-page')?.addEventListener('click', () => this.prevPage());
    document.getElementById('btn-next-page')?.addEventListener('click', () => this.nextPage());
    document.getElementById('btn-last-page')?.addEventListener('click', () => this.lastPage());
  }

  scheduleSearchButtonsResize() {
    if (this.searchButtonsResizeScheduled) {
      return;
    }

    this.searchButtonsResizeScheduled = true;
    window.requestAnimationFrame(() => {
      this.searchButtonsResizeScheduled = false;
      this.equalizeSearchActionButtons();
    });
  }

  equalizeSearchActionButtons() {
    const buttons = [
      document.getElementById('btn-search-general'),
      document.getElementById('btn-search-title'),
      document.getElementById('btn-search-id'),
      document.getElementById('btn-search-song-title')
    ].filter(Boolean);

    if (!buttons.length) return;

    buttons.forEach((btn) => {
      btn.style.width = 'auto';
    });

    const maxWidth = Math.max(...buttons.map((btn) => btn.getBoundingClientRect().width));
    const targetWidth = `${Math.ceil(maxWidth)}px`;

    buttons.forEach((btn) => {
      btn.style.width = targetWidth;
    });
  }

  setWebcamSignal(state, text, warningReason = '') {
    const webcamSignalNode = document.getElementById('webcam-signal-05');
    const webcamSignalTextNode = document.getElementById('webcam-signal-text-05');

    if (webcamSignalNode) {
      webcamSignalNode.dataset.state = state;
      webcamSignalNode.setAttribute('aria-label', `Spia stato webcam secondaria: ${text}`);
      if (warningReason) {
        webcamSignalNode.title = warningReason;
      } else {
        webcamSignalNode.removeAttribute('title');
      }
    }

    if (webcamSignalTextNode) {
      webcamSignalTextNode.textContent = text;
    }

    this.webcamSignalWarningReason = warningReason;
  }

  refreshWebcamSignal({ warningReason = this.webcamSignalWarningReason, vlcRunning = false } = {}) {
    if (warningReason) {
      this.setWebcamSignal('warning', 'Anomalia', warningReason);
      return;
    }

    if (vlcRunning) {
      this.setWebcamSignal('live', 'Live monitor 2');
      return;
    }

    this.setWebcamSignal('idle', 'Riposo');
  }

  async fetchDefaultWebcamCameraName() {
    try {
      const response = await fetch('/api/userform/pagina05/cameras', {
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }
      });

      const out = await response.json().catch(() => ({}));
      if (!response.ok || out?.ok === false) {
        throw new Error(out?.error || `HTTP ${response.status}`);
      }

      return String(out?.defaultCameraName || '').trim();
    } catch (error) {
      throw new Error(error?.message || String(error));
    }
  }

  updateWebcamLiveToggleState(isLive = false) {
    const button = document.getElementById('btn-webcam-live-toggle');
    if (!button) {
      return;
    }

    if (isLive) {
      button.dataset.action = 'stop';
      button.textContent = 'FERMA WEBCAM';
      button.classList.remove('p05-webcam-control-start');
      button.classList.add('p05-webcam-control-stop');
      button.setAttribute('aria-label', 'Ferma la webcam secondaria');
    } else {
      button.dataset.action = 'start';
      button.textContent = 'START WEBCAM';
      button.classList.remove('p05-webcam-control-stop');
      button.classList.add('p05-webcam-control-start');
      button.setAttribute('aria-label', 'Avvia la webcam secondaria');
    }
  }

  async sendWebcamLiveCommand(action) {
    const normalized = String(action || 'start').trim().toLowerCase();
    if (normalized !== 'start' && normalized !== 'stop') {
      return;
    }

    if (normalized === 'stop') {
      const response = await fetch('/api/userform/pagina05/electron/live/stop', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });

      const out = await response.json().catch(() => ({}));
      if (!response.ok || out?.ok === false || out?.success === false) {
        throw new Error(out?.error || `HTTP ${response.status}`);
      }

      Toast.success('Comando inviato: FERMA WEBCAM');
    } else {
      const cameraName = await this.fetchDefaultWebcamCameraName();
      if (!cameraName) {
        throw new Error('Nessuna webcam disponibile per l\'avvio.');
      }

      const response = await fetch('/api/userform/pagina05/electron/live/start', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cameraName })
      });

      const out = await response.json().catch(() => ({}));
      if (!response.ok || out?.ok === false || out?.success === false) {
        throw new Error(out?.error || `HTTP ${response.status}`);
      }

      Toast.success('Comando inviato: START WEBCAM');
    }

    await this.refreshSecondaryPlayerSignalState();
  }

  async refreshSecondaryPlayerSignalState() {
    try {
      const response = await fetch('/api/userform/pagina05/electron/player/state', {
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }
      });

      const out = await response.json().catch(() => ({}));
      if (!response.ok || out?.ok === false || out?.success === false) {
        throw new Error(out?.error || `HTTP ${response.status}`);
      }

      const playerState = out?.playerState || {};
      this.secondaryVideoPlayerState = {
        ...playerState,
        hasWindow: Boolean(out?.hasVideoPlayerWindow)
      };
      this.updateSecondaryVideoStopButton(
        playerState.mode === 'video' &&
        (typeof playerState.isPlaying === 'boolean' ? playerState.isPlaying : Boolean(playerState.active))
      );
      if (playerState.active) {
        const isLive = playerState.mode === 'webcam-live';
        this.refreshWebcamSignal({ warningReason: '', vlcRunning: isLive });
        this.updateWebcamLiveToggleState(isLive);
      } else {
        this.refreshWebcamSignal({ warningReason: '', vlcRunning: false });
        this.updateWebcamLiveToggleState(false);
      }
    } catch (error) {
      this.secondaryVideoPlayerState = null;
      this.updateSecondaryVideoStopButton(false);
      this.refreshWebcamSignal({
        warningReason: error?.message || 'Player Electron non raggiungibile',
        vlcRunning: false
      });
      this.updateWebcamLiveToggleState(false);
    }
  }

  updateSecondaryVideoStopButton(isPlaying) {
    const button = document.getElementById('btn-stop-videoclip-remote');
    if (!button) return;

    const playing = Boolean(isPlaying);
    button.classList.toggle('videoclip-playing', playing);
    button.setAttribute('aria-pressed', String(playing));
    button.setAttribute(
      'aria-label',
      playing ? 'Ferma il videoclip in riproduzione sul monitor secondario' : 'Ferma e chiude il videoclip sul monitor secondario'
    );
  }

  async stopSecondaryVideoClip() {
    const currentPlayer = this.secondaryVideoPlayerState;
    if (currentPlayer?.mode !== 'video' || !currentPlayer.hasWindow) {
      return;
    }

    if (typeof window.electronAPI?.videoPlayer?.stop === 'function') {
      const result = await window.electronAPI.videoPlayer.stop();
      if (result?.success === false) {
        throw new Error(result.error || 'Comando FERMA non riuscito.');
      }
    } else {
      const response = await fetch('/api/userform/pagina05/electron/player/stop', {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result?.ok === false || result?.success === false) {
        throw new Error(result?.error || `HTTP ${response.status}`);
      }
    }

    this.secondaryVideoPlayerState = { ...currentPlayer, active: false, isPlaying: false, hasWindow: false };
    this.updateSecondaryVideoStopButton(false);
    Toast.success('Videoclip fermato sul monitor secondario.');
  }

  async closeDisplayWindow() {
    if (this.isClosingDisplayWindow) {
      return;
    }

    const windowManager = window.electronAPI?.windowManager;
    const closeDisplayPage = windowManager?.closeDisplayPage;
    const openSecondaryPage = windowManager?.openSecondaryPage;
    if (typeof closeDisplayPage !== 'function' || typeof openSecondaryPage !== 'function') {
      Toast.warning('La chiusura forzata del Display è disponibile solo nell’app Electron.');
      return;
    }

    this.isClosingDisplayWindow = true;
    try {
      if (this.displayWindowManuallyClosed) {
        await this.restoreDisplayWindow(openSecondaryPage);
        return;
      }

      const confirmed = await this.askCloseDisplaySecretCode();
      if (!confirmed) {
        return;
      }

      const result = await closeDisplayPage();
      if (result?.success === false) {
        throw new Error(result.reason === 'display-not-active'
          ? 'Il Display non è attualmente la pagina aperta sul monitor secondario.'
          : result.error || 'Comando di chiusura non riuscito.');
      }

      if (!result?.closed) {
        await this.restoreDisplayWindow(openSecondaryPage);
        return;
      }

      this.displayWindowManuallyClosed = true;
      this.updateDisplayWindowButton();
      Toast.success('Display chiuso. Clicca di nuovo per ripristinarlo.');
    } finally {
      this.isClosingDisplayWindow = false;
    }
  }

  async restoreDisplayWindow(openSecondaryPage) {
    const result = await openSecondaryPage({ path: '/Bordero/pages/display.html' });
    if (!result?.success || !result.secondaryUpdated) {
      throw new Error(result?.error || 'Ripristino del Display sul monitor secondario non riuscito.');
    }

    this.displayWindowManuallyClosed = false;
    this.updateDisplayWindowButton();
    Toast.success('Display ripristinato sul monitor secondario.');
  }

  updateDisplayWindowButton() {
    const button = document.getElementById('btn-close-display-remote');
    if (!button) return;

    const isClosed = this.displayWindowManuallyClosed;
    button.textContent = isClosed ? 'RIPRISTINA DISPLAY' : 'CHIUDI DISPLAY';
    button.title = isClosed
      ? 'Ripristina Display sul monitor secondario'
      : 'Chiude il Display; al clic successivo lo ripristina sul monitor secondario';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(isClosed));
    button.classList.toggle('remote-action-pending', isClosed);
  }

  async syncDisplayWindowButtonState() {
    const getDisplayStatus = window.electronAPI?.windowManager?.getDisplayStatus;
    if (typeof getDisplayStatus !== 'function') return;

    try {
      const result = await getDisplayStatus();
      if (!result?.success) {
        throw new Error(result?.error || 'Stato Display non disponibile.');
      }

      this.displayWindowManuallyClosed = Boolean(result.closed);
      this.updateDisplayWindowButton();
    } catch (error) {
      console.error('Errore verificando lo stato del Display:', error);
      Toast.warning(`Stato del Display non verificabile: ${error?.message || error}`);
    }
  }

  askCloseDisplaySecretCode() {
    return new Promise((resolve) => {
      const overlay = document.getElementById('close-display-code-modal');
      const input = document.getElementById('close-display-code-input');
      const error = document.getElementById('close-display-code-error');
      const cancel = document.getElementById('close-display-code-cancel');
      const confirm = document.getElementById('close-display-code-confirm');

      if (!overlay || !input || !error || !cancel || !confirm) {
        Toast.error('Impossibile chiedere il codice: finestra di conferma non disponibile.');
        resolve(false);
        return;
      }

      input.value = '';
      error.hidden = true;
      overlay.hidden = false;
      overlay.setAttribute('aria-hidden', 'false');
      const focusTimer = setTimeout(() => input.focus(), 0);

      const cleanup = () => {
        clearTimeout(focusTimer);
        overlay.hidden = true;
        overlay.setAttribute('aria-hidden', 'true');
        cancel.removeEventListener('click', onCancel);
        confirm.removeEventListener('click', onConfirm);
        input.removeEventListener('keydown', onKeydown);
      };
      const onCancel = () => {
        cleanup();
        resolve(false);
      };
      const onConfirm = () => {
        const expectedCode = BORDERO_CONFIG?.APP_CLOSE_SECRET_CODE;
        if (!expectedCode || input.value.trim() !== String(expectedCode)) {
          error.hidden = false;
          input.focus();
          input.select();
          return;
        }
        cleanup();
        resolve(true);
      };
      const onKeydown = (event) => {
        if (event.key === 'Escape') {
          onCancel();
        } else if (event.key === 'Enter') {
          event.preventDefault();
          onConfirm();
        }
      };

      cancel.addEventListener('click', onCancel);
      confirm.addEventListener('click', onConfirm);
      input.addEventListener('keydown', onKeydown);
    });
  }

  setupWebcamSignalBox() {
    if (!document.getElementById('webcam-signal-05')) {
      return;
    }

    this.refreshWebcamSignal({ warningReason: '', vlcRunning: false });
    this.updateWebcamLiveToggleState(false);
    this.refreshSecondaryPlayerSignalState().catch(() => null);

    if (this.webcamSignalPollTimer) {
      clearInterval(this.webcamSignalPollTimer);
    }

    this.webcamSignalPollTimer = setInterval(() => {
      this.refreshSecondaryPlayerSignalState().catch(() => null);
    }, 2000);

    window.addEventListener('pagehide', () => {
      if (this.webcamSignalPollTimer) {
        clearInterval(this.webcamSignalPollTimer);
        this.webcamSignalPollTimer = null;
      }
    }, { once: true });
  }

  sendDisplayRollingCommand(action) {
    const normalized = String(action || '').trim().toLowerCase();
    if (normalized !== 'stop' && normalized !== 'resume') {
      return;
    }

    const payload = {
      action: normalized,
      ts: Date.now(),
      source: 'bordero-main'
    };

    localStorage.setItem(this.displayScrollCommandStorageKey, JSON.stringify(payload));
    this.updateRemoteDisplayIndicators();

    if (normalized === 'stop') {
      Toast.warning('Comando inviato: FERMA ROLLING (monitor secondario)');
    } else {
      Toast.success('Comando inviato: RIPRENDI ROLLING (monitor secondario)');
    }
  }

  updateRemoteDisplayIndicators() {
    const resumeButton = document.getElementById('btn-resume-rolling-remote');
    const disableLedButton = document.getElementById('btn-disable-led-remote');
    let rollingStopped = false;

    try {
      const command = JSON.parse(localStorage.getItem(this.displayScrollCommandStorageKey) || '{}');
      rollingStopped = command?.action === 'stop';
    } catch (_) {
      rollingStopped = false;
    }

    resumeButton?.classList.toggle('remote-action-pending', rollingStopped);
    disableLedButton?.classList.toggle('remote-action-pending', localStorage.getItem(this.ledDisplayActiveStorageKey) === 'true');
  }

  setupLedDisplayMonitorSync() {
    const applyRoute = (route) => {
      if (!route?.secondaryUpdated) return;
      const routePath = String(route.path || '').toLowerCase();
      const isLedDisplay = routePath === '/leddisplay/server/static/index.html';
      localStorage.setItem(this.ledDisplayActiveStorageKey, String(isLedDisplay));
      this.updateRemoteDisplayIndicators();
    };

    window.electronAPI?.monitorPolicy?.onRouted?.((route) => {
      applyRoute(route);
      if (route?.secondaryUpdated && String(route.path || '').toLowerCase() === '/bordero/pages/display.html') {
        this.displayWindowManuallyClosed = false;
        this.updateDisplayWindowButton();
      }
    });
    window.electronAPI?.monitorPolicy?.getLastRoute?.().then((result) => applyRoute(result?.event));
  }

  async sendLedDisplayCommand(action) {
    if (!window.electronAPI?.windowManager) {
      Toast.warning('Controllo LED disponibile nell\'app Electron');
      return;
    }

    try {
      const result = action === 'enable'
        ? await window.electronAPI.windowManager.openSecondaryPage({ path: '/LedDisplay/server/static/index.html' })
        : await window.electronAPI.windowManager.restoreSecondaryPage();

      if (!result?.success) {
        throw new Error('Monitor secondario non disponibile');
      }

      Toast.success(action === 'enable'
        ? 'Comando inviato: ACCENDI LED (monitor secondario)'
        : 'Comando inviato: SPEGNI LED (pagina precedente ripristinata)');
      localStorage.setItem(this.ledDisplayActiveStorageKey, action === 'enable' ? 'true' : 'false');
      this.updateRemoteDisplayIndicators();
    } catch (error) {
      Toast.error(`Errore comando LED: ${error?.message || error}`);
    }
  }

  setupFilterValuePicker() {
    const modal = document.getElementById('filter-picker-modal');
    const closeBtn = document.getElementById('filter-picker-close');
    const searchInput = document.getElementById('filter-picker-search');

    closeBtn?.addEventListener('click', () => this.closeFilterValuePicker());
    modal?.addEventListener('click', (event) => {
      if (event.target === modal) {
        this.closeFilterValuePicker();
      }
    });

    searchInput?.addEventListener('input', () => {
      this.renderFilterValueOptions();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.activeFilterPicker) {
        this.closeFilterValuePicker();
      }
    });
  }

  bindFilterPopupButton(buttonId, field, label) {
    const button = document.getElementById(buttonId);
    if (!button) return;

    button.addEventListener('click', () => {
      const existingTimer = this.filterButtonClickTimers.get(buttonId);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      const timer = setTimeout(() => {
        this.filterButtonClickTimers.delete(buttonId);
        if (field === 'course_week' || field === 'richieste') {
          this.lastHeaderSortField = null;
          this.sortBy(field, 'desc');
        }
        this.openFilterValuePicker(field, buttonId, label);
      }, 220);

      this.filterButtonClickTimers.set(buttonId, timer);
    });

    button.addEventListener('dblclick', (event) => {
      event.preventDefault();

      const existingTimer = this.filterButtonClickTimers.get(buttonId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        this.filterButtonClickTimers.delete(buttonId);
      }

      this.clearSingleColumnFilter(field, label);
    });
  }

  bindSortButton(buttonId, field, label) {
    const button = document.getElementById(buttonId);
    if (!button) return;

    button.addEventListener('click', () => {
      const existingTimer = this.sortButtonClickTimers.get(buttonId);
      if (existingTimer) {
        clearTimeout(existingTimer);
      }

      const timer = setTimeout(() => {
        this.sortButtonClickTimers.delete(buttonId);
        if (field === 'richieste' && this.currentSort !== field) {
          this.sortBy(field, 'desc');
          return;
        }
        this.sortBy(field);
      }, 220);

      this.sortButtonClickTimers.set(buttonId, timer);
    });

    button.addEventListener('dblclick', (event) => {
      event.preventDefault();

      const existingTimer = this.sortButtonClickTimers.get(buttonId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        this.sortButtonClickTimers.delete(buttonId);
      }

      this.resetSingleSort(field, label);
    });
  }

  bindMoveExecutedBottomButton(buttonId, label) {
    const button = document.getElementById(buttonId);
    if (!button) return;

    button.addEventListener('click', () => {
      if (this.moveExecutedBottomClickTimer) {
        clearTimeout(this.moveExecutedBottomClickTimer);
      }

      this.moveExecutedBottomClickTimer = setTimeout(() => {
        this.moveExecutedBottomClickTimer = null;
        this.moveExecutedToBottom();
      }, 220);
    });

    button.addEventListener('dblclick', (event) => {
      event.preventDefault();

      if (this.moveExecutedBottomClickTimer) {
        clearTimeout(this.moveExecutedBottomClickTimer);
        this.moveExecutedBottomClickTimer = null;
      }

      this.resetMoveExecutedToBottom(label);
    });
  }

  resetSingleSort(field, label = field) {
    if (this.currentSort !== field) {
      Toast.info(`Sort ${label} non attivo`);
      return;
    }

    this.currentSort = null;
    this.currentSortDirection = 'asc';
    this.lastHeaderSortField = null;

    const natural = [...this.allBrani].sort((a, b) => (Number(a.originalIndex) || 0) - (Number(b.originalIndex) || 0));
    if (this.keepExecutedAtBottom) {
      const pending = natural.filter(item => !this.isExecutedBrano(item));
      const executed = natural.filter(item => this.isExecutedBrano(item));
      this.allBrani = [...pending, ...executed];
    } else {
      this.allBrani = natural;
    }

    this.updateSortButtons();
    this.updateColumnHeaderSortState();
    this.applyFilters();
    Toast.info(`Sort ${label} resettato`);
  }

  clearSingleColumnFilter(field, label = field) {
    delete this.currentFilters[field];

    if (this.activeFilterPicker && this.activeFilterPicker.field === field) {
      this.closeFilterValuePicker();
    }

    this.currentPage = 1;
    this.updateFilterButtons();
    this.applyFilters();
    this.updateColumnHeaderSortState();
    Toast.info(`Filtro ${label} resettato`);
  }

  getUniqueFieldValues(field) {
    if (field === 'course_week') {
      return [...new Set(this.allBrani.flatMap((brano) => brano.course_weeks || []))]
        .sort((a, b) => a - b).map(String);
    }
    if (field === 'richieste') {
      const values = this.allBrani
        .map((item) => String(item?.[field] ?? '').trim())
        .filter((value) => !this.isEmptyFilterValue(value))
        .map((value) => {
          const numeric = value.replace(',', '.');
          return /^-?\d+(\.\d+)?$/.test(numeric) ? String(Number(numeric)) : value;
        });
      return ObjectUtils.sortByField([...new Set(values)].map((value) => ({ value })), 'value')
        .map((item) => item.value);
    }

    const values = this.allBrani
      .map(item => String(item?.[field] ?? '').trim())
      .filter(value => !this.isEmptyFilterValue(value));

    return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'it', { sensitivity: 'base' }));
  }

  normalizeExactFilterValue(value) {
    return String(value ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase();
  }

  normalizeFilterFieldValue(field, value) {
    const normalized = this.normalizeExactFilterValue(value);
    if (field === 'richieste') {
      const numeric = normalized.replace(',', '.');
      if (/^-?\d+(\.\d+)?$/.test(numeric)) return String(Number(numeric));
    }
    return normalized;
  }

  isEmptyFilterValue(value) {
    const text = String(value ?? '').trim();
    return text === '' || text === '-';
  }

  openFilterValuePicker(field, buttonId, label) {
    const modal = document.getElementById('filter-picker-modal');
    const titleEl = document.getElementById('filter-picker-title');
    const searchInput = document.getElementById('filter-picker-search');
    if (!modal || !titleEl) return;

    this.activeFilterPicker = { field, buttonId, label, values: this.getUniqueFieldValues(field) };
    titleEl.textContent = `Seleziona ${label}`;
    if (searchInput) {
      searchInput.value = '';
    }

    this.renderFilterValueOptions();
    modal.hidden = false;
    searchInput?.focus();
  }

  closeFilterValuePicker() {
    const modal = document.getElementById('filter-picker-modal');
    if (modal) {
      modal.hidden = true;
    }
    this.activeFilterPicker = null;
  }

  renderFilterValueOptions() {
    const optionsEl = document.getElementById('filter-picker-options');
    const searchInput = document.getElementById('filter-picker-search');
    if (!optionsEl || !this.activeFilterPicker) return;

    const query = String(searchInput?.value || '').trim().toLowerCase();
    const values = this.activeFilterPicker.values.filter(value => !query || value.toLowerCase().includes(query));
    this.activeFilterPicker.filteredValues = values;

    const { field } = this.activeFilterPicker;
    const currentFilter = this.currentFilters[field];
    const allLabel = field === 'course_week' ? 'TUTTI (qualsiasi settimana)' : 'TUTTI (qualsiasi valore)';
    const clearButton = `<button type="button" class="filter-picker-option is-clear" data-filter-index="-1" aria-pressed="${!currentFilter}">${allLabel}</button>`;
    const emptyButton = `<button type="button" class="filter-picker-option" data-filter-special="empty-value" aria-pressed="${currentFilter?.mode === 'emptyValue'}">VUOTI (senza valore)</button>`;
    const richiesteSpecialButtons = field === 'richieste'
      ? [
            `<button type="button" class="filter-picker-option" data-filter-special="richieste-zero" aria-pressed="${currentFilter?.mode === 'richiesteZero'}">NON RICHIESTE</button>`,
            `<button type="button" class="filter-picker-option" data-filter-special="richieste-nonzero" aria-pressed="${currentFilter?.mode === 'richiesteNonZero'}">RICHIESTE</button>`
        ].join('')
      : '';
    const valueButtons = values.map((value, index) => {
      const safe = this.escapeHtml(value);
      const selected = currentFilter?.mode === 'exactValue'
        && this.normalizeFilterFieldValue(field, currentFilter.value) === this.normalizeFilterFieldValue(field, value);
      return `<button type="button" class="filter-picker-option" data-filter-index="${index}" aria-pressed="${selected}">${safe}</button>`;
    }).join('');

    optionsEl.innerHTML = clearButton + emptyButton + richiesteSpecialButtons + valueButtons;

    optionsEl.querySelectorAll('.filter-picker-option').forEach(button => {
      button.addEventListener('click', () => {
        const special = button.getAttribute('data-filter-special');
        if (special) {
          this.applySpecialFilterFromPicker(special);
          return;
        }

        const idx = Number(button.getAttribute('data-filter-index'));
        this.applyValueFilterFromPicker(idx);
      });
    });
  }

  applySpecialFilterFromPicker(specialKey) {
    if (!this.activeFilterPicker) return;

    const { field } = this.activeFilterPicker;
    if (specialKey === 'empty-value') {
      this.currentFilters[field] = { mode: 'emptyValue' };
    } else if (field === 'richieste' && specialKey === 'richieste-zero') {
      this.currentFilters[field] = { mode: 'richiesteZero' };
    } else if (field === 'richieste' && specialKey === 'richieste-nonzero') {
      this.currentFilters[field] = { mode: 'richiesteNonZero' };
    } else {
      return;
    }

    this.currentPage = 1;
    this.updateFilterButtons();
    this.applyFilters();
    this.updateColumnHeaderSortState();
    this.closeFilterValuePicker();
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
    const state = this.quickRequestState || window.firebaseCloudClient?.latestCloudState;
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

  getRequestSourceMarkup(brano) {
    const isOnline = !this.isRichiesteZeroValue(brano.richieste);
    const quickRequest = this.getQuickRequestForBrano(brano);
    const badges = [];
    if (isOnline) {
      const count = this.escapeHtml(brano.richieste);
      badges.push(`<span class="request-source-badge request-source-online" title="Richiesta online · Modulo 8+12">ONLINE × ${count}</span>`);
    }
    if (quickRequest) {
      badges.push('<span class="request-source-badge request-source-quick" title="Richiesta registrata dal DJ">VOCALE</span>');
    }
    return badges.join('');
  }

  applyValueFilterFromPicker(selectedIndex) {
    if (!this.activeFilterPicker) return;

    const { field, label } = this.activeFilterPicker;
    if (selectedIndex === -1) {
      this.clearSingleColumnFilter(field, label);
      return;
    }
    const values = Array.isArray(this.activeFilterPicker.filteredValues)
      ? this.activeFilterPicker.filteredValues
      : this.activeFilterPicker.values;

    if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= values.length) return;
    const value = values[selectedIndex];
    this.currentFilters[field] = { mode: 'exactValue', value };

    this.currentPage = 1;
    this.updateFilterButtons();
    this.applyFilters();
    this.updateColumnHeaderSortState();
    this.closeFilterValuePicker();
  }

  setupColumnHeaderSorting() {
    const headers = document.querySelectorAll('#brani-table thead th[data-col]');
    headers.forEach((header) => {
      const field = header.dataset.col;
      if (!field) return;
      const isFilterOnly = header.dataset.filterOnly === 'true';

      header.classList.add('sortable-col-header');
      header.setAttribute('role', 'button');
      header.setAttribute('tabindex', '0');
      if (isFilterOnly) {
        header.setAttribute('aria-label', `Filtra per ${field} valorizzato`);
      } else {
        header.setAttribute('aria-label', `Ordina per ${field} in ordine crescente`);
      }

      header.addEventListener('click', () => {
        const existingTimer = this.headerSortClickTimers.get(field);
        if (existingTimer) {
          clearTimeout(existingTimer);
        }

        const timer = setTimeout(() => {
          this.headerSortClickTimers.delete(field);

          if (isFilterOnly) {
            this.togglePresenceFilter(field);
            this.updateColumnHeaderSortState();
            return;
          }

          this.sortByFromHeader(field);
        }, 220);

        this.headerSortClickTimers.set(field, timer);
      });

      if (!isFilterOnly) {
        header.addEventListener('dblclick', (event) => {
          event.preventDefault();

          const existingTimer = this.headerSortClickTimers.get(field);
          if (existingTimer) {
            clearTimeout(existingTimer);
            this.headerSortClickTimers.delete(field);
          }

          this.resetSingleSort(field, header.textContent?.trim() || field);
        });
      }

      header.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          if (isFilterOnly) {
            this.togglePresenceFilter(field);
            this.updateColumnHeaderSortState();
            return;
          }
          this.sortByFromHeader(field);
        }
      });
    });

    this.updateColumnHeaderSortState();
  }

  sortByFromHeader(field) {
    // Primo click su una nuova colonna: sempre crescente.
    if (this.lastHeaderSortField !== field) {
      this.sortBy(field, true);
      this.lastHeaderSortField = field;
      return;
    }

    // Click successivi sulla stessa colonna: alterna crescente/decrescente.
    this.sortBy(field);
  }

  setupStorageSync() {
    window.addEventListener('storage', (event) => {
      if (event.key === 'bordero_next_coreo_selection') {
        this.syncNextCoreoSelection();
        return;
      }
      if (event.key === 'bordero.dj-preselezione.v1') {
        this.updatePreselectedCount();
        return;
      }
      if (!event.key || event.key !== BORDERO_CONFIG.CACHE_KEY_CURRENT_SERATA) return;

      const currentSerata = dataLoader.getCurrentSerata();
      if (!currentSerata || !Array.isArray(currentSerata.brani)) return;

      logger.info('Storage event: aggiornamento serata corrente rilevato');
      this.mergeCurrentSerata(currentSerata.brani);
    });

    this.nextCoreoBroadcastChannel?.addEventListener('message', () => this.syncNextCoreoSelection());

    // Anche listener per evento custom (aggiorna nello stesso tab)
    window.addEventListener('bordero:serata-updated', () => {
      const currentSerata = dataLoader.getCurrentSerata();
      if (!currentSerata || !Array.isArray(currentSerata.brani)) return;
      logger.info('Custom event: aggiornamento serata corrente rilevato');
      this.mergeCurrentSerata(currentSerata.brani);
    });

    window.addEventListener('bordero:cloud-updated', () => {
      const currentSerata = dataLoader.getCurrentSerata();
      if (currentSerata && Array.isArray(currentSerata.brani)) {
        this.mergeCurrentSerata(currentSerata.brani);
      }
    });

    const refreshFromSerata = () => {
      const currentSerata = dataLoader.getCurrentSerata();
      if (!currentSerata || !Array.isArray(currentSerata.brani)) return;
      this.mergeCurrentSerata(currentSerata.brani);
    };

    const refreshPreselection = () => this.updatePreselectedCount();
    window.addEventListener('focus', () => { refreshFromSerata(); refreshPreselection(); });
    window.addEventListener('pageshow', () => { refreshFromSerata(); refreshPreselection(); });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        refreshFromSerata();
        refreshPreselection();
      }
    });
    this.updatePreselectedCount();
  }

  syncNextCoreoSelection() {
    const selection = Storage.get('bordero_next_coreo_selection', null);
    if (selection && typeof selection === 'object') {
      this.restoreNextCoreoSelection();
    } else {
      this.allBrani.forEach((item) => { item.next_selected = false; });
      this.filteredBrani.forEach((item) => { item.next_selected = false; });
    }

    this.reapplyCurrentOrdering();
    this.applyFilters();
  }

  mergeCurrentSerata(updatedBrani) {
    const updatedMap = new Map(updatedBrani.map(brano => [String(brano.id), brano]));
    let changed = false;

    this.allBrani = this.allBrani.map((brano) => {
      const updated = updatedMap.get(String(brano.id));
      if (!updated) return brano;

      const isVideoOnly = this.isVideoOnlyBrano(brano);
      const updatedFlag = !isVideoOnly && String(updated.flag || '').toUpperCase() === 'X' ? 'X' : '';
      const updatedTimestamp = isVideoOnly ? '' : (updated.timestamp || '');

      if (updatedFlag !== String(brano.flag || '').toUpperCase() || updatedTimestamp !== (brano.timestamp || '')) {
        changed = true;
        return {
          ...brano,
          flag: updatedFlag,
          timestamp: updatedTimestamp,
        };
      }
      return brano;
    });

    this.restoreNextCoreoSelection();
    if (!changed) return;

    this.reorderBraniByOriginalIndex();
    this.applyFilters();
    this.lastActionTime = new Date();
    this.updateLastActionTime();
    Toast.info('Stato Borderò sincronizzato');
  }

  reorderBraniByOriginalIndex() {
    this.applyCourseWeeksToBrani();
    const available = this.allBrani
      .filter(b => !this.isExecutedBrano(b))
      .sort((a, b) => (Number(a.originalIndex) || 0) - (Number(b.originalIndex) || 0));

    const completed = this.allBrani.filter(b => this.isExecutedBrano(b));

    this.allBrani = [...available, ...completed];
    // If a sort is active, re-apply it so reorder doesn't wipe user sorting
    if (this.currentSort) {
      const ascending = this.currentSortDirection !== 'desc';
      try {
        this.allBrani = this.sortCollection(this.allBrani, this.currentSort, ascending);
        // keep filtered list in sync when appropriate
        if (Array.isArray(this.filteredBrani) && this.filteredBrani.length > 0) {
          this.filteredBrani = this.sortCollection(this.filteredBrani, this.currentSort, ascending);
        }
      } catch (e) {
        logger.debug('Unable to reapply sort after reorder', e);
      }
    }
  }

  isExecutedBrano(brano) {
    if (this.isVideoOnlyBrano(brano)) return false;
    return String(brano?.flag || '').toUpperCase() === 'X';
  }

  sortCollection(collection, field, ascending) {
    if (!Array.isArray(collection)) return [];

    const sortByField = (items) => {
      if (field !== 'richieste') return ObjectUtils.sortByField(items, field, ascending);

      const rankedItems = items.map((brano, index) => {
        const requestValue = String(brano?.richieste ?? '').trim().replace(',', '.');
        const quickRequestCount = this.getQuickRequestForBrano(brano) ? 1 : 0;
        const onlineCount = /^-?\d+(\.\d+)?$/.test(requestValue)
          ? Number(requestValue)
          : (this.isRichiesteZeroValue(brano?.richieste) ? 0 : (requestValue ? 1 : 0));
        const requestCount = onlineCount + quickRequestCount;
        return {
          index,
          value: requestCount === 0 && this.isEmptyFilterValue(brano?.richieste) ? -1 : requestCount
        };
      });

      return ObjectUtils.sortByField(rankedItems, 'value', ascending)
        .map(({ index }) => items[index]);
    };

    const activeId = this.getActiveNextSelectionId();
    const prioritized = this.applyNextSelectionPriority(collection);
    const selectedItem = activeId
      ? prioritized.find(item => String(item.id) === String(activeId))
      : null;
    const remainingItems = activeId
      ? prioritized.filter(item => String(item.id) !== String(activeId))
      : prioritized;

    if (!this.keepExecutedAtBottom) {
      return selectedItem
        ? [selectedItem, ...sortByField(remainingItems)]
        : sortByField(prioritized);
    }

    const pending = remainingItems.filter(item => !this.isExecutedBrano(item));
    const executed = remainingItems.filter(item => this.isExecutedBrano(item));

    const pendingSorted = sortByField(pending);
    const executedSorted = sortByField(executed);

    return selectedItem
      ? [selectedItem, ...pendingSorted, ...executedSorted]
      : [...pendingSorted, ...executedSorted];
  }

  /**
   * Sort per colonna (esclusivo - resetta altri sort)
   */
  sortBy(field, forceDirection = null) {
    logger.info(`Sorting by ${field}`);
    this.applyCourseWeeksToBrani();

    // Mantiene il supporto a true (crescente) usato dalle intestazioni.
    if (forceDirection === true || forceDirection === 'asc' || forceDirection === 'desc') {
      this.currentSort = field;
      this.currentSortDirection = forceDirection === 'desc' ? 'desc' : 'asc';
    } else if (this.currentSort === field) {
      this.currentSortDirection = this.currentSortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.currentSort = field;
      this.currentSortDirection = 'asc';
    }

    const ascending = this.currentSortDirection === 'asc';
    this.allBrani = this.sortCollection(this.allBrani, field, ascending);
    this.filteredBrani = this.sortCollection(this.filteredBrani, field, ascending);

    // Resetta pagina
    this.currentPage = 1;

    // Update UI
    this.updateSortButtons();
    this.updateColumnHeaderSortState();
    this.renderTable();

    Toast.info(`Ordinato per ${field === 'autore' ? 'Performer' : field} (${ascending ? 'crescente' : 'decrescente'})`);
  }

  moveExecutedToBottom() {
    logger.info('Spostando i brani eseguiti in fondo alla lista...');

    const executed = this.allBrani.filter(b => this.isExecutedBrano(b));
    const pending = this.allBrani.filter(b => !this.isExecutedBrano(b));

    this.allBrani = [...pending, ...executed];
    this.keepExecutedAtBottom = true;
    this.updateExecutedBottomModeBadge();
    this.currentSort = null;
    this.currentSortDirection = 'asc';
    this.lastHeaderSortField = null;
    this.currentPage = 1;

    Storage.set(BORDERO_CONFIG.CACHE_KEY_BRANI, this.allBrani);
    this.autoSaveSerata();
    this.updateSortButtons();
    this.updateColumnHeaderSortState();
    this.applyFilters();

    logger.info('Brani eseguiti spostati in fondo');
    Toast.info('Brani eseguiti spostati in fondo');
  }

  resetMoveExecutedToBottom(label = 'SPOSTA IN FONDO GLI ESEGUITI') {
    if (!this.keepExecutedAtBottom) {
      Toast.info(`Comando ${label} non attivo`);
      return;
    }

    this.keepExecutedAtBottom = false;
    this.currentSort = null;
    this.currentSortDirection = 'asc';
    this.lastHeaderSortField = null;
    this.allBrani = [...this.allBrani].sort((a, b) => (Number(a.originalIndex) || 0) - (Number(b.originalIndex) || 0));
    this.currentPage = 1;

    Storage.set(BORDERO_CONFIG.CACHE_KEY_BRANI, this.allBrani);
    this.autoSaveSerata();
    this.updateExecutedBottomModeBadge();
    this.updateSortButtons();
    this.updateColumnHeaderSortState();
    this.applyFilters();

    logger.info('Comando sposta eseguiti in fondo resettato');
    Toast.info(`Comando ${label} resettato`);
  }

  /**
   * Toggle filtro presenza dati su un campo o su più campi
   */
  togglePresenceFilter(fieldOrFields, buttonId) {
    const key = Array.isArray(fieldOrFields) ? fieldOrFields.join('|') : fieldOrFields;
    const current = this.currentFilters[key];

    if (current && current.mode === 'hasValue') {
      delete this.currentFilters[key];
    } else {
      this.currentFilters[key] = { mode: 'hasValue', fields: Array.isArray(fieldOrFields) ? fieldOrFields : [fieldOrFields] };
    }

    this.applyFilters();
    this.updateFilterButtons();
    if (buttonId) {
      const btn = document.getElementById(buttonId);
      btn?.classList.toggle('active', Boolean(this.currentFilters[key]));
    }
  }

  /**
   * Applica tutti i filtri
   */
  applyFilters() {
    logger.debug('Applicando filtri...');
    this.applyCourseWeeksToBrani();

    // Start con tutti i brani
    this.filteredBrani = [...this.allBrani];

    const courseIds = this.courseProgramTrackIds();
    if (courseIds) this.filteredBrani = this.filteredBrani.filter((brano) => courseIds.has(String(brano.id)));

    this.filteredBrani = filterBraniByDuplicateTitleVisibility(this.filteredBrani, {
      isExecuted: (brano) => this.isExecutedBrano(brano),
    });

    // Applica filtri
    Object.entries(this.currentFilters).forEach(([key, config]) => {
      if (!config || typeof config !== 'object') return;

      if (config.mode === 'hasValue') {
        const fields = config.fields || [key];
        this.filteredBrani = this.filteredBrani.filter(item =>
          fields.some(field => field === 'richieste'
            ? this.isBranoRequested(item)
            : !this.isEmptyFilterValue(item[field]))
        );
      } else if (config.mode === 'emptyValue') {
        this.filteredBrani = this.filteredBrani.filter(item =>
          key === 'course_week'
            ? (item.course_weeks || []).length === 0
            : key === 'richieste'
              ? this.isEmptyFilterValue(item.richieste) && !this.getQuickRequestForBrano(item)
              : this.isEmptyFilterValue(item[key])
        );
      } else if (config.mode === 'richiesteZero') {
        this.filteredBrani = this.filteredBrani.filter(item => !this.isBranoRequested(item));
      } else if (config.mode === 'richiesteNonZero') {
        this.filteredBrani = this.filteredBrani.filter(item => this.isBranoRequested(item));
      } else if (config.mode === 'exactValue') {
        const expected = this.normalizeFilterFieldValue(key, config.value);
        this.filteredBrani = this.filteredBrani.filter(item =>
          key === 'course_week'
            ? (item.course_weeks || []).some((week) => String(week) === expected)
            : this.normalizeFilterFieldValue(key, item[key]) === expected
        );
      } else {
        const value = config.value ?? '';
        this.filteredBrani = ObjectUtils.filterByField(this.filteredBrani, key, value);
      }
    });

    // Applica ricerca
    const query = String(this.currentSearch ?? '').trim().toLowerCase();
    if (query) {
      let searchFields = BORDERO_GENERAL_SEARCH_FIELDS;

      if (this.searchMode === 'songTitle') {
        searchFields = ['brano'];
      } else if (this.searchMode === 'title') {
        searchFields = ['coreografia'];
      } else if (this.searchMode === 'id') {
        searchFields = ['id'];
      }

      this.filteredBrani = this.filteredBrani.filter(item =>
        searchFields.some((field) => {
          const value = this.getSearchFieldValue(item, field);
          return String(value ?? '').toLowerCase().includes(query);
        })
      );
    }

    this.filteredBrani = this.applyNextSelectionPriority(this.filteredBrani);

    // Re-applica sort
    if (this.currentSort) {
      const ascending = this.currentSortDirection !== 'desc';
      this.filteredBrani = this.sortCollection(this.filteredBrani, this.currentSort, ascending);
    }

    // Reset pagina
    this.currentPage = 1;

    // Render
    this.renderTable();

    // Update stats
    this.updateStats();
    this.updateFilterButtons();
    this.updateColumnHeaderSortState();
    this.updateResetButtonIndicators();
  }

  getSearchFieldValue(item, field) {
    if (field === 'flag') return item.flag || item.eseguito;
    if (field === 'richieste' && this.getQuickRequestForBrano(item)) {
      return [item.richieste, 'Richiesta vocale'].filter(Boolean).join(' ');
    }
    if (field === 'next_coreo') {
      return item.next_coreo || item.nextCoreo || item['next coreo'] || (item.next_selected ? 'NEXT selezionato' : '');
    }
    if (field === 'coreografia') return item.titolo || item.coreografia;
    if (field === 'brano') return item.brano || item.song || item.canzone;
    if (field === 'info_coreo_1') return item.info_coreo_1 || item.info_coreo;
    if (field === 'videoclip') return item.videoclip ? `🎬 ${item.videoclip}` : '';
    return item[field];
  }

  updateResetButtonIndicators() {
    const searchActive = Boolean(this.currentSearch);
    const filtersActive = Object.values(this.currentFilters).some((filter) => filter && typeof filter === 'object')
      || this.courseProgramTrackIds() !== null;
    document.getElementById('btn-reset-filters')?.classList.toggle('reset-active-blink', searchActive);
    document.getElementById('btn-reset-filters-stats')?.classList.toggle('reset-active-blink', filtersActive);
  }

  resetSearch() {
    this.currentSearch = '';
    this.searchMode = 'general';
    const searchBox = document.getElementById('search-box');
    if (searchBox) searchBox.value = '';
    this.updateSearchButtons();
    this.updateSearchPlaceholder();
    this.applyFilters();
  }

  /**
   * Reset tutti i filtri
   */
  resetFilters(options = {}) {
    const { sortById = false, silent = false } = options;

    logger.info('Resettando filtri...');

    // Reset globale: azzera tutti i filtri di tutte le colonne.
    this.currentFilters = {};
    if (this.courseProgramFilterReady) {
      this.courseSelection.level = '';
      this.courseSelection.week = 53;
      this.refreshCourseProgramFilter();
    }
    this.currentSearch = '';
    this.searchMode = 'general';
    this.currentSort = sortById ? 'id' : null;
    this.currentSortDirection = 'asc';
    this.lastHeaderSortField = sortById ? 'id' : null;
    this.currentPage = 1;

    if (this.activeFilterPicker) {
      this.closeFilterValuePicker();
    }

    this.filterButtonClickTimers.forEach((timer) => clearTimeout(timer));
    this.filterButtonClickTimers.clear();
    this.sortButtonClickTimers.forEach((timer) => clearTimeout(timer));
    this.sortButtonClickTimers.clear();
    this.headerSortClickTimers.forEach((timer) => clearTimeout(timer));
    this.headerSortClickTimers.clear();

    // Reset UI
    const searchBox = document.getElementById('search-box');
    if (searchBox) searchBox.value = '';
    this.updateSortButtons();
    this.updateColumnHeaderSortState();
    this.updateFilterButtons();
    this.updateSearchButtons();
    this.updateSearchPlaceholder();

    // Rebuild list senza filtri
    this.applyFilters();

    if (!silent) {
      Toast.info(sortById ? 'Filtri resettati e ordinamento ID crescente applicato' : 'Filtri resettati');
    }
  }

  /**
   * Renderizza la tabella
   */
  renderTable() {
    const tbody = document.getElementById('brani-tbody');
    const emptyState = document.getElementById('empty-state');
    const temporaryRecords = window.courseArchives?.getTemporaryRecords?.();
    const temporaryById = new Map();
    for (const record of temporaryRecords || []) {
      if (!record.temporaryResolution || !record.branoId || !this.isTeachingCourseActivity(record)) continue;
      const season = String(record.season || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
      const expected = String(this.courseSelection?.archiveSeason || this.courseSelection?.seasonId || '').replace(/\s/g, '').replace(/[–—]/g, '-').replace('/', '-');
      const level = this.courseSelection?.level || '';
      const course = this.courseSelection?.course || '';
      if (season && expected && season !== expected) continue;
      if (level && record.level && this.normalizeCourseLevel(record.level) !== level) continue;
      if (course && record.course && record.course.trim() !== course) continue;
      const week = Number(record.week);
      if (!Number.isInteger(week) || week < 1 || week > 53) continue;
      const id = String(record.branoId);
      if (!temporaryById.has(id)) temporaryById.set(id, new Set());
      temporaryById.get(id).add(week);
    }

    if (this.filteredBrani.length === 0) {
      this.displayedBrani = [];
      tbody.innerHTML = '';
      DOMUtils.show(emptyState);
      this.updatePagination();
      this.updateStats();
      return;
    }

    DOMUtils.hide(emptyState);

    // Pagina corrente
    const start = (this.currentPage - 1) * this.itemsPerPage;
    const end = start + this.itemsPerPage;
    this.displayedBrani = this.filteredBrani.slice(start, end);

    // Renderizza righe
    tbody.innerHTML = this.displayedBrani
      .map(brano => this.createBranoRow(brano, temporaryById.get(String(brano.id))))
      .join('');

    // Event listeners per click righe
    tbody.querySelectorAll('.brani-row').forEach(row => {
      row.addEventListener('click', async (e) => {
        const branoId = row.dataset.branoId;
        const brano = this.allBrani.find(b => String(b.id) === String(branoId));
        const clickedFlagCell = Boolean(e.target.closest('.col-flag'));
        const clickedVideoIcon = Boolean(e.target.closest('.videoclip-open'));
        const clickedNextCell = Boolean(e.target.closest('.col-next-coreo'));
        const activeNextSelectionId = this.getActiveNextSelectionId();

        if (clickedVideoIcon) {
          return;
        }

        if (clickedNextCell) {
          e.stopPropagation();
          if (this.isVideoOnlyBrano(brano)) {
            Toast.warning('Questa voce si esegue solo dall’icona VideoClip e non puo essere selezionata in NEXT.');
            return;
          }
            if (brano && String(brano.flag || '').toUpperCase() === 'X') {
              Toast.warning('Questo brano non puo essere selezionato in NEXT perche e gia stato eseguito.');
              return;
            }

            if (brano && brano.next_selected) {
              const confirmed = await this.showDeselectionConfirm({
                title: 'Conferma deselezione NEXT',
                message: `Stai per rimuovere la scelta NEXT da ${this.escapeHtml(brano.titolo || brano.coreografia || brano.brano || brano.id || 'questo brano')}.`,
                confirmLabel: 'Deseleziona NEXT'
              });

              if (!confirmed) {
                return;
              }
            }
          this.toggleNextCoreoSelection(branoId);
          return;
        }

        if (clickedFlagCell) {
          if (e.target.matches('.flag-checkbox')) {
            e.target.checked = this.isExecutedBrano(brano);
          }
          if (this.isVideoOnlyBrano(brano)) {
            Toast.warning('Questa voce si esegue solo dall’icona VideoClip e non puo essere marcata come eseguita.');
            return;
          }
          if (brano && String(brano.flag || '').toUpperCase() === 'X') {
            const confirmed = await this.showDeselectionConfirm({
              title: 'Conferma deselezione FLAG',
              message: `Stai per riportare disponibile ${this.escapeHtml(brano.titolo || brano.coreografia || brano.brano || brano.id || 'questo brano')}.`,
              confirmLabel: 'Riporta disponibile'
            });

            if (!confirmed) {
              return;
            }

            this.markAsAvailable(branoId);
            return;
          }

          if (!brano || !brano.next_selected || (activeNextSelectionId && String(branoId) !== String(activeNextSelectionId))) {
            Toast.warning('Per impostare FLAG devi prima selezionare lo stesso brano in NEXT.');
            return;
          }

          try {
            await this.markAsCompleted(branoId);
          } catch (error) {
            logger.error('Errore marcatura brano eseguito', error);
            Toast.error(`Impossibile segnare il brano come eseguito: ${error.message}`);
          }
          return;
        }

        return;
      });
    });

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

    this.updatePagination();
    this.updateStats();
  }

  getActiveNextSelectionId() {
    const activeBrano = this.allBrani.find((item) => Boolean(item.next_selected));
    return activeBrano ? String(activeBrano.id) : null;
  }

  applyNextSelectionPriority(collection) {
    if (!Array.isArray(collection)) return [];

    const activeId = this.getActiveNextSelectionId();
    if (!activeId) return collection;

    const activeBrano = collection.find((item) => String(item.id) === String(activeId));
    if (!activeBrano) return collection;

    const remaining = collection.filter((item) => String(item.id) !== String(activeId));
    return [activeBrano, ...remaining];
  }

  reorderSelectedNextToTop() {
    this.allBrani = this.applyNextSelectionPriority(this.allBrani);

    if (Array.isArray(this.filteredBrani)) {
      this.filteredBrani = this.applyNextSelectionPriority(this.filteredBrani);
    }
  }

  reapplyCurrentOrdering() {
    if (!this.currentSort) {
      this.allBrani = this.applyNextSelectionPriority([...this.allBrani].sort((a, b) => (Number(a.originalIndex) || 0) - (Number(b.originalIndex) || 0)));
      this.filteredBrani = this.applyNextSelectionPriority([...this.filteredBrani].sort((a, b) => (Number(a.originalIndex) || 0) - (Number(b.originalIndex) || 0)));
      return;
    }

    const ascending = this.currentSortDirection !== 'desc';
    this.allBrani = this.sortCollection(this.allBrani, this.currentSort, ascending);
    this.filteredBrani = this.sortCollection(this.filteredBrani, this.currentSort, ascending);
  }

  toggleNextCoreoSelection(branoId) {
    const brano = this.allBrani.find((item) => String(item.id) === String(branoId));
    if (!brano) return;

    if (this.isVideoOnlyBrano(brano)) {
      Toast.warning('Questa voce si esegue solo dall’icona VideoClip e non puo essere selezionata in NEXT.');
      return;
    }

    if (String(brano.flag || '').toUpperCase() === 'X') {
      Toast.warning('NEXT non consentito: il brano e gia stato eseguito.');
      return;
    }

    const isAlreadySelected = Boolean(brano.next_selected);
    const label = this.getNextCoreoLabelForBrano(brano);

    this.allBrani.forEach((item) => {
      item.next_selected = false;
    });

    if (!isAlreadySelected) {
      brano.next_selected = true;
      this.reorderSelectedNextToTop();
      const payload = {
        id: String(brano.id),
        title: label,
        nextValue: label,
        timestamp: Date.now(),
        source: 'next-checkbox',
      };
      Storage.set('bordero_next_coreo_selection', payload);
      this.nextCoreoBroadcastChannel?.postMessage({ type: 'update', payload });
      window.dispatchEvent(new Event('bordero:next-coreo-updated'));
      this.publishNextCoreoToCloud(label);
      Toast.success(`NEXT selezionato: ${label || brano.id}`);
    } else {
      Storage.remove('bordero_next_coreo_selection');
      this.nextCoreoBroadcastChannel?.postMessage({ type: 'clear' });
      window.dispatchEvent(new Event('bordero:next-coreo-updated'));
      this.publishNextCoreoToCloud('--');
      Toast.info('Selezione NEXT rimossa');
    }

    this.reapplyCurrentOrdering();
    this.renderTable();
  }

  async publishNextCoreoToCloud(nextCoreo) {
    try {
      const normalizedNextCoreo = this.getFirstNonEmptyNextCoreoValue(nextCoreo, '--') || '--';
      if (!window.firebaseCloudClient) {
        throw new Error('Client Firebase cloud non disponibile.');
      }
      await window.firebaseCloudClient.publishState({
        nextCoreo: normalizedNextCoreo,
        serata: this.serata || {},
        brani: this.allBrani || []
      });
    } catch (error) {
      logger.warn('Impossibile sincronizzare NEXT sul cloud', error?.message || error);
    }
  }

  /**
   * Crea HTML riga brano
   */
  createBranoRow(brano, temporaryWeeks) {
    const isCompleted = this.isExecutedBrano(brano);
    const completedClass = isCompleted ? 'completed' : '';
    const flagLabel = isCompleted ? 'Ripristina disponibilita' : 'Segna come eseguito (seleziona prima NEXT)';
    const timestamp = brano.timestamp || '';
    const isOnlineRequest = !this.isRichiesteZeroValue(brano.richieste);
    const quickRequest = this.getQuickRequestForBrano(brano);
    const richiesteHighlightClass = !isCompleted
      ? `${isOnlineRequest ? ' richieste-nonzero' : ''}${quickRequest ? ' richieste-quick' : ''}`
      : '';
    const richiesteContent = isOnlineRequest || quickRequest
      ? `<span class="request-source-list">${this.getRequestSourceMarkup(brano)}</span>`
      : this.escapeHtml(brano.richieste || '-');
    const videoButtonDisabledClass = isCompleted ? ' is-disabled' : '';
    const videoButtonDisabledAttr = isCompleted ? ' disabled aria-disabled="true" tabindex="-1"' : '';
    const videoButtonTitle = isCompleted ? 'Brano eseguito: VideoClip non disponibile' : 'Apri VideoClip';
    const videoClipMarker = brano.videoclip
      ? `<button type="button" class="videoclip-open${videoButtonDisabledClass}" data-brano-id="${brano.id}" aria-label="Apri VideoClip per ${String(brano.titolo || brano.id || 'brano')}" title="${videoButtonTitle}"${videoButtonDisabledAttr}>🎬</button>`
      : '-';
    const nextCellValue = brano.next_coreo || brano.nextCoreo || brano['next coreo'] || '';
    const nextSelectionMarker = brano.next_selected ? '<span class="next-choice-icon" aria-label="Scelta NEXT effettuata">✓</span>' : '';
    const tempLabel = temporaryWeeks?.size ? [...temporaryWeeks].sort((a, b) => a - b).join(', ') : '';
    const weekDisplay = tempLabel ? `${brano.course_week || '—'} · ${tempLabel} ⚠ TEMP` : brano.course_week || '-';
    const weekDetails = tempLabel ? `${brano.course_week_details || ''} · TEMP: settimane attribuite arbitrariamente e solo in memoria; non usate nei filtri.` : brano.course_week_details;

    const consoleStatusClass = !isCompleted
      ? this.getConsoleRowStatusClass(brano.consoleStatus)
      : '';

    return `
      <tr class="brani-row ${completedClass} ${consoleStatusClass}" data-brano-id="${brano.id}">
        <td class="col-flag">
          <input type="checkbox" class="flag-checkbox" aria-label="${flagLabel}" title="${flagLabel}"${isCompleted ? ' checked' : ''}${this.isVideoOnlyBrano(brano) ? ' disabled' : ''} />
        </td>
        <td class="col-next-coreo">${brano.next_selected ? nextSelectionMarker : nextCellValue}</td>
        <td class="col-id">${brano.id}</td>
        <td class="col-timestamp">${timestamp}</td>
        <td class="col-coreografia">${brano.titolo || brano.coreografia || '-'}</td>
        <td class="col-autore">${brano.autore}</td>
        <td class="col-titolo-brano">${brano.brano || brano.song || brano.canzone || ''}</td>
        <td class="col-richieste${richiesteHighlightClass}">${richiesteContent}</td>
        <td class="col-livello">${brano.info_livello || '-'}</td>
        <td class="col-settimana" title="${this.escapeHtml(weekDetails || 'Coreografia non prevista nel programma della stagione attiva').replace(/"/g, '&quot;')}">${this.escapeHtml(weekDisplay)}</td>
        <td class="col-coreo-1">${brano.info_coreo_1 || brano.info_coreo || '-'}</td>
        <td class="col-coreo-2">${brano.info_coreo_2 || '-'}</td>
        <td class="col-coreografo">${brano.coreografo || '-'}</td>
        <td class="col-collaboratori" title="${this.escapeHtml(brano.collaboratori || '')}">${brano.collaboratori || '-'}</td>
        <td class="col-videoclip">${videoClipMarker}</td>
      </tr>
    `;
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

    this.allBrani.forEach((brano) => {
      const matched = this.findMatchingVideoFile(brano);
      if (matched) this.videoClipAvailableMap.set(String(brano.id), matched);
    });
  }

  applyVideoClipAvailabilityToBrani() {
    const markerFor = (brano) => this.videoClipAvailableMap.has(String(brano?.id ?? '')) ? '🎬' : '';

    this.allBrani = this.allBrani.map((brano) => ({
      ...brano,
      videoclip: markerFor(brano)
    }));

    this.filteredBrani = this.filteredBrani.map((brano) => ({
      ...brano,
      videoclip: markerFor(brano)
    }));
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

    const rawId = String(brano?.id ?? '').trim();
    if (!/^\d{1,3}$/.test(rawId)) return null;

    const idPrefix = rawId.padStart(3, '0');
    const prefixMatches = this.videoClipCatalog.filter(item => item.prefix === idPrefix);
    if (prefixMatches.length === 1) {
      return prefixMatches[0].fullName;
    }

    if (prefixMatches.length > 1) {
      logger.warn('Match ambiguo: prefisso videoclip duplicato', {
        branoId: brano?.id,
        matches: prefixMatches.map(entry => entry.fullName)
      });
    }

    return null;
  }

  getSelectedDjSoftware() {
    return String(Storage.get('BORDERO_DJ_SOFTWARE', '') || '').trim().toLowerCase();
  }

  isVirtualDjBridgeEnabled() {
    return this.getSelectedDjSoftware() === 'virtualdj';
  }

  async resolveMusicArchiveMatch(brano) {
    const response = await fetch('/api/music-archive/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brano: {
          id: brano?.id,
          titolo: brano?.titolo,
          coreografia: brano?.coreografia,
          brano: brano?.brano,
          autore: brano?.autore
        }
      })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result?.ok) {
      throw new Error(result?.error || `Errore match archivio (HTTP ${response.status})`);
    }

    if (result.status === 'exact' && result.match?.fullPath) {
      return result.match;
    }

    if (result.status === 'ambiguous' && Array.isArray(result.candidates) && result.candidates.length > 0) {
      return this.showMusicMatchSelection(brano, result.candidates, {
        message: `Match ambiguo per "${brano?.titolo || brano?.coreografia || brano?.brano || brano?.id || 'brano selezionato'}". Seleziona il file corretto da eseguire.`
      });
    }

    return this.showManualMusicMatchSelection(brano);
  }

  async fetchMusicArchiveFilesForSelection() {
    const response = await fetch('/api/music-archive/status', { cache: 'no-store' });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok || !payload?.ok) {
      throw new Error(payload?.error || `Errore archivio audio (HTTP ${response.status})`);
    }

    return Array.isArray(payload.files) ? payload.files : [];
  }

  rankMusicArchiveCandidates(brano, files) {
    const profile = this.buildBranoMatchProfile(brano);
    const mapped = (Array.isArray(files) ? files : []).map((file) => {
      const fileName = String(file?.fileName || '').trim();
      const relativePath = String(file?.relativePath || '').trim();
      const fullPath = String(file?.fullPath || '').trim();
      const fallbackName = relativePath.split(/[\\/]/).pop() || fullPath.split(/[\\/]/).pop() || 'File audio';
      const effectiveFileName = fileName || fallbackName;
      const baseName = String(file?.baseName || '').trim() || effectiveFileName.replace(/\.[^.]+$/, '');
      const parsed = this.parseVideoFileReference(baseName);
      const normalizedName = this.normalizeForMatch(parsed.name || baseName);
      const tokens = this.tokenizeForMatch(normalizedName);
      const score = this.scoreVideoCandidate(profile, {
        prefix: parsed.prefix || '',
        normalizedName,
        tokens
      });

      return {
        fullPath,
        relativePath: relativePath || effectiveFileName,
        fileName: effectiveFileName,
        score
      };
    }).filter((entry) => entry.fullPath);

    mapped.sort((left, right) => {
      const scoreDiff = (Number(right.score) || 0) - (Number(left.score) || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return String(left.relativePath || '').localeCompare(String(right.relativePath || ''), 'it');
    });

    return mapped.slice(0, 120);
  }

  async showManualMusicMatchSelection(brano) {
    let files = [];
    try {
      files = await this.fetchMusicArchiveFilesForSelection();
    } catch (error) {
      logger.warn('Impossibile ottenere archivio audio per selezione manuale', error);
      Toast.error(`Errore archivio audio: ${error?.message || error}`);
      return null;
    }

    if (!files.length) {
      Toast.warning('Archivio audio vuoto: nessun file disponibile per la selezione manuale.');
      return null;
    }

    const rankedCandidates = this.rankMusicArchiveCandidates(brano, files);
    if (!rankedCandidates.length) {
      Toast.warning('Nessun file disponibile per la selezione manuale.');
      return null;
    }

    const title = brano?.titolo || brano?.coreografia || brano?.brano || brano?.id || 'brano selezionato';
    return this.showMusicMatchSelection(brano, rankedCandidates, {
      message: `Nessun match automatico affidabile per "${title}". Seleziona manualmente il file audio dall'archivio.`
    });
  }

  getConsoleStatusElement() {
    return document.getElementById('console-status-signal');
  }

  getConsoleRowStatusClass(status) {
    const normalized = String(status || '').trim().toLowerCase();
    if (normalized === 'playing') return 'console-row-playing';
    if (normalized === 'prepared' || normalized === 'loaded') return 'console-row-prepared';
    if (normalized === 'error') return 'console-row-error';
    if (normalized === 'available') return 'console-row-available';
    return '';
  }

  updateConsoleStatus(state = 'idle', deckNumber = null, label = 'STATO CONSOLE') {
    const element = this.getConsoleStatusElement();
    if (!element) return;

    element.dataset.state = state;
    element.setAttribute('aria-label', label);
    element.title = label;
    const textNode = element.querySelector('.console-status-text');
    if (textNode) {
      textNode.textContent = deckNumber ? `${state === 'live' ? '▶' : state === 'warning' ? '♪' : '✓'} DECK ${deckNumber}` : label;
    } else {
      element.textContent = deckNumber ? `✓ DECK ${deckNumber}` : label;
    }
  }

  getTrackedConsoleBrano() {
    return this.allBrani.find((item) => item && item.consoleDeck);
  }

  resolveDeckPlaybackState(deckState) {
    if (!deckState || typeof deckState !== 'object') return 'error';
    if (deckState.isPlaying) return 'playing';
    if (deckState.hasTrack || deckState.isPaused) return 'prepared';
    return 'available';
  }

  mapPlaybackStateToConsoleButtonState(playbackState) {
    const normalized = String(playbackState || '').trim().toLowerCase();
    if (normalized === 'playing') return 'live';
    if (normalized === 'prepared') return 'warning';
    if (normalized === 'error') return 'error';
    return 'idle';
  }

  setDeckLoadButtonState(deckNumber, state = 'unknown') {
    const button = document.getElementById(deckNumber === 2 ? 'btn-load-deck-2' : 'btn-load-deck-1');
    if (!button) return;

    const normalizedState = String(state || '').trim().toLowerCase();
    button.dataset.deckState = normalizedState;
  }

  async refreshDeckLoadButtonsState() {
    if (!this.isVirtualDjBridgeEnabled()) {
      this.setDeckLoadButtonState(1, 'unknown');
      this.setDeckLoadButtonState(2, 'unknown');
      return [1, 2].map((deck) => ({ deck, unavailable: true }));
    }

    try {
      const [deck1, deck2] = await Promise.all([
        this.queryVirtualDjDeckState(1),
        this.queryVirtualDjDeckState(2)
      ]);

      const mapState = (deckState) => {
        if (!deckState || deckState.unavailable) {
          return 'unknown';
        }

        return deckState.isPlaying ? 'playing' : 'ready';
      };

      this.setDeckLoadButtonState(1, mapState(deck1));
      this.setDeckLoadButtonState(2, mapState(deck2));
      return [deck1, deck2];
    } catch (error) {
      logger.warn('Errore aggiornamento stato tasti deck', error);
      this.setDeckLoadButtonState(1, 'unknown');
      this.setDeckLoadButtonState(2, 'unknown');
      return [1, 2].map((deck) => ({ deck, unavailable: true }));
    }
  }

  applyTrackedBranoPlaybackState(branoId, deckNumber, playbackState) {
    let hasChanged = false;

    this.allBrani.forEach((item) => {
      const isTarget = String(item.id) === String(branoId);
      const nextStatus = isTarget ? playbackState : '';
      const nextDeck = isTarget ? String(deckNumber) : null;

      if (item.consoleStatus !== nextStatus || item.consoleDeck !== nextDeck) {
        item.consoleStatus = nextStatus;
        item.consoleDeck = nextDeck;
        hasChanged = true;
      }
    });

    return hasChanged;
  }

  ensureVirtualDjCompletionTracker(branoId, deckNumber) {
    const normalizedBranoId = String(branoId || '');
    const normalizedDeck = Number(deckNumber) === 2 ? 2 : 1;

    if (
      !this.virtualDjCompletionTracker ||
      String(this.virtualDjCompletionTracker.branoId) !== normalizedBranoId ||
      Number(this.virtualDjCompletionTracker.deckNumber) !== normalizedDeck
    ) {
      this.virtualDjCompletionTracker = {
        branoId: normalizedBranoId,
        deckNumber: normalizedDeck,
        hasSeenPlaying: false
      };
    }

    return this.virtualDjCompletionTracker;
  }

  clearVirtualDjCompletionTracker() {
    this.virtualDjCompletionTracker = null;
  }

  finalizeBranoAsCompleted(brano, options = {}) {
    if (!brano) return false;
    if (this.isVideoOnlyBrano(brano)) return false;
    if (String(brano.flag || '').toUpperCase() === 'X') return false;

    const wasNextSelected = Boolean(brano.next_selected);

    if (wasNextSelected) {
      this.allBrani.forEach((item) => {
        item.next_selected = false;
      });
      Storage.remove('bordero_next_coreo_selection');
      this.nextCoreoBroadcastChannel?.postMessage({ type: 'clear' });
      window.dispatchEvent(new Event('bordero:next-coreo-updated'));
    }

    this.allBrani.forEach((item) => {
      item.consoleStatus = '';
      item.consoleDeck = null;
    });

    const normalizedId = String(brano.id);
    const branoInAll = this.allBrani.find((item) => String(item.id) === normalizedId);
    if (!branoInAll) return false;

    branoInAll.flag = 'X';
    branoInAll.eseguito = 'X';
    branoInAll.executed = true;
    branoInAll.timestamp = DateUtils.formatDate(new Date());

    const index = this.allBrani.indexOf(branoInAll);
    if (index > -1) {
      this.allBrani.splice(index, 1);
      this.allBrani.push(branoInAll);
    }

    this.reorderBraniByOriginalIndex();
    Storage.set(BORDERO_CONFIG.CACHE_KEY_BRANI, this.allBrani);
    this.autoSaveSerata();

    this.lastActionTime = new Date();
    this.updateLastActionTime();
    this.clearVirtualDjCompletionTracker();

    logger.info(`Brano ${normalizedId} marcato come completato`, {
      source: options.source || 'manual'
    });
    Toast.success(options.toastMessage || `✓ "${branoInAll.titolo}" completato`);

    this.applyFilters();
    return true;
  }

  async refreshVirtualDjConsoleState(deckStates = null) {
    if (!this.isVirtualDjBridgeEnabled()) {
      this.updateConsoleStatus('idle', null, 'STATO CONSOLE');
      return;
    }

    const trackedBrano = this.getTrackedConsoleBrano();
    const trackedDeckNumber = trackedBrano ? (Number(trackedBrano.consoleDeck) === 2 ? 2 : 1) : null;
    try {
      const currentDeckStates = Array.isArray(deckStates) && deckStates.length === 2
        ? deckStates
        : await Promise.all([1, 2].map((deck) => this.queryVirtualDjDeckState(deck)));
      const trackedDeckState = trackedDeckNumber ? currentDeckStates[trackedDeckNumber - 1] : null;

      const rowChanged = trackedBrano && !trackedDeckState?.unavailable
        ? this.applyTrackedBranoPlaybackState(
          trackedBrano.id,
          trackedDeckNumber,
          this.resolveDeckPlaybackState(trackedDeckState)
        )
        : false;

      // Il pulsante descrive la console nel suo complesso, anche quando il brano
      // non è stato caricato da questa pagina o non è associato a una riga.
      const activeDecks = currentDeckStates
        .filter((deckState) => !deckState.unavailable && (deckState.isPlaying || deckState.hasTrack || deckState.isPaused))
        .sort((a, b) => Number(b.isPlaying) - Number(a.isPlaying));
      const statusDeck = activeDecks[0] || (trackedDeckState && !trackedDeckState.unavailable ? trackedDeckState : null);

      if (!statusDeck && currentDeckStates.every((deckState) => deckState.unavailable)) {
        this.updateConsoleStatus('error', null, 'CONSOLE NON RAGGIUNGIBILE');
      } else if (!statusDeck && currentDeckStates.some((deckState) => deckState.unavailable)) {
        this.updateConsoleStatus('error', null, 'STATO CONSOLE PARZIALE');
      } else if (!statusDeck) {
        this.updateConsoleStatus('idle', null, 'CONSOLE PRONTA');
      } else {
        const playbackState = this.resolveDeckPlaybackState(statusDeck);
        this.updateConsoleStatus(
          this.mapPlaybackStateToConsoleButtonState(playbackState),
          statusDeck.deck,
          `DECK ${statusDeck.deck}`
        );
      }

      if (rowChanged) this.renderTable();
    } catch (error) {
      logger.warn('Errore aggiornamento stato console VirtualDJ', error);
      const rowChanged = trackedBrano
        ? this.applyTrackedBranoPlaybackState(trackedBrano.id, trackedDeckNumber, 'error')
        : false;
      this.updateConsoleStatus('error', null, 'ERRORE STATO CONSOLE');
      if (rowChanged) this.renderTable();
    }
  }

  setupVirtualDjConsolePolling() {
    if (this.virtualDjConsolePollTimer) {
      clearInterval(this.virtualDjConsolePollTimer);
      this.virtualDjConsolePollTimer = null;
    }

    const runPoll = async () => {
      if (this.virtualDjConsolePollInProgress) {
        return;
      }

      this.virtualDjConsolePollInProgress = true;
      try {
        const deckStates = await this.refreshDeckLoadButtonsState();
        await this.refreshVirtualDjConsoleState(deckStates);
      } finally {
        this.virtualDjConsolePollInProgress = false;
      }
    };

    runPoll().catch(() => null);

    this.virtualDjConsolePollTimer = setInterval(() => {
      runPoll().catch(() => null);
    }, 2000);

    window.addEventListener('pagehide', () => {
      if (this.virtualDjConsolePollTimer) {
        clearInterval(this.virtualDjConsolePollTimer);
        this.virtualDjConsolePollTimer = null;
      }
    }, { once: true });
  }

  async queryVirtualDjDeckState(deckNumber) {
    const targetDeck = Number(deckNumber) || 1;
    const scripts = [
      `deck ${targetDeck} get_loaded`,
      `deck ${targetDeck} get_play`,
      `deck ${targetDeck} get_pause`,
      `deck ${targetDeck} get_time_remain`
    ];

    let hasTrack = null;
    let isPlaying = null;
    let isPaused = null;
    let failedRequests = 0;
    let timeRemainSeconds = null;

    for (const script of scripts) {
      try {
        const response = await this.queryVirtualDjScript(script, 2500);
        const normalized = String(response || '').trim().toLowerCase();
        const positive = normalized === 'true' || normalized === '1' || normalized === 'yes';

        if (script.includes('get_loaded')) {
          hasTrack = positive;
        } else if (script.includes('get_play')) {
          isPlaying = positive;
        } else if (script.includes('get_pause')) {
          isPaused = positive;
        } else if (script.includes('get_time_remain')) {
          const parsed = this.parseVirtualDjTimeValue(response);
          if (Number.isFinite(parsed)) {
            timeRemainSeconds = parsed;
          }
        }
      } catch (error) {
        failedRequests += 1;
        logger.warn('Impossibile interrogare stato deck VirtualDJ', { deck: targetDeck, error: error?.message || error });
      }
    }

    return {
      deck: targetDeck,
      hasTrack,
      isPlaying,
      isPaused,
      timeRemainSeconds,
      unavailable: hasTrack === null || isPlaying === null || isPaused === null,
      isEmpty: hasTrack === false,
      isActive: isPlaying === true || isPaused === true || hasTrack === true,
      failedRequests
    };
  }

  parseVirtualDjTimeValue(rawValue) {
    const text = String(rawValue || '').trim();
    if (!text) return null;

    const numeric = Number(text.replace(',', '.'));
    if (Number.isFinite(numeric)) {
      return numeric;
    }

    const mmssMatch = text.match(/^-?(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
    if (!mmssMatch) {
      return null;
    }

    const first = Number(mmssMatch[1] || 0);
    const second = Number(mmssMatch[2] || 0);
    const third = Number(mmssMatch[3] || 0);

    if (Number.isNaN(first) || Number.isNaN(second) || Number.isNaN(third)) {
      return null;
    }

    if (mmssMatch[3] !== undefined) {
      return (first * 3600) + (second * 60) + third;
    }

    return (first * 60) + second;
  }

  async ensureVirtualDjRuntime() {
    const candidateBases = ['http://localhost:8080', 'http://127.0.0.1:8080', 'https://localhost:8080', 'https://127.0.0.1:8080'];

    try {
      const response = await fetch('/api/vdj/ensure-running', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: candidateBases[0],
          baseUrls: candidateBases.join(','),
          timeoutMs: 15000
        }),
        cache: 'no-store'
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || `VirtualDJ non disponibile (HTTP ${response.status})`);
      }

      return payload;
    } catch (error) {
      logger.warn('Impossibile avviare VirtualDJ automaticamente', error);
      return { ok: false, started: false, error: error?.message || String(error) };
    }
  }

  async queryVirtualDjScript(script, timeoutMs = 2500) {
    const candidateBases = ['http://localhost:8080', 'http://127.0.0.1:8080', 'https://localhost:8080', 'https://127.0.0.1:8080'];
    await this.ensureVirtualDjRuntime();

    const url = new URL('/api/vdj/proxy', window.location.origin);
    url.searchParams.set('baseUrl', candidateBases[0]);
    url.searchParams.set('baseUrls', candidateBases.join(','));
    url.searchParams.set('endpoint', '/execute');
    url.searchParams.set('script', script);
    url.searchParams.set('timeoutMs', String(timeoutMs));

    const response = await fetch(url.toString(), { cache: 'no-store' });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`VirtualDJ ha risposto con HTTP ${response.status}: ${text}`);
    }

    return text;
  }

  async selectBestDeckForLoad(preferredDeck = null) {
    if (Number.isInteger(preferredDeck) && preferredDeck >= 1 && preferredDeck <= 2) {
      return preferredDeck;
    }

    const states = await Promise.all([1, 2].map((deck) => this.queryVirtualDjDeckState(deck)));
    const emptyDeck = states.find((state) => state.isEmpty);
    if (emptyDeck) {
      return emptyDeck.deck;
    }

    const notPlayingDeck = states.find((state) => !state.isPlaying);
    if (notPlayingDeck) {
      return notPlayingDeck.deck;
    }

    return states[0]?.deck || 1;
  }

  markBranoConsoleFeedback(branoId, deckNumber) {
    const brano = this.allBrani.find((item) => String(item.id) === String(branoId));
    if (!brano) return;

    this.allBrani.forEach((item) => {
      item.consoleStatus = '';
      item.consoleDeck = null;
    });

    if (brano) {
      brano.consoleStatus = 'prepared';
      brano.consoleDeck = String(deckNumber);
    }

    this.virtualDjCompletionTracker = {
      branoId: String(branoId),
      deckNumber: Number(deckNumber) === 2 ? 2 : 1,
      hasSeenPlaying: false
    };

    this.renderTable();
  }

  async loadSelectedBranoToDeck(deckNumber) {
    const requestedDeck = Number(deckNumber) === 2 ? 2 : 1;
    const fallbackDeck = requestedDeck === 1 ? 2 : 1;
    const brano = this.allBrani.find((item) => Boolean(item.next_selected));
    if (!brano) {
      Toast.warning('Seleziona prima un brano in NEXT per caricarlo su VirtualDJ.');
      return;
    }

    try {
      let targetDeck = requestedDeck;
      const requestedDeckState = await this.queryVirtualDjDeckState(requestedDeck);

      if (requestedDeckState.isPlaying) {
        const confirmed = await this.showDeselectionConfirm({
          title: `Deck ${requestedDeck} in riproduzione`,
          message: `Il Deck ${requestedDeck} e attualmente in PLAY. Vuoi caricare il brano sull'altro deck (Deck ${fallbackDeck})?`,
          confirmLabel: `Si, usa Deck ${fallbackDeck}`
        });

        if (!confirmed) {
          Toast.info('Caricamento annullato dal DJ.');
          return;
        }

        const fallbackDeckState = await this.queryVirtualDjDeckState(fallbackDeck);
        if (fallbackDeckState.isPlaying) {
          Toast.warning(`Impossibile caricare: anche il Deck ${fallbackDeck} e in PLAY.`);
          return;
        }

        targetDeck = fallbackDeck;
      }

      const selectedFile = await this.resolveMusicArchiveMatch(brano);
      if (!selectedFile?.fullPath) {
        Toast.warning('Nessun file selezionato: caricamento annullato.');
        return;
      }

      await this.sendFileToVirtualDj(selectedFile.fullPath, targetDeck);
      this.updateConsoleStatus('live', targetDeck, `✓ DECK ${targetDeck}`);
      this.markBranoConsoleFeedback(brano.id, targetDeck);
      await this.refreshVirtualDjConsoleState();
      Toast.success(`✓ Caricato su Deck ${targetDeck}: ${selectedFile.fileName || selectedFile.relativePath || selectedFile.fullPath}`);
    } catch (error) {
      logger.error('Errore caricamento brano su VirtualDJ', error);
      this.updateConsoleStatus('warning', null, 'ERRORE');
      Toast.error(`Errore VirtualDJ: ${error?.message || error}`);
    }
  }

  async sendFileToVirtualDj(filePath, deckNumber = null) {
    const safePath = String(filePath || '').trim().replace(/"/g, '\\"');
    if (!safePath) return false;

    const explicitDeck = Number(deckNumber);
    const targetDeck = Number.isInteger(explicitDeck) && explicitDeck >= 1 && explicitDeck <= 2
      ? explicitDeck
      : await this.selectBestDeckForLoad(null);
    const script = `deck ${targetDeck} load "${safePath}"`;
    const url = new URL('/api/vdj/proxy', window.location.origin);
    const candidateBases = ['http://localhost:8080', 'http://127.0.0.1:8080', 'https://localhost:8080', 'https://127.0.0.1:8080'];
    url.searchParams.set('baseUrl', candidateBases[0]);
    url.searchParams.set('baseUrls', candidateBases.join(','));
    url.searchParams.set('endpoint', '/execute');
    url.searchParams.set('script', script);

    const response = await fetch(url.toString(), { cache: 'no-store' });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`VirtualDJ ha risposto con HTTP ${response.status}: ${text}`);
    }

    return { ok: true, deck: targetDeck };
  }

  /**
   * Marca brano come completato (X) e fa scivolare al fondo
   */
  async markAsCompleted(branoId) {
    const brano = this.allBrani.find(b => String(b.id) === String(branoId));
    if (!brano) return;

    if (this.isVideoOnlyBrano(brano)) {
      Toast.warning('Questa voce si esegue solo dall’icona VideoClip e non puo essere marcata come eseguita.');
      return;
    }

    if (!brano.next_selected) {
      Toast.warning('FLAG non consentito: seleziona prima questo brano in NEXT.');
      return;
    }

    this.finalizeBranoAsCompleted(brano, { source: 'manual' });
  }

  /**
   * Ripristina brano disponibile annullando la flag X
   */
  markAsAvailable(branoId) {
    const brano = this.allBrani.find(b => String(b.id) === String(branoId));
    if (!brano) return;

    if (String(brano.flag || '').toUpperCase() !== 'X') {
      return;
    }

    brano.flag = '';
    brano.eseguito = '';
    brano.executed = false;
    brano.timestamp = '';

    this.reorderBraniByOriginalIndex();
    Storage.set(BORDERO_CONFIG.CACHE_KEY_BRANI, this.allBrani);
    this.autoSaveSerata({ allowUnmarkIds: [String(branoId)] });

    this.lastActionTime = new Date();
    this.updateLastActionTime();

    logger.info(`Brano ${branoId} ripristinato come disponibile`);
    Toast.info(`✓ "${brano.titolo}" riportato disponibile`);

    this.applyFilters();
  }

  /**
   * Update buttons stato
   */
  updateSortButtons() {
    const buttons = ['btn-sort-id', 'btn-sort-coreografo', 'btn-sort-autore', 'btn-sort-richieste'];
    buttons.forEach(btnId => {
      const btn = document.getElementById(btnId);
      const fieldName = btnId.replace('btn-sort-', '');
      if (btn) {
        if (this.currentSort === fieldName) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      }
    });
  }

  updateColumnHeaderSortState() {
    const headers = document.querySelectorAll('#brani-table thead th[data-col]');
    headers.forEach((header) => {
      const field = header.dataset.col || '';
      const isFilterOnly = header.dataset.filterOnly === 'true';
      const isSortActive = this.currentSort === field;
      const isFilterActive = Boolean(this.currentFilters[field]);
      header.classList.toggle('active-sort', isSortActive);
      header.classList.toggle('active-filter', isFilterActive);
      header.setAttribute('aria-pressed', (isSortActive || isFilterActive) ? 'true' : 'false');
      if (!isFilterOnly) {
        header.setAttribute('aria-sort', isSortActive
          ? (this.currentSortDirection === 'desc' ? 'descending' : 'ascending') : 'none');
      }
    });
  }

  updateFilterButtons() {
    const buttons = [
      { id: 'btn-filter-coreografia', key: 'info_livello' },
      { id: 'btn-filter-settimana', key: 'course_week' },
      { id: 'btn-filter-next', key: 'next_coreo' },
      { id: 'btn-filter-livello', key: 'coreografo' },
      { id: 'btn-filter-altro', key: 'autore' },
      { id: 'btn-filter-richieste', key: 'richieste' },
    ];

    buttons.forEach(({ id, key }) => {
      const btn = document.getElementById(id);
      if (btn) {
        const isActive = Boolean(this.currentFilters[key]);
        btn.classList.toggle('active', isActive);
        btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
      }
    });
  }

  updateSearchButtons() {
    const buttons = [
      { id: 'btn-search-general', mode: 'general' },
      { id: 'btn-search-title', mode: 'title' },
      { id: 'btn-search-id', mode: 'id' },
      { id: 'btn-search-song-title', mode: 'songTitle' },
    ];

    buttons.forEach(({ id, mode }) => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.classList.toggle('active', this.searchMode === mode);
      }
    });
    // Update the visible list of fields used by the current search mode
    this.updateSearchFieldsUI();
  }

  updateSearchPlaceholder() {
    const searchBox = document.getElementById('search-box');
    const searchLabel = document.querySelector('.search-group .search-label');
    if (!searchBox && !searchLabel) return;

    const labels = {
      general: 'RICERCA GENERALE',
      title: 'RICERCA PER COREOGRAFIA',
      songTitle: 'RICERCA PER TITOLO BRANO',
      id: 'RICERCA PER ID'
    };

    const placeholders = {
      general: '🔍 Cerca in tutti i campi del tabellone e del database...',
      title: '🔍 Cerca per coreografia...',
      songTitle: '🔍 Cerca per titolo brano...',
      id: '🔍 Cerca per ID...'
    };

    if (searchLabel) {
      searchLabel.textContent = labels[this.searchMode] || labels.general;
    }

    if (searchBox) {
      searchBox.placeholder = placeholders[this.searchMode] || placeholders.general;
    }
  }

  updateSearchFieldsUI() {
    const container = document.getElementById('search-fields-info');
    if (!container) return;

    let fields = [];
    if (this.searchMode === 'title') {
      fields = ['coreografia'];
    } else if (this.searchMode === 'songTitle') {
      fields = ['brano'];
    } else if (this.searchMode === 'id') {
      fields = ['id'];
    } else {
      fields = BORDERO_GENERAL_SEARCH_FIELDS;
    }

    const readable = fields.map((field) => BORDERO_SEARCH_FIELD_LABELS[field] || field).join(', ');
    container.textContent = `Campi cercati: ${readable}`;
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = String(text ?? '');
    return div.innerHTML;
  }

  async syncRichiesteFromGoogle() {
    const button = document.getElementById('btn-sync-richieste-google');
    const initialText = button?.textContent || '🔄 SYNC RICHIESTE GOOGLE';

    try {
      if (button) {
        button.disabled = true;
        button.textContent = '⏳ SYNC IN CORSO...';
      }

      const response = await fetch('/api/bordero/sync-google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store'
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || payload?.summary?.error || 'Sincronizzazione Google non riuscita');
      }

      await this.refreshFromCurrentData({ silent: true, source: 'manual-google-sync' });

      const sheetResult = Array.isArray(payload?.summary?.results)
        ? payload.summary.results.find((item) => String(item?.sheet || '').toLowerCase() === 'accoda 8+12')
        : null;
      const syncedRows = Number(sheetResult?.rows || 0);
      const syncedMessage = syncedRows > 0
        ? `✓ Sync completato: ${syncedRows} righe aggiornate da Google`
        : '✓ Sync Google completato';
      Toast.success(syncedMessage);
    } catch (error) {
      logger.error('Errore sync richieste Google', error);
      Toast.error(`Errore sync richieste: ${error.message || error}`);
    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = initialText;
      }
    }
  }

  /**
   * Pagination
   */
  updatePagination() {
    const totalPages = Math.ceil(this.filteredBrani.length / this.itemsPerPage);
    const info = document.getElementById('pagination-info');
    if (info) {
      info.textContent = `Pagina ${this.currentPage} di ${totalPages}`;
    }

    const totalPagesSafe = Math.max(totalPages, 1);

    // Disable buttons
    document.getElementById('btn-first-page').disabled = this.currentPage === 1 || totalPages <= 1;
    document.getElementById('btn-prev-page').disabled = this.currentPage === 1 || totalPages <= 1;
    document.getElementById('btn-next-page').disabled = this.currentPage === totalPagesSafe || totalPages <= 1;
    document.getElementById('btn-last-page').disabled = this.currentPage === totalPagesSafe || totalPages <= 1;
  }

  goToPage(pageNumber) {
    const totalPages = Math.ceil(this.filteredBrani.length / this.itemsPerPage);
    if (totalPages <= 0) return;

    const targetPage = Math.min(Math.max(1, pageNumber), totalPages);
    if (targetPage === this.currentPage) return;

    this.currentPage = targetPage;
    this.renderTable();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  firstPage() {
    this.goToPage(1);
  }

  prevPage() {
    if (this.currentPage > 1) {
      this.currentPage--;
      this.renderTable();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  nextPage() {
    const totalPages = Math.ceil(this.filteredBrani.length / this.itemsPerPage);
    if (this.currentPage < totalPages) {
      this.currentPage++;
      this.renderTable();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  lastPage() {
    const totalPages = Math.ceil(this.filteredBrani.length / this.itemsPerPage);
    this.goToPage(totalPages);
  }

  /**
   * Statistiche live
   */
  updateStats() {
    const total = this.allBrani.length;
    const requested = this.getUniqueRequestedBrani(this.allBrani);
    const completed = this.allBrani.filter((brano) => this.isExecutedBrano(brano)).length;
    const pending = total - completed;
    const hidden = typeof getHiddenBraniByTitle === 'function'
      ? getHiddenBraniByTitle(this.allBrani, { isExecuted: (brano) => this.isExecutedBrano(brano) }).length
      : 0;

    document.getElementById('stat-total').textContent = total;
    document.getElementById('stat-requested').textContent = requested.length;
    document.getElementById('stat-completed').textContent = `${completed} (${total > 0 ? Math.round((completed / total) * 100) : 0}%)`;
    document.getElementById('stat-pending').textContent = pending;
    const hiddenEl = document.getElementById('stat-hidden');
    if (hiddenEl) hiddenEl.textContent = hidden;
    const hiddenBadge = document.getElementById('hidden-count-badge');
    if (hiddenBadge) hiddenBadge.textContent = `(${hidden})`;
    const executedBadge = document.getElementById('executed-count-badge');
    if (executedBadge) executedBadge.textContent = `(${completed})`;
    const requestedBadge = document.getElementById('requested-count-badge');
    if (requestedBadge) requestedBadge.textContent = `(${requested.length})`;
    this.updatePreselectedCount();
    this.updateRichiesteAlertState();
    this.updateExecutedBottomModeBadge();

    window.dispatchEvent(new CustomEvent('bordero:stats-updated', {
      detail: { total, requested: requested.length, completed, pending, hidden }
    }));
  }

  updatePreselectedCount() {
    const badge = document.getElementById('preselected-count-badge');
    const stat = document.getElementById('stat-preselected');
    if (!badge && !stat) return;
    let count = 0;
    try {
      const saved = JSON.parse(localStorage.getItem('bordero.dj-preselezione.v1') || 'null');
      const active = saved?.playlists?.find((playlist) => playlist.id === saved.selectedPlaylistId);
      count = Array.isArray(active?.tracks) ? active.tracks.length : 0;
    } catch (error) {
      logger.warn('Impossibile aggiornare il conteggio dei brani preselezionati', error);
    }
    if (badge) badge.textContent = `(${count})`;
    if (stat) stat.textContent = count;
  }

  updateRichiesteAlertState() {
    const richiesteButton = document.getElementById('btn-filter-richieste');
    if (!richiesteButton) return;

    const withNonZeroRichieste = this.getUniqueRequestedBrani(this.allBrani);
    const hasPendingWithRichieste = withNonZeroRichieste.some((brano) => !this.isExecutedBrano(brano));

    richiesteButton.classList.toggle('btn-richieste-alert', hasPendingWithRichieste);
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

  updateExecutedBottomModeBadge() {
    const modeEl = document.getElementById('stat-executed-bottom-mode');
    if (!modeEl) return;

    const isOn = Boolean(this.keepExecutedAtBottom);
    modeEl.textContent = isOn ? 'ON' : 'OFF';
    modeEl.classList.toggle('mode-on', isOn);
    modeEl.classList.toggle('mode-off', !isOn);
  }

  updateLastActionTime() {
    const el = document.getElementById('stat-last-action');
    if (el && this.lastActionTime) {
      el.textContent = DateUtils.formatTime(this.lastActionTime);
    }
  }

  /**
   * Export serata a CSV SIAE (solo brani eseguiti)
   * Replica la macro VBA: salva UTF-8 in C:\VSC_SIAE e scarica il file generato.
   */
  async exportSerataToSIAE() {
    const completed = this.allBrani.filter((brano) => this.isExecutedBrano(brano));
    const evento = this.serata?.evento || '';

    if (completed.length === 0) {
      Toast.warning('Nessun brano eseguito da esportare');
      return true;
    }

    try {
      if (!(await window.SiaeDialog.askPassword())) return false;
      const siaeModel = await window.SiaeDialog.chooseModel();
      if (!siaeModel) return false;
      const order = await window.SiaeDialog.chooseOrder();
      if (!order) return false;
      const includeDuration = siaeModel === '107/C';
      const exportCandidates = [
        'http://localhost:5500/api/bordero/export-siae',
        'http://127.0.0.1:5500/api/bordero/export-siae',
        window.location.origin.replace(/:\d+$/, '') + ':5500/api/bordero/export-siae',
        window.location.origin + '/api/bordero/export-siae',
        '/api/bordero/export-siae',
      ];

      let result = null;
      let lastError = null;

      for (const endpoint of exportCandidates) {
        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              brani: completed,
              evento,
              order,
              model: siaeModel,
              includeDuration
            }),
          });

          const candidateResult = await response.json().catch(() => ({}));
          if (!response.ok || !candidateResult.ok) {
            throw new Error(candidateResult.error || `Errore HTTP ${response.status}`);
          }

          result = candidateResult;
          break;
        } catch (candidateError) {
          lastError = candidateError;
        }
      }

      if (!result) {
        throw lastError || new Error('Errore durante la generazione del file SIAE');
      }

      logger.info(`Esportati ${result.count || completed.length} brani in formato SIAE`, result);
      Toast.success(`✓ File SIAE generato in C:\\VSC_SIAE\\: ${result.fileName}`);
      return true;
    } catch (error) {
      logger.error('Errore export SIAE Bordero', error);
      Toast.error(error.message || 'Errore durante export SIAE');
      return false;
    }
  }

  /**
   * Salva automaticamente la serata ogni volta che viene marcato un brano
   */
  autoSaveSerata(options = {}) {
    const serataData = {
      dj: this.serata.dj,
      data: this.serata.data,
      luogo: this.serata.luogo,
      evento: this.serata.evento,
    };
    
    dataLoader.saveCurrentSerata(serataData, this.allBrani, options);
    this.publishCloudState();
  }

  async publishCloudState() {
    try {
      const nextSelection = Storage.get('bordero_next_coreo_selection', null);
      const nextCoreo = this.getFirstNonEmptyNextCoreoValue(nextSelection?.title, nextSelection?.nextValue, '--') || '--';
      if (!window.firebaseCloudClient) {
        throw new Error('Client Firebase cloud non disponibile.');
      }
      await window.firebaseCloudClient.publishState({
        nextCoreo,
        serata: this.serata || {}
      });
    } catch (error) {
      logger.warn('Impossibile sincronizzare lo stato serata sul cloud', error?.message || error);
    }
  }

  /**
   * Termina la serata corrente e archivia (salva cronologia)
   */
  async finishSerata() {
    if (await window.AppDialog.confirm('Vuoi terminare e archiviare questa serata?')) {
      const serataData = {
        dj: this.serata.dj || 'Unknown',
        data: this.serata.data,
        luogo: this.serata.luogo || 'Unknown',
        evento: this.serata.evento || 'Event',
      };

      // Esporta SIAE prima del reset: senza file si procede solo su conferma esplicita
      if (!(await this.exportSerataToSIAE()) && !(await window.SiaeDialog.confirmFinishWithoutFile())) {
        return;
      }

      // Archivia
      dataLoader.archiveCurrentSerata(serataData, this.allBrani);

      // RESET: riporta tutti i brani eseguiti al loro stato disponibile
      try {
        this.allBrani = this.allBrani.map(b => ({
          ...b,
          flag: '',
          eseguito: false,
          executed: false,
          timestamp: '',
          availability_restored: false,
        }));

        // Ripristina ordine originale (brani disponibili prima, eseguiti dopo)
        if (typeof this.reorderBraniByOriginalIndex === 'function') {
          this.reorderBraniByOriginalIndex();
        }

        // Persisti i brani puliti; i metadati persistenti vengono salvati nel reset seguente.
        dataLoader.saveCurrentSerata(this.serata, this.allBrani, { resetExecuted: true });
        Storage.set(BORDERO_CONFIG.CACHE_KEY_BRANI, this.allBrani);

        Toast.info('Stato brani ripristinato per nuova serata');
      } catch (e) {
        logger.error('Errore durante il reset degli stati dei brani', e);
        Toast.error('Errore nel reset dei brani: ' + e.message);
      }

      // Resetta metadata serata (campi input)
      this.resetSerataMetaFields();

      // Aggiorna UI e statistiche
      this.applyFilters();
      this.updateStats();
      this.lastActionTime = new Date();
      this.updateLastActionTime();

      // Nuova serata: chiede se iniziare subito e reinizializza se confermato
      setTimeout(async () => {
        if (await window.AppDialog.confirm('Avviare una nuova serata?')) {
          dataLoader.newSerata?.();
          this.init();
        }
      }, 1000);
    }
  }

  /**
   * UserForm
   */
  setupDeselectionConfirmModal() {
    const modal = document.getElementById('deselection-confirm-modal');
    const closeBtn = document.getElementById('deselection-confirm-close');
    const cancelBtn = document.getElementById('deselection-confirm-cancel');
    const confirmBtn = document.getElementById('deselection-confirm-accept');

    closeBtn?.addEventListener('click', () => this.resolveDeselectionConfirm(false));
    cancelBtn?.addEventListener('click', () => this.resolveDeselectionConfirm(false));
    confirmBtn?.addEventListener('click', () => this.resolveDeselectionConfirm(true));

    modal?.addEventListener('click', (event) => {
      if (event.target === modal) {
        this.resolveDeselectionConfirm(false);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.deselectionConfirmState) {
        this.resolveDeselectionConfirm(false);
      }
    });
  }

  setupMusicMatchModal() {
    const modal = document.getElementById('music-match-modal');
    const closeBtn = document.getElementById('music-match-close');
    const cancelBtn = document.getElementById('music-match-cancel');

    closeBtn?.addEventListener('click', () => this.resolveMusicMatchSelection(null));
    cancelBtn?.addEventListener('click', () => this.resolveMusicMatchSelection(null));

    modal?.addEventListener('click', (event) => {
      if (event.target === modal) {
        this.resolveMusicMatchSelection(null);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.musicMatchSelectionState) {
        this.resolveMusicMatchSelection(null);
      }
    });
  }

  showMusicMatchSelection(brano, candidates, options = {}) {
    const modal = document.getElementById('music-match-modal');
    const messageEl = document.getElementById('music-match-message');
    const optionsEl = document.getElementById('music-match-options');

    if (!modal || !messageEl || !optionsEl) {
      return Promise.resolve(candidates[0] || null);
    }

    if (this.musicMatchSelectionState) {
      this.resolveMusicMatchSelection(null);
    }

    const title = brano?.titolo || brano?.coreografia || brano?.brano || brano?.id || 'brano selezionato';
    messageEl.textContent = options?.message || `Match ambiguo per "${title}". Seleziona il file corretto da eseguire.`;

    optionsEl.innerHTML = candidates.map((candidate) => {
      const label = this.escapeHtml(candidate.fileName || candidate.relativePath || candidate.fullPath || 'File audio');
      const pathText = this.escapeHtml(candidate.relativePath || candidate.fullPath || '');
      const scoreText = Number.isFinite(candidate.score) ? ` (score ${candidate.score})` : '';
      return `
        <button type="button" class="music-match-option" data-full-path="${this.escapeHtml(candidate.fullPath || '')}" data-relative-path="${this.escapeHtml(candidate.relativePath || '')}" data-file-name="${this.escapeHtml(candidate.fileName || '')}">
          ${label}${scoreText}
          <span class="music-match-option-path">${pathText}</span>
        </button>
      `;
    }).join('');

    optionsEl.querySelectorAll('.music-match-option').forEach((button, index) => {
      button.addEventListener('click', () => {
        const selected = {
          fullPath: button.getAttribute('data-full-path') || '',
          relativePath: button.getAttribute('data-relative-path') || '',
          fileName: button.getAttribute('data-file-name') || ''
        };
        this.resolveMusicMatchSelection(selected.fullPath ? selected : null);
      });

      if (index === 0) {
        setTimeout(() => button.focus(), 0);
      }
    });

    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');

    return new Promise((resolve) => {
      this.musicMatchSelectionState = { resolve };
    });
  }

  resolveMusicMatchSelection(selection) {
    const modal = document.getElementById('music-match-modal');
    if (modal) {
      modal.hidden = true;
      modal.setAttribute('aria-hidden', 'true');
    }

    const state = this.musicMatchSelectionState;
    this.musicMatchSelectionState = null;
    if (state && typeof state.resolve === 'function') {
      state.resolve(selection || null);
    }
  }

  showDeselectionConfirm({ title, message, confirmLabel }) {
    const modal = document.getElementById('deselection-confirm-modal');
    const titleEl = document.getElementById('deselection-confirm-title');
    const messageEl = document.getElementById('deselection-confirm-message');
    const confirmBtn = document.getElementById('deselection-confirm-accept');

    if (!modal || !titleEl || !messageEl || !confirmBtn) {
      return window.AppDialog.confirm(message || title || 'Confermi la deselezione?');
    }

    if (this.deselectionConfirmState) {
      this.resolveDeselectionConfirm(false);
    }

    titleEl.textContent = title || 'Conferma deselezione';
    messageEl.innerHTML = message || 'Confermi di annullare la selezione?';
    confirmBtn.textContent = confirmLabel || 'Conferma';

    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');

    return new Promise((resolve) => {
      this.deselectionConfirmState = { resolve };
      setTimeout(() => confirmBtn.focus(), 0);
    });
  }

  resolveDeselectionConfirm(confirmed) {
    const modal = document.getElementById('deselection-confirm-modal');
    if (modal) {
      modal.hidden = true;
      modal.setAttribute('aria-hidden', 'true');
    }

    const state = this.deselectionConfirmState;
    this.deselectionConfirmState = null;

    if (state && typeof state.resolve === 'function') {
      state.resolve(Boolean(confirmed));
    }
  }

  showUserForm() {
    // Bordero page lives in Bordero/pages, USERFORM index is at repo root /USERFORM/index.html.
    window.location.href = '../../USERFORM/index.html';
  }
}

// Inizializza quando DOM è pronto
document.addEventListener('DOMContentLoaded', () => {
  window.tableManager = new BorderoTableManager();
});

// Espone la classe per test headless e ambienti esterni
if (typeof window !== 'undefined') {
  window.BorderoTableManager = BorderoTableManager;
}

logger.info('✓ Bordero.js caricato');
