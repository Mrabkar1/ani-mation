"""Dynamic System Registry, Automatic Service Discovery, Graph Builder & Dependency/Impact Analyzer for FastAPI."""
from __future__ import annotations

import hashlib
import json
import re
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from ..ai.agents.registry import AgentRegistry
from ..core.security import validate_external_url
from ..events.bus import AsyncEventBus
from ..integrations.mcp.client import ExternalMcpRegistry


@dataclass
class RegistryComponent:
    id: str
    name: str
    component_type: str
    layer: int = 3
    version: str = "1.0.0"
    description: str = ""
    health_status: str = "online"
    operational_status: str = "active"
    source_mode: str = "discovered_internal"
    endpoint_url: str = ""
    api_endpoints: list[str] = field(default_factory=list)
    permissions: list[str] = field(default_factory=list)
    mcp_tools: list[str] = field(default_factory=list)
    last_heartbeat: float = field(default_factory=time.time)
    error_count: int = 0
    enabled: bool = True


@dataclass
class GraphEdge:
    edge_id: str
    source_node: str
    target_node: str
    connection_type: str
    data_contract: str
    contract_version: str = "1.0.0"
    authentication: str = "internal_trusted"
    authorization: str = "operator"
    dependency_level: str = "high"
    edge_origin: str = "declared_contract"
    enabled: bool = True
    timeout_ms: int = 5000
    max_retries: int = 1
    request_count: int = 0
    error_count: int = 0
    last_latency_ms: float | None = None
    last_status: str = "online"
    last_error: str | None = None
    last_success_at: float | None = None


class SystemArchitectureService:
    def __init__(
        self,
        *,
        agents: AgentRegistry,
        external_mcp: ExternalMcpRegistry,
        event_bus: AsyncEventBus,
        allowed_hosts: tuple[str, ...] = (),
    ) -> None:
        self.agents = agents
        self.external_mcp = external_mcp
        self.event_bus = event_bus
        self.allowed_hosts = allowed_hosts
        self._components: dict[str, RegistryComponent] = {}
        self._edges: dict[str, GraphEdge] = {}
        self._versions: list[dict[str, Any]] = []
        self._trace_spans: list[dict[str, Any]] = []
        self._bootstrap_defaults()

    def _bootstrap_defaults(self) -> None:
        core_nodes = [
            RegistryComponent("fastapi-gateway", "FastAPI v1 Gateway", "gateway", 1, "1.0.0", "Versioned REST, SSE, and WebSocket router", api_endpoints=["/api/v1/health", "/api/v1/architecture/graph", "/api/v1/registry/components"]),
            RegistryComponent("auth-rbac", "RBAC & Scoped API Key Auth", "security", 1, "1.0.0", "scrypt + HS256 JWT + scoped API key access guard"),
            RegistryComponent("comm-layer", "Intelligent Communication Layer", "communication", 2, "2.0.0", "Policy routing, correlation tracing, retries, and edge toggle guard"),
            RegistryComponent("outbox-bus", "Async Event Bus & Transactional Outbox", "communication", 2, "1.0.0", "Guaranteed domain event queue & SSE stream"),
            RegistryComponent("langgraph-supervisor", "LangGraph Supervisor Engine", "ai", 3, "2.0.0", "Supervisor -> Planner -> Parallel -> Validation -> HITL engine", api_endpoints=["/api/v1/workflows/run"]),
            RegistryComponent("langchain-factory", "LangChain Provider Factory", "ai", 3, "1.0.0", "Provider-agnostic Gemini/OpenAI/Anthropic/Ollama adapter"),
            RegistryComponent("mcp-server-internal", "Native MCP JSON-RPC Server", "mcp", 3, "2025.03.26", "Exposes internal tools, resources, and prompts", api_endpoints=["/api/v1/mcp/rpc"]),
            RegistryComponent("mcp-client-hub", "External MCP Client Orchestrator", "mcp", 3, "2.0.0", "Multi-server SSRF-guarded JSON-RPC client"),
            RegistryComponent("rag-memory-engine", "RAG Vector Search & Memory", "ai", 3, "1.2.0", "TF-IDF vector search and session memory", api_endpoints=["/api/v1/rag/search"]),
            RegistryComponent("db-sqlite-repo", "Platform Repository (SQLite/PostgreSQL)", "database", 4, "1.0.0", "Repository-isolated storage & migrations"),
        ]
        for c in core_nodes:
            self._components[c.id] = c

        core_edges = [
            GraphEdge("edge-fastapi-auth", "fastapi-gateway", "auth-rbac", "auth_guard", "BearerJwtPrincipal.v1", dependency_level="critical"),
            GraphEdge("edge-fastapi-comm", "fastapi-gateway", "comm-layer", "rest_api", "CorrelatedEnvelope.v1", dependency_level="critical"),
            GraphEdge("edge-comm-langgraph", "comm-layer", "langgraph-supervisor", "workflow_dependency", "SupervisorState.v2"),
            GraphEdge("edge-comm-mcp", "comm-layer", "mcp-client-hub", "mcp_jsonrpc", "McpCallEnvelope.v1"),
            GraphEdge("edge-comm-outbox", "comm-layer", "outbox-bus", "event_outbox", "OutboxEvent.v1"),
            GraphEdge("edge-langgraph-langchain", "langgraph-supervisor", "langchain-factory", "agent_to_agent", "LlmCompletion.v1"),
            GraphEdge("edge-langgraph-rag", "langgraph-supervisor", "rag-memory-engine", "workflow_dependency", "RagContext.v1", dependency_level="medium"),
            GraphEdge("edge-langgraph-mcp", "langgraph-supervisor", "mcp-client-hub", "mcp_jsonrpc", "SupervisorMcpCall.v1"),
            GraphEdge("edge-mcp-hub-internal", "mcp-client-hub", "mcp-server-internal", "mcp_jsonrpc", "McpJsonRpc20250326"),
            GraphEdge("edge-langgraph-repo", "langgraph-supervisor", "db-sqlite-repo", "db_repository", "WorkflowCheckpoint.v1", dependency_level="critical"),
            GraphEdge("edge-rag-repo", "rag-memory-engine", "db-sqlite-repo", "db_repository", "RagChunk.v1"),
        ]
        for e in core_edges:
            self._edges[e.edge_id] = e

        self._record_version("system-boot", "Initial FastAPI Dynamic System Registry snapshot")

    def _record_version(self, actor: str, reason: str) -> dict[str, Any] | None:
        payload = json.dumps(
            {
                "components": sorted(
                    (c.id, c.health_status, c.operational_status, c.enabled)
                    for c in self._components.values()
                ),
                "edges": sorted((e.edge_id, e.enabled, e.contract_version) for e in self._edges.values()),
            }
        )
        snap_hash = hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]
        if self._versions and self._versions[-1]["snapshot_hash"] == snap_hash:
            return None
        ver = {
            "version_num": len(self._versions) + 1,
            "snapshot_hash": snap_hash,
            "actor": actor,
            "reason": reason,
            "components_count": len(self._components),
            "edges_count": len(self._edges),
            "created_at": time.time(),
        }
        self._versions.append(ver)
        return ver

    def discover_components(self, *, actor: str = "auto-discovery") -> dict[str, Any]:
        # Sync dynamic agents
        for ag in self.agents.list_all():
            nid = f"agent-{ag.id}"
            self._components[nid] = RegistryComponent(
                id=nid,
                name=ag.name,
                component_type="ai",
                layer=3,
                version="1.0.0",
                description=ag.role,
                health_status="online" if ag.enabled else "disabled",
                operational_status="active" if ag.enabled else "disabled",
                mcp_tools=list(ag.allowed_tools),
                enabled=ag.enabled,
            )
            eid = f"edge-langgraph-{nid}"
            if eid not in self._edges:
                self._edges[eid] = GraphEdge(eid, "langgraph-supervisor", nid, "agent_to_agent", "AgentTask.v1", dependency_level="medium")

        # Sync dynamic external MCP servers
        ext_ids = set()
        for target in self.external_mcp.list_targets():
            nid = f"mcp-ext-{target['id']}"
            ext_ids.add(nid)
            tools = [str(t.get("name", "")) for t in target.get("discovered_tools", [])]
            self._components[nid] = RegistryComponent(
                id=nid,
                name=f"External MCP: {target['name']}",
                component_type="mcp",
                layer=4,
                version=target.get("protocol_version", "2025-03-26"),
                description=f"External MCP ({target['transport']})",
                health_status=target.get("status", "unknown") if target["enabled"] else "disabled",
                operational_status="active" if target["enabled"] else "disabled",
                endpoint_url=target["endpoint_url"],
                mcp_tools=tools,
                enabled=target["enabled"],
            )
            eid = f"edge-mcp-ext-{target['id']}"
            if eid not in self._edges:
                self._edges[eid] = GraphEdge(eid, "mcp-client-hub", nid, "mcp_jsonrpc", "ExternalMcpJsonRpc.v1", dependency_level="medium")

        ver = self._record_version(actor, "Automated FastAPI service discovery pass")
        return {
            "total_components": len(self._components),
            "total_edges": len(self._edges),
            "version_bump": ver,
        }

    def register_component(self, data: dict[str, Any], actor: str) -> tuple[bool, RegistryComponent | None, str]:
        comp_id = str(data.get("id", "")).strip().lower()
        if not re.match(r"^[a-z0-9][a-z0-9_-]{2,63}$", comp_id):
            return False, None, "Component id must match ^[a-z0-9][a-z0-9_-]{2,63}$"
        name = str(data.get("name", "")).strip()[:80]
        if len(name) < 2:
            return False, None, "Component name is required"

        endpoint = str(data.get("endpoint_url", "")).strip()
        if endpoint:
            ok, normalized, err = validate_external_url(
                endpoint, allow_internal_scheme=True, allowed_hosts=self.allowed_hosts
            )
            if not ok:
                return False, None, err
            endpoint = normalized

        comp = RegistryComponent(
            id=comp_id,
            name=name,
            component_type=str(data.get("component_type", "external")),
            layer=max(0, min(4, int(data.get("layer", 3)))),
            version=str(data.get("version", "1.0.0")),
            description=str(data.get("description", ""))[:240],
            source_mode="registered_service",
            endpoint_url=endpoint,
            api_endpoints=list(data.get("api_endpoints", []))[:20],
            permissions=list(data.get("permissions", ["operator:read"]))[:15],
        )
        self._components[comp_id] = comp
        edge_id = f"edge-comm-{comp_id}"
        self._edges[edge_id] = GraphEdge(edge_id, "comm-layer", comp_id, str(data.get("connection_type", "comm_dispatch")), f"{comp_id}.v1")
        self._record_version(actor, f"Registered component {comp_id}")
        self.event_bus.enqueue_outbox(
            event_type="Component Registered",
            aggregate_type="registry_component",
            aggregate_id=comp_id,
            payload={"name": name, "actor": actor},
        )
        return True, comp, ""

    def toggle_edge(self, edge_id: str, enabled: bool, actor: str) -> GraphEdge | None:
        edge = self._edges.get(edge_id)
        if not edge:
            return None
        edge.enabled = enabled
        edge.last_status = "online" if enabled else "disabled"
        self._record_version(actor, f"Edge {edge_id} enabled={enabled}")
        return edge

    def record_span(self, *, correlation_id: str, edge_id: str, operation: str, status: str, latency_ms: float) -> None:
        edge = self._edges.get(edge_id)
        if edge:
            edge.request_count += 1
            edge.last_latency_ms = round(latency_ms, 2)
            edge.edge_origin = "observed_runtime"
            if status == "ok":
                edge.last_status = "online"
                edge.last_success_at = time.time()
            else:
                edge.error_count += 1
                edge.last_status = "degraded"
        self._trace_spans.append(
            {
                "correlation_id": correlation_id,
                "edge_id": edge_id,
                "operation": operation,
                "status": status,
                "latency_ms": round(latency_ms, 2),
                "ts": time.time(),
            }
        )
        if len(self._trace_spans) > 200:
            self._trace_spans.pop(0)

    def analyze_impact(self, node_id: str) -> dict[str, Any]:
        active = [e for e in self._edges.values() if e.enabled]
        direct = sorted({e.source_node for e in active if e.target_node == node_id})
        transitive: set[str] = set()
        queue = list(direct)
        while queue:
            cur = queue.pop(0)
            if cur in transitive or cur == node_id:
                continue
            transitive.add(cur)
            for e in active:
                if e.target_node == cur and e.source_node not in transitive and e.source_node != node_id:
                    queue.append(e.source_node)
        return {
            "node_id": node_id,
            "direct_dependents": direct,
            "transitive_dependents": sorted(transitive),
            "severity": "critical" if len(transitive) >= 3 else ("high" if direct else "low"),
        }

    def run_audit(self) -> dict[str, Any]:
        anomalies: list[dict[str, Any]] = []
        active_edges = [e for e in self._edges.values() if e.enabled]
        node_ids = set(self._components.keys())

        # Orphan check
        connected = {e.source_node for e in self._edges.values()} | {e.target_node for e in self._edges.values()}
        for nid in sorted(node_ids - connected):
            anomalies.append({"category": "orphan_node", "severity": "high", "node_id": nid})

        # Broken critical edges
        for e in self._edges.values():
            if not e.enabled and e.dependency_level == "critical":
                anomalies.append({"category": "broken_connection", "severity": "high", "edge_id": e.edge_id})

        # Cycle check
        adj: dict[str, list[str]] = {nid: [] for nid in node_ids}
        for e in active_edges:
            if e.source_node in adj:
                adj[e.source_node].append(e.target_node)
        color: dict[str, int] = {}

        def _dfs(u: str) -> None:
            color[u] = 1
            for v in adj.get(u, []):
                if color.get(v, 0) == 1:
                    anomalies.append({"category": "circular_dependency", "severity": "high", "pair": [u, v]})
                elif color.get(v, 0) == 0:
                    _dfs(v)
            color[u] = 2

        for nid in node_ids:
            if color.get(nid, 0) == 0:
                _dfs(nid)

        return {
            "healthy": not any(a["severity"] in ("critical", "high") for a in anomalies),
            "total_nodes": len(self._components),
            "total_edges": len(self._edges),
            "anomalies": anomalies,
        }

    def snapshot(self) -> dict[str, Any]:
        return {
            "nodes": [vars(c) for c in self._components.values()],
            "edges": [vars(e) for e in self._edges.values()],
            "audit": self.run_audit(),
            "versions": list(reversed(self._versions[-20:])),
            "traces": list(reversed(self._trace_spans[-40:])),
            "outbox": self.event_bus.list_outbox(30),
        }
