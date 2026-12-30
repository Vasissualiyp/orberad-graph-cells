// What moves and what answers in the Cells map: the gutter and ghost animations, what the pointer
// is over, and where the group names go. Time steps (dt) are in milliseconds.

import { CELL, GHOST, depth, ghostWeight, hitCell, inCore, placeLabel, pole } from './geometry.js';

const TAU = 60; // ms
const OMEGA = 22; // 1/s
const DEEP = 16; // screen px: how far into a cell the pointer goes before the ghost leaves
const MIN_CHARS = 6;
const NAMES_FROM = 0.5; // the camera's scale under which the base hides the agents' names
const NAME_ROOM = { w: 96, h: 18 }; // screen px an agent's name takes under its mark
const BADGE = 11; // radius of the count the base draws in the middle of a folded circle

/** The next gutter width on the way from `now` to `want`. */
export function easeGutter(now, want, dt, reduced) {
  if (reduced) return want;
  const next = want + (now - want) * Math.exp(-dt / TAU);
  return Math.abs(next - want) < 0.05 ? want : next;
}

/** One step of the critically damped spring that grows (target 1) or shrinks (0) the ghost. */
export function springStep({ e, v }, target, dt, reduced) {
  if (reduced) return { e: target, v: 0, done: true };
  const t = dt / 1000;
  const x = e - target;
  const k = v + OMEGA * x;
  const decay = Math.exp(-OMEGA * t);
  const next = { e: target + (x + k * t) * decay, v: (v - OMEGA * k * t) * decay };
  if (Math.abs(next.e - target) < 0.005 && Math.abs(next.v) < 0.1) {
    return { e: target, v: 0, done: true };
  }
  return { ...next, done: false };
}

/**
 * The extra site of the ghost cell at growth `e`. Its weight runs from the one at which it takes
 * nothing from any neighbour (e = 0) to that of a real group of radius ghost.r (e = 1); a weight
 * of -rho squared alone would cut a close neighbour as soon as the ghost appears.
 */
export function ghostSite(e, ghost, circles, gutter) {
  const { x, y, r: rho } = ghost;
  let clear = ghostWeight(0, rho);
  for (const c of circles) {
    const D = Math.hypot(c.x - x, c.y - y);
    if (!(D >= c.r)) continue; // the group that is taking the ghost's place
    const bound = (c.r + CELL.M) * 1.01 + gutter;
    clear = Math.min(clear, D * D + c.r * c.r - 2 * D * bound);
  }
  const full = ghostWeight(1, rho);
  return { id: GHOST, x, y, w: clear + (full - clear) * e, R: e * (rho + CELL.M) };
}

// The group whose circle holds p; the power-nearest one when circles overlap for a moment.
function circleAt(p, result, exclude) {
  let best = null;
  let power = Infinity;
  for (const site of result.sites.values()) {
    if (site.id === GHOST || site.id === exclude || !inCore(p, site)) continue;
    const q = (p.x - site.x) ** 2 + (p.y - site.y) ** 2 - site.w;
    if (q < power) {
      power = q;
      best = site.id;
    }
  }
  return best;
}

const group = (id) => ({ kind: 'group', id });
const EMPTY = Object.freeze({ kind: 'empty' });

/** Where a drop at p lands. */
export function dropAnswer(p, result, { exclude = null, ghost, k, phone, gutter }) {
  const circle = circleAt(p, result, exclude);
  if (circle !== null) return group(circle);
  const hit = hitCell(p, result, { exclude });
  if (!hit || hit.id === GHOST) return { ...EMPTY };
  // while the ghost is there, only a deep entry into another cell takes it away
  if (ghost && result.cells.has(GHOST) && hit.depth < DEEP / k) return { ...EMPTY };
  const tolerance = Math.max(gutter / 4, (phone ? 16 : 10) / k);
  return hit.depth >= tolerance ? group(hit.id) : { ...EMPTY };
}

const inBox = (p, box) => Math.abs(p.x - box.x) <= box.w / 2 && Math.abs(p.y - box.y) <= box.h / 2;

/** A press takes a group by its name or the inner side of its outline; anything else pans. */
export function pressAnswer(p, result, { k, gutter, nameBoxes }) {
  for (const [id, box] of nameBoxes) if (!box.tucked && inBox(p, box)) return group(id);
  const hit = hitCell(p, result);
  const onRim = hit && hit.id !== GHOST && hit.depth <= Math.max(12 / k, gutter);
  return onRim ? group(hit.id) : { ...EMPTY };
}

/** The group whose menu a right click or long press at p opens. */
export function menuAnswer(p, result) {
  const hit = hitCell(p, result);
  return hit && hit.id !== GHOST ? group(hit.id) : null;
}

export function nameText({ name, folded, empty, count }) {
  if (empty) return `${name} · empty`;
  return folded ? `${name} · ${count}` : name;
}

const overlaps = (a, b) =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

// The box of one name, cut short if it must be; null when not even a short form fits.
function fitName(cell, site, circle, text, charW, h) {
  const chars = Array.from(text);
  const width = chars.length * charW;
  let spot;
  if (circle.empty) {
    const at = pole(cell, site);
    // the widest box round the pole that stays 2 units inside
    let w = width;
    const fits = () =>
      [-1, 1].every((sx) =>
        [-1, 1].every((sy) => depth(cell, site, at.x + (sx * w) / 2, at.y + (sy * h) / 2) >= 2),
      );
    while (w >= charW && !fits()) w -= charW;
    spot = w >= charW ? { ...at, w, truncate: w < width ? w : null } : null;
  } else {
    spot = placeLabel(cell, site, Math.max(0, circle.r - 6), width, h);
  }
  if (!spot) return null;
  if (spot.truncate === null) return { x: spot.x, y: spot.y, w: width, h, text };
  const keep = Math.floor(spot.truncate / charW + 1e-9);
  if (keep < MIN_CHARS) return null;
  const short = `${chars.slice(0, keep - 1).join('')}…`;
  return { x: spot.x, y: spot.y, w: keep * charW, h, text: short };
}

// What the agents and projects of a group cover, as boxes like a name's: their marks, and from the
// scale on at which the base writes names under them, room for those too. A folded group has the
// base's count in its middle instead.
function covered(circle, things, k) {
  const named = k >= NAMES_FROM;
  const boxes = things
    .filter((t) => t.gid === circle.id)
    .map(({ x, y, rad }) => {
      const below = named ? NAME_ROOM.h / k : 0;
      const w = Math.max(2 * (rad + 2), named ? NAME_ROOM.w / k : 0);
      return { x, y: y + below / 2, w, h: 2 * (rad + 2) + below };
    });
  const side = 2 * (BADGE + 2);
  if (circle.folded) boxes.push({ x: circle.x, y: circle.y, w: side, h: side });
  return boxes;
}

// The highest place inside the cell, within its circle or round it, where the whole name lies on
// no agent; near the middle first. Null when there is none.
function freeInside(cell, site, taken, text, w, h) {
  const middle = (cell.bbox.x0 + cell.bbox.x1) / 2;
  const reach = (cell.bbox.x1 - cell.bbox.x0 - w) / 2;
  const fits = (x, y) =>
    [-w / 2, w / 2].every((dx) =>
      [-h / 2, h / 2].every((dy) => depth(cell, site, x + dx, y + dy) >= 2),
    ) && !taken.some((other) => overlaps({ x, y, w, h }, other));
  for (let y = cell.bbox.y0 + h / 2 + 2; y <= cell.bbox.y1 - h / 2; y += h / 4) {
    for (const f of [0, -0.25, 0.25, -0.5, 0.5, -0.75, 0.75, -1, 1]) {
      const x = middle + f * reach;
      if (reach >= 0 && fits(x, y)) return { x, y, w, h, text };
    }
  }
  return null;
}

// Just above the cell, in open space: where the whole name goes when the cell has no room for it,
// as on a small screen. Null where another cell is in the way.
function nameAbove(result, cell, text, charW, h) {
  const w = Array.from(text).length * charW;
  const x = (cell.bbox.x0 + cell.bbox.x1) / 2;
  const y = cell.bbox.y0 - h / 2;
  const free = [-w / 2, 0, w / 2].every((dx) =>
    [-h / 2, h / 2].every((dy) => !hitCell({ x: x + dx, y: y + dy - 0.5 }, result)),
  );
  return free ? { x, y: y - 0.5, w, h, text } : null;
}

/**
 * The name of every group with a cell, biggest groups first, none over another: whole in the room
 * round its circle, else whole where no agent stands (`things`: the nodes and projects of the
 * model), else whole just above the cell, else cut short. A name without room is `tucked`, placed at
 * the cell's pole for when it has to be shown after all.
 */
export function placeNames(result, circles, k, things = [], charPx = 13 * 0.58, linePx = 16) {
  const names = new Map();
  const taken = [];
  const order = [...circles].sort((a, b) => b.r - a.r || (a.id < b.id ? -1 : 1));
  for (const circle of order) {
    const cell = result.cells.get(circle.id);
    if (!cell) continue;
    const site = result.sites.get(circle.id);
    const text = nameText(circle);
    const h = linePx / k;
    const clear = (box) => (box && !taken.some((other) => overlaps(box, other)) ? box : null);
    let box = clear(fitName(cell, site, circle, text, charPx / k, h));
    if (box?.text !== text) {
      const w = (Array.from(text).length * charPx) / k;
      const busy = [...taken, ...covered(circle, things, k)];
      box =
        freeInside(cell, site, busy, text, w, h) ??
        clear(nameAbove(result, cell, text, charPx / k, h)) ??
        box;
    }
    const tucked = box === null;
    if (tucked) box = { ...pole(cell, site), w: (Array.from(text).length * charPx) / k, h, text };
    else taken.push(box);
    names.set(circle.id, { ...box, tucked });
  }
  return names;
}

/** What a screen reader hears for a cell; `names` maps group ids to their names. */
export function ariaLabel(circle, cell, names) {
  const agents = `${circle.count} ${circle.count === 1 ? 'agent' : 'agents'}`;
  const near = cell.nb.filter((id) => names.has(id)).map((id) => names.get(id));
  const tail = near.length ? `, neighbours: ${near.join(', ')}` : '';
  return `Group ${circle.name}, ${agents}${tail}`;
}
