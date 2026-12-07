"""API routes (trailing slash optional). AI paths are the ones the UI already calls."""
from django.contrib import admin
from django.urls import include, path, re_path
from drf_spectacular.views import SpectacularJSONAPIView, SpectacularRedocView, SpectacularSwaggerView

from apps.core import views as core
from apps.studio import views as studio


def r(pattern, view, name):
    return re_path(rf"^{pattern}/?$", view.as_view(), name=name)


api = [
    r("health", core.HealthView, "health"),
    r("ai/status", studio.AIStatusView, "ai-status"),
    r("ai/agent", studio.AgentView, "ai-agent"),
    r("ai/lip-sync", studio.LipSyncView, "ai-lip-sync"),
    r("ai/background", studio.BackgroundView, "ai-background"),
    r("ai/decoupage", studio.DecoupageView, "ai-decoupage"),
    r("projects", studio.ProjectCreateView, "projects"),
    r(r"projects/(?P<project_id>[0-9a-fA-F-]{36})", studio.ProjectDetailView, "project-detail"),
    # FastAPI / Control Plane v1 contract alignment routes
    re_path(r"^v1/security/status/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "security/status"}, name="v1-security-status"),
    re_path(r"^v1/security/bootstrap/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "security/bootstrap"}, name="v1-security-bootstrap"),
    re_path(r"^v1/security/login/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "security/login"}, name="v1-security-login"),
    re_path(r"^v1/overview/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "overview"}, name="v1-overview"),
    re_path(r"^v1/events/stream/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "events/stream"}, name="v1-events-stream"),
    re_path(r"^v1/openapi\.json/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "openapi.json"}, name="v1-openapi"),
    re_path(r"^v1/databases/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "databases"}, name="v1-databases"),
    re_path(r"^v1/databases/migrate/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "databases/migrate"}, name="v1-databases-migrate"),
    re_path(r"^v1/databases/backup/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "databases/backup"}, name="v1-databases-backup"),
    re_path(r"^v1/databases/restore/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "databases/restore"}, name="v1-databases-restore"),
    re_path(r"^v1/databases/(?P<id>[A-Za-z0-9_-]+)/test/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "databases/test"}, name="v1-databases-test"),
    re_path(r"^v1/databases/(?P<id>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "databases/detail"}, name="v1-databases-detail"),
    re_path(r"^v1/mcp/servers/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/servers"}, name="v1-mcp-servers"),
    re_path(r"^v1/mcp/invoke/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/invoke"}, name="v1-mcp-invoke"),
    re_path(r"^v1/mcp/servers/(?P<id>[A-Za-z0-9_-]+)/probe/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/probe"}, name="v1-mcp-probe"),
    re_path(r"^v1/mcp/servers/(?P<id>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/detail"}, name="v1-mcp-detail"),
    re_path(r"^v1/models/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "models"}, name="v1-models"),
    re_path(r"^v1/models/(?P<id>[A-Za-z0-9_-]+)/test/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "models/test"}, name="v1-models-test"),
    re_path(r"^v1/agents/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "agents"}, name="v1-agents"),
    re_path(r"^v1/workflows/run/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "workflows/run"}, name="v1-workflows-run"),
    re_path(r"^v1/workflows/runs/(?P<id>[A-Za-z0-9_-]+)/resolve/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "workflows/resolve"}, name="v1-workflows-resolve"),
    re_path(r"^v1/qa/run/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "qa/run"}, name="v1-qa-run"),
    re_path(r"^openapi\.json$", SpectacularJSONAPIView.as_view(), name="schema"),
    re_path(r"^docs/?$", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger"),
    re_path(r"^redoc/?$", SpectacularRedocView.as_view(url_name="schema"), name="redoc"),
]

admin.site.site_header = "Kinetix Studio admin"
admin.site.site_title = "Kinetix Studio"
admin.site.index_title = "Security log, AI generation log, saved projects"

urlpatterns = [
    path("django-admin/", admin.site.urls),
    path("api/", include(api)),
]

handler404 = "apps.core.exceptions.api_404"
handler500 = "apps.core.exceptions.api_500"
