from django.conf import settings
from django.db import models


class AuditLog(models.Model):
    """Security & business audit trail (admin panel → security log)."""

    SEVERITIES = [("info", "info"), ("warning", "warning"), ("critical", "critical")]

    at = models.DateTimeField(auto_now_add=True, db_index=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                             related_name="+")
    actor = models.CharField(max_length=120)
    action = models.CharField(max_length=200, db_index=True)
    target = models.CharField(max_length=200, blank=True)
    details = models.TextField(blank=True)
    severity = models.CharField(max_length=10, choices=SEVERITIES, default="info", db_index=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    request_id = models.CharField(max_length=64, blank=True)

    class Meta:
        ordering = ["-at", "-id"]

    def as_ui(self):
        return {"id": f"AUD-{self.pk}", "timestamp": self.at.isoformat(), "actor": self.actor, "action": self.action,
                "target": self.target, "details": self.details, "severity": self.severity}
