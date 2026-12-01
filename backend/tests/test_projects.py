import uuid

import pytest

from apps.studio.models import StudioProject

pytestmark = pytest.mark.django_db
PROJECT = {"id": "proj-1", "name": "Neo", "scenes": [{"id": "s1", "layers": []}], "fps": 24}


def test_save_load_update_roundtrip(api):
    r = api.post("/api/projects", {"name": "Neo", "data": PROJECT}, format="json")
    assert r.status_code == 201
    pid, ver = r.json()["id"], r.json()["version"]
    assert ver == 1 and r.json()["sizeBytes"] > 0
    got = api.get(f"/api/projects/{pid}").json()
    assert got["data"] == PROJECT and got["name"] == "Neo"
    changed = {**PROJECT, "fps": 30}
    r = api.put(f"/api/projects/{pid}", {"name": "Neo 2", "data": changed, "version": 1}, format="json")
    assert r.status_code == 200 and r.json()["version"] == 2
    assert api.get(f"/api/projects/{pid}/").json()["data"]["fps"] == 30


def test_stale_version_conflicts(api):
    pid = api.post("/api/projects", {"name": "N", "data": PROJECT}, format="json").json()["id"]
    api.put(f"/api/projects/{pid}", {"name": "N", "data": PROJECT, "version": 1}, format="json")
    r = api.put(f"/api/projects/{pid}", {"name": "N", "data": PROJECT, "version": 1}, format="json")
    assert r.status_code == 409 and r.json()["code"] == "version_conflict"
    assert r.json()["details"]["currentVersion"] == 2


@pytest.mark.parametrize("data", [[], {"scenes": []}, {"name": "x"}, "text"])
def test_rejects_non_projects(api, data):
    r = api.post("/api/projects", {"name": "x", "data": data}, format="json")
    assert r.status_code == 400 and r.json()["code"] == "validation_error"


def test_size_limit(api, settings):
    settings.PROJECT_MAX_BYTES = 2000
    r = api.post("/api/projects", {"name": "big", "data": {**PROJECT, "blob": "x" * 3000}}, format="json")
    assert r.status_code == 400 and "limit" in r.json()["error"]


def test_unknown_and_malformed_ids(api):
    assert api.get(f"/api/projects/{uuid.uuid4()}").status_code == 404
    assert api.put(f"/api/projects/{uuid.uuid4()}", {"name": "x", "data": PROJECT}, format="json").status_code == 404
    assert api.get("/api/projects/not-a-uuid").status_code == 404


def test_no_listing_endpoint(api):
    api.post("/api/projects", {"name": "secret", "data": PROJECT}, format="json")
    r = api.get("/api/projects")
    assert r.status_code == 405 and "secret" not in r.content.decode()
    assert StudioProject.objects.count() == 1


def test_write_throttle(api, settings):
    from rest_framework.throttling import SimpleRateThrottle
    old = SimpleRateThrottle.THROTTLE_RATES
    SimpleRateThrottle.THROTTLE_RATES = {**old, "project_write": "2/min"}
    try:
        codes = [api.post("/api/projects", {"name": "n", "data": PROJECT}, format="json").status_code for _ in range(3)]
        assert codes == [201, 201, 429]
    finally:
        SimpleRateThrottle.THROTTLE_RATES = old
