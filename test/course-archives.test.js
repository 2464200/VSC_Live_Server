const test = require('node:test');
const assert = require('node:assert/strict');
const archives = require('../Bordero/js/course-archives');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const csv = [
  'record_id,brano_id,titolo,corso,livello,settimana,anno_accademico,insegnante',
  'r-01,001,Alpha,Salsa,BASE,38,2026/2027,Anna',
  'r-02,001,Alpha,Salsa,BASE,38,2026/2027,Anna',
  'r-03,002,Alpha,Bachata,BASE,41,2026/2027,Luisa',
  'r-04,003,Beta,Salsa,BASE,54,2026/2027,Marco'
].join('\n');

test('CSV preview preserves zero-padded IDs, reports repeats, invalid rows and ambiguous titles', () => {
  const result = archives.validateCsv(csv);
  assert.equal(result.valid.length, 2);
  assert.equal(result.valid[0].branoId, '001');
  assert.equal(result.valid[0].sourceId, 'r-01');
  assert.equal(result.rejected.length, 2);
  assert.equal(result.rejected[0].duplicate, true);
  assert.match(result.rejected[1].reason, /settimana non valida/);
  assert.equal(result.ambiguous.length, 2);
});

test('reimported identical records keep deterministic IDs and do not create duplicates', () => {
  const input = 'brano_id,titolo,livello,settimana,anno_accademico\n001,Alpha,BASE,38,2026/2027';
  const first = archives.validateCsv(input).valid[0];
  const second = archives.validateCsv(input).valid[0];
  assert.equal(first.id, second.id);
  assert.equal(archives.validateCsv(`${input}\n001,Alpha,BASE,38,2026/2027`).rejected.length, 1);
});

test('Registro Coreografie headers map course context and preserve password columns in imported records', () => {
  const input = [
    'Data registrazione,Insegnante,Settimana,Sede corso,Livello corso,Tipo attività,Livello coreografia,Coreografia,Password,_ID_CORSO',
    '30/10/2026,Anna Beretta,44 - Lun 26/10 – Dom 01/11/2026,Giovedì — 21:30 — ALZANO LOMBARDO,BASE,Coreografia spiegata,BASE,CHEYENNE,fixture-secret,course-123'
  ].join('\n');
  const result = archives.validateCsv(input);
  assert.equal(result.valid.length, 1);
  const [record] = result.valid;
  assert.equal(record.title, 'CHEYENNE');
  assert.equal(record.week, 44);
  assert.equal(record.periodYear, '2026');
  assert.equal(record.course, 'Giovedì — 21:30 — ALZANO LOMBARDO');
  assert.equal(record.courseId, 'course-123');
  assert.equal(record.level, 'BASE');
  assert.equal(record.choreoLevel, 'BASE');
  assert.equal(record.activity, 'Coreografia spiegata');
  assert.equal(record.registeredAt, '30/10/2026');
  assert.equal(record.season, '2026/2027');
  assert.equal(record.seasonSource, 'derived-september-august');
  assert.equal(record.raw.Password, 'fixture-secret');
});

test('import issues retain actionable details without exposing raw sensitive fields', () => {
  const parsed = archives.validateCsv([
    'Data registrazione,Insegnante,Settimana,Sede corso,Livello corso,Tipo attività,Coreografia,Password',
    '30/10/2026,Trainer,44 - Lun 26/10 – Dom 01/11/2026,Sala,BASE,Coreografia spiegata,Alpha,fixture-secret',
    ',Trainer,44 - Lun 26/10 – Dom 01/11/2026,Sala,BASE,LEZIONE DA CONTROLLARE,,fixture-secret'
  ].join('\n'));
  const issues = archives.getImportIssues({ records: parsed.valid, rejected: parsed.rejected, ambiguous: parsed.ambiguous });
  assert.equal(issues.length, 2);
  assert.equal(issues[0].status, 'Non acquisita');
  assert.equal(issues[0].instructor, 'Trainer');
  assert.equal(issues[0].activity, 'LEZIONE DA CONTROLLARE');
  assert.equal(issues[1].title, 'Alpha');
  assert.equal(issues[1].registeredAt, '30/10/2026');
  assert.doesNotMatch(JSON.stringify(issues), /fixture-secret|Password/);
});

test('catalog title lookup never resolves duplicate normalized titles to an arbitrary song', () => {
  const catalog = [{ id: '001', title: 'Café Country' }, { id: '002', title: 'Cafe Country' }];
  const getTitle = (song) => song.title;
  assert.deepEqual(archives.findCatalogTitleMatches('Cafe Country', catalog, getTitle), catalog);
  assert.equal(archives.findCatalogTitleMatches('Unknown', catalog, getTitle).length, 0);
  const unique = [{ id: '003', title: 'Alpha' }];
  assert.deepEqual(archives.findCatalogTitleMatches('Alpha', unique, getTitle), unique);
});

test('temporary resolution stays in memory, shares across tabs and never changes the stored archive', () => {
  const channels = new Set();
  class Channel {
    constructor() { channels.add(this); }
    postMessage(data) { for (const channel of channels) if (channel !== this) channel.onmessage?.({ data }); }
    close() { channels.delete(this); }
  }
  const createTab = () => {
    const dom = new JSDOM('<body></body>', { url: 'http://localhost:5500/Bordero/pages/bordero.html', runScripts: 'outside-only' });
    dom.window.BroadcastChannel = Channel;
    dom.window.eval(fs.readFileSync('Bordero/js/course-archives.js', 'utf8'));
    return dom;
  };
  const first = createTab();
  const second = createTab();
  try {
    const records = [
      { id: 'a', title: 'Alpha', branoId: '', week: 38, weekLabel: '38 - 15/09 – 21/09/2026', season: '', course: 'Sala', level: 'BASE' },
      { id: 'b', title: '', branoId: '003', week: 39, season: '2026/2027' },
      { id: 'c', title: 'Unknown', branoId: '', week: 40 }
    ];
    const stored = JSON.stringify({ external: { records }, history: [] });
    first.window.localStorage.setItem(archives.STORAGE_KEY, stored);
    second.window.localStorage.setItem(archives.STORAGE_KEY, stored);
    const catalog = [{ id: '001', title: 'Alpha' }, { id: '002', title: 'Alpha' }, { id: '003', title: 'Beta' }];
    assert.equal(first.window.courseArchives.startTemporary(records, catalog, (song) => song.title), 2);
    const resolved = second.window.courseArchives.getTemporaryRecords();
    assert.equal(resolved[0].branoId, '001');
    assert.equal(resolved[0].season, '2026/2027');
    assert.equal(resolved[1].title, 'Beta');
    assert.equal(resolved[2].branoId, '');
    assert.equal(first.window.localStorage.getItem(archives.STORAGE_KEY), stored);
    assert.equal(second.window.localStorage.getItem(archives.STORAGE_KEY), stored);
    assert.equal(second.window.courseArchives.getRecords()[0].branoId, '');
    second.window.localStorage.setItem(archives.STORAGE_KEY, JSON.stringify({ external: { records: [] } }));
    assert.equal(second.window.courseArchives.getTemporaryRecords(), null);
    second.window.courseArchives.stopTemporary();
    assert.equal(first.window.courseArchives.getTemporaryRecords(), null);
    second.window.localStorage.setItem(archives.STORAGE_KEY, stored);
    first.window.courseArchives.startTemporary(records, catalog, (song) => song.title);
    assert.ok(second.window.courseArchives.getTemporaryRecords());
    first.window.localStorage.setItem(archives.STORAGE_KEY, JSON.stringify({ external: { records: [] } }));
    first.window.dispatchEvent(new first.window.CustomEvent('bordero:course-archive-updated'));
    assert.equal(first.window.courseArchives.getTemporaryRecords(), null);
    assert.equal(second.window.courseArchives.getTemporaryRecords(), null);
  } finally {
    first.window.dispatchEvent(new first.window.Event('pagehide'));
    second.window.dispatchEvent(new second.window.Event('pagehide'));
    first.window.close();
    second.window.close();
    channels.clear();
  }
});

test('JSON read adapter preserves password fields in array records before CSV conversion', () => {
  const json = JSON.stringify({ records: [{ Coreografia: 'Alpha', Settimana: '44 - Lun 26/10 – Dom 01/11/2026', Password: 'fixture-secret' }] });
  const csv = archives.externalPayloadToCsv(json);
  assert.match(csv, /Coreografia/);
  assert.match(csv, /Settimana/);
  assert.match(csv, /Password/);
  assert.match(csv, /fixture-secret/);
});

test('Google sheet snapshots cover every published tab and preserve password cells in the CSV archive', async () => {
  assert.equal(archives.GOOGLE_SHEETS.length, 9);
  const secret = archives.sanitizeSheetCsv('Insegnante,Email,Password\nAnna,anna@example.test,fixture-secret');
  assert.match(secret, /Insegnante,Email,Password/);
  assert.match(secret, /Anna,anna@example\.test,fixture-secret/);
  assert.equal(secret.includes('fixture-secret'), true);
  assert.equal(archives.sanitizeSheetCsv('Settimana,Stato\n38,Attiva'), 'Settimana,Stato\r\n38,Attiva');
  assert.equal(archives.sanitizeSheetCsv('Ruolo,Email\r\n'), 'Ruolo,Email');
  assert.throws(() => archives.sanitizeSheetCsv('A,B\n1,2,3'), /più colonne delle intestazioni/);
  const requested = [];
  const sheets = await archives.readGoogleSheets(async (url) => {
    requested.push(url);
    return { ok: true, text: async () => 'Colonna,Valore\nDato,1' };
  });
  assert.equal(sheets.length, 9);
  assert.equal(requested.length, 9);
  assert.equal(sheets.find((sheet) => sheet.key === 'registrazioni').csv, 'Colonna,Valore\r\nDato,1');
  const automaticSheets = await archives.readGoogleSheets(async () => ({
    ok: true,
    text: async () => 'Colonna,Valore\nDato,1'
  }), { onlyKeys: ['registrazioni'], concurrency: 1 });
  assert.deepEqual(automaticSheets.map((sheet) => sheet.key), ['registrazioni']);
  await assert.rejects(() => archives.readGoogleSheets(async () => ({ ok: false, status: 404, text: async () => '' })), /HTTP 404/);
});

test('Google acquisition retries transient errors but not permanent errors or invalid CSV', async () => {
  let attempts = 0;
  const sheets = await archives.readGoogleSheets(async () => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error('timeout'), { name: 'AbortError' });
    return { ok: true, text: async () => 'A,B\n1,2' };
  }, { onlyKeys: ['registrazioni'] });
  assert.equal(attempts, 2);
  assert.equal(sheets[0].csv, 'A,B\r\n1,2');

  attempts = 0;
  await archives.readGoogleSheets(async () => {
    attempts += 1;
    return attempts === 1 ? { ok: false, status: 503 } : { ok: true, text: async () => 'A,B\n1,2' };
  }, { onlyKeys: ['registrazioni'] });
  assert.equal(attempts, 2);

  attempts = 0;
  await assert.rejects(() => archives.readGoogleSheets(async () => {
    attempts += 1;
    throw Object.assign(new Error('timeout'), { name: 'AbortError' });
  }, { onlyKeys: ['registrazioni'] }), /Timeout leggendo/);
  assert.equal(attempts, 2);

  attempts = 0;
  await assert.rejects(() => archives.readGoogleSheets(async () => {
    attempts += 1;
    return { ok: false, status: 403 };
  }, { onlyKeys: ['registrazioni'] }), /HTTP 403/);
  assert.equal(attempts, 1);

  attempts = 0;
  await assert.rejects(() => archives.readGoogleSheets(async () => {
    attempts += 1;
    return { ok: true, text: async () => 'A,B\n1,2,3' };
  }, { onlyKeys: ['registrazioni'] }), /più colonne delle intestazioni/);
  assert.equal(attempts, 1);
});

test('remote adapter rejects HTML login or spreadsheet pages instead of previewing them as CSV', () => {
  assert.throws(() => archives.externalPayloadToCsv('<!doctype html><html><head><title>Registro</title></head></html>'), /pagina HTML invece dei dati del registro/);
});

test('external snapshot comparison reports additions, removals and changed stable source IDs', () => {
  const previous = [
    { id: 'source-1', sourceId: '1', branoId: '001', title: 'Alpha', week: 38 },
    { id: 'source-2', sourceId: '2', branoId: '002', title: 'Beta', week: 41 }
  ];
  const incoming = [
    { id: 'source-1', sourceId: '1', branoId: '001', title: 'Alpha', week: 39 },
    { id: 'source-3', sourceId: '3', branoId: '003', title: 'Gamma', week: 45 }
  ];
  const delta = archives.compareExternalSnapshot(previous, incoming);
  assert.deepEqual(delta.added, ['source-3']);
  assert.deepEqual(delta.removed, ['source-2']);
  assert.deepEqual(delta.changed, ['source-1']);
});

test('external snapshot comparison detects changes to the linked course ID', () => {
  const delta = archives.compareExternalSnapshot(
    [{ id: 'stable-record', courseId: 'course-123' }],
    [{ id: 'stable-record', courseId: 'course-456' }]
  );
  assert.deepEqual(delta, { added: [], removed: [], changed: ['stable-record'] });
});

test('academic season derivation handles a week crossing December and January', () => {
  const result = archives.validateCsv([
    'Settimana,Sede corso,Livello corso,Coreografia',
    '1 - Lun 29/12 – Dom 04/01/2026,Salsa,BASE,Winter Dance'
  ].join('\n'));
  assert.equal(result.valid[0].week, 1);
  assert.equal(result.valid[0].season, '2025/2026');
});

test('external acquisition is the only source and invalid input preserves prior data', () => {
  const storage = new Map();
  const original = { storage: global.localStorage, window: global.window, CustomEvent: global.CustomEvent };
  global.localStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
  global.window = { dispatchEvent() {} };
  global.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options?.detail; } };
  try {
    const parsed = archives.validateCsv('brano_id,titolo,livello,settimana,anno_accademico\n001,Alpha,BASE,38,2026/2027');
    archives.persistExternal({ ...parsed, origin: 'test isolato' });
    assert.equal(archives.getActive(), 'external');
    const saved = archives.read().external;
    assert.equal(saved.records.length, 1);
    assert.throws(() => archives.persistExternal({ valid: [], total: 0 }), /Nessun record valido/);
    assert.deepEqual(archives.read().external, saved);
    archives.setActive('external');
    assert.equal(archives.getActive(), 'external');
    assert.throws(() => archives.setActive('manual'), /unica fonte/);
    assert.throws(() => archives.setActive('unified'), /unica fonte/);
    archives.persistExternal({ ...parsed, origin: 'aggiornamento in background' }, { activate: false });
    assert.equal(archives.getActive(), 'external');
    assert.deepEqual(archives.getRecords('manual', { records: [{ id: 'manual' }] }), parsed.valid);
    assert.equal(archives.read().external.origin, 'aggiornamento in background');
  } finally {
    if (original.storage === undefined) delete global.localStorage; else global.localStorage = original.storage;
    if (original.window === undefined) delete global.window; else global.window = original.window;
    if (original.CustomEvent === undefined) delete global.CustomEvent; else global.CustomEvent = original.CustomEvent;
  }
});

test('a stale manual preference cannot override imported VSC_REGISTRO records', () => {
  const storage = new Map();
  const original = { storage: global.localStorage, window: global.window, CustomEvent: global.CustomEvent };
  global.localStorage = { getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) };
  global.window = { dispatchEvent() {} };
  global.CustomEvent = class { constructor(type, options) { this.type = type; this.detail = options?.detail; } };
  try {
    storage.set('bordero_course_archives_v1', JSON.stringify({ external: { origin: 'Endpoint Apps Script', records: [{ id: 'imported' }] } }));
    storage.set('bordero_course_archive_active_v1', 'manual');
    assert.equal(archives.getActive(), 'external');
    assert.deepEqual(archives.getRecords('manual', {}), [{ id: 'imported' }]);
    assert.throws(() => archives.setActive('manual'), /unica fonte/);
  } finally {
    if (original.storage === undefined) delete global.localStorage; else global.localStorage = original.storage;
    if (original.window === undefined) delete global.window; else global.window = original.window;
    if (original.CustomEvent === undefined) delete global.CustomEvent; else global.CustomEvent = original.CustomEvent;
  }
});
