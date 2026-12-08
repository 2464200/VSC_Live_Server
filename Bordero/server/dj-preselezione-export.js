const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ExcelJS = require('exceljs');

function createDjPreselectionExportHandler({ directory, jsonToCsv, now = () => new Date() }) {
  if (typeof directory !== 'string' || !directory) throw new TypeError('È necessario indicare la cartella di esportazione.');
  if (typeof jsonToCsv !== 'function') throw new TypeError('È necessario indicare il generatore CSV.');

  return async (req, res) => {
    const { format, playlistName, rows } = req.body || {};
    if (!Array.isArray(rows) || rows.length === 0 || rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      return res.status(400).json({ ok: false, error: 'Nessun brano valido da esportare.' });
    }
    if (format !== 'csv' && format !== 'xlsx') {
      return res.status(400).json({ ok: false, error: 'Formato di esportazione non valido.' });
    }
    if (typeof playlistName !== 'string' || !playlistName.trim()) {
      return res.status(400).json({ ok: false, error: 'Nome della lista attiva non valido.' });
    }

    const headers = ['Ordine', 'Lista', ...new Set(rows.flatMap((row) => Object.keys(row).filter((key) => key !== 'Ordine' && key !== 'Lista')))];
    const createdAt = now();
    const datePrefix = `${createdAt.getFullYear()}-${String(createdAt.getMonth() + 1).padStart(2, '0')}-${String(createdAt.getDate()).padStart(2, '0')}`;
    const safePlaylistName = playlistName.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '_').trim().replace(/[. ]+$/g, '') || 'Lista';
    const filePath = path.join(directory, `${datePrefix} - ${safePlaylistName}.${format}`);
    const temporaryPath = `${filePath}.${process.pid}.${crypto.randomUUID()}.tmp`;

    try {
      fs.mkdirSync(directory, { recursive: true });
      if (format === 'csv') {
        const csv = jsonToCsv(rows, headers).replace(/\n/g, '\r\n');
        fs.writeFileSync(temporaryPath, `\uFEFF${csv}`, 'utf8');
      } else {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'VSC Live Server';
        workbook.created = createdAt;
        const worksheet = workbook.addWorksheet('Preselezione', {
          views: [{ state: 'frozen', ySplit: 1 }]
        });
        worksheet.columns = headers.map((header) => ({
          header,
          key: header,
          width: Math.min(Math.max(String(header).length + 3, 14), 36)
        }));
        worksheet.addRows(rows.map((row) => headers.map((header) => row[header] ?? null)));
        worksheet.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: 1, column: headers.length }
        };

        const gridBorder = {
          top: { style: 'thin', color: { argb: 'FFD5DCE3' } },
          left: { style: 'thin', color: { argb: 'FFD5DCE3' } },
          bottom: { style: 'thin', color: { argb: 'FFD5DCE3' } },
          right: { style: 'thin', color: { argb: 'FFD5DCE3' } }
        };
        const headerRow = worksheet.getRow(1);
        headerRow.height = 32;
        headerRow.eachCell({ includeEmpty: true }, (cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFF7F00' } };
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
          cell.border = gridBorder;
        });
        for (let rowNumber = 2; rowNumber <= worksheet.rowCount; rowNumber += 1) {
          const row = worksheet.getRow(rowNumber);
          row.eachCell({ includeEmpty: true }, (cell) => {
            if (rowNumber % 2 === 0) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
            }
            cell.alignment = { vertical: 'top', wrapText: true };
            cell.border = gridBorder;
          });
        }
        await workbook.xlsx.writeFile(temporaryPath);
      }

      fs.renameSync(temporaryPath, filePath);
      return res.json({ ok: true, filePath, trackCount: rows.length });
    } catch (error) {
      fs.rmSync(temporaryPath, { force: true });
      return res.status(500).json({ ok: false, error: error.message });
    }
  };
}

module.exports = { createDjPreselectionExportHandler };
