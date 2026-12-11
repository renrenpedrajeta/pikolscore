import { PickleballEngine } from './engine.js';

function validateSnapshot(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || !Array.isArray(data.scores) || data.scores.length !== 2 || data.scores.some(n => !Number.isInteger(n) || n < 0) || ![0, 1].includes(data.servingTeam) || ![1, 2].includes(data.serverNumber)) throw new Error('Invalid saved score.');
  for (const key of ['teamNames', 'teamKeys', 'teamPalettes']) {
    if (data[key] && (!Array.isArray(data[key]) || data[key].length !== 2 || data[key].some(v => typeof v !== 'string'))) throw new Error('Invalid saved teams.');
  }
  if (data.log && !Array.isArray(data.log)) throw new Error('Invalid saved history.');
  if (data.courtPositions && (!Array.isArray(data.courtPositions) || data.courtPositions.length !== 2 || data.courtPositions.some(p => !p || typeof p.left !== 'string' || typeof p.right !== 'string'))) throw new Error('Invalid saved court positions.');
  if (data.format && !['singles', 'doubles'].includes(data.format)) throw new Error('Invalid saved format.');
  if (data.winBy !== undefined && (!Number.isInteger(data.winBy) || data.winBy < 1)) throw new Error('Invalid winning margin.');
  if (data.winner !== undefined && data.winner !== null && ![0, 1].includes(data.winner)) throw new Error('Invalid winner.');
  if (data.targetScore !== undefined && (!Number.isInteger(data.targetScore) || data.targetScore < 1 || data.targetScore > 99)) throw new Error('Invalid saved target.');
  const engine = new PickleballEngine();
  engine.restoreSnapshot(JSON.stringify(data));
  engine.getState();
  return JSON.stringify(data);
}

export function decodeSavedGame(raw) {
  const data = JSON.parse(raw);
  const snapshot = validateSnapshot(data?.snapshot ?? data);
  const history = data?.snapshot ? data.history ?? [] : [];
  const redoStack = data?.snapshot ? data.redoStack ?? [] : [];
  if (!Array.isArray(history) || !Array.isArray(redoStack)) throw new Error('Invalid saved undo history.');
  return { snapshot, history: history.map(validateSnapshot), redoStack: redoStack.map(validateSnapshot) };
}

export function readSavedGame(storage, key) {
  const raw = storage.getItem(key);
  if (!raw) return null;
  try { return { ...decodeSavedGame(raw), recovered: false }; }
  catch (error) {
    const backup = storage.getItem(`${key}_backup`);
    if (!backup) throw error;
    return { ...decodeSavedGame(backup), recovered: true };
  }
}

export function writeSavedGame(storage, key, game) {
  const previous = storage.getItem(key);
  if (previous) {
    try { decodeSavedGame(previous); storage.setItem(`${key}_backup`, previous); }
    catch { /* Keep an existing valid backup if the current save is damaged. */ }
  }
  storage.setItem(key, JSON.stringify(game));
}
