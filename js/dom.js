// Small DOM builders shared by the screens.

/** An element with an optional class and text. */
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Stat tile (columns: span-1): a big number over a label. attention colours the number. */
export function statTile(value, label, attention = false) {
  const tile = el('div', 'span-1 stat-tile');
  tile.append(el('span', `stat-tile-value${attention ? ' is-attention' : ''}`, String(value)), el('span', 'stat-tile-label', label));
  return tile;
}

/**
 * Segmented control (one choice of a few). items: [[value, label]]; each button carries data-<key>=value.
 * controls.js handles the keys and fires 'change' on the button that becomes checked.
 */
export function segmented(label, items, current, key = 'value', className = 'segmented') {
  const group = el('div', className);
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  items.forEach(([value, text]) => {
    const button = el('button', 'segment', text);
    button.type = 'button';
    button.dataset[key] = value;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', String(value === current));
    button.tabIndex = value === current ? 0 : -1;
    group.append(button);
  });
  return group;
}
