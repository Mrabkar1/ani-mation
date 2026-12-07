import os
from django.conf import settings
from django.db import connection
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.studio import providers


@extend_schema(tags=["system"], summary="Liveness + DB readiness + AI configuration (public, no secrets)")
class HealthView(APIView):
    throttle_classes = []

    def get(self, request):
        try:
            with connection.cursor() as cur:
                cur.execute("SELECT 1")
            db_ok = True
        except Exception:  # pragma: no cover
            db_ok = False
        info = providers.resolve()
        return Response({
            "status": "ok" if db_ok else "degraded", "service": "Kinetix Animation Studio API",
            "version": settings.SPECTACULAR_SETTINGS["VERSION"], "database": connection.vendor,
            "ai": {"configured": info["configured"], "provider": info["provider"], "model": info["model"]},
            "timestamp": timezone.now().isoformat(),
        }, status=200 if db_ok else 503)


@extend_schema(tags=["infrastructure"], summary="FastAPI AI & Control Plane route contract descriptor")
class InfraControlPlaneBridgeView(APIView):
    """Documents & routes /api/v1/* FastAPI control-plane contracts when served via Django."""

    def dispatch(self, request, *args, **kwargs):
        self.route_key = kwargs.pop("route_key", "overview")
        return super().dispatch(request, *args, **kwargs)

    def _descriptor(self, request):
        fastapi_url = os.environ.get("FASTAPI_URL", "http://127.0.0.1:8001")
        return Response({
            "success": True,
            "boundary": "fastapi-control-plane",
            "route": self.route_key,
            "fastapiConfigured": bool(os.environ.get("FASTAPI_URL")),
            "upstreamHint": fastapi_url,
            "djangoResponsibility": ["identity", "rbac", "admin", "audit_logs"],
            "fastapiResponsibility": ["ai_workflows", "mcp_hub", "multi_db_ops", "sse_streaming"],
        })

    def get(self, request, **kwargs):
        return self._descriptor(request)

    def post(self, request, **kwargs):
        return self._descriptor(request)

    def delete(self, request, **kwargs):
        return self._descriptor(request)

