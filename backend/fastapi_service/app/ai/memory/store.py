"""Session-scoped conversation memory & operator context service."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from ...models.domain import ConversationTurn
from ...repositories.base import PlatformRepository


class ConversationMemoryService:
    def __init__(self, repo: PlatformRepository) -> None:
        self.repo = repo

    def add_turn(
        self,
        *,
        session_id: str,
        role: str,
        content: str,
        metadata: dict[str, Any] | None = None,
    ) -> ConversationTurn:
        turn = ConversationTurn(
            id=str(uuid.uuid4()),
            session_id=session_id.strip()[:80] or "studio-default",
            role=role if role in ("user", "assistant", "system", "tool") else "user",
            content=content.strip()[:4000],
            metadata=metadata or {},
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        return self.repo.append_memory_turn(turn)

    def get_history(self, session_id: str, *, limit: int = 30) -> list[ConversationTurn]:
        return self.repo.list_memory_turns(session_id.strip()[:80] or "studio-default", limit=limit)

    def clear(self, session_id: str) -> int:
        return self.repo.clear_memory_turns(session_id.strip()[:80] or "studio-default")
