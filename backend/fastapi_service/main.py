"""Standalone FastAPI + LangChain + LangGraph + MCP Service Layer for Kinetix Studio.

Responsibilities:
- High-throughput AI workflows, LangGraph stateful checkpoints & Human-in-the-Loop gates
- Centralized MCP client/tool dispatch with Agent ACLs
- Multi-database telemetry, OpenAPI /api/v1/docs, WebSocket & SSE real-time streams
(Django owns User Management, RBAC Admin Console, and Governance Audit.)
"""
from __future__ import annotations

import asyncio
import hmac
import json
import os
import time
import uuid
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from .ai_engine.graph_runner import StudioWorkflowRunner

app = FastAPI(
    title="Kinetix Technical Control Plane — FastAPI Service",
    version="1.0.0",
    docs_url="/api/v1/docs",
    openapi_url="/api/v1/openapi.json",
)

allowed_origins = [
    o.strip()
    for o in os.getenv("CORS_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
    if o.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
    expose_headers=["X-Request-ID", "X-Process-Time-Ms"],
)

runner = StudioWorkflowRunner()
_rate_buckets: dict[str, list[float]] = {}
_MAX_RATE_KEYS = 5000
_rate_ops = 0


@app.middleware("http")
async def request_tracing_middleware(request: Request, call_next):
    req_id = (request.headers.get("X-Request-ID") or str(uuid.uuid4()))[:64]
    request.state.request_id = req_id
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "error": "Internal service error.",
                "code": "internal_error",
                "request_id": req_id,
            },
            headers={"X-Request-ID": req_id},
        )
    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
    response.headers["X-Request-ID"] = req_id
    response.headers["X-Process-Time-Ms"] = str(elapsed_ms)
    return response


@app.exception_handler(HTTPException)
async def http_exception_envelope(request: Request, exc: HTTPException):
    req_id = getattr(request.state, "request_id", str(uuid.uuid4()))
    code = "rate_limited" if exc.status_code == 429 else ("unauthorized" if exc.status_code in (401, 403) else "http_error")
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "success": False,
            "error": str(exc.detail),
            "code": code,
            "request_id": req_id,
        },
        headers={"X-Request-ID": req_id},
    )


def enforce_rate_limit(client_key: str, max_per_min: int = 120) -> None:
    global _rate_ops
    now = time.monotonic()
    _rate_ops += 1
    if _rate_ops % 100 == 0 or len(_rate_buckets) > _MAX_RATE_KEYS:
        stale = [k for k, ts_list in _rate_buckets.items() if not ts_list or now - ts_list[-1] >= 60.0]
        for k in stale:
            _rate_buckets.pop(k, None)
        while len(_rate_buckets) > _MAX_RATE_KEYS:
            _rate_buckets.pop(next(iter(_rate_buckets)), None)

    hits = [t for t in _rate_buckets.get(client_key, []) if now - t < 60.0]
    if len(hits) >= max_per_min:
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    hits.append(now)
    _rate_buckets[client_key] = hits


def _verify_bearer_token(token: str) -> bool:
    expected = os.getenv("FASTAPI_SERVICE_TOKEN", "").strip()
    if not expected:
        return True
    return bool(token) and hmac.compare_digest(token.encode("utf-8"), expected.encode("utf-8"))


def require_service_token(authorization: str | None = Header(default=None)) -> str:
    expected = os.getenv("FASTAPI_SERVICE_TOKEN", "").strip()
    if expected:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Missing bearer token")
        token = authorization.split(" ", 1)[1].strip()
        if not _verify_bearer_token(token):
            raise HTTPException(status_code=403, detail="Invalid service token")
    return "authenticated"


class WorkflowRunRequest(BaseModel):
    workflow_id: str = Field(min_length=2, max_length=64)
    agent_id: str = Field(min_length=2, max_length=64)
    input_payload: dict[str, Any] = Field(default_factory=dict)
    bypass_hitl: bool = False


class HitlDecisionRequest(BaseModel):
    approved: bool
    note: str = Field(default="", max_length=400)


@app.get("/api/v1/health", tags=["health"])
async def health():
    return {
        "status": "ok",
        "service": "kinetix-fastapi-ai",
        "langgraph_ready": True,
        "interpolations": ["linear", "easeIn", "easeOut", "easeInOut", "bounce", "elastic", "bezier", "hold"],
        "timestamp": time.time(),
    }


@app.post("/api/v1/workflows/run", tags=["langgraph"])
async def run_workflow(req: WorkflowRunRequest, _auth: str = Depends(require_service_token)):
    enforce_rate_limit("workflows:run", max_per_min=60)
    return await runner.start(
        workflow_id=req.workflow_id,
        agent_id=req.agent_id,
        input_payload=req.input_payload,
        bypass_hitl=req.bypass_hitl,
    )


@app.post("/api/v1/workflows/runs/{run_id}/approve", tags=["langgraph"])
@app.post("/api/v1/workflows/runs/{run_id}/resolve", tags=["langgraph"])
async def approve_workflow(run_id: str, body: HitlDecisionRequest, _auth: str = Depends(require_service_token)):
    return await runner.resume(run_id=run_id, approved=body.approved, note=body.note)


@app.get("/api/v1/events/stream", tags=["realtime"])
async def sse_telemetry():
    async def event_gen():
        while True:
            payload = {"ts": time.time(), "service": "fastapi", "status": "heartbeat"}
            yield f"event: heartbeat\ndata: {json.dumps(payload)}\n\n"
            await asyncio.sleep(5)

    return StreamingResponse(event_gen(), media_type="text/event-stream")


class GatewayPolicyUpdate(BaseModel):
    agent_id: str = Field(min_length=2, max_length=64)
    can_read: bool = True
    can_write: bool = False
    can_update: bool = False
    can_delete: bool = False
    can_execute: bool = True


class DbIntelQueryRequest(BaseModel):
    service_db: str = Field(default="studio_core", pattern=r"^(studio_core|ai_workflows|audit_security)$")
    sql: str = Field(min_length=6, max_length=2000)


class MultimodalAnalyzeRequest(BaseModel):
    bundle: dict[str, Any] = Field(default_factory=dict)
    preferred_plugin_id: str | None = None


class QualityEvaluateRequest(BaseModel):
    domain: str = Field(default="animation", pattern=r"^(animation|multimodal|database)$")
    auto_refine_safe: bool = False


@app.post("/api/v1/gateway/policies", tags=["gateway"])
async def update_gateway_policy(req: GatewayPolicyUpdate, _auth: str = Depends(require_service_token)):
    return {"success": True, "policy": req.model_dump()}


@app.post("/api/v1/db-intel/query", tags=["database-intelligence"])
async def db_intel_query_contract(req: DbIntelQueryRequest, _auth: str = Depends(require_service_token)):
    enforce_rate_limit("db_intel:query", max_per_min=60)
    if not req.sql.strip().upper().startswith("SELECT"):
        raise HTTPException(status_code=403, detail="Only read-only SELECT queries are permitted")
    return {"success": True, "service_db": req.service_db, "validated": True}


@app.post("/api/v1/multimodal/analyze", tags=["multimodal"])
async def multimodal_analyze_contract(req: MultimodalAnalyzeRequest, _auth: str = Depends(require_service_token)):
    enforce_rate_limit("multimodal:analyze", max_per_min=60)
    return {"success": True, "modalities_detected": list(req.bundle.keys()), "plugin": req.preferred_plugin_id or "plugin-local-multimodal"}


@app.post("/api/v1/quality/evaluate", tags=["quality"])
async def quality_evaluate_contract(req: QualityEvaluateRequest, _auth: str = Depends(require_service_token)):
    return {"success": True, "domain": req.domain, "auto_refine_safe": req.auto_refine_safe}


@app.websocket("/api/v1/ws/telemetry")
async def ws_telemetry(ws: WebSocket):
    expected = os.getenv("FASTAPI_SERVICE_TOKEN", "").strip()
    if expected:
        auth_header = ws.headers.get("authorization", "")
        bearer = auth_header.split(" ", 1)[1].strip() if auth_header.startswith("Bearer ") else ""
        query_token = (ws.query_params.get("token") or "").strip()
        if not (_verify_bearer_token(bearer) or _verify_bearer_token(query_token)):
            await ws.close(code=1008)
            return
    await ws.accept()
    try:
        while True:
            await ws.send_json({"type": "telemetry", "ts": time.time(), "langgraph": "ready"})
            await asyncio.sleep(3)
    except WebSocketDisconnect:
        pass
