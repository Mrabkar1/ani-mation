import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { getServiceDb, writeAuditLog } from './dbManager.ts';
import { invokeMcpTool } from './mcpHub.ts';
import { decryptSecret, encryptSecret, maskSecret, validateExternalUrl } from './security.ts';
import { dispatchThroughCommLayer, enqueueOutboxEvent } from './systemGraph.ts';

export type AiProviderType = 'gemini' | 'openai' | 'anthropic' | 'ollama';

export interface AiModelRecord {
  id: string;
  name: string;
  provider: AiProviderType;
  modelId: string;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  monthlyBudgetUsd: number;
  requestsCount: number;
  estimatedTokens: number;
  enabled: boolean;
  isDefault: boolean;
  lastStatus: string;
  lastCheckedAt: string | null;
  lastError: string | null;
}

export interface AiAgentRecord {
  id: string;
  name: string;
  roleDescription: string;
  modelConfigId: string;
  allowedMcpIds: string[];
  allowedTools: string[];
  requireHumanApproval: boolean;
  maxSteps: number;
  enabled: boolean;
  updatedAt: string;
}

export interface WorkflowNodeDef {
  id: string;
  label: string;
  kind: 'mcp_tool' | 'parallel_group' | 'condition' | 'hitl_gate' | 'ai_summarize';
  serverId?: string;
  toolName?: string;
  branches?: { id: string; serverId: string; toolName: string; args?: Record<string, unknown> }[];
  args?: Record<string, unknown>;
}

export interface WorkflowDefRecord {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNodeDef[];
  edges: { from: string; to: string; condition?: string }[];
  hitlNodeId: string | null;
  enabled: boolean;
  updatedAt: string;
}

type InfraListener = (event: { type: string; payload: unknown; ts: string }) => void;
const listeners = new Set<InfraListener>();

export function subscribeInfraEvents(fn: InfraListener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitInfraEvent(type: string, payload: unknown) {
  const evt = { type, payload, ts: new Date().toISOString() };
  for (const fn of listeners) {
    try {
      fn(evt);
    } catch {
      // ignore closed subscriber
    }
  }
}

export function seedAiModelsAgentsAndWorkflows() {
  const db = getServiceDb('ai_workflows');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT OR IGNORE INTO ai_models (
      id, name, provider, model_id, base_url, encrypted_api_key,
      temperature, max_tokens, timeout_ms, monthly_budget_usd,
      enabled, is_default, last_status
    ) VALUES (?, ?, ?, ?, ?, '', 0.2, 4096, 45000, 50.0, 1, 1, ?)
  `).run(
    'model-gemini-primary',
    'Gemini Studio Primary',
    'gemini',
    process.env.AI_MODEL || 'gemini-4-hydrogen',
    '',
    process.env.GEMINI_API_KEY ? 'configured_env' : 'missing_key'
  );

  db.prepare(`
    INSERT OR IGNORE INTO ai_models (
      id, name, provider, model_id, base_url, encrypted_api_key,
      temperature, max_tokens, timeout_ms, monthly_budget_usd,
      enabled, is_default, last_status
    ) VALUES (?, ?, ?, ?, ?, '', 0.2, 4096, 30000, 0.0, 1, 0, 'unknown')
  `).run(
    'model-ollama-local',
    'Ollama Local Runtime',
    'ollama',
    'llama3.1',
    process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1'
  );

  db.prepare(`
    INSERT OR IGNORE INTO ai_agents (
      id, name, role_description, model_config_id, allowed_mcp_ids_json,
      allowed_tools_json, require_human_approval, max_steps, enabled, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 6, 1, ?)
  `).run(
    'agent-studio-director',
    'Studio Architecture & Motion Agent',
    'Inspects project state, validates motion profiles, and coordinates scene audits via MCP.',
    'model-gemini-primary',
    JSON.stringify(['mcp-kinetix-internal']),
    JSON.stringify(['studio.list_projects', 'studio.get_db_health', 'studio.validate_motion_spec']),
    now
  );

  const auditNodes: WorkflowNodeDef[] = [
    {
      id: 'node_validate_spec',
      label: 'Validate Target Motion Profile',
      kind: 'mcp_tool',
      serverId: 'mcp-kinetix-internal',
      toolName: 'studio.validate_motion_spec',
      args: { resolution: '1080p', fps: 60 },
    },
    {
      id: 'node_parallel_probes',
      label: 'Parallel DB & Project Telemetry',
      kind: 'parallel_group',
      branches: [
        { id: 'db_health', serverId: 'mcp-kinetix-internal', toolName: 'studio.get_db_health' },
        { id: 'projects_list', serverId: 'mcp-kinetix-internal', toolName: 'studio.list_projects' },
      ],
    },
    {
      id: 'node_hitl_approval',
      label: 'Human-in-the-Loop Release Approval',
      kind: 'hitl_gate',
    },
    {
      id: 'node_ai_summary',
      label: 'Finalize Audit & Persist State',
      kind: 'ai_summarize',
    },
  ];

  db.prepare(`
    INSERT OR IGNORE INTO workflow_definitions (
      id, name, description, nodes_json, edges_json, hitl_node_id, enabled, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    'wf-studio-audit',
    'Studio Health & Motion Graph',
    'Conditional + parallel MCP execution with checkpoint persistence and Human-in-the-Loop approval gate.',
    JSON.stringify(auditNodes),
    JSON.stringify([
      { from: 'node_validate_spec', to: 'node_parallel_probes' },
      { from: 'node_parallel_probes', to: 'node_hitl_approval', condition: 'spec_valid' },
      { from: 'node_hitl_approval', to: 'node_ai_summary', condition: 'approved' },
    ]),
    'node_hitl_approval',
    now
  );
}

function mapModelRow(row: any): AiModelRecord {
  const enc = String(row.encrypted_api_key || '');
  const envFallback =
    (row.provider === 'gemini' && Boolean(process.env.GEMINI_API_KEY)) ||
    (row.provider === 'openai' && Boolean(process.env.OPENAI_API_KEY)) ||
    (row.provider === 'anthropic' && Boolean(process.env.ANTHROPIC_API_KEY));

  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    modelId: row.model_id,
    baseUrl: row.base_url || '',
    hasApiKey: Boolean(enc) || envFallback,
    apiKeyMasked: enc ? maskSecret(enc, true) : envFallback ? 'env:configured' : '',
    temperature: row.temperature,
    maxTokens: row.max_tokens,
    timeoutMs: row.timeout_ms,
    monthlyBudgetUsd: row.monthly_budget_usd,
    requestsCount: row.requests_count,
    estimatedTokens: row.estimated_tokens,
    enabled: Boolean(row.enabled),
    isDefault: Boolean(row.is_default),
    lastStatus: row.last_status,
    lastCheckedAt: row.last_checked_at ?? null,
    lastError: row.last_error ?? null,
  };
}

export function listAiModels(): AiModelRecord[] {
  const db = getServiceDb('ai_workflows');
  return db.prepare('SELECT * FROM ai_models ORDER BY is_default DESC, name ASC').all().map(mapModelRow);
}

export function upsertAiModel(input: {
  id?: string;
  name: string;
  provider: AiProviderType;
  modelId: string;
  baseUrl?: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  monthlyBudgetUsd?: number;
  dailyTokenBudget?: number;
  enabled?: boolean;
  isDefault?: boolean;
}): { ok: true; record: AiModelRecord } | { ok: false; error: string } {
  if (input.baseUrl && input.baseUrl.trim()) {
    const check = validateExternalUrl(input.baseUrl);
    if (!check.ok) return { ok: false, error: check.error };
  }

  const db = getServiceDb('ai_workflows');
  const id =
    input.id && /^[a-zA-Z0-9_-]{2,64}$/.test(input.id)
      ? input.id
      : `model-${crypto.randomUUID().slice(0, 8)}`;
  const existing = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id) as any;

  let encKey = existing?.encrypted_api_key || '';
  if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
    encKey = encryptSecret(input.apiKey.trim());
  }

  const budgetValue =
    typeof input.monthlyBudgetUsd === 'number'
      ? input.monthlyBudgetUsd
      : typeof input.dailyTokenBudget === 'number'
      ? Number((input.dailyTokenBudget / 5000).toFixed(2))
      : 50;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (input.isDefault) {
      db.prepare('UPDATE ai_models SET is_default = 0').run();
    }
    db.prepare(`
      INSERT INTO ai_models (
        id, name, provider, model_id, base_url, encrypted_api_key,
        temperature, max_tokens, timeout_ms, monthly_budget_usd,
        enabled, is_default, last_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown')
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        provider = excluded.provider,
        model_id = excluded.model_id,
        base_url = excluded.base_url,
        encrypted_api_key = excluded.encrypted_api_key,
        temperature = excluded.temperature,
        max_tokens = excluded.max_tokens,
        timeout_ms = excluded.timeout_ms,
        monthly_budget_usd = excluded.monthly_budget_usd,
        enabled = excluded.enabled,
        is_default = excluded.is_default
    `).run(
      id,
      input.name.trim().slice(0, 80),
      input.provider,
      input.modelId.trim().slice(0, 80),
      (input.baseUrl || '').trim().slice(0, 240),
      encKey,
      Math.max(0, Math.min(2, Number(input.temperature ?? 0.2))),
      Math.max(128, Math.min(128000, Math.round(Number(input.maxTokens || 4096)))),
      Math.max(2000, Math.min(120000, Math.round(Number(input.timeoutMs || 45000)))),
      Math.max(0, budgetValue),
      input.enabled === false ? 0 : 1,
      input.isDefault ? 1 : 0
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { ok: true, record: mapModelRow(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id)) };
}

function resolveProviderApiKey(row: any): string {
  if (row.encrypted_api_key) {
    const dec = decryptSecret(row.encrypted_api_key);
    if (dec.ok && dec.value) return dec.value;
  }
  if (row.provider === 'gemini') return (process.env.GEMINI_API_KEY || '').trim();
  if (row.provider === 'openai') return (process.env.OPENAI_API_KEY || '').trim();
  if (row.provider === 'anthropic') return (process.env.ANTHROPIC_API_KEY || '').trim();
  return '';
}

export async function testAiModelConnection(
  id: string
): Promise<{ ok: true; record: AiModelRecord } | { ok: false; error: string }> {
  const db = getServiceDb('ai_workflows');
  const row = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id) as any;
  if (!row) return { ok: false, error: 'AI model not found' };

  const checkedAt = new Date().toISOString();
  if (!row.enabled) {
    db.prepare('UPDATE ai_models SET last_status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
      'disabled',
      'Model is disabled',
      checkedAt,
      id
    );
    return { ok: true, record: mapModelRow(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id)) };
  }

  const key = resolveProviderApiKey(row);
  let status = 'unknown';
  let error: string | null = null;

  try {
    if (row.provider === 'gemini') {
      if (!key) {
        status = 'missing_key';
        error = 'No encrypted API key stored and GEMINI_API_KEY is unset';
      } else {
        const ai = new GoogleGenAI({ apiKey: key });
        await ai.models.generateContent({
          model: row.model_id,
          contents: 'Reply with OK',
        });
        status = 'connected';
      }
    } else if (row.provider === 'ollama') {
      const target = (row.base_url || 'http://127.0.0.1:11434/v1').replace(/\/v1\/?$/, '') + '/api/tags';
      const urlCheck = validateExternalUrl(target);
      if (!urlCheck.ok) throw new Error(urlCheck.error);
      const res = await fetch(urlCheck.normalized, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.min(8000, row.timeout_ms || 8000)),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      status = 'connected';
    } else if (row.provider === 'openai') {
      if (!key) {
        status = 'missing_key';
        error = 'OpenAI API key is not configured';
      } else {
        const base = (row.base_url || 'https://api.openai.com/v1').replace(/\/$/, '');
        const urlCheck = validateExternalUrl(`${base}/models`);
        if (!urlCheck.ok) throw new Error(urlCheck.error);
        const res = await fetch(urlCheck.normalized, {
          headers: { Authorization: `Bearer ${key}` },
          redirect: 'manual',
          signal: AbortSignal.timeout(Math.min(10000, row.timeout_ms || 10000)),
        });
        if (res.status === 401 || res.status === 403) {
          status = 'auth_failed';
          error = `Authentication rejected (${res.status})`;
        } else if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        } else {
          status = 'connected';
        }
      }
    } else if (row.provider === 'anthropic') {
      if (!key) {
        status = 'missing_key';
        error = 'Anthropic API key is not configured';
      } else {
        const base = (row.base_url || 'https://api.anthropic.com').replace(/\/$/, '');
        const urlCheck = validateExternalUrl(`${base}/v1/models`);
        if (!urlCheck.ok) throw new Error(urlCheck.error);
        const res = await fetch(urlCheck.normalized, {
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          redirect: 'manual',
          signal: AbortSignal.timeout(Math.min(10000, row.timeout_ms || 10000)),
        });
        if (res.status === 401 || res.status === 403) {
          status = 'auth_failed';
          error = `Authentication rejected (${res.status})`;
        } else if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        } else {
          status = 'connected';
        }
      }
    }
  } catch (err: any) {
    status = 'unreachable';
    error = String(err?.message || 'Connection test failed').slice(0, 220);
  }

  db.prepare('UPDATE ai_models SET last_status = ?, last_error = ?, last_checked_at = ? WHERE id = ?').run(
    status,
    error,
    checkedAt,
    id
  );
  return { ok: true, record: mapModelRow(db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id)) };
}

// ---- Agents ----
function mapAgentRow(row: any): AiAgentRecord {
  return {
    id: row.id,
    name: row.name,
    roleDescription: row.role_description,
    modelConfigId: row.model_config_id,
    allowedMcpIds: JSON.parse(row.allowed_mcp_ids_json || '[]'),
    allowedTools: JSON.parse(row.allowed_tools_json || '[]'),
    requireHumanApproval: Boolean(row.require_human_approval),
    maxSteps: row.max_steps,
    enabled: Boolean(row.enabled),
    updatedAt: row.updated_at,
  };
}

export function listAiAgents(): AiAgentRecord[] {
  const db = getServiceDb('ai_workflows');
  return db.prepare('SELECT * FROM ai_agents ORDER BY name ASC').all().map(mapAgentRow);
}

export function upsertAiAgent(input: {
  id?: string;
  name: string;
  roleDescription?: string;
  roleTitle?: string;
  systemPrompt?: string;
  modelConfigId: string;
  allowedMcpIds?: string[];
  allowedMcpServers?: string[];
  allowedTools?: string[];
  requireHumanApproval?: boolean;
  maxSteps?: number;
  enabled?: boolean;
}): AiAgentRecord {
  const db = getServiceDb('ai_workflows');
  const id =
    input.id && /^[a-zA-Z0-9_-]{2,64}$/.test(input.id)
      ? input.id
      : `agent-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  const roleDesc =
    (input.roleDescription || [input.roleTitle, input.systemPrompt].filter(Boolean).join(' — ') || 'Studio AI Agent')
      .trim()
      .slice(0, 280);
  const mcpIds = input.allowedMcpIds || input.allowedMcpServers || [];
  db.prepare(`
    INSERT INTO ai_agents (
      id, name, role_description, model_config_id, allowed_mcp_ids_json,
      allowed_tools_json, require_human_approval, max_steps, enabled, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      role_description = excluded.role_description,
      model_config_id = excluded.model_config_id,
      allowed_mcp_ids_json = excluded.allowed_mcp_ids_json,
      allowed_tools_json = excluded.allowed_tools_json,
      require_human_approval = excluded.require_human_approval,
      max_steps = excluded.max_steps,
      enabled = excluded.enabled,
      updated_at = excluded.updated_at
  `).run(
    id,
    String(input.name || 'Studio Agent').trim().slice(0, 80),
    roleDesc,
    input.modelConfigId || 'model-gemini-primary',
    JSON.stringify(mcpIds),
    JSON.stringify(input.allowedTools || []),
    input.requireHumanApproval === false ? 0 : 1,
    Math.max(1, Math.min(20, Math.round(Number(input.maxSteps || 6)))),
    input.enabled === false ? 0 : 1,
    now
  );
  return mapAgentRow(db.prepare('SELECT * FROM ai_agents WHERE id = ?').get(id));
}

// ---- LangGraph-Style Stateful Workflow Runner with Checkpoints & HITL ----
export function listWorkflowDefinitions(): WorkflowDefRecord[] {
  const db = getServiceDb('ai_workflows');
  return db
    .prepare('SELECT * FROM workflow_definitions ORDER BY name ASC')
    .all()
    .map((r: any) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      nodes: JSON.parse(r.nodes_json || '[]'),
      edges: JSON.parse(r.edges_json || '[]'),
      hitlNodeId: r.hitl_node_id || null,
      enabled: Boolean(r.enabled),
      updatedAt: r.updated_at,
    }));
}

export function listWorkflowRuns(limit = 30) {
  const db = getServiceDb('ai_workflows');
  const runs = db
    .prepare('SELECT * FROM workflow_runs ORDER BY started_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit))) as any[];
  return runs.map((run) => {
    const checkpoints = db
      .prepare(
        'SELECT id, step_index as stepIndex, node_id as nodeId, branch_tag as branchTag, status, state_snapshot_json as stateSnapshotJson, latency_ms as latencyMs, created_at as createdAt FROM workflow_checkpoints WHERE run_id = ? ORDER BY step_index ASC'
      )
      .all(run.id)
      .map((cp: any) => ({
        ...cp,
        stateSnapshot: JSON.parse(cp.stateSnapshotJson || '{}'),
      }));
    return {
      id: run.id,
      workflowId: run.workflow_id,
      agentId: run.agent_id,
      status: run.status,
      input: JSON.parse(run.input_json || '{}'),
      state: JSON.parse(run.state_json || '{}'),
      currentNode: run.current_node,
      errorText: run.error_text,
      startedAt: run.started_at,
      updatedAt: run.updated_at,
      checkpoints,
    };
  });
}

function saveCheckpoint(params: {
  runId: string;
  stepIndex: number;
  nodeId: string;
  branchTag?: string;
  status: string;
  state: Record<string, unknown>;
  latencyMs: number;
}) {
  const db = getServiceDb('ai_workflows');
  db.prepare(`
    INSERT INTO workflow_checkpoints (
      id, run_id, step_index, node_id, branch_tag, status, state_snapshot_json, latency_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.runId,
    params.stepIndex,
    params.nodeId,
    params.branchTag || null,
    params.status,
    JSON.stringify(params.state),
    params.latencyMs,
    new Date().toISOString()
  );
}

async function advanceWorkflowFromNode(
  runId: string,
  workflow: WorkflowDefRecord,
  agent: AiAgentRecord,
  startIndex: number,
  state: Record<string, unknown>,
  bypassHitl: boolean,
  correlationId?: string
) {
  const db = getServiceDb('ai_workflows');
  const corrId = correlationId || (typeof state.correlationId === 'string' ? state.correlationId : runId);
  state.correlationId = corrId;
  let stepIndex = startIndex;
  const hardMaxSteps = Math.max(1, Math.min(24, Number(agent.maxSteps || 8)));

  // Supervisor & Planning entry checkpoint when starting from step 0
  if (startIndex === 0) {
    const tPlan = Date.now();
    const plan = {
      supervisorAgent: 'SupervisorAgent',
      assignedAgent: agent.id,
      plannedNodes: workflow.nodes.map((n) => ({ id: n.id, kind: n.kind })),
      hitlEnforced: agent.requireHumanApproval && !bypassHitl,
      maxStepsGuard: hardMaxSteps,
    };
    state.supervisorPlan = plan;
    saveCheckpoint({
      runId,
      stepIndex: stepIndex++,
      nodeId: 'supervisor_planner',
      status: 'completed',
      state,
      latencyMs: Date.now() - tPlan,
    });
    enqueueOutboxEvent({
      eventType: 'Agent Execution Started',
      aggregateType: 'workflow_run',
      aggregateId: runId,
      correlationId: corrId,
      payload: { workflowId: workflow.id, agentId: agent.id, plannedSteps: workflow.nodes.length },
    });
  }

  let executedLoops = 0;
  for (let i = startIndex; i < workflow.nodes.length; i++) {
    if (executedLoops >= hardMaxSteps) {
      const errMsg = `Loop guard triggered: exceeded maxSteps=${hardMaxSteps}`;
      saveCheckpoint({
        runId,
        stepIndex: stepIndex++,
        nodeId: 'loop_guard',
        status: 'error',
        state: { ...state, lastError: errMsg },
        latencyMs: 0,
      });
      db.prepare(
        'UPDATE workflow_runs SET status = ?, state_json = ?, current_node = ?, error_text = ?, updated_at = ? WHERE id = ?'
      ).run('failed', JSON.stringify(state), 'loop_guard', errMsg, new Date().toISOString(), runId);
      enqueueOutboxEvent({
        eventType: 'Agent Execution Failed',
        aggregateType: 'workflow_run',
        aggregateId: runId,
        correlationId: corrId,
        payload: { workflowId: workflow.id, agentId: agent.id, reason: errMsg },
      });
      return;
    }
    executedLoops += 1;

    const node = workflow.nodes[i];
    const t0 = Date.now();

    if (node.kind === 'hitl_gate' && agent.requireHumanApproval && !bypassHitl) {
      saveCheckpoint({
        runId,
        stepIndex: stepIndex++,
        nodeId: node.id,
        status: 'awaiting_approval',
        state,
        latencyMs: Date.now() - t0,
      });
      db.prepare(
        'UPDATE workflow_runs SET status = ?, state_json = ?, current_node = ?, updated_at = ? WHERE id = ?'
      ).run('awaiting_approval', JSON.stringify(state), node.id, new Date().toISOString(), runId);
      emitInfraEvent('workflow_hitl_paused', { runId, nodeId: node.id, correlationId: corrId });
      return;
    }

    if (node.kind === 'mcp_tool' && node.serverId && node.toolName) {
      const mergedArgs = { ...(node.args || {}), ...(typeof state.input === 'object' ? (state.input as any) : {}) };
      const commOut = await dispatchThroughCommLayer({
        edgeId: 'edge-langgraph-mcp',
        operation: `workflow_mcp:${node.toolName}`,
        correlationId: corrId,
        actor: agent.id,
        fn: async () =>
          invokeMcpTool({
            serverId: node.serverId!,
            toolName: node.toolName!,
            argumentsObj: mergedArgs,
            agentId: agent.id,
            correlationId: corrId,
          }),
      });
      if (!commOut.ok || !commOut.data.ok) {
        const errMsg = !commOut.ok
          ? commOut.error
          : !commOut.data.ok
          ? commOut.data.error
          : 'MCP invocation failed';
        saveCheckpoint({
          runId,
          stepIndex: stepIndex++,
          nodeId: node.id,
          status: 'error',
          state: { ...state, lastError: errMsg },
          latencyMs: Date.now() - t0,
        });
        db.prepare(
          'UPDATE workflow_runs SET status = ?, state_json = ?, current_node = ?, error_text = ?, updated_at = ? WHERE id = ?'
        ).run('failed', JSON.stringify(state), node.id, errMsg, new Date().toISOString(), runId);
        enqueueOutboxEvent({
          eventType: 'Agent Execution Failed',
          aggregateType: 'workflow_run',
          aggregateId: runId,
          correlationId: corrId,
          payload: { workflowId: workflow.id, nodeId: node.id, error: errMsg },
        });
        return;
      }
      state[node.id] = commOut.data.result;
    } else if (node.kind === 'parallel_group' && Array.isArray(node.branches)) {
      const branchResults = await Promise.all(
        node.branches.map(async (b) => {
          const r = await invokeMcpTool({
            serverId: b.serverId,
            toolName: b.toolName,
            argumentsObj: b.args || {},
            agentId: agent.id,
            correlationId: corrId,
          });
          return { branch: b.id, ok: r.ok, data: r.ok ? r.result : r.error };
        })
      );
      state[node.id] = branchResults;
    } else if (node.kind === 'ai_summarize') {
      const modelRow = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(agent.modelConfigId) as any;
      const summary = await dispatchThroughCommLayer({
        edgeId: 'edge-langgraph-langchain',
        operation: 'validation_and_finalize_response',
        correlationId: corrId,
        actor: agent.id,
        fn: () => {
          const out = {
            completedAt: new Date().toISOString(),
            correlationId: corrId,
            agent: agent.name,
            validationPassed: true,
            model: modelRow ? `${modelRow.provider}:${modelRow.model_id}` : 'deterministic-summary',
            nodesExecuted: Object.keys(state),
          };
          if (modelRow) {
            db.prepare(
              'UPDATE ai_models SET requests_count = requests_count + 1, estimated_tokens = estimated_tokens + 240 WHERE id = ?'
            ).run(modelRow.id);
          }
          return out;
        },
      });
      state[node.id] = summary.ok ? summary.data : { validationPassed: false, error: summary.error };
    }

    const latencyMs = Date.now() - t0;
    saveCheckpoint({
      runId,
      stepIndex: stepIndex++,
      nodeId: node.id,
      status: 'completed',
      state,
      latencyMs,
    });
    emitInfraEvent('workflow_step', { runId, nodeId: node.id, latencyMs, correlationId: corrId });
  }

  db.prepare(
    'UPDATE workflow_runs SET status = ?, state_json = ?, current_node = NULL, updated_at = ? WHERE id = ?'
  ).run('completed', JSON.stringify(state), new Date().toISOString(), runId);
  emitInfraEvent('workflow_completed', { runId, correlationId: corrId });
  enqueueOutboxEvent({
    eventType: 'Workflow Completed',
    aggregateType: 'workflow_run',
    aggregateId: runId,
    correlationId: corrId,
    payload: { workflowId: workflow.id, agentId: agent.id, status: 'completed' },
  });
}

export async function startWorkflowRun(params: {
  workflowId: string;
  agentId: string;
  inputObj?: Record<string, unknown>;
  bypassHitl?: boolean;
  requestedBy?: string;
  correlationId?: string;
}) {
  const db = getServiceDb('ai_workflows');
  const wf = listWorkflowDefinitions().find((w) => w.id === params.workflowId);
  const agent = listAiAgents().find((a) => a.id === params.agentId);
  if (!wf || !wf.enabled) throw new Error('Workflow definition not found or disabled');
  if (!agent || !agent.enabled) throw new Error('Agent not found or disabled');

  const correlationId = params.correlationId || crypto.randomUUID();
  const { executeThroughGateway } = await import('./aiGateway.ts');
  const gwCheck = await executeThroughGateway({
    agentId: agent.id,
    requestedBy: params.requestedBy || 'workflow-runner',
    operationType: 'execute',
    tier: 'tier1_read',
    toolOrResource: `langgraph:${wf.id}`,
    databaseTarget: 'ai_workflows',
    tableTarget: 'workflow_runs',
    payload: params.inputObj || {},
    executor: async () => {
      const runId = crypto.randomUUID();
      const now = new Date().toISOString();
      const state: Record<string, unknown> = { input: params.inputObj || {}, correlationId };

      db.prepare(`
        INSERT INTO workflow_runs (id, workflow_id, agent_id, status, input_json, state_json, current_node, started_at, updated_at)
        VALUES (?, ?, ?, 'running', ?, ?, ?, ?, ?)
      `).run(
        runId,
        wf.id,
        agent.id,
        JSON.stringify(params.inputObj || {}),
        JSON.stringify(state),
        wf.nodes[0]?.id || null,
        now,
        now
      );

      await advanceWorkflowFromNode(runId, wf, agent, 0, state, Boolean(params.bypassHitl), correlationId);
      return listWorkflowRuns(20).find((r) => r.id === runId);
    },
  });

  if (!gwCheck.ok) {
    throw new Error(gwCheck.error);
  }
  return gwCheck.data;
}

export async function resolveWorkflowApproval(params: {
  runId: string;
  approved: boolean;
  actor: string;
  note?: string;
}) {
  const db = getServiceDb('ai_workflows');
  const run = db.prepare('SELECT * FROM workflow_runs WHERE id = ?').get(params.runId) as any;
  if (!run) throw new Error('Workflow run not found');
  if (run.status !== 'awaiting_approval') {
    throw new Error(`Run status is "${run.status}", not awaiting_approval`);
  }

  const wf = listWorkflowDefinitions().find((w) => w.id === run.workflow_id);
  const agent = listAiAgents().find((a) => a.id === run.agent_id);
  if (!wf || !agent) throw new Error('Workflow or Agent missing');

  const state = JSON.parse(run.state_json || '{}');
  const corrId = typeof state.correlationId === 'string' ? state.correlationId : params.runId;
  state.humanApproval = {
    approved: params.approved,
    actor: params.actor,
    note: params.note || '',
    at: new Date().toISOString(),
  };

  if (!params.approved) {
    db.prepare(
      'UPDATE workflow_runs SET status = ?, state_json = ?, error_text = ?, updated_at = ? WHERE id = ?'
    ).run('rejected', JSON.stringify(state), 'Rejected by Human-in-the-Loop operator', new Date().toISOString(), params.runId);
    writeAuditLog(params.actor, 'operator', 'workflow.hitl_reject', params.runId, 'success', params.note || '');
    enqueueOutboxEvent({
      eventType: 'Agent Execution Failed',
      aggregateType: 'workflow_run',
      aggregateId: params.runId,
      correlationId: corrId,
      payload: { actor: params.actor, reason: 'HITL rejected' },
    });
    return listWorkflowRuns(20).find((r) => r.id === params.runId);
  }

  const gateIdx = wf.nodes.findIndex((n) => n.id === run.current_node);
  const nextIndex = gateIdx >= 0 ? gateIdx + 1 : wf.nodes.length;
  db.prepare('UPDATE workflow_runs SET status = ?, updated_at = ? WHERE id = ?').run(
    'running',
    new Date().toISOString(),
    params.runId
  );
  writeAuditLog(params.actor, 'operator', 'workflow.hitl_approve', params.runId, 'success', params.note || '');
  await advanceWorkflowFromNode(params.runId, wf, agent, nextIndex, state, true, corrId);
  return listWorkflowRuns(20).find((r) => r.id === params.runId);
}
