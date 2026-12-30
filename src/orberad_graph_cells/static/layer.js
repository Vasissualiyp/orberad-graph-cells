// The cells of one graph: how they move while something is dragged and what the layer answers when
// the pointer asks. The geometry is in geometry.js, the motion and the pointer answers are in
// motion.js, the elements in draw.js.

import { CELL, powerCells } from './geometry.js';
import { build, clear, drawCells, drawGhost, drawNames, say } from './draw.js';
import {
  dropAnswer,
  easeGutter,
  ghostSite,
  menuAnswer,
  placeNames,
  pressAnswer,
  springStep,
} from './motion.js';

const FRAME_MS = 16;
const LONGEST_MS = 64; // a late frame must not make an animation jump
const WRITES_PLACES = /^(keep|layout|project-layout)$/; // drops that move no one to another group
const OPENED = 'Release to create a new group';

const fresh = () => ({
  result: null,
  from: null, // what the cells were computed from, as text
  drawn: null, // the result, looks and marks the elements show
  names: new Map(),
  placed: null, // the result, looks and scale the names were placed for
  gutter: CELL.G0,
  spring: { e: 0, v: 0 },
  ghost: null, // where the ghost is, kept while it shrinks away
  wanted: false,
  last: null, // time of the frame before, while something moves
});

// The cells of the circles as they are now, the ghost's among them. Nothing is computed while the
// circles, the gutter and the ghost stay as they were, as on a pan or a zoom; else only what moved.
function compute(state, ctx) {
  const circles = [...ctx.model.circles.values()];
  const { ghost, spring, gutter } = state;
  const at = ghost && spring.e > 0 ? `${ghost.x} ${ghost.y} ${ghost.r} ${spring.e}` : '';
  const from = `${gutter} ${at} ${circles.map((o) => `${o.id} ${o.x} ${o.y} ${o.r}`).join()}`;
  if (from === state.from) return state.result;
  const sites = circles.map((o) => ({ id: o.id, x: o.x, y: o.y, w: o.r * o.r, R: o.r + CELL.M }));
  if (at) sites.push(ghostSite(spring.e, ghost, circles, gutter));
  state.from = from;
  state.result = powerCells(sites, { gutter }, state.result);
  return state.result;
}

// one step of the gutter and of the ghost; answers whether either is still on the way
function move(state, ctx, dt) {
  const { drag } = ctx;
  if (drag?.ghost) state.ghost = { x: drag.ghost.x, y: drag.ghost.y, r: drag.ghost.r };
  const at = state.ghost;
  // a group that has appeared where the ghost was takes its place
  const covered =
    at && [...ctx.model.circles.values()].some((o) => Math.hypot(o.x - at.x, o.y - at.y) < at.r);
  const open = Boolean(drag?.ghost) && !covered;
  if (open !== state.wanted) say(state.dom.live, open ? OPENED : '');
  state.wanted = open;
  const next = springStep(state.spring, open ? 1 : 0, dt, ctx.reduced);
  state.spring = { e: next.e, v: next.v };
  if (next.done && !open) state.ghost = null;
  const want = drag ? CELL.G1 : CELL.G0;
  state.gutter = easeGutter(state.gutter, want, dt, ctx.reduced);
  return !next.done || state.gutter !== want;
}

// what of a circle shows in its cell without moving it
const looks = (circles) =>
  circles
    .map((o) => [o.name, o.count, o.folded, o.empty, o.dim, o.temp, o.colour].join(' '))
    .join();

// the nodes and projects, which a name keeps off where it lies inside a circle
const thingsOf = (model) => [...(model.nodes?.values() ?? []), ...(model.projects?.values() ?? [])];

const places = (things) =>
  things.map((t) => `${t.gid} ${Math.round(t.x)} ${Math.round(t.y)}`).join();

const changed = (before, now) => !before || now.some((value, i) => value !== before[i]);

// Makes the elements match, as far as anything they show has changed: a pan changes nothing, a
// zoom only where the names go (they keep their size on the screen).
function draw(state, ctx) {
  const { drag, model } = ctx;
  const moves = drag && !WRITES_PLACES.test(drag.op ?? '');
  const hot = moves && drag.target?.kind === 'group' ? drag.target.id : null;
  const held = drag?.kind === 'group' ? drag.gid : null;
  const look = looks([...model.circles.values()]);
  const armed = ctx.armed?.kind === 'group' ? ctx.armed.id : null;
  const cells = [state.result, look, hot, held, armed];
  const redraw = changed(state.drawn, cells);
  if (redraw) {
    drawCells(state.dom, model.circles, state.result, { hot, held, armed });
    drawGhost(state.dom, state.result, state.spring.e, state.ghost?.r ?? 0);
    state.drawn = cells;
  }
  const { k } = ctx.camera;
  const things = thingsOf(model);
  const names = [state.result, look, k, places(things), hot, held];
  if (changed(state.placed, names)) {
    if (changed(state.placed?.slice(0, 4), names.slice(0, 4))) {
      state.names = placeNames(state.result, [...model.circles.values()], k, things);
    }
    drawNames(state.dom, model.circles, state.names, [hot, held]);
    state.placed = names;
  }
  const gutter = String(Math.round(state.gutter * 2) / 2);
  if (ctx.g.getAttribute('data-gutter') !== gutter) ctx.g.setAttribute('data-gutter', gutter);
}

function frame(state, ctx) {
  const dt =
    state.last === null ? FRAME_MS : Math.min(Math.max(ctx.now - state.last, 0), LONGEST_MS);
  const moving = move(state, ctx, dt);
  state.last = moving ? ctx.now : null;
  compute(state, ctx);
  draw(state, ctx);
  if (moving) ctx.paint();
}

function answer(state, ctx, x, y, opts) {
  const result = state.result ?? compute(state, ctx);
  const p = { x, y };
  const { k } = ctx.camera;
  const { gutter } = result;
  switch (opts?.purpose) {
    case 'drop': {
      const exclude = opts.exclude ?? null;
      const how = { exclude, ghost: ctx.drag?.ghost, k, phone: ctx.phone, gutter };
      return dropAnswer(p, result, how);
    }
    case 'press':
      return pressAnswer(p, result, { k, gutter, nameBoxes: state.names });
    case 'menu':
      return menuAnswer(p, result);
    default:
      return null;
  }
}

function boxOf(state, ctx, gid) {
  const cell = compute(state, ctx).cells.get(gid);
  if (!cell) return null;
  const { x0, y0, x1, y1 } = cell.bbox;
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}

// what a dragged group's cell adds to the picture under the pointer, which the base copies
function pictureOf(state, gid) {
  return [state.dom.items.get(gid)?.g, state.dom.labels.get(gid)].filter(Boolean);
}

/** The cells of one graph. `ctx` is the object the base passes to the layer. */
export function createCells(ctx, _sdk) {
  let state = null; // null while the groups are drawn as circles

  function on(value) {
    if (value === Boolean(state)) return;
    ctx.claimGroups(value);
    if (value) state = { ...fresh(), dom: build(ctx) };
    else {
      clear(ctx, state.dom);
      state = null;
    }
    ctx.paint();
  }

  return {
    on,
    frame: (c) => void (state && frame(state, c)),
    hit: (c, x, y, opts) => (state ? answer(state, c, x, y, opts) : null),
    shape: (c, gid) => (state ? boxOf(state, c, gid) : null),
    picture: (_c, gid) => (state ? pictureOf(state, gid) : []),
    destroy: () => on(false),
  };
}
