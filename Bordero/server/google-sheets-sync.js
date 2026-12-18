#!/usr/bin/env node
/**
 * Google Sheets Sync - Download CSV data from Google Sheets.
 *
 * Supports:
 * - Service Account JSON credentials (preferred)
 * - Google API Key fallback
 * - Public CSV export fallback
 */

const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { URL } = require('url');

let google;
let dotenv;

try {
  ({ google } = require('googleapis'));
} catch (err) {
  google = null;
  console.warn('⚠️ googleapis non disponibile: il sync Google verrà saltato e si userà il fallback CSV/URL pubblico.');
}

try {
  dotenv = require('dotenv');
} catch (err) {
  dotenv = null;
  console.warn('⚠️ dotenv non disponibile: si useranno le variabili d’ambiente del sistema.');
}

const envPath = path.join(__dirname, '..', 'config', '.env');
if (dotenv && fs.existsSync(envPath)) {
  dotenv.config({ path: envPath });
} else if (!fs.existsSync(envPath)) {
  console.warn('⚠️ File .env non trovato; si procede con variabili d’ambiente o fallback pubblico.');
}

const API_KEY = process.env.GOOGLE_API_KEY?.trim();
const SERVICE_ACCOUNT_KEY_FILE = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE?.trim();
const SERVICE_ACCOUNT_KEY_JSON = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_JSON?.trim();
const OUTPUT_DIR = path.join(__dirname, '..', 'data');

const SHEETS = [
  {
    name: 'Accoda 8+12',
    output: 'Accoda 8+12.csv',
    richiesteOutput: 'brani.csv',
    baseSource: {
      name: 'Elenco Brani (statico)',
      id: process.env.GOOGLE_SHEET_BRANI,
      range: process.env.GOOGLE_SHEET_BRANI_RANGE || 'A:Z',
      gid: process.env.GOOGLE_SHEET_BRANI_GID || '0',
      publicUrl: process.env.GOOGLE_SHEET_BRANI_PUBLIC_URL?.trim()
    },
    mergeSources: [
      {
        name: 'Modulo 8',
        id: process.env.GOOGLE_SHEET_MODULO8?.trim() || '',
        range: process.env.GOOGLE_SHEET_MODULO8_RANGE || "'Risposte del modulo 8'!A:AI",
        gid: process.env.GOOGLE_SHEET_MODULO8_GID || '1932672514',
        publicUrl: process.env.GOOGLE_SHEET_MODULO8_PUBLIC_URL?.trim() ||
          'https://docs.google.com/spreadsheets/d/e/2PACX-1vQP_nAjR6JfVSlC6eHYDc2xnCAdfJ_Bpt3zKhMyv6VFOTcuMqdX8AHB28pMQz68mZDp6Hrdh8sd5odG/pub?gid=1932672514&single=true&output=csv',
        preferPublicUrl: true,
        expectedHeaders: ['informazioni cronologiche'],
        allowEmpty: true
      },
      {
        name: 'Modulo 12',
        id: process.env.GOOGLE_SHEET_MODULO12?.trim() || '',
        range: process.env.GOOGLE_SHEET_MODULO12_RANGE || "'Risposte del modulo 12'!A:AI",
        gid: process.env.GOOGLE_SHEET_MODULO12_GID || '575474364',
        publicUrl: process.env.GOOGLE_SHEET_MODULO12_PUBLIC_URL?.trim() ||
          'https://docs.google.com/spreadsheets/d/e/2PACX-1vQP_nAjR6JfVSlC6eHYDc2xnCAdfJ_Bpt3zKhMyv6VFOTcuMqdX8AHB28pMQz68mZDp6Hrdh8sd5odG/pub?gid=575474364&single=true&output=csv',
        preferPublicUrl: true,
        expectedHeaders: ['informazioni cronologiche'],
        allowEmpty: true
      }
    ]
  },
  {
    name: 'Comuni',
    id: process.env.GOOGLE_SHEET_COMUNI,
    range: 'A:Z',
    output: 'comuni_italia.csv',
    gid: process.env.GOOGLE_SHEET_COMUNI_GID || '0',
    publicUrl: process.env.GOOGLE_SHEET_COMUNI_PUBLIC_URL?.trim()
  },
  {
    name: 'DJ/dBase',
    id: process.env.GOOGLE_SHEET_DBASE,
    range: 'A:Z',
    output: 'deejay.csv',
    gid: process.env.GOOGLE_SHEET_DBASE_GID || '0',
    publicUrl: process.env.GOOGLE_SHEET_DBASE_PUBLIC_URL?.trim(),
    disabledByDefault: true
  }
];

if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

function escapeCSV(field) {
  if (field === null || field === undefined) return '';
  const str = String(field).trim();
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

function valuesToCSV(values) {
  if (!values || values.length === 0) return '';
  return values.map(row => row.map(escapeCSV).join(',')).join('\n');
}

function hasDataRows(values) {
  return Array.isArray(values) && values.slice(1).some((row) =>
    Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')
  );
}

function writeCsvFilesSafely(files) {
  const token = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const prepared = files.map(({ filePath, csvContent }) => {
    const normalized = String(csvContent || '').trim();
    if (!normalized) {
      throw new Error(`CSV vuoto per ${path.basename(filePath)}`);
    }

    return {
      filePath,
      temporaryPath: `${filePath}.${token}.tmp`,
      backupPath: `${filePath}.${token}.bak`,
      contents: `${normalized}\n`,
      backedUp: false,
      installed: false
    };
  });

  try {
    for (const file of prepared) {
      fs.writeFileSync(file.temporaryPath, file.contents, 'utf8');
    }
    for (const file of prepared) {
      if (fs.existsSync(file.filePath)) {
        fs.renameSync(file.filePath, file.backupPath);
        file.backedUp = true;
      }
    }
    for (const file of prepared) {
      fs.renameSync(file.temporaryPath, file.filePath);
      file.installed = true;
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const file of [...prepared].reverse()) {
      try {
        if (file.installed) fs.rmSync(file.filePath, { force: true });
        if (file.backedUp && fs.existsSync(file.backupPath)) {
          fs.renameSync(file.backupPath, file.filePath);
        }
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
      try {
        fs.rmSync(file.temporaryPath, { force: true });
      } catch (cleanupError) {
        rollbackErrors.push(cleanupError);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError([error, ...rollbackErrors], 'Scrittura CSV fallita e rollback incompleto.');
    }
    throw error;
  }

  for (const file of prepared) {
    if (!file.backedUp) continue;
    try {
      fs.rmSync(file.backupPath, { force: true });
    } catch (error) {
      console.warn(`   ⚠️ Backup CSV non eliminato (${path.basename(file.backupPath)}): ${error.message}`);
    }
  }

  return { success: true };
}

function writeCsvSafely(filePath, csvContent) {
  const normalized = String(csvContent || '').trim();
  if (!normalized) {
    if (fs.existsSync(filePath)) {
      console.warn(`   ⚠️ Contenuto CSV vuoto per ${path.basename(filePath)}; mantengo il file esistente.`);
      return { success: false, preserved: true, filePath };
    }
    throw new Error(`CSV vuoto per ${path.basename(filePath)}`);
  }

  writeCsvFilesSafely([{ filePath, csvContent: normalized }]);
  return { success: true, preserved: false, filePath };
}

function httpGet(url, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 10) {
      return reject(new Error('Too many redirects'));
    }

    const parsedUrl = new URL(url);
    const lib = parsedUrl.protocol === 'http:' ? http : https;

    const req = lib.get(parsedUrl, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        const location = res.headers.location;
        if (!location) {
          return reject(new Error(`Redirect without location header: ${res.statusCode}`));
        }
        res.resume();
        return resolve(httpGet(new URL(location, parsedUrl).toString(), redirectCount + 1));
      }

      if (res.statusCode !== 200) {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          reject(new Error(`HTTP ${res.statusCode}: ${data.substring(0, 200)}`));
        });
        return;
      }

      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve(data));
    });

    req.on('error', reject);
  });
}

function buildGoogleRangeCandidates(range) {
  const baseRange = (range || '').trim();
  const candidates = new Set();

  if (!baseRange) {
    candidates.add('A:Z');
    return [...candidates];
  }

  candidates.add(baseRange);

  const sheetMatch = baseRange.match(/^(['"]?[^'"!]+['"]?)!(.+)$/);
  if (sheetMatch) {
    const sheetName = sheetMatch[1].replace(/^['"]|['"]$/g, '');
    const ref = sheetMatch[2].trim();
    candidates.add(`${sheetName}!${ref}`);
    candidates.add(`'${sheetName}'!${ref}`);
  } else {
    candidates.add(baseRange);
    candidates.add('A:Z');
    candidates.add('A1:Z1000');
  }

  return [...candidates];
}

function isGoogleQuotaOrServerError(error) {
  const status = Number(error?.response?.status || error?.statusCode || error?.status || error?.code);
  return status === 429 || status >= 500;
}

function fetchSheetDataKey(spreadsheetId, range) {
  return new Promise((resolve, reject) => {
    if (!API_KEY) {
      return reject(new Error('GOOGLE_API_KEY mancante'));
    }

    const candidates = buildGoogleRangeCandidates(range);
    let lastError = null;

    const tryCandidate = (index) => {
      if (index >= candidates.length) {
        return reject(lastError || new Error('Nessuna range Google Sheets valida'));
      }

      const candidateRange = candidates[index];
      const encodedRange = encodeURIComponent(candidateRange);
      const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodedRange}?key=${API_KEY}`;

      https.get(url, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            if (res.statusCode !== 200) {
              const errorMsg = json.error?.message || `HTTP ${res.statusCode}`;
              lastError = new Error(errorMsg);
              lastError.statusCode = res.statusCode;
              if (res.statusCode !== 400) return reject(lastError);
              return tryCandidate(index + 1);
            }
            resolve(json.values || []);
          } catch (err) {
            lastError = new Error(`Parse error: ${err.message}`);
            reject(lastError);
          }
        });
      }).on('error', (err) => {
        lastError = err;
        reject(lastError);
      });
    };

    tryCandidate(0);
  });
}

async function getServiceAccountAuth() {
  let credentials = null;

  if (!google?.auth?.GoogleAuth) {
    throw new Error('googleapis non disponibile');
  }

  if (SERVICE_ACCOUNT_KEY_JSON) {
    try {
      credentials = JSON.parse(SERVICE_ACCOUNT_KEY_JSON);
    } catch (err) {
      throw new Error(`Impossibile leggere GOOGLE_SERVICE_ACCOUNT_KEY_JSON: ${err.message}`);
    }
  }

  if (!credentials && SERVICE_ACCOUNT_KEY_FILE) {
    if (!fs.existsSync(SERVICE_ACCOUNT_KEY_FILE)) {
      throw new Error(`File service account non trovato: ${SERVICE_ACCOUNT_KEY_FILE}`);
    }
    try {
      credentials = JSON.parse(fs.readFileSync(SERVICE_ACCOUNT_KEY_FILE, 'utf8'));
    } catch (err) {
      throw new Error(`Impossibile leggere GOOGLE_SERVICE_ACCOUNT_KEY_FILE: ${err.message}`);
    }
  }

  if (!credentials) {
    return null;
  }

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
  });

  return auth;
}

async function fetchSheetDataServiceAccount(spreadsheetId, range) {
  if (!google) {
    throw new Error('googleapis non disponibile');
  }

  const auth = await getServiceAccountAuth();
  if (!auth) {
    throw new Error('Service Account non configurato');
  }

  const client = await auth.getClient();
  const sheets = google.sheets({ version: 'v4', auth: client });

  const candidates = buildGoogleRangeCandidates(range);
  let lastError = null;

  for (const candidateRange of candidates) {
    try {
      const response = await sheets.spreadsheets.values.get({ spreadsheetId, range: candidateRange });
      return response.data.values || [];
    } catch (err) {
      lastError = err;
      if (isGoogleQuotaOrServerError(err)) throw err;
      const status = Number(err?.response?.status || err?.statusCode || err?.status || err?.code);
      if (status !== 400) throw err;
    }
  }

  throw lastError || new Error('Nessuna range Google Sheets valida');
}

async function fetchSheetData(spreadsheetId, range) {
  if (SERVICE_ACCOUNT_KEY_JSON || SERVICE_ACCOUNT_KEY_FILE) {
    try {
      return await fetchSheetDataServiceAccount(spreadsheetId, range);
    } catch (err) {
      if (isGoogleQuotaOrServerError(err)) throw err;
      console.warn(`⚠️ Service Account fallito: ${err.message}`);
    }
  }

  if (API_KEY) {
    return await fetchSheetDataKey(spreadsheetId, range);
  }

  throw new Error('Nessuna autenticazione Google configurata');
}

function buildCSVExportUrls(spreadsheetId, gid) {
  return [
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`,
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/pub?output=csv&gid=${gid}`,
    `https://docs.google.com/spreadsheets/d/${spreadsheetId}/pub?gid=${gid}&single=true&output=csv`
  ];
}

async function fetchCSVExport(spreadsheetId, gid) {
  const urls = buildCSVExportUrls(spreadsheetId, gid);
  let lastError = null;
  for (const url of urls) {
    try {
      return await httpGet(url);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('CSV export failed');
}

function normalizeDelimitedTextToCSV(text) {
  if (!text) return '';
  const rows = text.trim().split(/\r?\n/);
  const hasTab = rows.some(line => line.includes('\t'));
  if (!hasTab) {
    return text.trim();
  }

  const values = rows.map(row => row.split('\t'));
  return valuesToCSV(values);
}

async function fetchPublicUrl(textUrl) {
  const csv = await httpGet(textUrl);
  return normalizeDelimitedTextToCSV(csv);
}

function csvToValues(csvText) {
  const lines = String(csvText || '').trim().split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.map((line) => {
    const values = [];
    let current = '';
    let inQuotes = false;

    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      const next = line[i + 1];

      if (ch === '"') {
        if (inQuotes && next === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
        continue;
      }

      if (ch === ',' && !inQuotes) {
        values.push(current);
        current = '';
        continue;
      }

      current += ch;
    }

    values.push(current);
    return values;
  });
}

function excelColumnToIndex(columnRef) {
  const clean = String(columnRef || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (!clean) return null;

  let value = 0;
  for (let i = 0; i < clean.length; i += 1) {
    value = value * 26 + (clean.charCodeAt(i) - 64);
  }
  return value;
}

function getRangeColumnLimit(range) {
  const text = String(range || '').trim();
  if (!text) return null;

  const withoutSheet = text.includes('!') ? text.split('!').pop() : text;
  const match = withoutSheet.match(/:([A-Za-z]+)\d*$/);
  if (!match) return null;

  return excelColumnToIndex(match[1]);
}

function trimValuesToRange(values, range) {
  const limit = getRangeColumnLimit(range);
  if (!limit || !Array.isArray(values)) return values;

  return values.map((row) => Array.isArray(row) ? row.slice(0, limit) : row);
}

function normalizeHeaderValue(value) {
  return String(value || '').trim().toLowerCase();
}

function sourceMatchesExpectedHeaders(values, expectedHeaders = []) {
  if (!Array.isArray(expectedHeaders) || expectedHeaders.length === 0) {
    return true;
  }

  if (!Array.isArray(values) || values.length === 0 || !Array.isArray(values[0])) {
    return false;
  }

  const normalizedHeader = values[0]
    .map((name) => normalizeHeaderValue(name))
    .filter(Boolean);

  return expectedHeaders.every((token) => normalizedHeader.includes(normalizeHeaderValue(token)));
}

function requireDataRows(values, sourceName, allowEmpty = false) {
  if (!hasDataRows(values)) {
    if (allowEmpty && Array.isArray(values) && Array.isArray(values[0]) &&
        values[0].some((cell) => String(cell ?? '').trim() !== '')) {
      return values;
    }
    throw new Error(`Sorgente ${sourceName} senza righe dati: mantengo l’ultima sincronizzazione valida.`);
  }
  return values;
}

function countTestResponseRows(responseValues) {
  if (!Array.isArray(responseValues) || responseValues.length < 2) {
    return 0;
  }

  return responseValues.slice(1).filter((row) => {
    const timestamp = String(row?.[0] ?? '').trim().toLowerCase();
    return timestamp.startsWith('01/01/2000');
  }).length;
}

function mergeSourceTables(sourceTables) {
  const nonEmptyTables = sourceTables
    .map((table) => ({
      ...table,
      values: Array.isArray(table.values)
        ? table.values.filter((row) => Array.isArray(row) && row.some((cell) => String(cell || '').trim() !== ''))
        : []
    }))
    .filter((table) => table.values.length > 0);

  if (nonEmptyTables.length === 0) {
    return [];
  }

  const headerCandidates = nonEmptyTables.map((table) => table.values[0]);
  const masterHeader = headerCandidates.sort((a, b) => b.length - a.length)[0].map((value) => String(value || '').trim());
  const mergedRows = [masterHeader];

  nonEmptyTables.forEach((table) => {
    const rows = table.values;
    if (rows.length === 0) return;

    const sourceHeader = rows[0].map((value) => String(value || '').trim());
    const headerMap = new Map();
    sourceHeader.forEach((name, index) => {
      const normalized = normalizeHeaderValue(name);
      if (!normalized) return;
      const indexes = headerMap.get(normalized) || [];
      indexes.push(index);
      headerMap.set(normalized, indexes);
    });

    const dataRows = rows.slice(1);
    dataRows.forEach((row) => {
      const headerOccurrences = new Map();
      const aligned = masterHeader.map((columnName, columnIndex) => {
        const normalized = normalizeHeaderValue(columnName);
        const occurrence = headerOccurrences.get(normalized) || 0;
        headerOccurrences.set(normalized, occurrence + 1);
        const sourceIndexes = headerMap.get(normalized);
        const sourceIndex = sourceIndexes?.[occurrence];
        if (Number.isInteger(sourceIndex)) {
          return row[sourceIndex] ?? '';
        }
        if (sourceIndexes) {
          return '';
        }
        return row[columnIndex] ?? '';
      });

      const hasBusinessValue = masterHeader.some((name, index) => {
        const normalized = normalizeHeaderValue(name);
        if (['informazioni cronologiche', 'se vuoi, dimmi il tuo nome', 'se vuoi, scrivi il tuo nome'].includes(normalized)) {
          return false;
        }
        return String(aligned[index] || '').trim().length > 0;
      });

      if (hasBusinessValue) {
        mergedRows.push(aligned);
      }
    });
  });

  return mergedRows;
}

function normalizeLookupValue(value) {
  return String(value || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,;:!?\-_/()\[\]{}'"`´^~]/g, ' ')
    .replace(/[*?]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAliasMap(rawAliases) {
  const map = new Map();
  const text = String(rawAliases || '').trim();
  if (!text) return map;

  text.split(';').forEach((pair) => {
    const [left, right] = pair.split('=');
    const key = normalizeLookupValue(left);
    const val = normalizeLookupValue(right);
    if (key && val) {
      map.set(key, val);
    }
  });

  return map;
}

function canonicalizeLookupValue(rawValue, aliasMap) {
  const key = normalizeLookupValue(rawValue);
  if (!key) return '';
  return aliasMap?.get(key) || key;
}

function getColumnRangeBounds(columnRange = 'D:AQ') {
  const match = String(columnRange || '').trim().toUpperCase().match(/^([A-Z]+):([A-Z]+)$/);
  if (!match) {
    return {
      startIndex: 3,
      endIndex: 34
    };
  }

  const start = excelColumnToIndex(match[1]);
  const end = excelColumnToIndex(match[2]);
  if (!start || !end) {
    return {
      startIndex: 3,
      endIndex: 34
    };
  }

  return {
    startIndex: Math.max(0, Math.min(start, end) - 1),
    endIndex: Math.max(0, Math.max(start, end) - 1)
  };
}

function buildRichiesteCounterFromResponses(responseValues, columnRange = 'D:AQ', options = {}) {
  if (!Array.isArray(responseValues) || responseValues.length < 2) {
    return new Map();
  }

  const aliasMap = parseAliasMap(options.aliases);
  const dedupePerRow = Boolean(options.dedupePerRow);
  const { startIndex, endIndex } = getColumnRangeBounds(columnRange);

  const counter = new Map();

  const isTestRow = (row) => {
    const timestamp = String(row?.[0] ?? '').trim().toLowerCase();
    if (!timestamp) return false;

    // In Excel queste righe sono di prova e non devono entrare nel conteggio richieste.
    return timestamp.startsWith('01/01/2000');
  };

  responseValues.slice(1).forEach((row) => {
    if (isTestRow(row)) return;

    const seenInRow = dedupePerRow ? new Set() : null;
    const lastIndex = Math.min(endIndex, row.length - 1);
    for (let i = startIndex; i <= lastIndex; i += 1) {
      const key = canonicalizeLookupValue(row[i], aliasMap);
      if (!key) continue;
      if (dedupePerRow) {
        if (seenInRow.has(key)) continue;
        seenInRow.add(key);
      }
      counter.set(key, (counter.get(key) || 0) + 1);
    }
  });

  return counter;
}

function enrichBaseWithRichieste(baseValues, richiesteCounter, options = {}) {
  if (!Array.isArray(baseValues) || baseValues.length === 0) {
    return [];
  }

  const aliasMap = parseAliasMap(options.aliases);

  const header = baseValues[0].map((name) => String(name || '').trim());
  const normalizedHeader = header.map((name) => normalizeHeaderValue(name));

  const idxRichieste = normalizedHeader.findIndex((name) => name === 'richieste');
  const idxCoreografia = normalizedHeader.findIndex((name) => name === 'coreografia');

  if (idxRichieste < 0 || idxCoreografia < 0) {
    return baseValues;
  }

  const output = [header];
  baseValues.slice(1).forEach((row) => {
    const cloned = [...row];
    const key = canonicalizeLookupValue(cloned[idxCoreografia], aliasMap);
    const count = key ? Number(richiesteCounter.get(key) || 0) : 0;

    cloned[idxRichieste] = count > 0 ? String(count) : '';
    output.push(cloned);
  });

  return output;
}

async function fetchSheetValuesFromSource(source) {
  const sourceId = source?.id;
  const sourceRange = source?.range || 'A:Z';
  const sourceGid = source?.gid || '0';
  const sourcePublicUrl = source?.publicUrl;

  if (!sourceId || source?.preferPublicUrl) {
    if (sourcePublicUrl) {
      const csvContent = await fetchPublicUrl(sourcePublicUrl);
      const values = trimValuesToRange(csvToValues(csvContent), sourceRange);
      if (!sourceMatchesExpectedHeaders(values, source.expectedHeaders)) {
        throw new Error(`Sorgente ${source?.name || 'Google Sheets'}: header inatteso via public URL`);
      }
      return values;
    }
    if (!sourceId) {
      throw new Error(`ID mancante per sorgente ${source?.name || 'unknown'}`);
    }
  }

  try {
    const values = await fetchSheetData(sourceId, sourceRange);
    if (!sourceMatchesExpectedHeaders(values, source.expectedHeaders)) {
      throw new Error(`Sorgente ${source?.name || sourceId}: header inatteso via API (possibile foglio errato)`);
    }
    return trimValuesToRange(values, sourceRange);
  } catch (apiError) {
    try {
      const csvContent = await fetchCSVExport(sourceId, sourceGid);
      const values = trimValuesToRange(csvToValues(csvContent), sourceRange);
      if (!sourceMatchesExpectedHeaders(values, source.expectedHeaders)) {
        throw new Error(`Sorgente ${source?.name || sourceId}: header inatteso via CSV export (gid/range non coerenti)`);
      }
      return values;
    } catch (fallbackError) {
      if (sourcePublicUrl) {
        const csvContent = await fetchPublicUrl(sourcePublicUrl);
        const values = trimValuesToRange(csvToValues(csvContent), sourceRange);
        if (!sourceMatchesExpectedHeaders(values, source.expectedHeaders)) {
          throw new Error(`Sorgente ${source?.name || sourceId}: header inatteso via public URL`);
        }
        return values;
      }
      throw new Error(`Sorgente ${source?.name || sourceId} non valida o non raggiungibile: ${fallbackError.message || apiError.message}`);
    }
  }
}

async function syncSheet(sheet, dependencies = {}) {
  const fetchSource = dependencies.fetchSheetValuesFromSource || fetchSheetValuesFromSource;
  const fetchById = dependencies.fetchSheetData || fetchSheetData;
  const outputDirectory = dependencies.outputDir || OUTPUT_DIR;
  const writeFiles = dependencies.writeCsvFilesSafely || writeCsvFilesSafely;
  console.log(`\n📋 Scaricando ${sheet.name}...`);

  try {
    if (Array.isArray(sheet.mergeSources) && sheet.mergeSources.length > 0) {
      let richiesteDiagnostics = null;
      const sourceTables = [];

      for (const source of sheet.mergeSources) {
        const values = requireDataRows(
          await fetchSource(source),
          source.name || 'Google Sheets',
          source.allowEmpty
        );
        sourceTables.push({ source, values });
      }

      const mergedValues = mergeSourceTables(sourceTables);
      if (!Array.isArray(mergedValues[0]) ||
          !mergedValues[0].some((cell) => String(cell ?? '').trim() !== '')) {
        return {
          success: false,
          rows: 0,
          error: 'Le sorgenti Google non contengono intestazioni valide; i CSV precedenti sono stati mantenuti.'
        };
      }

      const outputValues = mergedValues;
      const csv = valuesToCSV(outputValues);
      const filePath = path.join(outputDirectory, sheet.output);
      const pendingWrites = [{ filePath, csvContent: csv }];

      // Accoda 8+12 deve restare merge grezzo; RICHIESTE viene applicata separatamente su brani.csv.
      if (sheet.baseSource && sheet.richiesteOutput) {
        const richiesteRange = process.env.RICHIESTE_MATCH_RANGE || 'D:AQ';
        const richiesteAliases = process.env.RICHIESTE_MATCH_ALIASES || '';
        const dedupePerRow = String(process.env.RICHIESTE_DEDUPE_PER_ROW || 'false').toLowerCase() === 'true';
        const baseValues = requireDataRows(await fetchSource(sheet.baseSource), sheet.baseSource.name || sheet.richiesteOutput);
        const baseHeader = baseValues[0].map((name) => normalizeHeaderValue(name));
        if (!baseHeader.includes('coreografia') || !baseHeader.includes('richieste')) {
          throw new Error(`Sorgente ${sheet.baseSource.name || sheet.richiesteOutput}: mancano le colonne Coreografia o Richieste.`);
        }

        const richiesteCounter = buildRichiesteCounterFromResponses(mergedValues, richiesteRange, {
          aliases: richiesteAliases,
          dedupePerRow
        });
        const totalResponseRows = Math.max(0, mergedValues.length - 1);
        const skippedTestRows = countTestResponseRows(mergedValues);
        const effectiveResponseRows = Math.max(0, totalResponseRows - skippedTestRows);
        richiesteDiagnostics = {
          matchRange: richiesteRange,
          totalResponseRows,
          skippedTestRows,
          effectiveResponseRows,
        };
        const enrichedBaseValues = enrichBaseWithRichieste(baseValues, richiesteCounter, {
          aliases: richiesteAliases
        });
        const baseFilePath = path.join(outputDirectory, sheet.richiesteOutput);
        pendingWrites.push({ filePath: baseFilePath, csvContent: valuesToCSV(enrichedBaseValues) });
        console.log(`      ℹ️ Righe risposte: ${totalResponseRows}, test escluse: ${skippedTestRows}, effettive: ${effectiveResponseRows}`);
      }

      writeFiles(pendingWrites);
      const mergedRows = Math.max(0, outputValues.length - 1);
      if (sheet.baseSource && sheet.richiesteOutput) {
        console.log(`   ✅ ${sheet.richiesteOutput} aggiornato con RICHIESTE (match ${richiesteDiagnostics.matchRange})`);
      }
      console.log(`   ✅ ${sheet.output} (${mergedRows} righe) [Merge Modulo 8+12 A:AI]`);
      return { success: true, rows: mergedRows, file: filePath, richiesteDiagnostics };
    }

    const values = requireDataRows(await fetchById(sheet.id, sheet.range), sheet.name);

    const csv = valuesToCSV(values);
    const filePath = path.join(outputDirectory, sheet.output);
    const writeResult = writeCsvSafely(filePath, csv);
    if (!writeResult.success) {
      return { success: false, error: 'CSV vuoto o non valido', file: filePath };
    }

    console.log(`   ✅ ${sheet.output} (${values.length} righe) [Google Sheets API]`);
    return { success: true, rows: values.length, file: filePath };
  } catch (apiError) {
    if (isGoogleQuotaOrServerError(apiError)) {
      console.warn(`   ⏳ Sync ${sheet.name} rinviato dopo risposta Google HTTP ${apiError.statusCode || apiError.status || apiError.code}.`);
      return { success: false, rows: 0, error: apiError.message, retryable: true };
    }
    if (Array.isArray(sheet.mergeSources) && sheet.mergeSources.length > 0) {
      console.warn(`   ❌ Sync ${sheet.name} non completato: ${apiError.message}`);
      return { success: false, rows: 0, error: apiError.message };
    }
    console.warn(`   ⚠️ API error: ${apiError.message}. Provo fallback CSV export...`);

    try {
      const csvContent = await fetchCSVExport(sheet.id, sheet.gid);
      requireDataRows(csvToValues(csvContent), sheet.name);
      const filePath = path.join(OUTPUT_DIR, sheet.output);
      const writeResult = writeCsvSafely(filePath, csvContent);
      if (!writeResult.success) {
        return { success: false, error: 'CSV vuoto o non valido', file: filePath };
      }
      const rows = csvContent.trim().split(/\r?\n/).filter(line => line.trim() !== '').length - 1;
      console.log(`   ✅ ${sheet.output} (${rows} righe) [Export CSV]`);
      return { success: true, rows, file: filePath };
    } catch (fallbackError) {
      if (sheet.publicUrl) {
        try {
          console.warn(`   ⚠️ Fallback da URL pubblico: ${sheet.publicUrl}`);
          const csvContent = await fetchPublicUrl(sheet.publicUrl);
          requireDataRows(csvToValues(csvContent), sheet.name);
          const filePath = path.join(OUTPUT_DIR, sheet.output);
          const writeResult = writeCsvSafely(filePath, csvContent);
          if (!writeResult.success) {
            return { success: false, error: 'CSV vuoto o non valido', file: filePath };
          }
          const rows = csvContent.trim().split(/\r?\n/).filter(line => line.trim() !== '').length - 1;
          console.log(`   ✅ ${sheet.output} (${rows} righe) [Public URL]`);
          return { success: true, rows, file: filePath };
        } catch (publicError) {
          console.log(`   ❌ Errore public URL: ${publicError.message}`);
          return { success: false, error: publicError.message };
        }
      }

      console.log(`   ❌ Errore fallback CSV: ${fallbackError.message}`);
      return { success: false, error: fallbackError.message };
    }
  }
}

async function syncAll(options = {}) {
  const { exitOnFailure = false, onlySheets = null } = options;
  console.log('\n╔════════════════════════════════════════════════════════════════╗');
  console.log('║     Google Sheets Sync - Download Dati                       ║');
  console.log('╚════════════════════════════════════════════════════════════════╝');
  console.log(`\n📁 Output: ${OUTPUT_DIR}`);

  const normalizedOnlySheets = Array.isArray(onlySheets)
    ? new Set(onlySheets.map((name) => String(name || '').trim().toLowerCase()).filter(Boolean))
    : null;

  const targetSheets = normalizedOnlySheets
    ? SHEETS.filter((sheet) => normalizedOnlySheets.has(String(sheet.name || '').trim().toLowerCase()))
    : SHEETS;

  const allowDBaseSync = String(process.env.BORDERO_ALLOW_DBASE_SYNC || '').trim().toLowerCase() === 'true';
  const effectiveTargetSheets = targetSheets.filter((sheet) => {
    if (!sheet.disabledByDefault) return true;
    if (allowDBaseSync) return true;
    console.log(`   ℹ️ Sheet ${sheet.name} disabilitato di default (imposta BORDERO_ALLOW_DBASE_SYNC=true per abilitarlo)`);
    return false;
  });

  let successCount = 0;
  const results = [];

  for (const sheet of effectiveTargetSheets) {
    const hasMergeSources = Array.isArray(sheet.mergeSources) && sheet.mergeSources.length > 0;
    if (!sheet.id && !hasMergeSources) {
      console.log(`   ❌ ID mancante per sheet ${sheet.name}, salto`);
      results.push({ success: false, error: 'ID mancante', sheet: sheet.name });
      continue;
    }

    const result = await syncSheet(sheet);
    results.push({ sheet: sheet.name, ...result });
    if (result.success) successCount++;
  }

  console.log('\n╔════════════════════════════════════════════════════════════════╗');
  console.log(`║ ✅ Completato: ${successCount}/${effectiveTargetSheets.length} fogli scaricati`);
  console.log('╚════════════════════════════════════════════════════════════════╝\n');

  const summary = {
    success: successCount === effectiveTargetSheets.length,
    successCount,
    totalSheets: effectiveTargetSheets.length,
    results,
    outputDir: OUTPUT_DIR,
    syncedAt: new Date().toISOString()
  };

  if (exitOnFailure && successCount < effectiveTargetSheets.length) {
    process.exit(1);
  }

  return summary;
}

module.exports = {
  syncAll,
  syncSheet,
  mergeSourceTables,
  writeCsvFilesSafely,
  SHEETS,
  OUTPUT_DIR
};

if (require.main === module) {
  syncAll({ exitOnFailure: true }).catch(err => {
    console.error('❌ Errore fatale:', err.message);
    process.exit(1);
  });
}
