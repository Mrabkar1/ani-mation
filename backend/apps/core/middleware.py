"""Request context: request id, timing and access logging (basic monitoring)."""
import contextvars
import logging
import re
import time
import uuid

_request_id = contextvars.ContextVar("request_id", default="-")
_correlation_id = contextvars.ContextVar("correlation_id", default="-")
_LOG_CTRL_RE = re.compile(r"[\r\n\t\x00-\x1f\x7f]+")
logger = logging.getLogger("kinetix.access")


def current_request_id() -> str:
    return _request_id.get()


def current_correlation_id() -> str:
    return _correlation_id.get()


def sanitize_log_text(raw: str, max_len: int = 240) -> str:
    return _LOG_CTRL_RE.sub(" ", str(raw or "")).strip()[:max_len]


class RequestIdLogFilter(logging.Filter):
    def filter(self, record):
        record.request_id = _request_id.get()
        record.correlation_id = _correlation_id.get()
        return True


class RequestContextMiddleware:
    SLOW_MS = 1000

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        incoming_req = request.headers.get("X-Request-ID", "")
        incoming_corr = request.headers.get("X-Correlation-ID", "")
        rid = incoming_req[:64] if incoming_req and incoming_req.replace("-", "").replace("_", "").isalnum() else uuid.uuid4().hex[:16]
        cid = incoming_corr[:64] if incoming_corr and incoming_corr.replace("-", "").replace("_", "").isalnum() else rid
        t_req = _request_id.set(rid)
        t_corr = _correlation_id.set(cid)
        start = time.perf_counter()
        try:
            response = self.get_response(request)
        finally:
            elapsed = (time.perf_counter() - start) * 1000
            _request_id.reset(t_req)
            _correlation_id.reset(t_corr)
        response["X-Request-ID"] = rid
        response["X-Correlation-ID"] = cid
        response["X-Response-Time-ms"] = f"{elapsed:.1f}"
        if request.path.startswith("/api/"):
            level = logging.WARNING if elapsed > self.SLOW_MS or response.status_code >= 500 else logging.INFO
            logger.log(
                level,
                "%s %s -> %s %.1fms user=%s",
                sanitize_log_text(request.method, 16),
                sanitize_log_text(request.get_full_path(), 200),
                response.status_code,
                elapsed,
                sanitize_log_text(getattr(getattr(request, "user", None), "username", None) or "-", 64),
                extra={"request_id": rid, "correlation_id": cid},
            )
        return response


class TrustedProxyMiddleware:
    """Real client IP behind the site's own proxy (the Vite server on :5104).

    Only when the direct peer is a trusted proxy (TRUSTED_PROXY_IPS, default loopback) is X-Forwarded-For
    honoured; the right-most untrusted hop becomes REMOTE_ADDR. The header is then removed so DRF throttling
    (which otherwise keys on the raw, client-controllable X-Forwarded-For) uses the verified address.
    """

    def __init__(self, get_response):
        from django.conf import settings

        self.get_response = get_response
        self.trusted = set(getattr(settings, "TRUSTED_PROXY_IPS", ["127.0.0.1", "::1"]))

    def __call__(self, request):
        meta = request.META
        xff = meta.pop("HTTP_X_FORWARDED_FOR", "")
        if xff and meta.get("REMOTE_ADDR") in self.trusted:
            hops = [h.strip() for h in xff.split(",") if h.strip()]
            for hop in reversed(hops):
                if hop not in self.trusted:
                    meta["REMOTE_ADDR"] = hop.removeprefix("::ffff:")[:45]
                    break
        return self.get_response(request)


class AdminAccessMiddleware:
    """Django admin (/django-admin/) only from ADMIN_ALLOWED_NETWORKS (runs after TrustedProxyMiddleware,
    so REMOTE_ADDR is the real client). Everything else passes through untouched."""

    def __init__(self, get_response):
        import ipaddress

        from django.conf import settings

        self.get_response = get_response
        self.networks = [ipaddress.ip_network(n.strip(), strict=False) for n in settings.ADMIN_ALLOWED_NETWORKS if n.strip()]
        self._ip = ipaddress.ip_address

    def __call__(self, request):
        if self.networks and request.path.startswith("/django-admin"):
            try:
                ip = self._ip(request.META.get("REMOTE_ADDR", "").removeprefix("::ffff:"))
                allowed = any(ip in n for n in self.networks)
            except ValueError:
                allowed = False
            if not allowed:
                from django.http import HttpResponseForbidden

                logger.warning("blocked django-admin access from %s", request.META.get("REMOTE_ADDR"))
                return HttpResponseForbidden("Forbidden")
        return self.get_response(request)
