"""What the plugin contributes to the base: its browser files and one device setting."""

from __future__ import annotations

import os

from agentctl_core import builtin
from agentctl_core.kernel.boot import boot
from agentctl_core.kernel.config import Config
from agentctl_core.kernel.paths import Paths
from agentctl_core.testing import web

from actl_graph_cells import STATIC, contributor


def booted():
    config = Config({})
    found = builtin.contributors(config=config, env={}, backend="fixture", extra=[contributor])
    return boot(found, paths=Paths.from_env(), config=config)


def mine(point: str) -> list:
    return [item for item in booted().points.items(point) if item.owner == "graph-cells"]


def test_one_bundle_for_the_app():
    (bundle,) = mine("core.assets")
    assert bundle.surface == "app"
    assert bundle.directory == str(STATIC)
    assert bundle.entries == ("index.js",)
    assert bundle.css == ("cells.css",)


def test_the_bundle_files_exist():
    (bundle,) = mine("core.assets")
    for name in (*bundle.entries, *bundle.css):
        assert (STATIC / name).is_file(), name


def test_the_view_is_a_device_setting_that_starts_as_circles():
    (settings,) = mine("core.settings")
    assert settings.scope == "device"
    view = settings.schema["properties"]["view"]
    assert view["enum"] == ["circles", "cells"]
    assert view["default"] == "circles"


def test_a_server_lists_the_setting():
    source = str(STATIC.parent.parent)
    path = os.pathsep.join(filter(None, [source, os.environ.get("PYTHONPATH", "")]))
    env = {"ACTL_CONTRIB": "actl_graph_cells:contributor", "PYTHONPATH": path}
    with web.ServerProcess("--fixture", "--seed", "0", env=env) as server:
        session = web.pair(server.url, server.pair_link)
        schemas = session.get("/api/settings/schema").json()["schemas"]
    assert "graph-cells" in [schema["owner"] for schema in schemas]
