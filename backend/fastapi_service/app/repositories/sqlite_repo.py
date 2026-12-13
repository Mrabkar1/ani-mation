"""SQLite WAL repository implementation aligned with PostgreSQL/Alembic relational schema."""
from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..models.domain import (
    ApiKeyRecord,
    ConversationTurn,
    FeatureFlag,
    Organization,
    RagDocumentChunk,
    WebhookSubscription,
)
from .base import PlatformRepository


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class SqlitePlatformRepository(PlatformRepository):
    def __init__(self, db_path: str | Path) -> None:
        self.db_path = str(db_path)
        if self.db_path != ":memory:":
            Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self.db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA journal_mode = WAL")
        self._conn.execute("PRAGMA foreign_keys = ON")
        self.ensure_schema()

    def ensure_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS organizations (
                id TEXT PRIMARY KEY,
                slug TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                plan_tier TEXT NOT NULL,
                max_agents INTEGER NOT NULL,
                max_monthly_tokens INTEGER NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS api_keys (
                id TEXT PRIMARY KEY,
                org_id TEXT NOT NULL,
                name TEXT NOT NULL,
                key_prefix TEXT NOT NULL,
                key_hash TEXT UNIQUE NOT NULL,
                role TEXT NOT NULL,
                scopes_json TEXT NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0,
                last_used_at TEXT,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS feature_flags (
                key TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                rollout_percent INTEGER NOT NULL DEFAULT 100,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS webhooks (
                id TEXT PRIMARY KEY,
                org_id TEXT NOT NULL,
                url TEXT NOT NULL,
                events_json TEXT NOT NULL,
                secret_hash TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                last_status TEXT NOT NULL DEFAULT 'registered',
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS rag_chunks (
                id TEXT PRIMARY KEY,
                doc_id TEXT NOT NULL,
                title TEXT NOT NULL,
                source TEXT NOT NULL,
                chunk_index INTEGER NOT NULL,
                content TEXT NOT NULL,
                terms_json TEXT NOT NULL,
                norm REAL NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_rag_doc ON rag_chunks(doc_id, chunk_index);
            CREATE TABLE IF NOT EXISTS conversation_memory (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                metadata_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_mem_session ON conversation_memory(session_id, created_at);
            CREATE TABLE IF NOT EXISTS workflow_runs (
                id TEXT PRIMARY KEY,
                workflow_id TEXT NOT NULL,
                agent_id TEXT NOT NULL,
                status TEXT NOT NULL,
                state_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS platform_audit_events (
                id TEXT PRIMARY KEY,
                actor TEXT NOT NULL,
                action TEXT NOT NULL,
                target TEXT NOT NULL,
                outcome TEXT NOT NULL,
                detail TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )
        self._conn.commit()

    def upsert_organization(self, org: Organization) -> Organization:
        self._conn.execute(
            """
            INSERT INTO organizations (id, slug, name, plan_tier, max_agents, max_monthly_tokens, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                plan_tier = excluded.plan_tier,
                max_agents = excluded.max_agents,
                max_monthly_tokens = excluded.max_monthly_tokens
            """,
            (org.id, org.slug, org.name, org.plan_tier, org.max_agents, org.max_monthly_tokens, org.created_at),
        )
        self._conn.commit()
        return org

    def list_organizations(self) -> list[Organization]:
        rows = self._conn.execute("SELECT * FROM organizations ORDER BY created_at ASC").fetchall()
        return [
            Organization(
                id=r["id"],
                slug=r["slug"],
                name=r["name"],
                plan_tier=r["plan_tier"],
                max_agents=r["max_agents"],
                max_monthly_tokens=r["max_monthly_tokens"],
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def save_api_key(self, record: ApiKeyRecord) -> ApiKeyRecord:
        self._conn.execute(
            """
            INSERT INTO api_keys (id, org_id, name, key_prefix, key_hash, role, scopes_json, revoked, last_used_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record.id,
                record.org_id,
                record.name,
                record.key_prefix,
                record.key_hash,
                record.role,
                json.dumps(record.scopes),
                1 if record.revoked else 0,
                record.last_used_at,
                record.created_at,
            ),
        )
        self._conn.commit()
        return record

    def find_api_key_by_hash(self, key_hash: str) -> ApiKeyRecord | None:
        r = self._conn.execute("SELECT * FROM api_keys WHERE key_hash = ? AND revoked = 0", (key_hash,)).fetchone()
        if not r:
            return None
        return ApiKeyRecord(
            id=r["id"],
            org_id=r["org_id"],
            name=r["name"],
            key_prefix=r["key_prefix"],
            key_hash=r["key_hash"],
            role=r["role"],
            scopes=json.loads(r["scopes_json"]),
            revoked=bool(r["revoked"]),
            last_used_at=r["last_used_at"],
            created_at=r["created_at"],
        )

    def list_api_keys(self, org_id: str | None = None) -> list[ApiKeyRecord]:
        sql = "SELECT * FROM api_keys"
        params: tuple[Any, ...] = ()
        if org_id:
            sql += " WHERE org_id = ?"
            params = (org_id,)
        sql += " ORDER BY created_at DESC"
        rows = self._conn.execute(sql, params).fetchall()
        return [
            ApiKeyRecord(
                id=r["id"],
                org_id=r["org_id"],
                name=r["name"],
                key_prefix=r["key_prefix"],
                key_hash=r["key_hash"],
                role=r["role"],
                scopes=json.loads(r["scopes_json"]),
                revoked=bool(r["revoked"]),
                last_used_at=r["last_used_at"],
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def revoke_api_key(self, key_id: str) -> bool:
        cur = self._conn.execute("UPDATE api_keys SET revoked = 1 WHERE id = ?", (key_id,))
        self._conn.commit()
        return cur.rowcount > 0

    def upsert_feature_flag(self, flag: FeatureFlag) -> FeatureFlag:
        self._conn.execute(
            """
            INSERT INTO feature_flags (key, name, description, enabled, rollout_percent, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                enabled = excluded.enabled,
                rollout_percent = excluded.rollout_percent,
                updated_at = excluded.updated_at
            """,
            (flag.key, flag.name, flag.description, 1 if flag.enabled else 0, flag.rollout_percent, flag.updated_at),
        )
        self._conn.commit()
        return flag

    def list_feature_flags(self) -> list[FeatureFlag]:
        rows = self._conn.execute("SELECT * FROM feature_flags ORDER BY key ASC").fetchall()
        return [
            FeatureFlag(
                key=r["key"],
                name=r["name"],
                description=r["description"],
                enabled=bool(r["enabled"]),
                rollout_percent=r["rollout_percent"],
                updated_at=r["updated_at"],
            )
            for r in rows
        ]

    def save_webhook(self, sub: WebhookSubscription) -> WebhookSubscription:
        self._conn.execute(
            """
            INSERT INTO webhooks (id, org_id, url, events_json, secret_hash, enabled, last_status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                url = excluded.url,
                events_json = excluded.events_json,
                enabled = excluded.enabled,
                last_status = excluded.last_status
            """,
            (
                sub.id,
                sub.org_id,
                sub.url,
                json.dumps(sub.events),
                sub.secret_hash,
                1 if sub.enabled else 0,
                sub.last_status,
                sub.created_at,
            ),
        )
        self._conn.commit()
        return sub

    def list_webhooks(self) -> list[WebhookSubscription]:
        rows = self._conn.execute("SELECT * FROM webhooks ORDER BY created_at DESC").fetchall()
        return [
            WebhookSubscription(
                id=r["id"],
                org_id=r["org_id"],
                url=r["url"],
                events=json.loads(r["events_json"]),
                secret_hash=r["secret_hash"],
                enabled=bool(r["enabled"]),
                last_status=r["last_status"],
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def delete_webhook(self, sub_id: str) -> bool:
        cur = self._conn.execute("DELETE FROM webhooks WHERE id = ?", (sub_id,))
        self._conn.commit()
        return cur.rowcount > 0

    def save_rag_chunks(self, chunks: list[RagDocumentChunk]) -> None:
        with self._conn:
            for c in chunks:
                self._conn.execute(
                    """
                    INSERT OR REPLACE INTO rag_chunks (id, doc_id, title, source, chunk_index, content, terms_json, norm, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (c.id, c.doc_id, c.title, c.source, c.chunk_index, c.content, json.dumps(c.terms_freq), c.norm, c.created_at),
                )

    def list_rag_chunks(self) -> list[RagDocumentChunk]:
        rows = self._conn.execute("SELECT * FROM rag_chunks ORDER BY created_at DESC, chunk_index ASC").fetchall()
        return [
            RagDocumentChunk(
                id=r["id"],
                doc_id=r["doc_id"],
                title=r["title"],
                source=r["source"],
                chunk_index=r["chunk_index"],
                content=r["content"],
                terms_freq=json.loads(r["terms_json"]),
                norm=float(r["norm"]),
                created_at=r["created_at"],
            )
            for r in rows
        ]

    def append_memory_turn(self, turn: ConversationTurn) -> ConversationTurn:
        self._conn.execute(
            """
            INSERT INTO conversation_memory (id, session_id, role, content, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (turn.id, turn.session_id, turn.role, turn.content, json.dumps(turn.metadata), turn.created_at or _utc_now()),
        )
        self._conn.commit()
        return turn

    def list_memory_turns(self, session_id: str, limit: int = 30) -> list[ConversationTurn]:
        rows = self._conn.execute(
            "SELECT * FROM conversation_memory WHERE session_id = ? ORDER BY created_at DESC LIMIT ?",
            (session_id, max(1, min(100, limit))),
        ).fetchall()
        return [
            ConversationTurn(
                id=r["id"],
                session_id=r["session_id"],
                role=r["role"],
                content=r["content"],
                metadata=json.loads(r["metadata_json"]),
                created_at=r["created_at"],
            )
            for r in reversed(rows)
        ]

    def clear_memory_turns(self, session_id: str) -> int:
        cur = self._conn.execute("DELETE FROM conversation_memory WHERE session_id = ?", (session_id,))
        self._conn.commit()
        return cur.rowcount

    def save_workflow_run(self, run: dict[str, Any]) -> None:
        self._conn.execute(
            """
            INSERT INTO workflow_runs (id, workflow_id, agent_id, status, state_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                status = excluded.status,
                state_json = excluded.state_json,
                updated_at = excluded.updated_at
            """,
            (
                str(run.get("run_id") or run.get("id")),
                str(run.get("workflow_id") or ""),
                str(run.get("agent_id") or ""),
                str(run.get("status") or "running"),
                json.dumps(run),
                _utc_now(),
            ),
        )
        self._conn.commit()

    def get_workflow_run(self, run_id: str) -> dict[str, Any] | None:
        r = self._conn.execute("SELECT state_json FROM workflow_runs WHERE id = ?", (run_id,)).fetchone()
        if not r:
            return None
        return json.loads(r["state_json"])

    def append_audit_event(self, actor: str, action: str, target: str, outcome: str, detail: str = "") -> None:
        self._conn.execute(
            """
            INSERT INTO platform_audit_events (id, actor, action, target, outcome, detail, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (str(uuid.uuid4()), actor[:64], action[:80], target[:120], outcome[:32], detail[:300], _utc_now()),
        )
        self._conn.commit()

    def list_audit_events(self, limit: int = 50) -> list[dict[str, Any]]:
        rows = self._conn.execute(
            "SELECT * FROM platform_audit_events ORDER BY created_at DESC LIMIT ?",
            (max(1, min(200, limit)),),
        ).fetchall()
        return [dict(r) for r in rows]
