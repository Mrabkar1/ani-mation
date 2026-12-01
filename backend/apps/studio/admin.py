from django.contrib import admin

from .models import GenerationLog, StudioProject


@admin.register(GenerationLog)
class GenerationLogAdmin(admin.ModelAdmin):
    list_display = ("at", "kind", "status", "provider", "model", "latency_ms", "items", "dropped", "ip")
    list_filter = ("status", "kind", "provider")
    search_fields = ("request_id", "ip", "error")
    readonly_fields = [f.name for f in GenerationLog._meta.fields]

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(StudioProject)
class StudioProjectAdmin(admin.ModelAdmin):
    list_display = ("name", "updated_at", "version", "size_bytes", "ip", "id")
    search_fields = ("name", "id")
    readonly_fields = ("id", "name", "size_bytes", "version", "created_at", "updated_at", "ip", "data")

    def has_add_permission(self, request):
        return False
