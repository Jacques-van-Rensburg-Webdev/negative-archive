// Shoot data: loading and unloading rolls, the shot log, aperture stops and the lighting bag.

import { clearRollNote, noteDeleted } from './deletions.js';
import { removeImages } from './files.js';
import { reserveRollId } from './ids.js';
import { newRoll } from './schema.js';

export const LIGHT = ['Bright sun', 'Overcast', 'Shade', 'Golden hour', 'Indoor', 'Night'];
export const FILTERS = ['None', 'Yellow', 'Orange', 'Red', 'Green', 'ND', 'Polariser'];
export const SHOT_TYPES = ['Street', 'Architecture', 'Portrait', 'Landscape'];
export const LIGHTING_ROLES = ['Key', 'Fill', 'Rim / back', 'Bounce', 'Background'];
export const DEFAULT_LIGHTING_ITEMS = [
  'Flash on camera', 'Off-camera flash', 'Continuous LED', 'Practical lamp',
  'Reflector — silver', 'Reflector — gold', 'Reflector — white', 'Diffuser', 'Flag / black card',
];
const STOPS = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16];

/** Apertures for a lens: its widest, then the standard stops to f/16. */
export function apertureStops(maxAperture) {
  const widest = maxAperture || 2;
  return [widest, ...STOPS.filter((s) => s > widest + 0.01)].map((s) => `f/${s}`);
}

/** Guess from a film name whether it is colour (C-41); used as the default on Load a roll. */
export const looksColour = (film) => /\b(gold|portra|ektar|ultramax|colorplus|superia|fujicolor|pro image|cinestill|lomo ?color|vision3)\b/i.test(film || '');

export const rollsInCamera = (rolls) => rolls.filter((r) => r.status === 'in_camera').sort((a, b) => (b.loadedAt || '').localeCompare(a.loadedAt || ''));

/** Loads a new roll into a camera. Rejects a used roll ID, or a camera that already holds a roll. */
export function loadRoll(db, fields) {
  return db.transaction(['rolls', 'meta'], 'readwrite', async (t) => {
    if (await t.get('rolls', fields.id)) throw new Error(`${fields.id} is already in the archive. Choose another roll number.`);
    const busy = (await t.getAll('rolls')).find((r) => r.status === 'in_camera' && r.cameraId === fields.cameraId);
    if (busy) throw new Error(`${busy.id} is still in this camera. Unload it on the Shoot tab first.`);
    const roll = newRoll({ ...fields, status: 'in_camera', loadedAt: new Date().toISOString() });
    await t.put('rolls', roll);
    await reserveRollId(t, roll.id); // the number is never handed out again
    await clearRollNote(t, roll.id);
    return roll;
  });
}

export const unloadRoll = (db, roll) => db.put('rolls', { ...roll, status: 'to_develop', unloadedAt: new Date().toISOString() });

/** Setting the lab number on a roll waiting to be developed moves it on to To scan. */
export function setLabNumber(db, roll, labNumber) {
  const status = labNumber && ['in_camera', 'to_develop'].includes(roll.status) ? 'to_scan' : roll.status;
  return db.put('rolls', { ...roll, labNumber, status });
}

/** Setting the Negative location on a roll waiting to be filed moves it on to Archived. */
export function setNegativeLocation(db, roll, storageLocation) {
  const status = storageLocation && roll.status === 'to_file' ? 'archived' : roll.status;
  return db.put('rolls', { ...roll, storageLocation, status });
}

/** Moves a roll to a pipeline stage. Rejects In camera when its camera already holds another roll. */
export function setStage(db, roll, status) {
  return db.transaction(['rolls'], 'readwrite', async (t) => {
    if (status === 'in_camera' && roll.cameraId) {
      const busy = (await t.getAll('rolls')).find((r) => r.id !== roll.id && r.status === 'in_camera' && r.cameraId === roll.cameraId);
      if (busy) throw new Error(`${busy.id} is in that camera. Unload it on the Shoot tab first.`);
    }
    await t.put('rolls', { ...(await t.get('rolls', roll.id)), status });
  });
}

export async function shotsForRoll(db, rollId) {
  const shots = await db.byIndex('shots', 'rollId', rollId);
  return shots.sort((a, b) => a.shotNumber - b.shotNumber || a.takenAt.localeCompare(b.takenAt));
}

export const nextShotNumber = (shots) => Math.max(0, ...shots.map((s) => s.shotNumber)) + 1;

export async function logShot(db, shot) {
  const saved = { ...shot, id: `shot-${crypto.randomUUID()}`, takenAt: shot.takenAt || new Date().toISOString() };
  await db.add('shots', saved);
  return saved;
}

export const updateShot = (db, shot) => db.put('shots', { ...shot, updatedAt: new Date().toISOString() });

/** Deletes a shot and its reference photo. A negative already synced from it stays in the archive. */
export async function deleteShot(db, shot) {
  await db.transaction(['shots', 'meta'], 'readwrite', async (t) => {
    await t.remove('shots', shot.id);
    await noteDeleted(t, { shots: [shot.id] });
  });
  await removeImages(db, [shot.refPhotoBlobId, shot.refThumbBlobId]);
}

/** The lighting bag, seeded with the spec's list the first time. */
export async function lightingItems(db) {
  const items = await db.getAll('lightingItems');
  if (items.length) return items;
  const seeded = DEFAULT_LIGHTING_ITEMS.map((name, i) => ({ id: `light-${i + 1}`, name }));
  await db.transaction(['lightingItems'], 'readwrite', async (t) => {
    for (const item of seeded) await t.put('lightingItems', item);
  });
  return seeded;
}

/** One line for a shot's lighting: 'Reflector — silver, Diffuser · Fill · camera left'. */
export function lightingText(lighting) {
  if (!lighting) return '';
  return [lighting.items?.join(', '), lighting.role, lighting.setup].filter(Boolean).join(' · ');
}

// GPS position, or nothing after a few seconds (works offline; never blocks logging for long)
export function position() {
  if (!navigator.geolocation) return Promise.resolve({});
  return new Promise((resolve) => {
    const done = setTimeout(() => resolve({}), 4000);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { clearTimeout(done); resolve({ lat: coords.latitude, lng: coords.longitude }); },
      () => { clearTimeout(done); resolve({}); },
      { maximumAge: 60000, timeout: 4000 },
    );
  });
}
