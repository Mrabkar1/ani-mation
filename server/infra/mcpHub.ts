import crypto from 'node:crypto';
import {
  getServiceDb,
  listDbConnections,
  listStudioProjectsSummary,
  listAuditLogs,
} from './dbManager.ts';
import { executeThroughGateway, writeGatewayAuditEntry } from './aiGateway.ts';
import { BoundedRateLimiter } from './observability.ts';
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
  redactSensitiveText,
  validateExternalUrl,
} from './security.ts';
import { searchRagIndex } from './ragMemoryEngine.ts';
import { incrementMcpCallsMetric, listFeatureFlags, listPlatformPlugins } from './productPlatform.ts';
import { dispatchThroughCommLayer, enqueueOutboxEvent } from './systemGraph.ts';

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpServerRecord {
  id: string;
  name: string;
  transport: 'internal' | 'streamable-http' | 'sse';
  endpointUrl: string;
  protocolVersion: string;
  hasToken: boolean;
  tokenMasked: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimitRpm: number;
  allowedTools: string[];
  tools: McpToolDef[];
  resources: { uri: string; name: string; mimeType: string }[];
  prompts: { name: string; description: string }[];
  enabled: boolean;
  isInternal: boolean;
  lastStatus: 'unknown' | 'connected' | 'unreachable' | 'rate_limited' | 'disabled';
  lastLatencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
}

const INTERNAL_TOOLS: McpToolDef[] = [
  {
    name: 'studio.list_projects',
    description: 'List saved Kinetix Animation Studio projects from studio_core database',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio.get_db_health',
    description: 'Inspect configured multi-database connections and latest health metrics',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'studio.query_audit_summary',
    description: 'Read latest security and administrative audit entries (secrets redacted)',
    inputSchema: { type: 'object', properties: { limit: { type: 'number' } } },
  },
  {
    name: 'studio.validate_motion_spec',
    description: 'Validate animation profile resolution (360p-4K) and FPS (24-120)',
    inputSchema: {
      type: 'object',
      properties: { resolution: { type: 'string' }, fps: { type: 'number' } },
      required: ['resolution', 'fps'],
    },
  },
  {
    name: 'studio.inspect_schema',
    description: 'Read non-sensitive table and column metadata from studio_core or ai_workflows',
    inputSchema: {
      type: 'object',
      properties: { serviceDb: { type: 'string', enum: ['studio_core', 'ai_workflows'] } },
    },
  },
  {
    name: 'studio.analyze_quality',
    description: 'Compute studio project keyframe smoothness & data integrity summary',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'studio.rag_search',
    description: 'Semantic search across indexed Kinetix architecture and motion documentation',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, topK: { type: 'number' } },
      required: ['query'],
    },
  },
  {
    name: 'studio.get_platform_health',
    description: 'Read active feature flags, plugins, and workspace architecture summary',
    inputSchema: { type: 'object', properties: {} },
  },
];

const INTERNAL_RESOURCES = [
  {
    uri: 'kinetix://architecture/services',
    name: 'Service Boundary Topology',
    mimeType: 'application/json',
  },
  {
    uri: 'kinetix://security/policy',
    name: 'Active RBAC & Vault Policy',
    mimeType: 'application/json',
  },
  {
    uri: 'kinetix://motion/interpolations',
    name: 'Supported Keyframe Interpolation Curves',
    mimeType: 'application/json',
  },
];

const INTERNAL_PROMPTS = [
  {
    name: 'director_scene_audit',
    description: 'Structured cinematic decoupage & motion smoothness check',
  },
  {
    name: 'motion_easing_refactor',
    description: 'Upgrade robotic linear keyframes to bounce, elastic, or cubic bezier timing',
  },
];

// Bounded in-memory token-bucket rate limiter per MCP server
const mcpRateBuckets = new BoundedRateLimiter(60_000, 1000);

function checkMcpRateLimit(serverId: string, maxRpm: number): boolean {
  return mcpRateBuckets.check(serverId, Math.max(1, maxRpm)).allowed;
}

export function seedInternalMcpServer() {
  const db = getServiceDb('ai_workflows');
  db.prepare(`
    INSERT OR IGNORE INTO mcp_servers (
      id, name, transport, endpoint_url, protocol_version, encrypted_token,
      timeout_ms, max_retries, rate_limit_rpm, allowed_tools_json,
      tools_json, resources_json, prompts_json, enabled, is_internal, last_status
    ) VALUES (?, ?, 'internal', 'internal://kinetix-studio-mcp', '2025-03-26', '', 5000, 1, 240, '["*"]', ?, ?, ?, 1, 1, 'connected')
  `).run(
    'mcp-kinetix-internal',
    'Kinetix Internal Studio MCP',
    JSON.stringify(INTERNAL_TOOLS),
    JSON.stringify(INTERNAL_RESOURCES),
    JSON.stringify(INTERNAL_PROMPTS)
  );
  // Keep built-in tool catalog synchronized on restarts
  db.prepare('UPDATE mcp_servers SET tools_json = ?, resources_json = ?, prompts_json = ? WHERE id = ?').run(
    JSON.stringify(INTERNAL_TOOLS),
    JSON.stringify(INTERNAL_RESOURCES),
    JSON.stringify(INTERNAL_PROMPTS),
    'mcp-kinetix-internal'
  );
}

function mapMcpRow(row: any): McpServerRecord {
  const enc = String(row.encrypted_token || '');
  return {
    id: row.id,
    name: row.name,
    transport: row.transport,
    endpointUrl: row.endpoint_url,
    protocolVersion: row.protocol_version,
    hasToken: Boolean(enc),
    tokenMasked: maskSecret(enc, true),
    timeoutMs: row.timeout_ms,
    maxRetries: row.max_retries,
    rateLimitRpm: row.rate_limit_rpm,
    allowedTools: JSON.parse(row.allowed_tools_json || '["*"]'),
    tools: JSON.parse(row.tools_json || '[]'),
    resources: JSON.parse(row.resources_json || '[]'),
    prompts: JSON.parse(row.prompts_json || '[]'),
    enabled: Boolean(row.enabled),
    isInternal: Boolean(row.is_internal),
    lastStatus: row.last_status,
    lastLatencyMs: row.last_latency_ms ?? null,
    lastError: row.last_error ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
  };
}

export function listMcpServers(): McpServerRecord[] {
  const db = getServiceDb('ai_workflows');
  return db
    .prepare('SELECT * FROM mcp_servers ORDER BY is_internal DESC, name ASC')
    .all()
    .map(mapMcpRow);
}

export function upsertMcpServer(input: {
  id?: string;
  name: string;
  transport: string;
  endpointUrl?: string;
  endpoint?: string;
  protocolVersion?: string;
  authToken?: string;
  timeoutMs?: number;
  maxRetries?: number;
  rateLimitRpm?: number;
  rateLimitPerMin?: number;
  allowedTools?: string[];
  enabled?: boolean;
}): { ok: true; record: McpServerRecord } | { ok: false; error: string } {
  const rawEndpoint = String(input.endpointUrl || input.endpoint || '');
  const urlCheck = validateExternalUrl(rawEndpoint, { allowInternalScheme: true });
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error };

  const normalizedTransport: 'internal' | 'streamable-http' | 'sse' =
    input.transport === 'internal_rpc' || input.transport === 'internal'
      ? 'internal'
      : input.transport === 'sse'
      ? 'sse'
      : 'streamable-http';

  const db = getServiceDb('ai_workflows');
  const id =
    input.id && /^[a-zA-Z0-9_-]{2,64}$/.test(input.id)
      ? input.id
      : `mcp-${crypto.randomUUID().slice(0, 8)}`;
  const existing = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id) as any;

  let encToken = existing?.encrypted_token || '';
  if (typeof input.authToken === 'string' && input.authToken.trim().length > 0) {
    encToken = encryptSecret(input.authToken.trim());
  }

  const tools = existing?.tools_json || (normalizedTransport === 'internal' ? JSON.stringify(INTERNAL_TOOLS) : '[]');
  const resources =
    existing?.resources_json || (normalizedTransport === 'internal' ? JSON.stringify(INTERNAL_RESOURCES) : '[]');
  const prompts =
    existing?.prompts_json || (normalizedTransport === 'internal' ? JSON.stringify(INTERNAL_PROMPTS) : '[]');

  db.prepare(`
    INSERT INTO mcp_servers (
      id, name, transport, endpoint_url, protocol_version, encrypted_token,
      timeout_ms, max_retries, rate_limit_rpm, allowed_tools_json,
      tools_json, resources_json, prompts_json, enabled, is_internal, last_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown')
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      transport = excluded.transport,
      endpoint_url = excluded.endpoint_url,
      protocol_version = excluded.protocol_version,
      encrypted_token = excluded.encrypted_token,
      timeout_ms = excluded.timeout_ms,
      max_retries = excluded.max_retries,
      rate_limit_rpm = excluded.rate_limit_rpm,
      allowed_tools_json = excluded.allowed_tools_json,
      enabled = excluded.enabled
  `).run(
    id,
    String(input.name || 'External MCP Server').trim().slice(0, 80),
    normalizedTransport,
    urlCheck.normalized,
    (input.protocolVersion || '2025-03-26').slice(0, 32),
    encToken,
    Math.max(500, Math.min(30000, Math.round(Number(input.timeoutMs || 10000)))),
    Math.max(0, Math.min(5, Math.round(Number(input.maxRetries ?? 2)))),
    Math.max(1, Math.min(1000, Math.round(Number(input.rateLimitRpm || input.rateLimitPerMin || 60)))),
    JSON.stringify(Array.isArray(input.allowedTools) && input.allowedTools.length ? input.allowedTools : ['*']),
    tools,
    resources,
    prompts,
    input.enabled === false ? 0 : 1,
    existing?.is_internal ? 1 : 0
  );

  return { ok: true, record: mapMcpRow(db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id)) };
}

export function deleteMcpServer(id: string): { ok: true } | { ok: false; error: string } {
  const db = getServiceDb('ai_workflows');
  const existing = db.prepare('SELECT is_internal FROM mcp_servers WHERE id = ?').get(id) as any;
  if (!existing) return { ok: false, error: 'MCP server not found' };
  if (existing.is_internal) return { ok: false, error: 'Cannot delete built-in internal MCP server' };
  db.prepare('DELETE FROM mcp_servers WHERE id = ?').run(id);
  return { ok: true };
}

function logMcpCall(entry: {
  serverId: string;
  agentId?: string;
  method: string;
  toolName?: string;
  status: string;
  latencyMs: number;
  requestPreview?: unknown;
  responsePreview?: unknown;
}) {
  const db = getServiceDb('ai_workflows');
  const reqStr = redactSensitiveText(JSON.stringify(entry.requestPreview ?? {})).slice(0, 400);
  const resStr = redactSensitiveText(JSON.stringify(entry.responsePreview ?? {})).slice(0, 500);
  db.prepare(`
    INSERT INTO mcp_logs (id, server_id, agent_id, method, tool_name, status, latency_ms, request_preview, response_preview, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    entry.serverId,
    entry.agentId || null,
    entry.method,
    entry.toolName || null,
    entry.status,
    entry.latencyMs,
    reqStr,
    resStr,
    new Date().toISOString()
  );
}

export function listMcpLogs(limit = 60) {
  const db = getServiceDb('ai_workflows');
  return db
    .prepare(
      'SELECT id, server_id as serverId, agent_id as agentId, method, tool_name as toolName, status, latency_ms as latencyMs, request_preview as requestPreview, response_preview as responsePreview, created_at as createdAt FROM mcp_logs ORDER BY created_at DESC LIMIT ?'
    )
    .all(Math.max(1, Math.min(200, limit)));
}

function executeInternalMcpRpc(method: string, params: any = {}): any {
  if (method === 'initialize') {
    return {
      protocolVersion: '2025-03-26',
      serverInfo: { name: 'kinetix-studio-mcp', version: '1.0.0' },
      capabilities: { tools: {}, resources: {}, prompts: {} },
    };
  }
  if (method === 'tools/list') {
    return { tools: INTERNAL_TOOLS };
  }
  if (method === 'resources/list') {
    return { resources: INTERNAL_RESOURCES };
  }
  if (method === 'prompts/list') {
    return { prompts: INTERNAL_PROMPTS };
  }
  if (method === 'resources/read') {
    const uri = String(params?.uri || '');
    if (uri === 'kinetix://architecture/services') {
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify({
              django: 'identity, rbac, audit',
              fastapi: 'ai workflows, real-time sse/ws, openapi',
              langchain: 'provider routing & structured prompts',
              langgraph: 'stateful dag, checkpoints, hitl gates',
              mcp: 'standardized json-rpc tool/resource bus',
            }),
          },
        ],
      };
    }
    if (uri === 'kinetix://security/policy') {
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify({
              encryption: 'AES-256-GCM',
              ssrfProtection: true,
              secretRedaction: true,
              parameterizedSql: true,
              apiKeyAuth: 'sha256-scoped',
            }),
          },
        ],
      };
    }
    if (uri === 'kinetix://motion/interpolations') {
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify({
              interpolations: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bounce', 'elastic', 'bezier', 'hold'],
              fpsRange: [24, 120],
            }),
          },
        ],
      };
    }
    throw new Error(`Unknown internal resource URI: ${uri}`);
  }
  if (method === 'prompts/get') {
    const promptName = String(params?.name || '');
    const args = params?.arguments || {};
    if (promptName === 'director_scene_audit') {
      const scene = String(args.sceneName || 'Active Scene');
      return {
        description: 'Structured cinematic decoupage & motion smoothness check',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Inspect scene "${scene}" for camera framing, pacing gaps, and keyframe smoothness across 24–120fps.`,
            },
          },
        ],
      };
    }
    if (promptName === 'motion_easing_refactor') {
      const layer = String(args.layerId || 'active-layer');
      return {
        description: 'Upgrade robotic linear keyframes to bounce, elastic, or cubic bezier timing',
        messages: [
          {
            role: 'user',
            content: {
              type: 'text',
              text: `Analyze layer "${layer}" keyframes and replace abrupt linear jumps with easeOut, bounce, or elastic easing.`,
            },
          },
        ],
      };
    }
    throw new Error(`Unknown internal prompt: ${promptName}`);
  }
  if (method === 'tools/call') {
    const toolName = String(params?.name || '');
    const args = params?.arguments || {};
    incrementMcpCallsMetric();
    if (toolName === 'studio.list_projects') {
      return { content: [{ type: 'text', text: JSON.stringify(listStudioProjectsSummary()) }] };
    }
    if (toolName === 'studio.get_db_health') {
      const conns = listDbConnections().map((c) => ({
        id: c.id,
        engine: c.engine,
        status: c.lastStatus,
        latencyMs: c.lastLatencyMs,
      }));
      return { content: [{ type: 'text', text: JSON.stringify(conns) }] };
    }
    if (toolName === 'studio.query_audit_summary') {
      const lim = Math.max(1, Math.min(20, Number(args.limit) || 10));
      return { content: [{ type: 'text', text: JSON.stringify(listAuditLogs(lim)) }] };
    }
    if (toolName === 'studio.validate_motion_spec') {
      const resOk = ['360p', '480p', '720p', '1080p', '1440p', '4K', 'Square', 'Story'].includes(
        String(args.resolution)
      );
      const fpsNum = Number(args.fps);
      const fpsOk = Number.isFinite(fpsNum) && fpsNum >= 24 && fpsNum <= 120;
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ valid: resOk && fpsOk, resolutionValid: resOk, fpsValid: fpsOk }),
          },
        ],
      };
    }
    if (toolName === 'studio.inspect_schema') {
      const targetDb = args.serviceDb === 'ai_workflows' ? 'ai_workflows' : 'studio_core';
      const targetHandle = getServiceDb(targetDb);
      const tables = targetHandle
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
        .all() as { name: string }[];
      return {
        content: [{ type: 'text', text: JSON.stringify({ serviceDb: targetDb, tables: tables.map((t) => t.name) }) }],
      };
    }
    if (toolName === 'studio.analyze_quality') {
      const projects = listStudioProjectsSummary();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              projectCount: projects.length,
              healthyConnections: listDbConnections().filter((c) => c.lastStatus === 'connected').length,
            }),
          },
        ],
      };
    }
    if (toolName === 'studio.rag_search') {
      const hits = searchRagIndex(String(args.query || ''), Number(args.topK || 4));
      return { content: [{ type: 'text', text: JSON.stringify({ hits }) }] };
    }
    if (toolName === 'studio.get_platform_health') {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              featureFlags: listFeatureFlags().map((f) => ({ key: f.key, enabled: f.enabled, rolloutPercent: f.rolloutPercent })),
              plugins: listPlatformPlugins().map((p) => p.id),
            }),
          },
        ],
      };
    }
    throw new Error(`Unknown internal MCP tool: ${toolName}`);
  }
  throw new Error(`Unsupported MCP JSON-RPC method: ${method}`);
}

export async function readMcpResource(serverId: string, uri: string) {
  const db = getServiceDb('ai_workflows');
  const server = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(serverId) as any;
  if (!server) return { ok: false as const, error: 'MCP server not found' };
  try {
    const res =
      server.transport === 'internal'
        ? executeInternalMcpRpc('resources/read', { uri })
        : await sendExternalJsonRpc(server, 'resources/read', { uri });
    return { ok: true as const, data: res };
  } catch (err: any) {
    return { ok: false as const, error: err?.message || 'Failed to read MCP resource' };
  }
}

export async function getMcpPrompt(serverId: string, name: string, args: Record<string, unknown> = {}) {
  const db = getServiceDb('ai_workflows');
  const server = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(serverId) as any;
  if (!server) return { ok: false as const, error: 'MCP server not found' };
  try {
    const res =
      server.transport === 'internal'
        ? executeInternalMcpRpc('prompts/get', { name, arguments: args })
        : await sendExternalJsonRpc(server, 'prompts/get', { name, arguments: args });
    return { ok: true as const, data: res };
  } catch (err: any) {
    return { ok: false as const, error: err?.message || 'Failed to get MCP prompt' };
  }
}

export function handleNativeMcpJsonRpc(payload: {
  id?: unknown;
  method?: string;
  params?: Record<string, unknown>;
}) {
  const reqId = payload?.id ?? null;
  const method = String(payload?.method || '');
  try {
    const result = executeInternalMcpRpc(method, payload?.params || {});
    return { jsonrpc: '2.0', id: reqId, result };
  } catch (err: any) {
    return {
      jsonrpc: '2.0',
      id: reqId,
      error: { code: -32601, message: String(err?.message || 'MCP RPC error') },
    };
  }
}

async function sendExternalJsonRpc(
  server: any,
  method: string,
  params: Record<string, unknown> = {}
): Promise<any> {
  const urlCheck = validateExternalUrl(server.endpoint_url, { allowInternalScheme: false });
  if (!urlCheck.ok) throw new Error(urlCheck.error);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'MCP-Protocol-Version': server.protocol_version || '2025-03-26',
  };
  if (server.encrypted_token) {
    const dec = decryptSecret(server.encrypted_token);
    if (dec.ok && dec.value) {
      headers.Authorization = `Bearer ${dec.value}`;
    }
  }

  const maxAttempts = Math.max(1, (server.max_retries ?? 1) + 1);
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const res = await fetch(urlCheck.normalized, {
        method: 'POST',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(server.timeout_ms || 10000),
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: crypto.randomUUID(),
          method,
          params,
        }),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} from MCP endpoint`);
      }
      const text = await res.text();
      // Support either direct JSON-RPC or SSE "data: {...}" payload
      let parsed: any;
      if (text.trim().startsWith('event:') || text.includes('\ndata:')) {
        const dataLine = text
          .split('\n')
          .find((l) => l.startsWith('data:'))
          ?.slice(5)
          .trim();
        parsed = dataLine ? JSON.parse(dataLine) : {};
      } else {
        parsed = JSON.parse(text);
      }
      if (parsed.error) {
        throw new Error(parsed.error.message || 'MCP JSON-RPC error');
      }
      return parsed.result;
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt + 1 < maxAttempts) {
        await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
      }
    }
  }
  throw lastErr || new Error('MCP request failed');
}

export async function probeAndSyncMcpServer(
  id: string
): Promise<{ ok: true; record: McpServerRecord } | { ok: false; error: string }> {
  const db = getServiceDb('ai_workflows');
  const row = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id) as any;
  if (!row) return { ok: false, error: 'MCP server not found' };

  const checkedAt = new Date().toISOString();
  if (!row.enabled) {
    db.prepare(
      'UPDATE mcp_servers SET last_status = ?, last_error = ?, last_checked_at = ? WHERE id = ?'
    ).run('disabled', 'Server disabled', checkedAt, id);
    return { ok: true, record: mapMcpRow(db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id)) };
  }

  const start = Date.now();
  try {
    if (row.transport === 'internal') {
      const initRes = executeInternalMcpRpc('initialize');
      const toolsRes = executeInternalMcpRpc('tools/list');
      const resList = executeInternalMcpRpc('resources/list');
      const promptsList = executeInternalMcpRpc('prompts/list');
      const latency = Date.now() - start;

      db.prepare(`
        UPDATE mcp_servers SET
          tools_json = ?, resources_json = ?, prompts_json = ?,
          last_status = 'connected', last_latency_ms = ?, last_error = NULL, last_checked_at = ?
        WHERE id = ?
      `).run(
        JSON.stringify(toolsRes.tools || []),
        JSON.stringify(resList.resources || []),
        JSON.stringify(promptsList.prompts || []),
        latency,
        checkedAt,
        id
      );

      logMcpCall({
        serverId: id,
        method: 'initialize + discover',
        status: 'ok',
        latencyMs: latency,
        requestPreview: { transport: 'internal' },
        responsePreview: { serverInfo: initRes.serverInfo, toolCount: (toolsRes.tools || []).length },
      });
    } else {
      await sendExternalJsonRpc(row, 'initialize', {
        protocolVersion: row.protocol_version || '2025-03-26',
        clientInfo: { name: 'kinetix-mcp-hub', version: '1.0.0' },
        capabilities: {},
      });
      const toolsRes = await sendExternalJsonRpc(row, 'tools/list').catch(() => ({ tools: [] }));
      const resList = await sendExternalJsonRpc(row, 'resources/list').catch(() => ({ resources: [] }));
      const promptsList = await sendExternalJsonRpc(row, 'prompts/list').catch(() => ({ prompts: [] }));
      const latency = Date.now() - start;

      db.prepare(`
        UPDATE mcp_servers SET
          tools_json = ?, resources_json = ?, prompts_json = ?,
          last_status = 'connected', last_latency_ms = ?, last_error = NULL, last_checked_at = ?
        WHERE id = ?
      `).run(
        JSON.stringify(toolsRes?.tools || []),
        JSON.stringify(resList?.resources || []),
        JSON.stringify(promptsList?.prompts || []),
        latency,
        checkedAt,
        id
      );
      logMcpCall({
        serverId: id,
        method: 'initialize + discover',
        status: 'ok',
        latencyMs: latency,
        requestPreview: { url: row.endpoint_url },
        responsePreview: { toolCount: (toolsRes?.tools || []).length },
      });
    }
  } catch (err: any) {
    const latency = Date.now() - start;
    const msg = String(err?.message || 'MCP handshake failed').slice(0, 220);
    db.prepare(`
      UPDATE mcp_servers SET
        last_status = 'unreachable', last_latency_ms = ?, last_error = ?, last_checked_at = ?
      WHERE id = ?
    `).run(latency, msg, checkedAt, id);

    logMcpCall({
      serverId: id,
      method: 'initialize',
      status: 'error',
      latencyMs: latency,
      requestPreview: { url: row.endpoint_url },
      responsePreview: { error: msg },
    });
  }

  return { ok: true, record: mapMcpRow(db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(id)) };
}

export async function invokeMcpTool(params: {
  serverId: string;
  toolName: string;
  argumentsObj?: Record<string, unknown>;
  agentId?: string;
  requestedBy?: string;
  correlationId?: string;
}): Promise<{ ok: true; result: unknown; latencyMs: number } | { ok: false; error: string; code: string }> {
  const db = getServiceDb('ai_workflows');
  const server = db.prepare('SELECT * FROM mcp_servers WHERE id = ?').get(params.serverId) as any;
  if (!server) return { ok: false, error: 'MCP server not found', code: 'not_found' };
  if (!server.enabled) return { ok: false, error: 'MCP server is disabled', code: 'server_disabled' };

  const serverAllow: string[] = JSON.parse(server.allowed_tools_json || '["*"]');
  if (!serverAllow.includes('*') && !serverAllow.includes(params.toolName)) {
    logMcpCall({
      serverId: params.serverId,
      agentId: params.agentId,
      method: 'tools/call',
      toolName: params.toolName,
      status: 'denied',
      latencyMs: 0,
      requestPreview: { reason: 'blocked by server tool allowlist' },
    });
    return { ok: false, error: `Tool "${params.toolName}" is not allowlisted on server`, code: 'forbidden' };
  }

  if (params.agentId) {
    const agent = db.prepare('SELECT * FROM ai_agents WHERE id = ?').get(params.agentId) as any;
    if (!agent || !agent.enabled) {
      return { ok: false, error: 'Agent not found or disabled', code: 'forbidden' };
    }
    const allowedMcpIds: string[] = JSON.parse(agent.allowed_mcp_ids_json || '[]');
    const allowedAgentTools: string[] = JSON.parse(agent.allowed_tools_json || '[]');
    if (!allowedMcpIds.includes(params.serverId) && !allowedMcpIds.includes('*')) {
      writeGatewayAuditEntry({
        agentId: params.agentId,
        requestedBy: params.requestedBy || 'agent-runtime',
        toolOrResource: `mcp:${params.serverId}/${params.toolName}`,
        operationType: 'execute',
        tier: 'tier1_read',
        requestPayload: params.argumentsObj,
        responsePayload: { denied: 'MCP server outside agent ACL' },
        durationMs: 0,
        approvalStatus: 'denied',
        outcome: 'blocked',
      });
      return { ok: false, error: `Agent "${agent.name}" lacks access to MCP server`, code: 'forbidden' };
    }
    if (!allowedAgentTools.includes('*') && !allowedAgentTools.includes(params.toolName)) {
      writeGatewayAuditEntry({
        agentId: params.agentId,
        requestedBy: params.requestedBy || 'agent-runtime',
        toolOrResource: `mcp:${params.serverId}/${params.toolName}`,
        operationType: 'execute',
        tier: 'tier1_read',
        requestPayload: params.argumentsObj,
        responsePayload: { denied: `Tool ${params.toolName} outside agent ACL` },
        durationMs: 0,
        approvalStatus: 'denied',
        outcome: 'blocked',
      });
      return { ok: false, error: `Agent "${agent.name}" lacks permission for tool "${params.toolName}"`, code: 'forbidden' };
    }
  }

  if (!checkMcpRateLimit(params.serverId, server.rate_limit_rpm || 60)) {
    return { ok: false, error: 'MCP server rate limit exceeded', code: 'rate_limited' };
  }

  const edgeId = server.transport === 'internal' ? 'edge-mcp-hub-internal' : `edge-mcp-ext-${params.serverId}`;
  const commDispatch = await dispatchThroughCommLayer({
    edgeId,
    sourceNode: 'mcp-client-hub',
    targetNode: server.transport === 'internal' ? 'mcp-server-internal' : `mcp-ext-${params.serverId}`,
    operation: `mcp.tools/call:${params.toolName}`,
    correlationId: params.correlationId,
    actor: params.agentId || params.requestedBy || 'mcp-hub',
    fn: async () =>
      executeThroughGateway({
        agentId: params.agentId || 'direct-operator',
        requestedBy: params.requestedBy || 'mcp-hub',
        operationType: 'execute',
        tier: 'tier1_read',
        toolOrResource: `mcp:${params.serverId}/${params.toolName}`,
        payload: params.argumentsObj || {},
        executor: async () => {
          return server.transport === 'internal'
            ? executeInternalMcpRpc('tools/call', {
                name: params.toolName,
                arguments: params.argumentsObj || {},
              })
            : await sendExternalJsonRpc(server, 'tools/call', {
                name: params.toolName,
                arguments: params.argumentsObj || {},
              });
        },
      }),
  });

  if (!commDispatch.ok) {
    logMcpCall({
      serverId: params.serverId,
      agentId: params.agentId,
      method: 'tools/call',
      toolName: params.toolName,
      status: 'error',
      latencyMs: commDispatch.latencyMs,
      requestPreview: params.argumentsObj,
      responsePreview: { error: commDispatch.error, code: commDispatch.code },
    });
    return { ok: false, error: commDispatch.error, code: commDispatch.code };
  }

  const gwOut = commDispatch.data;
  if (!gwOut.ok) {
    logMcpCall({
      serverId: params.serverId,
      agentId: params.agentId,
      method: 'tools/call',
      toolName: params.toolName,
      status: 'error',
      latencyMs: 0,
      requestPreview: params.argumentsObj,
      responsePreview: { error: gwOut.error },
    });
    return { ok: false, error: gwOut.error, code: gwOut.code === 'forbidden' ? 'forbidden' : 'mcp_error' };
  }

  logMcpCall({
    serverId: params.serverId,
    agentId: params.agentId,
    method: 'tools/call',
    toolName: params.toolName,
    status: 'ok',
    latencyMs: gwOut.durationMs,
    requestPreview: params.argumentsObj,
    responsePreview: gwOut.data,
  });

  enqueueOutboxEvent({
    eventType: 'MCP Tool Invoked',
    aggregateType: 'mcp_tool',
    aggregateId: `${params.serverId}:${params.toolName}`,
    correlationId: commDispatch.correlationId,
    payload: {
      serverId: params.serverId,
      toolName: params.toolName,
      agentId: params.agentId || 'direct-operator',
      latencyMs: gwOut.durationMs,
    },
  });

  return { ok: true, result: gwOut.data, latencyMs: gwOut.durationMs };
}
