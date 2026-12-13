"""External MCP client registry & multi-server orchestration adapter."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from ...core.security import validate_external_url


@dataclass
class ExternalMcpTarget:
    id: str
    name: str
    endpoint_url: str
    transport: str = "streamable-http"
    enabled: bool = True
    allowed_tools: list[str] = field(default_factory=lambda: ["*"])


class ExternalMcpRegistry:
    def __init__(self, allowed_hosts: tuple[str, ...] = ()) -> None:
        self.allowed_hosts = allowed_hosts
        self._targets: dict[str, ExternalMcpTarget] = {}

    def register(self, target: ExternalMcpTarget) -> tuple[bool, str]:
        ok, normalized, err = validate_external_url(
            target.endpoint_url, allow_internal_scheme=True, allowed_hosts=self.allowed_hosts
        )
        if not ok:
            return False, err
        target.endpoint_url = normalized
        self._targets[target.id] = target
        return True, ""

    def list_targets(self) -> list[dict[str, Any]]:
        return [
            {
                "id": t.id,
                "name": t.name,
                "endpoint_url": t.endpoint_url,
                "transport": t.transport,
                "enabled": t.enabled,
                "allowed_tools": t.allowed_tools,
            }
            for t in self._targets.values()
        ]
