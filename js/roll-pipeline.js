// Roll screen: the pipeline (In camera → To develop → To scan → To catalogue → To file → Archived),
// and finding a roll by its name from before 10 Dec 2026.

import { el } from './dom.js';
import { ROLL_STAGES } from './schema.js';
import { setStage } from './shots.js';

// The roll pipeline: In camera → … → Archived. Tap a stage to set it; the button moves to the next one.
export function pipeline(db, roll) {
  const block = el('section', 'span-4 desktop-half stack-1');
  const chips = el('div', 'chip-row');
  chips.setAttribute('role', 'group');
  chips.setAttribute('aria-label', 'Stage');
  ROLL_STAGES.forEach(([status, label]) => {
    const chip = el('button', 'chip', label);
    chip.type = 'button';
    chip.setAttribute('aria-pressed', String(status === roll.status));
    chip.addEventListener('click', () => { if (status !== roll.status) move(status); });
    chips.append(chip);
  });
  const note = el('p', 'text-sm text-edge');
  note.setAttribute('role', 'status');
  const move = (status) => setStage(db, roll, status).catch((error) => { note.textContent = error.message; });
  block.append(el('h2', 'section-label', 'Stage'), chips);
  const at = ROLL_STAGES.findIndex(([status]) => status === roll.status);
  const next = ROLL_STAGES[at + 1];
  if (next) {
    const button = el('button', 'button button-secondary button-block', `Move to: ${next[1]}`);
    button.type = 'button';
    button.addEventListener('click', () => { button.disabled = true; move(next[0]).finally(() => { button.disabled = false; }); });
    block.append(button);
  }
  block.append(note);
  return block;
}

// Rolls renamed on 10 Dec 2026: an old link (#/roll/R004) goes to the roll's new ID
export const renamedTo = (rolls, oldId) => rolls.find((r) => new RegExp(`^${oldId.replace(/[^\w]/g, '')}(BW)?(\\(|$)`, 'i').test(r.oldName || ''));
