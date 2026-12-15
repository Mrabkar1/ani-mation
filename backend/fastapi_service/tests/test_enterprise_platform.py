"""Standalone Python unit & integration tests (zero external deps, runnable via unittest or pytest)."""
from __future__ import annotations

import asyncio
import sys
import unittest
from pathlib import Path

SERVICE_ROOT = Path(__file__).resolve().parents[1]
PARENT_ROOT = SERVICE_ROOT.parent
if str(PARENT_ROOT) not in sys.path:
    sys.path.insert(0, str(PARENT_ROOT))

from fastapi_service.ai_engine.graph_runner import LangGraphWorkflowRunner  # noqa: E402
from fastapi_service.app.core.container import build_container  # noqa: E402
from fastapi_service.app.core.security import (  # noqa: E402
    hash_password,
    redact_sensitive_text,
    sign_jwt,
    validate_external_url,
    verify_jwt,
    verify_password,
)
from fastapi_service.app.modules.motion_module import SUPPORTED_INTERPOLATIONS, evaluate_easing  # noqa: E402


class EnterprisePythonPlatformTests(unittest.TestCase):
    def setUp(self) -> None:
        self.container = build_container(db_path=":memory:", reload_settings=True)

    def test_security_jwt_scrypt_api_keys_ssrf(self) -> None:
        pw_hash = hash_password("KinetixSecure#2026")
        self.assertTrue(verify_password("KinetixSecure#2026", pw_hash))
        self.assertFalse(verify_password("wrong", pw_hash))

        token = sign_jwt("architect", "admin", self.container.settings.jwt_secret)
        principal = verify_jwt(token, self.container.settings.jwt_secret)
        self.assertIsNotNone(principal)
        self.assertEqual(principal.role, "admin")  # type: ignore[union-attr]

        raw_key, key_rec = self.container.platform.create_api_key(name="ci-runner", role="operator")
        self.assertTrue(raw_key.startswith("kx_live_"))
        authed = self.container.platform.authenticate_api_key(raw_key)
        self.assertIsNotNone(authed)
        self.assertEqual(authed.role, "operator")  # type: ignore[union-attr]
        self.assertTrue(self.container.platform.revoke_api_key(key_rec.id))
        self.assertIsNone(self.container.platform.authenticate_api_key(raw_key))

        ok, _, err = validate_external_url("http://169.254.169.254/latest/meta-data")
        self.assertFalse(ok)
        self.assertIn("SSRF", err)

        redacted = redact_sensitive_text("Authorization: Bearer supersecret_token_12345 AIzaSySecretKey9876543210123456")
        self.assertNotIn("supersecret", redacted)
        self.assertNotIn("AIzaSy", redacted)

    def test_native_mcp_server_tools_resources_prompts_and_acl(self) -> None:
        init_res = self.container.mcp_server.handle_jsonrpc({"jsonrpc": "2.0", "id": 1, "method": "initialize"})
        self.assertEqual(init_res["result"]["protocolVersion"], "2025-03-26")

        tools_res = self.container.mcp_server.handle_jsonrpc({"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
        tool_names = {t["name"] for t in tools_res["result"]["tools"]}
        self.assertIn("studio.validate_motion_spec", tool_names)
        self.assertIn("studio.rag_search", tool_names)

        allowed_call = self.container.mcp_server.handle_jsonrpc(
            {
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {"name": "studio.validate_motion_spec", "arguments": {"resolution": "1080p", "fps": 60}},
            },
            agent_id="agent-studio-director",
        )
        self.assertTrue(allowed_call["result"]["structuredContent"]["valid"])

        denied_call = self.container.mcp_server.handle_jsonrpc(
            {
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {"name": "studio.get_platform_health", "arguments": {}},
            },
            agent_id="agent-studio-copilot",
        )
        self.assertIn("error", denied_call)
        self.assertEqual(denied_call["error"]["code"], -32003)

        res_read = self.container.mcp_server.handle_jsonrpc(
            {"jsonrpc": "2.0", "id": 5, "method": "resources/read", "params": {"uri": "kinetix://motion/interpolations"}}
        )
        self.assertIn("bounce", res_read["result"]["contents"][0]["text"])

        prompt_get = self.container.mcp_server.handle_jsonrpc(
            {"jsonrpc": "2.0", "id": 6, "method": "prompts/get", "params": {"name": "enterprise_scene_audit", "arguments": {"scene_name": "Boiler"}}}
        )
        self.assertIn("Boiler", prompt_get["result"]["messages"][0]["content"]["text"])

    def test_rag_memory_and_product_platform(self) -> None:
        ingest_info = self.container.rag.ingest(
            title="Custom Elastic Rigging Spec",
            content="Elastic rigging uses damped harmonic oscillation for bouncy studio character squash and stretch.",
            source="unit-test",
        )
        self.assertGreaterEqual(ingest_info["chunks_indexed"], 1)
        hits = self.container.rag.search("harmonic oscillation elastic character")
        self.assertGreaterEqual(len(hits), 1)
        self.assertEqual(hits[0]["source"], "unit-test")

        self.container.memory.add_turn(session_id="sess-1", role="user", content="Add bounce easing on frame 24")
        history = self.container.memory.get_history("sess-1")
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0].role, "user")

        flag = self.container.platform.set_feature_flag("rag.semantic_search", False, rollout_percent=50)
        self.assertFalse(flag.enabled)
        self.assertEqual(flag.rollout_percent, 50)

        ok, wh, secret, _ = self.container.webhooks.register(
            url="https://hooks.example.com/kinetix",
            events=["workflow.completed"],
        )
        self.assertTrue(ok)
        self.assertIsNotNone(wh)
        self.assertTrue((secret or "").startswith("whsec_"))
        deliveries = self.container.webhooks.prepare_delivery("workflow.completed", {"run_id": "r1"})
        self.assertEqual(len(deliveries), 1)
        self.assertTrue(deliveries[0]["signature_header"].startswith("sha256="))

    def test_langgraph_stateful_engine_and_motion_curves(self) -> None:
        self.assertIn("bounce", SUPPORTED_INTERPOLATIONS)
        self.assertIn("elastic", SUPPORTED_INTERPOLATIONS)
        self.assertAlmostEqual(evaluate_easing(1.0, "bounce"), 1.0, places=4)
        self.assertAlmostEqual(evaluate_easing(1.0, "elastic"), 1.0, places=4)

        async def _run() -> None:
            paused = await self.container.graph_engine.start(
                workflow_id="wf-studio-audit",
                agent_id="agent-studio-director",
                input_payload={"resolution": "1080p", "fps": 60},
                bypass_hitl=False,
            )
            self.assertEqual(paused["status"], "awaiting_approval")
            resumed = await self.container.graph_engine.resolve_approval(
                run_id=paused["run_id"], approved=True, actor="architect"
            )
            self.assertEqual(resumed["status"], "completed")

            compat = LangGraphWorkflowRunner()
            c_paused = await compat.start("wf-studio-audit", "agent-studio-director", {"scene": "Intro"}, require_approval=True)
            self.assertEqual(c_paused["status"], "awaiting_approval")
            c_done = await compat.resolve_approval(c_paused["id"], approved=True, actor="admin-test")
            self.assertEqual(c_done["status"], "completed")
            self.assertTrue(any(cp["node"] == "human_approval" for cp in c_done["checkpoints"]))

        asyncio.run(_run())
        prom = self.container.metrics.render_prometheus()
        self.assertIn("kinetix_workflow_runs_total", prom)

    def test_central_error_alert_service_dedup_redaction_and_rbac(self) -> None:
        # 1. Capture with secret and CRLF injection attempt
        rec = self.container.alerts.capture(
            condition_type="api.server_error",
            severity="medium",
            module="backend",
            endpoint="/api/v1/workflows/run",
            method="POST",
            http_status=500,
            correlation_id="corr-py-001",
            user_actor="op-tester",
            message_en="Crash\r\n[FORGED_LOG] Bearer topsecret_token_99999 AIzaSySecretKey1234567890123456",
            message_fa="خطای داخلی سرور رخ داد.",
            stack_trace="Traceback: token=kx_live_abcd1234567890whsec_test99999999",
        )
        self.assertTrue(rec.error_code.startswith("ERR-"))
        self.assertNotIn("\n", rec.message_en)
        self.assertNotIn("topsecret_token", rec.message_en)
        self.assertNotIn("AIzaSy", rec.message_en)
        self.assertNotIn("kx_live_", rec.stack_trace_masked)

        # 2. Deduplication + spike escalation after 5 hits
        for _ in range(4):
            rec = self.container.alerts.capture(
                condition_type="api.server_error",
                severity="medium",
                module="backend",
                endpoint="/api/v1/workflows/run",
                method="POST",
                http_status=500,
                message_en="Repeated crash",
            )
        self.assertEqual(rec.occurrence_count, 5)
        self.assertEqual(rec.severity, "high")

        # 3. RBAC field gating
        public_view = self.container.alerts.overview(include_sensitive=False)
        self.assertEqual(len(public_view["alerts"]), 1)
        self.assertNotIn("stackTrace", public_view["alerts"][0])
        self.assertNotIn("userActor", public_view["alerts"][0])

        admin_view = self.container.alerts.overview(include_sensitive=True)
        self.assertIn("stackTrace", admin_view["alerts"][0])
        self.assertEqual(admin_view["alerts"][0]["userActor"], "op-tester")

        # 4. Lifecycle transitions
        updated = self.container.alerts.update_status(
            rec.id, status="resolved", assignee="sre-lead", admin_notes="Patched worker", actor="admin"
        )
        self.assertIsNotNone(updated)
        self.assertEqual(updated.status, "resolved")  # type: ignore[union-attr]
        self.assertEqual(updated.assignee, "sre-lead")  # type: ignore[union-attr]

    def test_system_registry_impact_audit_and_transactional_outbox(self) -> None:
        async def _run() -> None:
            # 1. Service discovery & snapshot audit
            disc = self.container.system_graph.discover_components(actor="unittest")
            self.assertGreaterEqual(disc["total_components"], 9)
            snap = self.container.system_graph.snapshot()
            self.assertTrue(snap["audit"]["healthy"])
            orphan_anomalies = [a for a in snap["audit"]["anomalies"] if a["category"] == "orphan_node"]
            self.assertEqual(orphan_anomalies, [])

            # 2. Component registration + SSRF guard
            ok_bad, _, err_bad = self.container.system_graph.register_component(
                {"id": "bad-ssrf-node", "name": "SSRF Test", "endpoint_url": "http://169.254.169.254/latest/meta-data"},
                actor="tester",
            )
            self.assertFalse(ok_bad)
            self.assertIn("SSRF", err_bad)

            ok_good, comp, _ = self.container.system_graph.register_component(
                {
                    "id": "ext-analytics-svc",
                    "name": "External Analytics Engine",
                    "component_type": "external",
                    "layer": 3,
                    "endpoint_url": "https://analytics.example.com/api",
                },
                actor="tester",
            )
            self.assertTrue(ok_good)
            self.assertIsNotNone(comp)

            # 3. Impact analysis on core repository
            impact = self.container.system_graph.analyze_impact("db-sqlite-repo")
            self.assertEqual(impact["severity"], "critical")
            self.assertGreaterEqual(len(impact["direct_dependents"]), 1)

            # 4. Transactional Outbox delivery
            received: list[dict] = []

            async def _subscriber(ev_type: str, ev: dict) -> None:
                received.append({"type": ev_type, **ev})

            self.container.event_bus.subscribe("Component Registered", _subscriber)
            flush_stats = await self.container.event_bus.flush_outbox(20)
            self.assertGreaterEqual(flush_stats["published"], 1)
            self.assertGreaterEqual(len(received), 1)

        asyncio.run(_run())

    def test_external_mcp_client_jsonrpc_discovery_and_supervisor_loop_guard(self) -> None:
        import json
        import threading
        from http.server import BaseHTTPRequestHandler, HTTPServer
        from fastapi_service.app.integrations.mcp.client import ExternalMcpRegistry, ExternalMcpTarget

        class _MockMcpHandler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return

            def do_POST(self) -> None:
                length = int(self.headers.get("Content-Length", "0"))
                req_json = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
                method = req_json.get("method")
                if method == "initialize":
                    result = {"protocolVersion": "2025-03-26", "capabilities": {"tools": {}}}
                elif method == "tools/list":
                    result = {"tools": [{"name": "py.motion_probe", "description": "Inspect motion curve", "inputSchema": {"type": "object"}}]}
                elif method == "resources/list":
                    result = {"resources": [{"uri": "kinetix://py/spec", "name": "Spec", "mimeType": "application/json"}]}
                elif method == "prompts/list":
                    result = {"prompts": [{"name": "py_audit", "description": "Audit prompt"}]}
                elif method == "tools/call":
                    result = {
                        "content": [{"type": "text", "text": "Python MCP call succeeded"}],
                        "structuredContent": {"fps": 60, "args": req_json.get("params", {}).get("arguments", {})},
                    }
                else:
                    result = {}
                payload = json.dumps({"jsonrpc": "2.0", "id": req_json.get("id"), "result": result}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        httpd = HTTPServer(("127.0.0.1", 0), _MockMcpHandler)
        port = httpd.server_address[1]
        thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        thread.start()

        try:
            async def _run() -> None:
                client = ExternalMcpRegistry(allowed_hosts=("127.0.0.1",))
                ok, err = client.register(
                    ExternalMcpTarget(id="ext-py-mcp", name="Py Test MCP", endpoint_url=f"http://127.0.0.1:{port}/rpc")
                )
                self.assertTrue(ok, msg=err)
                disc = await client.discover_server("ext-py-mcp")
                self.assertEqual(disc["status"], "connected")
                self.assertEqual(disc["tools_count"], 1)

                lc_tools = client.as_langchain_tools()
                self.assertEqual(len(lc_tools), 1)
                self.assertEqual(lc_tools[0]["tool_name"], "py.motion_probe")

                call_res = await client.call_tool("ext-py-mcp", "py.motion_probe", {"clip": "intro"})
                self.assertTrue(call_res["ok"])
                self.assertEqual(call_res["normalized"], "Python MCP call succeeded")
                self.assertEqual(call_res["raw"]["structuredContent"]["fps"], 60)

                # Disable blocks runtime call
                client.set_enabled("ext-py-mcp", False)
                blocked = await client.call_tool("ext-py-mcp", "py.motion_probe", {})
                self.assertFalse(blocked["ok"])

                # Supervisor loop guard triggers cleanly when max_steps is exceeded
                guarded = await self.container.graph_engine.start(
                    workflow_id="wf-studio-audit",
                    agent_id="agent-studio-director",
                    input_payload={"fps": 60, "resolution": "1080p"},
                    bypass_hitl=True,
                    max_steps=2,
                )
                self.assertEqual(guarded["status"], "failed")
                self.assertIn("Loop guard", guarded.get("error", ""))

            asyncio.run(_run())
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    unittest.main()
