const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const siae = require('../Bordero/server/siae-export');

const source = fs.readFileSync(path.join(__dirname, '..', 'unified-server.js'), 'utf8');

function section(start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, `Sezione non trovata: ${start}`);
  return source.slice(first, last);
}

function loadHandlers(log = [], catalog = [], extraCsv = null) {
  const handlers = {};
  const writes = [];
  const mockFs = {
    readFileSync(file) {
      if (file === 'eventi-log') return JSON.stringify(log);
      if (file === 'eventi-brani') return JSON.stringify(catalog);
      if (file === path.join('root', 'Eventi', 'Coreografie_Aggiuntive.csv') && extraCsv !== null) return extraCsv;
      throw new Error(`Lettura inattesa: ${file}`);
    },
    existsSync() { return extraCsv !== null; },
    writeFileSync(file, content, encoding) { writes.push({ file, content, encoding }); }
  };
  const context = {
    app: { post(route, handler) { handlers.bordero = handler; } },
    router: { get(route, handler) { handlers.eventi = handler; } },
    fs: mockFs,
    path,
    __dirname: 'root',
    pathLog: 'eventi-log',
    pathBrani: 'eventi-brani',
    pathCsv: 'eventi-log.csv',
    sanitizeSiaeEventName: value => value,
    setBorderoApiCors() {},
    ensureSiaeExportDir: () => 'exports',
    getSiaeExportPath: name => path.join('exports', name),
    normalizeForSort: value => String(value || '').toLowerCase(),
    detectCsvDelimiter: () => ',',
    ...siae,
    console
  };
  vm.createContext(context);
  vm.runInContext(section('function parseCsvLine(', 'function normalizeLogState('), context);
  vm.runInContext(section('function normalizeLogState(', '// Export CSV per SIAE'), context);
  vm.runInContext(section("app.post('/api/bordero/export-siae'", "app.get('/api/bordero/download-siae/"), context);
  vm.runInContext(section("router.get('/export-csv'", '// Download CSV (supporta'), context);
  return { handlers, writes };
}

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

const tracks = [
  { id: '1', flag: 'X', brano: 'Brano A', autore: 'Autore A', compositore: 'Compositore A', performer: 'Gruppo A', durata: '03:37' },
  { id: '2', flag: 'X', brano: 'Brano B', autore: 'Autore B', durata: '03:29' },
  { id: '3', flag: 'X', brano: 'Brano C', autore: 'Autore C', durata: '03:43' },
  { id: '4', flag: 'X', brano: 'Brano D', autore: 'Autore D', durata: '06:05' },
  { id: '5', flag: 'X', brano: 'Brano è', autore: 'Autore E', durata: '02:39' }
];

test('Borderò esporta cinque brani con campi distinti e durata solo per 107/C', () => {
  const { handlers, writes } = loadHandlers();
  for (const model of ['107/SM', '107/C']) {
    const res = response();
    handlers.bordero({ body: { brani: tracks, evento: 'Test', model, order: 'alfabetico' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.count, 5);
    const rows = writes.at(-1).content.replace(/^\uFEFF/, '').split('\r\n');
    assert.equal(rows.length, 6);
    assert.equal(rows[0], 'Titolo,Autore,Compositore,Performer,Durata');
    assert.equal(rows[1], `Brano A,,Compositore A,Autore A,${model === '107/C' ? '03:37' : ''}`);
    assert.equal(rows[2], `Brano B,,,Autore B,${model === '107/C' ? '03:29' : ''}`);
    assert.match(rows[5], /^Brano è,,,Autore E,/);
  }
});

test('Borderò rifiuta esportazioni senza brani eseguiti', () => {
  const { handlers, writes } = loadHandlers();
  const res = response();
  handlers.bordero({ body: { brani: [{ ...tracks[0], flag: '' }] } }, res);
  assert.equal(res.statusCode, 400);
  assert.equal(writes.length, 0);
});

test('Eventi esporta il campo autore del catalogo come performer', () => {
  const log = tracks.map(track => ({ id: track.id, stato: 'eseguito' }));
  const { handlers, writes } = loadHandlers(log, tracks);
  const res = response();
  handlers.eventi({ query: { siae: '1', model: '107/C', order: 'alfabetico' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.count, 5);
  const rows = writes[0].content.replace(/^\uFEFF/, '').split('\r\n');
  assert.equal(rows.length, 6);
  assert.equal(rows[1], 'Brano A,,Compositore A,Autore A,03:37');
  assert.equal(rows[2], 'Brano B,,,Autore B,03:29');
});

test('Eventi non crea un CSV SIAE vuoto se non vi sono brani eseguiti', () => {
  const { handlers, writes } = loadHandlers([{ id: '1', stato: 'prenotato' }], tracks);
  const res = response();
  handlers.eventi({ query: { siae: '1', model: '107/C' } }, res);
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /Nessun brano eseguito/);
  assert.equal(writes.length, 0);
});

test('Eventi preserva il performer distinto nel CSV delle coreografie aggiuntive', () => {
  const extra = [
    'Colonna 1,Colonna 2,ID,coreografia,brano,compositore,autore,durata,performer',
    ',,extra1,Coreografia,Brano Extra,Compositore,,04:20,Gruppo'
  ].join('\n');
  const { handlers, writes } = loadHandlers([{ id: 'extra1', stato: 'eseguito' }], [], extra);
  const res = response();
  handlers.eventi({ query: { siae: '1', model: '107/C' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(writes[0].content.split('\r\n')[1], 'Brano Extra,,Compositore,Gruppo,04:20');
});

test('Il catalogo Eventi mantiene un performer esplicito senza inventarlo', () => {
  const utilsSource = fs.readFileSync(path.join(__dirname, '..', 'Eventi', 'brani-utils.js'), 'utf8');
  const start = utilsSource.indexOf('function detectCsvDelimiter(');
  const end = utilsSource.indexOf('function saveBraniJson(', start);
  assert.ok(start >= 0 && end > start);
  const csv = [
    'Colonna 1,Colonna 2,ID,coreografia,brano,autore,compositore,performer,durata',
    ',,1,Coreografia,Brano,Autore,Compositore,Gruppo,03:20',
    ',,2,Altra coreografia,Altro brano,Altro autore,,,04:00'
  ].join('\n');
  const context = {
    fs: {
      existsSync: file => file === 'catalog',
      readFileSync: () => csv
    },
    BORDERO_CSV_PATH: 'catalog',
    BORDERO_CSV_NAME: 'catalog',
    BASE_CSV_PATH: 'base',
    LEGACY_BASE_CSV_PATH: 'legacy',
    EXTRA_CSV_PATH: 'extra'
  };
  vm.createContext(context);
  vm.runInContext(utilsSource.slice(start, end), context);
  const result = vm.runInContext('loadBraniFromSources()', context);
  assert.equal(result.brani[0].performer, 'Gruppo');
  assert.equal(result.brani[0].autore, 'Autore');
  assert.equal(Object.hasOwn(result.brani[1], 'performer'), false);
});

test('La variante Eventi legacy usa la stessa mappatura SIAE', () => {
  const legacySource = fs.readFileSync(path.join(__dirname, '..', 'Eventi', 'eventi-server.js'), 'utf8');
  const start = legacySource.indexOf("router.get('/export-csv'");
  const end = legacySource.indexOf("router.get('/download-siae/", start);
  assert.ok(start >= 0 && end > start);
  let handler;
  const writes = [];
  const context = {
    router: { get(route, fn) { handler = fn; } },
    fs: {
      readFileSync(file) {
        return JSON.stringify(file === 'eventi-log' ? [{ id: '1', stato: 'eseguito' }] : tracks);
      },
      writeFileSync(file, content) { writes.push(content); }
    },
    pathLog: 'eventi-log',
    pathBrani: 'eventi-brani',
    getSiaeExportPath: name => name,
    ...siae,
    console
  };
  vm.runInNewContext(legacySource.slice(start, end), context);
  const res = response();
  handler({ query: { siae: '1', model: '107/C' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(writes[0].replace(/^\uFEFF/, '').split('\r\n')[1], 'Brano A,,Compositore A,Autore A,03:37');
});

test('Borderò ed Eventi producono lo stesso CSV SIAE dagli stessi brani', () => {
  const log = tracks.map(track => ({ id: track.id, stato: 'eseguito' }));
  const { handlers, writes } = loadHandlers(log, tracks);
  for (const model of ['107/SM', '107/C']) {
    const bordero = response();
    handlers.bordero({ body: { brani: tracks, evento: 'Test', model, order: 'alfabetico' } }, bordero);
    const borderoCsv = writes.at(-1).content;
    const eventi = response();
    handlers.eventi({ query: { siae: '1', model, order: 'alfabetico' } }, eventi);
    assert.equal(eventi.statusCode, 200);
    assert.equal(writes.at(-1).content, borderoCsv);
  }
});

test('I due percorsi applicano lo stesso ordinamento e conservano i performer espliciti', () => {
  const songs = [
    { id: '1', flag: 'X', brano: 'È, "brano"', autore: '', performer: 'Gruppo', durata: '03:00', timestamp: '2026-12-29T22:00:00Z' },
    { id: '2', flag: 'X', brano: 'Alpha', autore: 'Artista', durata: '02:00', timestamp: '2026-12-29T21:00:00Z' },
    { id: '3', flag: 'X', brano: 'Zeta', autore: 'Altro', durata: '', timestamp: '' }
  ];
  const log = songs.map(song => ({ id: song.id, stato: 'eseguito', timestamp: song.timestamp }));
  const { handlers, writes } = loadHandlers(log, songs);
  for (const order of ['alfabetico', 'cronologico']) {
    handlers.bordero({ body: { brani: songs, evento: 'Test', model: '107/C', order } }, response());
    const borderoCsv = writes.at(-1).content;
    handlers.eventi({ query: { siae: '1', model: '107/C', order } }, response());
    assert.equal(writes.at(-1).content, borderoCsv);
    assert.match(borderoCsv, /È  brano,,,Gruppo,03:00/);
  }
});
