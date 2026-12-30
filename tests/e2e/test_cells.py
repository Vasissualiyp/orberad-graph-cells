"""The groups as a map of cells, in a real browser over the fixture server."""

from __future__ import annotations

import os
import re
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("playwright.sync_api")

from agentctl_core.testing import browser
from agentctl_core.web.fixture import agent_refs
from playwright.sync_api import expect

from .conftest import App, get, until

REFS = agent_refs()
DOCS, DEMO = "g-docs", "g-demo-project"
SHOTS = os.environ.get("CELLS_SHOTS")  # a folder for screenshots to look at; none by default

# points along each cell's outline, as screen numbers
_OUTLINES = """() => Object.fromEntries(
  [...document.querySelectorAll('.graph-svg .cell[data-gid]')].map(cell => {
    const path = cell.querySelector('.cell-fill');
    const matrix = path.getScreenCTM();
    const whole = path.getTotalLength();
    const points = Array.from({length: 180}, (_, i) => {
      const at = path.getPointAtLength(whole * i / 180).matrixTransform(matrix);
      return [at.x, at.y];
    });
    return [cell.dataset.gid, points];
  }))"""

# world coordinates of the circles the base holds, and the camera, as screen numbers
_CIRCLES = """() => Object.fromEntries(
  [...document.querySelectorAll('.graph-svg .gc')].map(g => {
    const disc = g.querySelector('.disc');
    const at = new DOMPoint(0, 0).matrixTransform(g.getScreenCTM());
    return [g.dataset.gid,
            {x: at.x, y: at.y, r: disc.r.baseVal.value * disc.getScreenCTM().a}];
  }))"""


def inside(point: tuple[float, float], outline: list[list[float]]) -> bool:
    """Whether a screen point lies in a polygon (ray casting)."""
    x, y = point
    hits = 0
    for (x1, y1), (x2, y2) in zip(outline, outline[1:] + outline[:1], strict=True):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hits += 1
    return hits % 2 == 1


@contextmanager
def graph(app: App, size: Any = browser.DESKTOP, theme: str = "light") -> Iterator[Any]:
    """A paired page whose device has chosen the graph view."""
    with app.page(size=size, theme=theme) as page:
        page.evaluate("() => localStorage.setItem('actl.view', JSON.stringify('graph'))")
        page.reload()
        page.locator(".graph-svg .nd").first.wait_for()
        yield page


def turn_on(page: Any) -> None:
    page.get_by_role("button", name="Cells", exact=True).click()
    page.locator(".graph-svg .cell").first.wait_for()


def cell(page: Any, gid: str) -> Any:
    return page.locator(f'.graph-svg .cell[data-gid="{gid}"]')


def node_centre(page: Any, name: str) -> tuple[float, float]:
    box = page.locator(f'.graph-svg [data-ref="{REFS[name]}"] .core').bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def group_of(page: Any, name: str) -> str | None:
    cards = get(page, "/api/fleet")["cards"]
    return next(card.get("group_id") for card in cards if card["ref"] == REFS[name])


def group_names(page: Any) -> list[str]:
    return sorted(group["name"] for group in get(page, "/api/fleet")["groups"])


def drag_to(page: Any, name: str, to: tuple[float, float]) -> None:
    """The mouse takes an agent to a point of the screen and keeps its button down."""
    page.mouse.move(*node_centre(page, name))
    page.mouse.down()
    page.mouse.move(*to, steps=12)


def settled(page: Any, gutter: str) -> None:
    expect(page.locator('[data-layer="graph-cells"]')).to_have_attribute("data-gutter", gutter)


def moat(page: Any, gid: str) -> tuple[float, float]:
    """A point inside a group's cell and outside its circle."""
    circle = page.evaluate(_CIRCLES)[gid]
    outline = page.evaluate(_OUTLINES)[gid]
    reach = circle["r"] + 20
    for dx, dy in [(0, -1), (-1, 0), (0, 1), (1, 0), (-0.7, -0.7), (0.7, 0.7)]:
        point = (circle["x"] + dx * reach, circle["y"] + dy * reach)
        if inside(point, outline):
            return point
    raise AssertionError(f"no room round the circle of {gid}")


def sea(page: Any) -> tuple[float, float]:
    """A point near the bottom left of the graph that no cell covers."""
    box = page.locator(".graph-svg").bounding_box()
    outlines = page.evaluate(_OUTLINES).values()
    for dx in range(60, int(box["width"]), 80):
        point = (box["x"] + dx, box["y"] + box["height"] - 40)
        if not any(inside(point, outline) for outline in outlines):
            return point
    raise AssertionError("no open space")


def shot(page: Any, name: str) -> None:
    if SHOTS:
        page.screenshot(path=str(Path(SHOTS) / f"{name}.png"))


def test_switch_persists_and_flips_back(app: App) -> None:
    with graph(app) as page:
        circles = page.locator(".graph-svg .gc").count()
        turn_on(page)
        expect(page.locator(".graph-svg .cell")).to_have_count(circles)
        expect(page.locator(".graph-svg .gc .disc").first).to_be_hidden()
        expect(page.locator('[data-layer="graph-cells"]')).to_have_attribute("data-view", "cells")
        expect(page.get_by_role("button", name="Cells", exact=True)).to_have_attribute(
            "aria-pressed", "true"
        )
        page.reload()
        expect(page.locator(".graph-svg .cell")).to_have_count(circles)
        page.keyboard.press("g")
        page.keyboard.press("c")
        expect(page.locator(".graph-svg .cell")).to_have_count(0)
        expect(page.locator(".graph-svg .gc .disc").first).to_be_visible()
        expect(page.get_by_role("button", name="Cells", exact=True)).to_have_attribute(
            "aria-pressed", "false"
        )


def test_every_node_lies_in_its_cell(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        settled(page, "8")
        outlines = page.evaluate(_OUTLINES)
        homes = page.eval_on_selector_all(
            ".graph-svg .nd[data-ref]", "n => n.map(e => e.dataset.ref)"
        )
        cards = {card["ref"]: card for card in get(page, "/api/fleet")["cards"]}
        for ref in homes:
            box = page.locator(f'.graph-svg [data-ref="{ref}"] .core').bounding_box()
            centre = (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            gid = cards[ref].get("group_id") or "__none"
            if gid in outlines:
                assert inside(centre, outlines[gid]), (ref, gid)
        shot(page, "cells-rest")


def test_gutters_open_while_dragging_and_close_after(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        settled(page, "8")
        x, y = node_centre(page, "long")
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + 30, y, steps=6)
        settled(page, "24")
        page.mouse.move(x, y, steps=6)
        page.mouse.up()
        settled(page, "8")


def test_drop_in_another_cell_outside_its_circle_moves_the_agent(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        assert group_of(page, "long") == DOCS
        drag_to(page, "long", moat(page, DEMO))
        expect(cell(page, DEMO)).to_have_class(re.compile(r"\bdrop\b"))
        page.mouse.up()
        until(
            page,
            lambda f: any(
                c["ref"] == REFS["long"] and c.get("group_id") == DEMO for c in f["cards"]
            ),
        )


def test_drop_in_a_gutter_shows_the_ghost_then_cancel_writes_nothing(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        before = group_names(page)
        drag_to(page, "long", sea(page))
        ghost = page.get_by_test_id("ghost-cell")
        expect(ghost).to_be_visible()
        settled(page, "24")
        shot(page, "cells-ghost")
        page.mouse.up()
        sheet = page.locator(".sheet[open]")
        expect(sheet).to_be_visible()
        expect(ghost).to_be_visible()
        page.keyboard.press("Escape")
        expect(ghost).to_have_count(0)
        settled(page, "8")
        assert group_names(page) == before


def test_drop_in_the_sea_and_a_name_makes_one_group(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        cells = page.locator(".graph-svg .cell").count()
        before = group_names(page)
        drag_to(page, "long", sea(page))
        expect(page.get_by_test_id("ghost-cell")).to_be_visible()
        page.mouse.up()
        name = page.locator(".sheet[open]").get_by_label("Name")
        name.fill("box1-notes")
        name.press("Enter")
        expect(page.locator(".graph-svg .cell")).to_have_count(cells + 1)
        expect(page.get_by_test_id("ghost-cell")).to_have_count(0)
        assert group_names(page) == sorted([*before, "box1-notes"])
        assert group_of(page, "long") == "g-box1-notes"


def test_right_click_on_a_cell_opens_the_group_menu(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        page.mouse.click(*moat(page, DOCS), button="right")
        expect(page.get_by_role("menu")).to_be_visible()
        expect(page.get_by_role("menu")).to_contain_text("Rename")


def test_the_outline_of_a_cell_drags_the_group(app: App) -> None:
    with graph(app) as page:
        turn_on(page)
        writes: list[dict[str, Any]] = []
        page.on(
            "request",
            lambda r: (
                writes.append(r.post_data_json)
                if r.method == "POST" and r.url.endswith("/api/groups")
                else None
            ),
        )
        # cells reach past their circles: Fit takes them in
        page.get_by_role("button", name="Fit", exact=True).click()
        circle = page.evaluate(_CIRCLES)[DEMO]
        outline = page.evaluate(_OUTLINES)[DEMO]
        # the leftmost point of the outline, a few pixels inwards: nothing lies over it there
        x, y = min(outline)
        dx, dy = circle["x"] - x, circle["y"] - y
        length = (dx * dx + dy * dy) ** 0.5
        grip = (x + 5 * dx / length, y + 5 * dy / length)
        under = page.evaluate("([x, y]) => document.elementFromPoint(x, y).classList.value", grip)
        assert "graph-svg" in under
        page.mouse.move(*grip)
        page.mouse.down()
        page.mouse.move(grip[0] + 60, grip[1] + 90, steps=12)
        # a copy of the cell goes with the pointer, as large as the cell itself
        copy = page.locator(".graph-svg-ghost .cell .cell-fill")
        expect(copy).to_have_count(1)
        size = cell(page, DEMO).locator(".cell-fill").bounding_box()
        assert abs(copy.bounding_box()["width"] - size["width"]) < 3
        assert copy.evaluate("e => getComputedStyle(e).fill") not in ("none", "rgb(0, 0, 0)")
        expect(page.locator(".graph-svg-ghost .cell-name")).to_be_visible()
        shot(page, "cells-dragged")
        with page.expect_response(lambda r: r.url.endswith("/api/groups")):
            page.mouse.up()
        assert [w["op"] for w in writes] == ["layout"]


def test_phone_switch_in_more_sheet(app: App) -> None:
    with app.page(size=browser.PHONE) as page:
        page.locator('.ribbon [data-slot="view"]').click()
        page.locator(".graph-svg .nd").first.wait_for()
        page.locator('.ribbon [data-slot="more"]').click()
        page.locator(".more-graph").get_by_label("Cells").check()
        page.keyboard.press("Escape")
        expect(page.locator(".graph-svg .cell").first).to_be_visible()
        shot(page, "cells-phone")
        # the second tap on a name arms its group, and a tap elsewhere ends that
        name = page.locator(f'.graph-svg .cell-name[data-name="{DOCS}"]').bounding_box()
        at = (name["x"] + name["width"] / 2, name["y"] + name["height"] / 2)
        page.touchscreen.tap(*at)
        page.touchscreen.tap(*at)
        expect(cell(page, DOCS)).to_have_class(re.compile(r"\barmed\b"))
        shot(page, "cells-phone-armed")
        page.touchscreen.tap(*sea(page))
        expect(cell(page, DOCS)).not_to_have_class(re.compile(r"\barmed\b"))
