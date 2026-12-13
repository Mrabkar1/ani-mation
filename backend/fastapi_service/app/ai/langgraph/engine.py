"""Persistent LangGraph-compatible stateful workflow engine with conditional routing & HITL gates."""
from __future__ import annotations

import asyncio
import time
import uuid
from typing import Any, Callable

from ...core.observability import MetricsRegistry
from ...events.bus import AsyncEventBus
from ...modules.motion_module import validate_motion_spec
from ...repositories.base import PlatformRepository


class StatefulGraphEngine:
    def __init__(
        self,
        repo: PlatformRepository,
        event_bus: AsyncEventBus,
        metrics: MetricsRegistry,
    ) -> None:
        self.repo = repo
        self.event_bus = event_bus
        self.metrics = metrics
        self._runs: dict[str, dict[str, Any]] = {}

    async def start(
        self,
        *,
        workflow_id: str,
        agent_id: str,
        input_payload: dict[str, Any] | None = None,
        bypass_hitl: bool = False,
        mcp_executor: Callable[[str, dict[str, Any]], Any] | None = None,
    ) -> dict[str, Any]:
        run_id = str(uuid.uuid4())
        payload = dict(input_payload or {})
        state: dict[str, Any] = {
            "id": run_id,
            "run_id": run_id,
            "workflow_id": workflow_id,
            "agent_id": agent_id,
            "input_payload": payload,
            "checkpoints": [],
            "status": "running",
            "human_approved": None,
            "outputs": {},
        }
        self._runs[run_id] = state

        # Step 1: Conditional input & motion spec check
        spec = validate_motion_spec(str(payload.get("resolution", "1080p")), float(payload.get("fps", 60)))
        state["outputs"]["motion_validation"] = spec
        state["checkpoints"].append({"step": 0, "node": "validate_inputs", "status": "completed", "ts": time.time()})

        if not spec["valid"]:
            state["status"] = "failed"
            state["checkpoints"].append({"step": 1, "node": "validation_rejected", "status": "failed", "ts": time.time()})
            self.repo.save_workflow_run(state)
            self.metrics.record_workflow("failed")
            return dict(state)

        # Step 2: Parallel diagnostic probes (with MCP tool hook when supplied)
        async def _run_probe(name: str) -> None:
            await asyncio.sleep(0.005)
            if mcp_executor:
                state["outputs"][name] = mcp_executor(name, payload)
            state["checkpoints"].append({"step": len(state["checkpoints"]), "node": name, "status": "completed", "ts": time.time()})

        await asyncio.gather(_run_probe("db_health_probe"), _run_probe("mcp_registry_probe"))

        # Step 3: HITL Approval interrupt gate
        if not bypass_hitl:
            state["status"] = "awaiting_approval"
            state["checkpoints"].append({"step": len(state["checkpoints"]), "node": "hitl_gate", "status": "paused", "ts": time.time()})
            self.repo.save_workflow_run(state)
            self.metrics.record_workflow("awaiting_approval")
            await self.event_bus.publish("workflow.approval_required", {"run_id": run_id, "workflow_id": workflow_id})
            return dict(state)

        state["status"] = "completed"
        state["checkpoints"].append({"step": len(state["checkpoints"]), "node": "finalize", "status": "completed", "ts": time.time()})
        self.repo.save_workflow_run(state)
        self.metrics.record_workflow("completed")
        await self.event_bus.publish("workflow.completed", {"run_id": run_id, "workflow_id": workflow_id})
        return dict(state)

    async def resolve_approval(self, *, run_id: str, approved: bool, actor: str = "operator", note: str = "") -> dict[str, Any]:
        state = self._runs.get(run_id) or self.repo.get_workflow_run(run_id)
        if not state:
            return {"error": "not_found", "run_id": run_id}
        state["human_approved"] = approved
        state["approved_by"] = actor
        state["checkpoints"].append(
            {
                "step": len(state["checkpoints"]),
                "node": "human_approval",
                "approved": approved,
                "actor": actor,
                "note": note,
                "ts": time.time(),
            }
        )
        state["status"] = "completed" if approved else "rejected"
        state["checkpoints"].append(
            {
                "step": len(state["checkpoints"]),
                "node": "finalize" if approved else "hitl_rejected",
                "status": state["status"],
                "ts": time.time(),
            }
        )
        self._runs[run_id] = state
        self.repo.save_workflow_run(state)
        self.metrics.record_workflow(state["status"])
        await self.event_bus.publish("workflow.resolved", {"run_id": run_id, "status": state["status"], "actor": actor})
        return dict(state)
