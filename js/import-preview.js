// Renders a catalogue import plan: stat tiles, rows per roll, the problems list and the Import button.
// Frames already in the app keep everything set there; only their blank fields are filled.

import { el, statTile } from './dom.js';

const PROBLEM_LABELS = {
  check: 'Check',
  duplicate: 'Duplicate',
  skipped: 'Skipped',
  file: 'File',
};
const ATTENTION = ['check', 'duplicate', 'file'];

function rollRow({ rollId, filmStock, count, skipped }) {
  const row = el('div', 'field-row');
  const key = el('span', 'field-key');
  key.append(el('span', 'text-mono', rollId), document.createTextNode(filmStock ? ` · ${filmStock}` : ''));
  const value = el('span', 'field-value', skipped ? `0 (${skipped} skipped)` : String(count));
  row.append(key, value);
  return row;
}

function problemRow({ type, id, detail, count = 1 }) {
  const row = el('div', 'field-row field-row-2');
  const text = el('div', 'stack-0-5');
  const label = el('span', `text-sm text-bold${ATTENTION.includes(type) ? ' text-edge' : ''}`, PROBLEM_LABELS[type] || type);
  if (count > 1) label.append(document.createTextNode(` · ${count} rows`));
  else if (id) label.append(document.createTextNode(' · '), el('span', 'text-mono', id));
  text.append(label, el('span', 'text-sm text-muted', detail));
  row.append(text);
  return row;
}

/** Returns the preview element. onImport is called when the Import button is pressed. */
export function renderImportPreview(plan, onImport) {
  const wrap = el('div', 'stack-2');

  const tiles = el('div', 'grid grid-inner');
  const issues = plan.problems.length;
  tiles.append(
    statTile(plan.rolls.length, 'rolls'),
    statTile(plan.negatives.length, 'frames'),
    statTile(issues, 'issues', issues > 0),
    statTile(plan.skipped, 'skipped'),
  );

  const rolls = el('div', 'field-group');
  plan.perRoll.forEach((roll) => rolls.append(rollRow(roll)));

  // Every problem the plan found, in sheet order
  const sorted = plan.problems;
  const problemsLabel = el('h3', 'section-label', `Report · ${issues} issue${issues === 1 ? '' : 's'}`);
  const problems = el('div', 'field-group');
  sorted.forEach((problem) => problems.append(problemRow(problem)));

  const button = el('button', 'button button-primary button-block mt-1', `Import ${plan.negatives.length} frames`);
  button.type = 'button';
  button.disabled = plan.negatives.length === 0;
  button.addEventListener('click', () => onImport(button));

  wrap.append(tiles, rolls);
  if (sorted.length) wrap.append(problemsLabel, problems);
  wrap.append(button);
  return wrap;
}
