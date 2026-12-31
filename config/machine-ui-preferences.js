const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_PREFERENCES = {
  primaryTheme: 'night',
  nextCoreoTextScale: 100,
  nextCoreoHandScale: 100
};

// The caller supplies a .local path belonging to this installation, never cloud state.
function createMachineUiPreferencesStore(filePath) {
  const normalizeSavedScale = (value) => {
    const scale = Number(value);
    return Number.isFinite(scale) && scale >= 50 && scale <= 250
      ? Math.round(scale)
      : 100;
  };
  const read = () => {
    try {
      const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return {
        primaryTheme: saved.primaryTheme === 'day' ? 'day' : 'night',
        nextCoreoTextScale: normalizeSavedScale(saved.nextCoreoTextScale),
        nextCoreoHandScale: normalizeSavedScale(saved.nextCoreoHandScale)
      };
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
      return { ...DEFAULT_PREFERENCES };
    }
  };
  const save = (preferences = {}) => {
    if (!preferences || typeof preferences !== 'object' || Array.isArray(preferences)) {
      throw Object.assign(new Error('Preferenze non valide.'), { status: 400 });
    }
    const current = read();
    const primaryTheme = preferences.primaryTheme === undefined ? current.primaryTheme : preferences.primaryTheme;
    if (!['day', 'night'].includes(primaryTheme)) {
      throw Object.assign(new Error('Modalità non valida: scegli giorno o notte.'), { status: 400 });
    }
    const normalizeScale = (value, key) => {
      if (value === undefined) return current[key];
      const scale = Number(value);
      if (!Number.isFinite(scale) || scale < 50 || scale > 250) {
        throw Object.assign(new Error('La dimensione deve essere compresa tra 50% e 250%.'), { status: 400 });
      }
      return Math.round(scale);
    };
    const nextPreferences = {
      primaryTheme,
      nextCoreoTextScale: normalizeScale(preferences.nextCoreoTextScale, 'nextCoreoTextScale'),
      nextCoreoHandScale: normalizeScale(preferences.nextCoreoHandScale, 'nextCoreoHandScale')
    };
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporary = `${filePath}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, `${JSON.stringify(nextPreferences, null, 2)}\n`, { flag: 'wx' });
      fs.renameSync(temporary, filePath);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
    return read();
  };
  return { read, save };
}

module.exports = { createMachineUiPreferencesStore };
