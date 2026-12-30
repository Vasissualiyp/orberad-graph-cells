// Entry of the browser code: the graph layer that draws the groups as cells, and the switch for it.
// The drawing (layer.js) is imported only when the cells are first turned on.

const OWNER = 'graph-cells';
const NO_SEAMS = `${OWNER}: this agentctl-core lacks the graph seams; the Cells view is off`;

// whether any of the graphs is where the person can see it
const onScreen = (graphs) =>
  [...graphs.values()].some(
    ({ ctx }) => ctx.el.checkVisibility?.({ visibilityProperty: true }) ?? true,
  );

let drawing = null; // the module of layer.js, once it has been asked for
let drawn = null; // and once it has arrived
const load = () => {
  drawing ??= import('./layer.js').then(
    (module) => (drawn = module),
    (error) => {
      drawing = null;
      throw error;
    },
  );
  return drawing;
};

function start(graph, sdk) {
  if (graph.dead) return;
  graph.cells ??= drawn.createCells(graph.ctx, sdk);
  graph.cells.on(true);
}

// Makes a graph's cells match the setting, loading the drawing the first time it is wanted. Once
// it is there this happens at once, so that a graph's first fit already sees the cells.
function apply(graph, want, sdk) {
  if (graph.cells) return graph.cells.on(want());
  if (!want()) return;
  if (drawn) return start(graph, sdk);
  load()
    .then(() => want() && start(graph, sdk))
    .catch((error) => console.warn(`${OWNER}: the Cells view could not be loaded`, error));
}

const able = (ctx) =>
  typeof ctx.claimGroups === 'function' &&
  typeof ctx.paint === 'function' &&
  'drag' in ctx &&
  Boolean(ctx.el);

/** The graph layer: one set of cells for each graph on the page. */
function createLayer(sdk, settings, want, graphs) {
  let warned = false;
  const cellsOf = (ctx) => graphs.get(ctx.g)?.cells;

  function mount(ctx) {
    if (!able(ctx)) {
      if (!warned) console.warn(NO_SEAMS);
      warned = true;
      return;
    }
    const graph = { ctx, cells: null, dead: false, stop: null };
    graphs.set(ctx.g, graph);
    graph.stop = settings().subscribe(OWNER, () => apply(graph, want, sdk));
    apply(graph, want, sdk);
  }

  function destroy(ctx) {
    const graph = graphs.get(ctx.g);
    if (!graph) return;
    graphs.delete(ctx.g);
    graph.dead = true;
    graph.stop();
    graph.cells?.destroy();
  }

  return {
    id: OWNER,
    z: 12, // above the base's circles (10), below its links (20)
    mount,
    frame: (ctx) => cellsOf(ctx)?.frame(ctx),
    destroy,
    hit: (ctx, x, y, opts) => cellsOf(ctx)?.hit(ctx, x, y, opts) ?? null,
    shape: (ctx, gid) => cellsOf(ctx)?.shape(ctx, gid) ?? null,
    picture: (ctx, gid) => cellsOf(ctx)?.picture(ctx, gid) ?? [],
  };
}

export function register(sdk) {
  try {
    sdk.points.items('core.graph_controls');
  } catch {
    console.warn(NO_SEAMS);
    return;
  }
  const settings = () => sdk.services.require('core.device_settings', '>=1,<2');
  const view = () => (settings().get(OWNER).view === 'cells' ? 'cells' : 'circles');
  const graphs = new Map(); // a layer's <g> -> what is known of that graph

  function toggle() {
    const next = view() === 'cells' ? 'circles' : 'cells';
    settings().set(OWNER, { view: next });
    if (!onScreen(graphs)) sdk.ui.toast(`Graph: ${next}`);
  }

  // fetched now when the cells are the chosen view, so that they are there when a graph is
  if (view() === 'cells') load().catch(() => {});
  const layer = createLayer(sdk, settings, () => view() === 'cells', graphs);
  sdk.points.contribute('core.graph_layers', layer);
  sdk.points.contribute('core.graph_controls', {
    id: `${OWNER}.view`,
    label: 'Cells',
    // a picture of its own: the base's `grid` is its Arrange button, which stands beside this one
    icon: { url: new URL('cells.svg', import.meta.url).href },
    order: 50,
    pressed: () => view() === 'cells',
    run: toggle,
  });
  sdk.points.contribute('core.commands', {
    id: `${OWNER}.toggle`,
    label: 'Circles or cells',
    keys: ['g c'],
    scope: 'global',
    palette: 'cells',
    group: 'Views',
    run: toggle,
  });
}
