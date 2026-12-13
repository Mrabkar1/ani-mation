"""Event-driven outbound Webhook subscription & HMAC-SHA256 signed dispatch service."""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any

from ..core.observability import MetricsRegistry
from ..core.security import validate_external_url
from ..models.domain import WebhookSubscription
from ..repositories.base import PlatformRepository


class WebhookService:
    def __init__(
        self,
        repo: PlatformRepository,
        metrics: MetricsRegistry,
        *,
        allowed_hosts: tuple[str, ...] = (),
    ) -> None:
        self.repo = repo
        self.metrics = metrics
        self.allowed_hosts = allowed_hosts

    def register(
        self,
        *,
        url: str,
        events: list[str],
        org_id: str = "org-default",
        actor: str = "operator",
    ) -> tuple[bool, WebhookSubscription | None, str | None, str]:
        ok, normalized, err = validate_external_url(url, allowed_hosts=self.allowed_hosts)
        if not ok:
            return False, None, None, err

        raw_secret = f"whsec_{secrets.token_hex(20)}"
        secret_hash = hashlib.sha256(raw_secret.encode("utf-8")).hexdigest()
        sub = WebhookSubscription(
            id=f"wh-{uuid.uuid4().hex[:10]}",
            org_id=org_id,
            url=normalized,
            events=[str(e).strip()[:64] for e in events if str(e).strip()] or ["*"],
            secret_hash=secret_hash,
            enabled=True,
            last_status="registered",
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        saved = self.repo.save_webhook(sub)
        self.repo.append_audit_event(actor, "webhook.register", saved.id, "success", saved.url)
        return True, saved, raw_secret, ""

    def list_subscriptions(self) -> list[WebhookSubscription]:
        return self.repo.list_webhooks()

    def delete_subscription(self, sub_id: str, actor: str = "operator") -> bool:
        ok = self.repo.delete_webhook(sub_id)
        self.repo.append_audit_event(actor, "webhook.delete", sub_id, "success" if ok else "not_found")
        return ok

    @staticmethod
    def sign_payload(secret_key: str, payload: dict[str, Any]) -> str:
        body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
        return hmac.new(secret_key.encode("utf-8"), body, hashlib.sha256).hexdigest()

    def prepare_delivery(self, event_type: str, payload: dict[str, Any]) -> list[dict[str, Any]]:
        deliveries: list[dict[str, Any]] = []
        for sub in self.repo.list_webhooks():
            if not sub.enabled:
                continue
            if "*" in sub.events or event_type in sub.events:
                sig = self.sign_payload(sub.secret_hash, {"event": event_type, "payload": payload})
                self.metrics.record_webhook("queued")
                deliveries.append(
                    {
                        "webhook_id": sub.id,
                        "url": sub.url,
                        "event": event_type,
                        "signature_header": f"sha256={sig}",
                    }
                )
        return deliveries
