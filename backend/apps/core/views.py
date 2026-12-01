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
