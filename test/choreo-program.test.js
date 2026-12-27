const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const read = (file) => fs.readFileSync(file, 'utf8');
const copy = (value) => JSON.parse(JSON.stringify(value));
const tick = () => new Promise((resolve) => setImmediate(resolve));
const year = '2026-2027';
const season = (records = []) => ({ id: year, label: '2026/2027', records });
const record = (id, level = 'BASE', week = 1) => ({ id: `lesson-${id}`, branoId: id, level, week, trackTitle: `Coreografia ${id}`, author: '' });

async function harness(page = false) {
  const dom = new JSDOM(page ? read('Bordero/pages/coreografie-corsi.html') : '<body></body>', {
    url: 'http://localhost:5500/Bordero/pages/coreografie-corsi.html', runScripts: 'outside-only'
  });
  const { window } = dom;
  if (window.document.readyState === 'loading') {
    await new Promise((resolve) => window.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }
  let remote = null;
  const writes = [];
  let fetchImpl = async () => ({ ok: true, json: async () => copy(remote) });
  window.fetch = (...args) => fetchImpl(...args);
  window.console.warn = () => {};
  window.eval(read('Bordero/js/choreo-program-store.js'));
  const store = window.choreoProgramStore;
  const authorize = () => {
    window.firebaseCloudClient = {
      authReady: Promise.resolve(), publisherAuth: { currentUser: { email: 'allowed@example.com' } },
      isAuthorizedPublisher: () => true,
      publisherDatabase: { ref: (path) => ({ update: async (updates) => {
        assert.equal(path, 'bordero/dance_curriculum');
        writes.push(copy(updates));
        remote ||= { seasons: {} };
        for (const [key, value] of Object.entries(updates)) {
          if (key.startsWith('seasons/')) {
            const id = key.slice(8);
            if (value === null) delete remote.seasons[id];
            else remote.seasons[id] = copy(value);
          } else remote[key] = value;
        }
      } }) }
    };
  };
  if (page) {
    window.dataLoader = {
      initialize: async () => {},
      loadBrani: async () => ['001', '002', '003', '004', '005', '006'].map((id, index) => ({
        id, titolo: `Coreografia ${id}`, autore: 'Autore', info_livello: index === 1 ? 'INTERMEDIO' : 'BASE'
      }))
    };
    window.confirm = () => true;
    window.eval(read('Bordero/js/course-archives.js'));
    const archiveDialog = window.document.getElementById('archive-confirm-dialog');
    if (archiveDialog) archiveDialog.showModal = function () {
      this.open = true;
      window.document.getElementById('archive-confirm-code').value = '0000';
      window.setTimeout(() => { this.returnValue = 'confirm'; this.dispatchEvent(new window.Event('close')); }, 0);
    };
    window.eval(`${read('Bordero/js/config.js')}\n${read('Bordero/pages/coreografie-corsi.js')}`);
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
    await tick();
    await window.choreoCoursePage.googleSheetsRefreshPromise?.catch(() => {});
    await tick();
  }
  return { dom, window, store, writes, authorize, setRemote: (value) => { remote = copy(value); }, setFetch: (fn) => { fetchImpl = fn; } };
}

test('archive confirmation accepts the configured security code', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  assert.equal(await h.window.choreoCoursePage.confirmArchiveChange('Confermare la modifica?'), true);
});

test('offline edits and active season survive polling and browser reload, then sync atomically', async (t) => {
  const h = await harness();
  t.after(() => h.dom.window.close());
  h.setRemote({ activeSeason: year, seasons: { [year]: season([record('001')]) } });
  await h.store.load({ force: true });
  const saved = await h.store.saveSeason(season([record('002')]));
  assert.equal(saved.synced, false);
  await h.store.setActiveSeason(year);
  await h.store.load({ force: true });
  assert.equal(h.store.getState().seasons[year].records[0].branoId, '002');
  const reload = new h.store.constructor();
  assert.equal(reload.getState().seasons[year].records[0].branoId, '002');
  h.authorize();
  await reload.syncAll();
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0][`seasons/${year}`].records[0].branoId, '002');
  assert.equal(h.writes[0].activeSeason, year);
  assert.equal(Object.keys(reload.pendingSeasons).length, 0);
});

test('Firebase empty seasons and missing curriculum normalize to usable state', async (t) => {
  const h = await harness();
  t.after(() => h.dom.window.close());
  h.setRemote({ activeSeason: year, seasons: { [year]: { id: year, label: '2026/2027' } } });
  await h.store.load({ force: true });
  assert.equal(h.store.getState().seasons[year].records.length, 0);
  h.setRemote(null);
  await h.store.load({ force: true });
  assert.equal(Object.keys(h.store.getState().seasons).length, 0);
});

test('polling detects record edits even when the root timestamp did not change', async (t) => {
  const h = await harness();
  t.after(() => h.dom.window.close());
  let poll;
  h.window.EventSource = undefined;
  Object.defineProperty(h.window.document, 'hidden', { value: false, configurable: true });
  h.window.setInterval = (callback) => { poll = callback; return 1; };
  h.setRemote({ updatedAt: 'same', seasons: { [year]: season([record('001')]) } });
  await h.store.load({ force: true });
  let changed = 0;
  h.store.startPolling(() => { changed += 1; });
  h.setRemote({ updatedAt: 'same', seasons: { [year]: season([record('002')]) } });
  await poll();
  assert.equal(changed, 1);
});

test('a delayed cloud read cannot overwrite a newer acknowledged local save', async (t) => {
  const h = await harness();
  t.after(() => h.dom.window.close());
  let finish;
  h.setFetch(async () => ({ ok: true, json: () => new Promise((resolve) => { finish = resolve; }) }));
  const loading = h.store.load({ force: true });
  await tick();
  h.authorize();
  await h.store.saveSeason(season([record('002')]));
  finish({ seasons: { [year]: season([record('001')]) } });
  await loading;
  assert.equal(h.store.getState().seasons[year].records[0].branoId, '002');
});

test('sync sends edited seasons only, preserving archives changed by another PC', async (t) => {
  const h = await harness();
  t.after(() => h.dom.window.close());
  const archive = { id: '2025-2026', label: '2025/2026', records: [record('003')] };
  h.setRemote({ seasons: { [year]: season(), [archive.id]: archive } });
  await h.store.load({ force: true });
  await h.store.saveSeason(season([record('001')]));
  h.setRemote({ seasons: { [archive.id]: { ...archive, records: [record('004')] } } });
  h.authorize();
  await h.store.syncAll();
  assert.equal(h.writes[0][`seasons/${archive.id}`], undefined);
  assert.equal(h.store.getState().seasons[archive.id].records[0].branoId, '004');
});

test('cloud and other-tab catalog updates refresh levels and take precedence over an older CSV read', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  const cloud = [{ id: '001', titolo: 'Cloud', info_livello: 'GOLD' }];
  let finishRead;
  h.window.dataLoader.loadBrani = () => new Promise((resolve) => { finishRead = resolve; });
  const pending = page.refreshCatalog();
  h.window.dispatchEvent(new h.window.CustomEvent('bordero:cloud-updated', { detail: { catalogBrani: cloud } }));
  finishRead([{ id: '001', titolo: 'CSV vecchio', info_livello: 'BASE' }]);
  await pending;
  assert.equal(page.resolveLevel('GOLD'), 'GOLD');
  assert.equal(page.resolveLevel('BASE'), '');
  h.window.dispatchEvent(new h.window.CustomEvent('bordero:cloud-updated', { detail: { brani: [] } }));
  assert.equal(page.resolveLevel('GOLD'), 'GOLD', 'serata updates do not replace the catalog');
  const cached = [{ id: '001', titolo: 'Altro tab', 'info livello': 'ALTRE COREO' }];
  h.window.dispatchEvent(new h.window.StorageEvent('storage', {
    key: 'BORDERO_BRANI_DATA', newValue: JSON.stringify(cached)
  }));
  assert.equal(page.resolveLevel('ALTRE COREO'), 'ALTRE COREO');
  assert.equal(page.resolveLevel('GOLD'), '');
  h.window.Storage = { get: () => cloud };
  h.window.dispatchEvent(new h.window.CustomEvent('bordero:data-updated', { detail: { type: 'brani' } }));
  assert.equal(page.resolveLevel('GOLD'), 'GOLD');
});

test('canceling replacement of an existing program CSV does not overwrite it', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  let attempts = 0;
  h.setFetch(async () => { attempts += 1; return { ok: false, status: 409, json: async () => ({ error: 'Il CSV esiste già.' }) }; });
  h.window.confirm = () => false;
  await h.window.choreoCoursePage.download('programma.csv', 'contenuto', 'text/csv');
  assert.equal(attempts, 1);
});

test('Google import preview resolves unique choreography titles to catalog IDs and flags only duplicates', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  page.brani[1].titolo = 'Coreografia 001';
  page.previewExternalCsv([
    'Data registrazione,Insegnante,Settimana,Sede corso,Livello corso,Tipo attività,Livello coreografia,Coreografia',
    '30/10/2026,Teacher,44 - Lun 26/10 – Dom 01/11/2026,Giovedì — 21:30 — ALZANO LOMBARDO,BASE,Coreografia spiegata,BASE,Coreografia 003',
    '30/10/2026,Teacher,43 - Lun 19/10 – Dom 25/10/2026,Giovedì — 21:30 — ALZANO LOMBARDO,BASE,Coreografia spiegata,BASE,Coreografia 001'
  ].join('\n'), 'test Google');
  assert.equal(page.externalImportPreview.valid[0].branoId, '003');
  assert.equal(page.externalImportPreview.valid[0].branoIdMatch, 'exact-title');
  assert.equal(page.externalImportPreview.ambiguous.length, 1, JSON.stringify(page.externalImportPreview.ambiguous));
  assert.match(page.externalImportPreview.ambiguous[0].reason, /associato a 2 ID/);
  assert.match(h.window.document.getElementById('archive-preview').textContent, /003 · titolo univoco/);
  assert.match(h.window.document.getElementById('archive-preview').textContent, /titolo ambiguo/);
});

test('import preview reports missing trainer, missing title and catalog ID mismatches', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const preview = h.window.choreoCoursePage.prepareExternalPreview([
    'brano_id,titolo,insegnante,corso,livello,settimana,anno_accademico',
    '001,,Trainer,Sala,BASE,38,2026/2027',
    '999,Unknown,Trainer,Sala,BASE,39,2026/2027',
    '002,Un altro titolo,,Sala,BASE,40,2026/2027'
  ].join('\n'), 'test');
  assert.equal(preview.valid.length, 3);
  assert.match(preview.ambiguous[0].reason, /titolo\/coreografia assente/);
  assert.match(preview.ambiguous[1].reason, /ID non trovato nel catalogo/);
  assert.match(preview.ambiguous[2].reason, /insegnante assente/);
  assert.match(preview.ambiguous[2].reason, /titolo diverso/);
});

test('temporary conflict button changes only the in-memory program view and not archive or exports', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const { window } = h;
  window.BroadcastChannel = class { postMessage() {} };
  const page = window.choreoCoursePage;
  page.brani = [{ id: '001', titolo: 'Alpha' }, { id: '002', titolo: 'Alpha' }];
  const parsed = window.courseArchives.validateCsv('titolo,corso,livello,settimana,anno_accademico\nAlpha,Sala,BASE,38,2026/2027');
  window.courseArchives.persistExternal(parsed);
  const before = window.localStorage.getItem(window.courseArchives.STORAGE_KEY);
  const button = window.document.getElementById('btn-temporary-resolution');
  button.click();
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.match(window.document.getElementById('temporary-resolution-status').textContent, /SOLO IN MEMORIA/);
  assert.match(window.document.getElementById('course-records-body').textContent, /001/);
  assert.match(window.document.getElementById('course-records-body').textContent, /Risoluzione temporanea/);
  assert.equal(window.localStorage.getItem(window.courseArchives.STORAGE_KEY), before);
  let exported = '';
  page.download = (_name, text) => { exported = text; };
  page.exportSeason();
  assert.doesNotMatch(exported, /,001,/);
  button.click();
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(window.localStorage.getItem(window.courseArchives.STORAGE_KEY), before);
});

test('import issues show rejected and doubtful rows, filter trainers and export without passwords', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const { window } = h;
  const page = window.choreoCoursePage;
  const preview = page.prepareExternalPreview([
    'Data registrazione,Insegnante,Settimana,Sede corso,Livello corso,Tipo attività,Coreografia,Password',
    '30/10/2026,Anna,44 - Lun 26/10 – Dom 01/11/2026,Sala,BASE,Coreografia spiegata,=DANCE,fixture-secret',
    ',Anna,44 - Lun 26/10 – Dom 01/11/2026,Sala,BASE,LEZIONE DA CONTROLLARE,,fixture-secret',
    ',Bob,44 - Lun 26/10 – Dom 01/11/2026,Sala,BASE,LEZIONE DA CONTROLLARE,,fixture-secret'
  ].join('\n'), 'test');
  window.courseArchives.persistExternal(preview);
  const status = window.document.getElementById('course-issues-status');
  const body = window.document.getElementById('course-issues-body');
  assert.match(status.textContent, /3 di 3/);
  assert.match(body.textContent, /Non acquisita/);
  assert.match(body.textContent, /Acquisita da verificare/);
  assert.doesNotMatch(body.textContent, /fixture-secret/);
  const select = window.document.getElementById('course-issues-instructor');
  select.value = 'Anna';
  select.dispatchEvent(new window.Event('change'));
  assert.match(status.textContent, /2 di 3/);
  assert.doesNotMatch(body.textContent, /Bob/);
  let exported;
  page.download = async (name, content) => { exported = { name, content }; };
  await page.exportImportIssues();
  assert.equal(exported.name, 'registrazioni-da-verificare.csv');
  assert.match(exported.content, /'=DANCE/);
  assert.match(exported.content, /Archivio corrente/);
  assert.doesNotMatch(exported.content, /fixture-secret|Password|Bob/);
});

test('local Registro analysis is separate and never replaces the acquired archive', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const { window } = h;
  const page = window.choreoCoursePage;
  const archives = window.courseArchives;
  archives.persistExternal(archives.validateCsv('brano_id,titolo,corso,livello,settimana,anno_accademico\n001,Alpha,Sala,BASE,38,2026/2027'));
  const previous = copy(archives.read().external);
  h.setFetch(async (url) => {
    assert.equal(url, '/Registro/Registrazioni.csv');
    return { ok: true, text: async () => 'Coreografia,Settimana,Insegnante,Tipo attività\n,38,Trainer,LEZIONE DA CONTROLLARE' };
  });
  await page.loadLocalRegistroIssues();
  assert.match(window.document.getElementById('course-issues-status').textContent, /Registro locale separato/);
  assert.match(window.document.getElementById('course-issues-body').textContent, /Trainer/);
  assert.deepEqual(copy(archives.read().external), previous);
  window.document.getElementById('btn-issues-current').click();
  assert.match(window.document.getElementById('course-issues-status').textContent, /Archivio corrente/);
  assert.doesNotMatch(window.document.getElementById('course-issues-body').textContent, /Trainer/);
  let finish;
  h.setFetch(() => new Promise((resolve) => { finish = resolve; }));
  const pending = page.loadLocalRegistroIssues();
  window.document.getElementById('btn-issues-current').click();
  finish({ ok: true, text: async () => 'Coreografia,Settimana,Insegnante\n,38,Trainer' });
  await pending;
  assert.match(window.document.getElementById('course-issues-status').textContent, /Archivio corrente/);
});

test('local VSC_REGISTRO import previews and acquires records without altering the manual store', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  await page.googleSheetsRefreshPromise;
  const previous = copy(h.store.getState());
  page.previewExternalCsv('brano_id,titolo,corso,livello,settimana,anno_accademico\n001,Alpha,Salsa,BASE,38,2026/2027', 'CSV locale');
  assert.equal(h.window.courseArchives.read().external, null);
  h.window.document.querySelector('#archive-preview button').click();
  await tick();
  assert.equal(h.window.courseArchives.read().external.records[0].branoId, '001');
  assert.deepEqual(copy(h.store.getState()), previous);
  assert.match(h.window.document.getElementById('archive-result').textContent, /Copia locale acquisita/);
});

test('failed Google and local reads retain the previous external archive', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  await page.googleSheetsRefreshPromise;
  const archives = h.window.courseArchives;
  archives.persistExternal(archives.validateCsv('brano_id,titolo,corso,livello,settimana,anno_accademico\n001,Alpha,Salsa,BASE,38,2026/2027'));
  const previous = archives.read().external;
  archives.readGoogleSheets = async () => { throw new Error('Google non disponibile'); };
  page.readGoogleSheetFile = async () => { throw new Error('CSV locale non disponibile'); };
  await page.refreshGoogleSheets();
  assert.deepEqual(copy(archives.read().external), copy(previous));
  assert.match(h.window.document.getElementById('archive-result').textContent, /copia esterna precedente è rimasta disponibile/);
});

test('Google acquisition updates the external archive and offline refresh loads the saved local CSV', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  await page.googleSheetsRefreshPromise;
  const archives = h.window.courseArchives;
  const csv = (id) => `brano_id,titolo,corso,livello,settimana,anno_accademico\n${id},Alpha,Salsa,BASE,38,2026/2027`;
  archives.readGoogleSheets = async () => [{ key: 'registrazioni', label: 'Registrazioni', csv: csv('001') }];
  page.saveGoogleSheetFiles = async () => ({ files: ['registrazioni.csv'], directory: 'VSC_PROGRAMMA' });
  const result = await page.refreshGoogleSheets();
  assert.equal(result.snapshot.records[0].branoId, '001');
  assert.equal(archives.read().googleSheetsSync.fileArchiveAvailable, true);

  archives.readGoogleSheets = async () => { throw new Error('Google non disponibile'); };
  page.readGoogleSheetFile = async () => ({ content: csv('002'), modifiedAt: new Date(Date.now() + 10000).toISOString() });
  await page.refreshGoogleSheets();
  assert.equal(archives.read().external.records[0].branoId, '002');
  assert.equal(archives.read().history.at(-1).external.records[0].branoId, '001');
  assert.match(h.window.document.getElementById('archive-result').textContent, /Caricata la copia locale/);
});

test('offline refresh never replaces a newer browser archive with an older or undated CSV', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  await page.googleSheetsRefreshPromise;
  const archives = h.window.courseArchives;
  const csv = (id) => `brano_id,titolo,corso,livello,settimana,anno_accademico\n${id},Alpha,Salsa,BASE,38,2026/2027`;
  archives.persistExternal(archives.validateCsv(csv('001')), { acquiredAt: '2026-12-27T12:00:00Z' });
  const previous = copy(archives.read().external);
  archives.readGoogleSheets = async () => { throw new Error('Google non disponibile'); };
  for (const modifiedAt of ['2026-12-27T10:00:00Z', '']) {
    page.readGoogleSheetFile = async () => ({ content: csv('002'), modifiedAt });
    await page.refreshGoogleSheets();
    assert.deepEqual(copy(archives.read().external), previous);
    assert.match(h.window.document.getElementById('archive-result').textContent, /Conservata la copia già acquisita/);
  }
});

test('external export reports native save success and errors in the archive status', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  await page.googleSheetsRefreshPromise;
  const archives = h.window.courseArchives;
  archives.persistExternal(archives.validateCsv('brano_id,titolo,corso,livello,settimana,anno_accademico\n001,Alpha,Salsa,BASE,38,2026/2027'));
  let saved;
  h.window.electronAPI = { courseProgramFiles: {
    saveCsv: async (value) => { saved = value; return { ok: true, filePath: 'programma.csv' }; }
  } };
  await page.exportSeason();
  assert.match(saved.content, /,001,Alpha,/);
  assert.match(h.window.document.getElementById('archive-result').textContent, /CSV salvato: programma.csv/);
  h.window.electronAPI.courseProgramFiles.saveCsv = async () => ({ ok: false, error: 'Disco non disponibile' });
  await page.exportSeason();
  assert.match(h.window.document.getElementById('archive-result').textContent, /Disco non disponibile/);
  assert.equal(h.window.document.getElementById('archive-result').classList.contains('is-error'), true);
});

test('external records default to descending weeks and sort in both directions', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  const document = h.window.document;
  page.brani = [
    { id: '001', titolo: 'Zulu' },
    { id: '010', titolo: 'Alfa' },
    { id: '002', titolo: 'Beta' }
  ];
  const records = [record('001', 'BASE', 2), record('010', 'INTERMEDIO', 10), record('002', 'AVANZATO', 1)];
  h.window.courseArchives.persistExternal({ valid: records, rejected: [], ambiguous: [], total: records.length });
  page.render(year);
  const body = document.getElementById('course-records-body');
  const visibleIds = () => Array.from(body.children, (row) => row.children[2].textContent);
  assert.deepEqual(visibleIds(), ['010', '001', '002']);
  assert.equal(document.querySelector('.course-records-panel .course-records-table th').getAttribute('aria-sort'), 'descending');
  for (const [field, ascending, descending] of [
    ['week', ['002', '001', '010'], ['010', '001', '002']],
    ['level', ['002', '001', '010'], ['010', '001', '002']],
    ['id', ['001', '002', '010'], ['010', '002', '001']],
    ['title', ['010', '002', '001'], ['001', '002', '010']]
  ]) {
    const button = document.getElementById(`btn-sort-course-${field}`);
    button.click();
    assert.deepEqual(visibleIds(), ascending, `${field} ascending`);
    assert.match(button.textContent, /↑/);
    button.click();
    assert.deepEqual(visibleIds(), descending, `${field} descending`);
    assert.match(button.textContent, /↓/);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    page.render();
    assert.deepEqual(visibleIds(), descending, `${field} order survives refresh`);
    assert.match(document.getElementById('course-record-count').textContent, /3 record/);
    assert.equal(JSON.stringify(h.window.courseArchives.read().external.records), JSON.stringify(records));
  }
  let exported;
  page.download = (_name, text) => { exported = text; };
  page.exportSeason();
  assert.match(exported, /,001/);
  assert.match(exported, /,002/);
  assert.match(exported, /,010/);
});

test('external course program leaves duplicate titles unresolved and omits non-choreography activities', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  const document = h.window.document;
  page.brani = [
    { id: '020', titolo: 'Stesso nome' },
    { id: '010', titolo: 'Stesso nome' }
  ];
  h.window.courseArchives.persistExternal({
    valid: [
      { id: 'choreo', branoId: '', title: 'Stesso nome', week: 10, level: 'BASE', activity: 'Coreografia', source: 'external' },
      { id: 'review', branoId: '', title: 'Ripasso', week: 9, level: 'BASE', activity: ' Ripasso ', source: 'external' },
      { id: 'none', branoId: '', title: 'Nessuna coreografia inserita', week: 8, level: 'BASE', activity: 'nessuna coreografia inserita', source: 'external' }
    ],
    rejected: [], ambiguous: [], total: 3
  });
  h.window.courseArchives.setActive('external');

  page.renderSelectedSeason();

  const rows = Array.from(document.querySelectorAll('#course-records-body tr'));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].children[2].textContent, 'ID mancante');
  assert.match(document.getElementById('course-record-count').textContent, /1 record/);
  assert.doesNotMatch(document.getElementById('course-records-body').textContent, /Ripasso|Nessuna coreografia inserita/);
});

test('season view combines level and inclusive week filters without limiting CSV export', async (t) => {
  const h = await harness(true);
  t.after(() => h.dom.window.close());
  const page = h.window.choreoCoursePage;
  const document = h.window.document;
  const records = [record('001', 'BASE', 1), record('002', 'BASE', 3), record('003', 'INTERMEDIO', 2), record('004', 'BASE', 52)];
  h.window.courseArchives.persistExternal({ valid: records, rejected: [], ambiguous: [], total: records.length });
  page.render(year);
  const level = document.getElementById('course-records-level-filter');
  const week = document.getElementById('course-records-week-filter');
  const visibleIds = () => Array.from(document.getElementById('course-records-body').children,
    (row) => row.children[2]?.textContent).filter(Boolean);
  assert.equal(week.options.length, 53);
  level.value = 'BASE';
  level.dispatchEvent(new h.window.Event('change'));
  week.value = '3';
  week.dispatchEvent(new h.window.Event('change'));
  assert.deepEqual(visibleIds(), ['002', '001']);
  assert.match(document.getElementById('course-record-count').textContent, /4 record/);
  let exported = '';
  page.download = (_name, text) => { exported = text; };
  page.exportSeason();
  for (const id of ['001', '002', '003', '004']) assert.match(exported, new RegExp(`,${id}`));
});

test('Bordero combines curriculum level/week with existing filters and resets when season changes', async (t) => {
  const h = await harness();
  t.after(() => h.dom.window.close());
  h.window.document.body.innerHTML = '<select id="course-board-level"></select><select id="course-board-course"></select><select id="course-board-week"></select><span id="course-board-season"></span><p id="course-board-status"></p>';
  h.window.BORDERO_CONFIG = { LIVELLI: ['BASE', 'INTERMEDIO'], CACHE_KEY_CHOREO_LEVEL_SELECTION: 'selection' };
  const values = new Map();
  h.window.Storage = { get: (key, fallback) => values.get(key) || fallback, set: (key, value) => values.set(key, value) };
  h.window.logger = { info() {}, debug() {} };
  h.window.filterBraniByDuplicateTitleVisibility = (items) => items;
  h.setRemote({ activeSeason: year, seasons: { [year]: season([record('001'), record('002', 'BASE', 3), record('003', 'INTERMEDIO', 1)]) } });
  await h.store.load({ force: true });
  h.window.eval(read('Bordero/pages/bordero.js'));
  const manager = Object.create(h.window.BorderoTableManager.prototype);
  Object.assign(manager, {
    allBrani: [{ id: '001', richieste: '1' }, { id: '002', richieste: '' }, { id: '003', richieste: '1' }, { id: '004', richieste: '' }],
    currentFilters: {}, currentSearch: '', currentSort: null, renderTable() {}, updateStats() {}, applyNextSelectionPriority: (items) => items
  });
  manager.setupCourseProgramFilter();
  const level = h.window.document.getElementById('course-board-level');
  const week = h.window.document.getElementById('course-board-week');
  assert.equal(week.options.length, 53);
  level.value = 'BASE';
  level.dispatchEvent(new h.window.Event('change'));
  week.value = '1';
  week.dispatchEvent(new h.window.Event('change'));
  assert.deepEqual(Array.from(manager.filteredBrani, (item) => item.id), ['001']);
  week.value = '3';
  week.dispatchEvent(new h.window.Event('change'));
  assert.deepEqual(Array.from(manager.filteredBrani, (item) => item.id), ['001', '002']);
  manager.currentFilters = { richieste: { mode: 'hasValue' } };
  manager.applyFilters();
  assert.deepEqual(Array.from(manager.filteredBrani, (item) => item.id), ['001']);
  h.setRemote({ activeSeason: '2025-2026', seasons: { '2025-2026': { id: '2025-2026', records: [] } } });
  await tick();
  await h.store.load({ force: true });
  assert.equal(level.value, '');
  assert.equal(manager.filteredBrani.length, 2);
});
