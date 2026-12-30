"""The base boots with the plugin and reports it healthy."""

from __future__ import annotations

from pathlib import Path

from agentctl_core import builtin
from agentctl_core.kernel.boot import boot
from agentctl_core.kernel.config import Config
from agentctl_core.kernel.paths import Paths
from agentctl_core.testing import plugins

from actl_graph_cells import contributor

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
