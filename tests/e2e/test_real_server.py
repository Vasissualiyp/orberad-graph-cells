"""Over the real server: agents of the stand-in harness, moved from cell to cell."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

pytest.importorskip("playwright.sync_api")

from orberad.testing import browser, plugins, web
from playwright.sync_api import expect

from .conftest import until

ROOT = Path(__file__).resolve().parents[2]


def orberad(*args: str) -> str:
    """The command line, run by a person."""
    done = subprocess.run(
        [sys.executable, "-P", "-c", web.PERSON, *args],
        env=dict(os.environ),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert done.returncode == 0, (args, done.stdout, done.stderr)
    return done.stdout


def start(folder: Path) -> dict[str, Any]:
    """A new agent in a folder of its own: one in the folder of another would follow its group."""
    folder.mkdir()
    out = json.loads(orberad("new", "--kind", "fake", "--dir", str(folder), "--json"))
    return out.get("agent") or out.get("card") or out


def test_a_drop_on_open_ground_makes_a_group_with_a_cell(
    isolated: Path, real_tmux_bin: str, tmp_path: Path
) -> None:
    plugins.home_with(ROOT, isolated)
    one, two = start(tmp_path / "one"), start(tmp_path / "two")
    with web.ServerProcess() as server, browser.browser_page() as page:
        watch = browser.watch_console(page)
        page.add_init_script("localStorage.setItem('orberad.view', JSON.stringify('graph'))")
        page.goto(server.pair_link)
        expect(page.locator(".graph-svg .nd")).to_have_count(2)
        page.keyboard.press("g")
        page.keyboard.press("c")
        cells = page.locator(".graph-svg .cell")
        expect(cells).to_have_count(1)
        node = page.locator(f'.graph-svg [data-ref="{one["ref"]}"] .core').bounding_box()
        area = page.locator(".graph-svg").bounding_box()
        page.mouse.move(node["x"] + node["width"] / 2, node["y"] + node["height"] / 2)
        page.mouse.down()
        page.mouse.move(area["x"] + 80, area["y"] + area["height"] - 80, steps=12)
        expect(page.get_by_test_id("ghost-cell")).to_be_visible()
        page.mouse.up()
        name = page.locator(".sheet[open]").get_by_label("Name")
        name.fill("box1-notes")
        name.press("Enter")
        expect(cells).to_have_count(2)
        expect(page.get_by_test_id("ghost-cell")).to_have_count(0)

        # the move is written after the group has appeared
        def moved(fleet: dict[str, Any]) -> bool:
            made = [g["id"] for g in fleet["groups"] if g["name"] == "box1-notes"]
            groups = {card["ref"]: card.get("group_id") for card in fleet["cards"]}
            return made == [groups[one["ref"]]] and groups[two["ref"]] != groups[one["ref"]]

        until(page, moved)
        # the choice and the group are still there after a reload
        page.reload()
        expect(cells).to_have_count(2)
        browser.assert_clean(watch)
