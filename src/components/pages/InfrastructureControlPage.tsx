import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Shield,
  Sliders,
  Layers,
  Database,
  Bot,
  Plug,
  Cpu,
  Gauge,
  Award,
  ShieldCheck,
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
  Sparkles,
  BookOpen,
  Boxes,
  Key,
  Webhook,
  Flag,
  Search,
  Send,
  Copy,
  Terminal,
  MessageSquare,
  ShieldAlert,
  HeartPulse,
  Network,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';
import { useSystemStatus } from '../../context/SystemStatusContext';
import { AlertsControlPanel } from '../infra/AlertsControlPanel';
import { SystemHealthPanel } from '../infra/SystemHealthPanel';
import { SystemArchitectureGraphPanel } from '../infra/SystemArchitectureGraphPanel';
import { buildCssKeyframeCss, sampleSpringTrajectory } from '../../motion/advancedEngine';
import { localizeErrorText } from '../../lib/api';

type ControlModuleId =
  | 'ai-control'
  | 'arch-graph'
  | 'animation-engine'
  | 'multimodal'
  | 'db-intel'
  | 'agents-workflows'
  | 'mcp'
  | 'rag-memory'
  | 'models'
  | 'platform'
  | 'quality'
  | 'security-audit'
  | 'alerts'
  | 'health'
  | 'performance';

interface SecurityStatus {
  authenticated: boolean;
  principal: { sub: string; role: string } | null;
  needsBootstrap: boolean;
  envPasscodeSet: boolean;
  vaultPersistent?: boolean;
  jwtPersistent?: boolean;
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
  transport: string;
  endpointUrl?: string;
  endpoint?: string;
  timeoutMs: number;
  maxRetries: number;
  rateLimitRpm?: number;
  rateLimitPerMin?: number;
  enabled: boolean;
  isInternal: boolean;
  tools?: { name: string; description: string }[];
  discoveredTools?: { name: string; description: string }[];
  resources?: { uri: string; name: string; mimeType: string }[];
  prompts?: { name: string; description: string }[];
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
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  monthlyBudgetUsd?: number;
  dailyTokenBudget?: number;
  estimatedTokens?: number;
  tokensUsed?: number;
  requestsCount: number;
  enabled: boolean;
  isDefault: boolean;
  lastStatus: string;
  lastError: string | null;
}

interface AiAgentItem {
  id: string;
  name: string;
  roleDescription?: string;
  roleTitle?: string;
  systemPrompt?: string;
  modelConfigId: string;
  allowedMcpIds?: string[];
  allowedMcpServers?: string[];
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
}

interface WorkflowRunItem {
  id: string;
  workflowId: string;
  agentId: string;
  status: string;
  currentNode: string;
  checkpoints: { node: string; status: string; timestamp: string; summary: string }[];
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
  mcpLogs: { id: string; serverId: string; toolName: string; agentId: string; status: string; latencyMs: number; createdAt: string }[];
  models: AiModelItem[];
  agents: AiAgentItem[];
  workflows: WorkflowDef[];
  workflowRuns: WorkflowRunItem[];
  auditLogs: { id: string; actor: string; role: string; action: string; target: string; outcome: string; detail: string; createdAt: string }[];
  gatewayImmutableRules: string[];
  gatewayPolicies: {
    agentId: string;
    allowedDatabases: string[];
    allowedTables: string[];
    allowedTools: string[];
    permissions: string[];
    requireApprovalForWrite: boolean;
    rateLimitPerMin: number;
  }[];
  gatewayApprovals: { id: string; agentId: string; operationType: string; toolOrResource: string; status: string; createdAt: string }[];
  gatewayLedger: { id: string; agentId: string; operationType: string; toolOrResource: string; decision: string; reason: string; createdAt: string }[];
  multimodalPlugins: { id: string; name: string; modalities: string[]; description: string }[];
  multimodalHistory: { id: string; pluginId: string; confidence: number; summary: string; createdAt: string }[];
  qualityEvaluations: { id: string; domain: string; score: number; passed: boolean; summary: string; createdAt: string }[];
  ragDocuments?: { docId: string; title: string; source: string; chunkCount: number; createdAt: string; preview: string }[];
  memorySessions?: { sessionId: string; turnsCount: number; lastActivity: string }[];
  organizations?: { id: string; slug: string; name: string; planTier: string; maxAgents: number; maxMonthlyTokens: number; createdAt: string }[];
  featureFlags?: { key: string; name: string; description: string; enabled: boolean; rolloutPercent: number; updatedAt: string }[];
  apiKeys?: { id: string; orgId: string; name: string; keyPrefix: string; role: string; scopes: string[]; revoked: boolean; lastUsedAt: string | null; createdAt: string }[];
  webhooks?: { id: string; orgId: string; url: string; events: string[]; enabled: boolean; lastStatus: string; deliveriesCount: number; lastDeliveredAt: string | null; createdAt: string }[];
  platformPlugins?: { id: string; name: string; category: string; version: string; enabled: boolean; capabilities: string[] }[];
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
  const { requestedInfraModule, setRequestedInfraModule } = useSystemStatus();
  const [activeModule, setActiveModule] = useState<ControlModuleId>('ai-control');

  // Strict in-memory operator bearer token only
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

  // Animation Engine Interactive Simulator State
  const [springSpec, setSpringSpec] = useState({ stiffness: 180, damping: 22, mass: 1.0 });
  const springTrajectory = useMemo(() => sampleSpringTrajectory(springSpec, 36), [springSpec]);
  const generatedCss = useMemo(() => buildCssKeyframeCss('kinetixNaturalIn', -48, 0, 0.94, 1), []);

  // Database Intelligence & Registry State
  const [intelDb, setIntelDb] = useState<'studio_core' | 'ai_workflows' | 'audit_security'>('studio_core');
  const [intelSql, setIntelSql] = useState('SELECT id, name, version, size_bytes, updated_at FROM projects ORDER BY updated_at DESC LIMIT 10');
  const [intelOutput, setIntelOutput] = useState<any>(null);
  const [backupTarget, setBackupTarget] = useState<'studio_core' | 'ai_workflows' | 'audit_security'>('studio_core');
  const [dbForm, setDbForm] = useState({
    name: '',
    serviceDomain: 'analytics_cache',
    engine: 'postgresql' as 'postgresql' | 'mysql' | 'sqlite' | 'redis',
    host: '127.0.0.1',
    port: 5432,
    databaseName: 'kinetix_analytics',
    username: 'kinetix_ro',
    poolSize: 10,
    timeoutMs: 4000,
    sslEnabled: false,
    leastPrivilegeRole: 'read_write' as 'read_only' | 'read_write' | 'service_owner',
  });

  // Multimodal State
  const [mmInput, setMmInput] = useState({
    textPrompt: 'Cyberpunk city chase with smooth easing and 35mm lens depth',
    audioDurationSec: 4.5,
    preferredPluginId: '',
  });
  const [mmResult, setMmResult] = useState<any>(null);

  // MCP State
  const [mcpForm, setMcpForm] = useState({
    name: '',
    transport: 'streamable-http' as 'streamable-http' | 'sse' | 'internal',
    endpointUrl: 'https://mcp.example.com/rpc',
    authMode: 'none' as 'none' | 'bearer',
    timeoutMs: 5000,
    maxRetries: 1,
    rateLimitRpm: 60,
  });
  const [mcpInvoke, setMcpInvoke] = useState({
    serverId: 'mcp-kinetix-internal',
    toolName: 'studio.get_db_health',
    agentId: 'agent-studio-director',
    argsJson: '{}',
  });
  const [mcpResult, setMcpResult] = useState<string | null>(null);

  // Model Config State (no client API key input; keys remain server-side)
  const [modelForm, setModelForm] = useState({
    id: 'model-gemini-primary',
    name: 'Gemini Studio Primary',
    provider: 'gemini' as 'gemini' | 'openai' | 'anthropic' | 'ollama',
    modelId: 'gemini-4-hydrogen',
    baseUrl: '',
    temperature: 0.4,
    maxTokens: 4096,
    timeoutMs: 15000,
    monthlyBudgetUsd: 50,
  });

  // Agent & Workflow State
  const [agentForm, setAgentForm] = useState({
    id: 'agent-studio-director',
    name: 'Studio Architecture & Motion Agent',
    roleDescription: 'Inspects project state, validates motion profiles, and coordinates scene audits via MCP.',
    modelConfigId: 'model-gemini-primary',
    allowedMcpIds: 'mcp-kinetix-internal',
    allowedTools: 'studio.list_projects, studio.get_db_health, studio.validate_motion_spec',
    requireHumanApproval: true,
    maxSteps: 6,
  });
  const [wfRunForm, setWfRunForm] = useState({
    workflowId: 'wf-studio-audit',
    agentId: 'agent-studio-director',
    inputJson: '{"scene":"Cyberpunk Chase","targetFps":60}',
    bypassHitl: false,
  });

  // Quality & OpenAPI State
  const [qualityDomain, setQualityDomain] = useState<'animation' | 'multimodal' | 'database'>('animation');
  const [qualityResult, setQualityResult] = useState<any>(null);
  const [qaReport, setQaReport] = useState<QaReport | null>(null);
  const [openApiPreview, setOpenApiPreview] = useState<string | null>(null);

  // MCP Resources/Prompts/RPC & Prometheus Metrics State
  const [mcpRpcForm, setMcpRpcForm] = useState({ method: 'initialize', paramsJson: '{}' });
  const [mcpRpcOutput, setMcpRpcOutput] = useState<string | null>(null);
  const [prometheusText, setPrometheusText] = useState<string | null>(null);

  // RAG & Conversation Memory State
  const [ragDocForm, setRagDocForm] = useState({ title: '', source: 'studio-docs', content: '' });
  const [ragQuery, setRagQuery] = useState('LangGraph HITL MCP bounce elastic');
  const [ragHits, setRagHits] = useState<
    { chunkId: string; docId: string; title: string; source: string; score: number; content: string }[]
  >([]);
  const [memorySessionId, setMemorySessionId] = useState('studio-default');
  const [memoryTurns, setMemoryTurns] = useState<
    { id: string; sessionId: string; role: string; message: string; intent: string | null; createdAt: string }[]
  >([]);
  const [memoryRole, setMemoryRole] = useState<'user' | 'assistant' | 'system'>('user');
  const [memoryMessage, setMemoryMessage] = useState('');

  // Product Platform State (Feature Flags, Scoped API Keys, Webhooks)
  const [flagForm, setFlagForm] = useState({
    key: '',
    name: '',
    description: '',
    rolloutPercent: 100,
    enabled: true,
  });
  const [apiKeyForm, setApiKeyForm] = useState<{ name: string; role: 'viewer' | 'operator' | 'admin' }>({
    name: '',
    role: 'operator',
  });
  const [newIssuedSecret, setNewIssuedSecret] = useState<string | null>(null);
  const [webhookForm, setWebhookForm] = useState({
    url: 'https://hooks.example.com/kinetix',
    eventsCsv: 'workflow.completed, mcp.tool_called',
  });
  const [webhookSigningSecret, setWebhookSigningSecret] = useState<string | null>(null);
  const [webhookPingResult, setWebhookPingResult] = useState<any>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    return headers;
  }, [authToken]);

  const loadMemoryTurns = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/v1/memory/sessions?sessionId=${encodeURIComponent(sessionId)}`);
      if (res.ok) {
        const data = await res.json();
        setMemoryTurns(Array.isArray(data.turns) ? data.turns : []);
      }
    } catch {
      /* ignore network hiccup */
    }
  }, []);

  const refreshData = useCallback(async () => {
    try {
      const [secRes, ovRes] = await Promise.all([
        fetch('/api/v1/security/status', { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} }),
        fetch('/api/v1/overview'),
      ]);
      if (secRes.ok) setSecStatus(await secRes.json());
      if (ovRes.ok) setOverview(await ovRes.json());
    } catch {
      /* status reflected in UI */
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (activeModule === 'rag-memory') {
      loadMemoryTurns(memorySessionId);
    }
  }, [activeModule, memorySessionId, loadMemoryTurns]);

  useEffect(() => {
    if (requestedInfraModule) {
      setActiveModule(requestedInfraModule);
      setRequestedInfraModule(null);
    }
  }, [requestedInfraModule, setRequestedInfraModule]);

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
    es.addEventListener('gateway.decision', onInfraEvent);
    es.addEventListener('copilot_stage', onInfraEvent);
    es.addEventListener('platform.feature_flag_updated', onInfraEvent);
    es.addEventListener('platform.webhook_tested', onInfraEvent);
    es.addEventListener('alert.created', onInfraEvent);
    es.addEventListener('alert.updated', onInfraEvent);
    es.addEventListener('health.changed', onInfraEvent);
    es.addEventListener('registry.updated', onInfraEvent);
    es.addEventListener('outbox.event', onInfraEvent);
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
        setFeedback({ kind: 'err', text: localizeErrorText(json?.error, res.status, json?.code, lang) });
        return null;
      }
      await refreshData();
      return json;
    } catch (err: any) {
      setFeedback({ kind: 'err', text: localizeErrorText(err?.message, 0, 'network_error', lang) });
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
        setAuthError(localizeErrorText(json?.error, res.status, json?.code || 'unauthorized', lang));
        return;
      }
      setAuthToken(json.token);
      setAuthPrincipal({ username: json.username, role: json.role });
      setAuthPass('');
      setFeedback({
        kind: 'ok',
        text:
          lang === 'fa'
            ? `ورود با کاربر «${json.username}» (${json.role}) با موفقیت انجام شد.`
            : `${json.username} (${json.role}) authenticated in memory.`,
      });
    } catch (err: any) {
      setAuthError(localizeErrorText(err?.message, 0, 'network_error', lang));
    }
  };

  const modules: { id: ControlModuleId; label: string; icon: React.ComponentType<{ className?: string }>; count?: number }[] = useMemo(
    () => [
      { id: 'ai-control', label: t('infraTabAiControl'), icon: Shield, count: overview?.gatewayPolicies.length },
      { id: 'arch-graph', label: t('infraTabArchGraph'), icon: Network },
      { id: 'animation-engine', label: t('infraTabAnimEngine'), icon: Sliders },
      { id: 'multimodal', label: t('infraTabMultimodal'), icon: Layers, count: overview?.multimodalPlugins.length },
      { id: 'db-intel', label: t('infraTabDbIntel'), icon: Database, count: overview?.databases.length },
      { id: 'agents-workflows', label: t('infraTabAgentsWorkflows'), icon: Bot, count: overview?.agents.length },
      { id: 'mcp', label: t('infraTabMcp'), icon: Plug, count: overview?.mcpServers.length },
      { id: 'rag-memory', label: t('infraTabRagMemory'), icon: BookOpen, count: overview?.ragDocuments?.length },
      { id: 'models', label: t('infraTabModels'), icon: Cpu, count: overview?.models.length },
      { id: 'platform', label: t('infraTabPlatform'), icon: Boxes, count: overview?.featureFlags?.length },
      { id: 'quality', label: t('infraTabQuality'), icon: Award, count: overview?.qualityEvaluations.length },
      { id: 'security-audit', label: t('infraTabSecurityAudit'), icon: ShieldCheck, count: overview?.auditLogs.length },
      { id: 'alerts', label: t('infraTabAlerts'), icon: ShieldAlert },
      { id: 'health', label: t('infraTabHealth'), icon: HeartPulse },
      { id: 'performance', label: t('infraTabPerformance'), icon: Gauge },
    ],
    [overview, t]
  );

  const statusTone = (st: string) => {
    const s = st.toLowerCase();
    if (['connected', 'ready', 'completed', 'aligned', 'ok', 'pass', 'success', 'allowed', 'enforced', 'approved'].includes(s)) {
      return 'text-[#85AFA1] border-[#85AFA1]/35 bg-[#3B6D5F]/20';
    }
    if (['awaiting_approval', 'pending', 'warn', 'proxied', 'embedded-control-plane', 'requires_approval'].includes(s)) {
      return 'text-[#C9AD7D] border-[#C9AD7D]/35 bg-[#C9AD7D]/15';
    }
    if (['error', 'fail', 'denied', 'rejected', 'blocked'].includes(s)) {
      return 'text-red-300 border-red-400/35 bg-red-500/15';
    }
    return 'text-[#9099A6] border-[#353C46] bg-[#23272F]';
  };

  return (
    <div dir={dir} className="flex-1 h-full overflow-hidden flex flex-col bg-[#202329] text-[#D5DAE2]">
      {/* Header & Operator Session Bar */}
      <header className="shrink-0 border-b border-[#353C46] bg-[#23272F] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-[#D5DAE2] tracking-tight">{t('pageInfraTitle')}</h1>
          <p className="text-xs text-[#9099A6] mt-0.5">{t('pageInfraDesc')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-2.5 py-1.5 rounded border border-[#353C46] bg-[#292E36] flex items-center gap-2 text-[11px] text-[#D5DAE2] tabular-nums">
            <Activity className={`w-3.5 h-3.5 ${sseConnected ? 'text-[#85AFA1]' : 'text-[#9099A6]'}`} />
            <span>{t('infraSseLive')}</span>
            <span className="text-[#9099A6] font-mono">({sseEventsCount})</span>
          </div>

          <button
            onClick={refreshData}
            className="px-2.5 py-1.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-xs text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('checkHealthBtn')}</span>
          </button>

          {authPrincipal ? (
            <div className="px-3 py-1.5 rounded border border-[#85AFA1]/35 bg-[#3B6D5F]/20 flex items-center gap-3 text-xs">
              <span className="text-[#85AFA1] font-semibold flex items-center gap-1.5 whitespace-nowrap">
                <Lock className="w-3.5 h-3.5" />
                {t('infraAuthSignedIn')}: {authPrincipal.username} ({authPrincipal.role})
              </span>
              <button
                onClick={() => {
                  setAuthToken(null);
                  setAuthPrincipal(null);
                }}
                className="text-[#D5DAE2] hover:text-white flex items-center gap-1 whitespace-nowrap"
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
                className="w-24 bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none focus:border-[#4B6B9B]"
              />
              <input
                type="password"
                value={authPass}
                onChange={(e) => setAuthPass(e.target.value)}
                placeholder={t('infraAuthPassPlaceholder')}
                className="w-40 bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none focus:border-[#4B6B9B]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                {secStatus?.needsBootstrap ? t('infraAuthClaimBtn') : t('infraAuthLoginBtn')}
              </button>
            </form>
          )}
        </div>
      </header>

      {(authError || feedback) && (
        <div
          className={`shrink-0 px-6 py-2 text-xs border-b border-[#353C46] flex items-center justify-between ${
            authError || feedback?.kind === 'err'
              ? 'bg-red-500/10 text-red-300'
              : 'bg-[#3B6D5F]/20 text-[#85AFA1]'
          }`}
        >
          <span>{authError || feedback?.text}</span>
          <button
            onClick={() => {
              setAuthError(null);
              setFeedback(null);
            }}
            className="text-[#9099A6] hover:text-[#D5DAE2] text-[11px]"
          >
            {t('done')}
          </button>
        </div>
      )}

      {/* 10-Module Navigation + Content */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        <aside className="w-56 shrink-0 border-e border-[#353C46] bg-[#23272F] overflow-y-auto p-3 flex flex-col gap-1">
          {modules.map((m) => {
            const Icon = m.icon;
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                onClick={() => setActiveModule(m.id)}
                className={`w-full px-3 py-2 rounded text-xs flex items-center justify-between border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#4B6B9B]/20 border-[#4B6B9B]/50 text-[#D5DAE2] font-semibold'
                    : 'border-transparent text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#292E36]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#89A2CE]' : 'text-[#9099A6]'}`} />
                  <span className="truncate">{m.label}</span>
                </span>
                {typeof m.count === 'number' && (
                  <span className="text-[11px] font-mono tabular-nums text-[#9099A6]">{m.count}</span>
                )}
              </button>
            );
          })}
        </aside>

        <main className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* MODULE 1: AI EXECUTION GATEWAY & POLICIES */}
          {activeModule === 'ai-control' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabAiControl')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Central governance layer enforcing agent tool ACLs, table scoping, SQL injection guards, and HITL approvals.
                </p>
              </div>

              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                <div className="font-semibold text-[#C9AD7D]">Immutable Gateway Safety Invariants</div>
                <div className="flex flex-wrap gap-2">
                  {(overview?.gatewayImmutableRules || []).map((rule, i) => (
                    <span key={i} className="px-2.5 py-1 rounded bg-[#23272F] border border-[#353C46] text-[#D5DAE2] text-[11px]">
                      {rule}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(overview?.gatewayPolicies || []).map((pol) => (
                  <div key={pol.agentId} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#89A2CE]">{pol.agentId}</span>
                      <span className="px-2 py-0.5 rounded bg-[#23272F] border border-[#353C46] text-[10px] font-mono text-[#B194BF]">
                        {pol.rateLimitPerMin}/min
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9099A6]">
                      DBs: <span className="font-mono text-[#D5DAE2]">{pol.allowedDatabases.join(', ')}</span>
                    </div>
                    <div className="text-[11px] text-[#9099A6]">
                      Tables: <span className="font-mono text-[#D5DAE2]">{pol.allowedTables.join(', ')}</span>
                    </div>
                    <div className="text-[11px] text-[#9099A6]">
                      Permissions: <span className="font-mono text-[#85AFA1]">{pol.permissions.join(' · ')}</span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Approval Queue */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                  Gateway Approval Queue ({overview?.gatewayApprovals.length ?? 0})
                </div>
                <div className="divide-y divide-[#353C46]">
                  {(overview?.gatewayApprovals || []).length === 0 ? (
                    <div className="p-4 text-xs text-[#9099A6]">No pending approval tickets.</div>
                  ) : (
                    overview?.gatewayApprovals.map((ap) => (
                      <div key={ap.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-mono text-[#89A2CE]">{ap.agentId}</span>
                          <span className="ms-2 text-[#D5DAE2]">{ap.toolOrResource}</span>
                          <span className={`ms-2 px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(ap.status)}`}>
                            {ap.status}
                          </span>
                        </div>
                        {ap.status === 'pending' && (
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() =>
                                callMutation(`gw-app-${ap.id}`, `/api/v1/gateway/approvals/${encodeURIComponent(ap.id)}/resolve`, 'POST', {
                                  approved: true,
                                })
                              }
                              className="px-2.5 py-1 rounded bg-[#3B6D5F] hover:bg-[#3B6D5F]/80 text-white text-[11px] font-medium"
                            >
                              {t('infraApproveBtn')}
                            </button>
                            <button
                              onClick={() =>
                                callMutation(`gw-rej-${ap.id}`, `/api/v1/gateway/approvals/${encodeURIComponent(ap.id)}/resolve`, 'POST', {
                                  approved: false,
                                })
                              }
                              className="px-2.5 py-1 rounded bg-red-500/20 border border-red-400/40 text-red-300 text-[11px] font-medium"
                            >
                              {t('infraRejectBtn')}
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Execution Ledger */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                  Recent Gateway Audit Ledger
                </div>
                <div className="divide-y divide-[#353C46] max-h-64 overflow-y-auto">
                  {(overview?.gatewayLedger || []).map((entry) => (
                    <div key={entry.id} className="px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[#89A2CE]">{entry.agentId}</span>
                        <span className="ms-2 text-[#D5DAE2]">{entry.toolOrResource}</span>
                        {entry.reason && <span className="ms-2 text-[#9099A6]">— {entry.reason}</span>}
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono shrink-0 ${statusTone(entry.decision)}`}>
                        {entry.decision}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* MODULE 2: ADVANCED ANIMATION ENGINE LAB */}
          {activeModule === 'animation-engine' && (
            <div className="space-y-6 max-w-5xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabAnimEngine')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Physics spring solver, GPU-composited @keyframes synthesizer, and concurrent property arbitration.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#9099A6]">Spring Stiffness (k)</span>
                    <span className="font-mono tabular-nums text-[#89A2CE]">{springSpec.stiffness}</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={450}
                    value={springSpec.stiffness}
                    onChange={(e) => setSpringSpec((p) => ({ ...p, stiffness: Number(e.target.value) }))}
                    className="w-full accent-[#4B6B9B]"
                  />
                </div>
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#9099A6]">Damping (c)</span>
                    <span className="font-mono tabular-nums text-[#85AFA1]">{springSpec.damping}</span>
                  </div>
                  <input
                    type="range"
                    min={6}
                    max={60}
                    value={springSpec.damping}
                    onChange={(e) => setSpringSpec((p) => ({ ...p, damping: Number(e.target.value) }))}
                    className="w-full accent-[#3B6D5F]"
                  />
                </div>
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-[#9099A6]">Mass (m)</span>
                    <span className="font-mono tabular-nums text-[#C9AD7D]">{springSpec.mass.toFixed(1)}</span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={3.0}
                    step={0.1}
                    value={springSpec.mass}
                    onChange={(e) => setSpringSpec((p) => ({ ...p, mass: Number(e.target.value) }))}
                    className="w-full accent-[#C9AD7D]"
                  />
                </div>
              </div>

              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3">
                <div className="text-xs font-semibold text-[#D5DAE2]">Spring Settling Curve (36 frames @ 60fps)</div>
                <svg viewBox="0 0 600 140" className="w-full h-36 bg-[#18191D] rounded border border-[#353C46]">
                  <line x1="0" y1="40" x2="600" y2="40" stroke="#353C46" strokeDasharray="4 4" />
                  <polyline
                    fill="none"
                    stroke="#89A2CE"
                    strokeWidth="2.5"
                    points={springTrajectory
                      .map((pt, i) => `${(i / (springTrajectory.length - 1)) * 580 + 10},${125 - pt.value * 85}`)
                      .join(' ')}
                  />
                </svg>
                <pre className="bg-[#202329] border border-[#353C46] rounded p-3 text-[11px] font-mono text-[#85AFA1] overflow-x-auto">
                  {generatedCss}
                </pre>
              </div>
            </div>
          )}

          {/* MODULE 3: MULTIMODAL AI PIPELINE */}
          {activeModule === 'multimodal' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabMultimodal')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Coordinate Text, Scene Context, and Audio Beat cues through Gateway-governed multimodal plugins.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(overview?.multimodalPlugins || []).map((pl) => (
                  <div key={pl.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                    <div className="font-semibold text-[#D5DAE2]">{pl.name}</div>
                    <div className="font-mono text-[10px] text-[#B194BF]">{pl.modalities.join(' · ')}</div>
                    <p className="text-[#9099A6] text-[11px]">{pl.description}</p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('mm-run', '/api/v1/multimodal/analyze', 'POST', {
                    preferredPluginId: mmInput.preferredPluginId || undefined,
                    agentId: 'agent-studio-director',
                    bundle: {
                      textPrompt: mmInput.textPrompt,
                      audioDurationSec: Number(mmInput.audioDurationSec),
                    },
                  });
                  if (r?.result) {
                    setMmResult(r.result);
                    setFeedback({ kind: 'ok', text: `Multimodal pipeline completed (${r.result.pluginId}).` });
                  }
                }}
                className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <input
                  value={mmInput.textPrompt}
                  onChange={(e) => setMmInput((p) => ({ ...p, textPrompt: e.target.value }))}
                  placeholder="Scene / Prompt Description"
                  className="md:col-span-2 bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <input
                  type="number"
                  step="0.5"
                  value={mmInput.audioDurationSec}
                  onChange={(e) => setMmInput((p) => ({ ...p, audioDurationSec: Number(e.target.value) }))}
                  placeholder="Audio Duration (sec)"
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Analyze Multimodal</span>
                </button>
              </form>

              {mmResult && (
                <pre className="bg-[#23272F] border border-[#353C46] rounded-lg p-4 text-[11px] font-mono text-[#89A2CE] overflow-x-auto">
                  {JSON.stringify(mmResult, null, 2)}
                </pre>
              )}
            </div>
          )}

          {/* MODULE 4: DATABASE INTELLIGENCE & SERVICE DATABASES */}
          {activeModule === 'db-intel' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabDbIntel')}</h2>
                  <p className="text-xs text-[#9099A6]">
                    Isolated service databases, schema inspection, quality auditing, read-only SQL analytics, and verified backups.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    disabled={busyAction === 'migrate'}
                    onClick={async () => {
                      const r = await callMutation('migrate', '/api/v1/databases/migrate', 'POST', {});
                      if (r) setFeedback({ kind: 'ok', text: 'Schema migrations verified across service DBs.' });
                    }}
                    className="px-3 py-1.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-xs font-medium text-[#D5DAE2] flex items-center gap-1.5"
                  >
                    <Wrench className="w-3.5 h-3.5 text-[#89A2CE]" />
                    <span>{t('infraMigrateBtn')}</span>
                  </button>
                  <select
                    value={backupTarget}
                    onChange={(e) => setBackupTarget(e.target.value as any)}
                    className="bg-[#292E36] border border-[#353C46] rounded px-2 py-1.5 text-xs text-[#D5DAE2]"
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
                    className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-xs font-semibold text-white flex items-center gap-1.5"
                  >
                    <HardDriveDownload className="w-3.5 h-3.5" />
                    <span>{t('infraBackupBtn')}</span>
                  </button>
                </div>
              </div>

              {/* Safe DB Intelligence Inspector */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#D5DAE2]">Database Intelligence & Safe Read-Only SQL</span>
                  <div className="flex items-center gap-2">
                    <select
                      value={intelDb}
                      onChange={(e) => setIntelDb(e.target.value as any)}
                      className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1 text-[#D5DAE2]"
                    >
                      <option value="studio_core">studio_core</option>
                      <option value="ai_workflows">ai_workflows</option>
                      <option value="audit_security">audit_security</option>
                    </select>
                    <button
                      onClick={async () => {
                        const r = await callMutation('db-schema', '/api/v1/db-intel/schema', 'POST', { serviceDb: intelDb });
                        if (r?.schema) setIntelOutput(r.schema);
                      }}
                      className="px-2.5 py-1 rounded bg-[#23272F] hover:bg-[#323842] border border-[#353C46] text-[#89A2CE]"
                    >
                      Inspect Schema
                    </button>
                    <button
                      onClick={async () => {
                        const r = await callMutation('db-analyze', '/api/v1/db-intel/analyze', 'POST', { serviceDb: intelDb });
                        if (r?.analysis) setIntelOutput(r.analysis);
                      }}
                      className="px-2.5 py-1 rounded bg-[#23272F] hover:bg-[#323842] border border-[#353C46] text-[#85AFA1]"
                    >
                      Quality Audit
                    </button>
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    value={intelSql}
                    onChange={(e) => setIntelSql(e.target.value)}
                    className="flex-1 bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 font-mono text-[#D5DAE2]"
                  />
                  <button
                    onClick={async () => {
                      const r = await callMutation('db-query', '/api/v1/db-intel/query', 'POST', {
                        serviceDb: intelDb,
                        sql: intelSql,
                      });
                      if (r?.queryResult) setIntelOutput(r.queryResult);
                    }}
                    className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold whitespace-nowrap"
                  >
                    Run SELECT
                  </button>
                </div>
                {intelOutput && (
                  <pre className="bg-[#202329] border border-[#353C46] rounded p-3 text-[11px] font-mono text-[#89A2CE] max-h-60 overflow-auto">
                    {JSON.stringify(intelOutput, null, 2)}
                  </pre>
                )}
              </div>

              {/* Service DB Table */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                <table className="w-full text-xs text-start">
                  <thead className="bg-[#23272F] border-b border-[#353C46] text-[#9099A6]">
                    <tr>
                      <th className="px-4 py-2.5 text-start font-medium">Name / Domain</th>
                      <th className="px-4 py-2.5 text-start font-medium">Engine</th>
                      <th className="px-4 py-2.5 text-start font-medium">Endpoint</th>
                      <th className="px-4 py-2.5 text-start font-medium">Status</th>
                      <th className="px-4 py-2.5 text-end font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#353C46]">
                    {(overview?.databases || []).map((db) => (
                      <tr key={db.id} className="hover:bg-[#23272F]/60">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#D5DAE2]">{db.name}</div>
                          <div className="text-[11px] text-[#9099A6] font-mono">{db.serviceDomain}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#89A2CE] uppercase">{db.engine}</td>
                        <td className="px-4 py-3 font-mono text-[#D5DAE2]">
                          {db.host}:{db.port} / {db.databaseName}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded border text-[11px] font-mono tabular-nums ${statusTone(db.lastStatus)}`}>
                            {db.lastStatus}
                            {db.lastLatencyMs !== null ? ` (${db.lastLatencyMs}ms)` : ''}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-end space-x-2">
                          <button
                            onClick={() => callMutation(`test-db-${db.id}`, `/api/v1/databases/${encodeURIComponent(db.id)}/test`, 'POST')}
                            className="px-2.5 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-[#D5DAE2]"
                          >
                            {t('infraTestConnBtn')}
                          </button>
                          {!db.isBuiltin && (
                            <button
                              onClick={() => callMutation(`del-db-${db.id}`, `/api/v1/databases/${encodeURIComponent(db.id)}`, 'DELETE')}
                              className="p-1.5 rounded border border-red-400/35 text-red-300 hover:bg-red-500/10 inline-flex"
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

              {/* Register External Read-Only / Service DB Connection (without client password storage) */}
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
                    setDbForm((p) => ({ ...p, name: '' }));
                  }
                }}
                className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <div className="md:col-span-4 font-semibold text-[#D5DAE2]">Register Service Database Connection</div>
                <input
                  required
                  placeholder="Connection Name"
                  value={dbForm.name}
                  onChange={(e) => setDbForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <input
                  required
                  placeholder="Service Domain"
                  value={dbForm.serviceDomain}
                  onChange={(e) => setDbForm((p) => ({ ...p, serviceDomain: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <input
                  required
                  placeholder="Host"
                  value={dbForm.host}
                  onChange={(e) => setDbForm((p) => ({ ...p, host: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <button type="submit" className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>

              {/* Backups */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                  Hot Backup Snapshots
                </div>
                <div className="divide-y divide-[#353C46]">
                  {(overview?.backups || []).map((b) => (
                    <div key={b.fileName} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-mono text-[#D5DAE2]">{b.fileName}</span>
                        <span className="ms-3 text-[#9099A6] font-mono tabular-nums">
                          {(b.sizeBytes / 1024).toFixed(1)} KB · {b.serviceDb}
                        </span>
                      </div>
                      <button
                        onClick={() => callMutation(`restore-${b.fileName}`, '/api/v1/databases/restore', 'POST', { fileName: b.fileName })}
                        className="px-2.5 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-[#85AFA1] flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t('infraRestoreBtn')}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* MODULE 5: AGENTS & LANGGRAPH WORKFLOWS */}
          {activeModule === 'agents-workflows' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabAgentsWorkflows')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Configure studio agents, allowed MCP/tool scopes, and run checkpointed LangGraph workflows with HITL gates.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(overview?.agents || []).map((ag) => (
                  <div key={ag.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-[#D5DAE2]">{ag.name}</div>
                        <div className="text-[11px] text-[#9099A6]">
                          {(ag.allowedMcpIds || ag.allowedMcpServers || []).join(', ') || 'No MCP servers'}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-[#23272F] border border-[#353C46] text-[#89A2CE] font-mono text-[10px]">
                        {ag.modelConfigId}
                      </span>
                    </div>
                    <p className="text-[#9099A6]">{ag.roleDescription || ag.systemPrompt || ag.roleTitle}</p>
                    <div className="text-[11px] font-mono text-[#9099A6]">
                      HITL: {ag.requireHumanApproval ? 'enabled' : 'bypass'} · maxSteps: {ag.maxSteps}
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('save-agent', '/api/v1/agents', 'POST', {
                    ...agentForm,
                    allowedMcpIds: agentForm.allowedMcpIds.split(',').map((s) => s.trim()).filter(Boolean),
                    allowedTools: agentForm.allowedTools.split(',').map((s) => s.trim()).filter(Boolean),
                  });
                  if (r?.agent) setFeedback({ kind: 'ok', text: `Saved agent: ${r.agent.name}` });
                }}
                className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <input
                  required
                  value={agentForm.name}
                  onChange={(e) => setAgentForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <input
                  value={agentForm.allowedTools}
                  onChange={(e) => setAgentForm((p) => ({ ...p, allowedTools: e.target.value }))}
                  className="md:col-span-2 bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                />
                <button type="submit" className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>

              {/* Launch Workflow */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                <select
                  value={wfRunForm.workflowId}
                  onChange={(e) => setWfRunForm((p) => ({ ...p, workflowId: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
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
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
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
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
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
                    await callMutation('run-wf', '/api/v1/workflows/run', 'POST', {
                      workflowId: wfRunForm.workflowId,
                      agentId: wfRunForm.agentId,
                      input: parsed,
                      bypassHitl: wfRunForm.bypassHitl,
                    });
                  }}
                  className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{t('infraStartRunBtn')}</span>
                </button>
              </div>

              {(overview?.workflowRuns || []).map((run) => (
                <div key={run.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[#D5DAE2]">
                      {run.workflowId} · {run.id.slice(0, 8)}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(run.status)}`}>
                        {run.status}
                      </span>
                      {run.status === 'awaiting_approval' && (
                        <>
                          <button
                            onClick={() =>
                              callMutation(`approve-${run.id}`, `/api/v1/workflows/runs/${encodeURIComponent(run.id)}/resolve`, 'POST', {
                                approved: true,
                              })
                            }
                            className="px-2.5 py-1 rounded bg-[#3B6D5F] text-white font-semibold"
                          >
                            {t('infraApproveBtn')}
                          </button>
                          <button
                            onClick={() =>
                              callMutation(`reject-${run.id}`, `/api/v1/workflows/runs/${encodeURIComponent(run.id)}/resolve`, 'POST', {
                                approved: false,
                              })
                            }
                            className="px-2.5 py-1 rounded bg-red-500/20 border border-red-400/40 text-red-300 font-semibold"
                          >
                            {t('infraRejectBtn')}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* MODULE 6: MCP SERVER HUB */}
          {activeModule === 'mcp' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabMcp')}</h2>
                <p className="text-xs text-[#9099A6]">
                  MCP JSON-RPC 2.0 server hub with tool discovery, MCP Resources & Prompts, agent ACLs, and live execution.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {(overview?.mcpServers || []).map((srv) => {
                  const toolsList = srv.tools || srv.discoveredTools || [];
                  const resourcesList = srv.resources || [];
                  const promptsList = srv.prompts || [];
                  const endpointLabel = srv.endpointUrl || srv.endpoint || '';
                  return (
                  <div key={srv.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-[#D5DAE2]">{srv.name}</div>
                        <div className="font-mono text-[11px] text-[#9099A6]">{endpointLabel}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${statusTone(srv.lastStatus)}`}>
                        {srv.lastStatus}
                      </span>
                    </div>
                    <div className="bg-[#202329] border border-[#353C46] rounded p-2.5 space-y-1">
                      <div className="text-[10px] uppercase tracking-wider text-[#9099A6] mb-1">
                        Tools ({toolsList.length})
                      </div>
                      {toolsList.length === 0 ? (
                        <div className="text-[11px] text-[#9099A6]">No tools discovered yet. Run Probe Handshake.</div>
                      ) : (
                        toolsList.map((tool) => (
                          <div key={tool.name} className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[#89A2CE]">{tool.name}</span>
                            <span className="text-[#9099A6] truncate">{tool.description}</span>
                          </div>
                        ))
                      )}
                    </div>
                    {(resourcesList.length > 0 || promptsList.length > 0) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="bg-[#202329] border border-[#353C46] rounded p-2.5 space-y-1.5">
                          <div className="text-[10px] uppercase tracking-wider text-[#9099A6]">
                            Resources ({resourcesList.length})
                          </div>
                          {resourcesList.map((res) => (
                            <div key={res.uri} className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] text-[#85AFA1] truncate">{res.uri}</span>
                              <button
                                onClick={async () => {
                                  const r = await callMutation(`mcp-res-${res.uri}`, '/api/v1/mcp/resources/read', 'POST', {
                                    serverId: srv.id,
                                    uri: res.uri,
                                  });
                                  if (r?.resource) setMcpResult(JSON.stringify(r.resource, null, 2));
                                }}
                                className="px-2 py-0.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-[10px] text-[#D5DAE2] shrink-0"
                              >
                                {t('infraMcpReadBtn')}
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="bg-[#202329] border border-[#353C46] rounded p-2.5 space-y-1.5">
                          <div className="text-[10px] uppercase tracking-wider text-[#9099A6]">
                            Prompts ({promptsList.length})
                          </div>
                          {promptsList.map((pr) => (
                            <div key={pr.name} className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[11px] text-[#C9AD7D] truncate">{pr.name}</span>
                              <button
                                onClick={async () => {
                                  const r = await callMutation(`mcp-pr-${pr.name}`, '/api/v1/mcp/prompts/get', 'POST', {
                                    serverId: srv.id,
                                    name: pr.name,
                                    arguments: { sceneName: 'Active Studio Scene', layerId: 'hero-rig' },
                                  });
                                  if (r?.prompt) setMcpResult(JSON.stringify(r.prompt, null, 2));
                                }}
                                className="px-2 py-0.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-[10px] text-[#D5DAE2] shrink-0"
                              >
                                {t('infraMcpPromptBtn')}
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => callMutation(`probe-${srv.id}`, `/api/v1/mcp/servers/${encodeURIComponent(srv.id)}/probe`, 'POST')}
                        className="px-2.5 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-[#D5DAE2]"
                      >
                        Probe Handshake
                      </button>
                      {!srv.isInternal && (
                        <button
                          onClick={() => callMutation(`del-mcp-${srv.id}`, `/api/v1/mcp/servers/${encodeURIComponent(srv.id)}`, 'DELETE')}
                          className="p-1.5 rounded border border-red-400/35 text-red-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  );
                })}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await callMutation('add-mcp', '/api/v1/mcp/servers', 'POST', mcpForm);
                  if (r?.server) {
                    setFeedback({ kind: 'ok', text: `Registered MCP server: ${r.server.name}` });
                    setMcpForm((p) => ({ ...p, name: '' }));
                  }
                }}
                className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <input
                  required
                  placeholder="Server Name"
                  value={mcpForm.name}
                  onChange={(e) => setMcpForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <input
                  required
                  placeholder="HTTPS Endpoint URI"
                  value={mcpForm.endpointUrl}
                  onChange={(e) => setMcpForm((p) => ({ ...p, endpointUrl: e.target.value }))}
                  className="md:col-span-2 bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <button type="submit" className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>

              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs">
                <div className="font-semibold text-[#D5DAE2]">Interactive MCP Tool Runner</div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={mcpInvoke.serverId}
                    onChange={(e) => setMcpInvoke((p) => ({ ...p, serverId: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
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
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                  />
                  <input
                    value={mcpInvoke.argsJson}
                    onChange={(e) => setMcpInvoke((p) => ({ ...p, argsJson: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                  />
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
                    className="px-4 py-2 rounded bg-[#3B6D5F] hover:bg-[#3B6D5F]/85 text-white font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Invoke Tool</span>
                  </button>
                </div>
                {mcpResult && (
                  <pre className="bg-[#202329] border border-[#353C46] rounded p-3 text-[11px] font-mono text-[#85AFA1] overflow-x-auto max-h-64">
                    {mcpResult}
                  </pre>
                )}
              </div>

              {/* Native JSON-RPC 2.0 Inspector */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs">
                <div className="font-semibold text-[#D5DAE2] flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-[#89A2CE]" />
                  <span>Native MCP JSON-RPC 2.0 Console (/api/v1/mcp/rpc)</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                  <select
                    value={mcpRpcForm.method}
                    onChange={(e) => {
                      const m = e.target.value;
                      const preset =
                        m === 'resources/read'
                          ? '{"uri":"kinetix://motion/interpolations"}'
                          : m === 'prompts/get'
                          ? '{"name":"motion_easing_refactor","arguments":{"layerId":"hero-rig"}}'
                          : m === 'tools/call'
                          ? '{"name":"studio.rag_search","arguments":{"query":"LangGraph HITL"}}'
                          : '{}';
                      setMcpRpcForm({ method: m, paramsJson: preset });
                    }}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                  >
                    <option value="initialize">initialize</option>
                    <option value="tools/list">tools/list</option>
                    <option value="tools/call">tools/call</option>
                    <option value="resources/list">resources/list</option>
                    <option value="resources/read">resources/read</option>
                    <option value="prompts/list">prompts/list</option>
                    <option value="prompts/get">prompts/get</option>
                  </select>
                  <input
                    value={mcpRpcForm.paramsJson}
                    onChange={(e) => setMcpRpcForm((p) => ({ ...p, paramsJson: e.target.value }))}
                    className="md:col-span-2 bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                  />
                  <button
                    onClick={async () => {
                      let paramsObj = {};
                      try {
                        paramsObj = JSON.parse(mcpRpcForm.paramsJson || '{}');
                      } catch {
                        setFeedback({ kind: 'err', text: 'Invalid JSON-RPC params' });
                        return;
                      }
                      const r = await callMutation('mcp-rpc', '/api/v1/mcp/rpc', 'POST', {
                        jsonrpc: '2.0',
                        id: Date.now(),
                        method: mcpRpcForm.method,
                        params: paramsObj,
                      });
                      if (r) setMcpRpcOutput(JSON.stringify(r, null, 2));
                    }}
                    className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold"
                  >
                    {t('infraMcpRpcRunBtn')}
                  </button>
                </div>
                {mcpRpcOutput && (
                  <pre className="bg-[#202329] border border-[#353C46] rounded p-3 text-[11px] font-mono text-[#89A2CE] overflow-x-auto max-h-64">
                    {mcpRpcOutput}
                  </pre>
                )}
              </div>
            </div>
          )}

          {/* MODULE 6B: RAG VECTOR KNOWLEDGE & CONVERSATION MEMORY */}
          {activeModule === 'rag-memory' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabRagMemory')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Document chunking, TF-IDF cosine vector retrieval, and persistent multi-turn conversation context.
                </p>
              </div>

              {/* Semantic Search */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs">
                <div className="font-semibold text-[#D5DAE2] flex items-center gap-2">
                  <Search className="w-4 h-4 text-[#89A2CE]" />
                  <span>{t('infraRagSearchBtn')}</span>
                </div>
                <div className="flex gap-2">
                  <input
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    placeholder="Query vector index (e.g. LangGraph checkpoints, bounce curve, RBAC)..."
                    className="flex-1 bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                  />
                  <button
                    onClick={async () => {
                      const r = await callMutation('rag-search', '/api/v1/rag/search', 'POST', {
                        query: ragQuery,
                        topK: 5,
                      });
                      if (r?.hits) setRagHits(r.hits);
                    }}
                    className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold whitespace-nowrap"
                  >
                    {t('infraRagSearchBtn')}
                  </button>
                </div>
                {ragHits.length > 0 && (
                  <div className="divide-y divide-[#353C46] bg-[#202329] border border-[#353C46] rounded">
                    {ragHits.map((hit) => (
                      <div key={hit.chunkId} className="p-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#89A2CE]">{hit.title}</span>
                          <span className="font-mono tabular-nums text-[11px] text-[#85AFA1]">
                            score {hit.score.toFixed(4)} · {hit.source}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#D5DAE2] leading-relaxed">{hit.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Ingest Document + Indexed List */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await callMutation('rag-ingest', '/api/v1/rag/documents', 'POST', ragDocForm);
                    if (r?.docId) {
                      setFeedback({ kind: 'ok', text: `Indexed "${ragDocForm.title}" (${r.chunksIndexed} chunks).` });
                      setRagDocForm({ title: '', source: 'studio-docs', content: '' });
                    }
                  }}
                  className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs"
                >
                  <div className="font-semibold text-[#D5DAE2]">{t('infraRagIngestBtn')}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      required
                      placeholder="Document Title"
                      value={ragDocForm.title}
                      onChange={(e) => setRagDocForm((p) => ({ ...p, title: e.target.value }))}
                      className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                    />
                    <input
                      placeholder="Source Tag"
                      value={ragDocForm.source}
                      onChange={(e) => setRagDocForm((p) => ({ ...p, source: e.target.value }))}
                      className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                    />
                  </div>
                  <textarea
                    required
                    rows={4}
                    placeholder="Knowledge text to chunk & vectorize..."
                    value={ragDocForm.content}
                    onChange={(e) => setRagDocForm((p) => ({ ...p, content: e.target.value }))}
                    className="w-full bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded bg-[#3B6D5F] hover:bg-[#3B6D5F]/85 text-white font-semibold"
                  >
                    {t('infraRagIngestBtn')}
                  </button>
                </form>

                <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden text-xs">
                  <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] font-semibold text-[#D5DAE2]">
                    Indexed Knowledge Documents ({overview?.ragDocuments?.length ?? 0})
                  </div>
                  <div className="divide-y divide-[#353C46] max-h-72 overflow-y-auto">
                    {(overview?.ragDocuments || []).map((doc) => (
                      <div key={doc.docId} className="p-3 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-[#D5DAE2] truncate">{doc.title}</div>
                          <div className="text-[11px] font-mono text-[#9099A6] tabular-nums">
                            {doc.source} · {doc.chunkCount} chunks
                          </div>
                          <p className="text-[11px] text-[#9099A6] truncate mt-0.5">{doc.preview}</p>
                        </div>
                        <button
                          onClick={() =>
                            callMutation(`del-doc-${doc.docId}`, `/api/v1/rag/documents/${encodeURIComponent(doc.docId)}`, 'DELETE')
                          }
                          className="p-1.5 rounded border border-red-400/35 text-red-300 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Persistent Conversation Memory */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#D5DAE2] flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-[#85AFA1]" />
                    <span>Conversation Memory Session</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      value={memorySessionId}
                      onChange={(e) => setMemorySessionId(e.target.value)}
                      className="w-44 bg-[#202329] border border-[#353C46] rounded px-2.5 py-1 font-mono text-[#D5DAE2]"
                    />
                    <button
                      onClick={async () => {
                        const r = await callMutation(
                          `clr-mem-${memorySessionId}`,
                          `/api/v1/memory/sessions/${encodeURIComponent(memorySessionId)}`,
                          'DELETE'
                        );
                        if (r) {
                          setMemoryTurns([]);
                          setFeedback({ kind: 'ok', text: `Cleared memory session "${memorySessionId}".` });
                        }
                      }}
                      className="px-2.5 py-1 rounded border border-red-400/35 text-red-300 hover:bg-red-500/10"
                    >
                      {t('infraMemoryClearBtn')}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <select
                    value={memoryRole}
                    onChange={(e) => setMemoryRole(e.target.value as any)}
                    className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-[#D5DAE2]"
                  >
                    <option value="user">user</option>
                    <option value="assistant">assistant</option>
                    <option value="system">system</option>
                  </select>
                  <input
                    value={memoryMessage}
                    onChange={(e) => setMemoryMessage(e.target.value)}
                    placeholder="Store persistent memory turn..."
                    className="flex-1 min-w-48 bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2]"
                  />
                  <button
                    onClick={async () => {
                      const r = await callMutation('mem-append', '/api/v1/memory/turns', 'POST', {
                        sessionId: memorySessionId,
                        role: memoryRole,
                        message: memoryMessage,
                      });
                      if (r?.turn) {
                        setMemoryMessage('');
                        await loadMemoryTurns(memorySessionId);
                      }
                    }}
                    className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold"
                  >
                    {t('infraMemoryAppendBtn')}
                  </button>
                </div>

                <div className="bg-[#202329] border border-[#353C46] rounded divide-y divide-[#353C46] max-h-56 overflow-y-auto">
                  {memoryTurns.length === 0 ? (
                    <div className="p-3 text-[#9099A6]">No turns stored in session "{memorySessionId}".</div>
                  ) : (
                    memoryTurns.map((turn) => (
                      <div key={turn.id} className="px-3 py-2 flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-[#89A2CE] uppercase me-2">{turn.role}</span>
                          <span className="text-[#D5DAE2]">{turn.message}</span>
                        </div>
                        <span className="font-mono text-[10px] text-[#9099A6] shrink-0">
                          {turn.createdAt.slice(11, 19)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* MODULE 7: AI MODELS (SERVER-SIDE ENV CREDENTIALS ONLY) */}
          {activeModule === 'models' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabModels')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Model routing, sampling budgets, and live server health checks. Provider credentials are managed exclusively on the server via environment configuration.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(overview?.models || []).map((m) => (
                  <div key={m.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-[#D5DAE2]">{m.name}</div>
                        <div className="font-mono text-[11px] text-[#89A2CE]">
                          {m.provider} · {m.modelId}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-mono ${statusTone(m.lastStatus)}`}>
                        {m.lastStatus}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9099A6] font-mono tabular-nums">
                      temp:{m.temperature} · maxTokens:{m.maxTokens} · tokens:{m.estimatedTokens ?? m.tokensUsed ?? 0} · budget:${m.monthlyBudgetUsd ?? 50}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() =>
                          setModelForm({
                            id: m.id,
                            name: m.name,
                            provider: m.provider,
                            modelId: m.modelId,
                            baseUrl: m.baseUrl,
                            temperature: m.temperature,
                            maxTokens: m.maxTokens,
                            timeoutMs: m.timeoutMs,
                            monthlyBudgetUsd: m.monthlyBudgetUsd ?? 50,
                          })
                        }
                        className="px-2.5 py-1 rounded border border-[#353C46] bg-[#23272F] text-[#D5DAE2]"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => callMutation(`test-m-${m.id}`, `/api/v1/models/${encodeURIComponent(m.id)}/test`, 'POST')}
                        className="px-2.5 py-1 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold"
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
                  if (r?.model) setFeedback({ kind: 'ok', text: `Saved model config: ${r.model.name}` });
                }}
                className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
              >
                <input
                  required
                  placeholder="Display Name"
                  value={modelForm.name}
                  onChange={(e) => setModelForm((p) => ({ ...p, name: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                />
                <select
                  value={modelForm.provider}
                  onChange={(e) => setModelForm((p) => ({ ...p, provider: e.target.value as any }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2]"
                >
                  <option value="gemini">Google Gemini</option>
                  <option value="openai">OpenAI</option>
                  <option value="anthropic">Anthropic</option>
                  <option value="ollama">Ollama</option>
                </select>
                <input
                  required
                  placeholder="Model ID"
                  value={modelForm.modelId}
                  onChange={(e) => setModelForm((p) => ({ ...p, modelId: e.target.value }))}
                  className="bg-[#202329] border border-[#353C46] rounded px-3 py-2 text-[#D5DAE2] font-mono"
                />
                <button type="submit" className="px-4 py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold">
                  {t('infraSaveBtn')}
                </button>
              </form>
            </div>
          )}

          {/* MODULE 7B: PRODUCT PLATFORM (ORGS, FEATURE FLAGS, SCOPED API KEYS, WEBHOOKS, PLUGINS) */}
          {activeModule === 'platform' && (
            <div className="space-y-6 max-w-6xl">
              <div>
                <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabPlatform')}</h2>
                <p className="text-xs text-[#9099A6]">
                  Multi-tenant workspaces, runtime feature flags, SHA-256 scoped API keys, HMAC-SHA256 SSRF-guarded webhooks, and plugin registry.
                </p>
              </div>

              {/* Organizations & Plan Quotas */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(overview?.organizations || []).map((org) => (
                  <div key={org.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-semibold text-[#D5DAE2]">{org.name}</div>
                        <div className="font-mono text-[11px] text-[#9099A6]">{org.slug}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded border border-[#89A2CE]/40 bg-[#4B6B9B]/20 text-[#89A2CE] font-mono uppercase text-[10px]">
                        {org.planTier}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[#9099A6] tabular-nums">
                      Max Agents: {org.maxAgents} · Monthly Token Quota: {org.maxMonthlyTokens.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>

              {/* Feature Flags */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] font-semibold text-[#D5DAE2] flex items-center gap-2">
                  <Flag className="w-4 h-4 text-[#C9AD7D]" />
                  <span>Runtime Feature Flags ({overview?.featureFlags?.length ?? 0})</span>
                </div>
                <div className="divide-y divide-[#353C46]">
                  {(overview?.featureFlags || []).map((fl) => (
                    <div key={fl.key} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#89A2CE]">{fl.key}</span>
                          <span className="text-[#D5DAE2]">{fl.name}</span>
                        </div>
                        <div className="text-[11px] text-[#9099A6] mt-0.5">{fl.description}</div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono tabular-nums text-[11px] text-[#9099A6]">{fl.rolloutPercent}%</span>
                        <button
                          onClick={() =>
                            callMutation(`flag-${fl.key}`, '/api/v1/platform/feature-flags', 'POST', {
                              key: fl.key,
                              enabled: !fl.enabled,
                              rolloutPercent: fl.rolloutPercent,
                            })
                          }
                          className={`px-3 py-1 rounded border font-mono text-[11px] ${
                            fl.enabled
                              ? 'border-[#85AFA1]/40 bg-[#3B6D5F]/25 text-[#85AFA1]'
                              : 'border-[#353C46] bg-[#202329] text-[#9099A6]'
                          }`}
                        >
                          {fl.enabled ? 'ENABLED' : 'DISABLED'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await callMutation('flag-create', '/api/v1/platform/feature-flags', 'POST', flagForm);
                    if (r?.flag) {
                      setFeedback({ kind: 'ok', text: `Saved feature flag: ${r.flag.key}` });
                      setFlagForm({ key: '', name: '', description: '', rolloutPercent: 100, enabled: true });
                    }
                  }}
                  className="p-4 bg-[#23272F] border-t border-[#353C46] grid grid-cols-1 md:grid-cols-4 gap-2"
                >
                  <input
                    required
                    placeholder="flag.key_name"
                    value={flagForm.key}
                    onChange={(e) => setFlagForm((p) => ({ ...p, key: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2] font-mono"
                  />
                  <input
                    placeholder="Label"
                    value={flagForm.name}
                    onChange={(e) => setFlagForm((p) => ({ ...p, name: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={flagForm.rolloutPercent}
                    onChange={(e) => setFlagForm((p) => ({ ...p, rolloutPercent: Number(e.target.value) }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2] font-mono"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold">
                    {t('infraFlagCreateBtn')}
                  </button>
                </form>
              </div>

              {/* Scoped API Keys */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] font-semibold text-[#D5DAE2] flex items-center gap-2">
                  <Key className="w-4 h-4 text-[#89A2CE]" />
                  <span>Scoped API Keys (SHA-256 At Rest)</span>
                </div>
                {newIssuedSecret && (
                  <div className="p-3 bg-[#3B6D5F]/20 border-b border-[#85AFA1]/35 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[#85AFA1] font-semibold me-2">One-time Secret:</span>
                      <code className="font-mono text-[#D5DAE2] break-all">{newIssuedSecret}</code>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => navigator.clipboard?.writeText(newIssuedSecret)}
                        className="px-2 py-1 rounded border border-[#85AFA1]/40 text-[#85AFA1] flex items-center gap-1"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </button>
                      <button onClick={() => setNewIssuedSecret(null)} className="text-[#9099A6] hover:text-[#D5DAE2]">
                        {t('done')}
                      </button>
                    </div>
                  </div>
                )}
                <div className="divide-y divide-[#353C46]">
                  {(overview?.apiKeys || []).length === 0 ? (
                    <div className="p-4 text-[#9099A6]">No scoped API keys generated yet.</div>
                  ) : (
                    overview?.apiKeys?.map((k) => (
                      <div key={k.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <span className="font-semibold text-[#D5DAE2]">{k.name}</span>
                          <span className="ms-2 font-mono text-[#89A2CE]">{k.keyPrefix}…</span>
                          <span className="ms-2 font-mono text-[11px] text-[#9099A6]">{k.role}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(k.revoked ? 'denied' : 'ok')}`}>
                            {k.revoked ? 'revoked' : 'active'}
                          </span>
                          {!k.revoked && (
                            <button
                              onClick={() =>
                                callMutation(`rev-key-${k.id}`, `/api/v1/platform/api-keys/${encodeURIComponent(k.id)}`, 'DELETE')
                              }
                              className="px-2 py-0.5 rounded border border-red-400/35 text-red-300 text-[11px]"
                            >
                              {t('infraKeyRevokeBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await callMutation('key-create', '/api/v1/platform/api-keys', 'POST', apiKeyForm);
                    if (r?.secret) {
                      setNewIssuedSecret(r.secret);
                      setApiKeyForm((p) => ({ ...p, name: '' }));
                    }
                  }}
                  className="p-4 bg-[#23272F] border-t border-[#353C46] grid grid-cols-1 md:grid-cols-3 gap-2"
                >
                  <input
                    required
                    placeholder="Key Label (e.g. CI Runner)"
                    value={apiKeyForm.name}
                    onChange={(e) => setApiKeyForm((p) => ({ ...p, name: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2]"
                  />
                  <select
                    value={apiKeyForm.role}
                    onChange={(e) => setApiKeyForm((p) => ({ ...p, role: e.target.value as any }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2]"
                  >
                    <option value="viewer">viewer</option>
                    <option value="operator">operator</option>
                    <option value="admin">admin</option>
                  </select>
                  <button type="submit" className="px-3 py-1.5 rounded bg-[#3B6D5F] hover:bg-[#3B6D5F]/85 text-white font-semibold">
                    {t('infraKeyGenerateBtn')}
                  </button>
                </form>
              </div>

              {/* HMAC Webhooks */}
              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden text-xs">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] font-semibold text-[#D5DAE2] flex items-center gap-2">
                  <Webhook className="w-4 h-4 text-[#85AFA1]" />
                  <span>SSRF-Guarded Event Webhooks (HMAC-SHA256)</span>
                </div>
                {webhookSigningSecret && (
                  <div className="p-3 bg-[#4B6B9B]/15 border-b border-[#4B6B9B]/40 flex items-center justify-between gap-2">
                    <span className="font-mono text-[#D5DAE2] break-all">Signing Secret: {webhookSigningSecret}</span>
                    <button onClick={() => setWebhookSigningSecret(null)} className="text-[#9099A6] hover:text-[#D5DAE2]">
                      {t('done')}
                    </button>
                  </div>
                )}
                <div className="divide-y divide-[#353C46]">
                  {(overview?.webhooks || []).length === 0 ? (
                    <div className="p-4 text-[#9099A6]">No webhooks registered yet.</div>
                  ) : (
                    overview?.webhooks?.map((wh) => (
                      <div key={wh.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[#D5DAE2] truncate">{wh.url}</div>
                          <div className="text-[11px] font-mono text-[#9099A6] tabular-nums">
                            {wh.events.join(', ')} · deliveries:{wh.deliveriesCount} · {wh.lastStatus}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={async () => {
                              const r = await callMutation(
                                `ping-${wh.id}`,
                                `/api/v1/platform/webhooks/${encodeURIComponent(wh.id)}/test`,
                                'POST',
                                {}
                              );
                              if (r?.delivery) setWebhookPingResult(r.delivery);
                            }}
                            className="px-2.5 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-[#89A2CE] flex items-center gap-1"
                          >
                            <Send className="w-3 h-3" />
                            <span>{t('infraWebhookPingBtn')}</span>
                          </button>
                          <button
                            onClick={() =>
                              callMutation(`del-wh-${wh.id}`, `/api/v1/platform/webhooks/${encodeURIComponent(wh.id)}`, 'DELETE')
                            }
                            className="p-1.5 rounded border border-red-400/35 text-red-300"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const r = await callMutation('wh-add', '/api/v1/platform/webhooks', 'POST', {
                      url: webhookForm.url,
                      events: webhookForm.eventsCsv.split(',').map((s) => s.trim()).filter(Boolean),
                    });
                    if (r?.webhook) {
                      setWebhookSigningSecret(r.signingSecret);
                      setFeedback({ kind: 'ok', text: `Registered webhook ${r.webhook.url}` });
                    }
                  }}
                  className="p-4 bg-[#23272F] border-t border-[#353C46] grid grid-cols-1 md:grid-cols-3 gap-2"
                >
                  <input
                    required
                    placeholder="https://hooks.example.com/events"
                    value={webhookForm.url}
                    onChange={(e) => setWebhookForm((p) => ({ ...p, url: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2] font-mono"
                  />
                  <input
                    placeholder="workflow.completed, mcp.tool_called"
                    value={webhookForm.eventsCsv}
                    onChange={(e) => setWebhookForm((p) => ({ ...p, eventsCsv: e.target.value }))}
                    className="bg-[#202329] border border-[#353C46] rounded px-3 py-1.5 text-[#D5DAE2] font-mono"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-semibold">
                    {t('infraWebhookAddBtn')}
                  </button>
                </form>
                {webhookPingResult && (
                  <pre className="p-3 bg-[#202329] border-t border-[#353C46] text-[11px] font-mono text-[#85AFA1] overflow-x-auto">
                    {JSON.stringify(webhookPingResult, null, 2)}
                  </pre>
                )}
              </div>

              {/* Platform Plugins */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {(overview?.platformPlugins || []).map((pl) => (
                  <div key={pl.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#D5DAE2]">{pl.name}</span>
                      <span className="font-mono text-[11px] text-[#85AFA1]">v{pl.version}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#89A2CE]">{pl.category}</div>
                    <div className="font-mono text-[11px] text-[#9099A6]">{pl.capabilities.join(' · ')}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* MODULE 8: QUALITY INTELLIGENCE & 10-MODULE ACCEPTANCE QA */}
          {activeModule === 'quality' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabQuality')}</h2>
                  <p className="text-xs text-[#9099A6]">
                    Domain quality evaluation (animation/multimodal/database) and automated 10-module acceptance benchmark.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={qualityDomain}
                    onChange={(e) => setQualityDomain(e.target.value as any)}
                    className="bg-[#292E36] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2]"
                  >
                    <option value="animation">animation</option>
                    <option value="multimodal">multimodal</option>
                    <option value="database">database</option>
                  </select>
                  <button
                    onClick={async () => {
                      const r = await callMutation('q-eval', '/api/v1/quality/evaluate', 'POST', {
                        domain: qualityDomain,
                        autoRefineSafe: true,
                      });
                      if (r?.evaluation) setQualityResult(r.evaluation);
                    }}
                    className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-xs font-semibold text-white"
                  >
                    Evaluate Domain
                  </button>
                  <button
                    disabled={busyAction === 'qa-run'}
                    onClick={async () => {
                      const r = await callMutation('qa-run', '/api/v1/qa/run', 'POST');
                      if (r?.report) setQaReport(r.report);
                    }}
                    className="px-3 py-1.5 rounded bg-[#3B6D5F] hover:bg-[#3B6D5F]/85 text-xs font-semibold text-white"
                  >
                    {t('infraRunQaBtn')}
                  </button>
                </div>
              </div>

              {qualityResult && (
                <pre className="bg-[#23272F] border border-[#353C46] rounded-lg p-4 text-[11px] font-mono text-[#85AFA1] overflow-x-auto">
                  {JSON.stringify(qualityResult, null, 2)}
                </pre>
              )}

              {qaReport && (
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                  <div className="px-4 py-3 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#D5DAE2]">
                      Acceptance Report: {qaReport.passedCount}/{qaReport.totalCount} Passed
                    </span>
                    <span className={`px-2 py-0.5 rounded border font-mono text-[11px] ${statusTone(qaReport.overallStatus)}`}>
                      {qaReport.overallStatus}
                    </span>
                  </div>
                  <div className="divide-y divide-[#353C46]">
                    {qaReport.results.map((c, idx) => (
                      <div key={idx} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {c.status === 'pass' ? (
                            <CheckCircle2 className="w-4 h-4 text-[#85AFA1] shrink-0" />
                          ) : c.status === 'warn' ? (
                            <AlertTriangle className="w-4 h-4 text-[#C9AD7D] shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                          )}
                          <div>
                            <span className="font-semibold text-[#D5DAE2]">{c.module}</span>
                            <span className="text-[#9099A6] ms-2">{lang === 'fa' ? c.titleFa : c.titleEn}</span>
                          </div>
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-[#9099A6]">{c.latencyMs}ms</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODULE 9: SECURITY, API CATALOG & AUDIT TRAIL */}
          {activeModule === 'security-audit' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabSecurityAudit')}</h2>
                  <p className="text-xs text-[#9099A6]">
                    RBAC matrices, API v1 OpenAPI 3.1 schema, and immutable audit trail.
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const res = await fetch('/api/v1/openapi.json');
                    if (res.ok) setOpenApiPreview(JSON.stringify(await res.json(), null, 2));
                  }}
                  className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <FileJson className="w-3.5 h-3.5" />
                  <span>OpenAPI 3.1</span>
                </button>
              </div>

              {secStatus && (!secStatus.vaultPersistent || !secStatus.jwtPersistent) && (
                <div className="p-3 rounded-lg bg-[#C9AD7D]/12 border border-[#C9AD7D]/45 text-xs text-[#C9AD7D] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Ephemeral session/vault keys active because INFRA_MASTER_KEY or INFRA_JWT_SECRET are unset in server environment; restart rotates keys.
                  </span>
                </div>
              )}

              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                  RBAC Role Policy Matrix ({secStatus?.encryptionMode || 'aes-256-gcm'})
                </div>
                <div className="divide-y divide-[#353C46]">
                  {(secStatus?.rbacPolicies || []).map((rp) => (
                    <div key={rp.role} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-[#89A2CE] uppercase">{rp.role}</span>
                      <span className="font-mono text-[11px] text-[#9099A6]">{rp.permissions.join(' · ')}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
                <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                  Audit Trail ({overview?.auditLogs.length ?? 0})
                </div>
                <div className="divide-y divide-[#353C46] max-h-64 overflow-y-auto">
                  {(overview?.auditLogs || []).map((log) => (
                    <div key={log.id} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 truncate">
                        <span className="font-mono text-[#89A2CE]">{log.action}</span>
                        <span className="text-[#9099A6] ms-2">{log.target}</span>
                      </div>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(log.outcome)}`}>
                        {log.outcome}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {openApiPreview && (
                <pre className="bg-[#23272F] border border-[#353C46] rounded-lg p-4 text-[11px] font-mono text-[#85AFA1] max-h-80 overflow-auto">
                  {openApiPreview}
                </pre>
              )}
            </div>
          )}

          {/* MODULE: ALERTS & ERRORS (RBAC PROTECTED) */}
          {activeModule === 'alerts' && (
            <AlertsControlPanel
              authToken={authToken}
              authPrincipal={authPrincipal}
              refreshSignal={sseEventsCount}
            />
          )}

          {/* MODULE: 11-COMPONENT SYSTEM HEALTH */}
          {activeModule === 'health' && <SystemHealthPanel refreshSignal={sseEventsCount} />}

          {/* MODULE: SYSTEM INTEGRATION & OBSERVABILITY CENTER */}
          {activeModule === 'arch-graph' && (
            <SystemArchitectureGraphPanel
              authToken={authToken}
              authPrincipal={authPrincipal}
              refreshSignal={sseEventsCount}
            />
          )}

          {/* MODULE 10: PERFORMANCE, PROMETHEUS METRICS & SERVICE TOPOLOGY */}
          {activeModule === 'performance' && (
            <div className="space-y-6 max-w-6xl">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#D5DAE2]">{t('infraTabPerformance')}</h2>
                  <p className="text-xs text-[#9099A6]">
                    Live runtime footprint, service architecture boundaries, and Prometheus OpenMetrics telemetry.
                  </p>
                </div>
                <button
                  onClick={async () => {
                    const res = await fetch('/api/v1/metrics');
                    if (res.ok) setPrometheusText(await res.text());
                  }}
                  className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{t('infraMetricsBtn')}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
                  <div className="text-[#9099A6]">Uptime</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#D5DAE2] mt-1">
                    {overview?.performance.uptimeSeconds ?? 0}s
                  </div>
                </div>
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
                  <div className="text-[#9099A6]">API v1 Requests</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#89A2CE] mt-1">
                    {overview?.performance.totalV1Requests ?? 0}
                  </div>
                </div>
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
                  <div className="text-[#9099A6]">Heap Used</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#85AFA1] mt-1">
                    {overview?.performance.heapUsedMb ?? 0} MB
                  </div>
                </div>
                <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
                  <div className="text-[#9099A6]">Process RSS</div>
                  <div className="text-lg font-bold font-mono tabular-nums text-[#D5DAE2] mt-1">
                    {overview?.performance.rssMb ?? 0} MB
                  </div>
                </div>
              </div>

              {prometheusText && (
                <pre className="bg-[#23272F] border border-[#353C46] rounded-lg p-4 text-[11px] font-mono text-[#85AFA1] max-h-64 overflow-auto">
                  {prometheusText}
                </pre>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(overview?.servicesTopology || []).map((svc) => (
                  <div key={svc.id} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-[#D5DAE2]">{svc.name}</div>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(svc.status)}`}>
                        {svc.status}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-[#89A2CE]">{svc.protocol}</div>
                    <div className="text-[#9099A6]">{svc.role}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
