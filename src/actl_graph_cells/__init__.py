"""Draws the groups of the graph as a map of cells instead of circles."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from agentctl_core.kernel.contrib import AssetBundle, SettingsSchema

STATIC = Path(__file__).resolve().parent / "static"

SETTINGS = {
    "type": "object",
    "properties": {
        "view": {
            "type": "string",
            "enum": ["circles", "cells"],
            "default": "circles",
            "title": "Graph map",
            "description": "Draw the groups as circles or as a map of cells.",
        }
    },
}


class Contributor:
    id = "graph-cells"
    owner = "graph-cells"
    requires: tuple[str, ...] = ()
    optional: tuple[str, ...] = ()

    def register(self, api: Any) -> None:
        api.points.contribute(
            "core.assets",
            AssetBundle(
                self.owner,
                str(STATIC),
                entries=("index.js",),
                surface="app",
                css=("cells.css",),
            ),
        )
        api.points.contribute("core.settings", SettingsSchema(self.owner, "device", SETTINGS))


contributor = Contributor()
