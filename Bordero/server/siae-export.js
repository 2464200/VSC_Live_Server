function normalizeSiaeModel(value = '', includeDurationFallback = false) {
  const normalized = String(value ?? '').trim().replace(/[\/_\s-]/g, '').toUpperCase();
  if (normalized === '107C') return '107/C';
  if (normalized === '107SM') return '107/SM';
  return includeDurationFallback ? '107/C' : '107/SM';
}

function getSiaePerformer(item = {}) {
  return [item?.autore, item?.performer, item?.performers, item?.artista, item?.artist, item?.cantante, item?.gruppo]
    .map(value => String(value ?? '').replace(/"/g, '').trim())
    .find(Boolean) || '';
}

function formatSiaeField(value = '') {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/,/g, ' ')
    .replace(/"/g, '')
    .trim();
}

function buildSiaeCsv(records, model) {
  const rows = records.map(item => [
    item.titolo,
    '',
    item.compositore,
    getSiaePerformer(item),
    model === '107/C' ? item.durata : ''
  ].map(formatSiaeField).join(','));
  return '\uFEFF' + ['Titolo,Autore,Compositore,Performer,Durata', ...rows].join('\r\n');
}

function sortSiaeRecords(records, order) {
  if (order === 'cronologico' || order === 'chronological') {
    const time = item => {
      const value = item.timestamp ?? item._timestamp;
      if (value === '' || value === null || value === undefined) return Number.POSITIVE_INFINITY;
      const result = typeof value === 'number' ? value : new Date(value).getTime();
      return Number.isFinite(result) ? result : Number.POSITIVE_INFINITY;
    };
    records.sort((left, right) => time(left) - time(right) || (left.originalIndex || 0) - (right.originalIndex || 0));
  } else {
    records.sort((left, right) => String(left.titolo || '').localeCompare(
      String(right.titolo || ''), 'it', { sensitivity: 'base' }
    ));
  }
}

module.exports = { normalizeSiaeModel, getSiaePerformer, formatSiaeField, buildSiaeCsv, sortSiaeRecords };
