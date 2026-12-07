import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Database,
  Plug,
  Cpu,
  Bot,
  GitMerge,
  Globe,
  Network,
  ClipboardCheck,
  ShieldCheck,
  Gauge,
  RefreshCw,
  Play,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Lock,
  LogOut,
  Trash2,
  HardDriveDownload,
  RotateCcw,
  Wrench,
  FileJson,
  Activity,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

type ControlModuleId =
  | 'databases'
  | 'mcp'
  | 'models'
  | 'agents'
  | 'workflows'
  | 'apis'
  | 'connections'
  | 'logs-qa'
  | 'security'
  | 'performance';

interface SecurityStatus {
  authenticated: boolean;
  principal: { sub: string; role: string } | null;
  needsBootstrap: boolean;
  envPasscodeSet: boolean;
  encryptionMode: string;
  environment: string;
  rbacPolicies: { role: string; permissions: string[] }[];
}

interface DbConnectionItem {
  id: string;
  name: string;
  serviceDomain: string;
  engine: 'postgresql' | 'mysql' | 'sqlite' | 'redis';
  host: string;
  port: number;
  databaseName: string;
  username: string;
  hasPassword: boolean;
  passwordMasked: string;
  poolSize: number;
  timeoutMs: number;
  sslEnabled: boolean;
  leastPrivilegeRole: 'read_only' | 'read_write' | 'service_owner';
  enabled: boolean;
  isBuiltin: boolean;
  lastStatus: string;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
}

interface BackupArtifact {
  fileName: string;
  serviceDb: 'studio_core' | 'ai_workflows' | 'audit_security';
  sizeBytes: number;
  createdAt: string;
}

interface McpServerItem {
  id: string;
  name: string;
  transport: 'internal_rpc' | 'sse' | 'streamable_http' | 'stdio';
  endpoint: string;
  authMode: 'none' | 'bearer' | 'api_key';
  hasToken: boolean;
  tokenMasked: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimitPerMin: number;
  enabled: boolean;
  isInternal: boolean;
  discoveredTools: { name: string; description: string }[];
  discoveredResources: { uri: string; name: string }[];
  discoveredPrompts: { name: string; description: string }[];
  lastStatus: string;
  lastLatencyMs: number | null;
  lastError: string | null;
}

interface AiModelItem {
  id: string;
  name: string;
  provider: 'gemini' | 'openai' | 'anthropic' | 'ollama';
  modelId: string;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  dailyTokenBudget: number;
  tokensUsed: number;
  requestsCount: number;
  enabled: boolean;
  isDefault: boolean;
  lastStatus: string;
  lastError: string | null;
}

interface AiAgentItem {
  id: string;
  name: string;
  roleTitle: string;
  systemPrompt: string;
  modelConfigId: string;
  allowedMcpServers: string[];
  allowedTools: string[];
  requireHumanApproval: boolean;
  maxSteps: number;
  enabled: boolean;
}

interface WorkflowDef {
  id: string;
  name: string;
  description: string;
  steps: { id: string; label: string; kind: string }[];
  edges: { from: string; to: string; condition?: string }[];
}

interface WorkflowRunItem {
  id: string;
  workflowId: string;
  agentId: string;
  status: string;
  currentNode: string;
  input: any;
  output: any;
  checkpoints: { node: string; status: string; timestamp: string; summary: string }[];
  startedAt: string;
  updatedAt: string;
}

interface QaReport {
  overallStatus: 'pass' | 'warn' | 'fail';
  passedCount: number;
  totalCount: number;
  timestamp: string;
  results: {
    module: string;
    titleEn: string;
    titleFa: string;
    status: 'pass' | 'warn' | 'fail';
    latencyMs: number;
    detailEn: string;
    detailFa: string;
  }[];
}

interface OverviewPayload {
  databases: DbConnectionItem[];
  backups: BackupArtifact[];
  mcpServers: McpServerItem[];
  mcpLogs: { id: string; serverId: string; toolName: string; agentId: string; status: string; latencyMs: number; detail: string; createdAt: string }[];
  models: AiModelItem[];
  agents: AiAgentItem[];
  workflows: WorkflowDef[];
  workflowRuns: WorkflowRunItem[];
  auditLogs: { id: string; actor: string; role: string; action: string; target: string; outcome: string; detail: string; createdAt: string }[];
  apiCatalog: { method: string; path: string; version: string; minRole: string; summary: string }[];
  servicesTopology: { id: string; name: string; protocol: string; status: string; role: string }[];
  performance: {
    uptimeSeconds: number;
    totalV1Requests: number;
    rssMb: number;
    heapUsedMb: number;
    nodeVersion: string;
    environment: string;
  };
}

export const InfrastructureControlPage: React.FC = () => {
  const { t, dir, lang } = useI18n();
  const [activeModule, setActiveModule] = useState<ControlModuleId>('databases');

  // Strict in-memory token only (never persisted to browser storage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authPrincipal, setAuthPrincipal] = useState<{ username: string; role: string } | null>(null);
  const [secStatus, setSecStatus] = useState<SecurityStatus | null>(null);
  const [authUser, setAuthUser] = useState('admin');
  const [authPass, setAuthPass] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [sseEventsCount, setSseEventsCount] = useState(0);

  // Module-specific forms
  const [dbForm, setDbForm] = useState({
    name: '',
    serviceDomain: 'analytics_cache',
    engine: 'postgresql' as 'postgresql' | 'mysql' | 'sqlite' | 'redis',
    host: '127.0.0.1',
    port: 5432,
    databaseName: 'kinetix_analytics',
    username: 'kinetix_ro',
    password: '',
    poolSize: 10,
    timeoutMs: 4000,
    sslEnabled: false,
    leastPrivilegeRole: 'read_write' as 'read_only' | 'read_write' | 'service_owner',
  });
  const [backupTarget, setBackupTarget] = useState<'studio_core' | 'ai_workflows' | 'audit_security'>('studio_core');

  const [mcpForm, setMcpForm] = useState({
    name: '',
    transport: 'streamable_http' as 'streamable_http' | 'sse' | 'stdio',
    endpoint: 'https://mcp.example.com/rpc',
    authMode: 'bearer' as 'none' | 'bearer' | 'api_key',
    token: '',
    timeoutMs: 5000,
    maxRetries: 1,
    rateLimitPerMin: 60,
  });
  const [mcpInvoke, setMcpInvoke] = useState({
    serverId: 'mcp-kinetix-internal',
    toolName: 'studio.get_health_summary',
    agentId: 'agent-studio-director',
    argsJson: '{}',
  });
  const [mcpResult, setMcpResult] = useState<string | null>(null);

  const [modelForm, setModelForm] = useState({
    id: 'model-gemini-primary',
    name: 'Gemini Studio Primary',
    provider: 'gemini' as 'gemini' | 'openai' | 'anthropic' | 'ollama',
    modelId: 'gemini-4-hydrogen',
    baseUrl: '',
    apiKey: '',
    temperature: 0.4,
    maxTokens: 4096,
    timeoutMs: 15000,
    dailyTokenBudget: 250000,
  });

  const [agentForm, setAgentForm] = useState({
    id: 'agent-studio-director',
    name: 'Studio Director Agent',
    roleTitle: 'Motion & Scene Planner',
    systemPrompt: 'Coordinate scene decoupage, layer timing, and QA checks using least-privilege MCP tools.',
    modelConfigId: 'model-gemini-primary',
    allowedMcpServers: 'mcp-kinetix-internal',
    allowedTools: 'studio.get_health_summary, studio.list_projects, studio.validate_motion_budget',
    requireHumanApproval: true,
    maxSteps: 6,
  });

  const [wfRunForm, setWfRunForm] = useState({
    workflowId: 'wf-studio-audit',
    agentId: 'agent-studio-director',
    inputJson: '{"scene":"Cyberpunk Chase","targetFps":60}',
    bypassHitl: false,
  });

  const [openApiPreview, setOpenApiPreview] = useState<string | null>(null);
  const [qaReport, setQaReport] = useState<QaReport | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return headers;
  }, [authToken]);

  const refreshData = useCallback(async () => {
    try {
      const [secRes, ovRes] = await Promise.all([
        fetch('/api/v1/security/status', { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }),
        fetch('/api/v1/overview'),
      ]);
      if (secRes.ok) {
        const s = await secRes.json();
        setSecStatus(s);
      }
      if (ovRes.ok) {
        const o = await ovRes.json();
        setOverview(o);
      }
    } catch {
      // handled silently; status reflected in UI
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Live SSE Telemetry stream
  useEffect(() => {
    const es = new EventSource('/api/v1/events/stream');
    es.addEventListener('connected', () => setSseConnected(true));
    es.addEventListener('heartbeat', () => setSseConnected(true));
    const onInfraEvent = () => {
      setSseEventsCount((c) => c + 1);
      refreshData();
    };
    es.addEventListener('workflow.checkpoint', onInfraEvent);
    es.addEventListener('workflow.approval_required', onInfraEvent);
    es.addEventListener('workflow.resolved', onInfraEvent);
    es.onerror = () => setSseConnected(false);
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [refreshData]);

  const callMutation = async (key: string, url: string, method: string, body?: any) => {
    setBusyAction(key);
    setFeedback(null);
    try {
      const res = await fetch(url, {
        method,
        headers: authHeaders(),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ kind: 'err', text: json?.error || `Request failed (${res.status})` });
        return null;
      }
      await refreshData();
      return json;
    } catch (err: any) {
      setFeedback({ kind: 'err', text: err?.message || 'Network error' });
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const endpoint = secStatus?.needsBootstrap ? '/api/v1/security/bootstrap' : '/api/v1/security/login';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: authUser, password: authPass }),
      });
      const json = await res.json();
      if (!res.ok || !json.token) {
        setAuthError(json?.error || 'Authentication failed');
        return;
      }
      setAuthToken(json.token);
      setAuthPrincipal({ username: json.username, role: json.role });
      setAuthPass('');
      setFeedback({ kind: 'ok', text: `${json.username} (${json.role}) authenticated in memory.` });
    } catch (err: any) {
      setAuthError(err?.message || 'Authentication error');
    }
  };

  const modules: { id: ControlModuleId; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = useMemo(
    () => [
      { id: 'databases', label: t('infraTabDatabases'), icon: Database, count: overview?.databases.length },
      { id: 'mcp', label: t('infraTabMcp'), icon: Plug, count: overview?.mcpServers.length },
      { id: 'models', label: t('infraTabModels'), icon: Cpu, count: overview?.models.length },
      { id: 'agents', label: t('infraTabAgents'), icon: Bot, count: overview?.agents.length },
      { id: 'workflows', label: t('infraTabWorkflows'), icon: GitMerge, count: overview?.workflowRuns.length },
      { id: 'apis', label: t('infraTabApis'), icon: Globe, count: overview?.apiCatalog.length },
      { id: 'connections', label: t('infraTabConnections'), icon: Network, count: overview?.servicesTopology.length },
      { id: 'logs-qa', label: t('infraTabLogsQa'), icon: ClipboardCheck, count: overview?.auditLogs.length },
      { id: 'security', label: t('infraTabSecurity'), icon: ShieldCheck },
      { id: 'performance', label: t('infraTabPerformance'), icon: Gauge },
    ],
    [overview, t]
  );

  const statusTone = (st: string) => {
    const s = st.toLowerCase();
    if (s === 'connected' || s === 'ready' || s === 'completed' || s === 'aligned' || s === 'ok' || s === 'pass' || s === 'success') {
      return 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10';
    }
    if (s === 'awaiting_approval' || s === 'warn' || s === 'proxied' || s === 'embedded-control-plane') {
      return 'text-amber-300 border-amber-500/30 bg-amber-500/10';
    }
    if (s === 'error' || s === 'fail' || s === 'denied' || s === 'rejected') {
      return 'text-rose-400 border-rose-500/30 bg-rose-500/10';
    }
    return 'text-zinc-300 border-zinc-700 bg-zinc-800/40';
  };

  return (
    <div dir={dir} className="flex-1 h-full overflow-hidden flex flex-col bg-[#08090e] text-zinc-100">
      {/* Header & Session Control Bar */}
      <header className="shrink-0 border-b border-[#1f2230] bg-[#0b0c12] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-white tracking-tight">{t('pageInfraTitle')}</h1>
          <p className="text-xs text-zinc-400 mt-0.5">{t('pageInfraDesc')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Live SSE Telemetry Pill (single flat indicator, no decorative pulsing) */}
          <div className="px-2.5 py-1.5 rounded-lg border border-[#1f2230] bg-[#13151e] flex items-center gap-2 text-[11px] text-zinc-300 font-mono-numbers">
            <Activity className={`w-3.5 h-3.5 ${sseConnected ? 'text-emerald-400' : 'text-zinc-500'}`} />
            <span>{t('infraSseLive')}</span>
            <span className="text-zinc-500">({sseEventsCount})</span>
          </div>

          <button
            onClick={refreshData}
            className="px-2.5 py-1.5 rounded-lg border border-[#1f2230] bg-[#13151e] hover:bg-[#191c28] text-xs text-zinc-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('checkHealthBtn')}</span>
          </button>

          {authPrincipal ? (
            <div className="px-3 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 flex items-center gap-3 text-xs">
              <span className="text-emerald-300 font-semibold flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                {t('infraAuthSignedIn')}: {authPrincipal.username} ({authPrincipal.role})
              </span>
              <button
                onClick={() => {
                  setAuthToken(null);
                  setAuthPrincipal(null);
                }}
                className="text-zinc-300 hover:text-white flex items-center gap-1"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t('infraAuthSignOut')}</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleAuthSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={authUser}
                onChange={(e) => setAuthUser(e.target.value)}
                aria-label="Username"
                className="w-24 bg-[#13151e] border border-[#1f2230] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
              />
              <input
                type="password"
                value={authPass}
                onChange={(e) => setAuthPass(e.target.value)}
                placeholder={t('infraAuthPassPlaceholder')}
                className="w-40 bg-[#13151e] border border-[#1f2230] rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-violet-500"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white whitespace-nowrap"
              >
                {secStatus?.needsBootstrap ? t('infraAuthClaimBtn') : t('infraAuthLoginBtn')}
              </button>
            </form>
          )}
        </div>
      </header>

      {(authError || feedback) && (
        <div
          className={`shrink-0 px-6 py-2 text-xs border-b border-[#1f2230] flex items-center justify-between ${
            authError || feedback?.kind === 'err' ? 'bg-rose-950/30 text-rose-300' : 'bg-emerald-950/30 text-emerald-300'
          }`}
        >
          <span>{authError || feedback?.text}</span>
          <button
            onClick={() => {
              setAuthError(null);
              setFeedback(null);
            }}
            className="text-zinc-400 hover:text-white text-[11px]"
          >
            {t('done')}
          </button>
        </div>
      )}

      {/* Main Split: 10-Module Switcher + Active Module Workspace */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        <aside className="w-56 shrink-0 border-e border-[#1f2230] bg-[#0b0c12] overflow-y-auto p-3 flex flex-col gap-1">
          {modules.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                onClick={() => setActiveModule(m.id)}
                className={`w-full px-3 py-2 rounded-lg text-xs flex items-center justify-between border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-violet-600/15 border-violet-500/40 text-white font-semibold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-[#13151e]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-violet-400' : 'text-zinc-500'}`} />
                  <span className="truncate">{m.label}</span>
                </span>
                {typeof m.count === 'number' && (
                  <span className="text-[11px] font-mono-numbers text-zinc-500">{m.count}</span>
                )}
              </button>
            );
          })}
        </aside>

        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* 1. DATABASE MANAGER */}
          {activeModule === 'databases' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">{t('infraTabDatabases')}</h2>
                  <p className="text-xs text-zinc-400">
                    Database-per-Service isolation, encrypted credentials, live network probes, migrations, and integrity-checked backups.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={busyAction === 'migrate'}
                    onClick={async () => {
                      const r = await callMutation('migrate', '/api/v1/databases/migrate', 'POST', {});
                      if (r) setFeedback({ kind: 'ok', text: 'Schema migrations verified & applied across service DBs.' });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#1f2230] bg-[#13151e] hover:bg-[#1a1d2b] text-xs font-medium text-zinc-200 flex items-center gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5 text-violet-400" />
                    <span>{t('infraMigrateBtn')}</span>
                  </button>
                  <select
                    value={backupTarget}
                    onChange={(e) => setBackupTarget(e.target.value as any)}
                    className="bg-[#13151e] border border-[#1f2230] rounded-lg px-2 py-1.5 text-xs text-zinc-200"
                  >
                    <option value="studio_core">studio_core</option>
                    <option value="ai_workflows">ai_workflows</option>
                    <option value="audit_security">audit_security</option>
                  </select>
                  <button
                    disabled={busyAction === 'backup'}
                    onClick={async () => {
                      const r = await callMutation('backup', '/api/v1/databases/backup', 'POST', { serviceDb: backupTarget });
                      if (r?.backup) setFeedback({ kind: 'ok', text: `Hot backup created: ${r.backup.fileName}` });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <HardDriveDownload className="w-3.5 h-3.5" />
                    <span>{t('infraBackupBtn')}</span>
                  </button>
                </div>
              </div>

              {/* DB Registry Table */}
              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                <table className="w-full text-xs text-start">
                  <thead className="bg-[#13151e] border-b border-[#1f2230] text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5 text-start font-medium">Name / Domain</th>
                      <th className="px-4 py-2.5 text-start font-medium">Engine</th>
                      <th className="px-4 py-2.5 text-start font-medium">Endpoint</th>
                      <th className="px-4 py-2.5 text-start font-medium">Pool / SSL / Role</th>
                      <th className="px-4 py-2.5 text-start font-medium">Status</th>
                      <th className="px-4 py-2.5 text-end font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f2230]">
                    {(overview?.databases || []).map((db) => (
                      <tr key={db.id} className="hover:bg-[#13151e]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-white">{db.name}</div>
                          <div className="text-[11px] text-zinc-500 font-mono">{db.serviceDomain}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-violet-300 uppercase">{db.engine}</td>
                        <td className="px-4 py-3 font-mono text-zinc-300">
                          {db.host}:{db.port} / {db.databaseName}
                        </td>
                        <td className="px-4 py-3 text-zinc-400 font-mono-numbers">
                          pool:{db.poolSize} · {db.sslEnabled ? 'TLS' : 'plain'} · {db.leastPrivilegeRole}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-mono-numbers ${statusTone(db.lastStatus)}`}>
                            {db.lastStatus}
                            {db.lastLatencyMs !== null ? ` (${db.lastLatencyMs}ms)` : ''}
                          </span>
                          {db.lastError && <div className="text-[11px] text-rose-400 mt-1">{db.lastError}</div>}
                        </td>
                        <td className="px-4 py-3 text-end space-x-2">
                          <button
                            onClick={async () => {
                              const r = await callMutation(`test-db-${db.id}`, `/api/v1/databases/${encodeURIComponent(db.id)}/test`, 'POST');
                              if (r?.database) {
                                setFeedback({
                                  kind: r.database.lastStatus === 'connected' ? 'ok' : 'err',
                                  text: `${r.database.name}: ${r.database.lastStatus} (${r.database.lastLatencyMs ?? 0}ms)`,
                                });
                              }
                            }}
                            className="px-2.5 py-1 rounded border border-[#1f2230] bg-[#13151e] hover:bg-[#1b1e2b] text-zinc-200"
                          >
                            {t('infraTestConnBtn')}
                          </button>
                          {!db.isBuiltin && (
                            <button
                              onClick={() => callMutation(`del-db-${db.id}`, `/api/v1/databases/${encodeURIComponent(db.id)}`, 'DELETE')}
                              className="p-1.5 rounded border border-rose-500/30 text-rose-400 hover:bg-rose-500/10 inline-flex"
                              title="Delete"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Register External / Service Database Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('add-db', '/api/v1/databases', 'POST', {
                    ...dbForm,
                    port: Number(dbForm.port),
                    poolSize: Number(dbForm.poolSize),
                    timeoutMs: Number(dbForm.timeoutMs),
                  });
                  if (r?.database) {
                    setFeedback({ kind: 'ok', text: `Saved DB config: ${r.database.name}` });
                    setDbForm((p) => ({ ...p, name: '', password: '' }));
                  }
                }}
                className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <div className="md:col-span-4 font-semibold text-white">Register / Update Database Connection</div>
                <input
                  required
                  placeholder="Connection Name"
                  value={dbForm.name}
                  onChange={(e) => setDbForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  required
                  placeholder="Service Domain (e.g. render_queue)"
                  value={dbForm.serviceDomain}
                  onChange={(e) => setDbForm((p) => ({ ...p, serviceDomain: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <select
                  value={dbForm.engine}
                  onChange={(e) => {
                    const eng = e.target.value as any;
                    const port = eng === 'postgresql' ? 5432 : eng === 'mysql' ? 3306 : eng === 'redis' ? 6379 : 0;
                    setDbForm((p) => ({ ...p, engine: eng, port }));
                  }}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  <option value="postgresql">PostgreSQL</option>
                  <option value="mysql">MySQL</option>
                  <option value="sqlite">SQLite</option>
                  <option value="redis">Redis</option>
                </select>
                <select
                  value={dbForm.leastPrivilegeRole}
                  onChange={(e) => setDbForm((p) => ({ ...p, leastPrivilegeRole: e.target.value as any }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  <option value="read_only">Role: read_only</option>
                  <option value="read_write">Role: read_write</option>
                  <option value="service_owner">Role: service_owner</option>
                </select>
                <input
                  required
                  placeholder="Host"
                  value={dbForm.host}
                  onChange={(e) => setDbForm((p) => ({ ...p, host: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  type="number"
                  placeholder="Port"
                  value={dbForm.port}
                  onChange={(e) => setDbForm((p) => ({ ...p, port: Number(e.target.value) }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  placeholder="Database / Schema Name"
                  value={dbForm.databaseName}
                  onChange={(e) => setDbForm((p) => ({ ...p, databaseName: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  placeholder="Username"
                  value={dbForm.username}
                  onChange={(e) => setDbForm((p) => ({ ...p, username: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  type="password"
                  placeholder="Password (write-only, AES-256-GCM)"
                  value={dbForm.password}
                  onChange={(e) => setDbForm((p) => ({ ...p, password: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  type="number"
                  placeholder="Pool Size"
                  value={dbForm.poolSize}
                  onChange={(e) => setDbForm((p) => ({ ...p, poolSize: Number(e.target.value) }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <label className="flex items-center gap-2 px-3 py-2 bg-[#13151e] border border-[#1f2230] rounded-lg text-zinc-300">
                  <input
                    type="checkbox"
                    checked={dbForm.sslEnabled}
                    onChange={(e) => setDbForm((p) => ({ ...p, sslEnabled: e.target.checked }))}
                  />
                  <span>Require SSL/TLS</span>
                </label>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold"
                >
                  {t('infraSaveBtn')}
                </button>
              </form>

              {/* Backups & Verified Restore */}
              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-[#13151e] border-b border-[#1f2230] text-xs font-semibold text-white">
                  Hot Backup Snapshots & Verified Restore
                </div>
                <div className="divide-y divide-[#1f2230]">
                  {(overview?.backups || []).length === 0 ? (
                    <div className="p-4 text-xs text-zinc-500">No backup snapshots created yet.</div>
                  ) : (
                    overview?.backups.map((b) => (
                      <div key={b.fileName} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono text-white">{b.fileName}</span>
                          <span className="ms-3 text-zinc-500 font-mono-numbers">
                            {(b.sizeBytes / 1024).toFixed(1)} KB · {b.serviceDb} · {new Date(b.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <button
                          onClick={async () => {
                            const r = await callMutation(`restore-${b.fileName}`, '/api/v1/databases/restore', 'POST', {
                              fileName: b.fileName,
                            });
                            if (r?.restoredDb) setFeedback({ kind: 'ok', text: `Verified & restored ${r.restoredDb}` });
                          }}
                          className="px-2.5 py-1 rounded border border-[#1f2230] bg-[#13151e] hover:bg-[#1a1d2b] text-zinc-200 flex items-center gap-1.5"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{t('infraRestoreBtn')}</span>
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. MCP SERVER HUB */}
          {activeModule === 'mcp' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabMcp')}</h2>
                <p className="text-xs text-zinc-400">
                  Manage internal and external MCP JSON-RPC 2.0 servers, discover tools/resources/prompts, enforce Agent ACLs, and test invocations.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(overview?.mcpServers || []).map((srv) => (
                  <div key={srv.id} className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white">{srv.name}</div>
                        <div className="font-mono text-[11px] text-zinc-500">{srv.endpoint}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${statusTone(srv.lastStatus)}`}>
                        {srv.lastStatus}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono-numbers">
                      transport: {srv.transport} · rate: {srv.rateLimitPerMin}/min · retries: {srv.maxRetries} · tools:{' '}
                      {srv.discoveredTools.length}
                    </div>
                    {srv.discoveredTools.length > 0 && (
                      <div className="bg-[#13151e] border border-[#1f2230] rounded-lg p-2.5 space-y-1">
                        {srv.discoveredTools.map((tool) => (
                          <div key={tool.name} className="flex items-center justify-between gap-2">
                            <span className="font-mono text-violet-300">{tool.name}</span>
                            <span className="text-zinc-500 truncate">{tool.description}</span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={async () => {
                          const r = await callMutation(`probe-${srv.id}`, `/api/v1/mcp/servers/${encodeURIComponent(srv.id)}/probe`, 'POST');
                          if (r?.server) setFeedback({ kind: 'ok', text: `Probed ${r.server.name}: ${r.server.discoveredTools.length} tools synced` });
                        }}
                        className="px-2.5 py-1 rounded border border-[#1f2230] bg-[#13151e] hover:bg-[#1a1d2b] text-zinc-200"
                      >
                        Probe Handshake
                      </button>
                      {!srv.isInternal && (
                        <button
                          onClick={() => callMutation(`del-mcp-${srv.id}`, `/api/v1/mcp/servers/${encodeURIComponent(srv.id)}`, 'DELETE')}
                          className="p-1.5 rounded border border-rose-500/30 text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Register External MCP Server */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('add-mcp', '/api/v1/mcp/servers', 'POST', mcpForm);
                  if (r?.server) {
                    setFeedback({ kind: 'ok', text: `Registered MCP server: ${r.server.name}` });
                    setMcpForm((p) => ({ ...p, name: '', token: '' }));
                  }
                }}
                className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <div className="md:col-span-4 font-semibold text-white">Register External MCP Server</div>
                <input
                  required
                  placeholder="Server Name"
                  value={mcpForm.name}
                  onChange={(e) => setMcpForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <select
                  value={mcpForm.transport}
                  onChange={(e) => setMcpForm((p) => ({ ...p, transport: e.target.value as any }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  <option value="streamable_http">streamable_http</option>
                  <option value="sse">sse</option>
                  <option value="stdio">stdio</option>
                </select>
                <input
                  required
                  placeholder="HTTPS Endpoint URI"
                  value={mcpForm.endpoint}
                  onChange={(e) => setMcpForm((p) => ({ ...p, endpoint: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white md:col-span-2"
                />
                <input
                  type="password"
                  placeholder="Bearer / API Key (encrypted)"
                  value={mcpForm.token}
                  onChange={(e) => setMcpForm((p) => ({ ...p, token: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  type="number"
                  placeholder="Rate Limit / min"
                  value={mcpForm.rateLimitPerMin}
                  onChange={(e) => setMcpForm((p) => ({ ...p, rateLimitPerMin: Number(e.target.value) }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  type="number"
                  placeholder="Timeout ms"
                  value={mcpForm.timeoutMs}
                  onChange={(e) => setMcpForm((p) => ({ ...p, timeoutMs: Number(e.target.value) }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>

              {/* Interactive Tool Runner */}
              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-3 text-xs">
                <div className="font-semibold text-white">Interactive MCP Tool Runner (Agent ACL Enforced)</div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={mcpInvoke.serverId}
                    onChange={(e) => setMcpInvoke((p) => ({ ...p, serverId: e.target.value }))}
                    className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                  >
                    {(overview?.mcpServers || []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    value={mcpInvoke.toolName}
                    onChange={(e) => setMcpInvoke((p) => ({ ...p, toolName: e.target.value }))}
                    placeholder="Tool Name"
                    className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white font-mono"
                  />
                  <select
                    value={mcpInvoke.agentId}
                    onChange={(e) => setMcpInvoke((p) => ({ ...p, agentId: e.target.value }))}
                    className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                  >
                    <option value="">(Direct Operator)</option>
                    {(overview?.agents || []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={async () => {
                      let argsObj = {};
                      try {
                        argsObj = JSON.parse(mcpInvoke.argsJson || '{}');
                      } catch {
                        setFeedback({ kind: 'err', text: 'Invalid JSON arguments' });
                        return;
                      }
                      const r = await callMutation('mcp-invoke', '/api/v1/mcp/invoke', 'POST', {
                        serverId: mcpInvoke.serverId,
                        toolName: mcpInvoke.toolName,
                        agentId: mcpInvoke.agentId || undefined,
                        arguments: argsObj,
                      });
                      if (r) setMcpResult(JSON.stringify(r.result, null, 2));
                    }}
                    className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Invoke Tool</span>
                  </button>
                </div>
                <input
                  value={mcpInvoke.argsJson}
                  onChange={(e) => setMcpInvoke((p) => ({ ...p, argsJson: e.target.value }))}
                  placeholder="Arguments JSON"
                  className="w-full bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white font-mono"
                />
                {mcpResult && (
                  <pre className="bg-[#08090e] border border-[#1f2230] rounded-lg p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                    {mcpResult}
                  </pre>
                )}
              </div>
            </div>
          )}

          {/* 3. AI MODEL MANAGER */}
          {activeModule === 'models' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabModels')}</h2>
                <p className="text-xs text-zinc-400">
                  Provider-agnostic model registry (Gemini, OpenAI, Anthropic, Ollama) with write-only encrypted keys, token budgets, and live health probes.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(overview?.models || []).map((m) => (
                  <div key={m.id} className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-white">{m.name}</div>
                        <div className="font-mono text-[11px] text-violet-300">
                          {m.provider} · {m.modelId}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${statusTone(m.lastStatus)}`}>
                        {m.lastStatus}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 font-mono-numbers">
                      temp:{m.temperature} · maxTokens:{m.maxTokens} · budget:{m.tokensUsed}/{m.dailyTokenBudget} · key: {m.apiKeyMasked}
                    </div>
                    {m.lastError && <div className="text-[11px] text-amber-300">{m.lastError}</div>}
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() =>
                          setModelForm({
                            id: m.id,
                            name: m.name,
                            provider: m.provider,
                            modelId: m.modelId,
                            baseUrl: m.baseUrl,
                            apiKey: '',
                            temperature: m.temperature,
                            maxTokens: m.maxTokens,
                            timeoutMs: m.timeoutMs,
                            dailyTokenBudget: m.dailyTokenBudget,
                          })
                        }
                        className="px-2.5 py-1 rounded border border-[#1f2230] bg-[#13151e] text-zinc-300 hover:text-white"
                      >
                        Edit
                      </button>
                      <button
                        onClick={async () => {
                          const r = await callMutation(`test-m-${m.id}`, `/api/v1/models/${encodeURIComponent(m.id)}/test`, 'POST');
                          if (r?.model) setFeedback({ kind: r.model.lastStatus === 'ready' ? 'ok' : 'err', text: `${r.model.name}: ${r.model.lastStatus}` });
                        }}
                        className="px-2.5 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-semibold"
                      >
                        {t('infraTestConnBtn')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('save-model', '/api/v1/models', 'POST', modelForm);
                  if (r?.model) {
                    setFeedback({ kind: 'ok', text: `Saved model config: ${r.model.name}` });
                    setModelForm((p) => ({ ...p, apiKey: '' }));
                  }
                }}
                className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <div className="md:col-span-4 font-semibold text-white">Configure AI Provider / Model</div>
                <input
                  required
                  placeholder="Display Name"
                  value={modelForm.name}
                  onChange={(e) => setModelForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <select
                  value={modelForm.provider}
                  onChange={(e) => setModelForm((p) => ({ ...p, provider: e.target.value as any }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="ollama">Ollama (Local)</option>
                </select>
                <input
                  required
                  placeholder="Model ID"
                  value={modelForm.modelId}
                  onChange={(e) => setModelForm((p) => ({ ...p, modelId: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white font-mono"
                />
                <input
                  type="password"
                  placeholder="Write-Only API Key"
                  value={modelForm.apiKey}
                  onChange={(e) => setModelForm((p) => ({ ...p, apiKey: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  placeholder="Optional Custom Base URL"
                  value={modelForm.baseUrl}
                  onChange={(e) => setModelForm((p) => ({ ...p, baseUrl: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white md:col-span-2"
                />
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  placeholder="Temperature"
                  value={modelForm.temperature}
                  onChange={(e) => setModelForm((p) => ({ ...p, temperature: Number(e.target.value) }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>
            </div>
          )}

          {/* 4. AGENT MANAGER */}
          {activeModule === 'agents' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabAgents')}</h2>
                <p className="text-xs text-zinc-400">
                  Bind Agents to models, enforce least-privilege MCP Server/Tool ACLs, and toggle Human-in-the-Loop approval gates.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(overview?.agents || []).map((ag) => (
                  <div key={ag.id} className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-white">{ag.name}</div>
                        <div className="text-[11px] text-zinc-400">{ag.roleTitle}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded border border-violet-500/30 bg-violet-500/10 text-violet-300 font-mono text-[11px]">
                        {ag.modelConfigId}
                      </span>
                    </div>
                    <p className="text-zinc-400">{ag.systemPrompt}</p>
                    <div className="text-[11px] font-mono text-zinc-500">
                      HITL: {ag.requireHumanApproval ? 'enabled' : 'bypass'} · maxSteps: {ag.maxSteps} · tools: {ag.allowedTools.join(', ')}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('save-agent', '/api/v1/agents', 'POST', {
                    ...agentForm,
                    allowedMcpServers: agentForm.allowedMcpServers.split(',').map((s) => s.trim()).filter(Boolean),
                    allowedTools: agentForm.allowedTools.split(',').map((s) => s.trim()).filter(Boolean),
                  });
                  if (r?.agent) setFeedback({ kind: 'ok', text: `Saved agent: ${r.agent.name}` });
                }}
                className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs"
              >
                <div className="md:col-span-3 font-semibold text-white">Create / Update Agent Policy</div>
                <input
                  required
                  placeholder="Agent Name"
                  value={agentForm.name}
                  onChange={(e) => setAgentForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <input
                  placeholder="Role Title"
                  value={agentForm.roleTitle}
                  onChange={(e) => setAgentForm((p) => ({ ...p, roleTitle: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                />
                <select
                  value={agentForm.modelConfigId}
                  onChange={(e) => setAgentForm((p) => ({ ...p, modelConfigId: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  {(overview?.models || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.provider})
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Allowed MCP Server IDs (comma-separated)"
                  value={agentForm.allowedMcpServers}
                  onChange={(e) => setAgentForm((p) => ({ ...p, allowedMcpServers: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white font-mono"
                />
                <input
                  placeholder="Allowed Tools (comma-separated)"
                  value={agentForm.allowedTools}
                  onChange={(e) => setAgentForm((p) => ({ ...p, allowedTools: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white font-mono md:col-span-2"
                />
                <input
                  placeholder="System Prompt"
                  value={agentForm.systemPrompt}
                  onChange={(e) => setAgentForm((p) => ({ ...p, systemPrompt: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white md:col-span-2"
                />
                <label className="flex items-center gap-2 px-3 py-2 bg-[#13151e] border border-[#1f2230] rounded-lg text-zinc-300">
                  <input
                    type="checkbox"
                    checked={agentForm.requireHumanApproval}
                    onChange={(e) => setAgentForm((p) => ({ ...p, requireHumanApproval: e.target.checked }))}
                  />
                  <span>Require Human Approval (HITL)</span>
                </label>
                <button type="submit" className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>
            </div>
          )}

          {/* 5. LANGGRAPH WORKFLOW MANAGER */}
          {activeModule === 'workflows' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabWorkflows')}</h2>
                <p className="text-xs text-zinc-400">
                  Stateful LangGraph execution with parallel branches, persistent SQLite checkpoints, and Human-in-the-Loop approval gates.
                </p>
              </div>

              {/* Graph Definitions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(overview?.workflows || []).map((wf) => (
                  <div key={wf.id} className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-3 text-xs">
                    <div className="font-semibold text-white">{wf.name}</div>
                    <p className="text-zinc-400">{wf.description}</p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {wf.steps.map((s) => (
                        <span key={s.id} className="px-2 py-1 rounded bg-[#13151e] border border-[#1f2230] font-mono text-[11px] text-zinc-200">
                          {s.label} ({s.kind})
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>

              {/* Launch Run */}
              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <select
                  value={wfRunForm.workflowId}
                  onChange={(e) => setWfRunForm((p) => ({ ...p, workflowId: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  {(overview?.workflows || []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
                <select
                  value={wfRunForm.agentId}
                  onChange={(e) => setWfRunForm((p) => ({ ...p, agentId: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white"
                >
                  {(overview?.agents || []).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
                <input
                  value={wfRunForm.inputJson}
                  onChange={(e) => setWfRunForm((p) => ({ ...p, inputJson: e.target.value }))}
                  className="bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-white font-mono"
                />
                <button
                  onClick={async () => {
                    let parsed = {};
                    try {
                      parsed = JSON.parse(wfRunForm.inputJson || '{}');
                    } catch {
                      setFeedback({ kind: 'err', text: 'Invalid JSON input' });
                      return;
                    }
                    const r = await callMutation('run-wf', '/api/v1/workflows/run', 'POST', {
                      workflowId: wfRunForm.workflowId,
                      agentId: wfRunForm.agentId,
                      input: parsed,
                      bypassHitl: wfRunForm.bypassHitl,
                    });
                    if (r?.run) setFeedback({ kind: 'ok', text: `Workflow run ${r.run.id.slice(0, 8)}: ${r.run.status}` });
                  }}
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{t('infraStartRunBtn')}</span>
                </button>
              </div>

              {/* Workflow Runs + Checkpoint Trace */}
              <div className="space-y-3">
                {(overview?.workflowRuns || []).map((run) => (
                  <div key={run.id} className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono text-white">
                        {run.workflowId} · <span className="text-zinc-400">{run.id.slice(0, 8)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${statusTone(run.status)}`}>
                          {run.status}
                        </span>
                        {run.status === 'awaiting_approval' && (
                          <>
                            <button
                              onClick={() =>
                                callMutation(`approve-${run.id}`, `/api/v1/workflows/runs/${encodeURIComponent(run.id)}/resolve`, 'POST', {
                                  approved: true,
                                  note: 'Approved from Control Center',
                                })
                              }
                              className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                            >
                              {t('infraApproveBtn')}
                            </button>
                            <button
                              onClick={() =>
                                callMutation(`reject-${run.id}`, `/api/v1/workflows/runs/${encodeURIComponent(run.id)}/resolve`, 'POST', {
                                  approved: false,
                                  note: 'Rejected from Control Center',
                                })
                              }
                              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold"
                            >
                              {t('infraRejectBtn')}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="space-y-1 bg-[#13151e] border border-[#1f2230] rounded-lg p-3">
                      {run.checkpoints.map((cp, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-mono text-violet-300">
                            #{idx + 1} {cp.node} [{cp.status}]
                          </span>
                          <span className="text-zinc-400 truncate">{cp.summary}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 6. API MANAGER */}
          {activeModule === 'apis' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">{t('infraTabApis')}</h2>
                  <p className="text-xs text-zinc-400">
                    Versioned /api/v1 endpoints with RBAC policy enforcement, rate limiting, and live OpenAPI 3.1 schema.
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const res = await fetch('/api/v1/openapi.json');
                    if (res.ok) setOpenApiPreview(JSON.stringify(await res.json(), null, 2));
                  }}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  <span>Inspect OpenAPI 3.1 Spec</span>
                </button>
              </div>

              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-[#13151e] border-b border-[#1f2230] text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5 text-start">Method</th>
                      <th className="px-4 py-2.5 text-start">Endpoint Path</th>
                      <th className="px-4 py-2.5 text-start">Min Role</th>
                      <th className="px-4 py-2.5 text-start">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f2230]">
                    {(overview?.apiCatalog || []).map((ep, idx) => (
                      <tr key={idx} className="hover:bg-[#13151e]/60">
                        <td className="px-4 py-2.5 font-mono font-semibold text-violet-300">{ep.method}</td>
                        <td className="px-4 py-2.5 font-mono text-white">{ep.path}</td>
                        <td className="px-4 py-2.5 font-mono text-zinc-400">{ep.minRole}</td>
                        <td className="px-4 py-2.5 text-zinc-300">{ep.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {openApiPreview && (
                <pre className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 text-[11px] font-mono text-emerald-300 max-h-96 overflow-auto">
                  {openApiPreview}
                </pre>
              )}
            </div>
          )}

          {/* 7. CONNECTION MONITOR */}
          {activeModule === 'connections' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabConnections')}</h2>
                <p className="text-xs text-zinc-400">
                  Live architectural boundary map across Django, FastAPI, separated SQLite WAL DBs, LangChain, LangGraph, and MCP Hub.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(overview?.servicesTopology || []).map((svc) => (
                  <div key={svc.id} className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-white">{svc.name}</div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${statusTone(svc.status)}`}>
                        {svc.status}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-violet-300">{svc.protocol}</div>
                    <div className="text-zinc-400">{svc.role}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 8. SYSTEM LOGS & SECTION 8 TECHNICAL ACCEPTANCE SUITE */}
          {activeModule === 'logs-qa' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-white">{t('infraTabLogsQa')}</h2>
                  <p className="text-xs text-zinc-400">
                    Live Section 8 multi-module verification suite, security audit trail, and MCP JSON-RPC invocation logs.
                  </p>
                </div>
                <button
                  disabled={busyAction === 'qa-run'}
                  onClick={async () => {
                    const r = await callMutation('qa-run', '/api/v1/qa/run', 'POST');
                    if (r?.report) setQaReport(r.report);
                  }}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <ClipboardCheck className="w-4 h-4" />
                  <span>{t('infraRunQaBtn')}</span>
                </button>
              </div>

              {qaReport && (
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                  <div className="px-4 py-3 bg-[#13151e] border-b border-[#1f2230] flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">
                      Acceptance Report: {qaReport.passedCount}/{qaReport.totalCount} Passed
                    </span>
                    <span className={`px-2 py-0.5 rounded border font-mono text-[11px] ${statusTone(qaReport.overallStatus)}`}>
                      {qaReport.overallStatus}
                    </span>
                  </div>
                  <div className="divide-y divide-[#1f2230]">
                    {qaReport.results.map((c, idx) => (
                      <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {c.status === 'pass' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : c.status === 'warn' ? (
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          )}
                          <div>
                            <span className="font-semibold text-white">{c.module}</span>
                            <span className="text-zinc-300 ms-2">{lang === 'fa' ? c.titleFa : c.titleEn}</span>
                            <div className="text-[11px] text-zinc-500">{lang === 'fa' ? c.detailFa : c.detailEn}</div>
                          </div>
                        </div>
                        <span className="font-mono-numbers text-[11px] text-zinc-400 shrink-0">{c.latencyMs}ms</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#13151e] border-b border-[#1f2230] text-xs font-semibold text-white">
                  Security & Infrastructure Audit Trail (audit_security.db)
                </div>
                <div className="divide-y divide-[#1f2230] max-h-72 overflow-y-auto">
                  {(overview?.auditLogs || []).map((log) => (
                    <div key={log.id} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <span className="font-mono text-violet-300">{log.action}</span>
                        <span className="text-zinc-400 ms-2">{log.target}</span>
                        {log.detail && <span className="text-zinc-500 ms-2">— {log.detail}</span>}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-zinc-500">{log.actor}</span>
                        <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(log.outcome)}`}>
                          {log.outcome}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 9. SECURITY CENTER */}
          {activeModule === 'security' && (
            <div className="space-y-6 max-w-5xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabSecurity')}</h2>
                <p className="text-xs text-zinc-400">
                  AES-256-GCM encrypted credential vault, scrypt password verification, signed Bearer sessions, and RBAC permission boundaries.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-1">
                  <div className="text-zinc-400">Credential Vault</div>
                  <div className="font-mono font-semibold text-emerald-400">{secStatus?.encryptionMode || 'aes-256-gcm'}</div>
                </div>
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-1">
                  <div className="text-zinc-400">Auth Session State</div>
                  <div className="font-semibold text-white">
                    {authPrincipal ? `${authPrincipal.username} (${authPrincipal.role})` : 'Public Read-Only'}
                  </div>
                </div>
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 space-y-1">
                  <div className="text-zinc-400">Outbound Guard</div>
                  <div className="font-semibold text-emerald-400">HTTPS/Allowlisted Hosts Enforced</div>
                </div>
              </div>

              <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-[#13151e] border-b border-[#1f2230] text-xs font-semibold text-white">
                  RBAC Role Policy Matrix
                </div>
                <div className="divide-y divide-[#1f2230]">
                  {(secStatus?.rbacPolicies || []).map((rp) => (
                    <div key={rp.role} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-violet-300 uppercase">{rp.role}</span>
                      <span className="font-mono text-[11px] text-zinc-400">{rp.permissions.join(' · ')}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 10. PERFORMANCE MONITOR */}
          {activeModule === 'performance' && (
            <div className="space-y-6 max-w-5xl">
              <div>
                <h2 className="text-sm font-bold text-white">{t('infraTabPerformance')}</h2>
                <p className="text-xs text-zinc-400">
                  Live runtime memory footprint, API v1 request throughput, database probe latencies, and AI token accounting.
                </p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4">
                  <div className="text-zinc-400">Uptime</div>
                  <div className="text-lg font-bold font-mono-numbers text-white mt-1">
                    {overview?.performance.uptimeSeconds ?? 0}s
                  </div>
                </div>
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4">
                  <div className="text-zinc-400">API v1 Requests</div>
                  <div className="text-lg font-bold font-mono-numbers text-violet-300 mt-1">
                    {overview?.performance.totalV1Requests ?? 0}
                  </div>
                </div>
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4">
                  <div className="text-zinc-400">Heap Used</div>
                  <div className="text-lg font-bold font-mono-numbers text-emerald-400 mt-1">
                    {overview?.performance.heapUsedMb ?? 0} MB
                  </div>
                </div>
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4">
                  <div className="text-zinc-400">Process RSS</div>
                  <div className="text-lg font-bold font-mono-numbers text-zinc-200 mt-1">
                    {overview?.performance.rssMb ?? 0} MB
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#13151e] border-b border-[#1f2230] font-semibold text-white">
                    Database Latency Breakdown
                  </div>
                  <div className="divide-y divide-[#1f2230]">
                    {(overview?.databases || []).map((db) => (
                      <div key={db.id} className="px-4 py-2.5 flex items-center justify-between">
                        <span className="text-zinc-200">{db.name}</span>
                        <span className="font-mono-numbers text-zinc-400">
                          {db.lastLatencyMs !== null ? `${db.lastLatencyMs} ms` : '—'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                  <div className="px-4 py-2.5 bg-[#13151e] border-b border-[#1f2230] font-semibold text-white">
                    AI Model Token & Request Accounting
                  </div>
                  <div className="divide-y divide-[#1f2230]">
                    {(overview?.models || []).map((m) => (
                      <div key={m.id} className="px-4 py-2.5 flex items-center justify-between">
                        <span className="text-zinc-200">{m.name}</span>
                        <span className="font-mono-numbers text-zinc-400">
                          {m.requestsCount} req · {m.tokensUsed} / {m.dailyTokenBudget} tok
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
