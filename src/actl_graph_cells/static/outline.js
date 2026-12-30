// The outline of a cell as it is drawn. The part that comes from the cell's bound is a true arc of
// that circle, not the polygon around it that the geometry clips and hits.

import { CELL } from './geometry.js';

const TURN = 2 * Math.PI;

const text = ([x, y]) => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const angleOf = ([x, y]) => Math.atan2(y, x);
const onCircle = (R, angle) => [R * Math.cos(angle), R * Math.sin(angle)];

/** Where the way from `a` to `b` first comes within R of the site; null when it never does. */
function enter(a, b, R) {
  if (Math.hypot(...a) <= R) return a;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const A = dx * dx + dy * dy;
  const B = a[0] * dx + a[1] * dy;
  const under = B * B - A * (a[0] * a[0] + a[1] * a[1] - R * R);
  if (under <= 0) return null;
  const t = (-B - Math.sqrt(under)) / A;
  return t >= 0 && t <= 1 ? [a[0] + t * dx, a[1] + t * dy] : null;
}

// The straight sides that reach into the bound circle, in order: {i, from, to} with the ends cut
// back to the circle where an arc goes on from them.
function straights({ xs, ys, lab, R }) {
  const n = xs.length;
  const at = (i) => [xs[i % n], ys[i % n]];
  const sides = [];
  for (let i = 0; i < n; i++) {
    if (lab[i] < 0) continue;
    const from = enter(at(i), at(i + 1), R);
    const to = from && enter(at(i + 1), at(i), R);
    if (to) sides.push({ i, from, to, a: at(i), b: at(i + 1) });
  }
  for (const [k, side] of sides.entries()) {
    const before = sides[(k + sides.length - 1) % sides.length];
    const after = sides[(k + 1) % sides.length];
    if ((before.i + 1) % n === side.i) side.from = side.a;
    if ((side.i + 1) % n === after.i) side.to = side.b;
  }
  return sides;
}

// The boundary as pieces that follow each other: straight ones and arcs of the bound circle.
function pieces(cell) {
  const sides = straights(cell);
  const n = cell.xs.length;
  return sides.flatMap((side, k) => {
    const next = sides[(k + 1) % sides.length];
    const line = { from: side.from, to: side.to, length: distance(side.from, side.to) };
    if ((side.i + 1) % n === next.i) return [line];
    const start = angleOf(side.to);
    const span = (angleOf(next.from) - start + TURN) % TURN;
    return [line, { from: side.to, to: next.from, start, span, length: span * cell.R }];
  });
}

// The point `t` along a piece from its start.
const along = (piece, t, R) => {
  if (piece.span !== undefined) return onCircle(R, piece.start + t / R);
  const f = piece.length ? t / piece.length : 0;
  const { from, to } = piece;
  return [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f];
};

const circle = (R) => {
  const half = (x) => `A${text([R, R])} 0 0 1 ${text([x, 0])}`;
  return `M${text([R, 0])}${half(-R)}${half(R)}Z`;
};

/** SVG path of the cell in local coordinates, each corner rounded by at most half a side. */
export function cellPath(cell, rad = CELL.ROUND) {
  const { R } = cell;
  const all = pieces(cell);
  if (!all.length) return circle(R);
  const cut = (piece) => Math.min(rad, piece.length / 2);
  let d = `M${text(along(all[0], cut(all[0]), R))}`;
  for (const [k, piece] of all.entries()) {
    const next = all[(k + 1) % all.length];
    const end = text(along(piece, piece.length - cut(piece), R));
    if (piece.span === undefined) d += `L${end}`;
    else {
      const large = piece.span - (2 * cut(piece)) / R > Math.PI ? 1 : 0;
      d += `A${text([R, R])} 0 ${large} 1 ${end}`;
    }
    d += `Q${text(piece.to)} ${text(along(next, cut(next), R))}`;
  }
  return `${d}Z`;
}
