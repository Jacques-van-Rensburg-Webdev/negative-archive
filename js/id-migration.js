// Moves records from the old IDs (rolls 'R001' / 'R001C', negatives '2026-0078' / '2026-C0001') to the
// Photo Archive naming system (rolls '26-001', frames '26-001-04'), with the new roll pipeline and file names.
// Pure and deterministic, so the phone and the Mac (and any older backup) end up with the same IDs.
// Runs once per device when the app opens, and on an older backup before it's merged or restored.

import { DELETIONS_KEY } from './deletions.js';
import { OUT_OF_SEQUENCE, formatFrameId, formatRollId, isFrameId, isRollId, parseFrameId, parseRollId, rollYear } from './ids.js';

// The 2026 rolls, as moved on the Mac on 10 Dec 2026: old ID → [new ID, old name as catalogued]
const KNOWN = {
  R001: ['26-001', 'R001BW(4235)'],
  R002: ['26-002', 'R002BW(4236)'],
  R003: ['26-003', 'R003BW(5331)'],
  R004: ['26-004', 'R004(167870jaqu_008613)'],
  R001C: ['26-005', 'R001C(167870jaqu_008830)'],
  R005: ['26-006', 'R005(169069jacq_001217)'],
  R006: ['26-007', 'R006(169069jacq_001218)'],
};
const STATUS = { shooting: 'in_camera', at_lab: 'to_develop', archived: 'archived' };
const OLD_COUNTER = /^id-counter-/;
const SCAN_INDEX = /[_-](\d{4})(?:_EDT\d+| Edited)?\.\w+$/i; // 'R001_…_0003.TIF', 'R1-01316-0000.JPG' → 0-based
const SCAN_NUMBER = /^\d{4}_(\d+)\.\w+$/; // '0418_10.jpg' → already 1-based
const OLD_EDIT = /(?:_EDT(\d+)| Edited)\.\w+$/i;
const extension = (name) => (/\.(\w+)$/.exec(name || '')?.[1] || 'jpg').toLowerCase();

const isOld = (stores) => stores.rolls.some((r) => !isRollId(r.id)) || stores.negatives.some((n) => !isFrameId(n.id));

/** Frame position from an old scan file name: index + 1, or the number in '0418_10.jpg'. */
export function frameFromScanFile(name) {
  const number = SCAN_NUMBER.exec(name || '');
  if (number) return Number(number[1]);
  const index = SCAN_INDEX.exec(name || '');
  return index ? Number(index[1]) + 1 : null;
}

const MIGRATION_YEAR = 26; // every old-style roll is from 2026 or earlier

// Old roll ID → new. Known rolls by the table; any other 'R00N' → 'YY-1NN' (colour 'YY-2NN'), outside the
// running sequence. Depends only on the roll itself, so every device and backup gives the same answer.
function rollMap(stores) {
  const notes = (stores.meta || []).find((m) => m.key === DELETIONS_KEY)?.value || {};
  const ids = new Set([
    ...stores.rolls.map((r) => r.id), ...stores.negatives.map((n) => n.rollId), ...(stores.shots || []).map((s) => s.rollId),
    ...Object.keys(notes.rolls || {}), ...Object.values(notes.negatives || {}),
  ].filter((id) => id && !isRollId(id)));
  const dateOf = (id) => {
    const roll = stores.rolls.find((r) => r.id === id);
    const dates = stores.negatives.filter((n) => n.rollId === id && n.dateTaken).map((n) => n.dateTaken).sort();
    return roll?.loadedAt || dates[0];
  };
  const map = new Map();
  ids.forEach((id) => {
    if (KNOWN[id]) { map.set(id, KNOWN[id][0]); return; }
    const m = /^R*(\d+)(C?)/i.exec(id);
    const yy = dateOf(id) ? rollYear(dateOf(id)) : MIGRATION_YEAR;
    map.set(id, formatRollId(yy, OUT_OF_SEQUENCE * (m?.[2] ? 2 : 1) + (m ? Number(m[1]) % 100 : 0)));
  });
  return map;
}

function newStatus(roll, negatives) {
  if (STATUS[roll.status]) return STATUS[roll.status];
  if (roll.status !== 'developed') return roll.status || 'to_catalogue';
  const own = negatives.filter((n) => n.rollId === roll.id);
  return own.length && own.every((n) => n.status !== 'draft') ? 'to_file' : 'to_catalogue';
}

function fileNames(n, id) {
  const fields = {};
  if (n.scanFile && !n.scanFile.startsWith(id)) fields.scanFile = `${id}.${extension(n.scanFile)}`;
  if (n.editedFile && !n.editedFile.startsWith(id)) {
    const edit = OLD_EDIT.exec(n.editedFile);
    fields.editedFile = `${id}_e${edit?.[1] ? Number(edit[1]) : 1}.${extension(n.editedFile)}`;
  }
  return fields;
}

/**
 * Old-style stores → new. stores: { rolls, negatives, shots, meta, … } (others pass through).
 * Returns { stores, changed, rolls: Map old → new, negatives: Map old → new }.
 */
export function migrateStores(stores) {
  const empty = { stores, changed: false, rolls: new Map(), negatives: new Map() };
  if (!stores?.rolls || !stores.negatives || !isOld(stores)) return empty;
  const rollIds = rollMap(stores);
  const toRoll = (id) => rollIds.get(id) || id;

  // Negatives: frame from the scan file, else the old frame (edge) number; a taken one moves up
  const negativeIds = new Map();
  const taken = new Set(stores.negatives.filter((n) => isFrameId(n.id)).map((n) => n.id));
  const old = stores.negatives.filter((n) => !isFrameId(n.id));
  const wanted = (n) => frameFromScanFile(n.scanFile) || Number(/\d+/.exec(n.frameLabel || '')?.[0]) || n.frame || 1;
  const order = (a, b) => (frameFromScanFile(b.scanFile) ? 1 : 0) - (frameFromScanFile(a.scanFile) ? 1 : 0) || wanted(a) - wanted(b) || a.id.localeCompare(b.id);
  [...old].sort(order).forEach((n) => {
    const rollId = toRoll(n.rollId);
    let frame = wanted(n);
    while (taken.has(formatFrameId(rollId, frame))) frame += 1;
    const id = formatFrameId(rollId, frame);
    taken.add(id);
    negativeIds.set(n.id, id);
  });
  const toNegative = (id) => negativeIds.get(id) || id;

  const negatives = stores.negatives.map((n) => {
    if (!negativeIds.has(n.id) && !rollIds.has(n.rollId)) return n;
    const id = toNegative(n.id);
    const { frameLabel, ...rest } = n;
    const moved = { ...rest, id, rollId: toRoll(n.rollId), frame: parseFrameId(id)?.frame ?? n.frame, ...fileNames(n, id) };
    const edge = frameLabel ?? (n.frame != null && negativeIds.has(n.id) ? String(n.frame) : n.edge);
    if (edge !== undefined) moved.edge = edge;
    if (n.mergedFrom) moved.mergedFrom = { ...n.mergedFrom, id: toNegative(n.mergedFrom.id) };
    return moved;
  });

  const rolls = stores.rolls.map((r) => {
    if (!rollIds.has(r.id)) return r;
    const oldName = KNOWN[r.id]?.[1] || `${r.id}${r.labNumber ? `(${r.labNumber})` : ''}`;
    return { ...r, id: rollIds.get(r.id), oldName: r.oldName || oldName, status: newStatus(r, stores.negatives) };
  });

  const shots = (stores.shots || []).map((s) => (rollIds.has(s.rollId) || negativeIds.has(s.syncedNegativeId)
    ? { ...s, rollId: toRoll(s.rollId), ...(s.syncedNegativeId ? { syncedNegativeId: toNegative(s.syncedNegativeId) } : {}) }
    : s));

  // Meta: deletion notes follow the new IDs; the old per-series counters become per-year roll counters
  const highest = new Map();
  rolls.forEach((r) => { const p = parseRollId(r.id); if (p && p.number < OUT_OF_SEQUENCE) highest.set(p.yy, Math.max(highest.get(p.yy) || 0, p.number)); });
  Object.values(KNOWN).forEach(([id]) => { const p = parseRollId(id); highest.set(p.yy, Math.max(highest.get(p.yy) || 0, p.number)); });
  const meta = (stores.meta || []).filter((m) => !OLD_COUNTER.test(m.key)).map((m) => {
    const sticky = /^shoot-sticky-(.+)$/.exec(m.key); // Shoot's saved settings for a roll in the camera
    if (sticky && rollIds.has(sticky[1])) return { ...m, key: `shoot-sticky-${rollIds.get(sticky[1])}` };
    if (m.key !== DELETIONS_KEY || !m.value) return m;
    const v = m.value;
    return {
      ...m,
      value: {
        ...v,
        rolls: Object.fromEntries(Object.entries(v.rolls || {}).map(([id, at]) => [rollIds.get(id) || KNOWN[id]?.[0] || id, at])),
        negatives: Object.fromEntries(Object.entries(v.negatives || {}).map(([id, rollId]) => [toNegative(id), rollIds.get(rollId) || KNOWN[rollId]?.[0] || rollId])),
      },
    };
  });
  highest.forEach((number, yy) => {
    const key = `roll-counter-${yy}`;
    const entry = meta.find((m) => m.key === key);
    if (!entry) meta.push({ key, value: number });
    else if (entry.value < number) entry.value = number;
  });

  return { stores: { ...stores, rolls, negatives, shots, meta }, changed: true, rolls: rollIds, negatives: negativeIds };
}

const STORES = ['rolls', 'negatives', 'shots', 'meta'];

/** Migrates this device's database in one transaction, if it still has old IDs. Resolves with the number of rolls moved. */
export function migrateArchive(db) {
  return db.transaction(STORES, 'readwrite', async (t) => {
    const before = {};
    for (const name of STORES) before[name] = await t.getAll(name);
    const { stores, changed } = migrateStores(before);
    if (!changed) return 0;
    for (const name of STORES) {
      await t.clear(name);
      for (const item of stores[name]) await t.put(name, item);
    }
    return before.rolls.filter((r) => !isRollId(r.id)).length;
  });
}
