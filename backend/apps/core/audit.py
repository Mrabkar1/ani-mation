import logging

from .middleware import current_request_id
from .models import AuditLog

logger = logging.getLogger("kinetix.audit")


def client_ip(request):
    if request is None:
        return None
    return request.META.get("REMOTE_ADDR") or None


def audit(request, action: str, target: str = "", details: str = "", severity: str = "info", actor: str | None = None):
    user = getattr(request, "user", None) if request is not None else None
    if user is not None and not getattr(user, "is_authenticated", False):
        user = None
    if actor is None:
        actor = (f"{user.get_username()} ({user.pk})" if user else (client_ip(request) or "system"))
    entry = AuditLog.objects.create(user=user, actor=str(actor)[:120], action=action[:200], target=str(target)[:200],
                                    details=str(details)[:2000], severity=severity, ip=client_ip(request),
                                    request_id=current_request_id())
    logger.log(logging.WARNING if severity != "info" else logging.INFO, "audit %s | %s | %s", action, actor, target)
    return entry
