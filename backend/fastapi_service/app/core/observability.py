"""Structured JSON observability, Prometheus metrics exposition, and bounded rate limiting."""
from __future__ import annotations

import json
import logging
import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from .security import redact_sensitive_text


import re

_LOG_CTRL_RE = re.compile(r"[\r\n\t\x00-\x1f\x7f]+|\x1b\[[0-9;]*[a-zA-Z]")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        clean_msg = _LOG_CTRL_RE.sub(" ", record.getMessage()).strip()
        payload = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%S"),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_sensitive_text(clean_msg),
        }
        if hasattr(record, "request_id"):
            payload["request_id"] = getattr(record, "request_id")
        if hasattr(record, "correlation_id"):
            payload["correlation_id"] = getattr(record, "correlation_id")
        if hasattr(record, "trace_id"):
            payload["trace_id"] = getattr(record, "trace_id")
        return json.dumps(payload)


def configure_structured_logging(level: str = "INFO") -> logging.Logger:
    logger = logging.getLogger("kinetix.platform")
    logger.setLevel(getattr(logging, level.upper(), logging.INFO))
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        logger.addHandler(handler)
    return logger


class BoundedRateLimiter:
    """Sliding/fixed window limiter bounded to max_keys to avoid unbounded memory growth."""

    def __init__(self, window_seconds: float = 60.0, max_keys: int = 5000) -> None:
        self.window_seconds = max(1.0, window_seconds)
        self.max_keys = max(50, max_keys)
        self._buckets: dict[str, list[float]] = {}
        self._ops = 0

    def allow(self, key: str, limit: int) -> bool:
        now = time.monotonic()
        self._ops += 1
        if self._ops % 100 == 0 or len(self._buckets) > self.max_keys:
            self._prune(now)
        hits = [t for t in self._buckets.get(key, []) if now - t < self.window_seconds]
        if len(hits) >= max(1, limit):
            self._buckets[key] = hits
            return False
        hits.append(now)
        self._buckets[key] = hits
        return True

    def _prune(self, now: float) -> None:
        stale = [k for k, ts in self._buckets.items() if not ts or now - ts[-1] >= self.window_seconds]
        for k in stale:
            self._buckets.pop(k, None)
        while len(self._buckets) > self.max_keys:
            self._buckets.pop(next(iter(self._buckets)), None)

    def size(self) -> int:
        return len(self._buckets)


@dataclass
class MetricsRegistry:
    started_at: float = field(default_factory=time.time)
    http_requests_total: dict[tuple[str, str, int], int] = field(default_factory=lambda: defaultdict(int))
    http_duration_sum_ms: dict[str, float] = field(default_factory=lambda: defaultdict(float))
    mcp_tool_calls_total: dict[tuple[str, str], int] = field(default_factory=lambda: defaultdict(int))
    ai_tokens_estimated_total: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    rag_queries_total: int = 0
    workflow_runs_total: dict[str, int] = field(default_factory=lambda: defaultdict(int))
    webhook_deliveries_total: dict[str, int] = field(default_factory=lambda: defaultdict(int))

    def record_http(self, method: str, route: str, status: int, duration_ms: float) -> None:
        self.http_requests_total[(method.upper(), route, status)] += 1
        self.http_duration_sum_ms[route] += max(0.0, duration_ms)

    def record_mcp_call(self, tool_name: str, outcome: str) -> None:
        self.mcp_tool_calls_total[(tool_name, outcome)] += 1

    def record_ai_tokens(self, provider: str, tokens: int) -> None:
        self.ai_tokens_estimated_total[provider] += max(0, tokens)

    def record_workflow(self, status: str) -> None:
        self.workflow_runs_total[status] += 1

    def record_webhook(self, outcome: str) -> None:
        self.webhook_deliveries_total[outcome] += 1

    def render_prometheus(self) -> str:
        lines: list[str] = [
            "# HELP kinetix_uptime_seconds Process uptime in seconds",
            "# TYPE kinetix_uptime_seconds gauge",
            f"kinetix_uptime_seconds {round(time.time() - self.started_at, 2)}",
            "# HELP kinetix_http_requests_total Total HTTP requests handled",
            "# TYPE kinetix_http_requests_total counter",
        ]
        for (method, route, status), count in sorted(self.http_requests_total.items()):
            lines.append(
                f'kinetix_http_requests_total{{method="{method}",route="{route}",status="{status}"}} {count}'
            )
        lines.extend(
            [
                "# HELP kinetix_mcp_tool_calls_total Native MCP tool executions",
                "# TYPE kinetix_mcp_tool_calls_total counter",
            ]
        )
        for (tool, outcome), count in sorted(self.mcp_tool_calls_total.items()):
            lines.append(f'kinetix_mcp_tool_calls_total{{tool="{tool}",outcome="{outcome}"}} {count}')
        lines.extend(
            [
                "# HELP kinetix_ai_tokens_estimated_total Estimated AI tokens consumed per provider",
                "# TYPE kinetix_ai_tokens_estimated_total counter",
            ]
        )
        for provider, total in sorted(self.ai_tokens_estimated_total.items()):
            lines.append(f'kinetix_ai_tokens_estimated_total{{provider="{provider}"}} {total}')
        lines.extend(
            [
                "# HELP kinetix_rag_queries_total Total semantic RAG queries executed",
                "# TYPE kinetix_rag_queries_total counter",
                f"kinetix_rag_queries_total {self.rag_queries_total}",
            ]
        )
        for status, count in sorted(self.workflow_runs_total.items()):
            lines.append(f'kinetix_workflow_runs_total{{status="{status}"}} {count}')
        return "\n".join(lines) + "\n"

    def snapshot(self) -> dict[str, Any]:
        return {
            "uptime_seconds": round(time.time() - self.started_at, 2),
            "total_requests": sum(self.http_requests_total.values()),
            "mcp_calls": sum(self.mcp_tool_calls_total.values()),
            "rag_queries": self.rag_queries_total,
            "ai_tokens_by_provider": dict(self.ai_tokens_estimated_total),
            "workflows_by_status": dict(self.workflow_runs_total),
        }
