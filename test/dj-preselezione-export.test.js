const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { createDjPreselectionExportHandler } = require('../Bordero/server/dj-preselezione-export');

function temporaryDirectory(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dj-preselezione-export-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

function jsonToCsv(rows, headers) {
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [headers.map(escape).join(','), ...rows.map((row) => headers.map((header) => escape(row[header])).join(','))].join('\n') + '\n';
}

const fixedDate = () => new Date(2026, 11, 8, 12);

test('CSV export uses the active list name, local date, UTF-8 BOM and selected song details', async (t) => {
  const directory = temporaryDirectory(t);
  const handler = createDjPreselectionExportHandler({ directory, jsonToCsv, now: fixedDate });
  const response = responseRecorder();

  await handler({
    body: {
      format: 'csv',
      playlistName: 'Serata/Finale',
      rows: [{ Ordine: 1, Lista: 'Serata/Finale', Coreografia: 'Valzer', Autore: 'Artista' }]
    }
  }, response);

  const expectedPath = path.join(directory, '2026-12-08 - Serata_Finale.csv');
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.filePath, expectedPath);
  const content = fs.readFileSync(expectedPath, 'utf8');
  assert.ok(content.startsWith('\uFEFF'));
  assert.match(content, /Ordine,Lista,Coreografia,Autore/);
  assert.match(content, /1,Serata\/Finale,Valzer,Artista/);
});

test('Excel export places headers first and formats the worksheet for readability', async (t) => {
  const directory = temporaryDirectory(t);
  const handler = createDjPreselectionExportHandler({ directory, jsonToCsv, now: fixedDate });
  const response = responseRecorder();

  await handler({
    body: {
      format: 'xlsx',
      playlistName: 'Serata/Finale',
      rows: [
        { Ordine: 1, Lista: 'Serata/Finale', Coreografia: 'Valzer', Autore: 'Artista' },
        { Ordine: 2, Lista: 'Serata/Finale', Coreografia: 'Polka', Autore: 'Altra artista' }
      ]
    }
  }, response);

  const expectedPath = path.join(directory, '2026-12-08 - Serata_Finale.xlsx');
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.filePath, expectedPath);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(expectedPath);
  const worksheet = workbook.getWorksheet('Preselezione');
  assert.equal(worksheet.getCell('A1').value, 'Ordine');
  assert.equal(worksheet.getCell('C1').value, 'Coreografia');
  assert.equal(worksheet.getCell('C2').value, 'Valzer');
  assert.equal(worksheet.getCell('C3').value, 'Polka');
  assert.equal(worksheet.getCell('A1').font.bold, true);
  assert.equal(worksheet.getCell('A1').fill.fgColor.argb, 'FFFF7F00');
  assert.equal(worksheet.getCell('A1').border.bottom.style, 'thin');
  assert.equal(worksheet.getCell('A2').fill.fgColor.argb, 'FFF1F5F9');
  assert.equal(worksheet.views[0].ySplit, 1);
  assert.equal(worksheet.autoFilter, 'A1:D1');
});

test('CSV and Excel coexist and re-export replaces only the selected format', async (t) => {
  const directory = temporaryDirectory(t);
  const handler = createDjPreselectionExportHandler({ directory, jsonToCsv, now: fixedDate });
  const exportTrack = async (format, title) => {
    const response = responseRecorder();
    await handler({ body: {
      format,
      playlistName: 'Serata',
      rows: [{ Ordine: 1, Lista: 'Serata', Coreografia: title }]
    } }, response);
    assert.equal(response.statusCode, 200, response.body?.error);
    return response.body.filePath;
  };

  const csvPath = await exportTrack('csv', 'Prima versione');
  const xlsxPath = await exportTrack('xlsx', 'Prima versione');
  assert.equal(path.basename(csvPath), '2026-12-08 - Serata.csv');
  assert.equal(path.basename(xlsxPath), '2026-12-08 - Serata.xlsx');
  const originalExcel = fs.readFileSync(xlsxPath);

  assert.equal(await exportTrack('csv', 'CSV aggiornato'), csvPath);
  const updatedCsv = fs.readFileSync(csvPath, 'utf8');
  assert.match(updatedCsv, /CSV aggiornato/);
  assert.deepEqual(fs.readFileSync(xlsxPath), originalExcel);

  assert.equal(await exportTrack('xlsx', 'Excel aggiornato'), xlsxPath);
  assert.equal(fs.readFileSync(csvPath, 'utf8'), updatedCsv);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(xlsxPath);
  assert.equal(workbook.getWorksheet('Preselezione').getCell('C2').value, 'Excel aggiornato');
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    '2026-12-08 - Serata.csv',
    '2026-12-08 - Serata.xlsx'
  ]);
});

test('export rejects unsupported formats without creating a file', async (t) => {
  const directory = temporaryDirectory(t);
  const handler = createDjPreselectionExportHandler({ directory, jsonToCsv, now: fixedDate });
  const response = responseRecorder();

  await handler({ body: { format: 'xls', playlistName: 'Serata', rows: [{ Ordine: 1 }] } }, response);

  assert.equal(response.statusCode, 400);
  assert.equal(response.body.ok, false);
  assert.deepEqual(fs.readdirSync(directory), []);
});
