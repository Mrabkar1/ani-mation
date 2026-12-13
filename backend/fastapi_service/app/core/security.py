"""Production security primitives: RBAC, JWT HS256, Scoped API keys, Scrypt hashing, SSRF & secret redaction."""
from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import time
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse

RoleName = Literal["viewer", "operator", "admin"]

ROLE_WEIGHT: dict[str, int] = {"viewer": 1, "operator": 2, "admin": 3}

ROLE_PERMISSIONS: dict[str, tuple[str, ...]] = {
    "viewer": ("overview:read", "rag:search", "mcp:read", "metrics:read"),
    "operator": (
        "overview:read",
        "rag:search",
        "rag:write",
        "mcp:read",
        "mcp:invoke",
        "workflows:run",
        "workflows:approve",
        "webhooks:manage",
        "flags:manage",
        "metrics:read",
    ),
    "admin": ("*",),
}

_BLOCKED_METADATA_HOSTS = {"169.254.169.254", "metadata.google.internal", "metadata", "0.0.0.0"}


@dataclass(frozen=True)
class SecurityPrincipal:
    subject: str
    role: RoleName
    org_id: str = "org-default"
    auth_method: str = "jwt"
    exp: int = 0


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64)
    return f"scrypt:{salt}:{derived.hex()}"


def verify_password(password: str, stored: str) -> bool:
    parts = stored.split(":")
    if len(parts) != 3 or parts[0] != "scrypt":
        return False
    _, salt, expected_hex = parts
    derived = hashlib.scrypt(password.encode("utf-8"), salt=salt.encode("utf-8"), n=16384, r=8, p=1, dklen=64)
    return hmac.compare_digest(derived.hex(), expected_hex)


def hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


def generate_scoped_api_key(prefix: str = "kx_live") -> tuple[str, str, str]:
    raw_secret = f"{prefix}_{secrets.token_urlsafe(24)}"
    key_prefix = raw_secret[:14]
    return raw_secret, key_prefix, hash_api_key(raw_secret)


def sign_jwt(subject: str, role: RoleName, secret: str, org_id: str = "org-default", ttl_seconds: int = 43200) -> str:
    now = int(time.time())
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode("utf-8"))
    payload = _b64url_encode(
        json.dumps(
            {"sub": subject, "role": role, "org_id": org_id, "iat": now, "exp": now + ttl_seconds},
            separators=(",", ":"),
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("utf-8")
    sig = _b64url_encode(hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest())
    return f"{header}.{payload}.{sig}"


def verify_jwt(token: str, secret: str) -> SecurityPrincipal | None:
    if not token or token.count(".") != 2:
        return None
    header_b64, payload_b64, sig_b64 = token.split(".")
    signing_input = f"{header_b64}.{payload_b64}".encode("utf-8")
    expected_sig = _b64url_encode(hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest())
    if not hmac.compare_digest(sig_b64, expected_sig):
        return None
    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except Exception:
        return None
    exp = int(payload.get("exp") or 0)
    role = payload.get("role")
    if exp < int(time.time()) or role not in ROLE_WEIGHT:
        return None
    return SecurityPrincipal(
        subject=str(payload.get("sub") or "unknown"),
        role=role,
        org_id=str(payload.get("org_id") or "org-default"),
        auth_method="jwt",
        exp=exp,
    )


def has_role_at_least(actual: str, required: str) -> bool:
    return ROLE_WEIGHT.get(actual, 0) >= ROLE_WEIGHT.get(required, 99)


def has_permission(role: str, permission: str) -> bool:
    perms = ROLE_PERMISSIONS.get(role, ())
    return "*" in perms or permission in perms


def validate_external_url(
    raw_url: str,
    *,
    allow_internal_scheme: bool = False,
    allowed_hosts: tuple[str, ...] = (),
) -> tuple[bool, str, str]:
    trimmed = (raw_url or "").strip()
    if not trimmed:
        return False, "", "URL is required"
    if allow_internal_scheme and trimmed == "internal://kinetix-studio-mcp":
        return True, trimmed, ""
    parsed = urlparse(trimmed)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        return False, "", "Only http/https URLs with a valid hostname are permitted"
    host = parsed.hostname.lower()
    if host in _BLOCKED_METADATA_HOSTS or host.startswith("169.254."):
        return False, "", "Metadata/link-local addresses are blocked by SSRF policy"
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        is_private = ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_unspecified
    except ValueError:
        is_private = host in {"localhost", "ip6-localhost"}
    allow_local_dev = os.getenv("ENVIRONMENT", "development") != "production"
    if is_private and host not in allowed_hosts and not allow_local_dev:
        return False, "", "Private or loopback addresses require explicit allowlist in production"
    if allowed_hosts and host not in allowed_hosts:
        return False, "", f"Host '{host}' is not in MCP_ALLOWED_HOSTS allowlist"
    return True, trimmed, ""


def redact_sensitive_text(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"AIza[0-9A-Za-z\-_]{20,}", "[REDACTED_GEMINI_KEY]", text)
    text = re.sub(r"sk-[0-9A-Za-z\-_]{16,}", "[REDACTED_API_KEY]", text)
    text = re.sub(r"kx_live_[0-9A-Za-z\-_]{10,}", "[REDACTED_KX_KEY]", text)
    text = re.sub(r"(Bearer\s+)[A-Za-z0-9._\-]{12,}", r"\1[REDACTED_TOKEN]", text, flags=re.IGNORECASE)
    return text
