import assert from 'node:assert/strict';
import { test } from 'node:test';

import { register } from '../../src/orberad_graph_cells/static/index.js';
import { createCells } from '../../src/orberad_graph_cells/static/layer.js';

// just the parts of a document that the layer uses
function fakeDocument() {
  const element = (tag) => {
    const attrs = new Map();
    const styles = new Map();
    const el = {
      tag,
      children: [],
      parent: null,
      textContent: '',
      ownerDocument: doc,
      style: { setProperty: (name, value) => styles.set(name, value), values: styles },
      setAttribute: (name, value) => attrs.set(name, String(value)),
      getAttribute: (name) => attrs.get(name) ?? null,
      removeAttribute: (name) => attrs.delete(name),
      append: (...kids) => {
        for (const kid of kids) {
          kid.remove();
          kid.parent = el;
          el.children.push(kid);
        }
      },
      remove: () => {
        el.parent?.children.splice(el.parent.children.indexOf(el), 1);
        el.parent = null;
      },
    };
    return el;
  };
  const doc = { createElement: element, createElementNS: (_ns, tag) => element(tag) };
  return doc;
}

const all = (el) => [el, ...el.children.flatMap(all)];
const byClass = (root, name) =>
  all(root).filter((el) => (el.getAttribute('class') ?? '').split(' ').includes(name));

const circle = (id, x, y, r, extra = {}) => [
  id,
  { id, name: id, x, y, r, count: 2, empty: false, folded: false, ...extra },
];

function fakeCtx() {
  const doc = fakeDocument();
  const seen = { claims: [], paints: 0 };
  const ctx = {
    g: doc.createElementNS('', 'g'),
    el: doc.createElement('div'),
    model: { circles: new Map([circle('a', 0, 0, 80), circle('b', 250, 0, 80)]) },
    camera: { x: 0, y: 0, k: 1 },
    phone: false,
    reduced: true,
    now: 1000,
    drag: null,
    claimGroups: (on) => seen.claims.push(on),
    paint: () => seen.paints++,
  };
  return { ctx, seen };
}

function fakeSdk({ seams = true, values = {} } = {}) {
  const contributed = [];
  const toasts = [];
  const listeners = new Set();
  let kept = { ...values };
  const settings = {
    get: () => ({ ...kept }),
    set: (_owner, next) => {
      kept = { ...kept, ...next };
      for (const fn of [...listeners]) fn({ ...kept });
    },
    subscribe: (_owner, fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const sdk = {
    points: {
      items: (name) => {
        if (!seams) throw new Error(`no extension point ${name}`);
        return [];
      },
      contribute: (point, item) => contributed.push([point, item]),
    },
    services: { require: () => settings },
    ui: { toast: (text) => toasts.push(text) },
  };
  const item = (point) => contributed.find(([name]) => name === point)?.[1];
  return { sdk, contributed, item, toasts, listeners, settings };
}

const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(check());
};

test('contributes a layer, a graph control and a command', () => {
  const { sdk, contributed, item } = fakeSdk();
  register(sdk);
  assert.deepEqual(
    contributed.map(([point]) => point),
    ['core.graph_layers', 'core.graph_controls', 'core.commands'],
  );
  const layer = item('core.graph_layers');
  assert.deepEqual([layer.id, layer.z], ['graph-cells', 12]);
  for (const name of ['mount', 'frame', 'destroy', 'hit', 'shape']) {
    assert.equal(typeof layer[name], 'function', name);
  }
  const control = item('core.graph_controls');
  assert.deepEqual([control.id, control.label, control.order], ['graph-cells.view', 'Cells', 50]);
  assert.match(control.icon.url, /\/static\/cells\.svg$/);
  const command = item('core.commands');
  assert.deepEqual(
    [command.id, command.keys, command.scope, command.palette],
    ['graph-cells.toggle', ['g c'], 'global', 'cells'],
  );
});

test('a base without the graph seams gets nothing but one warning', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { sdk, contributed } = fakeSdk({ seams: false });
  register(sdk);
  assert.equal(contributed.length, 0);
  assert.equal(warn.mock.callCount(), 1);
});

test('the switch flips the setting, and says so when no graph is on screen', () => {
  const { sdk, item, toasts, settings } = fakeSdk();
  register(sdk);
  const control = item('core.graph_controls');
  assert.equal(control.pressed(), false);
  control.run();
  assert.equal(settings.get().view, 'cells');
  assert.equal(control.pressed(), true);
  item('core.commands').run();
  assert.deepEqual(toasts, ['Graph: cells', 'Graph: circles']);
});

test('a graph without the needed ctx members leaves the layer inert', (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { sdk, item } = fakeSdk({ values: { view: 'cells' } });
  register(sdk);
  const layer = item('core.graph_layers');
  const { ctx } = fakeCtx();
  delete ctx.claimGroups;
  layer.mount(ctx);
  layer.mount({ ...fakeCtx().ctx, el: null });
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(layer.hit(ctx, 0, 0, { purpose: 'menu' }), null);
  assert.equal(layer.shape(ctx, 'a'), null);
});

test('a graph draws cells while the setting says so, and stops listening when it ends', async () => {
  const { sdk, item, listeners, settings } = fakeSdk();
  register(sdk);
  const layer = item('core.graph_layers');
  const { ctx, seen } = fakeCtx();
  layer.mount(ctx);
  layer.frame(ctx);
  assert.deepEqual(seen.claims, []);
  assert.equal(layer.shape(ctx, 'a'), null);
  settings.set('graph-cells', { view: 'cells' });
  await until(() => seen.claims.length === 1);
  layer.frame(ctx);
  assert.equal(byClass(ctx.g, 'cell').length, 2);
  settings.set('graph-cells', { view: 'circles' });
  assert.deepEqual(seen.claims, [true, false]);
  assert.equal(ctx.g.children.length, 0);
  settings.set('graph-cells', { view: 'cells' });
  layer.destroy(ctx);
  assert.equal(listeners.size, 0);
  assert.equal(ctx.el.children.length, 0);
  assert.equal(seen.claims.at(-1), false);
});

function drawn(setup = () => {}) {
  const { ctx, seen } = fakeCtx();
  setup(ctx);
  const cells = createCells(ctx, fakeSdk().sdk);
  cells.on(true);
  cells.frame(ctx);
  return { ctx, seen, cells };
}

test('turned on, every group gets a cell, a name and a label for screen readers', () => {
  const { ctx, seen } = drawn();
  assert.deepEqual(seen.claims, [true]);
  assert.equal(ctx.g.getAttribute('data-view'), 'cells');
  assert.equal(ctx.g.getAttribute('data-gutter'), '8');
  const [a, b] = byClass(ctx.g, 'cell');
  assert.equal(a.getAttribute('data-gid'), 'a');
  assert.equal(a.getAttribute('data-nb'), 'b');
  assert.equal(a.getAttribute('transform'), 'translate(0 0)');
  assert.equal(a.getAttribute('aria-label'), 'Group a, 2 agents, neighbours: b');
  assert.equal(b.style.values.get('--g'), 'var(--muted)');
  assert.deepEqual(
    byClass(ctx.g, 'cell-name').map((el) => el.textContent),
    ['a', 'b'],
  );
});

test('the box of a group is that of its cell', () => {
  const { ctx, cells } = drawn();
  const box = cells.shape(ctx, 'a');
  assert.ok(box.w > 160 && box.h > 160);
  assert.ok(box.x < 0, 'the neighbour takes room on the right only');
  assert.equal(cells.shape(ctx, 'none'), null);
});

test('the pointer gets an answer for each purpose', () => {
  const { ctx, cells } = drawn();
  const ask = (purpose, x, y) => cells.hit(ctx, x, y, { purpose });
  assert.deepEqual(ask('drop', -100, 0), { kind: 'group', id: 'a' });
  assert.deepEqual(ask('drop', 0, 600), { kind: 'empty' });
  assert.deepEqual(ask('press', -122, 0), { kind: 'group', id: 'a' });
  assert.deepEqual(ask('press', -60, 0), { kind: 'empty' });
  assert.deepEqual(ask('menu', -60, 0), { kind: 'group', id: 'a' });
  assert.equal(ask('menu', 0, 600), null);
  assert.equal(cells.hit(ctx, 0, 0), null);
});

test('a drag opens the gutters, and a new group gets a ghost until it is over', () => {
  const { ctx, cells } = drawn();
  ctx.drag = { kind: 'agent', ids: ['x'], gid: 'a', target: null, op: 'new-group' };
  ctx.drag.ghost = { x: 125, y: 180, r: 56 };
  cells.frame(ctx);
  assert.equal(ctx.g.getAttribute('data-gutter'), '24');
  const [ghost] = byClass(ctx.g, 'cell-ghost');
  assert.equal(ghost.getAttribute('data-testid'), 'ghost-cell');
  assert.equal(all(ghost).at(-1).textContent, '＋ New group');
  assert.equal(ctx.el.children[0].textContent, 'Release to create a new group');
  ctx.drag = null;
  cells.frame(ctx);
  assert.equal(byClass(ctx.g, 'cell-ghost').length, 0);
  assert.equal(ctx.g.getAttribute('data-gutter'), '8');
});

test('the group a drop would hit is marked, unless the drop only moves a place', () => {
  const { ctx, cells } = drawn();
  const marked = () => byClass(ctx.g, 'drop').map((el) => el.getAttribute('data-gid'));
  ctx.drag = {
    kind: 'agent',
    gid: 'a',
    ghost: null,
    op: 'set',
    target: { kind: 'group', id: 'b' },
  };
  cells.frame(ctx);
  assert.deepEqual(marked(), ['b']);
  ctx.drag = { ...ctx.drag, op: 'keep' };
  cells.frame(ctx);
  assert.deepEqual(marked(), []);
});

test('the group that a double tap armed is marked until it is not', () => {
  const { ctx, cells } = drawn();
  const marked = () => byClass(ctx.g, 'armed').map((el) => el.getAttribute('data-gid'));
  ctx.armed = { kind: 'group', id: 'b' };
  cells.frame(ctx);
  assert.deepEqual(marked(), ['b']);
  ctx.armed = { kind: 'project', id: 'b' };
  cells.frame(ctx);
  assert.deepEqual(marked(), []);
});

test('the picture of a dragged group is its cell and its name', () => {
  const { ctx, cells } = drawn();
  const [cell, name, ...rest] = cells.picture(ctx, 'b');
  assert.equal(cell.getAttribute('data-gid'), 'b');
  assert.equal(name.getAttribute('data-name'), 'b');
  assert.deepEqual(rest, []);
  assert.deepEqual(cells.picture(ctx, 'gone'), []);
  cells.on(false);
  assert.deepEqual(cells.picture(ctx, 'b'), []);
});

test('with motion, frames are asked for until the gutters have opened', () => {
  const { ctx, seen, cells } = drawn((c) => (c.reduced = false));
  const before = seen.paints;
  ctx.drag = { kind: 'group', gid: 'a', ghost: null, target: null, op: null };
  cells.frame(ctx);
  assert.ok(seen.paints > before);
  assert.ok(Number(ctx.g.getAttribute('data-gutter')) < 24);
  for (let i = 0; i < 40; i++) {
    ctx.now += 16;
    cells.frame(ctx);
  }
  const settled = seen.paints;
  cells.frame(ctx);
  assert.equal(seen.paints, settled);
  assert.equal(ctx.g.getAttribute('data-gutter'), '24');
});

test('groups that are gone lose their cell and name', () => {
  const { ctx, cells } = drawn();
  ctx.model = { circles: new Map([circle('b', 250, 0, 80)]) };
  cells.frame(ctx);
  assert.deepEqual(
    byClass(ctx.g, 'cell').map((el) => el.getAttribute('data-gid')),
    ['b'],
  );
  assert.equal(byClass(ctx.g, 'cell-name').length, 1);
});

test('a pan or a zoom leaves the cells alone, and a zoom only places the names again', () => {
  const { ctx, seen, cells } = drawn();
  const [cell] = byClass(ctx.g, 'cell');
  const [name] = byClass(ctx.g, 'cell-name');
  cell.removeAttribute('aria-label'); // written again only when the cells are drawn again
  name.removeAttribute('y'); // written again only when the names are
  const before = seen.paints;
  ctx.camera = { x: 40, y: -10, k: 1 };
  cells.frame(ctx);
  assert.equal(cell.getAttribute('aria-label'), null);
  assert.equal(name.getAttribute('y'), null);
  ctx.camera = { x: 40, y: -10, k: 0.5 };
  cells.frame(ctx);
  assert.equal(cell.getAttribute('aria-label'), null);
  assert.notEqual(name.getAttribute('y'), null);
  assert.equal(seen.paints, before);
});
