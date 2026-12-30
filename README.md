# orberad-graph-cells

<img src="docs/orberad.svg" align="right" width="72" alt="The logo of Orberad">

Draws the groups of the graph of [Orberad](https://github.com/Vasissualiyp/orberad) as a map of cells instead of circles:
every group gets the part of the plane around it.

<img src="docs/screenshots/cells.png" width="800" alt="The graph with Cells on: three groups as rounded cells that meet with narrow gutters">

## What it does

With **Cells** on, every group gets a cell: the part of the plane that is closer to it than to any
other group, reaching a little past its circle. Agents, projects and links stay where they are, so
each sits inside its group's cell, with a narrow gutter between neighbours and open space around.

- **Switching.** The "Cells" button among the graph controls (on a phone: More, then Graph), the
  keys `g c`, the word `cells` in the command palette, or the Settings page. The choice belongs to
  the device, every open graph follows it at once, and the camera does not move. Circles are the
  default.
- **Dragging.** While something is held the gutters open. Over a gutter or open space a dashed cell
  marked "＋ New group" grows where the new group would be, and its neighbours give way. Releasing
  there asks for the name; cancelling writes nothing.
- **Dropping.** A drop inside a cell, not only inside the circle, moves or merges into that group;
  right at a border (closer than 10 px, 16 px by finger) it makes a new group instead, so that a
  border does not flicker. Drops on an agent or a project do what they do without the plugin.
- **Pressing.** The name or the outline of a cell drags the group; a press elsewhere pans. A right
  click or long press on a cell opens the group's menu.
- **Names** sit in the free room of their cell, round the circle or where no agent stands. Only
  where a cell is too narrow for that does a name stand just above it, get shortened or hide; a
  hidden name shows while its group is dragged or is the drop target.
- **The held group.** While a group is dragged its cell keeps its place with a thicker dashed
  outline, and a copy of the cell goes with the pointer.

Screen readers hear each cell as a group with its number of agents and its neighbours. The list view
and the Move sheet remain the keyboard way to move agents. With reduced motion nothing eases or
fades.

## What you need

- [Orberad](https://github.com/Vasissualiyp/orberad) with plugin interface 1.13 or newer (below 2).
- No programs, services or Python packages. No other plugin.

## Install

1. [Install Orberad](https://github.com/Vasissualiyp/orberad#install).
2. Add the plugin:

   ```sh
   orberad plugin add https://github.com/Vasissualiyp/orberad-graph-cells
   ```

3. Restart the server and reload the page: `orberad web restart`.
4. See that it works: the graph controls have a **Cells** button.

### From a checkout

Name the folder in the config file in place of `orberad plugin add`, then restart the server:

```toml
[plugins]
paths = ["~/src/orberad-graph-cells"]
```

### Update, switch off, remove

```sh
orberad plugin update graph-cells      # for a plugin added from git
orberad plugin disable graph-cells     # `orberad plugin enable graph-cells` turns it on again
orberad plugin remove graph-cells      # keeps your settings; --purge deletes its stored data too
orberad web restart                    # after any of these
```

A checkout named in `[plugins] paths` is updated with `git pull` and removed by taking it out of the
file. More: [plugins in Orberad](https://github.com/Vasissualiyp/orberad/blob/main/docs/plugins.md).

## Use it

1. Open the graph and press **Cells** among the graph controls (on a phone: More, then Graph), or
   the keys `g c`.
2. Drag an agent. Over open space a dashed cell marked **＋ New group** grows; release there and
   give the group a name.

   <img src="docs/screenshots/drag-new-group.png" width="660" alt="An agent being dragged over open space: a dashed cell marked New group, and drop targets below">

3. On a phone:

   <img src="docs/screenshots/cells-phone.png" width="390" alt="The cells on a phone">

The pictures show made-up data.

## Settings

| Setting | Scope | Values | Default |
|---|---|---|---|
| `view` ("Graph map") | device | `circles`, `cells` | `circles` |

It is stored in the browser under `orberad.settings.graph-cells`.

## Privacy and security

The plugin has no server routes, no store and no background work, and sends nothing anywhere. It
draws group names, agent counts and colours as text and SVG; it shows no text written by an agent.
It writes nothing of its own: a drop goes through the base's rules and routes, which check the
owner's role. A viewer sees the cells and may switch the view on their own device, and cannot drag.

## Limits / not verified yet

- Tried in a test browser (Chromium) with made-up agents, the phone by an emulated touch screen.
  Not tried on a real phone, Firefox or Safari.

## For other plugins

- The layer (`graph-cells`, z 12) answers `shape` for groups while Cells is on, so anything placed
  through `ctx.groupBox` follows the cells.
- It claims the drawing of groups (`ctx.claimGroups`) while Cells is on. Another layer that claims
  them later replaces it, and the base warns in the console.
- It offers no service or extension point of its own.

## Development

In a clone, with Orberad and its development tools installed in the environment (no
`PYTHONPATH` is needed; the tests load the plugin from `src/` themselves):

```
python -m pytest
node --test tests/js/*.test.mjs
scripts/check fast
```

The browser tests need Playwright's Chromium; one of them starts a real server with agents of the
stand-in harness in a private tmux. To try the page by hand over the made-up fleet:

```
PYTHONPATH=src ORBERAD_CONTRIB=orberad_graph_cells:contributor orberad web serve --fixture
```

## Licence

AGPL-3.0-or-later, see [LICENSE](LICENSE).
