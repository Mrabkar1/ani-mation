"""FastAPI API v1 Router & Application Factory integrating the modular DI container."""
from __future__ import annotations

import asyncio
import hmac
import json
import os
import time
import uuid
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse

from ...core.container import PlatformContainer, build_container
from ...core.security import has_role_at_least
from ...modules.motion_module import SUPPORTED_INTERPOLATIONS
from ...schemas.contracts import (
    ApiKeyCreateRequest,
    FeatureFlagUpdateRequest,
    HitlDecisionRequest,
    RagIngestRequest,
    RagSearchRequest,
    WebhookRegisterRequest,
    WorkflowRunRequest,
)


def create_app(container: PlatformContainer | None = None) -> FastAPI:
    c = container or build_container()
    app = FastAPI(
        title=c.settings.app_name,
        version=c.settings.app_version,
        docs_url="/api/v1/docs",
        openapi_url="/api/v1/openapi.json",
    )
    app.state.container = c

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(c.settings.cors_allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Authorization", "X-API-Key", "Content-Type", "X-Request-ID"],
        expose_headers=["X-Request-ID", "X-Process-Time-Ms"],
    )

    @app.middleware("http")
    async def request_tracing_middleware(request: Request, call_next):
        req_id = (request.headers.get("X-Request-ID") or request.headers.get("X-Correlation-ID") or str(uuid.uuid4()))[:64]
        corr_id = (request.headers.get("X-Correlation-ID") or req_id)[:64]
        request.state.request_id = req_id
        request.state.correlation_id = corr_id
        start = time.perf_counter()
        try:
            response = await call_next(request)
        except Exception as exc:
            elapsed_ms = (time.perf_counter() - start) * 1000
            c.metrics.record_http(request.method, request.url.path, 500, elapsed_ms)
            rec = c.alerts.capture(
                condition_type="api.server_error",
                severity="high",
                module="fastapi",
                endpoint=request.url.path,
                method=request.method,
                http_status=500,
                correlation_id=corr_id,
                message_en=f"Unhandled exception on {request.method} {request.url.path}",
                stack_trace=str(exc),
            )
            return JSONResponse(
                status_code=500,
                content={
                    "success": False,
                    "error": "Internal service error.",
                    "code": "internal_error",
                    "request_id": req_id,
                    "error_id": rec.error_code,
                },
                headers={"X-Request-ID": req_id, "X-Correlation-ID": corr_id},
            )
        elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
        c.metrics.record_http(request.method, request.url.path, response.status_code, elapsed_ms)
        if response.status_code >= 500:
            c.alerts.capture(
                condition_type="api.server_error",
                severity="high",
                module="fastapi",
                endpoint=request.url.path,
                method=request.method,
                http_status=response.status_code,
                correlation_id=corr_id,
                message_en=f"HTTP {response.status_code} on {request.method} {request.url.path}",
            )
        elif elapsed_ms > 1500:
            c.alerts.capture(
                condition_type="api.high_latency",
                severity="warning",
                module="fastapi",
                endpoint=request.url.path,
                method=request.method,
                http_status=response.status_code,
                correlation_id=corr_id,
                message_en=f"Slow FastAPI response ({elapsed_ms}ms) on {request.method} {request.url.path}",
            )
        response.headers["X-Request-ID"] = req_id
        response.headers["X-Correlation-ID"] = corr_id
        response.headers["X-Process-Time-Ms"] = str(elapsed_ms)
        return response

    @app.exception_handler(HTTPException)
    async def http_exception_envelope(request: Request, exc: HTTPException):
        req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
        corr_id = getattr(request.state, "correlation_id", req_id)
        code = "rate_limited" if exc.status_code == 429 else ("unauthorized" if exc.status_code in (401, 403) else "http_error")
        if exc.status_code in (401, 403):
            c.alerts.capture(
                condition_type="auth.suspicious_activity",
                severity="warning",
                module="auth",
                endpoint=request.url.path,
                method=request.method,
                http_status=exc.status_code,
                correlation_id=corr_id,
                message_en=f"Auth failure ({exc.status_code}) on {request.url.path}",
            )
        return JSONResponse(
            status_code=exc.status_code,
            content={"success": False, "error": str(exc.detail), "code": code, "request_id": req_id},
            headers={"X-Request-ID": req_id, "X-Correlation-ID": corr_id},
        )

    def _verify_service_token(token: str) -> bool:
        expected = os.getenv("FASTAPI_SERVICE_TOKEN", c.settings.service_token).strip()
        if not expected:
            return False
        return bool(token) and hmac.compare_digest(token.encode("utf-8"), expected.encode("utf-8"))

    def require_operator(
        authorization: str | None = Header(default=None),
        x_api_key: str | None = Header(default=None),
    ) -> str:
        if x_api_key:
            principal = c.platform.authenticate_api_key(x_api_key)
            if principal and has_role_at_least(principal.role, "operator"):
                return principal.subject
            raise HTTPException(status_code=403, detail="Invalid or insufficient API key")

        expected = os.getenv("FASTAPI_SERVICE_TOKEN", c.settings.service_token).strip()
        if expected:
            if not authorization or not authorization.startswith("Bearer "):
                raise HTTPException(status_code=401, detail="Missing bearer token")
            token = authorization.split(" ", 1)[1].strip()
            if not _verify_service_token(token):
                raise HTTPException(status_code=403, detail="Invalid service token")
        return "authenticated"

    router = APIRouter(prefix="/api/v1")

    @router.get("/health", tags=["health"])
    async def health():
        llm_desc = c.llm_factory.resolve()
        return {
            "status": "ok",
            "service": "kinetix-fastapi-ai",
            "version": c.settings.app_version,
            "langgraph_ready": True,
            "ai_provider": llm_desc.provider,
            "ai_configured": llm_desc.configured,
            "interpolations": list(SUPPORTED_INTERPOLATIONS),
            "timestamp": time.time(),
        }

    @router.get("/health/ready", tags=["health"])
    async def readiness():
        return {
            "status": "ready",
            "organizations": len(c.platform.list_organizations()),
            "feature_flags": len(c.platform.list_feature_flags()),
            "mcp_tools": len(c.mcp_server.list_tools()),
            "rag_chunks": len(c.repo.list_rag_chunks()),
        }

    @router.get("/metrics", tags=["observability"])
    async def prometheus_metrics():
        return PlainTextResponse(c.metrics.render_prometheus(), media_type="text/plain; version=0.0.4")

    @router.get("/health/system", tags=["health"])
    async def system_health():
        snap = c.metrics.snapshot()
        return {
            "success": True,
            "health": {
                "overallStatus": "healthy",
                "checkedAt": time.time(),
                "metrics": snap,
            },
        }

    @router.get("/alerts/overview", tags=["alerts"])
    async def alerts_overview(_auth: str = Depends(require_operator)):
        return {"success": True, **c.alerts.overview(include_sensitive=True)}

    @router.post("/alerts/{alert_id}/status", tags=["alerts"])
    async def update_alert(alert_id: str, body: dict[str, Any], auth: str = Depends(require_operator)):
        next_status = body.get("status")
        if next_status not in ("open", "acknowledged", "assigned", "resolved", "closed"):
            raise HTTPException(status_code=400, detail="Invalid resolution status")
        updated = c.alerts.update_status(
            alert_id,
            status=next_status,
            actor=auth,
            assignee=body.get("assignee"),
            admin_notes=body.get("adminNotes"),
        )
        if not updated:
            raise HTTPException(status_code=404, detail="Alert not found")
        return {"success": True, "alert": updated.to_dict(include_sensitive=True)}

    @router.post("/workflows/run", tags=["langgraph"])
    async def run_workflow(req: WorkflowRunRequest, request: Request, _auth: str = Depends(require_operator)):
        if not c.rate_limiter.allow("workflows:run", 60):
            raise HTTPException(status_code=429, detail="Rate limit exceeded")
        corr_id = getattr(request.state, "correlation_id", None)
        started = time.perf_counter()
        out = await c.graph_engine.start(
            workflow_id=req.workflow_id,
            agent_id=req.agent_id,
            input_payload=req.input_payload,
            bypass_hitl=req.bypass_hitl,
            correlation_id=corr_id,
        )
        c.system_graph.record_span(
            correlation_id=out.get("correlation_id", corr_id or ""),
            edge_id="edge-comm-langgraph",
            operation=f"workflow:{req.workflow_id}",
            status="ok" if out.get("status") != "failed" else "error",
            latency_ms=(time.perf_counter() - started) * 1000,
        )
        return out

    @router.post("/workflows/runs/{run_id}/approve", tags=["langgraph"])
    @router.post("/workflows/runs/{run_id}/resolve", tags=["langgraph"])
    async def approve_workflow(run_id: str, body: HitlDecisionRequest, auth: str = Depends(require_operator)):
        return await c.graph_engine.resolve_approval(run_id=run_id, approved=body.approved, actor=auth, note=body.note)

    @router.post("/mcp/rpc", tags=["mcp"])
    async def mcp_rpc(payload: dict[str, Any], request: Request, _auth: str = Depends(require_operator)):
        agent_id = payload.get("agent_id")
        started = time.perf_counter()
        out = c.mcp_server.handle_jsonrpc(payload, agent_id=str(agent_id) if agent_id else None)
        c.system_graph.record_span(
            correlation_id=getattr(request.state, "correlation_id", str(uuid.uuid4())),
            edge_id="edge-mcp-hub-internal",
            operation=str(payload.get("method", "rpc")),
            status="error" if "error" in out else "ok",
            latency_ms=(time.perf_counter() - started) * 1000,
        )
        return out

    @router.get("/mcp/external", tags=["mcp"])
    async def list_external_mcp(_auth: str = Depends(require_operator)):
        return {"success": True, "targets": c.external_mcp.list_targets()}

    @router.post("/mcp/external/{server_id}/discover", tags=["mcp"])
    async def discover_external_mcp(server_id: str, auth: str = Depends(require_operator)):
        res = await c.external_mcp.discover_server(server_id)
        c.system_graph.discover_components(actor=auth)
        return {"success": res.get("ok", False), **res}

    @router.post("/mcp/external/{server_id}/call", tags=["mcp"])
    async def call_external_mcp(server_id: str, body: dict[str, Any], _auth: str = Depends(require_operator)):
        return await c.external_mcp.call_tool(
            server_id=server_id,
            tool_name=str(body.get("tool_name", "")),
            arguments=body.get("arguments") or {},
            agent_id=body.get("agent_id"),
        )

    @router.get("/architecture/graph", tags=["architecture"])
    async def architecture_graph():
        return {"success": True, **c.system_graph.snapshot()}

    @router.get("/architecture/impact/{node_id}", tags=["architecture"])
    async def architecture_impact(node_id: str):
        return {"success": True, "impact": c.system_graph.analyze_impact(node_id)}

    @router.get("/architecture/audit", tags=["architecture"])
    async def architecture_audit():
        return {"success": True, "audit": c.system_graph.run_audit()}

    @router.post("/architecture/edges/{edge_id}/toggle", tags=["architecture"])
    async def architecture_toggle_edge(edge_id: str, body: dict[str, Any], auth: str = Depends(require_operator)):
        edge = c.system_graph.toggle_edge(edge_id, bool(body.get("enabled", True)), auth)
        if not edge:
            raise HTTPException(status_code=404, detail="Edge not found")
        return {"success": True, "edge": vars(edge)}

    @router.post("/registry/discover", tags=["registry"])
    async def registry_discover(auth: str = Depends(require_operator)):
        summary = c.system_graph.discover_components(actor=auth)
        return {"success": True, "discovery": summary, "snapshot": c.system_graph.snapshot()}

    @router.post("/registry/components", tags=["registry"])
    async def registry_register(body: dict[str, Any], auth: str = Depends(require_operator)):
        ok, comp, err = c.system_graph.register_component(body, actor=auth)
        if not ok or not comp:
            raise HTTPException(status_code=400, detail=err or "Invalid component")
        return {"success": True, "component": vars(comp)}

    @router.post("/rag/documents", tags=["rag"])
    async def rag_ingest(req: RagIngestRequest, _auth: str = Depends(require_operator)):
        return {"success": True, **c.rag.ingest(title=req.title, content=req.content, source=req.source)}

    @router.post("/rag/search", tags=["rag"])
    async def rag_search(req: RagSearchRequest):
        return {"success": True, "hits": c.rag.search(req.query, top_k=req.top_k)}

    @router.get("/platform/feature-flags", tags=["platform"])
    async def get_feature_flags():
        return {"success": True, "flags": [vars(f) for f in c.platform.list_feature_flags()]}

    @router.post("/platform/feature-flags", tags=["platform"])
    async def update_feature_flag(req: FeatureFlagUpdateRequest, auth: str = Depends(require_operator)):
        flag = c.platform.set_feature_flag(req.key, req.enabled, rollout_percent=req.rollout_percent, actor=auth)
        return {"success": True, "flag": vars(flag)}

    @router.post("/platform/api-keys", tags=["platform"])
    async def issue_api_key(req: ApiKeyCreateRequest, auth: str = Depends(require_operator)):
        raw_secret, record = c.platform.create_api_key(name=req.name, role=req.role, org_id=req.org_id, actor=auth)
        return {"success": True, "secret": raw_secret, "key": vars(record)}

    @router.post("/webhooks", tags=["webhooks"])
    async def register_webhook(req: WebhookRegisterRequest, auth: str = Depends(require_operator)):
        ok, sub, raw_secret, err = c.webhooks.register(url=req.url, events=req.events, actor=auth)
        if not ok or not sub:
            raise HTTPException(status_code=400, detail=err or "Invalid webhook")
        return {"success": True, "webhook": vars(sub), "signing_secret": raw_secret}

    @router.get("/events/stream", tags=["realtime"])
    async def sse_telemetry():
        async def event_gen():
            while True:
                payload = {"ts": time.time(), "service": "fastapi", "metrics": c.metrics.snapshot()}
                yield f"event: heartbeat\ndata: {json.dumps(payload)}\n\n"
                await asyncio.sleep(5)

        return StreamingResponse(event_gen(), media_type="text/event-stream")

    app.include_router(router)

    @app.websocket("/api/v1/ws/telemetry")
    async def ws_telemetry(ws: WebSocket):
        expected = os.getenv("FASTAPI_SERVICE_TOKEN", c.settings.service_token).strip()
        if expected:
            auth_header = ws.headers.get("authorization", "")
            bearer = auth_header.split(" ", 1)[1].strip() if auth_header.startswith("Bearer ") else ""
            query_token = (ws.query_params.get("token") or "").strip()
            if not (_verify_service_token(bearer) or _verify_service_token(query_token)):
                await ws.close(code=1008)
                return
        await ws.accept()
        try:
            while True:
                await ws.send_json({"type": "telemetry", "ts": time.time(), "metrics": c.metrics.snapshot()})
                await asyncio.sleep(3)
        except WebSocketDisconnect:
            pass

    return app
