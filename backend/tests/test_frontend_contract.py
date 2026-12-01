"""The UI's API calls map to real Django routes, and the removed fabrications stay removed."""
import re
from pathlib import Path

import pytest
from django.urls import Resolver404, resolve

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "src"


def _read(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def _ui_api_paths():
    paths = set()
    for f in SRC.rglob("*.ts*"):
        paths.update(re.findall(r"['`\"](/api/[A-Za-z0-9_\-/]+)['`\"]", f.read_text(encoding="utf-8")))
    return paths


def test_ui_calls_existing_routes():
    paths = _ui_api_paths()
    assert {"/api/ai/agent", "/api/ai/lip-sync", "/api/ai/background", "/api/ai/decoupage", "/api/projects"} <= paths
    for p in paths:
        try:
            resolve(p)
        except Resolver404:  # pragma: no cover
            pytest.fail(f"UI calls {p} but Django has no such route")


@pytest.mark.parametrize("needle", ["generateHeuristicCommands", "GoogleGenAI", "svgElements", "Master Establishing Geography",
                                   "app.post('/api/ai"])
def test_node_server_has_no_canned_ai(needle):
    assert needle not in _read("server.ts")


def test_node_server_shares_hmr_socket():
    s = _read("server.ts")
    assert "ws: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer }" in s and "httpServer.listen" in s


def test_ui_fakes_removed():
    hub = _read("src/components/ai/AiStudioHubModal.tsx")
    assert "Establishing The Abyss" not in hub and "/api/ai/decoupage" in hub and "vectorShapes" in hub
    director = _read("src/components/director/SceneDirectorConsole.tsx")
    assert "Key light neon rim 4500K" not in director and "/api/ai/decoupage" in director
    panel = _read("src/components/ai/AiAssistantPanel.tsx")
    assert "Generated 3 keyframes with cubic bezier" not in panel and "status: 'error'" in panel
    app = _read("src/App.tsx")
    assert "setLastSavedText('Saved')" not in app and "saveProject(" in app and "applyAiCommands(" in app
    export = _read("src/components/modals/RenderExportModal.tsx")
    assert "setInterval" not in export and "application/octet-stream" not in export


def test_agent_presets_match_ui_panel():
    from apps.studio.schemas import PRESETS
    panel = _read("src/components/motion/MotionPresetsPanel.tsx")
    assert set(PRESETS) == set(re.findall(r"id: '(\w+)'", panel))
    engine = _read("src/engine/motionPresets.ts")
    assert all(f"'{p}'" in engine for p in PRESETS)
