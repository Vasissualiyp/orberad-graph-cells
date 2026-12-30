"""The base boots with the plugin and reports it healthy."""

from __future__ import annotations

from pathlib import Path

from orberad import builtin
from orberad.kernel.boot import boot
from orberad.kernel.config import Config
from orberad.kernel.paths import Paths
from orberad.testing import plugins

from orberad_graph_cells import contributor

ROOT = Path(__file__).resolve().parent.parent


def booted():
    config = Config({})
    found = builtin.contributors(config=config, env={}, backend="fixture", extra=[contributor])
    return boot(found, paths=Paths.from_env(), config=config)


def test_the_base_starts_with_it():
    report = {entry.id: entry for entry in booted().report}
    assert report["graph-cells"].status == "ok", report["graph-cells"].reason


def test_the_plugin_keeps_the_contract():
    assert plugins.contract(ROOT) == []
