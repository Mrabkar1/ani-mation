"""Validation schemas for REST API v1, MCP, RAG, Workflows, and Product Platform."""
from __future__ import annotations

from typing import Any

try:
    from pydantic import BaseModel, Field
except ImportError:  # pragma: no cover - pure stdlib fallback when running unit tests without pydantic
    class BaseModel:  # type: ignore[no-redef]
        def __init__(self, **kwargs: Any) -> None:
            for k, v in kwargs.items():
                setattr(self, k, v)

        def model_dump(self) -> dict[str, Any]:
            return dict(self.__dict__)

    def Field(default: Any = None, **_: Any) -> Any:  # type: ignore[no-redef]
        return default


class WorkflowRunRequest(BaseModel):
    workflow_id: str = Field(min_length=2, max_length=64)
    agent_id: str = Field(min_length=2, max_length=64)
    input_payload: dict[str, Any] = Field(default_factory=dict)
    bypass_hitl: bool = False


class HitlDecisionRequest(BaseModel):
    approved: bool
    note: str = Field(default="", max_length=400)


class RagIngestRequest(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    source: str = Field(default="studio-docs", max_length=120)
    content: str = Field(min_length=8, max_length=40000)


class RagSearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=600)
    top_k: int = Field(default=5, ge=1, le=20)


class FeatureFlagUpdateRequest(BaseModel):
    key: str = Field(min_length=2, max_length=80)
    enabled: bool
    rollout_percent: int = Field(default=100, ge=0, le=100)


class ApiKeyCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    role: str = Field(default="operator")
    org_id: str = Field(default="org-default")


class WebhookRegisterRequest(BaseModel):
    url: str = Field(min_length=8, max_length=320)
    events: list[str] = Field(default_factory=lambda: ["workflow.completed", "mcp.tool_called"])
