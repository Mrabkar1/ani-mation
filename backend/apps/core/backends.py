from django.contrib.auth.backends import ModelBackend
from django.core.exceptions import PermissionDenied

from .signals import is_locked


class LockoutModelBackend(ModelBackend):
    """Password login (Django admin) refused while the IP+username is locked out."""

    def authenticate(self, request, username=None, password=None, **kwargs):
        if request is not None and is_locked(request, username):
            raise PermissionDenied("Too many failed attempts")
        return super().authenticate(request, username=username, password=password, **kwargs)
