// The power (Laguerre-Voronoi) diagram of a set of weighted discs, each cell built by clipping a
// convex polygon against one half-plane per neighbour. Cell polygons are local to their site and
// counter-clockwise in numbers (clockwise on screen, where y points down).

export const CELL = { M: 48, G0: 8, G1: 24, STEP: 0.2, ROUND: 6, EPS: 0.05, PAD: 6 };
export const GHOST = '·ghost';

const SIDES = Math.max(12, Math.ceil((2 * Math.PI) / CELL.STEP));
const HALF_COS = Math.cos(Math.PI / SIDES);
const ANGLES = [-90, -60, -120, -30, -150, 0, 180, 30, 150, 60, 120, 90]; // top first
const SHRINK = Array.from({ length: 15 }, (_, i) => (20 - i) / 20); // 1 down to 0.3

/** Weight of the ghost site while it grows in: negative at e = 0, rho squared at e = 1. */
export const ghostWeight = (e, rho) => (2 * e - 1) * rho * rho;

function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Keep the part of a convex polygon with nx*x + ny*y <= c. Edge k runs from vertex k to k+1 and
 * carries lab[k]; the new edge on the line gets `label`. Zero-length edges are dropped.
 */
export function clipHalf(xs, ys, lab, nx, ny, c, label) {
  const n = xs.length;
  const d = new Float64Array(n);
  let inside = 0;
  for (let i = 0; i < n; i++) {
    d[i] = nx * xs[i] + ny * ys[i] - c;
    if (d[i] <= 0) inside++;
  }
  if (inside === n) return { xs: Array.from(xs), ys: Array.from(ys), lab: Array.from(lab) };
  const out = { xs: [], ys: [], lab: [] };
  if (inside === 0) return out;
  const push = (x, y, l) => {
    out.xs.push(x);
    out.ys.push(y);
    out.lab.push(l);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const a = d[i] <= 0;
    const b = d[j] <= 0;
    if (a) push(xs[i], ys[i], lab[i]);
    if (a !== b) {
      const t = d[i] / (d[i] - d[j]);
      push(xs[i] + (xs[j] - xs[i]) * t, ys[i] + (ys[j] - ys[i]) * t, a ? label : lab[i]);
    }
  }
  dropShortEdges(out);
  return out.xs.length < 3 ? { xs: [], ys: [], lab: [] } : out;
}

function dropShortEdges({ xs, ys, lab }) {
  for (let k = xs.length - 1; k >= 0 && xs.length > 2; k--) {
    const m = (k + 1) % xs.length;
    if (Math.abs(xs[k] - xs[m]) < 1e-9 && Math.abs(ys[k] - ys[m]) < 1e-9) {
      xs.splice(k, 1);
      ys.splice(k, 1);
      lab.splice(k, 1);
    }
  }
}

// A regular polygon around the disc of radius R. Its vertex angles are fixed, so it never shimmers.
function boundPolygon(R) {
  const r = R / HALF_COS;
  const angle = (k) => (2 * Math.PI * k) / SIDES;
  return {
    xs: Array.from({ length: SIDES }, (_, k) => r * Math.cos(angle(k))),
    ys: Array.from({ length: SIDES }, (_, k) => r * Math.sin(angle(k))),
    lab: new Array(SIDES).fill(-1),
  };
}

// Math.hypot is several times slower, and these run for every pair of sites and every edge.
const length = (dx, dy) => Math.sqrt(dx * dx + dy * dy);

/** Whether a site at `other` (with weight other.w) can cut into the bound polygon of `site`. */
function canCut(site, other, gutter) {
  const q = site.R / HALF_COS + gutter / 2;
  const reach = q + Math.sqrt(Math.max(0, q * q - site.w + other.w));
  return length(other.x - site.x, other.y - site.y) <= reach;
}

// From `site` towards `other`: unit normal and distance. Coincident sites are told apart by id.
function towards(site, other) {
  const dx = other.x - site.x;
  const dy = other.y - site.y;
  const D = Math.hypot(dx, dy);
  if (D >= 1e-6) return { nx: dx / D, ny: dy / D, D };
  const first = site.id < other.id;
  const pair = first ? site.id + other.id : other.id + site.id;
  const angle = (hash32(pair) % 360) * (Math.PI / 180);
  const sign = first ? 1 : -1;
  return { nx: sign * Math.cos(angle), ny: sign * Math.sin(angle), D: 1e-3 };
}

function clippedPolygon(site, sites, { gutter, pad }) {
  const near = [];
  sites.forEach((other, index) => {
    if (other !== site && canCut(site, other, gutter)) {
      near.push({ other, index, far: length(other.x - site.x, other.y - site.y) });
    }
  });
  near.sort((a, b) => a.far - b.far || a.index - b.index);
  const rho = Math.sqrt(Math.max(site.w, 0));
  let poly = boundPolygon(site.R);
  for (const { other, index } of near) {
    const { nx, ny, D } = towards(site, other);
    const h = (D * D + site.w - other.w) / (2 * D);
    const inset = Math.min(Math.max(h - rho - pad, 0), gutter / 2); // never into the own disc
    if (h - inset >= site.R / HALF_COS) continue;
    poly = clipHalf(poly.xs, poly.ys, poly.lab, nx, ny, h - inset, index);
    if (!poly.xs.length) break;
  }
  return poly;
}

function makeCell(site, poly) {
  const { xs, ys, lab } = poly;
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < xs.length; i++) {
    const j = (i + 1) % xs.length;
    const f = xs[i] * ys[j] - xs[j] * ys[i];
    area += f / 2;
    cx += (xs[i] + xs[j]) * f;
    cy += (ys[i] + ys[j]) * f;
  }
  if (xs.length < 3 || !(area > 1e-6)) return null;
  return {
    id: site.id,
    R: site.R, // of the bound disc: cellPath draws that part of the outline as its circle
    xs: Float64Array.from(xs),
    ys: Float64Array.from(ys),
    lab: Int32Array.from(lab),
    nb: [],
    area,
    cx: site.x + cx / (6 * area),
    cy: site.y + cy / (6 * area),
    bbox: {
      x0: site.x + Math.min(...xs),
      y0: site.y + Math.min(...ys),
      x1: site.x + Math.max(...xs),
      y1: site.y + Math.max(...ys),
    },
  };
}

// The sites to use, sorted by id. One that barely moved keeps its previous values, so its cell and
// its neighbours' cells stay exactly right; `places` lists where changed sites were and are.
function settle(sites, old) {
  const places = [];
  const near = (a, b) => Math.abs(a - b) <= CELL.EPS;
  const next = new Map();
  const finite = sites.filter((s) => s && [s.x, s.y, s.w, s.R].every(Number.isFinite) && s.R >= 0);
  finite.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const { id, x, y, w, R } of finite) {
    const was = old?.get(id);
    const slack = 2 * CELL.EPS * Math.max(1, Math.sqrt(Math.abs(w)));
    if (was && near(was.x, x) && near(was.y, y) && near(was.R, R) && Math.abs(was.w - w) <= slack) {
      next.set(id, was);
      continue;
    }
    const site = { id, x, y, w, R };
    next.set(id, site);
    places.push(site);
    if (was) places.push(was);
  }
  for (const [id, was] of old ?? []) if (!next.has(id)) places.push(was);
  return { next, places };
}

// A kept cell's labels index the sorted ids, which shift when sites come or go.
function relabel(cell, oldIds, index) {
  const lab = cell.lab.map((l) => (l < 0 ? -1 : (index.get(oldIds[l]) ?? -1)));
  return lab.every((l, i) => l === cell.lab[i]) ? cell : { ...cell, lab };
}

/** Fill in `nb`, a symmetric relation: the two insets of a pair may disagree on a sliver. */
function linkNeighbours(cells, ids) {
  const near = new Map([...cells.keys()].map((id) => [id, new Set()]));
  for (const { id, xs, ys, lab } of cells.values()) {
    for (let i = 0; i < xs.length; i++) {
      const j = (i + 1) % xs.length;
      const other = ids[lab[i]];
      if (lab[i] < 0 || near.get(id).has(other) || !cells.has(other)) continue;
      if (length(xs[j] - xs[i], ys[j] - ys[i]) <= 1e-6) continue;
      near.get(id).add(other);
      near.get(other).add(id);
    }
  }
  for (const [id, cell] of cells) {
    const nb = [...near.get(id)].sort();
    if (nb.length !== cell.nb.length || nb.some((v, i) => v !== cell.nb[i])) {
      cells.set(id, { ...cell, nb });
    }
  }
}

/**
 * sites: {id, x, y, w, R}; w may be negative, non-finite sites are skipped. `prev` makes the run
 * incremental: an untouched cell is the same object as before, and the result equals a full run
 * over `result.sites`. Empty cells are absent.
 */
export function powerCells(sites, { gutter = CELL.G0, pad = CELL.PAD } = {}, prev = null) {
  const reuse = prev && prev.gutter === gutter && prev.pad === pad ? prev : null;
  const { next, places } = settle(sites, reuse?.sites);
  const list = [...next.values()];
  const ids = list.map((s) => s.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const oldIds = reuse ? [...reuse.sites.keys()] : [];
  const changed = new Set(places.map((p) => p.id));
  const cells = new Map();
  let computed = 0;
  for (const site of list) {
    const dirty =
      !reuse ||
      changed.has(site.id) ||
      places.length > list.length ||
      places.some((p) => canCut(site, p, gutter));
    let cell = null;
    if (dirty) {
      computed++;
      if (site.R > 0) cell = makeCell(site, clippedPolygon(site, list, { gutter, pad }));
    } else if (reuse.cells.has(site.id)) {
      cell = relabel(reuse.cells.get(site.id), oldIds, index);
    }
    if (cell) cells.set(site.id, cell);
  }
  linkNeighbours(cells, ids);
  return { cells, sites: next, gutter, pad, computed };
}

/** Signed distance from the world point to the cell's outline, positive inside. */
export function depth(cell, site, x, y) {
  const { xs, ys } = cell;
  const qx = x - site.x;
  const qy = y - site.y;
  let least = Infinity;
  for (let i = 0; i < xs.length; i++) {
    const j = (i + 1) % xs.length;
    const ex = xs[j] - xs[i];
    const ey = ys[j] - ys[i];
    const len = Math.hypot(ex, ey);
    if (len >= 1e-12) least = Math.min(least, (ex * (qy - ys[i]) - ey * (qx - xs[i])) / len);
  }
  return least;
}

/**
 * The cell holding p: the power-nearest site whose bound disc contains it. With `exclude` (a group
 * being dragged leaves a hole in the others) a point inside the nearest site's core also counts.
 */
export function hitCell(p, result, { exclude = null } = {}) {
  let best = null;
  let power = Infinity;
  for (const site of result.sites.values()) {
    if (site.id === exclude || !result.cells.has(site.id)) continue;
    const q = (p.x - site.x) ** 2 + (p.y - site.y) ** 2;
    if (q > (site.R / HALF_COS) ** 2) continue;
    if (q - site.w < power) {
      power = q - site.w;
      best = site;
    }
  }
  if (!best) return null;
  const d = depth(result.cells.get(best.id), best, p.x, p.y);
  return d >= 0 || (exclude !== null && power <= 0) ? { id: best.id, depth: d } : null;
}

/** The cell whose outline is within `band` of p, on either side of it; the closest one wins. */
export function edgeHit(p, result, band) {
  let best = null;
  let closest = Infinity;
  for (const [id, cell] of result.cells) {
    const { x0, y0, x1, y1 } = cell.bbox;
    if (p.x < x0 - band || p.x > x1 + band || p.y < y0 - band || p.y > y1 + band) continue;
    const d = Math.abs(depth(cell, result.sites.get(id), p.x, p.y));
    if (d <= band && d < closest) {
      closest = d;
      best = id;
    }
  }
  return best;
}

// How far along (ux, uy) from the site the ray leaves the polygon; 0 when it is never inside.
function rayExit({ xs, ys }, ux, uy) {
  let enter = 0;
  let leave = Infinity;
  for (let i = 0; i < xs.length; i++) {
    const j = (i + 1) % xs.length;
    const ex = xs[j] - xs[i];
    const ey = ys[j] - ys[i];
    const cross = ex * uy - ey * ux;
    const bound = ex * ys[i] - ey * xs[i];
    if (Math.abs(cross) < 1e-12) {
      if (bound > 0) return 0;
    } else if (cross > 0) enter = Math.max(enter, bound / cross);
    else leave = Math.min(leave, bound / cross);
  }
  return leave > enter ? leave : 0;
}

// The local centre of a w x h box between the core and the outline along some ray, or null.
function freeSpot(cell, rhoCore, w, h) {
  const origin = { x: 0, y: 0 };
  const corners = [-w / 2, w / 2].flatMap((dx) => [-h / 2, h / 2].map((dy) => [dx, dy]));
  for (const degrees of ANGLES) {
    const a = (degrees * Math.PI) / 180;
    const exit = rayExit(cell, Math.cos(a), Math.sin(a));
    if (exit <= rhoCore) continue;
    const x = (Math.cos(a) * (rhoCore + exit)) / 2;
    const y = (Math.sin(a) * (rhoCore + exit)) / 2;
    const nearX = Math.max(x - w / 2, Math.min(0, x + w / 2));
    const nearY = Math.max(y - h / 2, Math.min(0, y + h / 2));
    if (Math.hypot(nearX, nearY) < rhoCore) continue;
    if (corners.every(([dx, dy]) => depth(cell, origin, x + dx, y + dy) >= 2)) return { x, y };
  }
  return null;
}

/**
 * A place for a w x h label inside the cell and outside the core disc. Returns its world centre and
 * width, with `truncate` set to that width when the text has to be shortened; null when none fits.
 */
export function placeLabel(cell, site, rhoCore, w, h) {
  for (const f of SHRINK) {
    const spot = freeSpot(cell, rhoCore, w * f, h);
    if (spot) {
      const truncate = f < 1 ? w * f : null;
      return { x: site.x + spot.x, y: site.y + spot.y, w: w * f, truncate };
    }
  }
  return null;
}

/** The point of the cell farthest from its outline (world), by best-first square subdivision. */
export function pole(cell, site, precision = 1) {
  const origin = { x: 0, y: 0 };
  const square = (x, y, half) => {
    const d = depth(cell, origin, x, y);
    return { x, y, half, d, max: d + half * Math.SQRT2 };
  };
  const x0 = (cell.bbox.x0 + cell.bbox.x1) / 2 - site.x;
  const y0 = (cell.bbox.y0 + cell.bbox.y1) / 2 - site.y;
  const half = Math.max(cell.bbox.x1 - cell.bbox.x0, cell.bbox.y1 - cell.bbox.y0) / 2;
  const queue = [square(x0, y0, half)];
  let best = queue[0];
  while (queue.length) {
    let top = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i].max > queue[top].max) top = i;
    const next = queue[top];
    queue[top] = queue[queue.length - 1];
    queue.pop();
    if (next.d > best.d) best = next;
    if (next.max - best.d <= precision) continue;
    const h = next.half / 2;
    for (const sx of [-h, h]) {
      for (const sy of [-h, h]) queue.push(square(next.x + sx, next.y + sy, h));
    }
  }
  return { x: site.x + best.x, y: site.y + best.y };
}

/** Whether p is inside the disc a site's own group takes, with `pad` to spare. */
export function inCore(p, site, pad = CELL.PAD) {
  return Math.hypot(p.x - site.x, p.y - site.y) <= Math.sqrt(Math.max(site.w, 0)) + pad;
}
