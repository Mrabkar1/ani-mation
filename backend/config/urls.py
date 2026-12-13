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
    re_path(r"^v1/gateway/policies/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "gateway/policies"}, name="v1-gateway-policies"),
    re_path(r"^v1/gateway/approvals/(?P<id>[A-Za-z0-9_-]+)/resolve/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "gateway/approvals/resolve"}, name="v1-gateway-approvals-resolve"),
    re_path(r"^v1/db-intel/schema/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "db-intel/schema"}, name="v1-db-intel-schema"),
    re_path(r"^v1/db-intel/analyze/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "db-intel/analyze"}, name="v1-db-intel-analyze"),
    re_path(r"^v1/db-intel/query/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "db-intel/query"}, name="v1-db-intel-query"),
    re_path(r"^v1/multimodal/analyze/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "multimodal/analyze"}, name="v1-multimodal-analyze"),
    re_path(r"^v1/quality/evaluate/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "quality/evaluate"}, name="v1-quality-evaluate"),
    re_path(r"^v1/qa/run/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "qa/run"}, name="v1-qa-run"),
    re_path(r"^v1/copilot/tools/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "copilot/tools"}, name="v1-copilot-tools"),
    re_path(r"^v1/copilot/chat/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "copilot/chat"}, name="v1-copilot-chat"),
    re_path(r"^v1/copilot/analyze/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "copilot/analyze"}, name="v1-copilot-analyze"),
    re_path(r"^v1/copilot/feedback/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "copilot/feedback"}, name="v1-copilot-feedback"),
    re_path(r"^v1/reverse-engineering/jobs/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/jobs"}, name="v1-re-jobs"),
    re_path(r"^v1/reverse-engineering/upload/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/upload"}, name="v1-re-upload"),
    re_path(r"^v1/reverse-engineering/jobs/(?P<id>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/job"}, name="v1-re-job"),
    re_path(r"^v1/reverse-engineering/jobs/(?P<id>[A-Za-z0-9_-]+)/media/(?P<fileName>[A-Za-z0-9._-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/media"}, name="v1-re-media"),
    re_path(r"^v1/reverse-engineering/jobs/(?P<id>[A-Za-z0-9_-]+)/analyze/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/analyze"}, name="v1-re-analyze"),
    re_path(r"^v1/reverse-engineering/jobs/(?P<id>[A-Za-z0-9_-]+)/pause/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/pause"}, name="v1-re-pause"),
    re_path(r"^v1/reverse-engineering/jobs/(?P<id>[A-Za-z0-9_-]+)/refine-mask/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/refine-mask"}, name="v1-re-refine-mask"),
    re_path(r"^v1/reverse-engineering/jobs/(?P<id>[A-Za-z0-9_-]+)/reanimate/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "reverse-engineering/reanimate"}, name="v1-re-reanimate"),
    re_path(r"^v1/lens/analyze/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "lens/analyze"}, name="v1-lens-analyze"),
    re_path(r"^v1/lens/feedback/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "lens/feedback"}, name="v1-lens-feedback"),
    re_path(r"^v1/lens/profile/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "lens/profile"}, name="v1-lens-profile"),
    re_path(r"^v1/mcp/rpc/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/rpc"}, name="v1-mcp-rpc"),
    re_path(r"^v1/mcp/resources/read/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/resources/read"}, name="v1-mcp-resources-read"),
    re_path(r"^v1/mcp/prompts/get/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "mcp/prompts/get"}, name="v1-mcp-prompts-get"),
    re_path(r"^v1/rag/documents/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "rag/documents"}, name="v1-rag-documents"),
    re_path(r"^v1/rag/documents/(?P<docId>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "rag/documents/detail"}, name="v1-rag-documents-detail"),
    re_path(r"^v1/rag/search/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "rag/search"}, name="v1-rag-search"),
    re_path(r"^v1/memory/sessions/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "memory/sessions"}, name="v1-memory-sessions"),
    re_path(r"^v1/memory/turns/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "memory/turns"}, name="v1-memory-turns"),
    re_path(r"^v1/memory/sessions/(?P<sessionId>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "memory/sessions/detail"}, name="v1-memory-sessions-detail"),
    re_path(r"^v1/platform/overview/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/overview"}, name="v1-platform-overview"),
    re_path(r"^v1/platform/feature-flags/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/feature-flags"}, name="v1-platform-flags"),
    re_path(r"^v1/platform/api-keys/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/api-keys"}, name="v1-platform-api-keys"),
    re_path(r"^v1/platform/api-keys/(?P<id>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/api-keys/detail"}, name="v1-platform-api-keys-detail"),
    re_path(r"^v1/platform/webhooks/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/webhooks"}, name="v1-platform-webhooks"),
    re_path(r"^v1/platform/webhooks/(?P<id>[A-Za-z0-9_-]+)/test/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/webhooks/test"}, name="v1-platform-webhooks-test"),
    re_path(r"^v1/platform/webhooks/(?P<id>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "platform/webhooks/detail"}, name="v1-platform-webhooks-detail"),
    re_path(r"^errors/report/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "errors/report"}, name="errors-report"),
    re_path(r"^v1/health/system/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "health/system"}, name="v1-health-system"),
    re_path(r"^v1/alerts/overview/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/overview"}, name="v1-alerts-overview"),
    re_path(r"^v1/alerts/channels/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/channels"}, name="v1-alerts-channels"),
    re_path(r"^v1/alerts/rules/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/rules"}, name="v1-alerts-rules"),
    re_path(r"^v1/alerts/test-notify/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/test-notify"}, name="v1-alerts-test-notify"),
    re_path(r"^v1/alerts/purge/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/purge"}, name="v1-alerts-purge"),
    re_path(r"^v1/alerts/(?P<id>[A-Za-z0-9_-]+)/status/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/status"}, name="v1-alerts-status"),
    re_path(r"^v1/alerts/(?P<id>[A-Za-z0-9_-]+)/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "alerts/detail"}, name="v1-alerts-detail"),
    re_path(r"^v1/metrics/?$", core.InfraControlPlaneBridgeView.as_view(), {"route_key": "metrics"}, name="v1-metrics"),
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
