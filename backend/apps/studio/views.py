"""Kinetix studio API. Paths/shapes are the ones the UI already calls (/api/ai/agent, /lip-sync, /background,
/decoupage), plus /api/ai/status and project save/load (/api/projects).

Removed on purpose: the old Node server answered every AI route with canned, prompt-independent output when no key
was configured or the model failed. Now: 503 ai_not_configured | 502 ai_error | 400 validation_error.
Lip-sync is the exception: without a model it uses a deterministic letter->viseme method, labelled
`method: "rule-based"` in the response."""
import json
import logging
import re
import time
import uuid

from django.conf import settings
from drf_spectacular.utils import OpenApiExample, extend_schema
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from apps.core.audit import client_ip
from apps.core.exceptions import error_body
from apps.core.middleware import current_request_id

from . import lipsync, prompts, providers
from .commands import HEX, clamp, convert, hex_or
from .models import GenerationLog, StudioProject
from .schemas import AgentPlan, BackgroundResult, DecoupageResult, LipSyncResult

logger = logging.getLogger("kinetix.studio")
PATH_D = re.compile(r"^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+\-]+$")


class AIBurstThrottle(AnonRateThrottle):
    scope = "ai_burst"


class AIDailyThrottle(AnonRateThrottle):
    scope = "ai_daily"


class ProjectWriteThrottle(AnonRateThrottle):
    scope = "project_write"


def _max_chars():
    return settings.AI_PROMPT_MAX_CHARS


# ---- request serializers -------------------------------------------------------------------------------------
class LayerRefSerializer(serializers.Serializer):
    id = serializers.CharField(max_length=120)
    name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    type = serializers.CharField(max_length=30, required=False, allow_blank=True)


class ProjectContextSerializer(serializers.Serializer):
    fps = serializers.IntegerField(required=False, min_value=1, max_value=120)
    totalFrames = serializers.IntegerField(required=False, min_value=1, max_value=100000)
    width = serializers.IntegerField(required=False, min_value=1, max_value=10000)
    height = serializers.IntegerField(required=False, min_value=1, max_value=10000)
    layers = LayerRefSerializer(many=True, required=False, max_length=200)


class AgentRequestSerializer(serializers.Serializer):
    prompt = serializers.CharField(trim_whitespace=True)
    activeLayerId = serializers.CharField(required=False, allow_blank=True, allow_null=True, max_length=120)
    currentFrame = serializers.IntegerField(required=False, default=0, min_value=0, max_value=100000)
    language = serializers.ChoiceField(choices=["en", "fa"], required=False, default="en")
    projectContext = ProjectContextSerializer(required=False, allow_null=True)

    def validate_prompt(self, v):
        if len(v) > _max_chars():
            raise serializers.ValidationError(f"prompt is longer than {_max_chars()} characters")
        return v


class LipSyncRequestSerializer(serializers.Serializer):
    text = serializers.CharField(trim_whitespace=True)
    fps = serializers.IntegerField(required=False, default=24, min_value=1, max_value=120)
    startFrame = serializers.IntegerField(required=False, default=0, min_value=0, max_value=100000)

    def validate_text(self, v):
        if len(v) > _max_chars():
            raise serializers.ValidationError(f"text is longer than {_max_chars()} characters")
        return v


class BackgroundRequestSerializer(serializers.Serializer):
    prompt = serializers.CharField(trim_whitespace=True)
    language = serializers.ChoiceField(choices=["en", "fa"], required=False, default="en")

    def validate_prompt(self, v):
        if len(v) > _max_chars():
            raise serializers.ValidationError(f"prompt is longer than {_max_chars()} characters")
        return v


class DecoupageRequestSerializer(serializers.Serializer):
    scriptPrompt = serializers.CharField(trim_whitespace=True)
    directorStyle = serializers.CharField(required=False, default="Cinematic Standard", max_length=120)
    fps = serializers.IntegerField(required=False, default=24, min_value=1, max_value=120)
    language = serializers.ChoiceField(choices=["en", "fa"], required=False, default="en")

    def validate_scriptPrompt(self, v):
        if len(v) > _max_chars():
            raise serializers.ValidationError(f"scriptPrompt is longer than {_max_chars()} characters")
        return v


# ---- shared AI flow ------------------------------------------------------------------------------------------
NOT_CONFIGURED = ("The AI service is not configured on the server (no model API key). "
                  "Manual animation tools still work.")
AI_FAILED = "The AI request failed (model error or timeout). Please try again."


class _AIView(APIView):
    throttle_classes = [AIBurstThrottle, AIDailyThrottle]
    kind = ""

    def _log(self, request, prompt_chars: int) -> GenerationLog:
        info = providers.resolve()
        return GenerationLog(kind=self.kind, ip=client_ip(request), request_id=current_request_id(),
                             provider=info["provider"], model=info["model"], prompt_chars=prompt_chars)

    @staticmethod
    def _fail(log, st, message, code, http, err=""):
        log.status, log.error = st, (err or message)[:200]
        log.save()
        return Response(error_body(message, code), status=http)

    def run_model(self, log, schema, msgs):
        """Returns (result, meta, None) or (None, None, error_response)."""
        info = providers.resolve()
        if not info["configured"]:
            return None, None, self._fail(log, "not_configured", NOT_CONFIGURED, "ai_not_configured",
                                          status.HTTP_503_SERVICE_UNAVAILABLE, info["reason"])
        start = time.perf_counter()
        try:
            result, meta = providers.invoke_structured(schema, msgs)
        except providers.AIUnavailable as exc:
            log.latency_ms = int((time.perf_counter() - start) * 1000)
            return None, None, self._fail(log, "ai_error", AI_FAILED, "ai_error", status.HTTP_502_BAD_GATEWAY, str(exc))
        log.latency_ms = int((time.perf_counter() - start) * 1000)
        return result, meta, None


@extend_schema(tags=["ai"], summary="Provider status (no secrets)", responses={200: dict})
class AIStatusView(APIView):
    def get(self, request):
        info = providers.resolve()
        return Response({"success": True, "configured": info["configured"], "provider": info["provider"],
                         "model": info["model"] if info["configured"] else None,
                         "lipSyncFallback": "rule-based"})


@extend_schema(tags=["ai"], summary="Natural-language request -> validated studio commands",
               request=AgentRequestSerializer, responses={200: dict, 400: dict, 429: dict, 502: dict, 503: dict},
               examples=[OpenApiExample("request", request_only=True, value={
                   "prompt": "make the hero hop to the right over one second", "activeLayerId": "layer-hero",
                   "currentFrame": 0, "projectContext": {"fps": 24, "totalFrames": 240, "width": 960, "height": 540,
                                                         "layers": [{"id": "layer-hero", "name": "Hero", "type": "character"}]}})])
class AgentView(_AIView):
    kind = "agent"

    def post(self, request):
        ser = AgentRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        ctx = d.get("projectContext") or {}
        active = (d.get("activeLayerId") or "").strip() or None
        known = {layer["id"] for layer in ctx.get("layers", [])}
        log = self._log(request, len(d["prompt"]))
        payload = {"request": d["prompt"], "activeLayerId": active, "currentFrame": d["currentFrame"],
                   "language": d.get("language", "en"),
                   "canvas": {k: ctx.get(k) for k in ("fps", "totalFrames", "width", "height") if ctx.get(k)},
                   "layers": ctx.get("layers", [])[:200]}
        result, meta, err = self.run_model(log, AgentPlan, prompts.messages(prompts.AGENT, payload))
        if err:
            return err
        commands, dropped = [], 0
        for cmd in result.commands:
            out = convert(cmd, active, known, d["currentFrame"])
            if out is None:
                dropped += 1
            else:
                commands.append(out)
        log.status, log.items, log.dropped = ("ok" if commands else "empty"), len(commands), dropped
        log.save()
        return Response({"success": True, "provider": meta["provider"], "model": meta["model"],
                         "summary": result.summary[:300], "explanation": result.explanation[:2000],
                         "commands": commands, "droppedCommands": dropped})


@extend_schema(tags=["ai"], summary="Dialogue -> viseme keyframes (model, or labelled rule-based without one)",
               request=LipSyncRequestSerializer, responses={200: dict, 400: dict, 429: dict, 502: dict})
class LipSyncView(_AIView):
    kind = "lip_sync"

    def post(self, request):
        ser = LipSyncRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        log = self._log(request, len(d["text"]))
        info = providers.resolve()
        if not info["configured"]:
            keys = lipsync.rule_based(d["text"], d["fps"], d["startFrame"])
            method, meta = "rule-based", {"provider": None, "model": None}
            log.status = "rule_based"
        else:
            result, meta, err = self.run_model(log, LipSyncResult, prompts.messages(
                prompts.LIPSYNC, {"dialogue": d["text"], "fps": d["fps"], "startFrame": d["startFrame"]}))
            if err:
                return err
            raw = [k.model_dump() for k in result.phonemeKeyframes]
            if raw and max(k["frame"] for k in raw) < d["startFrame"]:
                # The model timed the line from 0 instead of from startFrame: shift it rather than drop it.
                raw = [{**k, "frame": k["frame"] + d["startFrame"]} for k in raw]
            raw = [k for k in raw if d["startFrame"] <= k["frame"] <= d["startFrame"] + 100_000]
            keys = lipsync.compact(raw)
            if not keys:
                return self._fail(log, "empty", AI_FAILED, "ai_error", status.HTTP_502_BAD_GATEWAY, "no phonemes")
            method, log.status = "model", "ok"
        log.items = len(keys)
        log.save()
        end = keys[-1]["frame"] if keys else d["startFrame"]
        return Response({"success": True, "method": method, "provider": meta["provider"], "model": meta["model"],
                         "dialogue": d["text"], "totalDurationFrames": end - d["startFrame"],
                         "phonemeKeyframes": keys})


@extend_schema(tags=["ai"], summary="Prompt -> vector background (validated path data, no raw SVG markup)",
               request=BackgroundRequestSerializer, responses={200: dict, 400: dict, 429: dict, 502: dict, 503: dict})
class BackgroundView(_AIView):
    kind = "background"

    def post(self, request):
        ser = BackgroundRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        prompt = ser.validated_data["prompt"]
        lang = ser.validated_data.get("language", "en")
        log = self._log(request, len(prompt))
        result, meta, err = self.run_model(log, BackgroundResult,
                                           prompts.messages(prompts.BACKGROUND, {"prompt": prompt, "language": lang}))
        if err:
            return err
        shapes, dropped = [], 0
        for s in result.shapes:
            d = " ".join(s.d.split())
            if len(d) > 6000 or not PATH_D.match(d) or not HEX.match(s.fill) or not d[:1] in "Mm":
                dropped += 1
                continue
            shapes.append({"d": d, "fill": s.fill, "opacity": round(clamp(s.opacity, 0.0, 1.0), 3)})
        if not shapes:
            return self._fail(log, "empty", "The model returned no usable shapes. Please try again.", "ai_error",
                              status.HTTP_502_BAD_GATEWAY, f"all {dropped} shapes invalid")
        log.status, log.items, log.dropped = "ok", len(shapes), dropped
        log.save()
        primary = hex_or(result.primaryColor, "#8b5cf6")
        secondary = hex_or(result.secondaryColor, "#06b6d4")
        return Response({"success": True, "provider": meta["provider"], "model": meta["model"],
                         "layerName": result.layerName[:80], "theme": result.theme[:120],
                         "primaryColor": primary, "secondaryColor": secondary,
                         "gradient": [hex_or(result.skyTop, primary), hex_or(result.skyBottom, secondary)],
                         "viewBox": "0 0 960 540", "width": 960, "height": 540,
                         "shapes": shapes, "droppedShapes": dropped})


@extend_schema(tags=["ai"], summary="Scene premise -> shot list with camera setups (decoupage)",
               request=DecoupageRequestSerializer, responses={200: DecoupageResult, 400: dict, 429: dict, 502: dict, 503: dict})
class DecoupageView(_AIView):
    kind = "decoupage"

    def post(self, request):
        ser = DecoupageRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        log = self._log(request, len(d["scriptPrompt"]))
        result, meta, err = self.run_model(log, DecoupageResult, prompts.messages(
            prompts.DECOUPAGE, {"premise": d["scriptPrompt"], "directorStyle": d["directorStyle"], "fps": d["fps"],
                                "language": d.get("language", "en")}))
        if err:
            return err
        out = result.model_dump()
        stamp = uuid.uuid4().hex[:8]
        for i, shot in enumerate(out["shots"], start=1):
            shot["id"] = f"shot-ai-{stamp}-{i}"
            shot["shotNumber"] = i
            shot["duration"] = int(clamp(shot["duration"], 1, 5000))
            shot["thumbnailColor"] = hex_or(shot["thumbnailColor"], "#1e1b4b")
        out["atmosphere"]["ambientColor"] = hex_or(out["atmosphere"]["ambientColor"], "#8b5cf6")
        log.status, log.items = "ok", len(out["shots"])
        log.save()
        return Response({"success": True, "provider": meta["provider"], "model": meta["model"], **out})


# ---- projects ------------------------------------------------------------------------------------------------
class ProjectWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200, trim_whitespace=True)
    data = serializers.JSONField()
    version = serializers.IntegerField(required=False, min_value=1, help_text="PUT: version you loaded (409 if stale)")

    def validate_data(self, v):
        if not isinstance(v, dict) or not isinstance(v.get("scenes"), list) or not v.get("scenes"):
            raise serializers.ValidationError("data must be a project object with a non-empty scenes list")
        size = len(json.dumps(v, ensure_ascii=False).encode())
        if size > settings.PROJECT_MAX_BYTES:
            raise serializers.ValidationError(
                f"project is {size // 1024} KB; the limit is {settings.PROJECT_MAX_BYTES // 1024} KB "
                "(large imported media are stored inside the project)")
        self.context["size"] = size
        return v


def _meta(p: StudioProject) -> dict:
    return {"id": str(p.id), "name": p.name, "version": p.version, "sizeBytes": p.size_bytes,
            "updatedAt": p.updated_at.isoformat()}


@extend_schema(tags=["projects"], summary="Save a new project; returns its id (keep it: there is no listing)",
               request=ProjectWriteSerializer, responses={201: dict, 400: dict, 429: dict})
class ProjectCreateView(APIView):
    throttle_classes = [ProjectWriteThrottle]

    def post(self, request):
        ser = ProjectWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        p = StudioProject.objects.create(name=ser.validated_data["name"], data=ser.validated_data["data"],
                                         size_bytes=ser.context["size"], ip=client_ip(request))
        logger.info("project created id=%s size=%s", p.id, p.size_bytes)
        return Response({"success": True, **_meta(p)}, status=status.HTTP_201_CREATED)


@extend_schema(tags=["projects"], summary="Load / overwrite a saved project by id",
               request=ProjectWriteSerializer, responses={200: dict, 400: dict, 404: dict, 409: dict, 429: dict})
class ProjectDetailView(APIView):
    def get_throttles(self):
        return [ProjectWriteThrottle()] if self.request.method == "PUT" else super().get_throttles()

    def get(self, request, project_id):
        p = StudioProject.objects.filter(id=project_id).first()
        if not p:
            return Response(error_body("Project not found.", "not_found"), status=status.HTTP_404_NOT_FOUND)
        return Response({"success": True, **_meta(p), "data": p.data})

    def put(self, request, project_id):
        p = StudioProject.objects.filter(id=project_id).first()
        if not p:
            return Response(error_body("Project not found.", "not_found"), status=status.HTTP_404_NOT_FOUND)
        ser = ProjectWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        expected = ser.validated_data.get("version")
        if expected is not None and expected != p.version:
            return Response(error_body("This project was saved from another tab or device since you loaded it.",
                                       "version_conflict", {"currentVersion": p.version}),
                            status=status.HTTP_409_CONFLICT)
        p.name, p.data = ser.validated_data["name"], ser.validated_data["data"]
        p.size_bytes, p.version, p.ip = ser.context["size"], p.version + 1, client_ip(request)
        p.save()
        return Response({"success": True, **_meta(p)})
