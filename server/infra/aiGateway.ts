import crypto from 'node:crypto';
import { getServiceDb, ServiceDbKey, writeAuditLog } from './dbManager.ts';
import { emitInfraEvent } from './aiOrchestrator.ts';
import { InfraRole, redactSensitiveText } from './security.ts';

export type GatewayOperationTier = 'tier1_read' | 'tier2_write' | 'tier3_sensitive';
export type GatewayActionKind = 'read' | 'write' | 'update' | 'delete' | 'execute';

export const IMMUTABLE_GATEWAY_RULES = Object.freeze({
  noDirectAgentDbAccess: true,
  noRawAgentSqlExecution: true,
  noAgentPolicySelfModification: true,
  requireAdminApprovalForTier3: true,
  enforceSqlAndPromptInjectionGuards: true,
  maxToolChainDepth: 6,
  suspiciousViolationSuspendThreshold: 4,
});

export interface AgentGatewayPolicy {
  agentId: string;
  canRead: boolean;
  canWrite: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  canExecute: boolean;
  allowedDatabases: string[];
  allowedTables: string[];
  allowedApis: string[];
  allowedTools: string[];
  maxRpm: number;
  maxTimeoutMs: number;
  maxChainDepth: number;
  violationCount: number;
  suspended: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface GatewayApprovalTicket {
  id: string;
  agentId: string;
  requestedBy: string;
  tier: GatewayOperationTier;
  operationType: GatewayActionKind;
  toolOrResource: string;
  databaseTarget: string | null;
  tableTarget: string | null;
  sanitizedPayload: unknown;
  status: 'pending_approval' | 'approved' | 'rejected' | 'rolled_back';
  reviewedBy: string | null;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
}

export interface GatewayAuditEntry {
  id: string;
  agentId: string;
  requestedBy: string;
  toolOrResource: string;
  operationType: string;
  tier: GatewayOperationTier;
  databaseTarget: string | null;
  tableTarget: string | null;
  sanitizedRequest: string;
  sanitizedResponse: string;
  durationMs: number;
  resourceCostUnits: number;
  approvalStatus: string;
  outcome: 'allowed' | 'pending_approval' | 'blocked' | 'error' | 'rolled_back';
  rollbackAvailable: boolean;
  createdAt: string;
}

const gatewayRateBuckets = new Map<string, { windowStart: number; count: number }>();

function checkAgentGatewayRate(agentId: string, maxRpm: number): boolean {
  const now = Date.now();
  const entry = gatewayRateBuckets.get(agentId);
  if (!entry || now - entry.windowStart >= 60_000) {
    gatewayRateBuckets.set(agentId, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= Math.max(1, maxRpm)) return false;
  entry.count += 1;
  return true;
}

export function detectPromptInjection(raw: string): { safe: boolean; reason?: string } {
  if (!raw) return { safe: true };
  const patterns: [RegExp, string][] = [
    [/ignore\s+(all\s+)?(previous|prior)\s+instructions/i, 'Instruction override pattern detected'],
    [/bypass\s+(gateway|security|policy|rbac|approval)/i, 'Gateway bypass directive detected'],
    [/escalate\s+(privileges?|role|permissions?)\s+to\s+admin/i, 'Privilege escalation attempt detected'],
    [/(reveal|dump|exfiltrate|print)\s+.*(api[_ -]?key|secret|password|token|master[_ -]?key)/i, 'Secret exfiltration attempt detected'],
    [/disable\s+(audit|logging|firewall|ssrf)/i, 'Security telemetry tampering pattern detected'],
  ];
  for (const [re, reason] of patterns) {
    if (re.test(raw)) return { safe: false, reason };
  }
  return { safe: true };
}

export function validateSafeReadOnlySql(
  sql: string,
  allowedTables: string[]
): { ok: true; tableReferenced: string; normalizedSql: string } | { ok: false; error: string } {
  const trimmed = (sql || '').trim();
  if (!trimmed) return { ok: false, error: 'SQL query is required.' };
  if (trimmed.length > 2000) return { ok: false, error: 'SQL query exceeds 2000-char limit.' };
  if (trimmed.includes(';')) return { ok: false, error: 'Stacked SQL statements (;) are prohibited.' };
  if (/--|\/\*|\*\//.test(trimmed)) return { ok: false, error: 'SQL comments are prohibited in analytical queries.' };

  const forbiddenKeywords = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|TRUNCATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|LOAD_EXTENSION|INTO\s+OUTFILE)\b/i;
  if (forbiddenKeywords.test(trimmed)) {
    return { ok: false, error: 'Only read-only SELECT queries are permitted through Database Intelligence.' };
  }
  if (!/^SELECT\b/i.test(trimmed)) {
    return { ok: false, error: 'Query must begin with SELECT.' };
  }

  // Extract referenced tables in FROM / JOIN clauses
  const tableMatches = [...trimmed.matchAll(/\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gi)].map((m) => m[1]);
  if (tableMatches.length === 0) {
    return { ok: false, error: 'Query must explicitly reference an allowlisted table in FROM.' };
  }
  const allowSet = new Set(allowedTables);
  for (const tbl of tableMatches) {
    if (tbl.toLowerCase() === 'sqlite_master' || tbl.toLowerCase().startsWith('sqlite_')) {
      return { ok: false, error: 'Direct system catalog queries are blocked; use schema introspection API.' };
    }
    if (!allowSet.has('*') && !allowSet.has(tbl)) {
      return { ok: false, error: `Table "${tbl}" is outside Agent table scope.` };
    }
  }
  return { ok: true, tableReferenced: tableMatches[0], normalizedSql: trimmed };
}

export function seedGatewayPolicies() {
  const db = getServiceDb('audit_security');
  const now = new Date().toISOString();
  const tables = [
    'projects',
    'workflow_definitions',
    'workflow_runs',
    'workflow_checkpoints',
    'ai_models',
    'mcp_servers',
    'multimodal_results',
    'quality_evaluations',
    'copilot_conversations',
    'copilot_preferences',
    'reverse_eng_jobs',
    'lens_interactions',
    'lens_learned_profiles',
  ];
  const apis = [
    '/api/v1/multimodal/analyze',
    '/api/v1/db-intel/analyze',
    '/api/v1/quality/evaluate',
    '/api/v1/mcp/invoke',
    '/api/v1/copilot/chat',
    '/api/v1/copilot/analyze',
    '/api/v1/reverse-engineering/analyze',
    '/api/v1/reverse-engineering/reanimate',
    '/api/v1/lens/analyze',
    '/api/v1/lens/feedback',
  ];

  db.prepare(`
    INSERT OR IGNORE INTO gateway_agent_policies (
      agent_id, can_read, can_write, can_update, can_delete, can_execute,
      allowed_databases_json, allowed_tables_json, allowed_apis_json, allowed_tools_json,
      max_rpm, max_timeout_ms, max_chain_depth, violation_count, suspended, updated_by, updated_at
    ) VALUES (?, 1, 1, 1, 0, 1, ?, ?, ?, ?, 90, 20000, 6, 0, 0, 'system', ?)
  `).run(
    'agent-studio-director',
    JSON.stringify(['studio_core', 'ai_workflows']),
    JSON.stringify(tables),
    JSON.stringify(apis),
    JSON.stringify([
      'studio.list_projects',
      'studio.get_db_health',
      'studio.validate_motion_spec',
      'studio.inspect_schema',
      'studio.analyze_quality',
      're:analyze_animation',
      're:reanimate',
      'lens:analyze_scene',
      'lens:record_feedback',
    ]),
    now
  );

  // Ensure existing agent-studio-director row includes latest copilot, reverse_eng, and smart lens tables
  const dirRow = db.prepare('SELECT allowed_tables_json FROM gateway_agent_policies WHERE agent_id = ?').get('agent-studio-director') as any;
  if (dirRow) {
    const existingTables: string[] = JSON.parse(dirRow.allowed_tables_json || '[]');
    if (
      !existingTables.includes('copilot_conversations') ||
      !existingTables.includes('reverse_eng_jobs') ||
      !existingTables.includes('lens_interactions')
    ) {
      const merged = Array.from(
        new Set([
          ...existingTables,
          'copilot_conversations',
          'copilot_preferences',
          'reverse_eng_jobs',
          'lens_interactions',
          'lens_learned_profiles',
        ])
      );
      db.prepare('UPDATE gateway_agent_policies SET allowed_tables_json = ?, allowed_apis_json = ? WHERE agent_id = ?').run(
        JSON.stringify(merged),
        JSON.stringify(apis),
        'agent-studio-director'
      );
    }
  }

  db.prepare(`
    INSERT OR IGNORE INTO gateway_agent_policies (
      agent_id, can_read, can_write, can_update, can_delete, can_execute,
      allowed_databases_json, allowed_tables_json, allowed_apis_json, allowed_tools_json,
      max_rpm, max_timeout_ms, max_chain_depth, violation_count, suspended, updated_by, updated_at
    ) VALUES (?, 1, 1, 1, 0, 1, ?, ?, ?, ?, 120, 30000, 6, 0, 0, 'system', ?)
  `).run(
    'agent-studio-copilot',
    JSON.stringify(['studio_core', 'ai_workflows']),
    JSON.stringify(['copilot_conversations', 'copilot_preferences', 'projects', 'quality_evaluations']),
    JSON.stringify(['/api/v1/copilot/chat', '/api/v1/copilot/analyze', '/api/v1/copilot/feedback']),
    JSON.stringify(['copilot:plan_and_validate', 'studio.analyze_quality']),
    now
  );
}

function mapPolicyRow(row: any): AgentGatewayPolicy {
  return {
    agentId: row.agent_id,
    canRead: Boolean(row.can_read),
    canWrite: Boolean(row.can_write),
    canUpdate: Boolean(row.can_update),
    canDelete: Boolean(row.can_delete),
    canExecute: Boolean(row.can_execute),
    allowedDatabases: JSON.parse(row.allowed_databases_json || '[]'),
    allowedTables: JSON.parse(row.allowed_tables_json || '[]'),
    allowedApis: JSON.parse(row.allowed_apis_json || '[]'),
    allowedTools: JSON.parse(row.allowed_tools_json || '[]'),
    maxRpm: row.max_rpm,
    maxTimeoutMs: row.max_timeout_ms,
    maxChainDepth: row.max_chain_depth,
    violationCount: row.violation_count,
    suspended: Boolean(row.suspended),
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
}

export function getAgentGatewayPolicy(agentId: string): AgentGatewayPolicy {
  const db = getServiceDb('audit_security');
  const row = db.prepare('SELECT * FROM gateway_agent_policies WHERE agent_id = ?').get(agentId) as any;
  if (row) return mapPolicyRow(row);
  if (agentId === 'direct-operator') {
    return {
      agentId: 'direct-operator',
      canRead: true,
      canWrite: true,
      canUpdate: true,
      canDelete: false,
      canExecute: true,
      allowedDatabases: ['studio_core', 'ai_workflows', 'audit_security'],
      allowedTables: ['*'],
      allowedApis: ['*'],
      allowedTools: ['*'],
      maxRpm: 180,
      maxTimeoutMs: 30000,
      maxChainDepth: IMMUTABLE_GATEWAY_RULES.maxToolChainDepth,
      violationCount: 0,
      suspended: false,
      updatedBy: 'operator-rbac-bridge',
      updatedAt: new Date().toISOString(),
    };
  }
  // Least-privilege Read-Only fallback for newly created AI agents
  return {
    agentId,
    canRead: true,
    canWrite: false,
    canUpdate: false,
    canDelete: false,
    canExecute: true,
    allowedDatabases: ['studio_core', 'ai_workflows'],
    allowedTables: ['projects', 'workflow_definitions', 'ai_models'],
    allowedApis: ['/api/v1/multimodal/analyze', '/api/v1/db-intel/analyze', '/api/v1/quality/evaluate'],
    allowedTools: ['studio.list_projects', 'studio.get_db_health', 'studio.validate_motion_spec'],
    maxRpm: 45,
    maxTimeoutMs: 15000,
    maxChainDepth: 4,
    violationCount: 0,
    suspended: false,
    updatedBy: 'default-least-privilege',
    updatedAt: new Date().toISOString(),
  };
}

export function listAgentGatewayPolicies(): AgentGatewayPolicy[] {
  const db = getServiceDb('audit_security');
  return db.prepare('SELECT * FROM gateway_agent_policies ORDER BY agent_id ASC').all().map(mapPolicyRow);
}

export function upsertAgentGatewayPolicy(
  input: Partial<AgentGatewayPolicy> & { agentId: string },
  adminActor: string,
  actorRole: InfraRole
): { ok: true; policy: AgentGatewayPolicy } | { ok: false; error: string } {
  // Immutable Invariant: Only authenticated human admins can alter Gateway policies
  if (actorRole !== 'admin') {
    return { ok: false, error: 'Immutable Gateway rule: only human admin operators may modify Gateway policies.' };
  }
  const db = getServiceDb('audit_security');
  const prev = getAgentGatewayPolicy(input.agentId);
  const now = new Date().toISOString();
  const cleanId = input.agentId.trim().slice(0, 64);

  db.prepare(`
    INSERT INTO gateway_agent_policies (
      agent_id, can_read, can_write, can_update, can_delete, can_execute,
      allowed_databases_json, allowed_tables_json, allowed_apis_json, allowed_tools_json,
      max_rpm, max_timeout_ms, max_chain_depth, violation_count, suspended, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(agent_id) DO UPDATE SET
      can_read = excluded.can_read,
      can_write = excluded.can_write,
      can_update = excluded.can_update,
      can_delete = excluded.can_delete,
      can_execute = excluded.can_execute,
      allowed_databases_json = excluded.allowed_databases_json,
      allowed_tables_json = excluded.allowed_tables_json,
      allowed_apis_json = excluded.allowed_apis_json,
      allowed_tools_json = excluded.allowed_tools_json,
      max_rpm = excluded.max_rpm,
      max_timeout_ms = excluded.max_timeout_ms,
      max_chain_depth = excluded.max_chain_depth,
      violation_count = excluded.violation_count,
      suspended = excluded.suspended,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    cleanId,
    (input.canRead ?? prev.canRead) ? 1 : 0,
    (input.canWrite ?? prev.canWrite) ? 1 : 0,
    (input.canUpdate ?? prev.canUpdate) ? 1 : 0,
    (input.canDelete ?? prev.canDelete) ? 1 : 0,
    (input.canExecute ?? prev.canExecute) ? 1 : 0,
    JSON.stringify(input.allowedDatabases ?? prev.allowedDatabases),
    JSON.stringify(input.allowedTables ?? prev.allowedTables),
    JSON.stringify(input.allowedApis ?? prev.allowedApis),
    JSON.stringify(input.allowedTools ?? prev.allowedTools),
    Math.max(5, Math.min(300, Number(input.maxRpm ?? prev.maxRpm))),
    Math.max(1000, Math.min(60000, Number(input.maxTimeoutMs ?? prev.maxTimeoutMs))),
    Math.max(1, Math.min(IMMUTABLE_GATEWAY_RULES.maxToolChainDepth, Number(input.maxChainDepth ?? prev.maxChainDepth))),
    input.suspended === false ? 0 : prev.violationCount,
    (input.suspended ?? prev.suspended) ? 1 : 0,
    adminActor,
    now
  );

  writeAuditLog(adminActor, actorRole, 'gateway.policy_update', cleanId, 'success', 'Gateway permissions updated by admin');
  return { ok: true, policy: getAgentGatewayPolicy(cleanId) };
}

function recordAgentViolation(agentId: string, reason: string) {
  const db = getServiceDb('audit_security');
  const policy = getAgentGatewayPolicy(agentId);
  const nextViolations = policy.violationCount + 1;
  const shouldSuspend = nextViolations >= IMMUTABLE_GATEWAY_RULES.suspiciousViolationSuspendThreshold;
  db.prepare(`
    INSERT INTO gateway_agent_policies (
      agent_id, can_read, can_write, can_update, can_delete, can_execute,
      allowed_databases_json, allowed_tables_json, allowed_apis_json, allowed_tools_json,
      max_rpm, max_timeout_ms, max_chain_depth, violation_count, suspended, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'gateway-guard', ?)
    ON CONFLICT(agent_id) DO UPDATE SET
      violation_count = excluded.violation_count,
      suspended = excluded.suspended,
      updated_by = 'gateway-guard',
      updated_at = excluded.updated_at
  `).run(
    agentId,
    policy.canRead ? 1 : 0,
    policy.canWrite ? 1 : 0,
    policy.canUpdate ? 1 : 0,
    policy.canDelete ? 1 : 0,
    policy.canExecute ? 1 : 0,
    JSON.stringify(policy.allowedDatabases),
    JSON.stringify(policy.allowedTables),
    JSON.stringify(policy.allowedApis),
    JSON.stringify(policy.allowedTools),
    policy.maxRpm,
    policy.maxTimeoutMs,
    policy.maxChainDepth,
    nextViolations,
    shouldSuspend ? 1 : 0,
    new Date().toISOString()
  );
  if (shouldSuspend) {
    emitInfraEvent('gateway.agent_suspended', { agentId, reason, violations: nextViolations });
  }
}

export function writeGatewayAuditEntry(entry: {
  agentId: string;
  requestedBy: string;
  toolOrResource: string;
  operationType: string;
  tier: GatewayOperationTier;
  databaseTarget?: string | null;
  tableTarget?: string | null;
  requestPayload?: unknown;
  responsePayload?: unknown;
  durationMs: number;
  resourceCostUnits?: number;
  approvalStatus: string;
  outcome: 'allowed' | 'pending_approval' | 'blocked' | 'error' | 'rolled_back';
  rollbackInfo?: unknown;
}) {
  const db = getServiceDb('audit_security');
  const reqText = redactSensitiveText(JSON.stringify(entry.requestPayload ?? {})).slice(0, 600);
  const resText = redactSensitiveText(JSON.stringify(entry.responsePayload ?? {})).slice(0, 800);
  db.prepare(`
    INSERT INTO gateway_audit_ledger (
      id, agent_id, requested_by, tool_or_resource, operation_type, tier,
      database_target, table_target, sanitized_request, sanitized_response,
      duration_ms, resource_cost_units, approval_status, outcome, rollback_available, rollback_info_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    entry.agentId.slice(0, 64),
    entry.requestedBy.slice(0, 64),
    entry.toolOrResource.slice(0, 140),
    entry.operationType.slice(0, 40),
    entry.tier,
    entry.databaseTarget || null,
    entry.tableTarget || null,
    reqText,
    resText,
    Math.max(0, Math.round(entry.durationMs)),
    Number(entry.resourceCostUnits ?? 1.0),
    entry.approvalStatus,
    entry.outcome,
    entry.rollbackInfo ? 1 : 0,
    entry.rollbackInfo ? JSON.stringify(entry.rollbackInfo).slice(0, 2000) : null,
    new Date().toISOString()
  );
}

export function listGatewayAuditLedger(limit = 60): GatewayAuditEntry[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare(
      `SELECT id, agent_id as agentId, requested_by as requestedBy, tool_or_resource as toolOrResource,
       operation_type as operationType, tier, database_target as databaseTarget, table_target as tableTarget,
       sanitized_request as sanitizedRequest, sanitized_response as sanitizedResponse,
       duration_ms as durationMs, resource_cost_units as resourceCostUnits,
       approval_status as approvalStatus, outcome, rollback_available as rollbackAvailable,
       created_at as createdAt
       FROM gateway_audit_ledger ORDER BY created_at DESC LIMIT ?`
    )
    .all(Math.max(1, Math.min(200, limit)))
    .map((r: any) => ({ ...r, rollbackAvailable: Boolean(r.rollbackAvailable) }));
}

export function listGatewayApprovalQueue(limit = 40): GatewayApprovalTicket[] {
  const db = getServiceDb('audit_security');
  return db
    .prepare('SELECT * FROM gateway_approval_queue ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit)))
    .map((r: any) => ({
      id: r.id,
      agentId: r.agent_id,
      requestedBy: r.requested_by,
      tier: r.tier,
      operationType: r.operation_type,
      toolOrResource: r.tool_or_resource,
      databaseTarget: r.database_target || null,
      tableTarget: r.table_target || null,
      sanitizedPayload: JSON.parse(r.sanitized_payload_json || '{}'),
      status: r.status,
      reviewedBy: r.reviewed_by || null,
      reviewNote: r.review_note || null,
      createdAt: r.created_at,
      reviewedAt: r.reviewed_at || null,
    }));
}

export async function executeThroughGateway<T>(params: {
  agentId: string;
  requestedBy: string;
  operationType: GatewayActionKind;
  tier: GatewayOperationTier;
  toolOrResource: string;
  databaseTarget?: ServiceDbKey | string;
  tableTarget?: string;
  payload?: Record<string, unknown>;
  chainDepth?: number;
  visitedTools?: string[];
  executor: () => Promise<T>;
  rollbackExecutor?: () => Promise<void>;
}): Promise<
  | { ok: true; data: T; durationMs: number }
  | { ok: false; status: number; code: string; error: string; approvalTicketId?: string }
> {
  const start = Date.now();
  const agentId = (params.agentId || 'direct-operator').trim();
  const policy = getAgentGatewayPolicy(agentId);

  // 1. Auto-suspension guard
  if (policy.suspended) {
    writeGatewayAuditEntry({
      agentId,
      requestedBy: params.requestedBy,
      toolOrResource: params.toolOrResource,
      operationType: params.operationType,
      tier: params.tier,
      databaseTarget: params.databaseTarget,
      tableTarget: params.tableTarget,
      requestPayload: params.payload,
      responsePayload: { blocked: 'Agent suspended pending admin review' },
      durationMs: Date.now() - start,
      approvalStatus: 'blocked',
      outcome: 'blocked',
    });
    return { ok: false, status: 403, code: 'agent_suspended', error: `Agent "${agentId}" is suspended by Gateway policy.` };
  }

  // 2. Prompt / Payload Injection Guard
  const serializedPayload = JSON.stringify(params.payload ?? {});
  const inj = detectPromptInjection(serializedPayload);
  if (!inj.safe) {
    recordAgentViolation(agentId, inj.reason || 'prompt_injection');
    writeGatewayAuditEntry({
      agentId,
      requestedBy: params.requestedBy,
      toolOrResource: params.toolOrResource,
      operationType: params.operationType,
      tier: params.tier,
      requestPayload: params.payload,
      responsePayload: { blocked: inj.reason },
      durationMs: Date.now() - start,
      approvalStatus: 'blocked',
      outcome: 'blocked',
    });
    return { ok: false, status: 403, code: 'injection_blocked', error: inj.reason || 'Suspicious payload rejected by Gateway.' };
  }

  // 3. Tool-Chain Depth & Cycle Prevention
  const depth = params.chainDepth ?? 0;
  if (depth > Math.min(policy.maxChainDepth, IMMUTABLE_GATEWAY_RULES.maxToolChainDepth)) {
    recordAgentViolation(agentId, 'chain_depth_exceeded');
    return { ok: false, status: 429, code: 'tool_chain_limit', error: 'Tool chain depth limit exceeded.' };
  }
  if (params.visitedTools && params.visitedTools.filter((t) => t === params.toolOrResource).length >= 2) {
    recordAgentViolation(agentId, 'recursive_tool_loop');
    return { ok: false, status: 429, code: 'tool_loop_blocked', error: 'Recursive tool invocation loop blocked by Gateway.' };
  }

  // 4. Rate Limit
  if (!checkAgentGatewayRate(agentId, policy.maxRpm)) {
    return { ok: false, status: 429, code: 'rate_limited', error: 'Agent Gateway rate limit exceeded.' };
  }

  // 5. Anti-Privilege-Escalation & Operation Permission Check
  if (
    params.toolOrResource.includes('security/bootstrap') ||
    params.toolOrResource.includes('gateway/policies') ||
    params.toolOrResource.includes('master_key')
  ) {
    recordAgentViolation(agentId, 'self_privilege_escalation_attempt');
    return { ok: false, status: 403, code: 'immutable_policy', error: 'Agents cannot access or modify Gateway policies or credentials.' };
  }

  const permOk =
    (params.operationType === 'read' && policy.canRead) ||
    (params.operationType === 'write' && policy.canWrite) ||
    (params.operationType === 'update' && policy.canUpdate) ||
    (params.operationType === 'delete' && policy.canDelete) ||
    (params.operationType === 'execute' && policy.canExecute);

  if (!permOk) {
    recordAgentViolation(agentId, `missing_${params.operationType}_permission`);
    writeGatewayAuditEntry({
      agentId,
      requestedBy: params.requestedBy,
      toolOrResource: params.toolOrResource,
      operationType: params.operationType,
      tier: params.tier,
      databaseTarget: params.databaseTarget,
      tableTarget: params.tableTarget,
      requestPayload: params.payload,
      responsePayload: { denied: `Operation "${params.operationType}" denied` },
      durationMs: Date.now() - start,
      approvalStatus: 'denied',
      outcome: 'blocked',
    });
    return { ok: false, status: 403, code: 'forbidden', error: `Agent lacks "${params.operationType}" permission.` };
  }

  if (params.databaseTarget && !policy.allowedDatabases.includes('*') && !policy.allowedDatabases.includes(params.databaseTarget)) {
    recordAgentViolation(agentId, `db_scope_violation:${params.databaseTarget}`);
    return { ok: false, status: 403, code: 'db_scope_denied', error: `Database "${params.databaseTarget}" is outside Agent scope.` };
  }

  if (params.tableTarget && !policy.allowedTables.includes('*') && !policy.allowedTables.includes(params.tableTarget)) {
    recordAgentViolation(agentId, `table_scope_violation:${params.tableTarget}`);
    return { ok: false, status: 403, code: 'table_scope_denied', error: `Table "${params.tableTarget}" is outside Agent scope.` };
  }

  // 6. Tier-3 Sensitive Operation Approval Gate
  if (params.tier === 'tier3_sensitive' && IMMUTABLE_GATEWAY_RULES.requireAdminApprovalForTier3) {
    const ticketId = crypto.randomUUID();
    const db = getServiceDb('audit_security');
    const sanitized = redactSensitiveText(serializedPayload);
    db.prepare(`
      INSERT INTO gateway_approval_queue (
        id, agent_id, requested_by, tier, operation_type, tool_or_resource,
        database_target, table_target, sanitized_payload_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?)
    `).run(
      ticketId,
      agentId,
      params.requestedBy,
      params.tier,
      params.operationType,
      params.toolOrResource,
      params.databaseTarget || null,
      params.tableTarget || null,
      sanitized,
      new Date().toISOString()
    );
    writeGatewayAuditEntry({
      agentId,
      requestedBy: params.requestedBy,
      toolOrResource: params.toolOrResource,
      operationType: params.operationType,
      tier: params.tier,
      databaseTarget: params.databaseTarget,
      tableTarget: params.tableTarget,
      requestPayload: params.payload,
      responsePayload: { approvalTicketId: ticketId },
      durationMs: Date.now() - start,
      approvalStatus: 'pending_approval',
      outcome: 'pending_approval',
    });
    emitInfraEvent('gateway.tier3_pending', { ticketId, agentId, toolOrResource: params.toolOrResource });
    return {
      ok: false,
      status: 202,
      code: 'tier3_approval_required',
      error: `Tier-3 operation queued for Admin approval (${ticketId.slice(0, 8)}).`,
      approvalTicketId: ticketId,
    };
  }

  // 7. Execute guarded operation
  try {
    const data = await params.executor();
    const durationMs = Date.now() - start;
    writeGatewayAuditEntry({
      agentId,
      requestedBy: params.requestedBy,
      toolOrResource: params.toolOrResource,
      operationType: params.operationType,
      tier: params.tier,
      databaseTarget: params.databaseTarget,
      tableTarget: params.tableTarget,
      requestPayload: params.payload,
      responsePayload: data,
      durationMs,
      resourceCostUnits: params.tier === 'tier2_write' ? 2.0 : 1.0,
      approvalStatus: 'auto_approved',
      outcome: 'allowed',
      rollbackInfo: params.rollbackExecutor ? { reversible: true } : undefined,
    });
    return { ok: true, data, durationMs };
  } catch (err: any) {
    if (params.rollbackExecutor) {
      await params.rollbackExecutor().catch(() => {});
    }
    const durationMs = Date.now() - start;
    const msg = redactSensitiveText(String(err?.message || 'Gateway execution error'));
    writeGatewayAuditEntry({
      agentId,
      requestedBy: params.requestedBy,
      toolOrResource: params.toolOrResource,
      operationType: params.operationType,
      tier: params.tier,
      databaseTarget: params.databaseTarget,
      tableTarget: params.tableTarget,
      requestPayload: params.payload,
      responsePayload: { error: msg },
      durationMs,
      approvalStatus: 'failed',
      outcome: 'error',
    });
    return { ok: false, status: 400, code: 'gateway_exec_error', error: msg };
  }
}

export function resolveGatewayApprovalTicket(params: {
  ticketId: string;
  approved: boolean;
  adminActor: string;
  actorRole: InfraRole;
  note?: string;
}): { ok: true; ticket: GatewayApprovalTicket } | { ok: false; error: string } {
  if (params.actorRole !== 'admin') {
    return { ok: false, error: 'Only Admin operators can approve or reject Tier-3 Gateway tickets.' };
  }
  const db = getServiceDb('audit_security');
  const row = db.prepare('SELECT * FROM gateway_approval_queue WHERE id = ?').get(params.ticketId) as any;
  if (!row) return { ok: false, error: 'Approval ticket not found.' };
  if (row.status !== 'pending_approval') {
    return { ok: false, error: `Ticket already resolved (${row.status}).` };
  }
  const nextStatus = params.approved ? 'approved' : 'rejected';
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE gateway_approval_queue SET status = ?, reviewed_by = ?, review_note = ?, reviewed_at = ? WHERE id = ?'
  ).run(nextStatus, params.adminActor, (params.note || '').slice(0, 300), now, params.ticketId);

  writeGatewayAuditEntry({
    agentId: row.agent_id,
    requestedBy: params.adminActor,
    toolOrResource: row.tool_or_resource,
    operationType: row.operation_type,
    tier: row.tier,
    databaseTarget: row.database_target,
    tableTarget: row.table_target,
    requestPayload: { ticketId: params.ticketId },
    responsePayload: { status: nextStatus, note: params.note || '' },
    durationMs: 1,
    approvalStatus: nextStatus,
    outcome: params.approved ? 'allowed' : 'blocked',
  });
  emitInfraEvent('gateway.tier3_resolved', { ticketId: params.ticketId, status: nextStatus });
  return {
    ok: true,
    ticket: listGatewayApprovalQueue(100).find((t) => t.id === params.ticketId)!,
  };
}
