/* Archivi dei programmi corsi. I dati esterni sono copie locali: questo modulo
 * non scrive mai sulla fonte Google. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.courseArchives = api;
    if (root.addEventListener) root.addEventListener('storage', (event) => {
      if (event.key === api.PREF_KEY) root.dispatchEvent(new root.CustomEvent('bordero:course-archive-changed', { detail: { archive: api.getActive() } }));
      if (event.key === api.STORAGE_KEY) root.dispatchEvent(new root.CustomEvent('bordero:course-archive-updated'));
    });
    if (root.document && /\/pages\/(?:dj-preselezione|coreografie-stampa)\.html$/i.test(root.location.pathname)) {
      const renderTemporary = () => {
        let panel = root.document.getElementById('temporary-course-preview');
        const records = api.getTemporaryRecords()?.filter((record) => record.temporaryResolution) || [];
        if (!records.length) { panel?.remove(); return; }
        if (!panel) {
          panel = root.document.createElement('details');
          panel.id = 'temporary-course-preview';
          panel.style.cssText = 'margin:12px;padding:12px;border:1px solid #ff8a00;background:#222;color:#fff;';
          (root.document.querySelector('.screen-shell') || root.document.body).prepend(panel);
        }
        panel.replaceChildren();
        const title = root.document.createElement('summary');
        title.textContent = `⚠ ${records.length} attribuzioni temporanee · solo in memoria`;
        panel.append(title);
        const note = root.document.createElement('p');
        note.textContent = 'Anteprima arbitraria: non modifica filtri, stampa, esportazioni o archivi.';
        panel.append(note);
        const list = root.document.createElement('ul');
        for (const record of records) {
          const item = root.document.createElement('li');
          item.textContent = `${record.branoId || 'ID mancante'} · ${record.title || 'titolo mancante'} · settimana ${record.week || '—'} · ${record.course || 'corso mancante'}`;
          list.append(item);
        }
        panel.append(list);
      };
      root.addEventListener('bordero:temporary-course-resolution', renderTemporary);
      root.addEventListener('bordero:course-archive-updated', renderTemporary);
      if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', renderTemporary, { once: true });
      else renderTemporary();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  const STORAGE_KEY = 'bordero_course_archives_v1';
  const PREF_KEY = 'bordero_course_archive_active_v1';
  const GOOGLE_SHEET_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSGT0qpTsOI4OGeceaWqtkJ0zzayML5E9NADxLWkVQ4WYhI8cMHVKUafQDXN_hjecjKag7yK9bGHm2C/pub?gid={gid}&single=true&output=csv';
  const GOOGLE_SHEETS = [
    { key: 'catalogo-brani', label: 'Catalogo brani', gid: '0' },
    { key: 'utenti', label: 'Utenti', gid: '924106801' },
    { key: 'documentazione', label: 'Documentazione', gid: '535634987' },
    { key: 'settimane', label: 'Settimane', gid: '1342177182' },
    { key: 'richieste', label: 'Richieste', gid: '426713820' },
    { key: 'registrazioni', label: 'Registrazioni', gid: '2136651580' },
    { key: 'livelli-coreografie', label: 'Livelli coreografie', gid: '55344186' },
    { key: 'insegnanti', label: 'Insegnanti', gid: '1779704275' },
    { key: 'corsi', label: 'Corsi', gid: '899165151' }
  ];
  const clean = (value) => String(value ?? '').trim();
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const headerKey = (value) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases = {
    branoId: ['branoid', 'idcoreografia', 'idbrano', 'idchoreography', 'choreographyid'],
    title: ['titolo', 'coreografia', 'brano', 'title', 'choreography'],
    week: ['settimana', 'week', 'sett'], course: ['sedecorso', 'corso', 'course', 'classe'],
    courseId: ['idcorso', 'courseid'],
    level: ['livellocorso', 'livello', 'level'], choreoLevel: ['livellocoreografia', 'choreographylevel'],
    activity: ['tipoattivita', 'activity', 'tipo'], instructor: ['insegnante', 'insegnanti', 'istruttore', 'teacher', 'instructor', 'dancetrainer'],
    season: ['annoaccademico', 'stagione', 'season', 'ciclo'],
    date: ['datalezione', 'lessondate', 'date'], registeredAt: ['dataregistrazione', 'registrationdate'], sourceId: ['recordid', 'sourceid', 'idrecord', 'uuid']
  };
  const findColumn = (headers, names) => headers.findIndex((h) => names.includes(headerKey(h)));
  function findCatalogTitleMatches(title, catalog, getTitle) {
    const normalizeTitle = (value) => clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('it');
    const key = normalizeTitle(title);
    if (!key || !Array.isArray(catalog) || typeof getTitle !== 'function') return [];
    return catalog.filter((song) => normalizeTitle(getTitle(song)) === key);
  }
  const parseCsv = (input, allowHeaderOnly = false) => {
    const first = String(input).split(/\r?\n/, 1)[0] || '';
    const delimiter = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
    const rows = []; let row = []; let cell = ''; let quoted = false;
    const source = String(input).replace(/^\uFEFF/, '');
    for (let i = 0; i < source.length; i += 1) {
      const c = source[i];
      if (c === '"' && quoted && source[i + 1] === '"') { cell += '"'; i += 1; }
      else if (c === '"') quoted = !quoted;
      else if (c === delimiter && !quoted) { row.push(cell); cell = ''; }
      else if ((c === '\n' || c === '\r') && !quoted) {
        if (c === '\r' && source[i + 1] === '\n') i += 1;
        row.push(cell); if (row.some((v) => clean(v))) rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    row.push(cell); if (row.some((v) => clean(v))) rows.push(row);
    if (quoted) throw new Error('CSV non valido: virgolette non bilanciate.');
    if (rows.length < (allowHeaderOnly ? 1 : 2)) throw new Error('Il CSV deve contenere intestazioni e almeno una riga.');
    return rows;
  };
  function sanitizeSheetCsv(input) {
    const source = String(input || '').replace(/^\uFEFF/, '').trim();
    if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(source)) {
      throw new Error('Google ha restituito una pagina HTML invece dei dati CSV.');
    }
    const rows = parseCsv(source, true);
    if (!rows[0]?.some((cell) => clean(cell))) throw new Error('Il foglio Google non contiene intestazioni.');
    if (rows.some((row) => row.length > rows[0].length)) {
      throw new Error('Il foglio Google contiene righe con più colonne delle intestazioni; acquisizione annullata.');
    }
    return rows.map((row) => rows[0].map((_header, index) => {
      const value = row[index] || '';
      return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    }).join(',')).join('\r\n');
  }
  async function readGoogleSheets(fetchImpl = fetch, { onlyKeys = null, concurrency = 3 } = {}) {
    const selectedKeys = Array.isArray(onlyKeys) ? new Set(onlyKeys) : null;
    const selectedSheets = GOOGLE_SHEETS.filter((sheet) => !selectedKeys || selectedKeys.has(sheet.key));
    const results = new Array(selectedSheets.length);
    let nextIndex = 0;
    let firstError = null;
    const workerCount = Math.max(1, Math.min(selectedSheets.length || 1, Number(concurrency) || 3));
    const readNext = async () => {
      while (nextIndex < selectedSheets.length && !firstError) {
        const index = nextIndex++;
        const sheet = selectedSheets[index];
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 15000);
          try {
            const response = await fetchImpl(GOOGLE_SHEET_URL.replace('{gid}', sheet.gid), {
              method: 'GET', mode: 'cors', cache: 'no-store', signal: controller.signal,
              headers: { Accept: 'text/csv' }
            });
            if (!response.ok) {
              const error = new Error(`HTTP ${response.status}`);
              error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
              throw error;
            }
            const csv = sanitizeSheetCsv(await response.text());
            results[index] = { ...sheet, csv };
            break;
          } catch (error) {
            if (attempt === 0 && (error.name === 'AbortError' || error.name === 'TypeError' || error.retryable)) {
              await new Promise((resolve) => setTimeout(resolve, 250));
              continue;
            }
            if (!firstError) firstError = error.name === 'AbortError'
              ? new Error(`Timeout leggendo il foglio “${sheet.label}”.`)
              : new Error(`Lettura del foglio “${sheet.label}” non riuscita: ${error.message}`);
            break;
          } finally {
            clearTimeout(timer);
          }
        }
      }
    };
    await Promise.all(Array.from({ length: workerCount }, () => readNext()));
    if (firstError) throw firstError;
    return results;
  }
  const fingerprint = (record) => [record.branoId, record.season, record.course, record.level, record.choreoLevel, record.activity, record.week, record.weekLabel, record.date, record.registeredAt, record.title, record.instructor]
    .map((value) => clean(value)).join('\u001f');
  const stableId = (value) => {
    let hash = 14695981039346656037n;
    const prime = 1099511628211n;
    const mask = (1n << 64n) - 1n;
    for (let i = 0; i < value.length; i += 1) { hash ^= BigInt(value.charCodeAt(i)); hash = (hash * prime) & mask; }
    return `ext-${hash.toString(16).padStart(16, '0')}`;
  };
  let temporary = null;
  let temporaryOwner = false;
  let temporaryChannel = null;
  let temporaryExpiry = null;
  let temporaryHeartbeat = null;
  const temporaryId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const snapshotKey = (records) => stableId(JSON.stringify(records.map((r) =>
    [r.id, r.branoId, r.title, r.week, r.weekLabel, r.season, r.course, r.level, r.activity])));
  function notifyTemporary() {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('bordero:temporary-course-resolution'));
  }
  function clearTemporary(broadcast = false) {
    if (broadcast && temporaryOwner && temporaryChannel) temporaryChannel.postMessage({ type: 'stop', owner: temporaryId });
    const changed = Boolean(temporary);
    temporary = null;
    temporaryOwner = false;
    clearTimeout(temporaryExpiry);
    clearInterval(temporaryHeartbeat);
    if (changed) notifyTemporary();
  }
  function installTemporaryChannel() {
    if (temporaryChannel) return temporaryChannel;
    if (typeof window === 'undefined' || typeof window.BroadcastChannel !== 'function') {
      throw new Error('Condivisione temporanea non disponibile in questo browser.');
    }
    temporaryChannel = new window.BroadcastChannel('bordero-course-temporary-resolution-v1');
    temporaryChannel.onmessage = (event) => {
      const message = event.data;
      if (message?.type === 'request' && temporaryOwner && temporary) {
        temporaryChannel.postMessage({ type: 'active', ...temporary });
      } else if (message?.type === 'stop-request' && temporaryOwner && message.owner === temporaryId) {
        clearTemporary(true);
      } else if (message?.type === 'active' && message.owner && message.owner !== temporaryId && Array.isArray(message.changes)) {
        if (temporaryOwner && temporaryId < message.owner) return;
        if (temporaryOwner) clearTemporary();
        const previous = JSON.stringify(temporary);
        temporary = { owner: message.owner, key: message.key, changes: message.changes };
        clearTimeout(temporaryExpiry);
        temporaryExpiry = setTimeout(() => clearTemporary(), 16000);
        if (previous !== JSON.stringify(temporary)) notifyTemporary();
      } else if (message?.type === 'stop' && !temporaryOwner && temporary?.owner === message.owner) {
        clearTemporary();
      }
    };
    window.addEventListener('pagehide', () => clearTemporary(true));
    window.addEventListener('bordero:course-archive-updated', () => {
      if (temporary && temporary.key !== snapshotKey(read().external?.records || [])) clearTemporary(true);
    });
    temporaryChannel.postMessage({ type: 'request' });
    return temporaryChannel;
  }
  function startTemporary(records, catalog, getTitle) {
    if (!Array.isArray(records) || !records.length) throw new Error('Nessuna registrazione acquisita da analizzare.');
    if (!Array.isArray(catalog) || !catalog.length) throw new Error('Catalogo coreografie non disponibile.');
    const channel = installTemporaryChannel();
    const changes = [];
    const idCounts = new Map();
    records.forEach((record) => {
      const id = clean(record.id);
      if (id) idCounts.set(id, (idCounts.get(id) || 0) + 1);
    });
    for (const record of records) {
      if (!clean(record.id) || idCounts.get(clean(record.id)) !== 1) continue;
      const update = { id: record.id };
      if (!clean(record.branoId) && clean(record.title)) {
        const first = findCatalogTitleMatches(record.title, catalog, getTitle).find((song) => clean(song.id));
        if (first) update.branoId = clean(first.id);
      } else if (clean(record.branoId) && !clean(record.title)) {
        const matches = catalog.filter((song) => clean(song.id) === clean(record.branoId));
        if (matches.length === 1 && clean(getTitle(matches[0]))) update.title = clean(getTitle(matches[0]));
      }
      if (!clean(record.season)) {
        const season = deriveAcademicSeason(record.weekLabel);
        if (season) update.season = season;
      }
      if (Object.keys(update).length > 1) changes.push(update);
    }
    clearTemporary(true);
    temporary = { owner: temporaryId, key: snapshotKey(records), changes };
    temporaryOwner = true;
    channel.postMessage({ type: 'active', ...temporary });
    temporaryHeartbeat = setInterval(() => channel.postMessage({ type: 'active', ...temporary }), 5000);
    notifyTemporary();
    return changes.length;
  }
  function getTemporaryRecords() {
    const records = read().external?.records || [];
    if (!temporary || temporary.key !== snapshotKey(records)) return null;
    const updates = new Map(temporary.changes.map((item) => [item.id, item]));
    return records.map((record) => {
      const update = updates.get(record.id);
      return update ? { ...record, ...update, temporaryResolution: true } : record;
    });
  }
  function stopTemporary() {
    if (!temporaryOwner && temporary && temporaryChannel) temporaryChannel.postMessage({ type: 'stop-request', owner: temporary.owner });
    clearTemporary(true);
  }
  if (typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function') {
    try { installTemporaryChannel(); } catch (error) { console.warn('Condivisione temporanea non disponibile:', error); }
  }
  function deriveAcademicSeason(weekLabel) {
    const dates = [...String(weekLabel || '').matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/g)];
    let startYear; let startMonth;
    if (dates.length >= 2) {
      const first = dates[0]; const last = dates.at(-1);
      const endYear = Number(last[3] || first[3]);
      if (!Number.isFinite(endYear)) return '';
      const endMonth = Number(last[2]);
      startMonth = Number(first[2]);
      startYear = Number(first[3] || (startMonth > endMonth ? endYear - 1 : endYear));
    } else return '';
    const academicStart = startMonth >= 9 ? startYear : startYear - 1;
    return `${academicStart}/${academicStart + 1}`;
  }
  function validateCsv(csv) {
    const rows = parseCsv(csv); const headers = rows[0].map(clean);
    const columns = Object.fromEntries(Object.entries(aliases).map(([key, names]) => [key, findColumn(headers, names)]));
    if (columns.branoId < 0 && columns.title < 0) throw new Error('Manca una colonna ID o titolo/coreografia.');
    if (columns.week < 0) throw new Error('Manca la colonna settimana/week.');
    const valid = []; const rejected = []; const seen = new Set(); const seenSourceIds = new Set();
    rows.slice(1).forEach((cells, index) => {
      const raw = Object.fromEntries(headers.map((header, i) => [header, cells[i] ?? '']));
      const val = (key) => columns[key] < 0 ? '' : clean(cells[columns[key]]);
      const branoId = val('branoId'); const title = val('title'); const weekText = val('week');
      const weekMatch = weekText.match(/^\s*(\d{1,2})(?:\s|$|-)/);
      const week = /^\d{1,2}$/.test(weekText) ? Number(weekText) : weekMatch ? Number(weekMatch[1]) : NaN;
      if ((!branoId && !title) || !Number.isInteger(week) || week < 1 || week > 53) {
        rejected.push({ row: index + 2, reason: !branoId && !title ? 'ID e titolo assenti' : 'settimana non valida (atteso 1–53)', raw }); return;
      }
      const weekYears = weekText.match(/\d{4}/g) || [];
      const explicitSeason = val('season');
      const academicSeason = explicitSeason || deriveAcademicSeason(weekText);
      const record = { branoId, title, week, weekLabel: weekText, periodYear: weekYears.at(-1) || '', course: val('course'), courseId: val('courseId'), level: val('level'), choreoLevel: val('choreoLevel'), activity: val('activity'), season: academicSeason, seasonSource: explicitSeason ? 'source' : academicSeason ? 'derived-september-august' : '', instructor: val('instructor'), date: val('date'), registeredAt: val('registeredAt'), sourceId: val('sourceId'), source: 'external', raw };
      const key = fingerprint(record);
      if (seen.has(key) || (record.sourceId && seenSourceIds.has(record.sourceId))) { rejected.push({ row: index + 2, reason: 'duplicato nel file', raw, duplicate: true }); return; }
      seen.add(key); record.id = record.sourceId ? `source-${record.sourceId}` : stableId(key); valid.push(record);
      if (record.sourceId) seenSourceIds.add(record.sourceId);
    });
    const titleIds = new Map();
    valid.forEach((r) => { const key = clean(r.title).toLocaleLowerCase('it'); if (key) { if (!titleIds.has(key)) titleIds.set(key, new Set()); titleIds.get(key).add(r.branoId); } });
    const ambiguous = valid.flatMap((r) => {
      const reasons = [];
      if (!r.branoId) reasons.push('ID coreografia assente; possibile associazione solo per titolo esatto e univoco');
      if (!r.season) reasons.push(r.periodYear ? `anno ${r.periodYear} presente, stagione accademica da confermare` : 'periodo accademico assente');
      if (!r.level) reasons.push('livello del corso assente');
      if (!r.course) reasons.push('sede/corso assente');
      if (clean(r.title) && titleIds.get(clean(r.title).toLocaleLowerCase('it'))?.size > 1) reasons.push('titolo uguale associato a ID diversi');
      return reasons.length ? [{ id: r.id, title: r.title, branoId: r.branoId, reason: reasons.join('; ') }] : [];
    });
    return { headers, valid, rejected, ambiguous, total: rows.length - 1 };
  }
  function getImportIssues(snapshot) {
    if (!snapshot) return [];
    const records = new Map((snapshot.records || []).map((record) => [record.id, record]));
    const rawValue = (raw, field) => {
      const entry = Object.entries(raw || {}).find(([key]) => aliases[field].includes(headerKey(key)));
      return clean(entry?.[1]);
    };
    const rejected = (snapshot.rejected || []).map((item) => ({
      status: item.duplicate ? 'Duplicato da verificare' : 'Non acquisita',
      row: item.row, reason: item.reason, title: rawValue(item.raw, 'title'),
      branoId: rawValue(item.raw, 'branoId'), week: rawValue(item.raw, 'week'),
      instructor: rawValue(item.raw, 'instructor'), course: rawValue(item.raw, 'course'),
      level: rawValue(item.raw, 'level'), activity: rawValue(item.raw, 'activity'),
      registeredAt: rawValue(item.raw, 'registeredAt')
    }));
    const ambiguous = (snapshot.ambiguous || []).map((item) => {
      const record = records.get(item.id) || {};
      return {
        status: 'Acquisita da verificare', row: '', reason: item.reason,
        title: record.title || item.title || '', branoId: record.branoId || item.branoId || '',
        week: record.weekLabel || record.week || '', instructor: record.instructor || '',
        course: record.course || '', level: record.level || '', activity: record.activity || '',
        registeredAt: record.registeredAt || ''
      };
    });
    return [...rejected, ...ambiguous];
  }
  function externalPayloadToCsv(payload) {
    const source = String(payload || '').trim();
    if (/^(?:<!doctype\s+html|<html\b|<head\b|<body\b)/i.test(source)) {
      throw new Error('La fonte ha restituito una pagina HTML invece dei dati del registro. Verifica che il foglio sia accessibile a chiunque abbia il link e che il link punti alla scheda Registrazioni.');
    }
    if (!source.startsWith('{') && !source.startsWith('[')) return source;
    let parsed;
    try { parsed = JSON.parse(source); } catch { throw new Error('La risposta JSON della fonte esterna non è valida.'); }
    let rows = Array.isArray(parsed) ? parsed : parsed?.records || parsed?.Registrazioni || parsed?.rows || parsed?.values;
    if (!Array.isArray(rows) || !rows.length) throw new Error('Risposta JSON senza righe Registrazioni riconoscibili.');
    const quote = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    if (Array.isArray(rows[0])) {
      if (!rows[0].some((header) => String(header ?? '').trim())) throw new Error('La risposta JSON non contiene colonne importabili.');
      return rows.map((row) => rows[0].map((_header, index) => quote(row[index])).join(',')).join('\n');
    }
    if (!rows[0] || typeof rows[0] !== 'object') throw new Error('Formato delle righe JSON non supportato.');
    const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    if (!headers.length) throw new Error('La risposta JSON non contiene colonne importabili.');
    return [headers.map(quote).join(','), ...rows.map((row) => headers.map((header) => quote(row[header])).join(','))].join('\n');
  }
  function compareExternalSnapshot(previous = [], incoming = []) {
    const oldRecords = new Map(previous.map((record) => [clean(record.id), record]));
    const newRecords = new Map(incoming.map((record) => [clean(record.id), record]));
    const added = [...newRecords.keys()].filter((id) => !oldRecords.has(id));
    const removed = [...oldRecords.keys()].filter((id) => !newRecords.has(id));
    const changed = [...newRecords.keys()].filter((id) => oldRecords.has(id) &&
      (fingerprint(oldRecords.get(id)) !== fingerprint(newRecords.get(id)) ||
        clean(oldRecords.get(id).courseId) !== clean(newRecords.get(id).courseId)));
    return { added, removed, changed };
  }
  function contextKey(r) { return [r.branoId, r.season, r.courseId, r.course, r.level, r.week].map(clean).join('\u001f'); }
  function comparisonKey(r) {
    const title = clean(r.title).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('it');
    // Il titolo normalizzato può suggerire il confronto quando il Registro non
    // fornisce un ID coreografia; il risultato resta ambiguo finché non verificato.
    const identity = title ? `title:${title}` : clean(r.branoId) ? `id:${clean(r.branoId)}` : `record:${clean(r.id)}`;
    // Periodo, corso e settimana restano campi da confrontare: se differiscono
    // vengono mostrati come conflitto, mentre più lezioni diventano ambigue.
    return [identity, clean(r.level)].join('\u001f');
  }
  function compare(manual, external) {
    const m = new Map(); const e = new Map();
    manual.forEach((r) => { const k = comparisonKey(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); });
    external.forEach((r) => { const k = comparisonKey(r); if (!e.has(k)) e.set(k, []); e.get(k).push(r); });
    const keys = new Set([...m.keys(), ...e.keys()]); const rows = [];
    keys.forEach((key) => {
      const left = m.get(key) || []; const right = e.get(key) || [];
      if (left.length > 1 || right.length > 1) {
        const all = [...left, ...right];
        const contexts = all.map(contextKey);
        const exactDuplicate = contexts.some((context, index) => contexts.indexOf(context) !== index);
        rows.push({ status: exactDuplicate ? 'duplicate' : 'ambiguous', manual: left, external: right, reason: exactDuplicate ? 'più record hanno lo stesso contesto' : 'possibili corsi distinti o più corrispondenze per titolo' });
      }
      else if (!left.length) rows.push({ status: 'external-only', manual: [], external: right });
      else if (!right.length) rows.push({ status: 'manual-only', manual: left, external: [] });
      else {
        const fields = ['branoId', 'title', 'course', 'level', 'week', 'season', 'instructor', 'date', 'registeredAt', 'activity', 'choreoLevel'];
        const differences = fields.filter((field) => clean(left[0][field]) !== clean(right[0][field]));
        if (clean(left[0].courseId) && clean(right[0].courseId) && clean(left[0].courseId) !== clean(right[0].courseId)) differences.push('courseId');
        const lacksIdentityOrContext = !right[0].branoId || [...left, ...right].some((r) => !r.season || !r.course || !r.level);
        if (lacksIdentityOrContext) rows.push({ status: 'ambiguous', manual: left, external: right, differences, reason: 'associazione suggerita da ID/titolo e contesto; richiede conferma manuale' });
        else if (differences.length) rows.push({ status: 'different', manual: left, external: right, differences, reason: `differenze nei campi: ${differences.join(', ')}` });
        else rows.push({ status: 'same', manual: left, external: right, differences: [] });
      }
    });
    rows.forEach((row, index) => { row.key = `${stableId(`${index}|${comparisonKey(row.manual[0] || row.external[0] || {})}`)}-${index}`; });
    return rows;
  }
  function merge(manual, external, previous, resolutions = {}) {
    const rows = compare(manual, external);
    const conflicts = rows.filter((row) => {
      if (!['different', 'duplicate', 'ambiguous'].includes(row.status)) return false;
      const resolution = resolutions[row.key];
      if (!resolution || !['manual', 'external', 'both', 'fields'].includes(resolution.mode)) return true;
      if (resolution.mode === 'fields' && (row.manual.length !== 1 || row.external.length !== 1)) return true;
      if (resolution.mode === 'fields') {
        const invalidField = (row.differences || []).some((field) => !['manual', 'external', 'custom'].includes(resolution.fields?.[field]) || (resolution.fields[field] === 'custom' && !Object.hasOwn(resolution.custom || {}, field)));
        const customWeek = resolution.fields?.week === 'custom' ? Number(resolution.custom?.week) : null;
        return invalidField || (customWeek !== null && (!Number.isInteger(customWeek) || customWeek < 1 || customWeek > 53));
      }
      return false;
    });
    if (conflicts.length) return { ok: false, conflicts, rows };
    const records = [];
    const add = (record, provenance = [record.source]) => {
      const copy = clone(record);
      copy.id = `unified-${stableId(`${record.source || 'record'}|${record.sourceId || record.id}|${fingerprint(copy)}`)}`;
      copy.source = 'unified';
      copy.provenance = [...new Set(provenance.filter(Boolean))];
      copy.sourceReferences = { sourceId: record.sourceId || record.id, source: record.source };
      records.push(copy);
    };
    const picks = {};
    for (const row of rows) {
      if (row.status === 'manual-only') { row.manual.forEach((record) => add(record)); continue; }
      if (row.status === 'external-only') { row.external.forEach((record) => add(record)); continue; }
      if (row.status === 'same') {
        const record = clone(row.manual[0]);
        record.courseId = clean(record.courseId || row.external[0].courseId);
        record.rawSources = { manual: clone(row.manual[0].raw || {}), external: clone(row.external[0].raw || {}) };
        add(record, ['manual', 'external']);
        records.at(-1).sourceReferences = { manual: row.manual[0].sourceId || row.manual[0].id, external: row.external[0].sourceId || row.external[0].id };
        continue;
      }
      const resolution = resolutions[row.key]; picks[row.key] = clone(resolution);
      if (resolution.mode === 'manual') { row.manual.forEach((record) => add(record)); continue; }
      if (resolution.mode === 'external') { row.external.forEach((record) => add(record)); continue; }
      if (resolution.mode === 'both') { [...row.manual, ...row.external].forEach((record) => add(record)); continue; }
      const manualRecord = row.manual[0]; const externalRecord = row.external[0];
      const combined = clone(manualRecord);
      const fields = ['branoId', 'title', 'course', 'level', 'week', 'season', 'instructor', 'date', 'registeredAt', 'activity', 'choreoLevel', 'courseId'];
      for (const field of fields) {
        const choice = resolution.fields?.[field];
        if (choice === 'external') combined[field] = externalRecord[field] ?? '';
        else if (choice === 'custom') combined[field] = field === 'week' ? Number(resolution.custom[field]) : resolution.custom[field];
        else if (choice === 'manual') combined[field] = manualRecord[field] ?? '';
      }
      if (!clean(combined.courseId)) combined.courseId = clean(externalRecord.courseId);
      combined.rawSources = { manual: clone(manualRecord.raw || {}), external: clone(externalRecord.raw || {}) };
      combined.sourceReferences = { manual: manualRecord.sourceId || manualRecord.id, external: externalRecord.sourceId || externalRecord.id };
      combined.id = `unified-${stableId(`${row.key}|${fingerprint(combined)}`)}`;
      combined.source = 'unified'; combined.provenance = ['manual', 'external'];
      records.push(combined);
    }
    return { ok: true, records, picks, previous: previous || null, rows };
  }
  function read() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"external":null,"history":[],"operations":[],"googleSheetsSync":null}'); }
    catch { return { external: null, history: [], operations: [], googleSheetsSync: null }; }
  }
  function getActive() {
    return 'external';
  }
  function setActive(value) {
    if (value !== 'external') throw new Error('VSC_REGISTRO è l’unica fonte dati disponibile.');
    window.dispatchEvent(new CustomEvent('bordero:course-archive-changed', { detail: { archive: 'external' } }));
  }
  function persistExternal(imported, { activate = true, acquiredAt = '' } = {}) {
    if (!imported.valid.length) throw new Error('Nessun record valido: l’ultima acquisizione resta invariata.');
    const state = read(); const timestamp = clean(acquiredAt) || new Date().toISOString();
    const snapshot = { records: imported.valid, origin: imported.origin || 'CSV importato dall’operatore; fonte Google non verificata', acquiredAt: timestamp, status: 'imported', total: imported.total, rejected: imported.rejected, ambiguous: imported.ambiguous, delta: imported.delta || { added: [], removed: [], changed: [] } };
    state.history = [...(state.history || []), ...(state.external ? [{ savedAt: timestamp, external: state.external, unified: state.unified }] : [])].slice(-5);
    state.operations = [...(state.operations || []), { action: 'external-import', at: timestamp, records: imported.valid.length, rejected: imported.rejected.length, removed: snapshot.delta.removed.length, changed: snapshot.delta.changed.length, origin: snapshot.origin }].slice(-50);
    state.external = snapshot; localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (activate) setActive('external');
    window.dispatchEvent(new CustomEvent('bordero:course-archive-updated')); return snapshot;
  }
  function persistGoogleSheetsSync(sync) {
    const state = read();
    state.googleSheetsSync = {
      syncedAt: clean(sync?.syncedAt) || new Date().toISOString(),
      sheets: Math.max(0, Number(sync?.sheets) || 0),
      files: Array.isArray(sync?.files) ? sync.files.map(clean).filter(Boolean) : [],
      directory: clean(sync?.directory),
      fileArchiveAvailable: Boolean(sync?.fileArchiveAvailable),
      fileArchiveError: clean(sync?.fileArchiveError)
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent('bordero:course-archive-updated'));
    return state.googleSheetsSync;
  }
  function persistUnified(records, picks = {}) {
    const state = read(); const timestamp = new Date().toISOString();
    state.history = [...(state.history || []), ...(state.unified ? [{ savedAt: timestamp, external: state.external, unified: state.unified }] : [])].slice(-5);
    state.operations = [...(state.operations || []), { action: 'unified-save', at: timestamp, records: records.length }].slice(-50);
    state.unified = { records, picks, origin: 'Fusione locale Manuale + Esterno', acquiredAt: timestamp, status: 'saved' };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); window.dispatchEvent(new CustomEvent('bordero:course-archive-updated')); return state.unified;
  }
  function backupManualSeason(season) {
    if (!season || !/^\d{4}-\d{4}$/.test(season.id || '')) throw new Error('Stagione manuale non valida: backup annullato.');
    const state = read(); const timestamp = new Date().toISOString();
    state.manualBackups = [...(state.manualBackups || []), { savedAt: timestamp, season: clone(season) }].slice(-5);
    state.operations = [...(state.operations || []), { action: 'manual-season-backup', at: timestamp, seasonId: season.id, records: season.records?.length || 0 }].slice(-50);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent('bordero:course-archive-updated'));
    return state.manualBackups.at(-1);
  }
  function restoreHistory(index) {
    const state = read(); const snapshot = state.history?.[Number(index)];
    if (!snapshot) throw new Error('Versione precedente non disponibile.');
    const current = { savedAt: new Date().toISOString(), external: state.external, unified: state.unified };
    state.external = snapshot.external || null;
    state.unified = snapshot.unified || null;
    state.history.splice(Number(index), 1);
    state.history.push(current);
    state.history = state.history.slice(-5);
    state.operations = [...(state.operations || []), { action: 'archive-restore', at: current.savedAt, versionAt: snapshot.savedAt }].slice(-50);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent('bordero:course-archive-updated'));
    return state;
  }
  function getRecords(archive, manualState) {
    return read().external?.records || [];
  }
  async function readExternal() {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(GOOGLE_SHEET_URL.replace('{gid}', '2136651580'), { method: 'GET', mode: 'cors', cache: 'no-store', signal: controller.signal, headers: { Accept: 'application/json,text/csv' } });
      if (!response.ok) throw new Error(`Fonte esterna non disponibile (HTTP ${response.status}).`);
      return sanitizeSheetCsv(await response.text());
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('Timeout durante la lettura della fonte esterna.');
      throw new Error(`Lettura remota non verificabile: ${error.message}`);
    } finally { clearTimeout(timer); }
  }
  return { STORAGE_KEY, PREF_KEY, GOOGLE_SHEETS, sanitizeSheetCsv, readGoogleSheets, validateCsv, getImportIssues, findCatalogTitleMatches, externalPayloadToCsv, compareExternalSnapshot, read, getActive, setActive, persistExternal, persistGoogleSheetsSync, restoreHistory, getRecords, readExternal, startTemporary, stopTemporary, getTemporaryRecords };
});
