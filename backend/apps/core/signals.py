"""Django admin login: audit every attempt and lock an IP+username after ADMIN_LOGIN_MAX_FAILURES failures (15 min)."""
from django.conf import settings
from django.contrib.auth.signals import user_logged_in, user_login_failed
from django.core.cache import cache
from django.dispatch import receiver

from .audit import audit, client_ip

LOCK_SECONDS = 15 * 60


def lock_key(request, username) -> str:
    return f"admin-login-fail:{client_ip(request)}:{(username or '').lower()}"


def is_locked(request, username) -> bool:
    return cache.get(lock_key(request, username), 0) >= settings.ADMIN_LOGIN_MAX_FAILURES


@receiver(user_login_failed)
def _failed(sender, credentials, request=None, **kwargs):
    if request is None:
        return
    username = credentials.get("username", "")
    key = lock_key(request, username)
    cache.set(key, cache.get(key, 0) + 1, LOCK_SECONDS)
    audit(request, "admin.login_failed", username, severity="warning")


@receiver(user_logged_in)
def _ok(sender, request, user, **kwargs):
    if request is not None and user.is_staff:
        cache.delete(lock_key(request, user.get_username()))
        audit(request, "admin.login", user.get_username())
