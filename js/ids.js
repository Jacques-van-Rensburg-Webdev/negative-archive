// IDs (Photo Archive naming system, 10 Dec 2026).
// Roll  'YY-NNN'     26-007 = the 7th roll of 2026. B&W and colour share one sequence per year; never reused.
// Frame 'YY-NNN-FF'  26-007-14 = position 14 in that roll's lab scan (01 = first scan file).
// A per-year counter in the meta store only goes up, so a deleted roll number is never handed out again.

const ROLL = /^(\d{2})-(\d{3})$/;
const FRAME = /^(\d{2}-\d{3})-(\d{2,3})$/;
const counterKey = (yy) => `roll-counter-${yy}`;
/** Old rolls not in the 10 Dec 2026 table were given numbers from here (26-107, colour 26-202), outside the running sequence. */
export const OUT_OF_SEQUENCE = 100;

export const formatRollId = (yy, number) => `${String(yy).padStart(2, '0')}-${String(number).padStart(3, '0')}`;
export const formatFrameId = (rollId, frame) => `${rollId}-${String(frame).padStart(2, '0')}`;

/** '26-007' → { yy: 26, number: 7 }, or null. */
export function parseRollId(id) {
  const m = ROLL.exec(id || '');
  return m ? { yy: Number(m[1]), number: Number(m[2]) } : null;
}

/** '26-007-14' → { rollId: '26-007', frame: 14 }, or null. */
export function parseFrameId(id) {
  const m = FRAME.exec(id || '');
  return m ? { rollId: m[1], frame: Number(m[2]) } : null;
}

export const isRollId = (id) => parseRollId(id) !== null;
export const isFrameId = (id) => parseFrameId(id) !== null;

/** Two-digit year from a date ('2026-08…' → 26), else this year. */
export function rollYear(date) {
  const m = /^(\d{4})/.exec(date || '');
  return (m ? Number(m[1]) : new Date().getFullYear()) % 100;
}

/** The next roll number for a year: above every roll of that year and the stored counter. Pure. */
export function nextRollId(rolls, yy, counter = 0) {
  const highest = rolls.map((r) => parseRollId(r.id)).filter((p) => p?.yy === yy && p.number < OUT_OF_SEQUENCE).reduce((max, p) => Math.max(max, p.number), 0);
  return formatRollId(yy, Math.max(highest, counter) + 1);
}

/** The counter for a year (inside a transaction, or with db.get). */
export const rollCounter = async (t, yy) => (await t.get('meta', counterKey(yy)))?.value || 0;

/** Raises the year's counter to at least this roll's number. Call inside a transaction over 'meta'. */
export async function reserveRollId(t, rollId) {
  const parsed = parseRollId(rollId);
  if (!parsed) return;
  if (parsed.number < OUT_OF_SEQUENCE && parsed.number > await rollCounter(t, parsed.yy)) await t.put('meta', { key: counterKey(parsed.yy), value: parsed.number });
}

/** The next free frame position on a roll: one above the highest in use. */
export const nextFrame = (negatives, rollId) => negatives
  .filter((n) => n.rollId === rollId)
  .reduce((max, n) => Math.max(max, parseFrameId(n.id)?.frame || n.frame || 0), 0) + 1;

/**
 * Saves a new negative as rollId + its frame position (or the next free one). Resolves with the ID;
 * rejects if that frame is already taken.
 */
export function addNegative(db, negative) {
  return db.transaction(['negatives'], 'readwrite', async (t) => {
    const onRoll = await t.byIndex('negatives', 'rollId', negative.rollId);
    const frame = Number(negative.frame) || nextFrame(onRoll, negative.rollId);
    const id = formatFrameId(negative.rollId, frame);
    if (await t.get('negatives', id)) throw new Error(`${id} is already in the archive. Choose another frame.`);
    await t.add('negatives', { ...negative, frame, id });
    return id;
  });
}

/** Where a roll's files live on the computer: 'Photo Archive/2026/26-007/' (scan, edit, post, print). */
export const rollFolder = (rollId) => `Photo Archive/20${rollId.slice(0, 2)}/${rollId}/`;
