import json

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import Client, override_settings
from rest_framework.test import APIClient

from apps.studio.models import GenerationLog
from apps.core.models import AuditLog

pytestmark = pytest.mark.django_db


def test_health(api):
    r = api.get("/api/health")
    assert r.status_code == 200 and r.json()["status"] == "ok" and r.json()["ai"]["configured"] is False


def test_openapi_and_docs(api):
    r = api.get("/api/openapi.json")
    assert r.status_code == 200
    spec = json.loads(r.content)
    assert {"/api/ai/agent", "/api/ai/lip-sync", "/api/ai/background", "/api/ai/decoupage", "/api/projects", "/api/health"} <= {k.rstrip("/") for k in spec["paths"]}
    assert api.get("/api/docs").status_code == 200 and api.get("/api/redoc").status_code == 200


def test_404_envelope(api):
    r = api.get("/api/nope")
    assert r.status_code == 404 and r.json()["success"] is False and r.json()["request_id"]


def test_security_headers(api):
    r = api.get("/api/health")
    assert r["X-Content-Type-Options"] == "nosniff" and r["Referrer-Policy"] and r["X-Request-ID"]


def test_cors_only_for_ui_origin(api):
    ok = api.get("/api/health", HTTP_ORIGIN="http://localhost:5110")
    bad = api.get("/api/health", HTTP_ORIGIN="https://evil.example")
    assert ok["Access-Control-Allow-Origin"] == "http://localhost:5110"
    assert "Access-Control-Allow-Origin" not in bad


def test_ai_throttle_per_ip_and_xff_spoofing_ignored(settings):
    settings.REST_FRAMEWORK = {**settings.REST_FRAMEWORK,
                               "DEFAULT_THROTTLE_RATES": {"anon": "1000/min", "ai_burst": "2/min", "ai_daily": "100/day"}}
    from rest_framework.throttling import SimpleRateThrottle
    SimpleRateThrottle.THROTTLE_RATES = settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
    try:
        body = {"prompt": "hop"}
        # Untrusted direct peer: a forged X-Forwarded-For must not create fresh throttle buckets.
        c = APIClient(REMOTE_ADDR="203.0.113.9")
        codes = [c.post("/api/ai/agent", body, format="json", HTTP_X_FORWARDED_FOR=f"10.9.9.{i}").status_code
                 for i in range(3)]
        assert codes[:2] == [503, 503] and codes[2] == 429
        assert set(GenerationLog.objects.values_list("ip", flat=True)) == {"203.0.113.9"}
        # Trusted proxy (loopback = server.ts): the forwarded client IP is used.
        p = APIClient(REMOTE_ADDR="127.0.0.1")
        r = p.post("/api/ai/agent", body, format="json", HTTP_X_FORWARDED_FOR="198.51.100.7")
        assert r.status_code == 503 and GenerationLog.objects.first().ip == "198.51.100.7"
        r = c.post("/api/ai/agent", body, format="json")
        assert r.status_code == 429 and r.json()["code"] == "throttled" and "throttled" in r.json()["error"]
    finally:
        from django.conf import settings as s
        SimpleRateThrottle.THROTTLE_RATES = s.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]


@override_settings(ADMIN_ALLOWED_NETWORKS=["127.0.0.0/8"])
def test_admin_ip_allowlist():
    assert APIClient(REMOTE_ADDR="8.8.8.8").get("/django-admin/login/").status_code == 403
    assert APIClient(REMOTE_ADDR="127.0.0.1").get("/django-admin/login/").status_code == 200


def test_admin_lockout_and_audit(monkeypatch):
    monkeypatch.setenv("ADMIN_PASSWORD", "a-very-long-test-password")
    call_command("ensure_admin")
    assert get_user_model().objects.get(username="admin").is_superuser
    c = Client(REMOTE_ADDR="127.0.0.1")  # form posts (APIClient defaults to JSON)
    for _ in range(5):
        c.post("/django-admin/login/", {"username": "admin", "password": "wrong"})
    r = c.post("/django-admin/login/", {"username": "admin", "password": "a-very-long-test-password"})
    assert r.status_code == 200 and "_auth_user_id" not in c.session  # locked: correct password refused
    assert AuditLog.objects.filter(action="admin.login_failed").count() >= 5


def test_ensure_admin_rejects_short_password(monkeypatch):
    from django.core.management.base import CommandError
    monkeypatch.setenv("ADMIN_PASSWORD", "short")
    with pytest.raises(CommandError):
        call_command("ensure_admin")
