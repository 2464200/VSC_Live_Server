// C:\VSC_Live_Server\EVENTI\eventi-server.js
const express = require('express');
const fs = require('fs');
const path = require('path');
const { syncBraniJson, syncBraniFromGoogle, appendExtraBrano, updateExtraBrano, deleteExtraBrano, loadExtraBrani, EXTRA_CSV_NAME } = require('./brani-utils');
const { projectConfig } = require('../config/config');
const { resolveDjAction } = require('./dj-association');
const { createActionPermissionsStore } = require('./action-permissions');
const { normalizeSiaeModel, getSiaePerformer, buildSiaeCsv, sortSiaeRecords } = require('../Bordero/server/siae-export');

const router = express.Router();

const pathBrani = path.join(__dirname, 'data', 'brani.json');
const pathLog   = path.join(__dirname, 'data', 'log.json');
const pathDj    = path.join(__dirname, 'data', 'dj.json');
const pathDjLimits = path.join(__dirname, 'data', 'dj-limits.json');
const pathCsv   = path.join(__dirname, 'data', 'log.csv');
const pathEventMeta = path.join(__dirname, 'data', 'event-meta.json');
const actionPermissionsStore = createActionPermissionsStore();
// Directory condivisa export SIAE (allineata a Bordero/unified-server).
const SIAE_EXPORT_DIR = projectConfig.siaeExportDir;

function ensureSiaeExportDir() {
  if (!fs.existsSync(SIAE_EXPORT_DIR)) {
    fs.mkdirSync(SIAE_EXPORT_DIR, { recursive: true });
  }
  return SIAE_EXPORT_DIR;
}

function getSiaeExportPath(fileName = '') {
  return path.join(ensureSiaeExportDir(), path.basename(fileName || ''));
}

// Assicurati che i file esistano
function ensureFiles() {
  if (!fs.existsSync(path.join(__dirname, 'data'))) {
    fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
  }
  if (!fs.existsSync(pathBrani)) fs.writeFileSync(pathBrani, '[]');
  if (!fs.existsSync(pathLog)) fs.writeFileSync(pathLog, '[]');
  if (!fs.existsSync(pathDj)) fs.writeFileSync(pathDj, '[]');
  if (!fs.existsSync(pathEventMeta)) fs.writeFileSync(pathEventMeta, JSON.stringify({ eventName: '', updatedAt: null }, null, 2));
}
ensureFiles();

function normalizeEventName(value) {
  return (value || '').toString().trim().slice(0, 90);
}

function readEventMeta() {
  try {
    const payload = JSON.parse(fs.readFileSync(pathEventMeta, 'utf-8'));
    return {
      eventName: normalizeEventName(payload?.eventName),
      updatedAt: payload?.updatedAt || null
    };
  } catch (e) {
    return { eventName: '', updatedAt: null };
  }
}

function writeEventMeta(eventName) {
  const normalized = normalizeEventName(eventName);
  const payload = {
    eventName: normalized,
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(pathEventMeta, JSON.stringify(payload, null, 2));
  return payload;
}

// ============================
//        GET LISTA BRANI
// ============================
router.get('/brani', (req, res) => {
  try {
    // Sincronizza sempre i dati dalla sorgente CSV prima di restituire la lista.
    // In questo modo le coreografie aggiuntive salvate in Coreografie_Aggiuntive.csv
    // sono immediatamente visibili anche nelle pagine che usano /brani.
    syncBraniJson(pathBrani);
    const brani = JSON.parse(fs.readFileSync(pathBrani, 'utf-8'));
    res.json(brani);
  } catch (e) {
    res.status(500).json({ error: 'Impossibile leggere brani.json' });
  }
});

router.get('/aggiuntive', (_req, res) => {
  try {
    res.json(loadExtraBrani());
  } catch (e) {
    res.status(500).json({ error: 'Impossibile leggere le coreografie aggiuntive' });
  }
});

// ============================
//           GET LOG
// ============================
router.get('/log', (req, res) => {
  try {
    const log = JSON.parse(fs.readFileSync(pathLog, 'utf-8'));
    res.json(log);
  } catch (e) {
    res.status(500).json({ error: 'Impossibile leggere log.json' });
  }
});

// ============================
//         POST: SALVATAGGIO
// ============================
router.post('/log', (req, res) => {
  try {
    const { id, stato, timestamp, dj, actorDj } = req.body;

    // Accetta gli stati stringa usati dal front-end:
    // 'prenotato', 'eseguito', 'disponibile', oppure il vecchio booleano true/false
    const validStates = ['prenotato', 'eseguito', 'disponibile'];
    const isBoolState = typeof stato === 'boolean';
    const isStringState = typeof stato === 'string' && validStates.includes(stato);

    if (!id || (!isBoolState && !isStringState)) {
      return res.status(400).json({ error: 'Payload non valido' });
    }

    // Per compatibilità, convertiamo il booleano in stato stringa
    const normalizedState = isBoolState ? (stato ? 'eseguito' : 'disponibile') : stato;

    const log = JSON.parse(fs.readFileSync(pathLog, 'utf-8'));
    const resolution = resolveDjAction(log, id, normalizedState, dj, actorDj, actionPermissionsStore.read());
    if (!resolution.ok) return res.status(resolution.status).json({ error: resolution.error });
    log.push({ id, stato: normalizedState, timestamp: timestamp || new Date().toISOString(), dj: resolution.dj, actorDj: resolution.actorDj });
    fs.writeFileSync(pathLog, JSON.stringify(log, null, 2));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Errore salvataggio log' });
  }
});

router.get('/action-permissions', (_req, res) => {
  res.json({ ok: true, ...actionPermissionsStore.read() });
});

router.post('/action-permissions', (req, res) => {
  res.json({ ok: true, ...actionPermissionsStore.save(req.body) });
});

router.post('/brani-extra', (req, res) => {
  try {
    const result = appendExtraBrano(req.body, pathBrani);
    res.status(201).json({
      ok: true,
      entry: result.entry,
      count: result.stats.total,
      baseCount: result.stats.baseCount,
      extraCount: result.stats.extraCount,
      message: `Coreografia aggiunta in ${EXTRA_CSV_NAME}`
    });
  } catch (e) {
    res.status(400).json({ error: e.message || 'Errore inserimento coreografia extra' });
  }
});

router.get('/event-meta', (req, res) => {
  try {
    res.json(readEventMeta());
  } catch (e) {
    res.status(500).json({ error: 'Impossibile leggere metadati evento' });
  }
});

router.post('/event-meta', (req, res) => {
  try {
    const saved = writeEventMeta(req.body?.eventName);
    res.json({ ok: true, ...saved });
  } catch (e) {
    res.status(500).json({ error: 'Errore salvataggio metadati evento' });
  }
});

// ============================
//   POST: AGGIORNA COREOGRAFIA
// ============================
router.post('/aggiuntive/update', (req, res) => {
  try {
    const { id, coreografia, brano, compositore, autore, durata } = req.body;
    
    if (!id) {
      return res.status(400).json({ error: 'ID non fornito' });
    }
    
    const result = updateExtraBrano(id, { coreografia, brano, compositore, autore, durata });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message || 'Errore aggiornamento coreografia' });
  }
});

router.delete('/aggiuntive/:id', (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({ error: 'ID non fornito' });
    }

    const result = deleteExtraBrano(id);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message || 'Errore eliminazione coreografia' });
  }
});

router.post('/aggiuntive/delete', (req, res) => {
  try {
    const { id } = req.body || {};

    if (!id) {
      return res.status(400).json({ error: 'ID non fornito' });
    }

    const result = deleteExtraBrano(id);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message || 'Errore eliminazione coreografia' });
  }
});

// ============================
//   POST: RESET DATE / ORARI
// ============================
router.post('/log/reset-times', (req, res) => {
  try {
    const log = JSON.parse(fs.readFileSync(pathLog, 'utf-8'));
    const archiveDir = path.join(__dirname, 'data', 'archive');

    if (!fs.existsSync(archiveDir)) {
      fs.mkdirSync(archiveDir, { recursive: true });
    }

    if (Array.isArray(log) && log.length > 0) {
      const archiveName = `log-reset-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      fs.writeFileSync(path.join(archiveDir, archiveName), JSON.stringify(log, null, 2));
    }

    fs.writeFileSync(pathLog, JSON.stringify([], null, 2));
    fs.writeFileSync(pathCsv, 'timestamp;id_brano;stato;dj\n');
    fs.writeFileSync(pathEventMeta, JSON.stringify({ eventName: '', updatedAt: new Date().toISOString() }, null, 2));

    res.json({
      ok: true,
      cleared: Array.isArray(log) ? log.length : 0,
      message: 'Date e orari delle coreografie sono stati resettati. Il nuovo evento puo iniziare con cronologia pulita. Anche il nome evento e stato azzerato.'
    });
  } catch (e) {
    res.status(500).json({ error: 'Errore reset date e orari' });
  }
});

// ============================
//      GET: EXPORT CSV
// ============================
// Genera/aggiorna log.csv (separatori ; per Excel)
// Supporta query param `order=cronologico|alfabetico` per cambiare l'ordinamento delle righe
router.get('/export-csv', (req, res) => {
  try {
    const log = JSON.parse(fs.readFileSync(pathLog, 'utf-8'));

    // Decide l'ordinamento richiesto (default: nessuna modifica, mantiene l'ordine del log)
    const order = (req.query.order || '').toString().toLowerCase();
    let rowsArray = Array.isArray(log) ? log.slice() : [];

    if (order === 'cronologico' || order === 'chronological') {
      // Ordina per timestamp crescente (ordine di esecuzione)
      rowsArray.sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0));
    } else if (order === 'alfabetico' || order === 'alphabetical') {
      // Ordina alfabeticamente per titolo, richiede brani.json
      let brani = [];
      try {
        brani = JSON.parse(fs.readFileSync(pathBrani, 'utf-8'));
      } catch (e) {
        // se non riesce a leggere i brani, manteniamo l'ordine originale
        brani = [];
      }
      const titleMap = {};
      (brani || []).forEach(b => {
        if (b && b.id) titleMap[b.id] = (b.titolo || b.coreografia || b.id).toString();
      });

      rowsArray.sort((a, b) => {
        const ta = (titleMap[a.id] || a.id || '').toString().toLowerCase();
        const tb = (titleMap[b.id] || b.id || '').toString().toLowerCase();
        if (ta < tb) return -1;
        if (ta > tb) return 1;
        // se stesso titolo, ordina per timestamp crescente
        return new Date(a.timestamp || 0) - new Date(b.timestamp || 0);
      });
    }

    const header = 'timestamp;id_brano;stato;dj\n';
    const rows = rowsArray.map(r => {
      let statoCsv = '0';
      if (r.stato === 'eseguito' || r.stato === true) statoCsv = '1';
      else if (r.stato === 'prenotato') statoCsv = '2';
      return `${r.timestamp};${r.id};${statoCsv};${r.dj ?? ''}`;
    }).join('\n');

    const isSiaeExport = String(req.query.siae || '').toLowerCase() === '1';

    if (isSiaeExport) {
      const executed = new Map();
      for (const row of log) {
        if (['eseguito', '1', 'true'].includes(String(row.stato ?? '').trim().toLowerCase()) && !executed.has(row.id)) {
          executed.set(row.id, row);
        }
      }
      if (executed.size === 0) {
        return res.status(400).json({ error: 'Nessun brano eseguito in Eventi da esportare.' });
      }
      let brani = [];
      try {
        brani = JSON.parse(fs.readFileSync(pathBrani, 'utf-8'));
      } catch (e) {
        brani = [];
      }

      const braniById = new Map((Array.isArray(brani) ? brani : []).map(item => [String(item?.id || ''), item]));
      const siaeModel = normalizeSiaeModel(req.query.model, String(req.query.duration || '').toLowerCase() === '1');
      const siaeRecords = Array.from(executed.values()).map(row => {
        const item = braniById.get(String(row.id || '')) || {};
        return {
          titolo: item.brano || item.song || item.titolo || item.coreografia || row.id,
          autore: item.autore || '',
          compositore: item.compositore || '',
          performer: getSiaePerformer(item),
          durata: item.durata || '',
          _timestamp: row.timestamp || ''
        };
      });
      sortSiaeRecords(siaeRecords, order || 'cronologico');
      const now = new Date();
      const gg = String(now.getDate()).padStart(2, '0');
      const mm = String(now.getMonth() + 1).padStart(2, '0');
      const aaaa = now.getFullYear();
      const hhhh = String(now.getHours()).padStart(2, '0') + String(now.getMinutes()).padStart(2, '0') + String(now.getSeconds()).padStart(2, '0');
      const siaeFileName = `${gg}-${mm}-${aaaa}-${hhhh}_SIAE_VSC.csv`;
      const siaePath = getSiaeExportPath(siaeFileName);
      fs.writeFileSync(siaePath, buildSiaeCsv(siaeRecords, siaeModel), 'utf8');
      res.json({ ok: true, csv: `/eventi/api/download-siae/${encodeURIComponent(siaeFileName)}`, fileName: siaeFileName, model: siaeModel });
      return;
    }

    fs.writeFileSync(pathCsv, header + rows);
    res.json({ ok: true, csv: '/eventi/api/log.csv' });
  } catch (e) {
    res.status(500).json({ error: 'Errore export CSV' });
  }
});

router.get('/download-siae/:fileName', (req, res) => {
  const fileName = path.basename(req.params.fileName || '');
  if (!fileName) return res.status(400).send('Nome file non valido');

  const filePath = getSiaeExportPath(fileName);
  if (!fs.existsSync(filePath)) return res.status(404).send('File SIAE non trovato');

  res.download(filePath);
});

// Download CSV
router.get('/log.csv', (req, res) => {
  if (!fs.existsSync(pathCsv)) return res.status(404).send('CSV non generato');
  res.sendFile(pathCsv);
});

// ============================
//   SYNC BRANI DA GOOGLE
// ============================
router.get('/sync-brani', async (req, res) => {
  try {
    const { stats, googleSync } = await syncBraniFromGoogle(pathBrani);

    res.json({
      ok: true,
      count: stats.total,
      baseCount: stats.baseCount,
      extraCount: stats.extraCount,
      source: stats.baseFile,
      googleSync,
      skippedInvalid: stats.skippedInvalid,
      skippedDuplicates: stats.skippedDuplicates,
      extraFile: EXTRA_CSV_NAME,
      message: `Sincronizzati ${stats.total} brani dal catalogo Google di Borderò`
    });
  } catch (e) {
    res.status(500).json({ error: 'Errore sincronizzazione brani: ' + e.message });
  }
});

// ============================
//        GET LISTA DJ
// ============================
router.get('/dj', (req, res) => {
  try {
    const dj = JSON.parse(fs.readFileSync(pathDj, 'utf-8'));
    res.json(dj);
  } catch (e) {
    res.status(500).json({ error: 'Impossibile leggere dj.json' });
  }
});

// ============================
//    POST: AGGIUNGI DJ
// ============================
router.post('/dj', (req, res) => {
  try {
    const { nome } = req.body;
    if (!nome || typeof nome !== 'string' || !nome.trim()) {
      return res.status(400).json({ error: 'Nome DJ non valido' });
    }
    
    const dj = JSON.parse(fs.readFileSync(pathDj, 'utf-8'));
    
    // Controlla duplicati
    if (dj.some(d => d.nome.toLowerCase() === nome.toLowerCase())) {
      return res.status(400).json({ error: 'DJ già esiste' });
    }
    
    const newDj = {
      id: 'dj-' + Date.now(),
      nome: nome.trim(),
      createdAt: new Date().toISOString()
    };
    
    dj.push(newDj);
    fs.writeFileSync(pathDj, JSON.stringify(dj, null, 2));
    res.json(newDj);
  } catch (e) {
    res.status(500).json({ error: 'Errore aggiunta DJ: ' + e.message });
  }
});

// ============================
//    DELETE: RIMUOVI DJ
// ============================
router.delete('/dj/:id', (req, res) => {
  try {
    const dj = JSON.parse(fs.readFileSync(pathDj, 'utf-8'));
    const filtered = dj.filter(d => d.id !== req.params.id);
    
    if (filtered.length === dj.length) {
      return res.status(404).json({ error: 'DJ non trovato' });
    }
    
    fs.writeFileSync(pathDj, JSON.stringify(filtered, null, 2));
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Errore rimozione DJ' });
  }
});

// ============================
//    GET: LIMITI PRENOTAZIONI DJ
// ============================
router.get('/dj-limits', (req, res) => {
  try {
    let limits = {};
    if (fs.existsSync(pathDjLimits)) {
      limits = JSON.parse(fs.readFileSync(pathDjLimits, 'utf-8'));
    }
    
    // Conta prenotazioni per ogni DJ usando solo lo stato più recente per ogni brano
    const log = JSON.parse(fs.readFileSync(pathLog, 'utf-8'));
    const lastStateById = new Map();
    log.forEach((entry, index) => {
      const timestamp = new Date(entry.timestamp || 0).getTime();
      const previous = lastStateById.get(entry.id);
      if (!previous || timestamp > previous.timestamp || (timestamp === previous.timestamp && index > previous.__order)) {
        lastStateById.set(entry.id, { ...entry, timestamp, __order: index });
      }
    });
    const prenotazioniPerDJ = {};
    lastStateById.forEach(entry => {
      if (entry.stato === 'prenotato' && entry.dj) {
        prenotazioniPerDJ[entry.dj] = (prenotazioniPerDJ[entry.dj] || 0) + 1;
      }
    });
    
    // Unisci con conteggio prenotazioni
    const result = {};
    for (const dj of Object.keys(limits)) {
      result[dj] = {
        limite: limits[dj]?.limite ?? 0,
        prenotazioni: prenotazioniPerDJ[dj] || 0
      };
    }
    // Aggiungi anche DJ con prenotazioni ma senza limite
    for (const dj of Object.keys(prenotazioniPerDJ)) {
      if (!result[dj]) {
        result[dj] = { limite: 0, prenotazioni: prenotazioniPerDJ[dj] };
      }
    }
    
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: 'Impossibile leggere limiti DJ' });
  }
});

// ============================
//    POST: IMPOSTA LIMITE DJ
// ============================
router.post('/dj-limits', (req, res) => {
  try {
    const { dj, limite } = req.body;
    
    if (!dj || typeof dj !== 'string') {
      return res.status(400).json({ error: 'Nome DJ non valido' });
    }
    
    if (typeof limite !== 'number' || limite < 0) {
      return res.status(400).json({ error: 'Limite non valido' });
    }
    
    let limits = {};
    if (fs.existsSync(pathDjLimits)) {
      limits = JSON.parse(fs.readFileSync(pathDjLimits, 'utf-8'));
    }
    
    limits[dj] = { limite };
    fs.writeFileSync(pathDjLimits, JSON.stringify(limits, null, 2));
    
    res.json({ ok: true, dj, limite });
  } catch (e) {
    res.status(500).json({ error: 'Errore salvataggio limite DJ' });
  }
});

// ============================
//    POST: VERIFICA LIMITE PRENOTAZIONE
// ============================
router.post('/check-prenotazione-limit', (req, res) => {
  try {
    const { dj } = req.body;
    
    if (!dj) {
      return res.status(400).json({ error: 'DJ non specificato' });
    }
    
    let limits = {};
    if (fs.existsSync(pathDjLimits)) {
      limits = JSON.parse(fs.readFileSync(pathDjLimits, 'utf-8'));
    }
    
    const limite = limits[dj]?.limite ?? 0;

    const log = JSON.parse(fs.readFileSync(pathLog, 'utf-8'));
    const lastStateById = new Map();
    log.forEach((entry, index) => {
      const timestamp = new Date(entry.timestamp || 0).getTime();
      const previous = lastStateById.get(entry.id);
      if (!previous || timestamp > previous.timestamp || (timestamp === previous.timestamp && index > previous.__order)) {
        lastStateById.set(entry.id, { ...entry, timestamp, __order: index });
      }
    });
    const prenotazioni = Array.from(lastStateById.values()).filter(e => e.stato === 'prenotato' && e.dj === dj).length;

    const canPrenot = limite === 0 || prenotazioni < limite;

    res.json({
      canPrenot,
      dj,
      limite,
      prenotazioni,
      remaining: limite === 0 ? null : Math.max(0, limite - prenotazioni)
    });
  } catch (e) {
    res.status(500).json({ error: 'Errore verifica limite' });
  }
});

module.exports = router;
