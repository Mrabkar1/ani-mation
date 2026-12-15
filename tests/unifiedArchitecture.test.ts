import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import express from 'express';

// Isolate all SQLite DBs in a fresh temp directory before loading server infra
const TEST_DATA_DIR = `/tmp/kinetix-arch-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
process.env.KINETIX_DATA_DIR = TEST_DATA_DIR;
process.env.INFRA_JWT_SECRET = 'test-jwt-secret-unified-arch-suite-32chars';
process.env.INFRA_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { bootstrapInfraStorage, mountInfraControlPlane } = await import('../server/infraControlPlane');
const {
  analyzeNodeImpact,
  dispatchThroughCommLayer,
  getSystemArchitectureSnapshot,
  runArchitectureAudit,
  runServiceDiscovery,
} = await import('../server/infra/systemGraph');
const { invokeMcpTool } = await import('../server/infra/mcpHub');
const { apiTelemetryMiddleware } = await import('../server/infra/observability');

let server: http.Server | null = null;
let mockMcpServer: http.Server | null = null;
let baseUrl = '';
let mockMcpUrl = '';
let adminToken = '';

before(async () => {
  // Spin up an actual external JSON-RPC 2.0 MCP Server on loopback for Stage 2 dynamic sync
  mockMcpServer = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      res.setHeader('Content-Type', 'application/json');
      if (body.method === 'initialize') {
        res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} } } }));
        return;
      }
      if (body.method === 'tools/list') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              tools: [
                {
                  name: 'external.echo_motion',
                  description: 'Real external HTTP JSON-RPC motion telemetry tool',
                  inputSchema: { type: 'object', properties: { clip: { type: 'string' } } },
                },
              ],
            },
          })
        );
        return;
      }
      if (body.method === 'tools/call') {
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: body.id,
            result: {
              content: [{ type: 'text', text: 'External MCP executed cleanly' }],
              structuredContent: { echoed: body.params?.arguments || {}, tool: body.params?.name },
            },
          })
        );
        return;
      }
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: {} }));
    });
  });

  await new Promise<void>((resolve) => {
    mockMcpServer!.listen(0, '127.0.0.1', () => {
      const addr = mockMcpServer!.address() as any;
      mockMcpUrl = `http://127.0.0.1:${addr.port}/rpc`;
      resolve();
    });
  });

  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(apiTelemetryMiddleware);
  bootstrapInfraStorage();
  mountInfraControlPlane(app);

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server!.address() as any;
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  const bootRes = await fetch(`${baseUrl}/api/v1/security/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'KinetixAdmin#2026' }),
  });
  assert.equal(bootRes.status, 201);
  const bootJson = await bootRes.json();
  adminToken = bootJson.token;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()));
  }
  if (mockMcpServer) {
    await new Promise<void>((resolve) => mockMcpServer!.close(() => resolve()));
  }
  try {
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  } catch {
    /* ignore cleanup failure */
  }
});

describe('Unified Graph-Based System Architecture, Dynamic Registry & Observability Suite', () => {
  test('Stage 1: Dynamic Registry discovery, RBAC enforcement, SSRF rejection, heartbeat & safe deregistration', async () => {
    // 1. Discovery populates components and version history
    const disc = await runServiceDiscovery({ actor: 'test-suite', probeUpstreams: false });
    assert.ok(disc.discoveredCount >= 10);
    assert.ok(disc.activeCount >= 10);
    assert.ok(getSystemArchitectureSnapshot().edges.length >= 10);

    // 2. Unauthenticated write must return 401
    const unauthReg = await fetch(`${baseUrl}/api/v1/registry/components`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'svc-unauth', name: 'Blocked Service' }),
    });
    assert.equal(unauthReg.status, 401);

    // 3. SSRF block on cloud metadata endpoint
    const ssrfRes = await fetch(`${baseUrl}/api/v1/registry/components`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'svc-ssrf-bad',
        name: 'Metadata Probe',
        endpointUrl: 'http://169.254.169.254/latest/meta-data',
      }),
    });
    assert.equal(ssrfRes.status, 400);

    // 4. Valid component registration appears in live graph & bumps version
    const versionsBefore = (await (await fetch(`${baseUrl}/api/v1/registry/versions`)).json()).versions.length;
    const regRes = await fetch(`${baseUrl}/api/v1/registry/components`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'svc-render-worker',
        name: 'Distributed Render Worker',
        componentType: 'worker',
        layer: 4,
        version: '2.1.0',
        endpointUrl: 'https://render-worker.example.com/health',
        dependencies: ['comm-layer', 'db-studio-core'],
      }),
    });
    assert.equal(regRes.status, 201);

    const hbRes = await fetch(`${baseUrl}/api/v1/registry/components/svc-render-worker/heartbeat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ healthStatus: 'online' }),
    });
    assert.equal(hbRes.status, 200);

    const graphAfterReg = await (await fetch(`${baseUrl}/api/v1/architecture/graph`)).json();
    assert.ok(graphAfterReg.nodes.some((n: any) => n.id === 'svc-render-worker'));
    assert.ok(graphAfterReg.registryVersions.length >= versionsBefore);

    // 5. Safe deregistration removes component from active graph
    const delRes = await fetch(`${baseUrl}/api/v1/registry/components/svc-render-worker`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delRes.status, 200);
    const graphAfterDel = await (await fetch(`${baseUrl}/api/v1/architecture/graph`)).json();
    assert.equal(graphAfterDel.nodes.some((n: any) => n.id === 'svc-render-worker'), false);
  });

  test('Stage 2: Dynamic external MCP server discovery, tool invocation & auto-sync into Registry', async () => {
    const createMcp = await fetch(`${baseUrl}/api/v1/mcp/servers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        id: 'mock-ext-motion',
        name: 'External Motion Telemetry MCP',
        transport: 'streamable-http',
        endpointUrl: mockMcpUrl,
        timeoutMs: 3000,
        maxRetries: 1,
        rateLimitRpm: 120,
      }),
    });
    assert.equal(createMcp.status, 200);

    const probeRes = await fetch(`${baseUrl}/api/v1/mcp/servers/mock-ext-motion/probe`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(probeRes.status, 200);
    const probeJson = await probeRes.json();
    assert.equal(probeJson.server.lastStatus, 'connected');

    const graphWithMcp = await (await fetch(`${baseUrl}/api/v1/architecture/graph`)).json();
    const mcpNode = graphWithMcp.nodes.find((n: any) => n.id === 'mcp-ext-mock-ext-motion');
    assert.ok(mcpNode, 'External MCP server must auto-register in Architecture Graph');
    assert.ok(mcpNode.connectedMcpTools.includes('external.echo_motion'));

    // Cleanup external MCP removes node cleanly from registry
    const delMcp = await fetch(`${baseUrl}/api/v1/mcp/servers/mock-ext-motion`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delMcp.status, 200);
    const graphAfterMcpDel = await (await fetch(`${baseUrl}/api/v1/architecture/graph`)).json();
    assert.equal(graphAfterMcpDel.nodes.some((n: any) => n.id === 'mcp-ext-mock-ext-motion'), false);
  });

  test('Stage 3: Edge governance toggle blocks runtime calls and Idempotent Communication Layer deduplicates', async () => {
    // Disable internal MCP edge via Admin API
    const disableRes = await fetch(`${baseUrl}/api/v1/architecture/edges/edge-mcp-hub-internal/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ enabled: false, reason: 'Maintenance isolation test' }),
    });
    assert.equal(disableRes.status, 200);

    // Runtime call through MCP Hub must be blocked by Communication Layer
    const blockedInvoke = await invokeMcpTool({
      serverId: 'mcp-kinetix-internal',
      toolName: 'studio.get_db_health',
      argumentsObj: {},
      agentId: 'agent-studio-director',
      requestedBy: 'admin',
      correlationId: 'corr-blocked-test',
    });
    assert.equal(blockedInvoke.ok, false);
    assert.match(String(blockedInvoke.error), /disabled/i);

    // Re-enable edge
    const enableRes = await fetch(`${baseUrl}/api/v1/architecture/edges/edge-mcp-hub-internal/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ enabled: true, reason: 'Restore operational connectivity' }),
    });
    assert.equal(enableRes.status, 200);

    // Verify idempotency deduplication & observed_runtime transition
    let execCount = 0;
    const idemKey = `idem-${Date.now()}`;
    const first = await dispatchThroughCommLayer({
      edgeId: 'edge-comm-aigateway',
      operation: 'idempotent_policy_probe',
      idempotencyKey: idemKey,
      correlationId: 'corr-idem-01',
      fn: () => {
        execCount += 1;
        return { verified: true };
      },
    });
    const second = await dispatchThroughCommLayer({
      edgeId: 'edge-comm-aigateway',
      operation: 'idempotent_policy_probe',
      idempotencyKey: idemKey,
      correlationId: 'corr-idem-01',
      fn: () => {
        execCount += 1;
        return { verified: true };
      },
    });
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(second.deduplicated, true);
    assert.equal(execCount, 1);
  });

  test('Stage 4: Correlated E2E trace across Gateway -> Supervisor -> MCP -> DB + Transactional Outbox delivery', async () => {
    const traceRes = await fetch(`${baseUrl}/api/v1/architecture/trace/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
        'x-correlation-id': 'corr-e2e-stage4-001',
      },
      body: JSON.stringify({ prompt: 'Verify Supervisor -> MCP -> Studio DB correlated pipeline' }),
    });
    assert.equal(traceRes.status, 201);
    const traceJson = await traceRes.json();
    assert.equal(traceJson.trace.correlationId, 'corr-e2e-stage4-001');
    assert.equal(traceJson.trace.status, 'completed');
    assert.ok(traceJson.trace.spans.length >= 6);
    assert.ok(traceJson.trace.outboxEvents.some((e: any) => e.eventType === 'Task Completed' && e.status === 'published'));

    // Also verify manual Outbox flush endpoint
    const flushRes = await fetch(`${baseUrl}/api/v1/architecture/outbox/flush`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(flushRes.status, 200);
  });

  test('Stage 5: 10-point Dependency Audit & Blast-Radius Impact Analysis on core database', async () => {
    const snap = getSystemArchitectureSnapshot();
    assert.equal(snap.audit.checksSummary.orphan_node, 0);
    assert.equal(snap.audit.checksSummary.dead_api, 0);
    assert.equal(snap.audit.checksSummary.unauthorized_connection, 0);

    const auditRes = await fetch(`${baseUrl}/api/v1/architecture/audit`);
    assert.equal(auditRes.status, 200);
    const auditJson = await auditRes.json();
    assert.equal(auditJson.audit.healthy, true);

    const impact = analyzeNodeImpact('db-studio-core');
    assert.equal(impact.severity, 'critical');
    assert.ok(impact.directDependents.includes('studio-engines'));
    assert.ok(impact.affectedEdges.includes('edge-studio-db-core'));

    const impactRes = await fetch(`${baseUrl}/api/v1/architecture/impact/db-studio-core`);
    assert.equal(impactRes.status, 200);
    const impactJson = await impactRes.json();
    assert.equal(impactJson.impact.nodeId, 'db-studio-core');
    void runArchitectureAudit;
  });
});
