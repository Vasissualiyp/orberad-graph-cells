import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as g from '../../src/orberad_graph_cells/static/geometry.js';

const site = (id, x, y, r, extra = {}) => ({ id, x, y, w: r * r, R: r + g.CELL.M, ...extra });
const points = (result, id) => {
  const { x, y } = result.sites.get(id);
  const cell = result.cells.get(id);
  return Array.from(cell.xs, (v, i) => [v + x, cell.ys[i] + y]);
};

function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Discs that do not overlap.
function scatter(seed, count, side = 900) {
  const rnd = random(seed);
  const sites = [];
  for (let tries = 0; sites.length < count && tries < count * 200; tries++) {
    const s = site(`g${sites.length}`, rnd() * side, rnd() * side, 20 + rnd() * 50);
    const clear = sites.every(
      (o) => Math.hypot(o.x - s.x, o.y - s.y) >= Math.sqrt(o.w) + Math.sqrt(s.w) + 1,
    );
    if (clear) sites.push(s);
  }
  return sites;
}

// Separating axis: two convex polygons share no area.
function disjoint(a, b) {
  return [a, b].some((poly) =>
    poly.some(([x, y], i) => {
      const [u, v] = poly[(i + 1) % poly.length];
      const len = Math.hypot(u - x, v - y);
      if (len < 1e-6) return false;
      const side = (p) => ((v - y) * (p[0] - x) - (u - x) * (p[1] - y)) / len;
      const other = poly === a ? b : a;
      return other.every((p) => side(p) >= -1e-2);
    }),
  );
}

function convex(cell) {
  const n = cell.xs.length;
  for (let i = 0; i < n; i++) {
    const [j, k] = [(i + 1) % n, (i + 2) % n];
    const cross =
      (cell.xs[j] - cell.xs[i]) * (cell.ys[k] - cell.ys[j]) -
      (cell.ys[j] - cell.ys[i]) * (cell.xs[k] - cell.xs[j]);
    if (cross < -1e-6) return false;
  }
  return true;
}

test('no sites, and sites that are not finite are skipped', () => {
  assert.equal(g.powerCells([]).cells.size, 0);
  const r = g.powerCells([site('a', Number.NaN, 0, 20), site('b', 0, Infinity, 20)]);
  assert.equal(r.cells.size, 0);
  assert.equal(r.sites.size, 0);
});

test('one site is its bound disc', () => {
  const r = g.powerCells([site('a', 10, 20, 52)]);
  const cell = r.cells.get('a');
  assert.ok(Math.abs(cell.area / (Math.PI * 100 * 100) - 1) < 0.01);
  assert.ok(Math.abs(cell.ys[0]) < 1e-9 && cell.xs[0] >= 100);
  assert.deepEqual(cell.nb, []);
  assert.ok(Math.abs(cell.cx - 10) < 1e-6 && Math.abs(cell.cy - 20) < 1e-6);
});

test('two equal sites are split at the bisector, half a gutter each', () => {
  const r = g.powerCells([site('a', 0, 0, 30), site('b', 100, 0, 30)], { gutter: 8 });
  assert.ok(Math.abs(r.cells.get('a').bbox.x1 - 46) < 1e-9);
  assert.ok(Math.abs(r.cells.get('b').bbox.x0 - 54) < 1e-9);
  assert.deepEqual(r.cells.get('a').nb, ['b']);
  assert.deepEqual(r.cells.get('b').nb, ['a']);
});

test('unequal sites meet on the radical line', () => {
  const r = g.powerCells([site('a', 0, 0, 60), site('b', 200, 0, 20)], { gutter: 0 });
  const h = (200 * 200 + 3600 - 400) / 400;
  assert.ok(Math.abs(r.cells.get('a').bbox.x1 - h) < 1e-9);
});

test('the gutter never cuts into the own disc', () => {
  const r = g.powerCells([site('a', 0, 0, 50), site('b', 101, 0, 50)], { gutter: 24 });
  for (const id of ['a', 'b']) {
    assert.ok(g.depth(r.cells.get(id), r.sites.get(id), r.sites.get(id).x, 0) >= 50);
  }
  assert.ok(r.cells.get('a').bbox.x1 >= 50);
});

test('sites in a row give strips that only touch their neighbours', () => {
  const r = g.powerCells([0, 1, 2, 3].map((i) => site(`s${i}`, i * 90, 0, 30)));
  for (const cell of r.cells.values()) assert.ok(convex(cell));
  assert.deepEqual(r.cells.get('s0').nb, ['s1']);
  assert.deepEqual(r.cells.get('s2').nb, ['s1', 's3']);
});

test('coincident sites are told apart the same way in any order', () => {
  const sites = [site('a', 5, 5, 20), site('b', 5, 5, 20)];
  const one = g.powerCells(sites);
  assert.equal(one.cells.size, 2);
  assert.ok(one.cells.get('a').area > 100 && one.cells.get('b').area > 100);
  assert.deepEqual(g.powerCells([...sites].reverse()), one);
});

test('overlapping discs still share out the plane', () => {
  const r = g.powerCells([site('a', 0, 0, 60), site('b', 50, 0, 60), site('c', 20, 40, 40)]);
  const ids = [...r.cells.keys()];
  ids.forEach((a, i) =>
    ids.slice(i + 1).forEach((b) => assert.ok(disjoint(points(r, a), points(r, b)), `${a} ${b}`)),
  );
});

test('a dominated site with a negative weight has no cell', () => {
  const r = g.powerCells([site('a', 0, 0, 100), { id: 'z', x: 1, y: 0, w: -400, R: 10 }]);
  assert.equal(r.cells.has('z'), false);
  assert.notEqual(g.hitCell({ x: 1, y: 0 }, r).id, 'z');
  assert.ok([...r.cells.values()].every((c) => c.xs.every(Number.isFinite)));
});

test('the ghost weight grows from minus to plus rho squared', () => {
  assert.equal(g.ghostWeight(0, 10), -100);
  assert.equal(g.ghostWeight(1, 10), 100);
});

test('far-off coordinates stay finite', () => {
  const r = g.powerCells([site('a', 1e5, -1e5, 40), site('b', 1e5 + 90, -1e5, 40)]);
  for (const c of r.cells.values()) {
    assert.ok([c.area, c.cx, c.cy, ...c.xs, ...c.ys].every(Number.isFinite));
  }
});

test('clipping a square', () => {
  const xs = [0, 2, 2, 0];
  const ys = [0, 0, 2, 2];
  const lab = [1, 2, 3, 4];
  const cut = (nx, ny, c) => g.clipHalf(xs, ys, lab, nx, ny, c, 9);
  assert.deepEqual(cut(1, 0, 5), { xs, ys, lab });
  assert.deepEqual(cut(1, 0, -1), { xs: [], ys: [], lab: [] });
  assert.deepEqual(cut(1, 0, 2), { xs, ys, lab });
  assert.deepEqual(cut(1, 0, 0).xs, []);
  assert.deepEqual(cut(1, 0, 1), { xs: [0, 1, 1, 0], ys, lab: [1, 9, 3, 4] });
  const corner = cut(1, 1, 2);
  assert.deepEqual(corner, { xs: [0, 2, 0], ys: [0, 0, 2], lab: [1, 9, 4] });
});

test('any scatter gives disjoint convex cells round their discs', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const sites = scatter(seed, 2 + (seed % 9), 600);
    const r = g.powerCells(sites, { gutter: seed % 2 ? 8 : 24 });
    assert.equal(r.cells.size, sites.length);
    const ids = [...r.cells.keys()];
    for (const [i, id] of ids.entries()) {
      const cell = r.cells.get(id);
      const s = r.sites.get(id);
      assert.ok(convex(cell), `convex ${seed}`);
      assert.ok(g.depth(cell, s, s.x, s.y) >= Math.sqrt(s.w) - 1e-6, `disc ${seed}`);
      const reach = s.R / Math.cos(Math.PI / 32) + 1e-6;
      assert.ok(cell.xs.every((x, k) => Math.hypot(x, cell.ys[k]) <= reach));
      for (const other of cell.nb) assert.ok(r.cells.get(other).nb.includes(id));
      for (const other of ids.slice(i + 1)) {
        assert.ok(disjoint(points(r, id), points(r, other)), `disjoint ${seed}`);
      }
    }
  }
});

test('the order of the sites does not matter', () => {
  const sites = scatter(7, 12);
  assert.deepEqual(g.powerCells([...sites].reverse()), g.powerCells(sites));
});

test('an incremental run equals a full one', () => {
  const rnd = random(11);
  let sites = scatter(3, 30);
  let prev = g.powerCells(sites);
  for (let step = 0; step < 60; step++) {
    const gutter = step % 20 === 19 ? 24 : 8;
    const at = Math.floor(rnd() * sites.length);
    sites = [...sites];
    if (step % 4 === 0) sites[at] = { ...sites[at], x: sites[at].x + rnd() * 80 - 40 };
    if (step % 4 === 1) sites[at] = site(sites[at].id, sites[at].x, sites[at].y, 10 + rnd() * 80);
    if (step % 4 === 2) sites.splice(at, 1);
    if (step % 4 === 3) sites.push(site(`n${step}`, rnd() * 900, rnd() * 900, 30));
    prev = g.powerCells(sites, { gutter }, prev);
    const full = g.powerCells(sites, { gutter });
    assert.deepEqual(prev.cells, full.cells, `step ${step}`);
  }
});

test('nothing moved, nothing computed; a small drift keeps the old cell', () => {
  const sites = scatter(5, 10);
  const first = g.powerCells(sites);
  const same = g.powerCells(sites, {}, first);
  assert.equal(same.computed, 0);
  assert.equal(same.cells.get('g0'), first.cells.get('g0'));
  const drift = sites.map((s) => ({ ...s, x: s.x + 0.01 }));
  assert.equal(g.powerCells(drift, {}, first).computed, 0);
  assert.equal(g.powerCells(sites, { gutter: 9 }, first).computed, 10);
});

test('hits, outlines and exclusion', () => {
  const r = g.powerCells([site('a', 0, 0, 30), site('b', 100, 0, 30)]);
  assert.equal(g.hitCell({ x: 0, y: 0 }, r).id, 'a');
  assert.equal(g.hitCell({ x: 50, y: 0 }, r), null);
  assert.equal(g.hitCell({ x: 0, y: 500 }, r), null);
  assert.equal(g.hitCell({ x: 100, y: 0 }, r, { exclude: 'b' }), null);
  assert.equal(g.edgeHit({ x: 48, y: 0 }, r, 3), 'a');
  assert.equal(g.edgeHit({ x: 53, y: 0 }, r, 3), 'b');
  assert.equal(g.edgeHit({ x: 0, y: 0 }, r, 3), null);
  assert.ok(g.inCore({ x: 35, y: 0 }, r.sites.get('a')));
  assert.ok(!g.inCore({ x: 37, y: 0 }, r.sites.get('a')));
});

test('a label sits inside the outline and outside the core', () => {
  const r = g.powerCells([site('a', 40, 60, 60)]);
  const cell = r.cells.get('a');
  const s = r.sites.get('a');
  const at = g.placeLabel(cell, s, 54, 70, 16);
  assert.equal(at.truncate, null);
  assert.ok(at.y < 60);
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const [x, y] = [at.x + (sx * at.w) / 2, at.y + (sy * 16) / 2];
    assert.ok(g.depth(cell, s, x, y) >= 2);
    assert.ok(Math.hypot(x - 40, y - 60) >= 54);
  }
  const cut = g.placeLabel(cell, s, 54, 300, 16);
  assert.ok(cut.truncate < 300 && cut.w === cut.truncate);
  assert.equal(g.placeLabel(cell, s, 54, 70, 200), null);
});

test('the pole matches a grid search', () => {
  const r = g.powerCells([site('a', 0, 0, 40), site('b', 85, 10, 40), site('c', 20, 90, 40)]);
  const cell = r.cells.get('a');
  const s = r.sites.get('a');
  let best = -Infinity;
  for (let x = -100; x <= 100; x++) {
    for (let y = -100; y <= 100; y++) best = Math.max(best, g.depth(cell, s, x, y));
  }
  const at = g.pole(cell, s);
  assert.ok(g.depth(cell, s, at.x, at.y) >= best - 1);
});

function median(run) {
  const times = Array.from({ length: 5 }, () => {
    const from = performance.now();
    run();
    return performance.now() - from;
  });
  return times.sort((a, b) => a - b)[2];
}

test('fast enough for a busy graph', () => {
  const small = scatter(1, 25, 1500);
  const big = scatter(2, 200, 4000);
  assert.equal(big.length, 200);
  const prev = g.powerCells(big);
  const moved = big.map((s, i) => (i === 90 ? { ...s, x: s.x + 5 } : s));
  for (let i = 0; i < 30; i++) {
    g.powerCells(small);
    g.powerCells(moved, {}, g.powerCells(big)); // warm up
  }
  // one moved site of 200 costs only its neighbourhood: the work done, whatever the machine's load
  const { computed } = g.powerCells(moved, {}, prev);
  assert.ok(computed > 0 && computed < 40, `computed ${computed}`);
  assert.ok(median(() => g.powerCells(small)) < 3);
  assert.ok(median(() => g.powerCells(big)) < 25);
  assert.ok(median(() => g.powerCells(moved, {}, prev)) < 3);
});
