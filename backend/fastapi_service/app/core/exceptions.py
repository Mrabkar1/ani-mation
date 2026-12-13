"""Standardized platform domain exceptions."""
from __future__ import annotations


class PlatformError(Exception):
    def __init__(self, message: str, *, code: str = "platform_error", status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code


class UnauthorizedError(PlatformError):
    def __init__(self, message: str = "Authentication required") -> None:
        super().__init__(message, code="unauthorized", status_code=401)


class ForbiddenError(PlatformError):
    def __init__(self, message: str = "Insufficient permissions") -> None:
        super().__init__(message, code="forbidden", status_code=403)


class NotFoundError(PlatformError):
    def __init__(self, message: str = "Resource not found") -> None:
        super().__init__(message, code="not_found", status_code=404)


class RateLimitError(PlatformError):
    def __init__(self, message: str = "Rate limit exceeded") -> None:
        super().__init__(message, code="rate_limited", status_code=429)
