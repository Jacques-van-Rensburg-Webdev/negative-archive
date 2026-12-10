// Import the Photo Archive catalogue (Photo Archive Catalogue YYYY.xlsx: sheets "Rolls" and "Frames").
// planCatalogue is pure: sheets → rolls, frames, gear and a report. applyCatalogue adds what the app
// doesn't have and fills blank fields on what it has; anything already set in the app is never changed.

import { clearRollNote } from './deletions.js';
import { isFrameId, isRollId, parseFrameId, reserveRollId } from './ids.js';
import { ROLL_STATUS, newNegative, newRoll, slug } from './schema.js';

const key = (text) => String(text || '').toLowerCase().replace(/[^a-z]/g, '');
const ROLL_COLUMNS = {
  rollid: 'id', film: 'film', process: 'process', iso: 'iso', camera: 'camera', lens: 'lens', shotmonth: 'month',
  status: 'status', negativelocation: 'location', labref: 'lab', oldname: 'oldName', notes: 'notes',
};
const FRAME_COLUMNS = {
  frameid: 'id', rollid: 'rollId', frame: 'frame', edgeasrecorded: 'edge', edge: 'edge', strip: 'strip', category: 'category',
  subject: 'subject', location: 'location', film: 'film', shot: 'date', rating: 'rating', focus: 'focus', exposure: 'exposure',
  toedit: 'toEdit', editedfiles: 'edited', print: 'print', printed: 'printed', printlocation: 'printLocation', social: 'social',
  competition: 'competition', scanfile: 'scanFile', notes: 'notes',
};
const TRI = { yes: 'Yes', maybe: 'Maybe', no: 'No' };
const YES = ['yes', 'y', 'true', '1', '✓', 'x'];
const ONE_OF = (value, list) => list.find((v) => v.toLowerCase() === String(value || '').toLowerCase());

/** 'Catalogued – negatives to file' → 'to_file' (the furthest stage the text names). */
export function statusFrom(text) {
  const t = String(text || '').toLowerCase();
  if (/archiv/.test(t)) return 'archived';
  if (/to file/.test(t)) return 'to_file';
  if (/catalogu/.test(t)) return 'to_catalogue';
  if (/scan/.test(t)) return 'to_scan';
  if (/develop|lab/.test(t)) return 'to_develop';
  if (/camera|shooting/.test(t)) return 'in_camera';
  return undefined;
}

// Rows of a sheet as objects, by the header row (the first row naming the ID column)
function records(rows, columns, idColumn) {
  const at = rows.findIndex((row) => row.some((cell) => key(cell) === idColumn));
  if (at < 0) return null;
  const names = rows[at].map((cell) => columns[key(cell)] || null);
  return rows.slice(at + 1).map((row, i) => {
    const record = { line: at + i + 2 };
    names.forEach((name, c) => { if (name && row[c] !== undefined && row[c] !== '' && record[name] === undefined) record[name] = row[c]; });
    return record;
  }).filter((r) => Object.keys(r).length > 1);
}

const lensName = (name) => name.replace(/\bf\s?(\d+(?:\.\d+)?)\b/g, 'f/$1'); // 'Nikkor 24mm f2' → 'f/2', as the app writes it
const number = (value) => (value === undefined || value === '' || Number.isNaN(Number(value)) ? undefined : Number(value));
const fileName = (path) => (path ? path.split('/').pop() : undefined);

/** sheets: { name: rows } from readWorkbook. Returns { rolls, negatives, gear, problems, perRoll, skipped }. */
export function planCatalogue(sheets) {
  const find = (name) => Object.entries(sheets).find(([sheet]) => key(sheet) === name)?.[1];
  const rollRows = records(find('rolls') || [], ROLL_COLUMNS, 'rollid');
  const frameRows = records(find('frames') || [], FRAME_COLUMNS, 'frameid');
  if (!rollRows || !frameRows) throw new Error('This workbook has no "Rolls" and "Frames" sheets with a Roll ID / Frame ID column.');
  const problems = [];
  const cameras = new Map();
  const lenses = new Map();
  const films = new Map();

  const rolls = [];
  rollRows.forEach((r) => {
    if (!isRollId(r.id)) { problems.push({ type: 'skipped', id: r.id, detail: `Rolls, line ${r.line}: "${r.id || ''}" is not a roll ID like 26-007.` }); return; }
    const cameraId = r.camera ? slug(r.camera) : undefined;
    const lens = r.lens ? lensName(r.lens) : undefined;
    const lensId = lens ? slug(lens) : undefined;
    if (cameraId) cameras.set(cameraId, { id: cameraId, name: r.camera });
    if (lensId) lenses.set(lensId, { id: lensId, name: lens });
    const process = /colou?r/i.test(r.process || '') ? 'colour' : 'bw';
    if (r.film) films.set(r.film, { name: r.film, iso: number(r.iso), process });
    rolls.push(newRoll({
      id: r.id, filmStock: r.film || '', process, boxIso: number(r.iso), cameraId, defaultLensId: lensId,
      status: statusFrom(r.status) || 'to_catalogue', storageLocation: r.location, labNumber: r.lab, oldName: r.oldName, notes: r.notes,
    }));
  });
  const rollById = new Map(rolls.map((r) => [r.id, r]));

  const negatives = [];
  const seen = new Set();
  frameRows.forEach((f) => {
    const parsed = parseFrameId(f.id);
    if (!isFrameId(f.id)) { problems.push({ type: 'skipped', id: f.id, detail: `Frames, line ${f.line}: "${f.id || ''}" is not a frame ID like 26-007-14.` }); return; }
    if (seen.has(f.id)) { problems.push({ type: 'duplicate', id: f.id, detail: `Frames, line ${f.line}: ${f.id} appears more than once; the first is used.` }); return; }
    seen.add(f.id);
    const rollId = f.rollId || parsed.rollId;
    if (rollId !== parsed.rollId) problems.push({ type: 'check', id: f.id, detail: `Roll ID ${rollId} doesn't match the frame ID; ${parsed.rollId} is used.` });
    let roll = rollById.get(parsed.rollId);
    if (!roll) {
      problems.push({ type: 'check', id: f.id, detail: `Roll ${parsed.rollId} isn't on the Rolls sheet; it is added with only its ID.` });
      roll = newRoll({ id: parsed.rollId });
      rolls.push(roll);
      rollById.set(roll.id, roll);
    }
    const edited = (f.edited || '').split(/[,;]\s*/).filter(Boolean);
    const scanFile = fileName(f.scanFile);
    negatives.push(newNegative({
      id: f.id, rollId: parsed.rollId, frame: parsed.frame, edge: f.edge, strip: number(f.strip),
      category: f.category, subject: f.subject || '', location: f.location, filmStock: f.film || roll?.filmStock || undefined,
      dateTaken: f.date, cameraId: roll?.cameraId, lensId: roll?.defaultLensId, rating: number(f.rating),
      focus: ONE_OF(f.focus, ['Clear', 'Soft', 'Out of focus']), exposure: ONE_OF(f.exposure, ['Under', 'Good', 'Over']),
      action: YES.includes(key(f.toEdit)) || edited.length ? 'Edit' : 'None', actionComplete: edited.length > 0, editedFile: edited[0],
      print: TRI[key(f.print)] || 'No', printed: YES.includes(key(f.printed)), printLocation: f.printLocation,
      social: TRI[key(f.social)] || 'No', competition: f.competition, scanFile, digitized: Boolean(scanFile), notes: f.notes,
      status: f.subject ? 'catalogued' : 'draft',
    }));
  });

  const perRoll = rolls.map((r) => ({ rollId: r.id, filmStock: r.filmStock, count: negatives.filter((n) => n.rollId === r.id).length }));
  return { rolls, negatives, gear: { cameras: [...cameras.values()], lenses: [...lenses.values()], filmStocks: [...films.values()] }, problems, perRoll, skipped: problems.filter((p) => p.type === 'skipped').length };
}

const blank = (value) => value === undefined || value === null || value === '';
const NOT_FILLED = new Set(['id', 'status', 'createdAt', 'updatedAt']);

/** The existing record with its blank fields filled from the catalogue; null when nothing changes. */
export function fillBlanks(existing, incoming) {
  const filled = { ...existing };
  let changed = false;
  Object.entries(incoming).forEach(([field, value]) => {
    if (NOT_FILLED.has(field) || blank(value) || !blank(existing[field])) return;
    filled[field] = value;
    changed = true;
  });
  return changed ? filled : null;
}

/** Writes a plan. Resolves with { added, filled, rollsAdded }. */
export function applyCatalogue(db, plan, source = '') {
  const stores = ['rolls', 'negatives', 'cameras', 'lenses', 'filmStocks', 'meta'];
  return db.transaction(stores, 'readwrite', async (t) => {
    const now = new Date().toISOString();
    let added = 0;
    let filled = 0;
    let rollsAdded = 0;
    for (const roll of plan.rolls) {
      const here = await t.get('rolls', roll.id);
      if (!here) { await t.put('rolls', roll); rollsAdded += 1; } else {
        const update = fillBlanks(here, roll);
        // The roll takes the catalogue's stage when that's further along
        const further = ROLL_STATUS.indexOf(roll.status) > ROLL_STATUS.indexOf(here.status);
        if (update || further) await t.put('rolls', { ...(update || here), ...(further ? { status: roll.status } : {}) });
      }
      await reserveRollId(t, roll.id);
      await clearRollNote(t, roll.id); // in the catalogue, so not deleted
    }
    for (const negative of plan.negatives) {
      const here = await t.get('negatives', negative.id);
      if (!here) { await t.add('negatives', negative); added += 1; continue; }
      const update = fillBlanks(here, negative);
      if (update) { await t.put('negatives', { ...update, updatedAt: now }); filled += 1; }
    }
    const putMissing = async (store, items, id = 'id') => {
      for (const item of items) if (!(await t.get(store, item[id]))) await t.put(store, item);
    };
    await putMissing('cameras', plan.gear.cameras);
    await putMissing('lenses', plan.gear.lenses);
    await putMissing('filmStocks', plan.gear.filmStocks, 'name');
    const result = { added, filled, rollsAdded };
    await t.put('meta', { key: 'last-import', value: { at: now, source, ...result } });
    return result;
  });
}
