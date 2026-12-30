// The elements of the cells in one graph. `dom` holds them; every function here only makes it
// match what it is given. Text reaches the page through textContent.

import { GHOST } from './geometry.js';
import { ariaLabel } from './motion.js';
import { cellPath } from './outline.js';

const SVG = 'http://www.w3.org/2000/svg';
const NEW_GROUP = '＋ New group';

const set = (el, name, value) => {
  if (value === null) el.removeAttribute(name);
  else if (el.getAttribute(name) !== String(value)) el.setAttribute(name, String(value));
};

export const say = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};

function make(doc, tag, attrs = {}) {
  const el = doc.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  return el;
}

/** The layer's own groups in ctx.g and the live region in the graph's root. */
export function build(ctx) {
  const doc = ctx.g.ownerDocument;
  const cells = make(doc, 'g', { class: 'cells cells-in' });
  const ghostSlot = make(doc, 'g', { class: 'cells-in' });
  const titles = make(doc, 'g', { class: 'cells-names cells-in' });
  const live = doc.createElement('div');
  live.setAttribute('class', 'cells-live');
  live.setAttribute('aria-live', 'polite');
  ctx.g.append(cells, ghostSlot, titles);
  ctx.el.append(live);
  ctx.g.setAttribute('data-view', 'cells');
  const items = new Map(); // gid -> the elements of one cell
  const labels = new Map(); // gid -> <text>
  return { doc, cells, ghostSlot, titles, live, items, labels, ghost: null };
}

export function clear(ctx, dom) {
  for (const part of [dom.cells, dom.ghostSlot, dom.titles, dom.live]) part.remove();
  ctx.g.removeAttribute('data-view');
  ctx.g.removeAttribute('data-gutter');
}

function cellItem(dom, gid) {
  const g = make(dom.doc, 'g', { 'data-gid': gid, role: 'group' });
  const fill = make(dom.doc, 'path', { class: 'cell-fill', 'aria-hidden': 'true' });
  const ring = make(dom.doc, 'path', { class: 'cell-ring', 'aria-hidden': 'true' });
  g.append(fill, ring);
  dom.cells.append(g);
  const item = { g, fill, ring, drawn: null, colour: null };
  dom.items.set(gid, item);
  return item;
}

function classesOf(circle, { hot, held, armed }) {
  const flags = [
    'cell',
    circle.ungrouped && 'ungrouped',
    circle.empty && 'empty',
    circle.folded && 'folded',
    circle.dim && 'dim',
    circle.temp && 'temp',
    hot === circle.id && 'drop',
    held === circle.id && 'held',
    armed === circle.id && 'armed',
  ];
  return flags.filter(Boolean).join(' ');
}

function drawCell(item, circle, cell, site, names) {
  if (item.drawn !== cell) {
    const d = cellPath(cell);
    set(item.fill, 'd', d);
    set(item.ring, 'd', d);
    set(item.g, 'data-nb', cell.nb.filter((id) => id !== GHOST).join(' '));
    item.drawn = cell;
  }
  set(item.g, 'transform', `translate(${site.x} ${site.y})`);
  set(item.g, 'aria-label', ariaLabel(circle, cell, names));
  const colour = circle.colour ?? 'var(--muted)';
  if (item.colour !== colour) item.g.style.setProperty('--g', colour);
  item.colour = colour;
}

/** One cell for each circle that has one, marked as `hot` (a drop would hit it), `held` or
 * `armed` (the next touch moves it). */
export function drawCells(dom, circles, result, marks) {
  const names = new Map([...circles.values()].map((o) => [o.id, o.name]));
  for (const circle of circles.values()) {
    const cell = result.cells.get(circle.id);
    if (!cell) continue;
    const item = dom.items.get(circle.id) ?? cellItem(dom, circle.id);
    drawCell(item, circle, cell, result.sites.get(circle.id), names);
    set(item.g, 'class', classesOf(circle, marks));
  }
  for (const [gid, item] of dom.items) {
    if (circles.has(gid) && result.cells.has(gid)) continue;
    item.g.remove();
    dom.items.delete(gid);
  }
}

function labelOf(dom, gid) {
  let el = dom.labels.get(gid);
  if (!el) {
    el = make(dom.doc, 'text', { 'data-name': gid });
    dom.titles.append(el);
    dom.labels.set(gid, el);
  }
  return el;
}

/** `shown`: groups whose name shows even where it found no room. */
export function drawNames(dom, circles, names, shown) {
  for (const circle of circles.values()) {
    const at = names.get(circle.id);
    if (!at) continue;
    const el = labelOf(dom, circle.id);
    const tucked = at.tucked && !shown.includes(circle.id);
    set(el, 'class', `cell-name${tucked ? ' tucked' : ''}${circle.dim ? ' dim' : ''}`);
    set(el, 'x', at.x);
    set(el, 'y', at.y);
    say(el, at.text);
  }
  for (const [gid, el] of dom.labels) {
    if (names.has(gid)) continue;
    el.remove();
    dom.labels.delete(gid);
  }
}

function ghostItem(dom) {
  const g = make(dom.doc, 'g', { class: 'cell-ghost', 'data-testid': 'ghost-cell' });
  const path = make(dom.doc, 'path');
  const text = make(dom.doc, 'text');
  text.textContent = NEW_GROUP;
  g.append(path, text);
  dom.ghostSlot.append(g);
  return { g, path, text };
}

/**
 * The dashed cell of a group that does not exist yet, at growth `e`; gone when it has none. Its
 * label stands towards the top of the circle of radius `r`, clear of what is dragged over it.
 */
export function drawGhost(dom, result, e, r) {
  const cell = result.cells.get(GHOST);
  if (!cell) {
    dom.ghost?.g.remove();
    dom.ghost = null;
    return;
  }
  dom.ghost ??= ghostItem(dom);
  const site = result.sites.get(GHOST);
  set(dom.ghost.g, 'transform', `translate(${site.x} ${site.y})`);
  set(dom.ghost.path, 'd', cellPath(cell));
  set(dom.ghost.text, 'y', Math.round(-0.65 * r));
  set(dom.ghost.text, 'opacity', Math.max(0, Math.min(1, e)).toFixed(2));
}
