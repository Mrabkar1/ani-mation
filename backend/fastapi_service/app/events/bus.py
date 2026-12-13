"""Internal async event bus for workflow updates, MCP tool telemetry, and webhook triggers."""
from __future__ import annotations

import asyncio
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

EventHandler = Callable[[str, dict[str, Any]], Awaitable[None] | None]


class AsyncEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, list[EventHandler]] = defaultdict(list)
        self._recent_events: list[dict[str, Any]] = []

    def subscribe(self, event_type: str, handler: EventHandler) -> None:
        self._subscribers[event_type].append(handler)

    async def publish(self, event_type: str, payload: dict[str, Any]) -> None:
        record = {
            "type": event_type,
            "payload": payload,
            "ts": datetime.now(timezone.utc).isoformat(),
        }
        self._recent_events.append(record)
        if len(self._recent_events) > 100:
            self._recent_events.pop(0)

        handlers = list(self._subscribers.get(event_type, [])) + list(self._subscribers.get("*", []))
        for fn in handlers:
            res = fn(event_type, payload)
            if asyncio.iscoroutine(res):
                await res

    def list_recent(self, limit: int = 30) -> list[dict[str, Any]]:
        return list(reversed(self._recent_events[-max(1, limit) :]))
