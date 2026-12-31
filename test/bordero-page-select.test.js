const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const repoRoot = path.resolve(__dirname, '..');
const borderoPageUrl = 'http://localhost:5500/Bordero/pages/bordero.html';
const htmlPaths = [
  path.join(repoRoot, 'Bordero', 'pages', 'bordero.html'),
  path.join(repoRoot, 'public', 'Bordero', 'pages', 'bordero.html'),
];
const addedPages = [
  '/Bordero/index.html',
  '/eventi/public/eventi.html',
  '/eventi/admin.html',
  '/eventi/coreografie-aggiuntive.html',
  '/eventi/dj-manager.html',
  '/eventi/documentation.html',
  '/eventi/non-spuntati.html',
  '/eventi/prenotati.html',
  '/eventi/qr.html',
  '/eventi/spuntati.html',
  '/eventi/statistiche-dj.html',
  '/eventi/tutti.html',
  '/eventi/visualizer.html',
  '/led-display/',
  '/led-display/off.html',
  '/USERFORM/pages/COUNTDOWN_DISPLAY.html',
  '/USERFORM/pages/REGISTRO-COREOGRAFIE.html',
  '/Bordero/pages/video-player.html',
];

function getPageOptions(filePath) {
  const html = fs.readFileSync(filePath, 'utf8');
  const selector = html.match(/<select id="bordero-page-select"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(selector, `${filePath} must contain the Bordero page selector`);
  return [...selector[1].matchAll(/<option value="([^"]*)">/g)]
    .map(([, value]) => value && new URL(value, borderoPageUrl).pathname)
    .filter(Boolean);
}

test('Bordero quick page selector includes new pages once in both published copies', () => {
  const sourceOptions = getPageOptions(htmlPaths[0]);
  const publicOptions = getPageOptions(htmlPaths[1]);

  assert.deepEqual(publicOptions, sourceOptions);
  assert.equal(new Set(sourceOptions).size, sourceOptions.length, 'page destinations must be unique');
  for (const page of addedPages) {
    assert.ok(sourceOptions.includes(page), `missing quick page destination: ${page}`);
  }
});
