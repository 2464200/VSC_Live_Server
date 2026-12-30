const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const read = file => fs.readFileSync(file, 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

test('I popup condivisi rispondono uno alla volta e le copie sono identiche', async (t) => {
  const script = read('Bordero/js/app-dialog.js');
  assert.equal(script, read('public/Bordero/js/app-dialog.js'));
  assert.equal(script, read('Eventi/public/app-dialog.js'));

  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.eval(script);
  const dialogs = () => window.document.querySelectorAll('dialog');
  const close = value => {
    const dialog = dialogs()[0];
    dialog.returnValue = value;
    dialog.dispatchEvent(new window.Event('close'));
  };

  const first = window.AppDialog.confirm('Primo <b>testo</b>');
  const second = window.AppDialog.confirm('Secondo');
  const third = window.AppDialog.alert('Avviso');
  await tick();
  assert.equal(dialogs().length, 1);
  assert.equal(dialogs()[0].querySelector('p').textContent, 'Primo <b>testo</b>');
  close('ok');
  assert.equal(await first, true);
  await tick();
  close(''); // Esc
  assert.equal(await second, false);
  await tick();
  assert.equal(dialogs()[0].querySelectorAll('button').length, 1);
  close('ok');
  await third;
  assert.equal(dialogs().length, 0);
});

test('Le pagine non usano più popup nativi e caricano il componente prima di usarlo', () => {
  const pages = {
    'Bordero/pages/bordero.html': ['Bordero/pages/bordero.js'],
    'Bordero/pages/risultati.html': ['Bordero/pages/risultati.js'],
    'Bordero/pages/richieste-veloci.html': ['Bordero/pages/richieste-veloci.js'],
    'Bordero/pages/location.html': ['Bordero/pages/location.js'],
    'Bordero/pages/dj-preselezione.html': ['Bordero/pages/dj-preselezione.js'],
    'Bordero/pages/coreografie-stampa.html': ['Bordero/pages/coreografie-stampa.js'],
    'Bordero/pages/coreografie-corsi.html': ['Bordero/pages/coreografie-corsi.js'],
    'Bordero/pages/admin.html': ['Bordero/pages/admin.js'],
    'Bordero/index.html': ['Bordero/js/index.js'],
    'Eventi/public/eventi.html': ['Eventi/public/eventi.js'],
    'Eventi/public/coreografie-aggiuntive.html': ['Eventi/public/coreografie-aggiuntive.js'],
    'Eventi/public/admin.html': [],
    'Eventi/public/dj-manager.html': [],
    'USERFORM/pages/SCRIPT-PDF.html': ['pdf/assets/scriptpdf-workbench.js'],
    'USERFORM/pages/WEBCAM.html': ['USERFORM/js/pagina05-actions.js'],
    'vdj/test-vdj.html': []
  };
  for (const [page, scripts] of Object.entries(pages)) {
    assert.match(read(page), /app-dialog\.js/, page);
    for (const file of [page, ...scripts]) {
      assert.doesNotMatch(read(file), /(^|[^.\w$])(window\.)?(alert|confirm|prompt)\s*\(/m, file);
    }
  }
});
