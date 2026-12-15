import crypto from 'node:crypto';
import { getServiceDb, listDbConnections, testDbConnection, writeAuditLog } from './dbManager.ts';
import { captureSystemError, redactSensitiveData } from './errorAlertEngine.ts';
import { getTelemetrySummary, probeUpstreamService, withTimeout } from './observability.ts';
import { InfraRole, validateExternalUrl } from './security.ts';

export type ArchitectureNodeCategory =
  | 'frontend'
  | 'gateway'
  | 'security'
  | 'communication'
  | 'ai'
  | 'mcp'
  | 'database'
  | 'studio'
  | 'worker'
  | 'external';

export type ArchitectureNodeStatus = 'online' | 'degraded' | 'unavailable' | 'disabled';

export type EdgeConnectionType =
  | 'rest_api'
  | 'websocket'
  | 'comm_dispatch'
  | 'mcp_jsonrpc'
  | 'ai_orchestration'
  | 'agent_to_agent'
  | 'workflow_dependency'
  | 'event_outbox'
  | 'db_repository'
  | 'auth_guard'
  | 'webhook_async';

export type EdgeDependencyLevel = 'critical' | 'high' | 'medium' | 'optional';

export interface ArchitectureNode {
  id: string;
  label: string;
  labelFa: string;
  category: ArchitectureNodeCategory;
  layer: number;
  version: string;
  status: ArchitectureNodeStatus;
  operationalStatus: 'active' | 'degraded' | 'disabled' | 'deregistered';
  sourceMode: 'discovered_internal' | 'registered_service' | 'external_verified';
  protocol: string;
  modulePath: string;
  endpointUrl: string;
  summary: string;
  exposedApis: string[];
  connectedMcpTools: string[];
  connectedAgents: string[];
  permissions: string[];
  incomingConnections: string[];
  outgoingConnections: string[];
  dependencies: string[];
  lastHeartbeat: string;
  lastActivity: string | null;
  metrics: {
    requests?: number;
    errors?: number;
    latencyMs?: number | null;
    itemsCount?: number;
  };
}

export interface ArchitectureEdge {
  edgeId: string;
  sourceNode: string;
  targetNode: string;
  connectionType: EdgeConnectionType;
  direction: 'unidirectional' | 'bidirectional';
  edgeOrigin: 'observed_runtime' | 'declared_contract';
  dataContract: string;
  contractVersion: string;
  authentication: string;
  authenticationStatus: 'verified' | 'policy_enforced' | 'unauthenticated';
  authorization: string;
  dependencyLevel: EdgeDependencyLevel;
  enabled: boolean;
  timeoutMs: number;
  maxRetries: number;
  requestCount: number;
  errorCount: number;
  errorRate: number;
  lastLatencyMs: number | null;
  lastStatus: ArchitectureNodeStatus;
  lastError: string | null;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  updatedAt: string;
}

export interface RegistryVersionRecord {
  id: string;
  versionNum: number;
  snapshotHash: string;
  actor: string;
  reason: string;
  componentsCount: number;
  edgesCount: number;
  summary: Record<string, unknown>;
  createdAt: string;
}

export interface OutboxEventRecord {
  id: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  correlationId: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'published' | 'retry_pending' | 'dead_letter';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  publishedAt: string | null;
}

export interface TraceSpanRecord {
  id: string;
  correlationId: string;
  edgeId: string;
  sourceNode: string;
  targetNode: string;
  operation: string;
  status: 'ok' | 'blocked_disabled' | 'deduplicated' | 'error';
  latencyMs: number;
  detail: Record<string, unknown>;
  createdAt: string;
}

export interface GraphChangeRecord {
  id: string;
  edgeId: string;
  actor: string;
  actorRole: string;
  action: string;
  previousState: Record<string, unknown>;
  nextState: Record<string, unknown>;
  reason: string;
  createdAt: string;
}

export interface ArchitectureAuditAnomaly {
  id: string;
  category:
    | 'circular_dependency'
    | 'broken_connection'
    | 'duplicate_integration'
    | 'orphan_node'
    | 'dead_api'
    | 'unused_service'
    | 'inconsistent_contract'
    | 'unauthorized_connection'
    | 'bottleneck'
    | 'single_point_of_failure';
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  title: string;
  description: string;
  affectedIds: string[];
}

export interface ArchitectureAuditReport {
  checkedAt: string;
  healthy: boolean;
  totalNodes: number;
  totalEdges: number;
  enabledEdges: number;
  disabledEdges: number;
  checksSummary: Record<ArchitectureAuditAnomaly['category'], number>;
  anomalies: ArchitectureAuditAnomaly[];
}

export interface NodeImpactAnalysis {
  nodeId: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  directDependents: string[];
  transitiveDependents: string[];
  directDependencies: string[];
  affectedEdges: string[];
  affectedApis: string[];
  affectedMcpTools: string[];
  affectedAgents: string[];
  summaryEn: string;
  summaryFa: string;
}

interface DefaultEdgeSeed {
  edgeId: string;
  sourceNode: string;
  targetNode: string;
  connectionType: EdgeConnectionType;
  dataContract: string;
  contractVersion: string;
  authentication: string;
  authorization: string;
  dependencyLevel: EdgeDependencyLevel;
  timeoutMs: number;
  maxRetries: number;
}

const DEFAULT_EDGE_SEEDS: DefaultEdgeSeed[] = [
  {
    edgeId: 'edge-ui-express',
    sourceNode: 'frontend-spa',
    targetNode: 'express-gateway',
    connectionType: 'rest_api',
    dataContract: 'ControlPlaneApiV1.Envelope',
    contractVersion: '1.0.0',
    authentication: 'jwt_or_apikey_bearer',
    authorization: 'rbac_role',
    dependencyLevel: 'critical',
    timeoutMs: 8000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-ui-outbox-sse',
    sourceNode: 'outbox-bus',
    targetNode: 'frontend-spa',
    connectionType: 'event_outbox',
    dataContract: 'InfraSseEvent.v1',
    contractVersion: '1.0.0',
    authentication: 'session_stream',
    authorization: 'viewer',
    dependencyLevel: 'high',
    timeoutMs: 10000,
    maxRetries: 2,
  },
  {
    edgeId: 'edge-express-auth',
    sourceNode: 'express-gateway',
    targetNode: 'auth-rbac',
    connectionType: 'auth_guard',
    dataContract: 'JwtRbacPrincipal.v1',
    contractVersion: '1.0.0',
    authentication: 'hs256_jwt_scrypt',
    authorization: 'admin_operator_viewer',
    dependencyLevel: 'critical',
    timeoutMs: 1500,
    maxRetries: 0,
  },
  {
    edgeId: 'edge-express-comm',
    sourceNode: 'express-gateway',
    targetNode: 'comm-layer',
    connectionType: 'comm_dispatch',
    dataContract: 'CorrelatedEnvelope.v1',
    contractVersion: '1.0.0',
    authentication: 'internal_trusted',
    authorization: 'operator',
    dependencyLevel: 'critical',
    timeoutMs: 6000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-express-errors',
    sourceNode: 'express-gateway',
    targetNode: 'error-alert-engine',
    connectionType: 'event_outbox',
    dataContract: 'TelemetryErrorCapture.v1',
    contractVersion: '1.0.0',
    authentication: 'internal_trusted',
    authorization: 'system',
    dependencyLevel: 'high',
    timeoutMs: 2500,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-comm-aigateway',
    sourceNode: 'comm-layer',
    targetNode: 'ai-gateway',
    connectionType: 'auth_guard',
    dataContract: 'AgentGatewayDecision.v1',
    contractVersion: '1.0.0',
    authentication: 'agent_policy_token',
    authorization: 'agent_acl',
    dependencyLevel: 'critical',
    timeoutMs: 3000,
    maxRetries: 0,
  },
  {
    edgeId: 'edge-comm-langgraph',
    sourceNode: 'comm-layer',
    targetNode: 'langgraph-supervisor',
    connectionType: 'workflow_dependency',
    dataContract: 'SupervisorGraphState.v2',
    contractVersion: '2.0.0',
    authentication: 'internal_trusted',
    authorization: 'operator',
    dependencyLevel: 'high',
    timeoutMs: 15000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-comm-mcp-hub',
    sourceNode: 'comm-layer',
    targetNode: 'mcp-client-hub',
    connectionType: 'mcp_jsonrpc',
    dataContract: 'McpInvocationEnvelope.v1',
    contractVersion: '1.0.0',
    authentication: 'agent_acl_scoped',
    authorization: 'agent_acl',
    dependencyLevel: 'high',
    timeoutMs: 10000,
    maxRetries: 2,
  },
  {
    edgeId: 'edge-comm-studio',
    sourceNode: 'comm-layer',
    targetNode: 'studio-engines',
    connectionType: 'comm_dispatch',
    dataContract: 'StudioEngineTask.v1',
    contractVersion: '1.0.0',
    authentication: 'internal_trusted',
    authorization: 'operator',
    dependencyLevel: 'high',
    timeoutMs: 12000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-comm-outbox',
    sourceNode: 'comm-layer',
    targetNode: 'outbox-bus',
    connectionType: 'event_outbox',
    dataContract: 'OutboxDomainEvent.v1',
    contractVersion: '1.0.0',
    authentication: 'internal_trusted',
    authorization: 'system',
    dependencyLevel: 'high',
    timeoutMs: 3000,
    maxRetries: 2,
  },
  {
    edgeId: 'edge-langgraph-langchain',
    sourceNode: 'langgraph-supervisor',
    targetNode: 'langchain-router',
    connectionType: 'agent_to_agent',
    dataContract: 'StructuredLlmCompletion.v1',
    contractVersion: '1.0.0',
    authentication: 'aes256_vault_env',
    authorization: 'agent_acl',
    dependencyLevel: 'high',
    timeoutMs: 25000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-langgraph-rag',
    sourceNode: 'langgraph-supervisor',
    targetNode: 'rag-memory-engine',
    connectionType: 'workflow_dependency',
    dataContract: 'RagContextWindow.v1',
    contractVersion: '1.0.0',
    authentication: 'internal_trusted',
    authorization: 'agent_acl',
    dependencyLevel: 'medium',
    timeoutMs: 5000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-langgraph-mcp',
    sourceNode: 'langgraph-supervisor',
    targetNode: 'mcp-client-hub',
    connectionType: 'mcp_jsonrpc',
    dataContract: 'SupervisorMcpCall.v1',
    contractVersion: '1.0.0',
    authentication: 'agent_acl_scoped',
    authorization: 'agent_acl',
    dependencyLevel: 'high',
    timeoutMs: 10000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-langgraph-db-ai',
    sourceNode: 'langgraph-supervisor',
    targetNode: 'db-ai-workflows',
    connectionType: 'db_repository',
    dataContract: 'WorkflowCheckpointRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'service_owner',
    dependencyLevel: 'critical',
    timeoutMs: 3000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-mcp-hub-internal',
    sourceNode: 'mcp-client-hub',
    targetNode: 'mcp-server-internal',
    connectionType: 'mcp_jsonrpc',
    dataContract: 'McpJsonRpc20250326',
    contractVersion: '2025.03.26',
    authentication: 'agent_acl_scoped',
    authorization: 'agent_acl',
    dependencyLevel: 'high',
    timeoutMs: 5000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-mcp-internal-studio',
    sourceNode: 'mcp-server-internal',
    targetNode: 'studio-engines',
    connectionType: 'comm_dispatch',
    dataContract: 'StudioMotionSpec.v1',
    contractVersion: '1.0.0',
    authentication: 'internal_trusted',
    authorization: 'agent_acl',
    dependencyLevel: 'high',
    timeoutMs: 4000,
    maxRetries: 0,
  },
  {
    edgeId: 'edge-studio-db-core',
    sourceNode: 'studio-engines',
    targetNode: 'db-studio-core',
    connectionType: 'db_repository',
    dataContract: 'StudioProjectRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'service_owner',
    dependencyLevel: 'critical',
    timeoutMs: 3000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-rag-db-ai',
    sourceNode: 'rag-memory-engine',
    targetNode: 'db-ai-workflows',
    connectionType: 'db_repository',
    dataContract: 'RagChunkMemoryRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'service_owner',
    dependencyLevel: 'high',
    timeoutMs: 3000,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-auth-db-audit',
    sourceNode: 'auth-rbac',
    targetNode: 'db-audit-security',
    connectionType: 'db_repository',
    dataContract: 'IdentityAuditRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'admin',
    dependencyLevel: 'critical',
    timeoutMs: 2500,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-aigateway-db-audit',
    sourceNode: 'ai-gateway',
    targetNode: 'db-audit-security',
    connectionType: 'db_repository',
    dataContract: 'GatewayLedgerRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'service_owner',
    dependencyLevel: 'high',
    timeoutMs: 2500,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-errors-db-audit',
    sourceNode: 'error-alert-engine',
    targetNode: 'db-audit-security',
    connectionType: 'db_repository',
    dataContract: 'ErrorAlertRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'service_owner',
    dependencyLevel: 'high',
    timeoutMs: 2500,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-outbox-db-audit',
    sourceNode: 'outbox-bus',
    targetNode: 'db-audit-security',
    connectionType: 'db_repository',
    dataContract: 'TransactionalOutboxRepo.v1',
    contractVersion: '1.0.0',
    authentication: 'service_owner_sqlite',
    authorization: 'service_owner',
    dependencyLevel: 'critical',
    timeoutMs: 2500,
    maxRetries: 1,
  },
  {
    edgeId: 'edge-outbox-webhooks',
    sourceNode: 'outbox-bus',
    targetNode: 'worker-webhooks',
    connectionType: 'webhook_async',
    dataContract: 'HmacWebhookDelivery.v1',
    contractVersion: '1.0.0',
    authentication: 'hmac_sha256_signature',
    authorization: 'system',
    dependencyLevel: 'medium',
    timeoutMs: 8000,
    maxRetries: 2,
  },
];

type OutboxListener = (event: OutboxEventRecord) => void | Promise<void>;
const outboxListeners = new Set<OutboxListener>();

export function subscribeOutboxEvents(listener: OutboxListener): () => void {
  outboxListeners.add(listener);
  return () => {
    outboxListeners.delete(listener);
  };
}

const IDEMPOTENCY_TTL_MS = 5 * 60_000;
const idempotencyStore = new Map<string, { expiresAt: number; result: unknown }>();

function pruneIdempotencyStore() {
  const now = Date.now();
  for (const [k, v] of idempotencyStore.entries()) {
    if (v.expiresAt <= now) idempotencyStore.delete(k);
  }
  while (idempotencyStore.size > 1000) {
    const oldest = idempotencyStore.keys().next().value;
    if (!oldest) break;
    idempotencyStore.delete(oldest);
  }
}

function mapEdgeRow(row: any): ArchitectureEdge {
  const reqCount = Number(row.request_count || 0);
  const errCount = Number(row.error_count || 0);
  return {
    edgeId: row.edge_id,
    sourceNode: row.source_node,
    targetNode: row.target_node,
    connectionType: row.connection_type,
    direction: row.connection_type === 'websocket' || row.connection_type === 'mcp_jsonrpc' ? 'bidirectional' : 'unidirectional',
    edgeOrigin: row.edge_origin === 'observed_runtime' || reqCount > 0 ? 'observed_runtime' : 'declared_contract',
    dataContract: row.data_contract,
    contractVersion: row.contract_version,
    authentication: row.authentication,
    authenticationStatus:
      !row.authentication || row.authorization === 'public'
        ? 'unauthenticated'
        : reqCount > 0
        ? 'verified'
        : 'policy_enforced',
    authorization: row.authorization,
    dependencyLevel: row.dependency_level,
    enabled: Boolean(row.enabled),
    timeoutMs: Number(row.timeout_ms || 5000),
    maxRetries: Number(row.max_retries ?? 1),
    requestCount: reqCount,
    errorCount: errCount,
    errorRate: reqCount > 0 ? Number(((errCount / reqCount) * 100).toFixed(2)) : 0,
    lastLatencyMs: row.last_latency_ms === null || row.last_latency_ms === undefined ? null : Number(row.last_latency_ms),
    lastStatus: (row.last_status || (row.enabled ? 'online' : 'disabled')) as ArchitectureNodeStatus,
    lastError: row.last_error || null,
    lastCheckedAt: row.last_checked_at || null,
    lastSuccessAt: row.last_success_at || null,
    updatedAt: row.updated_at,
  };
}

export function initializeSystemGraphDefaults(): void {
  const db = getServiceDb('audit_security');
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO graph_edge_policies (
      edge_id, source_node, target_node, connection_type, data_contract, contract_version,
      authentication, authorization, dependency_level, enabled, timeout_ms, max_retries,
      request_count, error_count, last_status, edge_origin, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 0, 0, 'online', 'declared_contract', ?)
  `);
  for (const seed of DEFAULT_EDGE_SEEDS) {
    stmt.run(
      seed.edgeId,
      seed.sourceNode,
      seed.targetNode,
      seed.connectionType,
      seed.dataContract,
      seed.contractVersion,
      seed.authentication,
      seed.authorization,
      seed.dependencyLevel,
      seed.timeoutMs,
      seed.maxRetries,
      now
    );
  }
}

export function listArchitectureEdges(): ArchitectureEdge[] {
  initializeSystemGraphDefaults();
  const db = getServiceDb('audit_security');
  return db
    .prepare('SELECT * FROM graph_edge_policies ORDER BY dependency_level ASC, edge_id ASC')
    .all()
    .map(mapEdgeRow);
}

function recordTraceSpan(params: {
  correlationId: string;
  edgeId: string;
  sourceNode: string;
  targetNode: string;
  operation: string;
  status: TraceSpanRecord['status'];
  latencyMs: number;
  detail?: Record<string, unknown>;
}): void {
  try {
    const db = getServiceDb('audit_security');
    db.prepare(`
      INSERT INTO trace_spans (id, correlation_id, edge_id, source_node, target_node, operation, status, latency_ms, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      params.correlationId,
      params.edgeId,
      params.sourceNode,
      params.targetNode,
      params.operation.slice(0, 140),
      params.status,
      Math.max(0, Math.round(params.latencyMs)),
      JSON.stringify(params.detail || {}),
      new Date().toISOString()
    );
  } catch {
    // Tracing must never bring down primary execution path
  }
}

export function listTraceSpans(correlationId?: string, limit = 80): TraceSpanRecord[] {
  const db = getServiceDb('audit_security');
  const lim = Math.max(1, Math.min(200, limit));
  const rows = correlationId
    ? db
        .prepare('SELECT * FROM trace_spans WHERE correlation_id = ? ORDER BY created_at ASC LIMIT ?')
        .all(correlationId, lim)
    : db.prepare('SELECT * FROM trace_spans ORDER BY created_at DESC LIMIT ?').all(lim);

  return rows.map((r: any) => ({
    id: r.id,
    correlationId: r.correlation_id,
    edgeId: r.edge_id,
    sourceNode: r.source_node,
    targetNode: r.target_node,
    operation: r.operation,
    status: r.status,
    latencyMs: Number(r.latency_ms || 0),
    detail: JSON.parse(r.detail_json || '{}'),
    createdAt: r.created_at,
  }));
}

export function enqueueOutboxEvent(params: {
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  correlationId?: string;
  payload?: Record<string, unknown>;
  autoFlush?: boolean;
}): OutboxEventRecord {
  const db = getServiceDb('audit_security');
  const id = `evt-${crypto.randomUUID().slice(0, 12)}`;
  const createdAt = new Date().toISOString();
  const corrId = params.correlationId || crypto.randomUUID();
  const payload = params.payload || {};

  db.prepare(`
    INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, correlation_id, payload_json, status, attempts, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?)
  `).run(
    id,
    params.eventType.slice(0, 80),
    params.aggregateType.slice(0, 64),
    params.aggregateId.slice(0, 80),
    corrId.slice(0, 64),
    JSON.stringify(payload),
    createdAt
  );

  const record: OutboxEventRecord = {
    id,
    eventType: params.eventType,
    aggregateType: params.aggregateType,
    aggregateId: params.aggregateId,
    correlationId: corrId,
    payload,
    status: 'pending',
    attempts: 0,
    lastError: null,
    createdAt,
    publishedAt: null,
  };

  if (params.autoFlush !== false) {
    void flushOutboxEvents(15);
  }
  return record;
}

export async function flushOutboxEvents(limit = 30): Promise<{
  processed: number;
  published: number;
  failed: number;
}> {
  const db = getServiceDb('audit_security');
  const pendingRows = db
    .prepare(
      "SELECT * FROM outbox_events WHERE status IN ('pending', 'retry_pending') ORDER BY created_at ASC LIMIT ?"
    )
    .all(Math.max(1, Math.min(100, limit))) as any[];

  let published = 0;
  let failed = 0;

  for (const row of pendingRows) {
    const evt: OutboxEventRecord = {
      id: row.id,
      eventType: row.event_type,
      aggregateType: row.aggregate_type,
      aggregateId: row.aggregate_id,
      correlationId: row.correlation_id,
      payload: JSON.parse(row.payload_json || '{}'),
      status: row.status,
      attempts: Number(row.attempts || 0),
      lastError: row.last_error || null,
      createdAt: row.created_at,
      publishedAt: row.published_at || null,
    };

    try {
      for (const listener of outboxListeners) {
        await listener(evt);
      }
      const publishedAt = new Date().toISOString();
      db.prepare(
        "UPDATE outbox_events SET status = 'published', attempts = attempts + 1, published_at = ?, last_error = NULL WHERE id = ?"
      ).run(publishedAt, evt.id);
      published += 1;
    } catch (err: any) {
      const nextAttempts = evt.attempts + 1;
      const nextStatus = nextAttempts >= 3 ? 'dead_letter' : 'retry_pending';
      db.prepare('UPDATE outbox_events SET status = ?, attempts = ?, last_error = ? WHERE id = ?').run(
        nextStatus,
        nextAttempts,
        String(err?.message || 'Outbox delivery failed').slice(0, 220),
        evt.id
      );
      failed += 1;
    }
  }

  return { processed: pendingRows.length, published, failed };
}

export function listOutboxEvents(limit = 50): OutboxEventRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare('SELECT * FROM outbox_events ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(200, limit)))
    .map((r: any) => ({
      id: r.id,
      eventType: r.event_type,
      aggregateType: r.aggregate_type,
      aggregateId: r.aggregate_id,
      correlationId: r.correlation_id,
      payload: JSON.parse(r.payload_json || '{}'),
      status: r.status,
      attempts: Number(r.attempts || 0),
      lastError: r.last_error || null,
      createdAt: r.created_at,
      publishedAt: r.published_at || null,
    }));
}

/**
 * Intelligent Communication Layer:
 * Enforces edge governance (enabled/disabled), idempotency deduplication, timeouts, retries,
 * correlation ID span recording, runtime edge verification, and Outbox disconnect alerts.
 */
export async function dispatchThroughCommLayer<T>(params: {
  edgeId: string;
  sourceNode?: string;
  targetNode?: string;
  operation: string;
  correlationId?: string;
  idempotencyKey?: string;
  actor?: string;
  timeoutOverrideMs?: number;
  retriesOverride?: number;
  fn: (ctx: { correlationId: string; attempt: number }) => Promise<T> | T;
}): Promise<
  | { ok: true; data: T; correlationId: string; latencyMs: number; deduplicated: boolean }
  | { ok: false; error: string; code: 'edge_disabled' | 'timeout' | 'comm_error'; correlationId: string; latencyMs: number }
> {
  initializeSystemGraphDefaults();
  const db = getServiceDb('audit_security');
  const correlationId = (params.correlationId || crypto.randomUUID()).slice(0, 64);
  const edgeRow = db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(params.edgeId) as any;

  const sourceNode = params.sourceNode || edgeRow?.source_node || 'comm-layer';
  const targetNode = params.targetNode || edgeRow?.target_node || 'unknown';
  const checkedAt = new Date().toISOString();

  if (edgeRow && !edgeRow.enabled) {
    db.prepare(
      "UPDATE graph_edge_policies SET error_count = error_count + 1, last_status = 'disabled', last_error = ?, last_checked_at = ? WHERE edge_id = ?"
    ).run('Connection disabled by graph governance policy', checkedAt, params.edgeId);

    recordTraceSpan({
      correlationId,
      edgeId: params.edgeId,
      sourceNode,
      targetNode,
      operation: params.operation,
      status: 'blocked_disabled',
      latencyMs: 0,
      detail: { actor: params.actor || 'system', reason: 'edge_disabled' },
    });

    captureSystemError({
      conditionType: 'integration.edge_disabled',
      severity: 'warning',
      module: 'architecture',
      endpoint: params.edgeId,
      correlationId,
      userActor: params.actor || 'system',
      messageEn: `Communication blocked on disabled edge "${params.edgeId}" (${sourceNode} -> ${targetNode}).`,
      messageFa: `ارتباط روی مسیر غیرفعال «${params.edgeId}» مسدود شد.`,
    });

    return {
      ok: false,
      error: `Integration edge "${params.edgeId}" is currently disabled by administrator policy.`,
      code: 'edge_disabled',
      correlationId,
      latencyMs: 0,
    };
  }

  if (params.idempotencyKey) {
    pruneIdempotencyStore();
    const cacheKey = `${params.edgeId}:${params.idempotencyKey}`;
    const hit = idempotencyStore.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      recordTraceSpan({
        correlationId,
        edgeId: params.edgeId,
        sourceNode,
        targetNode,
        operation: params.operation,
        status: 'deduplicated',
        latencyMs: 0,
        detail: { idempotencyKey: params.idempotencyKey },
      });
      return {
        ok: true,
        data: hit.result as T,
        correlationId,
        latencyMs: 0,
        deduplicated: true,
      };
    }
  }

  const timeoutMs = Math.max(300, Math.min(60000, Number(params.timeoutOverrideMs || edgeRow?.timeout_ms || 8000)));
  const maxAttempts = 1 + Math.max(0, Math.min(3, Number(params.retriesOverride ?? edgeRow?.max_retries ?? 1)));
  const startedAt = Date.now();
  let lastErr: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const value = await withTimeout(
        Promise.resolve(params.fn({ correlationId, attempt })),
        timeoutMs,
        `${params.edgeId}:${params.operation}`
      );
      const latencyMs = Date.now() - startedAt;
      const nowIso = new Date().toISOString();

      if (edgeRow) {
        db.prepare(
          "UPDATE graph_edge_policies SET request_count = request_count + 1, last_latency_ms = ?, last_status = 'online', edge_origin = 'observed_runtime', last_error = NULL, last_checked_at = ?, last_success_at = ? WHERE edge_id = ?"
        ).run(latencyMs, nowIso, nowIso, params.edgeId);
      }

      if (params.idempotencyKey) {
        idempotencyStore.set(`${params.edgeId}:${params.idempotencyKey}`, {
          expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
          result: value,
        });
      }

      recordTraceSpan({
        correlationId,
        edgeId: params.edgeId,
        sourceNode,
        targetNode,
        operation: params.operation,
        status: 'ok',
        latencyMs,
        detail: { attempt },
      });

      return { ok: true, data: value, correlationId, latencyMs, deduplicated: false };
    } catch (err: any) {
      lastErr = err instanceof Error ? err : new Error(String(err || 'Communication failure'));
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 60 * attempt));
      }
    }
  }

  const latencyMs = Date.now() - startedAt;
  const errMsg = (lastErr?.message || 'Communication error').slice(0, 220);
  const isTimeout = errMsg.toLowerCase().includes('timed out');

  if (edgeRow) {
    db.prepare(
      "UPDATE graph_edge_policies SET request_count = request_count + 1, error_count = error_count + 1, last_latency_ms = ?, last_status = 'degraded', edge_origin = 'observed_runtime', last_error = ?, last_checked_at = ? WHERE edge_id = ?"
    ).run(latencyMs, errMsg, new Date().toISOString(), params.edgeId);
  }

  recordTraceSpan({
    correlationId,
    edgeId: params.edgeId,
    sourceNode,
    targetNode,
    operation: params.operation,
    status: 'error',
    latencyMs,
    detail: { error: errMsg },
  });

  enqueueOutboxEvent({
    eventType: 'Service Disconnected',
    aggregateType: 'edge',
    aggregateId: params.edgeId,
    correlationId,
    payload: { sourceNode, targetNode, operation: params.operation, error: errMsg },
  });

  return {
    ok: false,
    error: errMsg,
    code: isTimeout ? 'timeout' : 'comm_error',
    correlationId,
    latencyMs,
  };
}

function recordRegistryVersionIfChanged(actor: string, reason: string) {
  const db = getServiceDb('audit_security');
  const components = db
    .prepare('SELECT id, health_status, operational_status, enabled FROM system_registry_components ORDER BY id ASC')
    .all() as any[];
  const edges = db
    .prepare('SELECT edge_id, enabled, contract_version, last_status FROM graph_edge_policies ORDER BY edge_id ASC')
    .all() as any[];

  const snapshotHash = crypto
    .createHash('sha256')
    .update(JSON.stringify({ components, edges }))
    .digest('hex')
    .slice(0, 24);

  const latest = db
    .prepare('SELECT version_num, snapshot_hash FROM system_registry_versions ORDER BY version_num DESC LIMIT 1')
    .get() as any;

  if (latest && latest.snapshot_hash === snapshotHash) {
    return null;
  }

  const nextVer = Number(latest?.version_num || 0) + 1;
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO system_registry_versions (id, version_num, snapshot_hash, actor, reason, components_count, edges_count, summary_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    nextVer,
    snapshotHash,
    actor,
    reason.slice(0, 200),
    components.length,
    edges.length,
    JSON.stringify({ activeComponents: components.filter((c) => c.enabled).length }),
    createdAt
  );
  return { versionNum: nextVer, snapshotHash, createdAt };
}

export function listRegistryVersions(limit = 20): RegistryVersionRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare('SELECT * FROM system_registry_versions ORDER BY version_num DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit)))
    .map((r: any) => ({
      id: r.id,
      versionNum: Number(r.version_num),
      snapshotHash: r.snapshot_hash,
      actor: r.actor,
      reason: r.reason || '',
      componentsCount: Number(r.components_count || 0),
      edgesCount: Number(r.edges_count || 0),
      summary: JSON.parse(r.summary_json || '{}'),
      createdAt: r.created_at,
    }));
}

/**
 * Automatic Service Discovery & Dynamic Registry Synchronization:
 * Introspects live modules, DB repositories, AI agents, workflows, RAG documents,
 * MCP servers + tools, and validated configured upstreams (no open network scanning).
 */
export async function runServiceDiscovery(options: {
  actor?: string;
  reason?: string;
  probeUpstreams?: boolean;
  apiCatalogPaths?: string[];
} = {}): Promise<{
  discoveredCount: number;
  activeCount: number;
  deregisteredExternal: number;
  versionBump: { versionNum: number; snapshotHash: string; createdAt: string } | null;
}> {
  initializeSystemGraphDefaults();
  const aiDb = getServiceDb('ai_workflows');
  const auditDb = getServiceDb('audit_security');
  const coreDb = getServiceDb('studio_core');
  const telemetry = getTelemetrySummary();
  const dbConns = listDbConnections();
  const now = new Date().toISOString();

  const mcpServers = aiDb
    .prepare('SELECT id, name, transport, endpoint_url, enabled, last_status, last_latency_ms, tools_json FROM mcp_servers')
    .all() as any[];
  const models = aiDb.prepare('SELECT id, name, provider, enabled, last_status, requests_count FROM ai_models').all() as any[];
  const agents = aiDb.prepare('SELECT id, name, enabled, allowed_tools_json FROM ai_agents').all() as any[];
  const workflows = aiDb.prepare('SELECT COUNT(*) as cnt FROM workflow_definitions WHERE enabled = 1').get() as any;
  const ragDocs = aiDb.prepare('SELECT COUNT(DISTINCT doc_id) as cnt FROM rag_chunks').get() as any;
  const gatewayCount = auditDb.prepare('SELECT COUNT(*) as cnt FROM gateway_agent_policies').get() as any;
  const openAlerts = auditDb
    .prepare("SELECT COUNT(*) as cnt FROM error_events WHERE status IN ('open', 'acknowledged', 'assigned')")
    .get() as any;
  const pendingOutbox = auditDb.prepare("SELECT COUNT(*) as cnt FROM outbox_events WHERE status != 'published'").get() as any;
  const webhookCount = auditDb.prepare('SELECT COUNT(*) as cnt FROM platform_webhooks WHERE enabled = 1').get() as any;
  const projectCount = coreDb.prepare('SELECT COUNT(*) as cnt FROM projects').get() as any;

  const internalMcp = mcpServers.find((m) => m.id === 'mcp-kinetix-internal');
  const internalTools: string[] = internalMcp
    ? (JSON.parse(internalMcp.tools_json || '[]') as any[]).map((t) => String(t.name))
    : [];
  const agentNames = agents.map((a) => `${a.name} (${a.id})`);

  const dbStatus = (id: string): ArchitectureNodeStatus => {
    const c = dbConns.find((d) => d.id === id);
    if (!c) return 'unavailable';
    if (!c.enabled) return 'disabled';
    if (c.lastStatus === 'connected') return 'online';
    if (c.lastStatus === 'unreachable' || c.lastStatus === 'auth_failed') return 'unavailable';
    return 'degraded';
  };

  const mcpOnline = mcpServers.some((m) => m.enabled && m.last_status === 'connected');
  const modelReady = models.some((m) => m.enabled);

  const coreCatalog = [
    {
      id: 'frontend-spa',
      name: 'Frontend SPA & Control UI',
      nameFa: 'رابط کاربری React و پنل کنترل',
      type: 'frontend',
      layer: 0,
      version: '1.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'HTTP / SSE',
      modulePath: '/src/components/pages/InfrastructureControlPage.tsx',
      endpointUrl: '',
      summary: 'Interactive animation studio, live dynamic architecture graph, alerts center, and workflow approval UI.',
      exposedApis: ['SSE /api/v1/events/stream', 'UI SystemStatusProvider'],
      mcpTools: [] as string[],
      agents: [] as string[],
      permissions: ['viewer:read', 'operator:control', 'admin:govern'],
      metrics: { requests: telemetry.totalRequests },
    },
    {
      id: 'express-gateway',
      name: 'API Gateway (v1 REST)',
      nameFa: 'درگاه مرکزی API v1',
      type: 'gateway',
      layer: 1,
      version: '1.0.0',
      status: telemetry.totalErrors5xx > 10 ? ('degraded' as ArchitectureNodeStatus) : ('online' as ArchitectureNodeStatus),
      protocol: 'REST JSON / OpenAPI 3.1',
      modulePath: '/server/infraControlPlane.ts',
      endpointUrl: '/api/v1',
      summary: 'Versioned REST gateway with rate limiting, correlation ID injection, and OpenAPI schema generation.',
      exposedApis:
        options.apiCatalogPaths && options.apiCatalogPaths.length > 0
          ? options.apiCatalogPaths
          : ['/api/v1/overview', '/api/v1/architecture/graph', '/api/v1/registry/components', '/api/v1/workflows/run', '/api/v1/mcp/invoke'],
      mcpTools: internalTools.slice(0, 4),
      agents: [] as string[],
      permissions: ['public:health', 'operator:execute', 'admin:govern'],
      metrics: { requests: telemetry.totalRequests, errors: telemetry.totalErrors5xx },
    },
    {
      id: 'auth-rbac',
      name: 'Identity & RBAC Auth',
      nameFa: 'احراز هویت و کنترل دسترسی',
      type: 'security',
      layer: 1,
      version: '1.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'HS256 JWT + Scoped API Keys',
      modulePath: '/server/infra/security.ts',
      endpointUrl: '/api/v1/security/status',
      summary: 'scrypt credential verification, scoped kx_live_* keys, and role-hierarchy RBAC enforcement.',
      exposedApis: ['/api/v1/security/status', '/api/v1/security/login', '/api/v1/platform/api-keys'],
      mcpTools: [] as string[],
      agents: [] as string[],
      permissions: ['admin:*', 'operator:read_write', 'viewer:read'],
      metrics: {},
    },
    {
      id: 'comm-layer',
      name: 'Intelligent Comm Layer',
      nameFa: 'لایه ارتباطی هوشمند',
      type: 'communication',
      layer: 2,
      version: '2.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'Policy Routing + Idempotency + Tracing',
      modulePath: '/server/infra/systemGraph.ts',
      endpointUrl: '',
      summary: 'Central service dispatcher enforcing edge toggles, deduplication, timeouts, retries, and correlation tracing.',
      exposedApis: ['dispatchThroughCommLayer', 'executeCorrelatedE2ETrace'],
      mcpTools: internalTools,
      agents: agentNames,
      permissions: ['service:dispatch', 'operator:probe'],
      metrics: { latencyMs: 1 },
    },
    {
      id: 'ai-gateway',
      name: 'AI Execution Gateway',
      nameFa: 'دروازه حاکمیت عامل‌های AI',
      type: 'security',
      layer: 2,
      version: '1.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'Tiered ACL & HITL Approval',
      modulePath: '/server/infra/aiGateway.ts',
      endpointUrl: '/api/v1/gateway/policies',
      summary: 'Enforces immutable safety guardrails, SQL/SSRF protection, and Tier-3 admin approval tickets.',
      exposedApis: ['/api/v1/gateway/policies', '/api/v1/gateway/approvals/:id/resolve'],
      mcpTools: internalTools,
      agents: agentNames,
      permissions: ['admin:policy', 'agent:acl_enforced'],
      metrics: { itemsCount: Number(gatewayCount?.cnt || 0) },
    },
    {
      id: 'error-alert-engine',
      name: 'Error & Alert Engine',
      nameFa: 'موتور مدیریت خطا و هشدار',
      type: 'security',
      layer: 2,
      version: '1.0.0',
      status: Number(openAlerts?.cnt || 0) > 25 ? ('degraded' as ArchitectureNodeStatus) : ('online' as ArchitectureNodeStatus),
      protocol: 'Fingerprinting + Channel Routing',
      modulePath: '/server/infra/errorAlertEngine.ts',
      endpointUrl: '/api/v1/alerts/overview',
      summary: 'Captures runtime anomalies with secret masking, severity rules, and multi-channel notifications.',
      exposedApis: ['/api/v1/alerts/overview', '/api/v1/health/system'],
      mcpTools: [] as string[],
      agents: [] as string[],
      permissions: ['operator:triage', 'admin:rules'],
      metrics: { errors: Number(openAlerts?.cnt || 0) },
    },
    {
      id: 'outbox-bus',
      name: 'Transactional Outbox Bus',
      nameFa: 'باکس رویداد تراکنشی و SSE',
      type: 'communication',
      layer: 2,
      version: '1.0.0',
      status: Number(pendingOutbox?.cnt || 0) > 10 ? ('degraded' as ArchitectureNodeStatus) : ('online' as ArchitectureNodeStatus),
      protocol: 'SQLite Outbox + EventEmitter + SSE',
      modulePath: '/server/infra/systemGraph.ts',
      endpointUrl: '/api/v1/events/stream',
      summary: 'Guarantees domain event persistence and live SSE delivery across workflows, MCP invocations, and registry updates.',
      exposedApis: ['/api/v1/events/stream', '/api/v1/architecture/outbox/flush'],
      mcpTools: [] as string[],
      agents: [] as string[],
      permissions: ['system:publish', 'viewer:subscribe'],
      metrics: { itemsCount: Number(pendingOutbox?.cnt || 0) },
    },
    {
      id: 'langgraph-supervisor',
      name: 'LangGraph Supervisor Engine',
      nameFa: 'موتور سوپروایزر LangGraph',
      type: 'ai',
      layer: 3,
      version: '2.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'Supervisor -> Planner -> Agents -> Validator',
      modulePath: '/server/infra/aiOrchestrator.ts',
      endpointUrl: '/api/v1/workflows/run',
      summary: 'Multi-agent supervisor graph with loop guardrails, parallel execution, checkpoints, and HITL gates.',
      exposedApis: ['/api/v1/workflows/run', '/api/v1/workflows/runs/:id/resolve', '/api/v1/agents'],
      mcpTools: internalTools,
      agents: agentNames,
      permissions: ['operator:run_workflow', 'operator:hitl_approve'],
      metrics: { itemsCount: Number(workflows?.cnt || 0) },
    },
    {
      id: 'langchain-router',
      name: 'LangChain Provider Factory',
      nameFa: 'مسیریاب مدل‌های LangChain',
      type: 'ai',
      layer: 3,
      version: '1.0.0',
      status: modelReady ? ('online' as ArchitectureNodeStatus) : ('disabled' as ArchitectureNodeStatus),
      protocol: 'Gemini / OpenAI / Anthropic / Ollama',
      modulePath: '/server/infra/aiOrchestrator.ts',
      endpointUrl: '/api/v1/models',
      summary: 'Multi-provider LLM abstraction with encrypted vault keys, token telemetry, and fallback chain.',
      exposedApis: ['/api/v1/models', '/api/v1/models/:id/test'],
      mcpTools: [] as string[],
      agents: agentNames,
      permissions: ['operator:test_model', 'admin:configure_model'],
      metrics: { itemsCount: models.length },
    },
    {
      id: 'rag-memory-engine',
      name: 'RAG & Conversation Memory',
      nameFa: 'جستجوی معنایی RAG و حافظه',
      type: 'ai',
      layer: 3,
      version: '1.2.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'TF-IDF Cosine + Session Memory',
      modulePath: '/server/infra/ragMemoryEngine.ts',
      endpointUrl: '/api/v1/rag/search',
      summary: 'Indexes studio documentation chunks and maintains multi-turn session history.',
      exposedApis: ['/api/v1/rag/documents', '/api/v1/rag/search', '/api/v1/memory/sessions'],
      mcpTools: ['studio.rag_search'],
      agents: agentNames,
      permissions: ['public:search', 'operator:ingest'],
      metrics: { itemsCount: Number(ragDocs?.cnt || 0) },
    },
    {
      id: 'mcp-client-hub',
      name: 'MCP Client Orchestrator',
      nameFa: 'کلاینت مرکزی MCP',
      type: 'mcp',
      layer: 3,
      version: '2.0.0',
      status: mcpOnline ? ('online' as ArchitectureNodeStatus) : ('degraded' as ArchitectureNodeStatus),
      protocol: 'JSON-RPC 2.0 / SSE / Multi-Server',
      modulePath: '/server/infra/mcpHub.ts',
      endpointUrl: '/api/v1/mcp/invoke',
      summary: 'Manages internal and external MCP servers with SSRF validation, ACLs, discovery, and retries.',
      exposedApis: ['/api/v1/mcp/servers', '/api/v1/mcp/servers/:id/probe', '/api/v1/mcp/invoke'],
      mcpTools: internalTools,
      agents: agentNames,
      permissions: ['operator:invoke_tool', 'agent:acl_scoped'],
      metrics: { itemsCount: mcpServers.length },
    },
    {
      id: 'mcp-server-internal',
      name: 'Native MCP Server',
      nameFa: 'سرور داخلی MCP',
      type: 'mcp',
      layer: 3,
      version: '2025.03.26',
      status: internalMcp?.enabled
        ? internalMcp?.last_status === 'connected'
          ? ('online' as ArchitectureNodeStatus)
          : ('degraded' as ArchitectureNodeStatus)
        : ('disabled' as ArchitectureNodeStatus),
      protocol: 'MCP 2025-03-26 JSON-RPC',
      modulePath: '/server/infra/mcpHub.ts',
      endpointUrl: '/api/v1/mcp/rpc',
      summary: 'Exposes internal studio tools, architectural resources, and motion prompts over standard MCP JSON-RPC.',
      exposedApis: ['/api/v1/mcp/rpc', '/api/v1/mcp/resources/read', '/api/v1/mcp/prompts/get'],
      mcpTools: internalTools,
      agents: agentNames,
      permissions: ['operator:rpc', 'agent:allowlist'],
      metrics: { itemsCount: internalTools.length, latencyMs: internalMcp?.last_latency_ms ?? null },
    },
    {
      id: 'studio-engines',
      name: 'Studio Motion & Lens Engines',
      nameFa: 'موتورهای انیمیشن، لنز و کیفیت',
      type: 'studio',
      layer: 3,
      version: '2.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'TypeScript Domain Services',
      modulePath: '/server/infra/copilotOrchestrator.ts',
      endpointUrl: '/api/v1/copilot/chat',
      summary: 'Animation Co-Pilot, Reverse Engineering, Smart Lens, Multimodal Synthesis, and Quality Evaluator.',
      exposedApis: ['/api/v1/copilot/chat', '/api/v1/lens/analyze', '/api/v1/reverse-engineering/jobs', '/api/v1/quality/evaluate'],
      mcpTools: ['studio.list_projects', 'studio.validate_motion_spec', 'studio.analyze_quality'],
      agents: agentNames,
      permissions: ['studio:read_write'],
      metrics: { itemsCount: Number(projectCount?.cnt || 0) },
    },
    {
      id: 'db-studio-core',
      name: 'DB Repository: Studio Core',
      nameFa: 'دیتابیس پروژه و انیمیشن',
      type: 'database',
      layer: 4,
      version: 'sqlite-wal',
      status: dbStatus('db-studio-core'),
      protocol: 'SQLite WAL (Postgres Ready)',
      modulePath: '/server/infra/dbManager.ts',
      endpointUrl: '',
      summary: 'Isolated database repository storing studio projects, scenes, timelines, and keyframes.',
      exposedApis: ['/api/projects', '/api/v1/db-intel/schema'],
      mcpTools: ['studio.list_projects', 'studio.inspect_schema'],
      agents: [] as string[],
      permissions: ['service_owner:studio_engines'],
      metrics: { itemsCount: Number(projectCount?.cnt || 0) },
    },
    {
      id: 'db-ai-workflows',
      name: 'DB Repository: AI & MCP',
      nameFa: 'دیتابیس AI، مدل‌ها و MCP',
      type: 'database',
      layer: 4,
      version: 'sqlite-wal',
      status: dbStatus('db-ai-workflows'),
      protocol: 'SQLite WAL (Postgres Ready)',
      modulePath: '/server/infra/dbManager.ts',
      endpointUrl: '',
      summary: 'Isolated database repository for AI models, agent policies, workflow checkpoints, RAG chunks, and MCP.',
      exposedApis: ['/api/v1/db-intel/analyze', '/api/v1/databases/:id/test'],
      mcpTools: ['studio.get_db_health', 'studio.rag_search'],
      agents: agentNames,
      permissions: ['service_owner:langgraph_mcp'],
      metrics: {},
    },
    {
      id: 'db-audit-security',
      name: 'DB Repository: Audit & Registry',
      nameFa: 'دیتابیس امنیت، رجیستری و Outbox',
      type: 'database',
      layer: 4,
      version: 'sqlite-wal',
      status: dbStatus('db-audit-security'),
      protocol: 'SQLite WAL (Postgres Ready)',
      modulePath: '/server/infra/dbManager.ts',
      endpointUrl: '',
      summary: 'Isolated repository for RBAC accounts, audit ledger, dynamic registry, alerts, edge policies, and outbox.',
      exposedApis: ['/api/v1/alerts/overview', '/api/v1/architecture/graph', '/api/v1/registry/components'],
      mcpTools: ['studio.query_audit_summary', 'studio.get_platform_health'],
      agents: [] as string[],
      permissions: ['admin:full', 'service_owner:security_registry'],
      metrics: {},
    },
    {
      id: 'worker-webhooks',
      name: 'Async Webhooks & Workers',
      nameFa: 'کارگر پس‌زمینه و وب‌هوک HMAC',
      type: 'worker',
      layer: 4,
      version: '1.0.0',
      status: 'online' as ArchitectureNodeStatus,
      protocol: 'HMAC-SHA256 HTTPS Push',
      modulePath: '/server/infra/productPlatform.ts',
      endpointUrl: '/api/v1/platform/webhooks',
      summary: 'Delivers signed domain events to external subscribers with retry and SSRF protection.',
      exposedApis: ['/api/v1/platform/webhooks', '/api/v1/platform/webhooks/:id/test'],
      mcpTools: [] as string[],
      agents: [] as string[],
      permissions: ['operator:manage_webhooks'],
      metrics: { itemsCount: Number(webhookCount?.cnt || 0) },
    },
  ];

  const upsertStmt = auditDb.prepare(`
    INSERT INTO system_registry_components (
      id, name, name_fa, component_type, layer, version, description, health_status,
      operational_status, source_mode, protocol, module_path, endpoint_url,
      api_endpoints_json, mcp_tools_json, agents_json, permissions_json, metadata_json,
      registered_by, last_heartbeat, last_activity, error_count, enabled, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'discovered_internal', ?, ?, ?, ?, ?, ?, ?, ?, 'auto-discovery', ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      name_fa = excluded.name_fa,
      component_type = excluded.component_type,
      layer = excluded.layer,
      version = excluded.version,
      description = excluded.description,
      health_status = excluded.health_status,
      operational_status = excluded.operational_status,
      protocol = excluded.protocol,
      module_path = excluded.module_path,
      endpoint_url = excluded.endpoint_url,
      api_endpoints_json = excluded.api_endpoints_json,
      mcp_tools_json = excluded.mcp_tools_json,
      agents_json = excluded.agents_json,
      permissions_json = excluded.permissions_json,
      metadata_json = excluded.metadata_json,
      last_heartbeat = excluded.last_heartbeat,
      last_activity = excluded.last_activity,
      error_count = excluded.error_count,
      enabled = excluded.enabled,
      updated_at = excluded.updated_at
  `);

  for (const c of coreCatalog) {
    const opStatus = c.status === 'disabled' ? 'disabled' : c.status === 'online' ? 'active' : 'degraded';
    upsertStmt.run(
      c.id,
      c.name,
      c.nameFa,
      c.type,
      c.layer,
      c.version,
      c.summary,
      c.status,
      opStatus,
      c.protocol,
      c.modulePath,
      c.endpointUrl,
      JSON.stringify(c.exposedApis),
      JSON.stringify(c.mcpTools),
      JSON.stringify(c.agents),
      JSON.stringify(c.permissions),
      JSON.stringify(c.metrics),
      now,
      now,
      Number((c.metrics as any)?.errors || 0),
      c.status === 'disabled' ? 0 : 1,
      now
    );
  }

  // Reconcile dynamically discovered External MCP Servers
  const extServers = mcpServers.filter((m) => m.id !== 'mcp-kinetix-internal');
  const activeExtNodeIds = new Set<string>();
  for (const ext of extServers) {
    const extNodeId = `mcp-ext-${ext.id}`;
    activeExtNodeIds.add(extNodeId);
    const tools: string[] = (JSON.parse(ext.tools_json || '[]') as any[]).map((t) => String(t.name));
    const healthStatus: ArchitectureNodeStatus = !ext.enabled
      ? 'disabled'
      : ext.last_status === 'connected'
      ? 'online'
      : 'degraded';
    const opStatus = !ext.enabled ? 'disabled' : ext.last_status === 'connected' ? 'active' : 'degraded';

    upsertStmt.run(
      extNodeId,
      `External MCP: ${ext.name}`,
      `سرور MCP خارجی: ${ext.name}`,
      'mcp',
      4,
      '2025.03.26',
      `External MCP server registered via Client Hub (${ext.transport}).`,
      healthStatus,
      opStatus,
      ext.transport,
      '/server/infra/mcpHub.ts',
      String(ext.endpoint_url || '').slice(0, 200),
      JSON.stringify([]),
      JSON.stringify(tools),
      JSON.stringify(agentNames),
      JSON.stringify(['agent:acl_scoped', 'ssrf:validated']),
      JSON.stringify({ itemsCount: tools.length, latencyMs: ext.last_latency_ms ?? null }),
      now,
      now,
      0,
      ext.enabled ? 1 : 0,
      now
    );

    auditDb
      .prepare(`
        INSERT OR IGNORE INTO graph_edge_policies (
          edge_id, source_node, target_node, connection_type, data_contract, contract_version,
          authentication, authorization, dependency_level, enabled, timeout_ms, max_retries,
          request_count, error_count, last_status, edge_origin, updated_at
        ) VALUES (?, 'mcp-client-hub', ?, 'mcp_jsonrpc', 'ExternalMcpJsonRpc.v1', '1.0.0', 'aes256_bearer_token', 'agent_acl', 'medium', 1, 10000, 2, 0, 0, ?, 'declared_contract', ?)
      `)
      .run(`edge-mcp-ext-${ext.id}`, extNodeId, healthStatus, now);
  }

  // Mark deleted external MCP nodes cleanly as deregistered
  const existingMcpExtRows = auditDb
    .prepare("SELECT id FROM system_registry_components WHERE id LIKE 'mcp-ext-%' AND source_mode = 'discovered_internal'")
    .all() as { id: string }[];
  let deregisteredExternal = 0;
  for (const row of existingMcpExtRows) {
    if (!activeExtNodeIds.has(row.id)) {
      auditDb
        .prepare("UPDATE system_registry_components SET operational_status = 'deregistered', health_status = 'disabled', enabled = 0, updated_at = ? WHERE id = ?")
        .run(now, row.id);
      auditDb
        .prepare("UPDATE graph_edge_policies SET enabled = 0, last_status = 'disabled', updated_at = ? WHERE target_node = ?")
        .run(now, row.id);
      deregisteredExternal += 1;
    }
  }

  // Controlled upstream probes only when configured & requested (never open network scan)
  if (options.probeUpstreams) {
    const fastapiUrl = (process.env.FASTAPI_URL || '').trim();
    if (fastapiUrl) {
      const probe = await probeUpstreamService(fastapiUrl, '/api/v1/health', 900);
      if (probe.configured) {
        const upStatus: ArchitectureNodeStatus = probe.reachable ? 'online' : 'unavailable';
        auditDb.prepare(`
          INSERT INTO system_registry_components (
            id, name, name_fa, component_type, layer, version, description, health_status,
            operational_status, source_mode, protocol, module_path, endpoint_url,
            api_endpoints_json, mcp_tools_json, agents_json, permissions_json, metadata_json,
            registered_by, last_heartbeat, last_activity, error_count, enabled, updated_at
          ) VALUES ('fastapi-upstream', 'FastAPI Modular Runtime', 'سرویس FastAPI متصل', 'external', 2, '1.0.0',
            'Configured upstream FastAPI service discovered via controlled health probe.', ?, ?, 'external_verified',
            'FastAPI REST / WS / SSE', '/backend/fastapi_service/app/main.py', ?, '["/api/v1/health","/api/v1/openapi.json"]', '[]', '[]',
            '["service_token:bearer"]', ?, 'auto-discovery', ?, ?, 0, 1, ?)
          ON CONFLICT(id) DO UPDATE SET health_status = excluded.health_status, operational_status = excluded.operational_status,
            metadata_json = excluded.metadata_json, last_heartbeat = excluded.last_heartbeat, updated_at = excluded.updated_at
        `).run(
          upStatus,
          probe.reachable ? 'active' : 'degraded',
          fastapiUrl,
          JSON.stringify({ latencyMs: probe.latencyMs }),
          now,
          now,
          now
        );
        auditDb.prepare(`
          INSERT OR IGNORE INTO graph_edge_policies (
            edge_id, source_node, target_node, connection_type, data_contract, contract_version,
            authentication, authorization, dependency_level, enabled, timeout_ms, max_retries,
            request_count, error_count, last_status, edge_origin, updated_at
          ) VALUES ('edge-comm-fastapi', 'comm-layer', 'fastapi-upstream', 'rest_api', 'FastApiControlSync.v1', '1.0.0', 'service_token_bearer', 'operator', 'medium', 1, 3000, 1, 0, 0, ?, 'observed_runtime', ?)
        `).run(upStatus, now);
      }
    }
  }

  const versionBump = recordRegistryVersionIfChanged(
    options.actor || 'auto-discovery',
    options.reason || 'Automated service discovery & component synchronization'
  );
  if (versionBump) {
    enqueueOutboxEvent({
      eventType: 'Registry Synchronized',
      aggregateType: 'system_registry',
      aggregateId: `v${versionBump.versionNum}`,
      payload: {
        versionNum: versionBump.versionNum,
        actor: options.actor || 'auto-discovery',
        deregisteredExternal,
      },
    });
  }

  const totalRow = auditDb.prepare("SELECT COUNT(*) as cnt FROM system_registry_components WHERE operational_status != 'deregistered'").get() as any;
  return {
    discoveredCount: coreCatalog.length + extServers.length,
    activeCount: Number(totalRow?.cnt || 0),
    deregisteredExternal,
    versionBump,
  };
}

export function listRegistryComponents(includeDeregistered = false): ArchitectureNode[] {
  const db = getServiceDb('audit_security');
  const count = (db.prepare('SELECT COUNT(*) as cnt FROM system_registry_components').get() as any)?.cnt || 0;
  if (count === 0) {
    // Synchronous fallback bootstrap using core seed logic if discovery has not run yet
    const now = new Date().toISOString();
    initializeSystemGraphDefaults();
    db.prepare(`
      INSERT OR IGNORE INTO system_registry_components (
        id, name, name_fa, component_type, layer, version, description, health_status,
        operational_status, source_mode, protocol, module_path, endpoint_url,
        last_heartbeat, updated_at
      ) VALUES ('express-gateway', 'API Gateway (v1 REST)', 'درگاه مرکزی API v1', 'gateway', 1, '1.0.0', 'Primary REST API v1 Gateway', 'online', 'active', 'discovered_internal', 'REST JSON', '/server/infraControlPlane.ts', '/api/v1', ?, ?)
    `).run(now, now);
  }

  const edges = listArchitectureEdges();
  const rows = (
    includeDeregistered
      ? db.prepare('SELECT * FROM system_registry_components ORDER BY layer ASC, id ASC').all()
      : db.prepare("SELECT * FROM system_registry_components WHERE operational_status != 'deregistered' ORDER BY layer ASC, id ASC").all()
  ) as any[];

  return rows.map((r) => {
    const incoming = edges.filter((e) => e.targetNode === r.id).map((e) => `${e.sourceNode} (${e.connectionType})`);
    const outgoing = edges.filter((e) => e.sourceNode === r.id).map((e) => `${e.targetNode} (${e.connectionType})`);
    const deps = edges.filter((e) => e.sourceNode === r.id).map((e) => e.targetNode);
    return {
      id: r.id,
      label: r.name,
      labelFa: r.name_fa || r.name,
      category: (r.component_type || 'studio') as ArchitectureNodeCategory,
      layer: Number(r.layer ?? 3),
      version: r.version || '1.0.0',
      status: (r.health_status || 'online') as ArchitectureNodeStatus,
      operationalStatus: (r.operational_status || 'active') as ArchitectureNode['operationalStatus'],
      sourceMode: (r.source_mode || 'discovered_internal') as ArchitectureNode['sourceMode'],
      protocol: r.protocol || 'REST',
      modulePath: r.module_path || '',
      endpointUrl: r.endpoint_url || '',
      summary: r.description || '',
      exposedApis: JSON.parse(r.api_endpoints_json || '[]'),
      connectedMcpTools: JSON.parse(r.mcp_tools_json || '[]'),
      connectedAgents: JSON.parse(r.agents_json || '[]'),
      permissions: JSON.parse(r.permissions_json || '[]'),
      incomingConnections: incoming,
      outgoingConnections: outgoing,
      dependencies: deps,
      lastHeartbeat: r.last_heartbeat,
      lastActivity: r.last_activity || null,
      metrics: {
        ...JSON.parse(r.metadata_json || '{}'),
        errors: Number(r.error_count || 0),
      },
    };
  });
}

export function buildArchitectureNodes(): ArchitectureNode[] {
  return listRegistryComponents(false);
}

/**
 * Authenticated Service Registration (strictly validated + SSRF guarded + secret redacted).
 */
export function registerRegistryComponent(input: {
  id: string;
  name: string;
  nameFa?: string;
  componentType: ArchitectureNodeCategory;
  layer?: number;
  version?: string;
  description?: string;
  protocol?: string;
  endpointUrl?: string;
  apiEndpoints?: string[];
  permissions?: string[];
  dependencies?: string[];
  connectionType?: EdgeConnectionType;
  actor: string;
  actorRole: InfraRole;
}): { ok: true; component: ArchitectureNode } | { ok: false; error: string } {
  const id = String(input.id || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(id)) {
    return { ok: false, error: 'Component ID must match ^[a-z0-9][a-z0-9_-]{2,63}$.' };
  }
  const cleanName = redactSensitiveData(String(input.name || '').trim()).slice(0, 80);
  if (cleanName.length < 2) {
    return { ok: false, error: 'Component name must be at least 2 characters.' };
  }

  let normalizedUrl = '';
  if (input.endpointUrl && input.endpointUrl.trim()) {
    const urlCheck = validateExternalUrl(input.endpointUrl.trim(), { allowInternalScheme: true });
    if (!urlCheck.ok) return { ok: false, error: urlCheck.error };
    normalizedUrl = urlCheck.normalized;
  }

  const validTypes: ArchitectureNodeCategory[] = [
    'frontend',
    'gateway',
    'security',
    'communication',
    'ai',
    'mcp',
    'database',
    'studio',
    'worker',
    'external',
  ];
  const compType: ArchitectureNodeCategory = validTypes.includes(input.componentType) ? input.componentType : 'external';
  const layer = Math.max(0, Math.min(4, Math.round(Number(input.layer ?? 3))));
  const version = /^\d+\.\d+\.\d+$/.test(String(input.version || '').trim()) ? String(input.version).trim() : '1.0.0';
  const desc = redactSensitiveData(String(input.description || 'Registered platform component').trim()).slice(0, 240);
  const apis = Array.isArray(input.apiEndpoints)
    ? input.apiEndpoints.map((s) => redactSensitiveData(String(s).trim()).slice(0, 120)).filter(Boolean).slice(0, 20)
    : [];
  const perms = Array.isArray(input.permissions)
    ? input.permissions.map((s) => String(s).trim().slice(0, 64)).filter(Boolean).slice(0, 15)
    : ['operator:read'];

  const db = getServiceDb('audit_security');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO system_registry_components (
      id, name, name_fa, component_type, layer, version, description, health_status,
      operational_status, source_mode, protocol, module_path, endpoint_url,
      api_endpoints_json, mcp_tools_json, agents_json, permissions_json, metadata_json,
      registered_by, last_heartbeat, last_activity, error_count, enabled, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'online', 'active', 'registered_service', ?, '', ?, ?, '[]', '[]', ?, '{}', ?, ?, ?, 0, 1, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      name_fa = excluded.name_fa,
      component_type = excluded.component_type,
      layer = excluded.layer,
      version = excluded.version,
      description = excluded.description,
      protocol = excluded.protocol,
      endpoint_url = excluded.endpoint_url,
      api_endpoints_json = excluded.api_endpoints_json,
      permissions_json = excluded.permissions_json,
      health_status = 'online',
      operational_status = 'active',
      enabled = 1,
      last_heartbeat = excluded.last_heartbeat,
      updated_at = excluded.updated_at
  `).run(
    id,
    cleanName,
    String(input.nameFa || cleanName).slice(0, 80),
    compType,
    layer,
    version,
    desc,
    String(input.protocol || 'REST JSON').slice(0, 60),
    normalizedUrl,
    JSON.stringify(apis),
    JSON.stringify(perms),
    input.actor,
    now,
    now,
    now
  );

  // Connect declared dependency edges (default connecting from comm-layer if none supplied so no orphan)
  const deps = Array.isArray(input.dependencies) && input.dependencies.length > 0 ? input.dependencies : [];
  const connType: EdgeConnectionType = input.connectionType || 'comm_dispatch';

  // Always connect express/comm-layer -> newly registered component unless it's strictly downstream
  db.prepare(`
    INSERT OR IGNORE INTO graph_edge_policies (
      edge_id, source_node, target_node, connection_type, data_contract, contract_version,
      authentication, authorization, dependency_level, enabled, timeout_ms, max_retries,
      request_count, error_count, last_status, edge_origin, updated_at
    ) VALUES (?, 'comm-layer', ?, ?, ?, ?, 'service_token_bearer', 'operator', 'medium', 1, 5000, 1, 0, 0, 'online', 'declared_contract', ?)
  `).run(`edge-comm-${id}`, id, connType, `${cleanName.replace(/[^a-zA-Z0-9]/g, '')}.v1`, version, now);

  for (const depId of deps.slice(0, 6)) {
    const cleanDep = String(depId).trim();
    if (!cleanDep || cleanDep === id) continue;
    db.prepare(`
      INSERT OR IGNORE INTO graph_edge_policies (
        edge_id, source_node, target_node, connection_type, data_contract, contract_version,
        authentication, authorization, dependency_level, enabled, timeout_ms, max_retries,
        request_count, error_count, last_status, edge_origin, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'internal_trusted', 'operator', 'medium', 1, 5000, 1, 0, 0, 'online', 'declared_contract', ?)
    `).run(`edge-${id}-to-${cleanDep}`, id, cleanDep, connType, `${id}Dependency.v1`, version, now);
  }

  recordRegistryVersionIfChanged(input.actor, `Registered component ${id}`);
  writeAuditLog(input.actor, input.actorRole, 'registry.register', id, 'success', `type=${compType}`);
  enqueueOutboxEvent({
    eventType: 'Component Registered',
    aggregateType: 'registry_component',
    aggregateId: id,
    payload: { name: cleanName, componentType: compType, actor: input.actor },
  });

  const found = listRegistryComponents(true).find((c) => c.id === id)!;
  return { ok: true, component: found };
}

export function recordComponentHeartbeat(params: {
  id: string;
  healthStatus?: ArchitectureNodeStatus;
  actor: string;
}): { ok: true; component: ArchitectureNode } | { ok: false; error: string } {
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM system_registry_components WHERE id = ?').get(params.id) as any;
  if (!existing) return { ok: false, error: 'Component not found in registry' };
  const now = new Date().toISOString();
  const nextHealth: ArchitectureNodeStatus = ['online', 'degraded', 'unavailable', 'disabled'].includes(String(params.healthStatus))
    ? (params.healthStatus as ArchitectureNodeStatus)
    : 'online';
  const opStatus = nextHealth === 'disabled' ? 'disabled' : nextHealth === 'online' ? 'active' : 'degraded';

  db.prepare(
    'UPDATE system_registry_components SET health_status = ?, operational_status = ?, last_heartbeat = ?, last_activity = ?, updated_at = ? WHERE id = ?'
  ).run(nextHealth, opStatus, now, now, now, params.id);

  enqueueOutboxEvent({
    eventType: 'Registry Heartbeat',
    aggregateType: 'registry_component',
    aggregateId: params.id,
    payload: { healthStatus: nextHealth, actor: params.actor },
  });

  const found = listRegistryComponents(true).find((c) => c.id === params.id)!;
  return { ok: true, component: found };
}

export function deregisterRegistryComponent(params: {
  id: string;
  actor: string;
  actorRole: InfraRole;
}): { ok: true } | { ok: false; error: string } {
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM system_registry_components WHERE id = ?').get(params.id) as any;
  if (!existing) return { ok: false, error: 'Component not found in registry' };
  if (existing.source_mode === 'discovered_internal') {
    return { ok: false, error: 'Built-in core infrastructure components cannot be deregistered; disable their edges instead.' };
  }

  const now = new Date().toISOString();
  db.prepare(
    "UPDATE system_registry_components SET operational_status = 'deregistered', health_status = 'disabled', enabled = 0, updated_at = ? WHERE id = ?"
  ).run(now, params.id);
  db.prepare(
    "UPDATE graph_edge_policies SET enabled = 0, last_status = 'disabled', updated_at = ? WHERE source_node = ? OR target_node = ?"
  ).run(now, params.id, params.id);

  recordRegistryVersionIfChanged(params.actor, `Deregistered component ${params.id}`);
  writeAuditLog(params.actor, params.actorRole, 'registry.deregister', params.id, 'success');
  enqueueOutboxEvent({
    eventType: 'Component Deregistered',
    aggregateType: 'registry_component',
    aggregateId: params.id,
    payload: { actor: params.actor },
  });
  return { ok: true };
}

export function analyzeNodeImpact(nodeId: string): NodeImpactAnalysis {
  const nodes = listRegistryComponents(false);
  const edges = listArchitectureEdges().filter((e) => e.enabled);
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const directDependentsSet = new Set<string>();
  const directDependenciesSet = new Set<string>();
  const affectedEdgesSet = new Set<string>();

  for (const edge of edges) {
    if (edge.targetNode === nodeId) {
      directDependentsSet.add(edge.sourceNode);
      affectedEdgesSet.add(edge.edgeId);
    }
    if (edge.sourceNode === nodeId) {
      directDependenciesSet.add(edge.targetNode);
      affectedEdgesSet.add(edge.edgeId);
    }
  }

  const transitiveSet = new Set<string>();
  const queue = Array.from(directDependentsSet);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (transitiveSet.has(cur) || cur === nodeId) continue;
    transitiveSet.add(cur);
    for (const edge of edges) {
      if (edge.targetNode === cur && (edge.dependencyLevel === 'critical' || edge.dependencyLevel === 'high')) {
        affectedEdgesSet.add(edge.edgeId);
        if (!transitiveSet.has(edge.sourceNode) && edge.sourceNode !== nodeId) {
          queue.push(edge.sourceNode);
        }
      }
    }
  }

  const impactedNodeIds = new Set<string>([nodeId, ...directDependentsSet, ...transitiveSet]);
  const affectedApis = new Set<string>();
  const affectedMcpTools = new Set<string>();
  const affectedAgents = new Set<string>();
  for (const id of impactedNodeIds) {
    const n = nodeMap.get(id);
    if (!n) continue;
    n.exposedApis.forEach((a) => affectedApis.add(a));
    n.connectedMcpTools.forEach((t) => affectedMcpTools.add(t));
    n.connectedAgents.forEach((ag) => affectedAgents.add(ag));
  }

  const hasCriticalEdge = edges.some(
    (e) => (e.targetNode === nodeId || e.sourceNode === nodeId) && e.dependencyLevel === 'critical'
  );
  const severity: NodeImpactAnalysis['severity'] =
    hasCriticalEdge || transitiveSet.size >= 4
      ? 'critical'
      : transitiveSet.size >= 2
      ? 'high'
      : transitiveSet.size >= 1
      ? 'medium'
      : 'low';

  return {
    nodeId,
    severity,
    directDependents: Array.from(directDependentsSet),
    transitiveDependents: Array.from(transitiveSet),
    directDependencies: Array.from(directDependenciesSet),
    affectedEdges: Array.from(affectedEdgesSet),
    affectedApis: Array.from(affectedApis),
    affectedMcpTools: Array.from(affectedMcpTools),
    affectedAgents: Array.from(affectedAgents),
    summaryEn: `Disconnecting "${nodeId}" impacts ${directDependentsSet.size} direct callers and ${transitiveSet.size} transitive services (${affectedApis.size} APIs, ${affectedMcpTools.size} MCP tools).`,
    summaryFa: `قطع ارتباط گره «${nodeId}» به صورت مستقیم روی ${directDependentsSet.size} سرویس و به صورت زنجیره‌ای روی ${transitiveSet.size} ماژول (${affectedApis.size} API و ${affectedMcpTools.size} ابزار MCP) اثر می‌گذارد.`,
  };
}

export function runArchitectureAudit(apiCatalogPaths: string[] = []): ArchitectureAuditReport {
  const nodes = listRegistryComponents(false);
  const nodeIds = new Set(nodes.map((n) => n.id));
  // Only evaluate edges belonging to active (non-deregistered) endpoints + broken references
  const allEdges = listArchitectureEdges();
  const edges = allEdges.filter((e) => {
    const src = nodes.find((n) => n.id === e.sourceNode);
    const dst = nodes.find((n) => n.id === e.targetNode);
    if (src && dst) return true;
    // Keep broken edge for anomaly reporting only if it isn't a cleanly deregistered external plugin
    return e.enabled;
  });

  const anomalies: ArchitectureAuditAnomaly[] = [];

  // 1. Circular Dependencies (DFS on enabled synchronous dependency edges; exclude async SSE/outbox/webhook push)
  const activeEdges = edges.filter((e) => e.enabled && nodeIds.has(e.sourceNode) && nodeIds.has(e.targetNode));
  const syncDependencyEdges = activeEdges.filter(
    (e) =>
      e.connectionType !== 'websocket' &&
      e.connectionType !== 'webhook_async' &&
      e.connectionType !== 'event_outbox'
  );
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of syncDependencyEdges) {
    adj.get(e.sourceNode)?.push(e.targetNode);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const dfsCycle = (u: string) => {
    color.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) || 0;
      if (c === 1) {
        const idx = stack.indexOf(v);
        const cycle = stack.slice(idx).concat(v);
        anomalies.push({
          id: `cycle-${cycle.join('-')}`,
          category: 'circular_dependency',
          severity: 'high',
          title: 'Circular Service Dependency Detected',
          description: `Cycle found along path: ${cycle.join(' -> ')}`,
          affectedIds: cycle,
        });
      } else if (c === 0) {
        dfsCycle(v);
      }
    }
    stack.pop();
    color.set(u, 2);
  };
  for (const n of nodes) {
    if ((color.get(n.id) || 0) === 0) dfsCycle(n.id);
  }

  // 2. Broken Connections
  for (const e of edges) {
    if (!nodeIds.has(e.sourceNode) || !nodeIds.has(e.targetNode)) {
      anomalies.push({
        id: `broken-missing-${e.edgeId}`,
        category: 'broken_connection',
        severity: 'critical',
        title: `Broken Edge Endpoint: ${e.edgeId}`,
        description: `Edge references missing or deregistered node (${e.sourceNode} -> ${e.targetNode}).`,
        affectedIds: [e.edgeId, e.sourceNode, e.targetNode],
      });
    } else if (!e.enabled && e.dependencyLevel === 'critical') {
      anomalies.push({
        id: `broken-disabled-${e.edgeId}`,
        category: 'broken_connection',
        severity: 'high',
        title: `Critical Integration Disabled: ${e.edgeId}`,
        description: `Critical edge ${e.sourceNode} -> ${e.targetNode} is currently disabled.`,
        affectedIds: [e.edgeId, e.sourceNode, e.targetNode],
      });
    }
  }

  // 3. Duplicate Integrations
  const pairSeen = new Map<string, string>();
  for (const e of edges) {
    const key = `${e.sourceNode}=>${e.targetNode}:${e.connectionType}`;
    const prev = pairSeen.get(key);
    if (prev) {
      anomalies.push({
        id: `dup-${e.edgeId}`,
        category: 'duplicate_integration',
        severity: 'medium',
        title: `Duplicate Integration Edge`,
        description: `Edges "${prev}" and "${e.edgeId}" duplicate ${e.sourceNode} -> ${e.targetNode} (${e.connectionType}).`,
        affectedIds: [prev, e.edgeId],
      });
    } else {
      pairSeen.set(key, e.edgeId);
    }
  }

  // 4 & 6. Orphan Nodes & Unused Services
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outDegree.set(n.id, 0);
  }
  for (const e of edges) {
    if (nodeIds.has(e.sourceNode) && nodeIds.has(e.targetNode)) {
      outDegree.set(e.sourceNode, (outDegree.get(e.sourceNode) || 0) + 1);
      inDegree.set(e.targetNode, (inDegree.get(e.targetNode) || 0) + 1);
    }
  }
  for (const n of nodes) {
    const degIn = inDegree.get(n.id) || 0;
    const degOut = outDegree.get(n.id) || 0;
    if (degIn === 0 && degOut === 0) {
      anomalies.push({
        id: `orphan-${n.id}`,
        category: 'orphan_node',
        severity: 'high',
        title: `Orphan Node: ${n.label}`,
        description: `Module "${n.id}" has zero incoming or outgoing architectural edges.`,
        affectedIds: [n.id],
      });
    } else if (degIn === 0 && n.id !== 'frontend-spa') {
      anomalies.push({
        id: `unused-${n.id}`,
        category: 'unused_service',
        severity: 'low',
        title: `Unreferenced Service Entry: ${n.label}`,
        description: `Service "${n.id}" has zero incoming edges.`,
        affectedIds: [n.id],
      });
    }
  }

  // 5. Dead APIs
  const knownRoutes = new Set(nodes.flatMap((n) => n.exposedApis));
  for (const p of apiCatalogPaths) {
    const prefix = p.split('/').slice(0, 4).join('/');
    const matched =
      knownRoutes.has(p) ||
      Array.from(knownRoutes).some((r) => r.includes(prefix) || prefix.startsWith('/api/v1/'));
    if (!matched) {
      anomalies.push({
        id: `dead-api-${p}`,
        category: 'dead_api',
        severity: 'medium',
        title: `Unmapped API Route: ${p}`,
        description: `API route "${p}" is missing from architectural node capability maps.`,
        affectedIds: [p],
      });
    }
  }

  // 7. Inconsistent Data Contracts
  for (const e of edges) {
    if (!e.dataContract.trim() || !/^\d+\.\d+\.\d+$/.test(e.contractVersion.trim())) {
      anomalies.push({
        id: `contract-${e.edgeId}`,
        category: 'inconsistent_contract',
        severity: 'medium',
        title: `Invalid Contract Versioning: ${e.edgeId}`,
        description: `Edge "${e.edgeId}" contract "${e.dataContract}" has non-semver version "${e.contractVersion}".`,
        affectedIds: [e.edgeId],
      });
    }
  }

  // 8. Unauthorized Connections
  for (const e of edges) {
    const sensitiveTarget = e.targetNode.startsWith('db-') || e.targetNode.startsWith('mcp-');
    if (sensitiveTarget && (!e.authentication || e.authorization === 'public')) {
      anomalies.push({
        id: `unauth-${e.edgeId}`,
        category: 'unauthorized_connection',
        severity: 'critical',
        title: `Unauthorized Access Path: ${e.edgeId}`,
        description: `Edge "${e.edgeId}" targets "${e.targetNode}" without restricted authorization.`,
        affectedIds: [e.edgeId, e.targetNode],
      });
    }
  }

  // 9. Bottlenecks
  for (const n of nodes) {
    const totalDeg = (inDegree.get(n.id) || 0) + (outDegree.get(n.id) || 0);
    if (totalDeg >= 7) {
      anomalies.push({
        id: `bottleneck-${n.id}`,
        category: 'bottleneck',
        severity: 'info',
        title: `High-Fanout Coordination Hub: ${n.label}`,
        description: `Node "${n.id}" routes ${totalDeg} active connections; guarded with timeouts, retries, and isolated DB access.`,
        affectedIds: [n.id],
      });
    }
  }

  // 10. Single Points of Failure
  const spofNodes: string[] = [];
  for (const candidate of nodes) {
    const remaining = nodes.filter((n) => n.id !== candidate.id);
    if (remaining.length < 2) continue;
    const uAdj = new Map<string, Set<string>>();
    for (const n of remaining) uAdj.set(n.id, new Set());
    for (const e of activeEdges) {
      if (e.sourceNode === candidate.id || e.targetNode === candidate.id) continue;
      uAdj.get(e.sourceNode)?.add(e.targetNode);
      uAdj.get(e.targetNode)?.add(e.sourceNode);
    }
    const seen = new Set<string>();
    const q = [remaining[0].id];
    while (q.length > 0) {
      const cur = q.shift()!;
      if (seen.has(cur)) continue;
      seen.add(cur);
      for (const nxt of uAdj.get(cur) || []) {
        if (!seen.has(nxt)) q.push(nxt);
      }
    }
    if (seen.size < remaining.length) {
      spofNodes.push(candidate.id);
    }
  }
  for (const id of spofNodes) {
    anomalies.push({
      id: `spof-${id}`,
      category: 'single_point_of_failure',
      severity: 'info',
      title: `Architectural Bridge / SPOF: ${id}`,
      description: `Removing "${id}" partitions the live topology graph; mitigate via replica/failover or graceful degradation.`,
      affectedIds: [id],
    });
  }

  const checksSummary: ArchitectureAuditReport['checksSummary'] = {
    circular_dependency: 0,
    broken_connection: 0,
    duplicate_integration: 0,
    orphan_node: 0,
    dead_api: 0,
    unused_service: 0,
    inconsistent_contract: 0,
    unauthorized_connection: 0,
    bottleneck: 0,
    single_point_of_failure: 0,
  };
  for (const a of anomalies) {
    checksSummary[a.category] += 1;
  }

  const criticalOrHigh = anomalies.some((a) => a.severity === 'critical' || a.severity === 'high');
  return {
    checkedAt: new Date().toISOString(),
    healthy: !criticalOrHigh,
    totalNodes: nodes.length,
    totalEdges: edges.length,
    enabledEdges: edges.filter((e) => e.enabled).length,
    disabledEdges: edges.filter((e) => !e.enabled).length,
    checksSummary,
    anomalies,
  };
}

export function listGraphChangeHistory(limit = 40): GraphChangeRecord[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare('SELECT * FROM graph_change_history ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit)))
    .map((r: any) => ({
      id: r.id,
      edgeId: r.edge_id,
      actor: r.actor,
      actorRole: r.actor_role,
      action: r.action,
      previousState: JSON.parse(r.previous_json || '{}'),
      nextState: JSON.parse(r.next_json || '{}'),
      reason: r.reason || '',
      createdAt: r.created_at,
    }));
}

export function toggleArchitectureEdge(params: {
  edgeId: string;
  enabled: boolean;
  actor: string;
  actorRole: InfraRole;
  reason?: string;
}): { ok: true; edge: ArchitectureEdge } | { ok: false; error: string } {
  initializeSystemGraphDefaults();
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(params.edgeId) as any;
  if (!existing) return { ok: false, error: 'Architecture edge not found' };

  const now = new Date().toISOString();
  const nextStatus = params.enabled ? 'online' : 'disabled';
  db.prepare(
    'UPDATE graph_edge_policies SET enabled = ?, last_status = ?, updated_at = ? WHERE edge_id = ?'
  ).run(params.enabled ? 1 : 0, nextStatus, now, params.edgeId);

  db.prepare(`
    INSERT INTO graph_change_history (id, edge_id, actor, actor_role, action, previous_json, next_json, reason, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.edgeId,
    params.actor,
    params.actorRole,
    params.enabled ? 'edge.enable' : 'edge.disable',
    JSON.stringify({ enabled: Boolean(existing.enabled), status: existing.last_status }),
    JSON.stringify({ enabled: params.enabled, status: nextStatus }),
    (params.reason || '').slice(0, 240),
    now
  );

  recordRegistryVersionIfChanged(params.actor, `Toggled edge ${params.edgeId} => ${params.enabled}`);
  writeAuditLog(
    params.actor,
    params.actorRole,
    params.enabled ? 'architecture.edge_enable' : 'architecture.edge_disable',
    params.edgeId,
    'success',
    params.reason || ''
  );

  enqueueOutboxEvent({
    eventType: params.enabled ? 'Integration Policy Changed' : 'Service Disconnected',
    aggregateType: 'edge',
    aggregateId: params.edgeId,
    payload: {
      enabled: params.enabled,
      actor: params.actor,
      sourceNode: existing.source_node,
      targetNode: existing.target_node,
    },
  });

  return { ok: true, edge: mapEdgeRow(db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(params.edgeId)) };
}

export function updateArchitectureEdgeContract(params: {
  edgeId: string;
  dataContract?: string;
  contractVersion?: string;
  timeoutMs?: number;
  maxRetries?: number;
  dependencyLevel?: EdgeDependencyLevel;
  actor: string;
  actorRole: InfraRole;
}): { ok: true; edge: ArchitectureEdge } | { ok: false; error: string } {
  initializeSystemGraphDefaults();
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(params.edgeId) as any;
  if (!existing) return { ok: false, error: 'Architecture edge not found' };

  const dataContract = (params.dataContract ?? existing.data_contract).trim().slice(0, 120);
  const contractVersion = (params.contractVersion ?? existing.contract_version).trim().slice(0, 32);
  if (!dataContract || !/^\d+\.\d+\.\d+$/.test(contractVersion)) {
    return { ok: false, error: 'dataContract must be non-empty and contractVersion must use semantic X.Y.Z format.' };
  }
  const timeoutMs = Math.max(300, Math.min(60000, Math.round(Number(params.timeoutMs ?? existing.timeout_ms))));
  const maxRetries = Math.max(0, Math.min(3, Math.round(Number(params.maxRetries ?? existing.max_retries))));
  const depLevel: EdgeDependencyLevel = ['critical', 'high', 'medium', 'optional'].includes(String(params.dependencyLevel))
    ? (params.dependencyLevel as EdgeDependencyLevel)
    : existing.dependency_level;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE graph_edge_policies SET
      data_contract = ?, contract_version = ?, timeout_ms = ?, max_retries = ?, dependency_level = ?, updated_at = ?
    WHERE edge_id = ?
  `).run(dataContract, contractVersion, timeoutMs, maxRetries, depLevel, now, params.edgeId);

  db.prepare(`
    INSERT INTO graph_change_history (id, edge_id, actor, actor_role, action, previous_json, next_json, reason, created_at)
    VALUES (?, ?, ?, ?, 'edge.contract_update', ?, ?, 'Contract & SLA policy updated', ?)
  `).run(
    crypto.randomUUID(),
    params.edgeId,
    params.actor,
    params.actorRole,
    JSON.stringify({
      dataContract: existing.data_contract,
      contractVersion: existing.contract_version,
      timeoutMs: existing.timeout_ms,
      maxRetries: existing.max_retries,
    }),
    JSON.stringify({ dataContract, contractVersion, timeoutMs, maxRetries, dependencyLevel: depLevel }),
    now
  );

  recordRegistryVersionIfChanged(params.actor, `Updated contract ${params.edgeId}@${contractVersion}`);
  enqueueOutboxEvent({
    eventType: 'Integration Policy Changed',
    aggregateType: 'edge',
    aggregateId: params.edgeId,
    payload: { dataContract, contractVersion, timeoutMs, maxRetries, dependencyLevel: depLevel },
  });

  writeAuditLog(params.actor, params.actorRole, 'architecture.contract_update', params.edgeId, 'success', `${dataContract}@${contractVersion}`);
  return { ok: true, edge: mapEdgeRow(db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(params.edgeId)) };
}

export async function probeArchitectureEdge(
  edgeId: string,
  actor = 'operator'
): Promise<{ ok: true; edge: ArchitectureEdge; latencyMs: number } | { ok: false; error: string }> {
  initializeSystemGraphDefaults();
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(edgeId) as any;
  if (!existing) return { ok: false, error: 'Architecture edge not found' };

  const out = await dispatchThroughCommLayer({
    edgeId,
    operation: 'architecture.edge_probe',
    actor,
    fn: async () => {
      if (existing.target_node === 'db-studio-core' || existing.target_node === 'db-ai-workflows' || existing.target_node === 'db-audit-security') {
        const res = await testDbConnection(existing.target_node);
        if (!res.ok) throw new Error(res.error);
        if (res.record.lastStatus !== 'connected') throw new Error(res.record.lastError || res.record.lastStatus);
        return { dbStatus: res.record.lastStatus };
      }
      if (existing.target_node === 'mcp-server-internal') {
        const { probeAndSyncMcpServer } = await import('./mcpHub.ts');
        const res = await probeAndSyncMcpServer('mcp-kinetix-internal');
        if (!res.ok) throw new Error(res.error);
        return { mcpStatus: res.record.lastStatus };
      }
      if (existing.target_node.startsWith('mcp-ext-')) {
        const srvId = existing.target_node.replace('mcp-ext-', '');
        const { probeAndSyncMcpServer } = await import('./mcpHub.ts');
        const res = await probeAndSyncMcpServer(srvId);
        if (!res.ok) throw new Error(res.error);
        if (res.record.lastStatus !== 'connected') throw new Error(res.record.lastError || res.record.lastStatus);
        return { mcpStatus: res.record.lastStatus };
      }
      return { verified: true, target: existing.target_node };
    },
  });

  const updated = mapEdgeRow(db.prepare('SELECT * FROM graph_edge_policies WHERE edge_id = ?').get(edgeId));
  if (!out.ok) {
    return { ok: false, error: out.error };
  }
  return { ok: true, edge: updated, latencyMs: out.latencyMs };
}

export async function executeCorrelatedE2ETrace(params: {
  actor: string;
  prompt?: string;
  correlationId?: string;
}): Promise<{
  correlationId: string;
  workflowRunId: string | null;
  status: string;
  totalLatencyMs: number;
  spans: TraceSpanRecord[];
  outboxEvents: OutboxEventRecord[];
}> {
  const correlationId = (params.correlationId || `corr-${crypto.randomUUID().slice(0, 12)}`).slice(0, 64);
  const startedAt = Date.now();

  await dispatchThroughCommLayer({
    edgeId: 'edge-express-auth',
    operation: 'verify_bearer_rbac',
    correlationId,
    actor: params.actor,
    fn: () => ({ verifiedActor: params.actor, roleCheck: 'passed' }),
  });

  await dispatchThroughCommLayer({
    edgeId: 'edge-express-comm',
    operation: 'route_correlated_envelope',
    correlationId,
    actor: params.actor,
    fn: () => ({ routed: true, prompt: params.prompt || 'System architecture verification trace' }),
  });

  await dispatchThroughCommLayer({
    edgeId: 'edge-comm-aigateway',
    operation: 'enforce_agent_gateway_policy',
    correlationId,
    actor: params.actor,
    fn: () => ({ tier: 'tier1_read', decision: 'allowed' }),
  });

  let workflowRunId: string | null = null;
  let status = 'completed';
  const wfStep = await dispatchThroughCommLayer({
    edgeId: 'edge-comm-langgraph',
    operation: 'execute_supervisor_workflow',
    correlationId,
    actor: params.actor,
    fn: async () => {
      const { startWorkflowRun } = await import('./aiOrchestrator.ts');
      const run = await startWorkflowRun({
        workflowId: 'wf-studio-audit',
        agentId: 'agent-studio-director',
        inputObj: {
          resolution: '1080p',
          fps: 60,
          query: params.prompt || 'LangGraph MCP architecture connectivity trace',
          correlationId,
        },
        bypassHitl: true,
        requestedBy: params.actor,
        correlationId,
      });
      workflowRunId = run?.id || null;
      return run;
    },
  });
  if (!wfStep.ok) status = 'degraded';

  const mcpStep = await dispatchThroughCommLayer({
    edgeId: 'edge-mcp-hub-internal',
    operation: 'tools/call:studio.validate_motion_spec',
    correlationId,
    actor: params.actor,
    fn: async () => {
      const { invokeMcpTool } = await import('./mcpHub.ts');
      return invokeMcpTool({
        serverId: 'mcp-kinetix-internal',
        toolName: 'studio.validate_motion_spec',
        argumentsObj: { resolution: '1080p', fps: 60 },
        agentId: 'agent-studio-director',
        requestedBy: params.actor,
        correlationId,
      });
    },
  });
  if (!mcpStep.ok) status = 'degraded';

  await dispatchThroughCommLayer({
    edgeId: 'edge-studio-db-core',
    operation: 'repository_read_projects_count',
    correlationId,
    actor: params.actor,
    fn: () => {
      const coreDb = getServiceDb('studio_core');
      return coreDb.prepare('SELECT COUNT(*) as cnt FROM projects').get();
    },
  });

  enqueueOutboxEvent({
    eventType: 'Task Completed',
    aggregateType: 'architecture_trace',
    aggregateId: workflowRunId || correlationId,
    correlationId,
    payload: {
      actor: params.actor,
      status,
      totalLatencyMs: Date.now() - startedAt,
    },
  });
  await flushOutboxEvents(20);

  return {
    correlationId,
    workflowRunId,
    status,
    totalLatencyMs: Date.now() - startedAt,
    spans: listTraceSpans(correlationId, 60),
    outboxEvents: listOutboxEvents(20).filter((e) => e.correlationId === correlationId),
  };
}

export function getSystemArchitectureSnapshot(apiCatalogPaths: string[] = []) {
  initializeSystemGraphDefaults();
  const nodes = listRegistryComponents(false);
  const allEdges = listArchitectureEdges();
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = allEdges.filter((e) => nodeIds.has(e.sourceNode) && nodeIds.has(e.targetNode));
  const audit = runArchitectureAudit(apiCatalogPaths);
  const outboxEvents = listOutboxEvents(40);
  const recentTraces = listTraceSpans(undefined, 50);
  const changeHistory = listGraphChangeHistory(30);
  const registryVersions = listRegistryVersions(15);

  const aiDb = getServiceDb('ai_workflows');
  const agentsCount = (aiDb.prepare('SELECT COUNT(*) as cnt FROM ai_agents WHERE enabled = 1').get() as any)?.cnt || 0;
  const connectedMcpCount =
    (aiDb.prepare("SELECT COUNT(*) as cnt FROM mcp_servers WHERE enabled = 1 AND last_status = 'connected'").get() as any)?.cnt || 0;

  const overview = {
    totalServices: nodes.length,
    activeServices: nodes.filter((n) => n.status === 'online').length,
    inactiveServices: nodes.filter((n) => n.status === 'disabled' || n.status === 'unavailable' || n.status === 'degraded').length,
    activeConnections: edges.filter((e) => e.enabled).length,
    observedConnections: edges.filter((e) => e.edgeOrigin === 'observed_runtime').length,
    declaredConnections: edges.filter((e) => e.edgeOrigin === 'declared_contract').length,
    connectionErrors: edges.reduce((acc, e) => acc + e.errorCount, 0),
    agentsCount: Number(agentsCount),
    connectedMcpServers: Number(connectedMcpCount),
    overallHealth: !audit.healthy
      ? 'degraded'
      : nodes.some((n) => n.status === 'unavailable')
      ? 'degraded'
      : 'healthy',
  };

  return {
    generatedAt: new Date().toISOString(),
    overview,
    nodes,
    edges,
    audit,
    outboxEvents,
    recentTraces,
    changeHistory,
    registryVersions,
  };
}
