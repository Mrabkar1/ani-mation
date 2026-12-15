"""External MCP client registry & async JSON-RPC 2.0 multi-server orchestration adapter."""
from __future__ import annotations

import asyncio
import json
import time
import urllib.error
import urllib.request
import uuid
from dataclasses import dataclass, field
from typing import Any

from ...core.security import validate_external_url


@dataclass
class ExternalMcpTarget:
    id: str
    name: str
    endpoint_url: str
    transport: str = "streamable-http"
    protocol_version: str = "2025-03-26"
    enabled: bool = True
    timeout_seconds: float = 8.0
    max_retries: int = 2
    allowed_tools: list[str] = field(default_factory=lambda: ["*"])
    discovered_tools: list[dict[str, Any]] = field(default_factory=list)
    discovered_resources: list[dict[str, Any]] = field(default_factory=list)
    discovered_prompts: list[dict[str, Any]] = field(default_factory=list)
    status: str = "unknown"
    last_error: str | None = None
    last_latency_ms: float | None = None
    last_checked_at: float | None = None


class ExternalMcpRegistry:
    def __init__(self, allowed_hosts: tuple[str, ...] = ()) -> None:
        self.allowed_hosts = allowed_hosts
        self._targets: dict[str, ExternalMcpTarget] = {}
        self._call_logs: list[dict[str, Any]] = []

    def register(self, target: ExternalMcpTarget) -> tuple[bool, str]:
        ok, normalized, err = validate_external_url(
            target.endpoint_url, allow_internal_scheme=True, allowed_hosts=self.allowed_hosts
        )
        if not ok:
            return False, err
        target.endpoint_url = normalized
        self._targets[target.id] = target
        return True, ""

    def set_enabled(self, server_id: str, enabled: bool) -> bool:
        target = self._targets.get(server_id)
        if not target:
            return False
        target.enabled = enabled
        target.status = "unknown" if enabled else "disabled"
        return True

    def list_targets(self) -> list[dict[str, Any]]:
        return [
            {
                "id": t.id,
                "name": t.name,
                "endpoint_url": t.endpoint_url,
                "transport": t.transport,
                "protocol_version": t.protocol_version,
                "enabled": t.enabled,
                "status": t.status,
                "last_error": t.last_error,
                "last_latency_ms": t.last_latency_ms,
                "allowed_tools": t.allowed_tools,
                "discovered_tools": t.discovered_tools,
                "discovered_resources": t.discovered_resources,
                "discovered_prompts": t.discovered_prompts,
            }
            for t in self._targets.values()
        ]

    def _post_jsonrpc_sync(
        self,
        target: ExternalMcpTarget,
        method: str,
        params: dict[str, Any],
        headers: dict[str, str],
    ) -> dict[str, Any]:
        payload = json.dumps(
            {
                "jsonrpc": "2.0",
                "id": str(uuid.uuid4()),
                "method": method,
                "params": params,
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            target.endpoint_url,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json, text/event-stream",
                "MCP-Protocol-Version": target.protocol_version,
                **headers,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=max(0.5, target.timeout_seconds)) as resp:
            status_code = getattr(resp, "status", 200)
            body = resp.read().decode("utf-8")
            if status_code >= 400:
                raise RuntimeError(f"HTTP {status_code} from MCP endpoint")
            parsed = json.loads(body) if body.strip() else {}
            if "error" in parsed and parsed["error"]:
                err_obj = parsed["error"]
                msg = err_obj.get("message") if isinstance(err_obj, dict) else str(err_obj)
                raise RuntimeError(msg or "MCP JSON-RPC error")
            return parsed.get("result", {})

    async def send_rpc(
        self,
        server_id: str,
        method: str,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> tuple[bool, Any, str]:
        target = self._targets.get(server_id)
        if not target:
            return False, None, f"External MCP target '{server_id}' not found"
        if not target.enabled:
            target.status = "disabled"
            return False, None, f"External MCP target '{server_id}' is disabled"

        attempts = 1 + max(0, min(4, target.max_retries))
        last_err = ""
        t0 = time.perf_counter()

        for attempt in range(1, attempts + 1):
            try:
                res = await asyncio.to_thread(
                    self._post_jsonrpc_sync, target, method, params or {}, headers or {}
                )
                latency = round((time.perf_counter() - t0) * 1000, 2)
                target.status = "connected"
                target.last_error = None
                target.last_latency_ms = latency
                target.last_checked_at = time.time()
                return True, res, ""
            except (urllib.error.URLError, TimeoutError, RuntimeError, json.JSONDecodeError, ValueError) as exc:
                last_err = str(exc)[:220]
                if attempt < attempts:
                    await asyncio.sleep(0.05 * (2 ** (attempt - 1)))

        target.status = "unreachable"
        target.last_error = last_err
        target.last_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        target.last_checked_at = time.time()
        return False, None, last_err

    async def discover_server(self, server_id: str) -> dict[str, Any]:
        target = self._targets.get(server_id)
        if not target:
            return {"ok": False, "error": "Server not found"}
        if not target.enabled:
            target.status = "disabled"
            return {"ok": True, "server_id": server_id, "status": "disabled"}

        ok_init, init_res, err = await self.send_rpc(
            server_id,
            "initialize",
            {"protocolVersion": target.protocol_version, "clientInfo": {"name": "kinetix-fastapi", "version": "1.0.0"}},
        )
        if not ok_init:
            return {"ok": False, "server_id": server_id, "status": "unreachable", "error": err}

        _, tools_res, _ = await self.send_rpc(server_id, "tools/list")
        _, res_list, _ = await self.send_rpc(server_id, "resources/list")
        _, prompts_list, _ = await self.send_rpc(server_id, "prompts/list")

        target.discovered_tools = list((tools_res or {}).get("tools", [])) if isinstance(tools_res, dict) else []
        target.discovered_resources = (
            list((res_list or {}).get("resources", [])) if isinstance(res_list, dict) else []
        )
        target.discovered_prompts = (
            list((prompts_list or {}).get("prompts", [])) if isinstance(prompts_list, dict) else []
        )
        return {
            "ok": True,
            "server_id": server_id,
            "status": target.status,
            "server_info": init_res.get("serverInfo") if isinstance(init_res, dict) else {},
            "tools_count": len(target.discovered_tools),
            "resources_count": len(target.discovered_resources),
            "prompts_count": len(target.discovered_prompts),
        }

    async def discover_all(self) -> list[dict[str, Any]]:
        if not self._targets:
            return []
        return list(await asyncio.gather(*(self.discover_server(sid) for sid in self._targets)))

    async def call_tool(
        self,
        server_id: str,
        tool_name: str,
        arguments: dict[str, Any] | None = None,
        agent_id: str | None = None,
    ) -> dict[str, Any]:
        target = self._targets.get(server_id)
        if not target:
            return {"ok": False, "code": "not_found", "error": f"Server '{server_id}' not found"}
        if not target.enabled:
            return {"ok": False, "code": "disabled", "error": f"Server '{server_id}' is disabled"}
        if "*" not in target.allowed_tools and tool_name not in target.allowed_tools:
            return {"ok": False, "code": "forbidden", "error": f"Tool '{tool_name}' not allowlisted on '{server_id}'"}

        ok, res, err = await self.send_rpc(
            server_id,
            "tools/call",
            {"name": tool_name, "arguments": arguments or {}},
        )
        self._call_logs.append(
            {
                "server_id": server_id,
                "agent_id": agent_id,
                "tool_name": tool_name,
                "status": "ok" if ok else "error",
                "error": None if ok else err,
                "ts": time.time(),
            }
        )
        if len(self._call_logs) > 200:
            self._call_logs.pop(0)
        if not ok:
            return {"ok": False, "code": "rpc_error", "error": err}

        # Normalize MCP output payload cleanly for downstream LangGraph / LangChain agents
        normalized: Any = res
        if isinstance(res, dict) and isinstance(res.get("content"), list):
            texts = [c.get("text") for c in res["content"] if isinstance(c, dict) and c.get("type") == "text"]
            if len(texts) == 1 and isinstance(texts[0], str):
                try:
                    normalized = json.loads(texts[0])
                except json.JSONDecodeError:
                    normalized = texts[0]
        return {"ok": True, "server_id": server_id, "tool_name": tool_name, "raw": res, "normalized": normalized}

    def as_langchain_tools(self) -> list[dict[str, Any]]:
        descriptors: list[dict[str, Any]] = []
        for t in self._targets.values():
            if not t.enabled:
                continue
            for tool in t.discovered_tools:
                name = str(tool.get("name", ""))
                if "*" not in t.allowed_tools and name not in t.allowed_tools:
                    continue
                descriptors.append(
                    {
                        "server_id": t.id,
                        "name": f"{t.id}:{name}",
                        "tool_name": name,
                        "description": str(tool.get("description", "")),
                        "input_schema": tool.get("inputSchema", {"type": "object", "properties": {}}),
                    }
                )
        return descriptors
