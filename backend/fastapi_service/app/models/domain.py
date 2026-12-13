"""Domain entities and relational table metadata definitions (SQLAlchemy 2.0 / PostgreSQL + SQLite compatible)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class Organization:
    id: str
    slug: str
    name: str
    plan_tier: str  # free | pro | enterprise
    max_agents: int
    max_monthly_tokens: int
    created_at: str


@dataclass
class ApiKeyRecord:
    id: str
    org_id: str
    name: str
    key_prefix: str
    key_hash: str
    role: str
    scopes: list[str]
    revoked: bool
    last_used_at: str | None
    created_at: str


@dataclass
class FeatureFlag:
    key: str
    name: str
    description: str
    enabled: bool
    rollout_percent: int
    updated_at: str


@dataclass
class WebhookSubscription:
    id: str
    org_id: str
    url: str
    events: list[str]
    secret_hash: str
    enabled: bool
    last_status: str
    created_at: str


@dataclass
class RagDocumentChunk:
    id: str
    doc_id: str
    title: str
    source: str
    chunk_index: int
    content: str
    terms_freq: dict[str, float]
    norm: float
    created_at: str


@dataclass
class ConversationTurn:
    id: str
    session_id: str
    role: str
    content: str
    metadata: dict[str, Any] = field(default_factory=dict)
    created_at: str = ""


@dataclass
class PluginEntry:
    id: str
    name: str
    category: str  # ai_provider | multimodal | mcp_adapter | exporter
    version: str
    enabled: bool
    capabilities: list[str]
