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
