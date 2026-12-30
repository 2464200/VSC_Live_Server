const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const read = file => fs.readFileSync(file, 'utf8');

test('Le scelte SIAE sono identiche nei tre percorsi e Annulla non seleziona un valore', async (t) => {
  const script = read('Eventi/public/siae-dialog.js');
  assert.equal(script, read('Bordero/js/siae-dialog.js'));
  assert.equal(script, read('public/Bordero/js/siae-dialog.js'));
  const css = read('Eventi/public/siae-dialog.css');
  assert.equal(css, read('Bordero/assets/css/siae-dialog.css'));
  assert.equal(css, read('public/Bordero/assets/css/siae-dialog.css'));

  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.eval(script);

  const model = window.SiaeDialog.chooseModel();
  let dialog = window.document.querySelector('dialog');
  assert.match(dialog.textContent, /107\/SM/);
  assert.match(dialog.textContent, /107\/C/);
  assert.match(dialog.textContent, /Annulla/);
  dialog.returnValue = '107/C';
  dialog.dispatchEvent(new window.Event('close'));
  assert.equal(await model, '107/C');
  assert.equal(window.document.querySelector('dialog'), null);

  const order = window.SiaeDialog.chooseOrder();
  dialog = window.document.querySelector('dialog');
  assert.match(dialog.textContent, /Cronologico/);
  assert.match(dialog.textContent, /Alfabetico/);
  dialog.returnValue = 'cancel';
  dialog.dispatchEvent(new window.Event('close'));
  assert.equal(await order, null);
});

test('Amministrazione Eventi invia modello e ordine e non esporta dopo Annulla', async () => {
  const html = read('Eventi/public/admin.html');
  const start = html.indexOf('async function esportaCsv()');
  const end = html.indexOf('function downloadJSON(', start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const downloads = [];
  const context = {
    window: { SiaeDialog: {
      chooseModel: async () => '107/C',
      chooseOrder: async () => 'alfabetico'
    } },
    verifyPassword: async () => true,
    eventiFetch: async url => {
      calls.push(url);
      return { ok: true, json: async () => ({ csv: '/test.csv' }) };
    },
    triggerFileDownload: url => downloads.push(url),
    alert: message => { throw new Error(message); },
    console
  };
  const vm = require('node:vm');
  vm.createContext(context);
  vm.runInContext(html.slice(start, end), context);
  await context.esportaCsv();
  assert.equal(calls.length, 1);
  assert.match(calls[0], /model=107%2FC/);
  assert.match(calls[0], /order=alfabetico/);
  assert.deepEqual(downloads, ['/test.csv']);

  context.window.SiaeDialog.chooseOrder = async () => null;
  await context.esportaCsv();
  assert.equal(calls.length, 1);
  assert.equal(downloads.length, 1);
});

test('Eventi invia modello e ordine solo dopo le due scelte', async (t) => {
  const dom = new JSDOM(read('Eventi/public/eventi.html'), {
    url: 'http://localhost:5500/eventi/eventi.html',
    runScripts: 'outside-only'
  });
  t.after(() => dom.window.close());
  if (dom.window.document.readyState === 'loading') {
    await new Promise(resolve => dom.window.document.addEventListener('DOMContentLoaded', resolve, { once: true }));
  }
  const { window } = dom;
  const calls = [];
  window.showListaMessage = () => {};
  window.checkServerOnline = async () => false;
  window.eval(read('Eventi/public/eventi.js'));
  window.verifyPassword = async () => true;
  window.SiaeDialog = { chooseModel: async () => '107/C', chooseOrder: async () => 'cronologico' };
  window.fetchJSON = async url => { calls.push(url); return { fileName: 'test.csv' }; };
  window.eval('bindProtectedActionButtons();');
  window.document.getElementById('btn-export').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
  assert.match(calls[0], /model=107%2FC/);
  assert.match(calls[0], /order=cronologico/);
  assert.match(calls[0], /duration=1/);

  window.SiaeDialog.chooseModel = async () => null;
  window.document.getElementById('btn-export').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls.length, 1);
});

test('Borderò invia il modello scelto e non esporta dopo Annulla', async () => {
  const vm = require('node:vm');
  const script = read('Bordero/pages/bordero.js');
  const start = script.indexOf('  async exportSerataToSIAE()');
  const end = script.indexOf('  /**\n   * Salva automaticamente', start);
  assert.ok(start >= 0 && end > start);
  const requests = [];
  const context = {
    window: {
      location: { origin: 'http://localhost:5500' },
      SiaeDialog: { askPassword: async () => true, chooseModel: async () => '107/SM', chooseOrder: async () => 'alfabetico' }
    },
    fetch: async (url, options) => {
      requests.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ ok: true, count: 1, fileName: 'test.csv' }) };
    },
    Toast: { warning() {}, success() {}, error(message) { throw new Error(message); } },
    logger: { info() {}, error() {} }
  };
  vm.createContext(context);
  const Manager = vm.runInContext(`(class { ${script.slice(start, end)} })`, context);
  const manager = new Manager();
  manager.allBrani = [{ flag: 'X', brano: 'Test' }];
  manager.serata = { evento: 'Serata originale' };
  manager.isExecutedBrano = brano => brano.flag === 'X';
  context.window.SiaeDialog.chooseModel = async () => {
    manager.serata.evento = '';
    return '107/SM';
  };
  await manager.exportSerataToSIAE();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].model, '107/SM');
  assert.equal(requests[0].order, 'alfabetico');
  assert.equal(requests[0].includeDuration, false);
  assert.equal(requests[0].evento, 'Serata originale');

  context.window.SiaeDialog.chooseOrder = async () => null;
  await manager.exportSerataToSIAE();
  assert.equal(requests.length, 1);

  context.window.SiaeDialog.askPassword = async () => false;
  context.window.SiaeDialog.chooseModel = async () => assert.fail('modello chiesto senza password');
  assert.equal(await manager.exportSerataToSIAE(), false);
  assert.equal(requests.length, 1);
});

test('La password errata non conferma; quella corretta sì', async (t) => {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  window.HTMLDialogElement.prototype.close = function (value) {
    this.returnValue = value;
    this.dispatchEvent(new window.Event('close'));
  };
  window.SYSTEM_PASSWORD = 'segreta';
  window.eval(read('Bordero/js/siae-dialog.js'));
  const submit = () => {
    const event = new window.Event('submit', { cancelable: true });
    window.document.querySelector('form').dispatchEvent(event);
    return !event.defaultPrevented;
  };

  const accepted = window.SiaeDialog.askPassword();
  const input = window.document.querySelector('input[type=password]');
  input.value = 'errata';
  assert.equal(submit(), false);
  assert.equal(window.document.querySelector('.siae-choice-error').hidden, false);
  input.value = 'segreta';
  assert.equal(submit(), true);
  window.document.querySelector('dialog').close('ok');
  assert.equal(await accepted, true);

  const cancelled = window.SiaeDialog.askPassword();
  window.document.querySelector('.siae-choice-cancel').click();
  assert.equal(await cancelled, false);
});

test('Termina serata non azzera i brani se il file SIAE non viene creato né confermato', async () => {
  const vm = require('node:vm');
  const script = read('Bordero/pages/bordero.js');
  const start = script.indexOf('  async finishSerata()');
  const end = script.indexOf('  /**\n   * UserForm', start);
  const context = {
    window: {
      SiaeDialog: { confirmFinishWithoutFile: async () => false },
      AppDialog: { confirm: async () => true }
    },
    dataLoader: { archiveCurrentSerata: () => assert.fail('serata archiviata') }
  };
  vm.createContext(context);
  const Manager = vm.runInContext(`(class { ${script.slice(start, end)} })`, context);
  const manager = new Manager();
  manager.serata = {};
  manager.allBrani = [{ flag: 'X' }];
  manager.exportSerataToSIAE = async () => false;
  await manager.finishSerata();
  assert.equal(manager.allBrani[0].flag, 'X');
});
