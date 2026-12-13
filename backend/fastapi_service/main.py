"""Compatibility entrypoint for Kinetix FastAPI + LangGraph + Native MCP Platform."""
from __future__ import annotations

from .ai_engine.graph_runner import LangGraphWorkflowRunner, StudioWorkflowRunner
from .app.main import create_app

app = create_app()
runner = StudioWorkflowRunner()

__all__ = ["LangGraphWorkflowRunner", "StudioWorkflowRunner", "app", "create_app", "runner"]
