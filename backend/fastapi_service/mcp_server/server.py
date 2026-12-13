"""Native Model Context Protocol (MCP) JSON-RPC 2.0 Server supporting Tools, Resources, Prompts & Agent ACLs."""
from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Any, Callable

from ..app.ai.agents.registry import AgentRegistry
from ..app.ai.rag.pipeline import RagService
from ..app.core.observability import MetricsRegistry
from ..app.modules.motion_module import SUPPORTED_INTERPOLATIONS, validate_motion_spec
from ..app.services.platform_service import PlatformService


@dataclass
class RegisteredMcpTool:
    name: str
    description: str
    input_schema: dict[str, Any]
    handler: Callable[[dict[str, Any]], Any]


class NativeMcpServer:
    """Implements MCP 2025-03-26 JSON-RPC 2.0 server interface for studio introspection & execution."""

    PROTOCOL_VERSION = "2025-03-26"

    def __init__(
        self,
        *,
        agents: AgentRegistry,
        rag: RagService,
        platform: PlatformService,
        metrics: MetricsRegistry,
    ) -> None:
        self.agents = agents
        self.rag = rag
        self.platform = platform
        self.metrics = metrics
        self._tools: dict[str, RegisteredMcpTool] = {}
        self._register_builtin_tools()

    def _register_builtin_tools(self) -> None:
        self.register_tool(
            name="studio.validate_motion_spec",
            description="Validate animation resolution and target FPS",
            input_schema={
                "type": "object",
                "properties": {"resolution": {"type": "string"}, "fps": {"type": "number"}},
                "required": ["resolution", "fps"],
            },
            handler=lambda args: validate_motion_spec(
                str(args.get("resolution", "1080p")), float(args.get("fps", 60))
            ),
        )
        self.register_tool(
            name="studio.list_interpolations",
            description="List all supported keyframe interpolation modes",
            input_schema={"type": "object", "properties": {}},
            handler=lambda _args: {"interpolations": list(SUPPORTED_INTERPOLATIONS)},
        )
        self.register_tool(
            name="studio.rag_search",
            description="Semantic search across indexed studio & architecture documentation",
            input_schema={
                "type": "object",
                "properties": {"query": {"type": "string"}, "top_k": {"type": "number"}},
                "required": ["query"],
            },
            handler=lambda args: {
                "hits": self.rag.search(str(args.get("query", "")), top_k=int(args.get("top_k", 4)))
            },
        )
        self.register_tool(
            name="studio.get_platform_health",
            description="Inspect feature flags, plugins, and runtime telemetry metrics",
            input_schema={"type": "object", "properties": {}},
            handler=lambda _args: {
                "metrics": self.metrics.snapshot(),
                "feature_flags": [
                    {"key": f.key, "enabled": f.enabled, "rollout": f.rollout_percent}
                    for f in self.platform.list_feature_flags()
                ],
                "plugins_count": len(self.platform.list_plugins()),
            },
        )

    def register_tool(
        self,
        *,
        name: str,
        description: str,
        input_schema: dict[str, Any],
        handler: Callable[[dict[str, Any]], Any],
    ) -> None:
        self._tools[name] = RegisteredMcpTool(
            name=name,
            description=description,
            input_schema=input_schema,
            handler=handler,
        )

    def list_tools(self) -> list[dict[str, Any]]:
        return [
            {"name": t.name, "description": t.description, "inputSchema": t.input_schema}
            for t in self._tools.values()
        ]

    @staticmethod
    def list_resources() -> list[dict[str, str]]:
        return [
            {"uri": "kinetix://architecture/modules", "name": "Modular Architecture Blueprint", "mimeType": "application/json"},
            {"uri": "kinetix://motion/interpolations", "name": "Supported Keyframe Interpolations", "mimeType": "application/json"},
            {"uri": "kinetix://platform/feature-flags", "name": "Runtime Feature Flags", "mimeType": "application/json"},
        ]

    @staticmethod
    def list_prompts() -> list[dict[str, Any]]:
        return [
            {
                "name": "enterprise_scene_audit",
                "description": "Audit animation timeline keyframes, easing smoothness, and platform constraints",
                "arguments": [{"name": "scene_name", "required": True}],
            },
            {
                "name": "motion_easing_refactor",
                "description": "Suggest bounce/elastic/bezier transitions for robotic linear keyframes",
                "arguments": [{"name": "layer_id", "required": True}],
            },
        ]

    def read_resource(self, uri: str) -> dict[str, Any]:
        if uri == "kinetix://architecture/modules":
            data = {
                "architecture": "modular-monolith",
                "layers": ["config", "core", "models", "schemas", "repositories", "services", "modules", "ai", "mcp_server", "events"],
                "plugins": [p.id for p in self.platform.list_plugins()],
            }
            return {"contents": [{"uri": uri, "mimeType": "application/json", "text": json.dumps(data)}]}
        if uri == "kinetix://motion/interpolations":
            return {
                "contents": [
                    {
                        "uri": uri,
                        "mimeType": "application/json",
                        "text": json.dumps({"interpolations": list(SUPPORTED_INTERPOLATIONS)}),
                    }
                ]
            }
        if uri == "kinetix://platform/feature-flags":
            flags = [{"key": f.key, "enabled": f.enabled, "rollout": f.rollout_percent} for f in self.platform.list_feature_flags()]
            return {"contents": [{"uri": uri, "mimeType": "application/json", "text": json.dumps({"flags": flags})}]}
        raise KeyError(f"Unknown MCP resource URI: {uri}")

    def get_prompt(self, name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        args = arguments or {}
        if name == "enterprise_scene_audit":
            scene = str(args.get("scene_name") or "Active Scene")
            return {
                "description": "Enterprise scene audit workflow prompt",
                "messages": [
                    {
                        "role": "user",
                        "content": {
                            "type": "text",
                            "text": f"Audit scene '{scene}': inspect keyframe spacing, validate 60fps 1080p spec, and recommend bounce/elastic curves where appropriate.",
                        },
                    }
                ],
            }
        if name == "motion_easing_refactor":
            layer_id = str(args.get("layer_id") or "layer-1")
            return {
                "description": "Motion easing enhancement prompt",
                "messages": [
                    {
                        "role": "user",
                        "content": {
                            "type": "text",
                            "text": f"Inspect layer '{layer_id}' keyframes and upgrade abrupt linear transitions using easeOut, bounce, or elastic curves.",
                        },
                    }
                ],
            }
        raise KeyError(f"Unknown MCP prompt: {name}")

    def handle_jsonrpc(self, request_payload: dict[str, Any], *, agent_id: str | None = None) -> dict[str, Any]:
        req_id = request_payload.get("id")
        method = str(request_payload.get("method") or "")
        params = request_payload.get("params") or {}

        def ok(result: Any) -> dict[str, Any]:
            return {"jsonrpc": "2.0", "id": req_id, "result": result}

        def err(code: int, message: str) -> dict[str, Any]:
            return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}

        if method == "initialize":
            return ok(
                {
                    "protocolVersion": self.PROTOCOL_VERSION,
                    "serverInfo": {"name": "kinetix-python-mcp", "version": "2.0.0"},
                    "capabilities": {"tools": {"listChanged": True}, "resources": {}, "prompts": {}},
                }
            )
        if method == "tools/list":
            return ok({"tools": self.list_tools()})
        if method == "resources/list":
            return ok({"resources": self.list_resources()})
        if method == "resources/read":
            try:
                return ok(self.read_resource(str(params.get("uri") or "")))
            except KeyError as exc:
                return err(-32602, str(exc))
        if method == "prompts/list":
            return ok({"prompts": self.list_prompts()})
        if method == "prompts/get":
            try:
                return ok(self.get_prompt(str(params.get("name") or ""), params.get("arguments")))
            except KeyError as exc:
                return err(-32602, str(exc))
        if method == "tools/call":
            tool_name = str(params.get("name") or "")
            tool_args = params.get("arguments") or {}
            if agent_id:
                allowed, reason = self.agents.can_invoke_tool(agent_id, "mcp-kinetix-internal", tool_name)
                if not allowed:
                    self.metrics.record_mcp_call(tool_name, "forbidden")
                    return err(-32003, reason)
            tool = self._tools.get(tool_name)
            if not tool:
                self.metrics.record_mcp_call(tool_name, "not_found")
                return err(-32601, f"Unknown MCP tool: {tool_name}")
            t0 = time.perf_counter()
            result = tool.handler(tool_args)
            latency_ms = round((time.perf_counter() - t0) * 1000, 2)
            self.metrics.record_mcp_call(tool_name, "ok")
            return ok(
                {
                    "content": [{"type": "text", "text": json.dumps(result)}],
                    "structuredContent": result,
                    "latencyMs": latency_ms,
                }
            )
        return err(-32601, f"Unsupported MCP JSON-RPC method: {method}")
