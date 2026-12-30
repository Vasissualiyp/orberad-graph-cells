import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CELL, GHOST, powerCells } from '../../src/orberad_graph_cells/static/geometry.js';
import * as m from '../../src/orberad_graph_cells/static/motion.js';

const site = (id, x, y, r) => ({ id, x, y, w: r * r, R: r + CELL.M });
const pair = () => powerCells([site('a', 0, 0, 30), site('b', 100, 0, 30)]);
const circle = (id, extra = {}) => ({
  id,
  name: id,
  r: 60,
  count: 2,
  folded: false,
  empty: false,
  ...extra,
});

test('the gutter eases to its new width, or jumps', () => {
  let gutter = CELL.G0;
  for (let t = 0; t < 300; t += 16) gutter = m.easeGutter(gutter, CELL.G1, 16, false);
  assert.ok(Math.abs(gutter - CELL.G1) < 0.5);
  assert.equal(m.easeGutter(23.99, 24, 16, false), 24);
  assert.equal(m.easeGutter(8, 24, 16, true), 24);
});

test('the spring settles both ways without overshooting', () => {
  for (const target of [1, 0]) {
    let state = { e: 1 - target, v: 0 };
    let t = 0;
    for (; t < 1000 && !state.done; t += 16) {
      state = m.springStep(state, target, 16, false);
      assert.ok(state.e <= 1.02 && state.e >= -0.02);
    }
    assert.ok(state.done && state.e === target && t <= 400, `${target}: ${t}`);
  }
  assert.deepEqual(m.springStep({ e: 0, v: 0 }, 1, 16, true), { e: 1, v: 0, done: true });
});

const at = { k: 1, phone: false, gutter: 8, exclude: null, ghost: null };
const drop = (x, y, result = pair(), extra = {}) =>
  m.dropAnswer({ x, y }, result, { ...at, ...extra });
const A = { kind: 'group', id: 'a' };
const EMPTY = { kind: 'empty' };

test('a drop on a circle, deep in a cell, on a border and in the sea', () => {
  assert.deepEqual(drop(35, 0), A);
  assert.deepEqual(drop(-60, 0), A);
  assert.deepEqual(drop(40, 40), EMPTY, 'within the tolerance of the border');
  assert.deepEqual(drop(50, 0), EMPTY, 'gutter');
  assert.deepEqual(drop(0, 400), EMPTY, 'sea');
  assert.deepEqual(drop(0, 0, pair(), { exclude: 'a' }), EMPTY);
  assert.deepEqual(drop(-60, 0, pair(), { exclude: 'a' }), EMPTY);
});

test('fingers need to go deeper', () => {
  assert.deepEqual(drop(-65, 0), A);
  assert.deepEqual(drop(-65, 0, pair(), { phone: true }), EMPTY);
});

test('the ghost stays until the pointer is well inside another cell', () => {
  const ghost = { x: 0, y: 130, r: 30 };
  const result = powerCells([site('a', 0, 0, 30), site(GHOST, ghost.x, ghost.y, ghost.r)]);
  assert.deepEqual(drop(0, 130, result, { ghost }), EMPTY);
  assert.deepEqual(drop(0, 49, result, { ghost }), EMPTY, 'shallow');
  assert.deepEqual(drop(0, 49, result), A, 'the same point without a ghost');
  assert.deepEqual(drop(0, 40, result, { ghost }), A, 'deep');
  assert.deepEqual(drop(0, 20, result, { ghost }), A, 'on the circle');
});

test('a press takes the rim or the name, never the middle', () => {
  const press = (x, y, nameBoxes = new Map()) =>
    m.pressAnswer({ x, y }, pair(), { k: 1, gutter: 8, nameBoxes });
  assert.deepEqual(press(-72, 0), A);
  assert.deepEqual(press(-35, 0), EMPTY);
  assert.deepEqual(press(0, 300), EMPTY);
  const box = { x: 0, y: -40, w: 40, h: 16 };
  assert.deepEqual(press(10, -40, new Map([['a', box]])), A);
  assert.deepEqual(press(10, -40, new Map([['a', { ...box, tucked: true }]])), EMPTY);
});

test('a menu opens anywhere in a cell', () => {
  assert.deepEqual(m.menuAnswer({ x: 0, y: 0 }, pair()), A);
  assert.equal(m.menuAnswer({ x: 50, y: 0 }, pair()), null);
});

test('names say when a group is folded or empty', () => {
  assert.equal(m.nameText(circle('demo')), 'demo');
  assert.equal(m.nameText(circle('demo', { folded: true })), 'demo · 2');
  assert.equal(m.nameText(circle('demo', { empty: true, count: 0 })), 'demo · empty');
});

test('names sit in their cells without covering each other, bigger groups first', () => {
  const result = powerCells([site('a', 0, 0, 60), site('b', 160, 0, 40), site('e', 0, 250, 30)]);
  const circles = [circle('b', { r: 40 }), circle('a'), circle('e', { r: 30, empty: true })];
  const names = m.placeNames(result, circles, 1);
  assert.deepEqual([...names.keys()], ['a', 'b', 'e']);
  const shown = [...names.values()].filter((n) => !n.tucked);
  assert.equal(shown.length, 3);
  for (const [i, a] of shown.entries()) {
    for (const b of shown.slice(i + 1)) {
      assert.ok(Math.abs(a.x - b.x) * 2 >= a.w + b.w || Math.abs(a.y - b.y) * 2 >= a.h + b.h);
    }
  }
});

test('a long name is cut, and tucked away when nothing fits', () => {
  // another cell lies right above, so the name cannot stand there
  const result = powerCells([site('a', 0, 0, 60), site('b', 0, -130, 60)]);
  const long = circle('a', { name: 'a very long group name that goes on and on and on' });
  const cut = m.placeNames(result, [long], 1).get('a');
  assert.ok(!cut.tucked && cut.text.endsWith('…') && cut.text.length >= 6);
  const far = m.placeNames(result, [long], 0.05).get('a');
  assert.ok(far.tucked && Number.isFinite(far.x) && far.text === long.name);
});

test('a cell is read out with its neighbours', () => {
  const names = new Map([
    ['a', 'demo'],
    ['b', 'notes'],
  ]);
  const cell = pair().cells.get('a');
  assert.equal(
    m.ariaLabel(circle('a', { name: 'demo', count: 1 }), cell, names),
    'Group demo, 1 agent, neighbours: notes',
  );
  assert.equal(m.ariaLabel(circle('a'), { nb: [] }, names), 'Group a, 2 agents');
});

test('a ghost that has only just appeared takes nothing from its neighbours', () => {
  const circles = [
    { id: 'a', x: 0, y: 0, r: 56 },
    { id: 'b', x: 500, y: 0, r: 300 },
  ];
  const sites = circles.map((c) => ({ id: c.id, x: c.x, y: c.y, w: c.r * c.r, R: c.r + CELL.M }));
  const alone = powerCells(sites);
  const spot = { x: 0, y: 136, r: 56 };
  const areas = [0.001, 0.25, 0.5, 0.75, 1].map((e) => {
    const result = powerCells([...sites, m.ghostSite(e, spot, circles, CELL.G0)]);
    return ['a', 'b'].map((id) => result.cells.get(id).area);
  });
  for (const [i, id] of ['a', 'b'].entries()) {
    assert.ok(Math.abs(areas[0][i] - alone.cells.get(id).area) < 1e-6, id);
  }
  for (let i = 1; i < areas.length; i++) assert.ok(areas[i][0] <= areas[i - 1][0]);
  assert.ok(areas.at(-1)[0] < areas[0][0] - 100, 'a full ghost makes its neighbour give way');
});

test('a full ghost weighs what a group of its size does, and a group in its place is ignored', () => {
  const ghost = { x: 10, y: 20, r: 56 };
  assert.equal(m.ghostSite(1, ghost, [], 8).w, 56 * 56);
  const taken = [{ id: 'new', x: 10, y: 20, r: 56 }];
  assert.equal(m.ghostSite(0, ghost, taken, 8).w, -56 * 56);
});

test('a name too wide for its cell stands whole above it, unless a cell is in the way', () => {
  const sites = [
    { id: 'a', x: 0, y: 0, w: 80 * 80, R: 128 },
    { id: 'b', x: 0, y: -400, w: 80 * 80, R: 128 },
  ];
  const circle = { id: 'a', name: 'a-rather-long-group-name', x: 0, y: 0, r: 80, count: 1 };
  const crowd = [{ gid: 'a', x: 0, y: 0, rad: 200 }]; // no free place inside
  const alone = m.placeNames(powerCells(sites.slice(0, 1)), [circle], 1, crowd).get('a');
  assert.equal(alone.text, circle.name);
  assert.equal(alone.tucked, false);
  assert.ok(alone.y < -128);
  const crowded = [sites[0], { ...sites[1], y: -170 }];
  const under = m.placeNames(powerCells(crowded), [circle], 1, crowd).get('a');
  assert.ok(under.y > -128, 'the neighbour above keeps its ground');
});

test('a name too wide for the room round its circle stands inside, clear of the agents', () => {
  const sites = [site('a', 0, 0, 80), site('b', 0, -215, 80)];
  const result = powerCells(sites);
  const long = circle('a', { name: 'a rather long name', r: 80 });
  const agent = { gid: 'a', x: 0, y: -20, rad: 14 };
  const box = m.placeNames(result, [long], 1, [agent]).get('a');
  assert.equal(box.text, long.name);
  assert.equal(box.tucked, false);
  assert.ok(Math.hypot(box.x, box.y) < 128, 'within the cell');
  const off = Math.abs(box.y - agent.y) * 2 >= box.h + 36 || Math.abs(box.x - agent.x) * 2 >= box.w;
  assert.ok(off, 'not on the agent');
});

test('a folded group keeps its name off the count in its middle', () => {
  // neighbours above and below leave room for the name only across the middle
  const result = powerCells([site('a', 0, 0, 56), site('b', 0, -144, 56), site('c', 0, 144, 56)]);
  const folded = circle('a', { name: 'docs', x: 0, y: 0, r: 56, folded: true, count: 4 });
  for (const k of [1, 0.5, 0.35]) {
    const box = m.placeNames(result, [folded], k).get('a');
    const onCount = Math.abs(box.x) * 2 < box.w + 26 && Math.abs(box.y) * 2 < box.h + 26;
    assert.ok(box.tucked || !onCount, `${k}: ${JSON.stringify(box)}`);
  }
});
