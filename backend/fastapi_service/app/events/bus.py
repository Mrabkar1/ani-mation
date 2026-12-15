"""Internal async event bus with Transactional Outbox durability for workflow, registry, and MCP events."""
from __future__ import annotations

import asyncio
import uuid
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

EventHandler = Callable[[str, dict[str, Any]], Awaitable[None] | None]


@dataclass
class OutboxRecord:
    id: str
    event_type: str
    aggregate_type: str
    aggregate_id: str
    correlation_id: str
    payload: dict[str, Any]
    status: str = "pending"
    attempts: int = 0
    last_error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    published_at: str | None = None


class AsyncEventBus:
    def __init__(self) -> None:
        self._subscribers: dict[str, list[EventHandler]] = defaultdict(list)
        self._recent_events: list[dict[str, Any]] = []
        self._outbox: list[OutboxRecord] = []

    def subscribe(self, event_type: str, handler: EventHandler) -> None:
        self._subscribers[event_type].append(handler)

    async def publish(self, event_type: str, payload: dict[str, Any]) -> None:
        record = {
            "type": event_type,
            "payload": payload,
            "ts": datetime.now(timezone.utc).isoformat(),
        }
        self._recent_events.append(record)
        if len(self._recent_events) > 150:
            self._recent_events.pop(0)

        handlers = list(self._subscribers.get(event_type, [])) + list(self._subscribers.get("*", []))
        for fn in handlers:
            res = fn(event_type, payload)
            if asyncio.iscoroutine(res):
                await res

    def enqueue_outbox(
        self,
        *,
        event_type: str,
        aggregate_type: str,
        aggregate_id: str,
        payload: dict[str, Any] | None = None,
        correlation_id: str | None = None,
    ) -> OutboxRecord:
        rec = OutboxRecord(
            id=f"evt-{uuid.uuid4().hex[:12]}",
            event_type=event_type,
            aggregate_type=aggregate_type,
            aggregate_id=aggregate_id,
            correlation_id=correlation_id or str(uuid.uuid4()),
            payload=dict(payload or {}),
        )
        self._outbox.append(rec)
        if len(self._outbox) > 300:
            self._outbox.pop(0)
        return rec

    async def flush_outbox(self, limit: int = 50) -> dict[str, int]:
        pending = [r for r in self._outbox if r.status in ("pending", "retry_pending")][:limit]
        published = 0
        failed = 0
        for rec in pending:
            try:
                await self.publish(
                    rec.event_type,
                    {
                        "outbox_id": rec.id,
                        "aggregate_type": rec.aggregate_type,
                        "aggregate_id": rec.aggregate_id,
                        "correlation_id": rec.correlation_id,
                        **rec.payload,
                    },
                )
                rec.status = "published"
                rec.attempts += 1
                rec.published_at = datetime.now(timezone.utc).isoformat()
                rec.last_error = None
                published += 1
            except Exception as exc:  # pragma: no cover
                rec.attempts += 1
                rec.last_error = str(exc)[:200]
                rec.status = "dead_letter" if rec.attempts >= 3 else "retry_pending"
                failed += 1
        return {"processed": len(pending), "published": published, "failed": failed}

    def list_outbox(self, limit: int = 40) -> list[dict[str, Any]]:
        return [vars(r) for r in reversed(self._outbox[-max(1, limit) :])]

    def list_recent(self, limit: int = 30) -> list[dict[str, Any]]:
        return list(reversed(self._recent_events[-max(1, limit) :]))
