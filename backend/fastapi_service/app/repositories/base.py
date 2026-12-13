"""Abstract repository interfaces decoupling domain services from PostgreSQL/SQLite/Redis implementations."""
from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any

from ..models.domain import (
    ApiKeyRecord,
    ConversationTurn,
    FeatureFlag,
    Organization,
    RagDocumentChunk,
    WebhookSubscription,
)


class PlatformRepository(ABC):
    @abstractmethod
    def ensure_schema(self) -> None: ...

    @abstractmethod
    def upsert_organization(self, org: Organization) -> Organization: ...

    @abstractmethod
    def list_organizations(self) -> list[Organization]: ...

    @abstractmethod
    def save_api_key(self, record: ApiKeyRecord) -> ApiKeyRecord: ...

    @abstractmethod
    def find_api_key_by_hash(self, key_hash: str) -> ApiKeyRecord | None: ...

    @abstractmethod
    def list_api_keys(self, org_id: str | None = None) -> list[ApiKeyRecord]: ...

    @abstractmethod
    def revoke_api_key(self, key_id: str) -> bool: ...

    @abstractmethod
    def upsert_feature_flag(self, flag: FeatureFlag) -> FeatureFlag: ...

    @abstractmethod
    def list_feature_flags(self) -> list[FeatureFlag]: ...

    @abstractmethod
    def save_webhook(self, sub: WebhookSubscription) -> WebhookSubscription: ...

    @abstractmethod
    def list_webhooks(self) -> list[WebhookSubscription]: ...

    @abstractmethod
    def delete_webhook(self, sub_id: str) -> bool: ...

    @abstractmethod
    def save_rag_chunks(self, chunks: list[RagDocumentChunk]) -> None: ...

    @abstractmethod
    def list_rag_chunks(self) -> list[RagDocumentChunk]: ...

    @abstractmethod
    def append_memory_turn(self, turn: ConversationTurn) -> ConversationTurn: ...

    @abstractmethod
    def list_memory_turns(self, session_id: str, limit: int = 30) -> list[ConversationTurn]: ...

    @abstractmethod
    def clear_memory_turns(self, session_id: str) -> int: ...

    @abstractmethod
    def save_workflow_run(self, run: dict[str, Any]) -> None: ...

    @abstractmethod
    def get_workflow_run(self, run_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def append_audit_event(self, actor: str, action: str, target: str, outcome: str, detail: str = "") -> None: ...

    @abstractmethod
    def list_audit_events(self, limit: int = 50) -> list[dict[str, Any]]: ...
