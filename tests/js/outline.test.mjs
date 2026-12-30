import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CELL, powerCells } from '../../src/orberad_graph_cells/static/geometry.js';
import { cellPath } from '../../src/orberad_graph_cells/static/outline.js';

const site = (id, x, y, r) => ({ id, x, y, w: r * r, R: r + CELL.M });
const arcs = (d) => [...d.matchAll(/A([\d.]+) [\d.]+ 0 ([01]) 1 (-?[\d.]+) (-?[\d.]+)/g)];
const clean = (d) => {
  assert.match(d, /^M.*Z$/);
  assert.doesNotMatch(d, /NaN|Infinity|\.\d\d/);
};

test('a cell alone is a circle, not a polygon', () => {
  const d = cellPath(powerCells([site('a', 5, 9, 30)]).cells.get('a'));
  clean(d);
  assert.equal(d, 'M78 0A78 78 0 0 1 -78 0A78 78 0 0 1 78 0Z');
});

test('a shared border is straight, the rest is one arc with rounded corners', () => {
  const d = cellPath(powerCells([site('a', 0, 0, 30), site('b', 90, 17, 25)]).cells.get('a'));
  clean(d);
  assert.equal(arcs(d).length, 1);
  assert.equal(arcs(d)[0][2], '1', 'most of the way round');
  assert.equal(d.match(/L/g).length, 1);
  assert.equal(d.match(/Q/g).length, 2);
});

test('every outline of any scatter stays on or inside its bound circle', () => {
  let state = 7;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  for (let seed = 0; seed < 300; seed++) {
    const sites = Array.from({ length: 2 + (seed % 9) }, (_, i) =>
      site(`s${i}`, random() * 600, random() * 600, 20 + random() * 80),
    );
    for (const cell of powerCells(sites, { gutter: seed % 2 ? 8 : 24 }).cells.values()) {
      const d = cellPath(cell);
      clean(d);
      // every point a command names: of an arc only its end, its first numbers being the radius
      for (const [, name, rest] of d.matchAll(/([MLQA])([^MLQAZ]*)/g)) {
        const numbers = rest.trim().split(' ').map(Number);
        const points = name === 'A' ? numbers.slice(-2) : numbers;
        for (let i = 0; i < points.length; i += 2) {
          assert.ok(Math.hypot(points[i], points[i + 1]) <= cell.R * 1.005 + 0.1, `${seed}: ${d}`);
        }
      }
    }
  }
});
