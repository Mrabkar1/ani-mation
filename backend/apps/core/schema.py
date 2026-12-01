"""OpenAPI: plain APIViews without a serializer are documented as JSON objects (instead of being skipped)."""
from drf_spectacular.openapi import AutoSchema
from drf_spectacular.types import OpenApiTypes


class EnvelopeAutoSchema(AutoSchema):
    def _get_serializer(self):
        view = self.view
        if getattr(view, "serializer_class", None) is None and not hasattr(view, "get_serializer"):
            return None
        return super()._get_serializer()

    def get_request_serializer(self):
        ser = super().get_request_serializer()
        if ser is None and self.method in ("POST", "PUT", "PATCH"):
            return OpenApiTypes.OBJECT
        return ser

    def get_response_serializers(self):
        ser = super().get_response_serializers()
        return OpenApiTypes.OBJECT if ser is None else ser

    def get_operation_id(self):
        op = super().get_operation_id()
        if self.method == "GET" and "{" in self.path and op.endswith("_retrieve"):
            return op[: -len("_retrieve")] + "_detail"
        if self.method == "GET" and "{" not in self.path and op.endswith("_retrieve"):
            return op[: -len("_retrieve")] + "_list"
        return op
