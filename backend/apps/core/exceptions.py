"""Error envelope compatible with the existing UI.

The React client reads `data.error` (a human readable Persian string) and `data.success`.
Every error is therefore: {"success": false, "error": "<message>", "code": "<machine code>",
"details": {...}?, "request_id": "..."}.
"""
import logging

from django.core.exceptions import PermissionDenied, ValidationError as DjangoValidationError
from django.http import Http404, JsonResponse
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import exception_handler

from .middleware import current_correlation_id, current_request_id, sanitize_log_text

logger = logging.getLogger("kinetix.errors")

MESSAGES = {
    "not_authenticated": "Authentication is required.",
    "authentication_failed": "Your session is invalid or has expired. Please sign in again.",
    "permission_denied": "You do not have permission for this action.",
    "not_found": "Not found.",
    "method_not_allowed": "Method not allowed on this path.",
    "throttled": "Too many requests. Please wait a moment and try again.",
    "parse_error": "Malformed JSON body.",
    "unsupported_media_type": "Unsupported content type.",
}


class BusinessRuleError(exceptions.APIException):
    """A valid request that conflicts with the current state (e.g. not enough stock)."""

    status_code = status.HTTP_409_CONFLICT
    default_code = "conflict"
    default_detail = "The request conflicts with the current state."

    def __init__(self, detail=None, code=None, extra=None, status_code=None):
        super().__init__(detail, code)
        self.extra = extra or {}
        if status_code:
            self.status_code = status_code


class ServiceUnavailable(BusinessRuleError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_code = "service_unavailable"


def _first_message(detail):
    if isinstance(detail, list) and detail:
        return _first_message(detail[0])
    if isinstance(detail, dict) and detail:
        key, val = next(iter(detail.items()))
        msg = _first_message(val)
        return msg if key in ("non_field_errors", "detail") else f"{key}: {msg}"
    return str(detail)


def error_body(message: str, code: str, details=None) -> dict:
    body = {
        "success": False,
        "error": sanitize_log_text(str(message), 320),
        "code": code,
        "request_id": current_request_id(),
        "correlation_id": current_correlation_id(),
    }
    if details:
        body["details"] = details
    return body


def api_exception_handler(exc, context):
    if isinstance(exc, Http404):
        exc = exceptions.NotFound(MESSAGES["not_found"])
    elif isinstance(exc, PermissionDenied):
        exc = exceptions.PermissionDenied()
    elif isinstance(exc, DjangoValidationError):
        exc = exceptions.ValidationError(getattr(exc, "message_dict", None) or exc.messages)

    response = exception_handler(exc, context)
    if response is None:
        logger.exception("Unhandled API error", exc_info=exc)
        return Response(error_body("Internal server error.", "server_error"),
                        status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    if isinstance(exc, exceptions.ValidationError):
        code, message, details = "validation_error", _first_message(response.data), response.data
    else:
        codes = exc.get_codes() if isinstance(exc, exceptions.APIException) else None
        code = codes if isinstance(codes, str) else getattr(exc, "default_code", "error")
        raw = response.data.get("detail") if isinstance(response.data, dict) else response.data
        message = str(raw) if raw else ""
        # DRF's default English messages are replaced with the UI's Persian wording.
        if code in MESSAGES and (not message or message == str(getattr(exc, "default_detail", ""))):
            message = MESSAGES[code]
        details = getattr(exc, "extra", None) or None
    response.data = error_body(message or MESSAGES.get(code, "Error"), code, details)
    return response


def api_404(request, exception=None):
    if request.path.startswith("/api/"):
        return JsonResponse(error_body("API route not found.", "not_found"), status=404)
    return JsonResponse({"detail": "Not found"}, status=404)


def api_500(request):
    return JsonResponse(error_body("Internal server error.", "server_error"), status=500)
