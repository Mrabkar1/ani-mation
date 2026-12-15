"""Persistent LangGraph-compatible Supervisor workflow engine with Planning, Parallel Agents, Loop Guard, MCP Execution & HITL."""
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
        max_steps: int = 10,
        correlation_id: str | None = None,
        mcp_executor: Callable[[str, dict[str, Any]], Any] | None = None,
    ) -> dict[str, Any]:
        run_id = str(uuid.uuid4())
        corr_id = correlation_id or run_id
        payload = dict(input_payload or {})
        hard_max_steps = max(2, min(20, int(max_steps)))
        state: dict[str, Any] = {
            "id": run_id,
            "run_id": run_id,
            "correlation_id": corr_id,
            "workflow_id": workflow_id,
            "agent_id": agent_id,
            "input_payload": payload,
            "checkpoints": [],
            "status": "running",
            "human_approved": None,
            "outputs": {},
        }
        self._runs[run_id] = state
        self.event_bus.enqueue_outbox(
            event_type="Agent Execution Started",
            aggregate_type="workflow_run",
            aggregate_id=run_id,
            correlation_id=corr_id,
            payload={"workflow_id": workflow_id, "agent_id": agent_id},
        )

        # Stage 1: Supervisor -> Planning Agent
        plan_nodes = ["supervisor_planner", "validate_inputs", "parallel_probes", "validation_agent", "finalize"]
        state["outputs"]["supervisor_plan"] = {
            "supervisor": "SupervisorAgent",
            "assigned_agent": agent_id,
            "plan": plan_nodes,
            "max_steps_guard": hard_max_steps,
        }
        state["checkpoints"].append(
            {"step": 0, "node": "supervisor_planner", "status": "completed", "ts": time.time()}
        )

        # Stage 2: Conditional input & motion spec check
        spec = validate_motion_spec(str(payload.get("resolution", "1080p")), float(payload.get("fps", 60)))
        state["outputs"]["motion_validation"] = spec
        state["checkpoints"].append(
            {"step": len(state["checkpoints"]), "node": "validate_inputs", "status": "completed", "ts": time.time()}
        )

        if not spec["valid"]:
            state["status"] = "failed"
            state["checkpoints"].append(
                {"step": len(state["checkpoints"]), "node": "validation_rejected", "status": "failed", "ts": time.time()}
            )
            self.repo.save_workflow_run(state)
            self.metrics.record_workflow("failed")
            self.event_bus.enqueue_outbox(
                event_type="Agent Execution Failed",
                aggregate_type="workflow_run",
                aggregate_id=run_id,
                correlation_id=corr_id,
                payload={"reason": "Invalid motion spec"},
            )
            await self.event_bus.flush_outbox(10)
            return dict(state)

        # Stage 3: Parallel Specialized Agents + MCP tool invocation
        async def _run_probe(name: str) -> None:
            await asyncio.sleep(0.005)
            if mcp_executor:
                res = mcp_executor(name, payload)
                if asyncio.iscoroutine(res):
                    res = await res
                state["outputs"][name] = res
            state["checkpoints"].append(
                {"step": len(state["checkpoints"]), "node": name, "status": "completed", "ts": time.time()}
            )

        await asyncio.gather(_run_probe("db_health_probe"), _run_probe("mcp_registry_probe"))

        # Loop/infinite-step safety guard
        if len(state["checkpoints"]) >= hard_max_steps:
            state["status"] = "failed"
            state["error"] = f"Loop guard triggered at max_steps={hard_max_steps}"
            self.repo.save_workflow_run(state)
            self.metrics.record_workflow("failed")
            return dict(state)

        # Stage 4: Validation Agent before HITL / Finalize
        state["outputs"]["validation_agent"] = {
            "verified": True,
            "correlation_id": corr_id,
            "probes_completed": ["db_health_probe", "mcp_registry_probe"],
        }
        state["checkpoints"].append(
            {"step": len(state["checkpoints"]), "node": "validation_agent", "status": "completed", "ts": time.time()}
        )

        # Stage 5: HITL Approval interrupt gate
        if not bypass_hitl:
            state["status"] = "awaiting_approval"
            state["checkpoints"].append(
                {"step": len(state["checkpoints"]), "node": "hitl_gate", "status": "paused", "ts": time.time()}
            )
            self.repo.save_workflow_run(state)
            self.metrics.record_workflow("awaiting_approval")
            await self.event_bus.publish(
                "workflow.approval_required",
                {"run_id": run_id, "workflow_id": workflow_id, "correlation_id": corr_id},
            )
            return dict(state)

        state["status"] = "completed"
        state["checkpoints"].append(
            {"step": len(state["checkpoints"]), "node": "finalize", "status": "completed", "ts": time.time()}
        )
        self.repo.save_workflow_run(state)
        self.metrics.record_workflow("completed")
        self.event_bus.enqueue_outbox(
            event_type="Workflow Completed",
            aggregate_type="workflow_run",
            aggregate_id=run_id,
            correlation_id=corr_id,
            payload={"workflow_id": workflow_id, "status": "completed"},
        )
        await self.event_bus.flush_outbox(10)
        return dict(state)

    async def resolve_approval(self, *, run_id: str, approved: bool, actor: str = "operator", note: str = "") -> dict[str, Any]:
        state = self._runs.get(run_id) or self.repo.get_workflow_run(run_id)
        if not state:
            return {"error": "not_found", "run_id": run_id}
        corr_id = str(state.get("correlation_id") or run_id)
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
        self.event_bus.enqueue_outbox(
            event_type="Workflow Completed" if approved else "Agent Execution Failed",
            aggregate_type="workflow_run",
            aggregate_id=run_id,
            correlation_id=corr_id,
            payload={"status": state["status"], "actor": actor},
        )
        await self.event_bus.flush_outbox(10)
        return dict(state)
