import uuid

from django.db import models


class GenerationLog(models.Model):
    """One row per AI request: usage/cost and failure monitoring. Prompts are not stored (only their length)."""

    KINDS = [("agent", "agent"), ("lip_sync", "lip_sync"), ("background", "background"), ("decoupage", "decoupage")]
    STATUSES = [("ok", "ok"), ("rule_based", "rule_based"), ("not_configured", "not_configured"),
                ("ai_error", "ai_error"), ("empty", "empty")]

    at = models.DateTimeField(auto_now_add=True, db_index=True)
    kind = models.CharField(max_length=20, choices=KINDS)
    status = models.CharField(max_length=20, choices=STATUSES, db_index=True)
    provider = models.CharField(max_length=40, blank=True)
    model = models.CharField(max_length=80, blank=True)
    latency_ms = models.PositiveIntegerField(default=0)
    prompt_chars = models.PositiveIntegerField(default=0)
    items = models.PositiveSmallIntegerField(default=0)  # commands / shots / phonemes / shapes returned
    dropped = models.PositiveSmallIntegerField(default=0)  # model items rejected by validation
    error = models.CharField(max_length=200, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    request_id = models.CharField(max_length=64, blank=True)

    class Meta:
        ordering = ["-at", "-id"]


class StudioProject(models.Model):
    """A saved studio project. No accounts in this app: the random UUID is the capability (like a share link);
    there is no listing endpoint, so a project can only be read by whoever holds its id."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    data = models.JSONField()
    size_bytes = models.PositiveIntegerField(default=0)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)
    ip = models.GenericIPAddressField(null=True, blank=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        return f"{self.name} ({self.id})"
