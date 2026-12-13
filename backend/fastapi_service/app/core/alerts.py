"""Centralized Error Handling, Alert Classification, Deduplication & Health Service for FastAPI."""
from __future__ import annotations

import hashlib
import re
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal

from .security import redact_sensitive_text

SeverityLevel = Literal["critical", "high", "medium", "low", "warning", "info"]
ResolutionStatus = Literal["open", "acknowledged", "assigned", "resolved", "closed"]

_CONTROL_RE = re.compile(r"[\r\n\t\x00-\x1f\x7f]+|\x1b\[[0-9;]*[a-zA-Z]")


def sanitize_log_value(raw: Any, max_len: int = 360) -> str:
    cleaned = _CONTROL_RE.sub(" ", str(raw or "")).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return redact_sensitive_text(cleaned)[:max_len]


@dataclass
class AlertRecord:
    id: str
    error_code: str
    fingerprint: str
    severity: SeverityLevel
    module: str
    endpoint: str
    method: str
    http_status: int | None
    correlation_id: str
    user_actor: str
    message_en: str
    message_fa: str
    probable_cause: str
    recommended_action: str
    stack_trace_masked: str = ""
    status: ResolutionStatus = "open"
    assignee: str = ""
    admin_notes: str = ""
    occurrence_count: int = 1
    first_seen_at: float = field(default_factory=time.time)
    last_seen_at: float = field(default_factory=time.time)
    status_history: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self, include_sensitive: bool = False) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": self.id,
            "errorCode": self.error_code,
            "fingerprint": self.fingerprint,
            "severity": self.severity,
            "module": self.module,
            "endpoint": self.endpoint,
            "method": self.method,
            "httpStatus": self.http_status,
            "correlationId": self.correlation_id,
            "messageEn": self.message_en,
            "messageFa": self.message_fa,
            "probableCause": self.probable_cause,
            "recommendedAction": self.recommended_action,
            "status": self.status,
            "assignee": self.assignee,
            "occurrenceCount": self.occurrence_count,
            "firstSeenAt": self.first_seen_at,
            "lastSeenAt": self.last_seen_at,
            "statusHistory": list(self.status_history),
        }
        if include_sensitive:
            payload["userActor"] = self.user_actor
            payload["stackTrace"] = self.stack_trace_masked
            payload["adminNotes"] = self.admin_notes
        return payload


class CentralErrorAlertService:
    """In-process modular error & alert manager with fingerprint deduplication and RBAC filtering."""

    def __init__(self, cooldown_seconds: float = 120.0, max_records: int = 2000) -> None:
        self.cooldown_seconds = cooldown_seconds
        self.max_records = max_records
        self._records: dict[str, AlertRecord] = {}

    def capture(
        self,
        *,
        condition_type: str,
        severity: SeverityLevel,
        module: str,
        endpoint: str = "",
        method: str = "",
        http_status: int | None = None,
        correlation_id: str = "",
        user_actor: str = "anonymous",
        message_en: str,
        message_fa: str = "خطای سیستم ثبت شد.",
        probable_cause: str = "Unexpected operational anomaly.",
        recommended_action: str = "Inspect module diagnostics with Correlation ID.",
        stack_trace: str = "",
    ) -> AlertRecord:
        safe_module = sanitize_log_value(module, 64) or "core"
        safe_endpoint = sanitize_log_value(endpoint, 160)
        safe_corr = sanitize_log_value(correlation_id or uuid.uuid4().hex, 64)
        fp_src = f"{safe_module}|{condition_type}|{http_status or 'none'}|{safe_endpoint}"
        fp = hashlib.sha256(fp_src.encode("utf-8")).hexdigest()[:20]
        now = time.time()

        for rec in self._records.values():
            if rec.fingerprint == fp and rec.status in ("open", "acknowledged", "assigned"):
                rec.occurrence_count += 1
                rec.last_seen_at = now
                rec.correlation_id = safe_corr
                if rec.occurrence_count >= 5 and rec.severity in ("low", "warning", "medium"):
                    rec.severity = "high"
                    rec.status_history.append(
                        {"at": now, "actor": "alert-engine", "action": "auto_escalated", "toStatus": rec.status}
                    )
                return rec

        err_id = f"err-{uuid.uuid4().hex[:12]}"
        err_code = f"ERR-PY-{uuid.uuid4().hex[:6].upper()}"
        rec = AlertRecord(
            id=err_id,
            error_code=err_code,
            fingerprint=fp,
            severity=severity,
            module=safe_module,
            endpoint=safe_endpoint,
            method=sanitize_log_value(method, 16).upper(),
            http_status=http_status,
            correlation_id=safe_corr,
            user_actor=sanitize_log_value(user_actor, 64),
            message_en=sanitize_log_value(message_en, 320),
            message_fa=sanitize_log_value(message_fa, 320),
            probable_cause=sanitize_log_value(probable_cause, 320),
            recommended_action=sanitize_log_value(recommended_action, 320),
            stack_trace_masked=redact_sensitive_text(stack_trace)[:4000],
            first_seen_at=now,
            last_seen_at=now,
            status_history=[{"at": now, "actor": safe_module, "action": "created", "toStatus": "open"}],
        )
        self._records[err_id] = rec
        if len(self._records) > self.max_records:
            oldest_id = min(self._records, key=lambda k: self._records[k].last_seen_at)
            self._records.pop(oldest_id, None)
        return rec

    def update_status(
        self,
        alert_id: str,
        *,
        status: ResolutionStatus,
        actor: str,
        assignee: str | None = None,
        admin_notes: str | None = None,
    ) -> AlertRecord | None:
        target = self._records.get(alert_id)
        if not target:
            target = next((r for r in self._records.values() if r.error_code == alert_id), None)
        if not target:
            return None
        now = time.time()
        prev = target.status
        target.status = status
        if assignee is not None:
            target.assignee = sanitize_log_value(assignee, 64)
        if admin_notes is not None:
            target.admin_notes = redact_sensitive_text(admin_notes)[:1200]
        target.status_history.append(
            {"at": now, "actor": sanitize_log_value(actor, 64), "action": "status_updated", "fromStatus": prev, "toStatus": status}
        )
        return target

    def overview(self, *, include_sensitive: bool = False) -> dict[str, Any]:
        items = sorted(self._records.values(), key=lambda r: r.last_seen_at, reverse=True)
        active = [r for r in items if r.status in ("open", "acknowledged", "assigned")]
        return {
            "summary": {
                "totalEvents": len(items),
                "activeAlerts": len(active),
                "criticalOpen": sum(1 for r in active if r.severity == "critical"),
                "highOpen": sum(1 for r in active if r.severity == "high"),
            },
            "alerts": [r.to_dict(include_sensitive=include_sensitive) for r in items[:80]],
        }
