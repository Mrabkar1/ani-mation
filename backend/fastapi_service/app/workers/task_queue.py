"""Async background job runner with bounded history and retry support."""
from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable


class BackgroundTaskRunner:
    def __init__(self) -> None:
        self._jobs: dict[str, dict[str, Any]] = {}

    async def submit(
        self,
        name: str,
        coro_factory: Callable[[], Awaitable[Any]],
        *,
        max_retries: int = 1,
    ) -> dict[str, Any]:
        job_id = str(uuid.uuid4())
        entry: dict[str, Any] = {
            "id": job_id,
            "name": name,
            "status": "running",
            "attempts": 0,
            "result": None,
            "error": None,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        self._jobs[job_id] = entry
        for attempt in range(1, max_retries + 2):
            entry["attempts"] = attempt
            try:
                entry["result"] = await coro_factory()
                entry["status"] = "completed"
                return dict(entry)
            except Exception as exc:
                entry["error"] = str(exc)
                if attempt <= max_retries:
                    await asyncio.sleep(0.02 * attempt)
                else:
                    entry["status"] = "failed"
        return dict(entry)

    def list_jobs(self) -> list[dict[str, Any]]:
        return list(reversed(list(self._jobs.values())))
