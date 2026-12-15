import crypto from 'node:crypto';
import { getServiceDb, writeAuditLog } from './dbManager.ts';
import { AuthPrincipal, InfraRole, validateExternalUrl } from './security.ts';
import { getTelemetrySummary } from './observability.ts';
import { getRagQueryCount } from './ragMemoryEngine.ts';
import { emitInfraEvent } from './aiOrchestrator.ts';

export interface PlatformOrgRecord {
  id: string;
  slug: string;
  name: string;
  planTier: string;
  maxAgents: number;
  maxMonthlyTokens: number;
  createdAt: string;
}

export interface FeatureFlagRecord {
  key: string;
  name: string;
  description: string;
  enabled: boolean;
  rolloutPercent: number;
  updatedAt: string;
}

export interface ScopedApiKeyRecord {
  id: string;
  orgId: string;
  name: string;
  keyPrefix: string;
  role: InfraRole;
  scopes: string[];
  revoked: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface WebhookRecord {
  id: string;
  orgId: string;
  url: string;
  events: string[];
  enabled: boolean;
  lastStatus: string;
  deliveriesCount: number;
  lastDeliveredAt: string | null;
  createdAt: string;
}

export interface PlatformPluginRecord {
  id: string;
  name: string;
  category: string;
  version: string;
  enabled: boolean;
  capabilities: string[];
}

const DEFAULT_FLAGS: Array<[string, string, string, boolean, number]> = [
  ['ai.langgraph_hitl', 'LangGraph HITL Gate', 'Require operator sign-off before finalizing sensitive workflow graphs.', true, 100],
  ['mcp.dynamic_tools', 'MCP Native JSON-RPC Server', 'Expose Tools, Resources, and Prompts on /api/v1/mcp/rpc.', true, 100],
  ['rag.semantic_search', 'RAG Cosine Vector Search', 'Retrieve grounded studio documentation chunks for AI workflows.', true, 100],
  ['telemetry.prometheus_export', 'Prometheus OpenMetrics', 'Expose machine-readable runtime counters on /api/v1/metrics.', true, 100],
];

const BUILTIN_PLUGINS: PlatformPluginRecord[] = [
  { id: 'plugin-langchain-gemini', name: 'LangChain Gemini Adapter', category: 'ai_provider', version: '2.0.0', enabled: true, capabilities: ['structured_output', 'vision', 'tool_calling'] },
  { id: 'plugin-langgraph-hitl', name: 'LangGraph Checkpoint & HITL Engine', category: 'orchestrator', version: '2.0.0', enabled: true, capabilities: ['dag_fanout', 'checkpointing', 'human_approval'] },
  { id: 'plugin-mcp-jsonrpc', name: 'Native MCP JSON-RPC 2.0 Server', category: 'mcp_server', version: '2025-03-26', enabled: true, capabilities: ['tools', 'resources', 'prompts', 'agent_acl'] },
  { id: 'plugin-rag-vector', name: 'RAG TF-IDF Cosine Retriever', category: 'rag_engine', version: '1.2.0', enabled: true, capabilities: ['chunking', 'cosine_similarity', 'memory'] },
];

let mcpCallsCounter = 0;

export function incrementMcpCallsMetric() {
  mcpCallsCounter += 1;
}

export function seedProductPlatformDefaults() {
  const db = getServiceDb('audit_security');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT OR IGNORE INTO platform_organizations (id, slug, name, plan_tier, max_agents, max_monthly_tokens, created_at)
    VALUES ('org-default', 'kinetix-core', 'Kinetix Enterprise Workspace', 'enterprise', 25, 2000000, ?)
  `).run(now);

  const insertFlag = db.prepare(`
    INSERT OR IGNORE INTO platform_feature_flags (key, name, description, enabled, rollout_percent, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const [key, name, desc, enabled, rollout] of DEFAULT_FLAGS) {
    insertFlag.run(key, name, desc, enabled ? 1 : 0, rollout, now);
  }
}

export function listOrganizations(): PlatformOrgRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare(
      'SELECT id, slug, name, plan_tier as planTier, max_agents as maxAgents, max_monthly_tokens as maxMonthlyTokens, created_at as createdAt FROM platform_organizations ORDER BY created_at ASC'
    )
    .all() as unknown as PlatformOrgRecord[];
}

export function listFeatureFlags(): FeatureFlagRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare(
      'SELECT key, name, description, enabled, rollout_percent as rolloutPercent, updated_at as updatedAt FROM platform_feature_flags ORDER BY key ASC'
    )
    .all()
    .map((r: any) => ({ ...r, enabled: Boolean(r.enabled) }));
}

export function upsertFeatureFlag(input: {
  key: string;
  enabled: boolean;
  rolloutPercent?: number;
  name?: string;
  description?: string;
  actor: string;
  role: InfraRole;
}): { ok: true; flag: FeatureFlagRecord } | { ok: false; error: string } {
  const cleanKey = String(input.key || '').trim().slice(0, 80);
  if (!/^[a-zA-Z0-9._-]{2,80}$/.test(cleanKey)) {
    return { ok: false, error: 'Feature flag key must match ^[a-zA-Z0-9._-]{2,80}$.' };
  }
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM platform_feature_flags WHERE key = ?').get(cleanKey) as any;
  const now = new Date().toISOString();
  const rollout = Math.max(0, Math.min(100, Math.round(Number(input.rolloutPercent ?? existing?.rollout_percent ?? 100))));
  db.prepare(`
    INSERT INTO platform_feature_flags (key, name, description, enabled, rollout_percent, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      enabled = excluded.enabled,
      rollout_percent = excluded.rollout_percent,
      updated_at = excluded.updated_at
  `).run(
    cleanKey,
    (input.name || existing?.name || cleanKey).slice(0, 120),
    (input.description || existing?.description || 'Runtime platform feature flag').slice(0, 300),
    input.enabled ? 1 : 0,
    rollout,
    now
  );
  writeAuditLog(input.actor, input.role, 'platform.feature_flag_update', cleanKey, 'success', `enabled=${input.enabled}`);
  emitInfraEvent('platform.feature_flag_updated', { key: cleanKey, enabled: input.enabled, rolloutPercent: rollout });
  import('./systemGraph.ts')
    .then(({ enqueueOutboxEvent }) => {
      enqueueOutboxEvent({
        eventType: 'Integration Policy Changed',
        aggregateType: 'feature_flag',
        aggregateId: cleanKey,
        payload: { enabled: input.enabled, rolloutPercent: rollout, actor: input.actor },
      });
    })
    .catch(() => {});
  const row = db
    .prepare(
      'SELECT key, name, description, enabled, rollout_percent as rolloutPercent, updated_at as updatedAt FROM platform_feature_flags WHERE key = ?'
    )
    .get(cleanKey) as any;
  return { ok: true, flag: { ...row, enabled: Boolean(row.enabled) } };
}

function hashApiKey(raw: string): string {
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function createScopedApiKey(input: {
  name: string;
  role: InfraRole;
  orgId?: string;
  actor: string;
  actorRole: InfraRole;
}): { ok: true; secret: string; record: ScopedApiKeyRecord } | { ok: false; error: string } {
  const cleanName = String(input.name || '').trim().slice(0, 80);
  if (cleanName.length < 2) return { ok: false, error: 'API key name must be at least 2 characters.' };
  const targetRole: InfraRole = ['viewer', 'operator', 'admin'].includes(input.role) ? input.role : 'operator';
  if (targetRole === 'admin' && input.actorRole !== 'admin') {
    return { ok: false, error: 'Only admin operators can issue admin-scoped API keys.' };
  }

  const rawSecret = `kx_live_${crypto.randomBytes(24).toString('base64url')}`;
  const keyPrefix = rawSecret.slice(0, 15);
  const keyHash = hashApiKey(rawSecret);
  const id = `key-${crypto.randomUUID().slice(0, 10)}`;
  const orgId = (input.orgId || 'org-default').trim();
  const scopes = [`${targetRole}:*`];
  const createdAt = new Date().toISOString();

  const db = getServiceDb('audit_security');
  db.prepare(`
    INSERT INTO platform_api_keys (id, org_id, name, key_prefix, key_hash, role, scopes_json, revoked, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(id, orgId, cleanName, keyPrefix, keyHash, targetRole, JSON.stringify(scopes), createdAt);

  writeAuditLog(input.actor, input.actorRole, 'platform.api_key_create', id, 'success', `role=${targetRole}`);
  import('./systemGraph.ts')
    .then(({ enqueueOutboxEvent }) => {
      enqueueOutboxEvent({
        eventType: 'Data Updated',
        aggregateType: 'api_key',
        aggregateId: id,
        payload: { role: targetRole, orgId, actor: input.actor },
      });
    })
    .catch(() => {});
  return {
    ok: true,
    secret: rawSecret,
    record: { id, orgId, name: cleanName, keyPrefix, role: targetRole, scopes, revoked: false, lastUsedAt: null, createdAt },
  };
}

export function verifyScopedApiKey(rawKey: string): AuthPrincipal | null {
  if (!rawKey || !rawKey.startsWith('kx_live_')) return null;
  const db = getServiceDb('audit_security');
  const row = db
    .prepare('SELECT id, name, role, revoked FROM platform_api_keys WHERE key_hash = ?')
    .get(hashApiKey(rawKey.trim())) as any;
  if (!row || row.revoked) return null;
  db.prepare('UPDATE platform_api_keys SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
  return {
    sub: `apikey:${row.name}`,
    role: row.role as InfraRole,
    exp: Math.floor(Date.now() / 1000) + 3600,
  };
}

export function listScopedApiKeys(): ScopedApiKeyRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare(
      'SELECT id, org_id as orgId, name, key_prefix as keyPrefix, role, scopes_json as scopesJson, revoked, last_used_at as lastUsedAt, created_at as createdAt FROM platform_api_keys ORDER BY created_at DESC'
    )
    .all()
    .map((r: any) => ({
      id: r.id,
      orgId: r.orgId,
      name: r.name,
      keyPrefix: r.keyPrefix,
      role: r.role,
      scopes: JSON.parse(r.scopesJson || '[]'),
      revoked: Boolean(r.revoked),
      lastUsedAt: r.lastUsedAt || null,
      createdAt: r.createdAt,
    }));
}

export function revokeScopedApiKey(id: string, actor: string, actorRole: InfraRole): boolean {
  const db = getServiceDb('audit_security');
  const res = db.prepare('UPDATE platform_api_keys SET revoked = 1 WHERE id = ?').run(id);
  const ok = Number(res.changes || 0) > 0;
  if (ok) writeAuditLog(actor, actorRole, 'platform.api_key_revoke', id, 'success');
  return ok;
}

export function registerWebhookSubscription(input: {
  url: string;
  events?: string[];
  orgId?: string;
  actor: string;
  actorRole: InfraRole;
}): { ok: true; signingSecret: string; webhook: WebhookRecord } | { ok: false; error: string } {
  const urlCheck = validateExternalUrl(input.url, { allowInternalScheme: false, blockPrivateAlways: true });
  if (!urlCheck.ok) return { ok: false, error: urlCheck.error };

  const signingSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
  const secretHash = crypto.createHash('sha256').update(signingSecret, 'utf8').digest('hex');
  const id = `wh-${crypto.randomUUID().slice(0, 10)}`;
  const events = Array.isArray(input.events) && input.events.length
    ? input.events.map((e) => String(e).trim().slice(0, 64)).filter(Boolean)
    : ['workflow.completed', 'mcp.tool_called'];
  const createdAt = new Date().toISOString();
  const orgId = (input.orgId || 'org-default').trim();

  const db = getServiceDb('audit_security');
  db.prepare(`
    INSERT INTO platform_webhooks (id, org_id, url, events_json, secret_hash, enabled, last_status, deliveries_count, created_at)
    VALUES (?, ?, ?, ?, ?, 1, 'registered', 0, ?)
  `).run(id, orgId, urlCheck.normalized, JSON.stringify(events), secretHash, createdAt);

  writeAuditLog(input.actor, input.actorRole, 'platform.webhook_register', id, 'success', urlCheck.normalized);
  return {
    ok: true,
    signingSecret,
    webhook: {
      id,
      orgId,
      url: urlCheck.normalized,
      events,
      enabled: true,
      lastStatus: 'registered',
      deliveriesCount: 0,
      lastDeliveredAt: null,
      createdAt,
    },
  };
}

export function listWebhookSubscriptions(): WebhookRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare(
      'SELECT id, org_id as orgId, url, events_json as eventsJson, enabled, last_status as lastStatus, deliveries_count as deliveriesCount, last_delivered_at as lastDeliveredAt, created_at as createdAt FROM platform_webhooks ORDER BY created_at DESC'
    )
    .all()
    .map((r: any) => ({
      id: r.id,
      orgId: r.orgId,
      url: r.url,
      events: JSON.parse(r.eventsJson || '[]'),
      enabled: Boolean(r.enabled),
      lastStatus: r.lastStatus,
      deliveriesCount: Number(r.deliveriesCount || 0),
      lastDeliveredAt: r.lastDeliveredAt || null,
      createdAt: r.createdAt,
    }));
}

export function deleteWebhookSubscription(id: string, actor: string, actorRole: InfraRole): boolean {
  const db = getServiceDb('audit_security');
  const res = db.prepare('DELETE FROM platform_webhooks WHERE id = ?').run(id);
  const ok = Number(res.changes || 0) > 0;
  if (ok) writeAuditLog(actor, actorRole, 'platform.webhook_delete', id, 'success');
  return ok;
}

export async function dispatchTestWebhook(id: string, actor: string): Promise<{
  ok: boolean;
  webhookId: string;
  delivered: boolean;
  status: string;
  signatureHeader: string;
  error?: string;
}> {
  const db = getServiceDb('audit_security');
  const row = db.prepare('SELECT * FROM platform_webhooks WHERE id = ?').get(id) as any;
  if (!row) return { ok: false, webhookId: id, delivered: false, status: 'not_found', signatureHeader: '', error: 'Webhook not found' };

  const urlCheck = validateExternalUrl(row.url, { allowInternalScheme: false, blockPrivateAlways: true });
  if (!urlCheck.ok) return { ok: false, webhookId: id, delivered: false, status: 'ssrf_blocked', signatureHeader: '', error: urlCheck.error };

  const payload = { event: 'kinetix.ping', webhookId: id, actor, ts: new Date().toISOString() };
  const body = JSON.stringify(payload);
  const signature = crypto.createHmac('sha256', row.secret_hash).update(body).digest('hex');
  const signatureHeader = `sha256=${signature}`;
  const now = new Date().toISOString();

  let delivered = false;
  let status = 'signed_preview';
  let errorMsg: string | undefined;

  try {
    const res = await fetch(urlCheck.normalized, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Kinetix-Event': 'kinetix.ping',
        'X-Kinetix-Signature-256': signatureHeader,
      },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(4000),
    });
    delivered = res.ok;
    status = res.ok ? `http_${res.status}` : `http_${res.status}`;
  } catch (err: any) {
    status = 'unreachable';
    errorMsg = String(err?.message || 'Remote endpoint unreachable').slice(0, 160);
  }

  db.prepare(
    'UPDATE platform_webhooks SET last_status = ?, deliveries_count = deliveries_count + 1, last_delivered_at = ? WHERE id = ?'
  ).run(status, now, id);
  emitInfraEvent('platform.webhook_tested', { webhookId: id, status });
  return { ok: true, webhookId: id, delivered, status, signatureHeader, error: errorMsg };
}

export function listPlatformPlugins(): PlatformPluginRecord[] {
  return BUILTIN_PLUGINS;
}

export function renderPrometheusMetrics(): string {
  const telemetry = getTelemetrySummary();
  const flags = listFeatureFlags();
  const keys = listScopedApiKeys();
  const webhooks = listWebhookSubscriptions();

  const lines: string[] = [
    '# HELP kinetix_uptime_seconds Process uptime in seconds',
    '# TYPE kinetix_uptime_seconds gauge',
    `kinetix_uptime_seconds ${telemetry.uptimeSeconds}`,
    '# HELP kinetix_http_requests_total Total HTTP requests observed by telemetry middleware',
    '# TYPE kinetix_http_requests_total counter',
    `kinetix_http_requests_total ${telemetry.totalRequests}`,
    '# HELP kinetix_http_errors_5xx_total Total 5xx responses observed',
    '# TYPE kinetix_http_errors_5xx_total counter',
    `kinetix_http_errors_5xx_total ${telemetry.totalErrors5xx}`,
    '# HELP kinetix_active_sse_clients Current active real-time SSE subscribers',
    '# TYPE kinetix_active_sse_clients gauge',
    `kinetix_active_sse_clients ${telemetry.activeSseClients}`,
    '# HELP kinetix_memory_heap_used_bytes Node.js V8 heap memory used in bytes',
    '# TYPE kinetix_memory_heap_used_bytes gauge',
    `kinetix_memory_heap_used_bytes ${Math.round(telemetry.heapUsedMb * 1024 * 1024)}`,
    '# HELP kinetix_mcp_tool_calls_total Native & external MCP tool calls handled',
    '# TYPE kinetix_mcp_tool_calls_total counter',
    `kinetix_mcp_tool_calls_total ${mcpCallsCounter}`,
    '# HELP kinetix_rag_queries_total Semantic RAG queries executed',
    '# TYPE kinetix_rag_queries_total counter',
    `kinetix_rag_queries_total ${getRagQueryCount()}`,
    '# HELP kinetix_feature_flags_enabled Total active platform feature flags',
    '# TYPE kinetix_feature_flags_enabled gauge',
    `kinetix_feature_flags_enabled ${flags.filter((f) => f.enabled).length}`,
    '# HELP kinetix_api_keys_active Total non-revoked scoped API keys',
    '# TYPE kinetix_api_keys_active gauge',
    `kinetix_api_keys_active ${keys.filter((k) => !k.revoked).length}`,
    '# HELP kinetix_webhooks_registered Total registered webhook subscriptions',
    '# TYPE kinetix_webhooks_registered gauge',
    `kinetix_webhooks_registered ${webhooks.length}`,
  ];
  return lines.join('\n') + '\n';
}
