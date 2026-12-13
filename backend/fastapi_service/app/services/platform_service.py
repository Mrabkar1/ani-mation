"""Product-level platform services: organizations, RBAC API keys, feature flags, and plugin registry."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from ..core.security import SecurityPrincipal, generate_scoped_api_key, hash_api_key
from ..models.domain import ApiKeyRecord, FeatureFlag, Organization, PluginEntry
from ..repositories.base import PlatformRepository


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


DEFAULT_FLAGS: tuple[tuple[str, str, str, bool, int], ...] = (
    ("ai.langgraph_hitl", "LangGraph HITL Approval Gate", "Require human operator sign-off on sensitive graph nodes.", True, 100),
    ("mcp.dynamic_tools", "Dynamic MCP Tool Registration", "Allow registering external JSON-RPC tools at runtime.", True, 100),
    ("rag.semantic_search", "RAG Vector Semantic Search", "Enable embedding-based knowledge retrieval for agents & copilot.", True, 100),
    ("telemetry.prometheus_export", "Prometheus /metrics Exposition", "Expose OpenMetrics counters & latency gauges on /api/v1/metrics.", True, 100),
)

DEFAULT_PLUGINS: tuple[PluginEntry, ...] = (
    PluginEntry("plugin-langchain-gemini", "LangChain Gemini Provider", "ai_provider", "2.0.0", True, ["structured_output", "tool_calling", "multimodal"]),
    PluginEntry("plugin-langchain-openai", "LangChain OpenAI-Compatible Provider", "ai_provider", "2.0.0", True, ["structured_output", "tool_calling"]),
    PluginEntry("plugin-mcp-jsonrpc", "MCP Native JSON-RPC 2.0 Server", "mcp_adapter", "2025-03-26", True, ["tools", "resources", "prompts"]),
    PluginEntry("plugin-rag-cosine", "TF-IDF & Embedding Cosine Vector Index", "ai_provider", "1.2.0", True, ["chunking", "semantic_search"]),
)


class PlatformService:
    def __init__(self, repo: PlatformRepository) -> None:
        self.repo = repo
        self._plugins: dict[str, PluginEntry] = {p.id: p for p in DEFAULT_PLUGINS}
        self.seed_defaults()

    def seed_defaults(self) -> None:
        if not self.repo.list_organizations():
            self.repo.upsert_organization(
                Organization(
                    id="org-default",
                    slug="kinetix-core",
                    name="Kinetix Core Workspace",
                    plan_tier="enterprise",
                    max_agents=25,
                    max_monthly_tokens=2_000_000,
                    created_at=_now_iso(),
                )
            )
        existing_flags = {f.key for f in self.repo.list_feature_flags()}
        for key, name, desc, enabled, rollout in DEFAULT_FLAGS:
            if key not in existing_flags:
                self.repo.upsert_feature_flag(
                    FeatureFlag(
                        key=key,
                        name=name,
                        description=desc,
                        enabled=enabled,
                        rollout_percent=rollout,
                        updated_at=_now_iso(),
                    )
                )

    def list_organizations(self) -> list[Organization]:
        return self.repo.list_organizations()

    def list_feature_flags(self) -> list[FeatureFlag]:
        return self.repo.list_feature_flags()

    def set_feature_flag(
        self,
        key: str,
        enabled: bool,
        *,
        rollout_percent: int = 100,
        actor: str = "operator",
    ) -> FeatureFlag:
        existing = next((f for f in self.repo.list_feature_flags() if f.key == key), None)
        flag = FeatureFlag(
            key=key.strip()[:80],
            name=existing.name if existing else key.strip()[:80],
            description=existing.description if existing else "Custom runtime feature toggle",
            enabled=enabled,
            rollout_percent=max(0, min(100, int(rollout_percent))),
            updated_at=_now_iso(),
        )
        saved = self.repo.upsert_feature_flag(flag)
        self.repo.append_audit_event(actor, "feature_flag.update", saved.key, "success", f"enabled={saved.enabled}")
        return saved

    def create_api_key(
        self,
        *,
        name: str,
        role: str = "operator",
        org_id: str = "org-default",
        actor: str = "admin",
    ) -> tuple[str, ApiKeyRecord]:
        normalized_role = role if role in ("viewer", "operator", "admin") else "operator"
        raw_secret, prefix, digest = generate_scoped_api_key()
        rec = ApiKeyRecord(
            id=f"key-{uuid.uuid4().hex[:10]}",
            org_id=org_id,
            name=name.strip()[:80],
            key_prefix=prefix,
            key_hash=digest,
            role=normalized_role,
            scopes=[f"{normalized_role}:*"],
            revoked=False,
            last_used_at=None,
            created_at=_now_iso(),
        )
        saved = self.repo.save_api_key(rec)
        self.repo.append_audit_event(actor, "api_key.create", saved.id, "success", f"role={normalized_role}")
        return raw_secret, saved

    def authenticate_api_key(self, raw_key: str) -> SecurityPrincipal | None:
        if not raw_key or not raw_key.startswith("kx_live_"):
            return None
        found = self.repo.find_api_key_by_hash(hash_api_key(raw_key.strip()))
        if not found or found.revoked:
            return None
        return SecurityPrincipal(
            subject=f"apikey:{found.name}",
            role=found.role,  # type: ignore[arg-type]
            org_id=found.org_id,
            auth_method="api_key",
            exp=0,
        )

    def list_api_keys(self, org_id: str | None = None) -> list[dict[str, Any]]:
        return [
            {
                "id": k.id,
                "org_id": k.org_id,
                "name": k.name,
                "key_prefix": k.key_prefix,
                "role": k.role,
                "scopes": k.scopes,
                "revoked": k.revoked,
                "created_at": k.created_at,
            }
            for k in self.repo.list_api_keys(org_id=org_id)
        ]

    def revoke_api_key(self, key_id: str, actor: str = "admin") -> bool:
        ok = self.repo.revoke_api_key(key_id)
        self.repo.append_audit_event(actor, "api_key.revoke", key_id, "success" if ok else "not_found")
        return ok

    def list_plugins(self) -> list[PluginEntry]:
        return list(self._plugins.values())

    def register_plugin(self, plugin: PluginEntry) -> PluginEntry:
        self._plugins[plugin.id] = plugin
        return plugin
