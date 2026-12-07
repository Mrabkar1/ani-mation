"""Acceptance & architecture boundary tests for FastAPI LangGraph engine + Django v1 route parity."""
import asyncio
import importlib.util
from pathlib import Path

from django.urls import resolve


FASTAPI_DIR = Path(__file__).resolve().parents[1] / "fastapi_service"


def test_v1_control_plane_routes_registered():
    for path in [
        "/api/v1/security/status",
        "/api/v1/security/bootstrap",
        "/api/v1/security/login",
        "/api/v1/overview",
        "/api/v1/events/stream",
        "/api/v1/openapi.json",
        "/api/v1/databases",
        "/api/v1/databases/migrate",
        "/api/v1/databases/backup",
        "/api/v1/databases/restore",
        "/api/v1/mcp/servers",
        "/api/v1/mcp/invoke",
        "/api/v1/models",
        "/api/v1/agents",
        "/api/v1/workflows/run",
        "/api/v1/qa/run",
    ]:
        match = resolve(path)
        assert match is not None


def test_fastapi_langgraph_runner_hitl_and_resume():
    spec = importlib.util.spec_from_file_location("graph_runner", FASTAPI_DIR / "ai_engine" / "graph_runner.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    runner = mod.LangGraphWorkflowRunner()
    run = asyncio.run(runner.start("wf-studio-audit", "agent-studio-director", {"scene": "Intro"}, require_approval=True))
    assert run["status"] == "awaiting_approval"
    assert len(run["checkpoints"]) >= 3

    resumed = asyncio.run(runner.resolve_approval(run["id"], approved=True, actor="admin-test"))
    assert resumed["status"] == "completed"
    assert any(cp["node"] == "human_approval" for cp in resumed["checkpoints"])
