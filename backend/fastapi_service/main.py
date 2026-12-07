"""Standalone FastAPI + LangChain + LangGraph + MCP Service Layer for Kinetix Studio.

Responsibilities:
- High-throughput AI workflows, LangGraph stateful checkpoints & Human-in-the-Loop gates
- Centralized MCP client/tool dispatch with Agent ACLs
- Multi-database telemetry, OpenAPI /api/v1/docs, WebSocket & SSE real-time streams
(Django owns User Management, RBAC Admin Console, and Governance Audit.)
"""
from __future__ import annotations

import asyncio
import json
import os
import time
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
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
)

runner = StudioWorkflowRunner()
_rate_buckets: dict[str, list[float]] = {}


def enforce_rate_limit(client_key: str, max_per_min: int = 120) -> None:
    now = time.monotonic()
    hits = [t for t in _rate_buckets.get(client_key, []) if now - t < 60.0]
    if len(hits) >= max_per_min:
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    hits.append(now)
    _rate_buckets[client_key] = hits


def require_service_token(authorization: str | None = Header(default=None)) -> str:
    expected = os.getenv("FASTAPI_SERVICE_TOKEN", "").strip()
    if expected:
        if not authorization or not authorization.startswith("Bearer "):
            raise HTTPException(status_code=401, detail="Missing bearer token")
        token = authorization.split(" ", 1)[1].strip()
        if token != expected:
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


@app.websocket("/api/v1/ws/telemetry")
async def ws_telemetry(ws: WebSocket):
    await ws.accept()
    try:
        while True:
            await ws.send_json({"type": "telemetry", "ts": time.time(), "langgraph": "ready"})
            await asyncio.sleep(3)
    except WebSocketDisconnect:
        pass
