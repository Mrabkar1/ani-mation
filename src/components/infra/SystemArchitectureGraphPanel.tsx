import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  GitBranch,
  Globe,
  HeartPulse,
  History,
  Layers,
  Lock,
  Network,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Workflow,
  XCircle,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';
import { localizeErrorText } from '../../lib/api';

type ArchSubTab = 'overview' | 'graph' | 'registry' | 'audit' | 'observability';

interface ArchitectureNode {
  id: string;
  label: string;
  labelFa: string;
  category: string;
  layer: number;
  version: string;
  status: 'online' | 'degraded' | 'unavailable' | 'disabled';
  operationalStatus: string;
  sourceMode: string;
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

interface ArchitectureEdge {
  edgeId: string;
  sourceNode: string;
  targetNode: string;
  connectionType: string;
  direction: 'unidirectional' | 'bidirectional';
  edgeOrigin: 'observed_runtime' | 'declared_contract';
  dataContract: string;
  contractVersion: string;
  authentication: string;
  authenticationStatus: 'verified' | 'policy_enforced' | 'unauthenticated';
  authorization: string;
  dependencyLevel: 'critical' | 'high' | 'medium' | 'optional';
  enabled: boolean;
  timeoutMs: number;
  maxRetries: number;
  requestCount: number;
  errorCount: number;
  errorRate: number;
  lastLatencyMs: number | null;
  lastStatus: string;
  lastError: string | null;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  updatedAt: string;
}

interface OutboxEventRecord {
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

interface TraceSpanRecord {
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

interface RegistryVersionRecord {
  id: string;
  versionNum: number;
  snapshotHash: string;
  actor: string;
  reason: string;
  componentsCount: number;
  edgesCount: number;
  createdAt: string;
}

interface GraphChangeRecord {
  id: string;
  edgeId: string;
  actor: string;
  actorRole: string;
  action: string;
  reason: string;
  createdAt: string;
}

interface ArchitectureAuditReport {
  checkedAt: string;
  healthy: boolean;
  totalNodes: number;
  totalEdges: number;
  enabledEdges: number;
  disabledEdges: number;
  checksSummary: Record<string, number>;
  anomalies: {
    id: string;
    category: string;
    severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
    title: string;
    description: string;
    affectedIds: string[];
  }[];
}

interface ArchitectureSnapshot {
  generatedAt: string;
  overview: {
    totalServices: number;
    activeServices: number;
    inactiveServices: number;
    activeConnections: number;
    observedConnections: number;
    declaredConnections: number;
    connectionErrors: number;
    agentsCount: number;
    connectedMcpServers: number;
    overallHealth: 'healthy' | 'degraded';
  };
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  audit: ArchitectureAuditReport;
  outboxEvents: OutboxEventRecord[];
  recentTraces: TraceSpanRecord[];
  changeHistory: GraphChangeRecord[];
  registryVersions: RegistryVersionRecord[];
}

interface NodeImpactAnalysis {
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

interface Props {
  authToken: string | null;
  authPrincipal: { username: string; role: string } | null;
  refreshSignal: number;
}

const LAYER_LABELS = [
  { en: 'Layer 0 · Interface', fa: 'لایه ۰ · رابط کاربری' },
  { en: 'Layer 1 · Gateway & Security', fa: 'لایه ۱ · درگاه و امنیت' },
  { en: 'Layer 2 · Communication & Events', fa: 'لایه ۲ · ارتباطات و رویدادها' },
  { en: 'Layer 3 · AI, Agents, MCP & Studio', fa: 'لایه ۳ · هوش مصنوعی و MCP' },
  { en: 'Layer 4 · Data & Workers', fa: 'لایه ۴ · دیتابیس و پردازشگرها' },
];

export const SystemArchitectureGraphPanel: React.FC<Props> = ({
  authToken,
  authPrincipal,
  refreshSignal,
}) => {
  const { t, lang, dir } = useI18n();
  const [subTab, setSubTab] = useState<ArchSubTab>('graph');
  const [snapshot, setSnapshot] = useState<ArchitectureSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Filters & canvas controls
  const [searchQuery, setSearchQuery] = useState('');
  const [connTypeFilter, setConnTypeFilter] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<'all' | 'observed_runtime' | 'declared_contract'>('all');
  const [registryTypeFilter, setRegistryTypeFilter] = useState<string>('all');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [draggingPan, setDraggingPan] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  // Selection & inspectors
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [impactReport, setImpactReport] = useState<NodeImpactAnalysis | null>(null);
  const [highlightedTraceCorrId, setHighlightedTraceCorrId] = useState<string | null>(null);

  // Edge SLA contract form
  const [contractForm, setContractForm] = useState({
    dataContract: '',
    contractVersion: '1.0.0',
    timeoutMs: 5000,
    maxRetries: 1,
    dependencyLevel: 'high' as 'critical' | 'high' | 'medium' | 'optional',
  });

  // Register custom component form
  const [regForm, setRegForm] = useState({
    id: '',
    name: '',
    componentType: 'external',
    layer: 3,
    version: '1.0.0',
    protocol: 'REST / JSON',
    endpointUrl: '',
    description: '',
    dependenciesCsv: 'comm-layer',
  });

  const isOperator = authPrincipal?.role === 'operator' || authPrincipal?.role === 'admin';
  const isAdmin = authPrincipal?.role === 'admin';

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) h.Authorization = `Bearer ${authToken}`;
    return h;
  }, [authToken]);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/architecture/graph');
      if (res.ok) {
        const data = await res.json();
        setSnapshot(data);
      }
    } catch {
      /* handled via connection indicator */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot, refreshSignal]);

  const selectedNode = useMemo(
    () => snapshot?.nodes.find((n) => n.id === selectedNodeId) || null,
    [snapshot, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => snapshot?.edges.find((e) => e.edgeId === selectedEdgeId) || null,
    [snapshot, selectedEdgeId]
  );

  useEffect(() => {
    if (selectedEdge) {
      setContractForm({
        dataContract: selectedEdge.dataContract,
        contractVersion: selectedEdge.contractVersion,
        timeoutMs: selectedEdge.timeoutMs,
        maxRetries: selectedEdge.maxRetries,
        dependencyLevel: selectedEdge.dependencyLevel,
      });
    }
  }, [selectedEdge]);

  const runAction = async (
    key: string,
    url: string,
    method: string,
    body?: unknown,
    successText?: string
  ) => {
    setBusyKey(key);
    setActionMsg(null);
    try {
      const res = await fetch(url, {
        method,
        headers: authHeaders(),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionMsg({ kind: 'err', text: localizeErrorText(data?.error, res.status, data?.code, lang) });
        return null;
      }
      await fetchSnapshot();
      if (successText) setActionMsg({ kind: 'ok', text: successText });
      return data;
    } catch (err: any) {
      setActionMsg({ kind: 'err', text: localizeErrorText(err?.message, 0, 'network_error', lang) });
      return null;
    } finally {
      setBusyKey(null);
    }
  };

  const handleAnalyzeImpact = async (nodeId: string) => {
    setBusyKey('impact');
    try {
      const res = await fetch(`/api/v1/architecture/impact/${encodeURIComponent(nodeId)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.impact) {
        setImpactReport(data.impact);
      }
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunTrace = async () => {
    const out = await runAction(
      'trace',
      '/api/v1/architecture/trace/simulate',
      'POST',
      { prompt: 'Architecture Observability Verification Trace' },
      lang === 'fa' ? 'تست سرتاسری با Correlation ID یکتا اجرا شد.' : 'Correlated E2E trace completed.'
    );
    if (out?.trace?.correlationId) {
      setHighlightedTraceCorrId(out.trace.correlationId);
    }
  };

  // Filtered nodes & edges for SVG Graph
  const connectionTypes = useMemo(() => {
    const set = new Set((snapshot?.edges || []).map((e) => e.connectionType));
    return Array.from(set).sort();
  }, [snapshot]);

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (snapshot?.nodes || []).filter((n) => {
      if (!q) return true;
      return (
        n.id.toLowerCase().includes(q) ||
        n.label.toLowerCase().includes(q) ||
        n.labelFa.toLowerCase().includes(q) ||
        n.category.toLowerCase().includes(q) ||
        n.exposedApis.some((a) => a.toLowerCase().includes(q)) ||
        n.connectedMcpTools.some((m) => m.toLowerCase().includes(q))
      );
    });
  }, [snapshot, searchQuery]);

  const filteredNodeIds = useMemo(() => new Set(filteredNodes.map((n) => n.id)), [filteredNodes]);

  const filteredEdges = useMemo(() => {
    return (snapshot?.edges || []).filter((e) => {
      if (!filteredNodeIds.has(e.sourceNode) || !filteredNodeIds.has(e.targetNode)) return false;
      if (connTypeFilter !== 'all' && e.connectionType !== connTypeFilter) return false;
      if (originFilter !== 'all' && e.edgeOrigin !== originFilter) return false;
      return true;
    });
  }, [snapshot, filteredNodeIds, connTypeFilter, originFilter]);

  // Deterministic clean 5-column layered graph layout
  const nodePositions = useMemo(() => {
    const byLayer = new Map<number, ArchitectureNode[]>();
    for (let l = 0; l <= 4; l++) byLayer.set(l, []);
    for (const n of filteredNodes) {
      const layer = Math.max(0, Math.min(4, Number(n.layer ?? 3)));
      byLayer.get(layer)!.push(n);
    }
    const maxRows = Math.max(1, ...Array.from(byLayer.values()).map((arr) => arr.length));
    const svgWidth = 1140;
    const svgHeight = Math.max(460, maxRows * 96 + 90);
    const colPositions = [95, 320, 560, 810, 1045];
    const coords = new Map<string, { x: number; y: number }>();

    for (let l = 0; l <= 4; l++) {
      const list = byLayer.get(l)!;
      const step = svgHeight / (list.length + 1);
      list.forEach((node, idx) => {
        coords.set(node.id, {
          x: colPositions[l],
          y: Math.round(step * (idx + 1)),
        });
      });
    }
    return { coords, svgWidth, svgHeight };
  }, [filteredNodes]);

  const highlightedEdgeIds = useMemo(() => {
    if (!highlightedTraceCorrId || !snapshot) return new Set<string>();
    return new Set(
      snapshot.recentTraces
        .filter((s) => s.correlationId === highlightedTraceCorrId)
        .map((s) => s.edgeId)
    );
  }, [highlightedTraceCorrId, snapshot]);

  const groupedTraces = useMemo(() => {
    const groups = new Map<string, TraceSpanRecord[]>();
    for (const span of snapshot?.recentTraces || []) {
      const list = groups.get(span.correlationId) || [];
      list.push(span);
      groups.set(span.correlationId, list);
    }
    return Array.from(groups.entries()).slice(0, 12);
  }, [snapshot]);

  const registryCategories = useMemo(() => {
    const set = new Set((snapshot?.nodes || []).map((n) => n.category));
    return Array.from(set).sort();
  }, [snapshot]);

  const registryFilteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (snapshot?.nodes || []).filter((n) => {
      if (registryTypeFilter !== 'all' && n.category !== registryTypeFilter) return false;
      if (!q) return true;
      return (
        n.id.toLowerCase().includes(q) ||
        n.label.toLowerCase().includes(q) ||
        n.summary.toLowerCase().includes(q)
      );
    });
  }, [snapshot, registryTypeFilter, searchQuery]);

  const statusTextColor = (status: string) => {
    const s = status.toLowerCase();
    if (['online', 'healthy', 'published', 'ok', 'pass', 'active'].includes(s)) return 'text-[#85AFA1]';
    if (['degraded', 'pending', 'retry_pending', 'deduplicated'].includes(s)) return 'text-[#C9AD7D]';
    return 'text-red-300';
  };

  const categoryIcon = (cat: string) => {
    switch (cat) {
      case 'frontend':
        return Globe;
      case 'gateway':
        return Server;
      case 'security':
        return Shield;
      case 'communication':
        return Network;
      case 'ai':
        return Bot;
      case 'mcp':
        return Plug;
      case 'database':
        return Database;
      case 'worker':
        return Cpu;
      default:
        return Layers;
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="p-8 text-xs text-[#9099A6] flex items-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>Loading live architecture topology…</span>
      </div>
    );
  }

  const ov = snapshot?.overview;

  return (
    <div dir={dir} className="space-y-5 max-w-[1440px]">
      {/* Header + Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#353C46] pb-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <Network className="w-4 h-4 text-[#89A2CE] shrink-0" />
            <h2 className="text-sm font-bold text-[#D5DAE2]">{t('archTitle')}</h2>
            {ov && (
              <span className={`text-xs font-mono font-semibold ${statusTextColor(ov.overallHealth)}`}>
                · {ov.overallHealth.toUpperCase()}
              </span>
            )}
          </div>
          <p className="text-xs text-[#9099A6] mt-1">{t('archSubtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => void fetchSnapshot()}
            className="px-2.5 py-1.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-xs text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'refresh' ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            disabled={!isOperator || busyKey !== null}
            onClick={() =>
              void runAction(
                'discover',
                '/api/v1/registry/discover',
                'POST',
                { probeUpstreams: true },
                lang === 'fa' ? 'اسکن سرویس‌ها و همگام‌سازی رجیستری کامل شد.' : 'Service discovery synchronized.'
              )
            }
            className="px-3 py-1.5 rounded border border-[#4B6B9B]/60 bg-[#4B6B9B]/20 hover:bg-[#4B6B9B]/35 disabled:opacity-45 text-xs font-medium text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-[#89A2CE]" />
            <span>{t('archDiscoverBtn')}</span>
          </button>

          <button
            disabled={!isOperator || busyKey !== null}
            onClick={() => void handleRunTrace()}
            className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 disabled:opacity-45 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{t('archTraceBtn')}</span>
          </button>
        </div>
      </div>

      {!isOperator && (
        <div className="px-3.5 py-2.5 rounded-lg border border-[#353C46] bg-[#23272F] text-xs text-[#9099A6] flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-[#C9AD7D] shrink-0" />
          <span>
            {lang === 'fa'
              ? 'نمای رجیستری و گراف زنده در دسترس است. برای تغییر اتصالات، ثبت سرویس یا اجرای تست سرتاسری با حساب Operator/Admin در نوار بالا وارد شوید.'
              : 'Read-only live topology active. Sign in as Operator/Admin in the top bar to mutate edges, run discovery, or execute traces.'}
          </span>
        </div>
      )}

      {actionMsg && (
        <div
          className={`px-3.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            actionMsg.kind === 'ok'
              ? 'border-[#85AFA1]/40 bg-[#3B6D5F]/15 text-[#85AFA1]'
              : 'border-red-400/40 bg-red-500/15 text-red-300'
          }`}
        >
          <span>{actionMsg.text}</span>
          <button onClick={() => setActionMsg(null)} className="text-[11px] opacity-80 hover:opacity-100">
            ×
          </button>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#353C46] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'overview', label: t('archSubOverview'), icon: Activity },
              { id: 'graph', label: t('archSubGraph'), icon: Network },
              { id: 'registry', label: t('archSubRegistry'), icon: Layers },
              { id: 'audit', label: t('archSubAudit'), icon: ShieldCheck },
              { id: 'observability', label: t('archSubObservability'), icon: History },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setSubTab(tab.id)}
                className={`px-3 py-1.5 rounded text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#4B6B9B] text-white'
                    : 'bg-[#292E36] text-[#9099A6] hover:text-[#D5DAE2] border border-[#353C46]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-64 max-w-full">
          <Search className="w-3.5 h-3.5 text-[#9099A6] absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('archSearchPlaceholder')}
            className="w-full bg-[#23272F] border border-[#353C46] rounded ps-8 pe-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none focus:border-[#4B6B9B]"
          />
        </div>
      </div>

      {/* SUBTAB 1: OVERVIEW */}
      {subTab === 'overview' && ov && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: 'Total Components', val: ov.totalServices, tone: 'text-[#D5DAE2]' },
              { label: 'Active Services', val: ov.activeServices, tone: 'text-[#85AFA1]' },
              { label: 'Degraded / Disabled', val: ov.inactiveServices, tone: ov.inactiveServices > 0 ? 'text-[#C9AD7D]' : 'text-[#9099A6]' },
              { label: 'Active Edges', val: ov.activeConnections, tone: 'text-[#89A2CE]' },
              { label: 'Observed / Declared', val: `${ov.observedConnections} / ${ov.declaredConnections}`, tone: 'text-[#D5DAE2]' },
              { label: 'Connection Errors', val: ov.connectionErrors, tone: ov.connectionErrors > 0 ? 'text-red-300' : 'text-[#85AFA1]' },
              { label: 'AI Agents', val: ov.agentsCount, tone: 'text-[#89A2CE]' },
              { label: 'Connected MCPs', val: ov.connectedMcpServers, tone: 'text-[#85AFA1]' },
              { label: 'Registry Versions', val: snapshot?.registryVersions.length ?? 0, tone: 'text-[#D5DAE2]' },
              { label: 'Audit Healthy', val: snapshot?.audit.healthy ? 'PASS' : 'WARN', tone: snapshot?.audit.healthy ? 'text-[#85AFA1]' : 'text-[#C9AD7D]' },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-[#292E36] border border-[#353C46] rounded-lg p-3.5">
                <div className="text-[11px] text-[#9099A6]">{kpi.label}</div>
                <div className={`text-lg font-bold font-mono tabular-nums mt-1 ${kpi.tone}`}>{kpi.val}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                Architectural Layer Distribution
              </div>
              <div className="divide-y divide-[#353C46]">
                {LAYER_LABELS.map((lbl, idx) => {
                  const items = (snapshot?.nodes || []).filter((n) => n.layer === idx);
                  return (
                    <div key={idx} className="px-4 py-2.5 flex items-center justify-between text-xs">
                      <span className="text-[#D5DAE2] font-medium">{lang === 'fa' ? lbl.fa : lbl.en}</span>
                      <span className="font-mono tabular-nums text-[#89A2CE]">
                        {items.filter((i) => i.status === 'online').length}/{items.length} online
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
                Latest Registry Versions
              </div>
              <div className="divide-y divide-[#353C46] max-h-56 overflow-y-auto">
                {(snapshot?.registryVersions || []).slice(0, 6).map((ver) => (
                  <div key={ver.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-mono text-[#89A2CE] font-semibold">v{ver.versionNum}</span>
                      <span className="text-[#D5DAE2] ms-2">{ver.reason}</span>
                    </div>
                    <span className="font-mono text-[11px] text-[#9099A6] tabular-nums shrink-0">
                      {ver.componentsCount}N · {ver.edgesCount}E
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: INTERACTIVE ARCHITECTURE GRAPH + INSPECTOR */}
      {subTab === 'graph' && snapshot && (
        <div className="space-y-4">
          {/* Graph Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#23272F] border border-[#353C46] rounded-lg px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={connTypeFilter}
                onChange={(e) => setConnTypeFilter(e.target.value)}
                className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1 text-xs text-[#D5DAE2] outline-none"
              >
                <option value="all">All Connection Types</option>
                {connectionTypes.map((ct) => (
                  <option key={ct} value={ct}>
                    {ct}
                  </option>
                ))}
              </select>

              <select
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value as any)}
                className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1 text-xs text-[#D5DAE2] outline-none"
              >
                <option value="all">All Edge Origins ({snapshot.edges.length})</option>
                <option value="observed_runtime">Observed Runtime ({ov?.observedConnections ?? 0})</option>
                <option value="declared_contract">Declared Contract ({ov?.declaredConnections ?? 0})</option>
              </select>

              {highlightedTraceCorrId && (
                <button
                  onClick={() => setHighlightedTraceCorrId(null)}
                  className="px-2 py-1 rounded border border-[#85AFA1]/40 bg-[#3B6D5F]/20 text-[11px] font-mono text-[#85AFA1]"
                >
                  Trace: {highlightedTraceCorrId} ×
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.12).toFixed(2))))}
                title="Zoom out"
                className="p-1.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-[#D5DAE2]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono tabular-nums text-[#9099A6] w-11 text-center">
                {Math.round(zoom * 100)}%
              </span>
              <button
                onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.12).toFixed(2))))}
                title="Zoom in"
                className="p-1.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-[#D5DAE2]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                title="Reset view"
                className="p-1.5 rounded border border-[#353C46] bg-[#292E36] hover:bg-[#323842] text-[#D5DAE2]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* SVG Canvas */}
            <div
              className="xl:col-span-8 bg-[#1B1E24] border border-[#353C46] rounded-lg overflow-hidden relative select-none"
              style={{ height: '520px', cursor: draggingPan ? 'grabbing' : 'grab' }}
              onMouseDown={(e) => {
                if ((e.target as HTMLElement).closest('[data-graph-interactive="true"]')) return;
                setDraggingPan({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
              }}
              onMouseMove={(e) => {
                if (!draggingPan) return;
                setPan({
                  x: draggingPan.origX + (e.clientX - draggingPan.startX),
                  y: draggingPan.origY + (e.clientY - draggingPan.startY),
                });
              }}
              onMouseUp={() => setDraggingPan(null)}
              onMouseLeave={() => setDraggingPan(null)}
            >
              {/* Layer Column Headers */}
              <div className="grid grid-cols-5 border-b border-[#353C46] bg-[#23272F]/90 text-[10px] font-mono text-[#9099A6] px-2 py-1.5">
                {LAYER_LABELS.map((l, idx) => (
                  <div key={idx} className="text-center truncate px-1">
                    {lang === 'fa' ? l.fa : l.en}
                  </div>
                ))}
              </div>

              <svg
                width="100%"
                height="484"
                viewBox={`0 0 ${nodePositions.svgWidth} ${nodePositions.svgHeight}`}
                className="w-full h-[484px]"
              >
                <defs>
                  <marker id="arrow-active" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                    <path d="M0,0 L7,3.5 L0,7 z" fill="#6383B6" />
                  </marker>
                  <marker id="arrow-trace" markerWidth="8" markerHeight="8" refX="6" refY="3.5" orient="auto">
                    <path d="M0,0 L7,3.5 L0,7 z" fill="#85AFA1" />
                  </marker>
                  <marker id="arrow-disabled" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
                    <path d="M0,0 L7,3.5 L0,7 z" fill="#C97D7D" />
                  </marker>
                </defs>

                <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                  {/* Edges */}
                  {filteredEdges.map((edge) => {
                    const p1 = nodePositions.coords.get(edge.sourceNode);
                    const p2 = nodePositions.coords.get(edge.targetNode);
                    if (!p1 || !p2) return null;
                    const sx = p1.x + (p2.x >= p1.x ? 78 : -78);
                    const sy = p1.y;
                    const tx = p2.x + (p2.x >= p1.x ? -82 : 82);
                    const ty = p2.y;
                    const midX = (sx + tx) / 2;
                    const curveOffset = Math.abs(sx - tx) < 40 ? 45 : 0;
                    const d = `M ${sx} ${sy} C ${midX + curveOffset} ${sy}, ${midX - curveOffset} ${ty}, ${tx} ${ty}`;

                    const isHighlighted = highlightedEdgeIds.has(edge.edgeId);
                    const isSelected = selectedEdgeId === edge.edgeId;
                    const stroke = !edge.enabled
                      ? '#C97D7D'
                      : isHighlighted
                      ? '#85AFA1'
                      : isSelected
                      ? '#E2B96F'
                      : edge.edgeOrigin === 'observed_runtime'
                      ? '#6383B6'
                      : '#4D5666';

                    return (
                      <g
                        key={edge.edgeId}
                        data-graph-interactive="true"
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedEdgeId(edge.edgeId);
                          setSelectedNodeId(null);
                          setImpactReport(null);
                        }}
                      >
                        <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
                        <path
                          d={d}
                          fill="none"
                          stroke={stroke}
                          strokeWidth={isSelected || isHighlighted ? 2.6 : 1.5}
                          strokeDasharray={!edge.enabled ? '5 4' : edge.edgeOrigin === 'declared_contract' ? '4 3' : undefined}
                          markerEnd={
                            !edge.enabled
                              ? 'url(#arrow-disabled)'
                              : isHighlighted
                              ? 'url(#arrow-trace)'
                              : 'url(#arrow-active)'
                          }
                        />
                      </g>
                    );
                  })}

                  {/* Nodes */}
                  {filteredNodes.map((node) => {
                    const pos = nodePositions.coords.get(node.id);
                    if (!pos) return null;
                    const isSelected = selectedNodeId === node.id;
                    const isImpacted =
                      impactReport &&
                      (impactReport.nodeId === node.id ||
                        impactReport.directDependents.includes(node.id) ||
                        impactReport.transitiveDependents.includes(node.id));
                    const borderColor = isSelected
                      ? '#89A2CE'
                      : isImpacted
                      ? '#C9AD7D'
                      : node.status === 'online'
                      ? '#3E544C'
                      : node.status === 'degraded'
                      ? '#6E5D40'
                      : '#6E4242';
                    const dotColor =
                      node.status === 'online'
                        ? '#85AFA1'
                        : node.status === 'degraded'
                        ? '#C9AD7D'
                        : '#E07A7A';

                    return (
                      <g
                        key={node.id}
                        data-graph-interactive="true"
                        transform={`translate(${pos.x - 80}, ${pos.y - 26})`}
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedNodeId(node.id);
                          setSelectedEdgeId(null);
                          setImpactReport(null);
                        }}
                      >
                        <rect
                          width="160"
                          height="52"
                          rx="7"
                          fill={isSelected ? '#2E3644' : '#23272F'}
                          stroke={borderColor}
                          strokeWidth={isSelected || isImpacted ? 2 : 1.2}
                        />
                        <circle cx="13" cy="17" r="4" fill={dotColor} />
                        <text x="23" y="20" fill="#D5DAE2" fontSize="11" fontWeight="600">
                          {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
                        </text>
                        <text x="12" y="38" fill="#9099A6" fontSize="9.5" fontFamily="monospace">
                          {node.category} · v{node.version}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>

            {/* Right Inspector Drawer */}
            <div className="xl:col-span-4 bg-[#292E36] border border-[#353C46] rounded-lg p-4 overflow-y-auto max-h-[520px] space-y-4">
              {selectedNode ? (
                <>
                  <div className="flex items-start justify-between gap-2 border-b border-[#353C46] pb-3">
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-[#89A2CE]">{selectedNode.id}</div>
                      <h3 className="text-sm font-bold text-[#D5DAE2] mt-0.5">
                        {lang === 'fa' ? selectedNode.labelFa : selectedNode.label}
                      </h3>
                      <div className="text-[11px] text-[#9099A6] mt-0.5">
                        {selectedNode.category} · v{selectedNode.version} ·{' '}
                        <span className={statusTextColor(selectedNode.status)}>{selectedNode.status}</span>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-[#9099A6] leading-relaxed">{selectedNode.summary}</p>

                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#23272F] border border-[#353C46] rounded p-2.5">
                    <div>
                      <span className="text-[#9099A6]">Protocol:</span>
                      <div className="font-mono text-[#D5DAE2] truncate">{selectedNode.protocol}</div>
                    </div>
                    <div>
                      <span className="text-[#9099A6]">Source Mode:</span>
                      <div className="font-mono text-[#D5DAE2] truncate">{selectedNode.sourceMode}</div>
                    </div>
                    <div>
                      <span className="text-[#9099A6]">Incoming / Outgoing:</span>
                      <div className="font-mono tabular-nums text-[#89A2CE]">
                        {selectedNode.incomingConnections.length} / {selectedNode.outgoingConnections.length}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#9099A6]">Errors:</span>
                      <div className="font-mono tabular-nums text-[#D5DAE2]">
                        {selectedNode.metrics.errors ?? 0}
                      </div>
                    </div>
                  </div>

                  {selectedNode.exposedApis.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[#D5DAE2]">Exposed APIs</div>
                      <div className="text-[11px] font-mono text-[#89A2CE] bg-[#23272F] border border-[#353C46] rounded p-2 max-h-24 overflow-y-auto space-y-0.5">
                        {selectedNode.exposedApis.map((api) => (
                          <div key={api}>{api}</div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedNode.connectedMcpTools.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-[#D5DAE2]">Connected MCP Tools</div>
                      <div className="text-[11px] font-mono text-[#85AFA1] bg-[#23272F] border border-[#353C46] rounded p-2">
                        {selectedNode.connectedMcpTools.join(' · ')}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      disabled={busyKey === 'impact'}
                      onClick={() => void handleAnalyzeImpact(selectedNode.id)}
                      className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-xs font-semibold text-white flex items-center gap-1.5"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>{t('archImpactBtn')}</span>
                    </button>

                    {isOperator && (
                      <button
                        disabled={busyKey !== null}
                        onClick={() =>
                          void runAction(
                            'hb',
                            `/api/v1/registry/components/${encodeURIComponent(selectedNode.id)}/heartbeat`,
                            'POST',
                            { healthStatus: 'online' },
                            `Heartbeat recorded for ${selectedNode.id}.`
                          )
                        }
                        className="px-2.5 py-1.5 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-xs text-[#D5DAE2] flex items-center gap-1"
                      >
                        <HeartPulse className="w-3.5 h-3.5 text-[#85AFA1]" />
                        <span>Heartbeat</span>
                      </button>
                    )}
                  </div>

                  {impactReport && impactReport.nodeId === selectedNode.id && (
                    <div className="border border-[#C9AD7D]/45 bg-[#C9AD7D]/10 rounded p-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between font-semibold text-[#C9AD7D]">
                        <span>Blast Radius · {impactReport.severity.toUpperCase()}</span>
                        <span className="font-mono tabular-nums">{impactReport.affectedEdges.length} edges</span>
                      </div>
                      <p className="text-[#D5DAE2] text-[11px] leading-relaxed">
                        {lang === 'fa' ? impactReport.summaryFa : impactReport.summaryEn}
                      </p>
                      {impactReport.directDependents.length > 0 && (
                        <div className="text-[11px] font-mono text-[#9099A6]">
                          Direct: {impactReport.directDependents.join(', ')}
                        </div>
                      )}
                      {impactReport.transitiveDependents.length > 0 && (
                        <div className="text-[11px] font-mono text-[#C9AD7D]">
                          Transitive: {impactReport.transitiveDependents.join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : selectedEdge ? (
                <>
                  <div className="border-b border-[#353C46] pb-3">
                    <div className="text-xs font-mono text-[#89A2CE]">{selectedEdge.edgeId}</div>
                    <div className="text-sm font-bold text-[#D5DAE2] mt-1 flex items-center gap-1.5 flex-wrap">
                      <span>{selectedEdge.sourceNode}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#9099A6]" />
                      <span>{selectedEdge.targetNode}</span>
                    </div>
                    <div className="text-[11px] text-[#9099A6] mt-1">
                      {selectedEdge.connectionType} · {selectedEdge.edgeOrigin} ·{' '}
                      <span className={selectedEdge.enabled ? 'text-[#85AFA1]' : 'text-red-300'}>
                        {selectedEdge.enabled ? 'ENABLED' : 'DISABLED'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#23272F] border border-[#353C46] rounded p-2.5 tabular-nums">
                    <div>
                      <span className="text-[#9099A6]">Requests / Errors:</span>
                      <div className="font-mono text-[#D5DAE2]">
                        {selectedEdge.requestCount} / {selectedEdge.errorCount}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#9099A6]">Error Rate:</span>
                      <div className="font-mono text-[#D5DAE2]">{(selectedEdge.errorRate * 100).toFixed(1)}%</div>
                    </div>
                    <div>
                      <span className="text-[#9099A6]">Last Latency:</span>
                      <div className="font-mono text-[#85AFA1]">
                        {selectedEdge.lastLatencyMs !== null ? `${selectedEdge.lastLatencyMs} ms` : '—'}
                      </div>
                    </div>
                    <div>
                      <span className="text-[#9099A6]">Auth Status:</span>
                      <div className="font-mono text-[#D5DAE2]">{selectedEdge.authenticationStatus}</div>
                    </div>
                  </div>

                  {selectedEdge.lastError && (
                    <div className="text-[11px] text-red-300 bg-red-500/10 border border-red-400/35 rounded p-2 font-mono">
                      {selectedEdge.lastError}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <button
                      disabled={!isOperator || busyKey !== null}
                      onClick={() =>
                        void runAction(
                          'probe',
                          `/api/v1/architecture/edges/${encodeURIComponent(selectedEdge.edgeId)}/probe`,
                          'POST',
                          {},
                          `Edge "${selectedEdge.edgeId}" probed through Communication Layer.`
                        )
                      }
                      className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 disabled:opacity-45 text-xs font-semibold text-white"
                    >
                      Live Probe
                    </button>

                    <button
                      disabled={!isAdmin || busyKey !== null}
                      onClick={() =>
                        void runAction(
                          'toggle-edge',
                          `/api/v1/architecture/edges/${encodeURIComponent(selectedEdge.edgeId)}/toggle`,
                          'POST',
                          {
                            enabled: !selectedEdge.enabled,
                            reason: `Admin toggled edge via Observability Center`,
                          },
                          `Edge "${selectedEdge.edgeId}" ${selectedEdge.enabled ? 'disabled' : 'enabled'}.`
                        )
                      }
                      className={`px-3 py-1.5 rounded border text-xs font-semibold disabled:opacity-45 ${
                        selectedEdge.enabled
                          ? 'border-red-400/45 bg-red-500/15 text-red-300 hover:bg-red-500/25'
                          : 'border-[#85AFA1]/45 bg-[#3B6D5F]/20 text-[#85AFA1] hover:bg-[#3B6D5F]/35'
                      }`}
                    >
                      {selectedEdge.enabled ? 'Disable Edge (Admin)' : 'Enable Edge (Admin)'}
                    </button>
                  </div>

                  {/* Admin Contract Editor */}
                  <div className="border-t border-[#353C46] pt-3 space-y-2 text-xs">
                    <div className="font-semibold text-[#D5DAE2]">Data Contract & SLA Policy (Admin)</div>
                    <input
                      type="text"
                      value={contractForm.dataContract}
                      onChange={(e) => setContractForm((f) => ({ ...f, dataContract: e.target.value }))}
                      placeholder="Contract schema name"
                      className="w-full bg-[#23272F] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={contractForm.contractVersion}
                        onChange={(e) => setContractForm((f) => ({ ...f, contractVersion: e.target.value }))}
                        placeholder="Semver"
                        className="bg-[#23272F] border border-[#353C46] rounded px-2 py-1 text-xs font-mono text-[#D5DAE2]"
                      />
                      <input
                        type="number"
                        value={contractForm.timeoutMs}
                        onChange={(e) => setContractForm((f) => ({ ...f, timeoutMs: Number(e.target.value) }))}
                        className="bg-[#23272F] border border-[#353C46] rounded px-2 py-1 text-xs font-mono text-[#D5DAE2]"
                      />
                      <select
                        value={contractForm.dependencyLevel}
                        onChange={(e) => setContractForm((f) => ({ ...f, dependencyLevel: e.target.value as any }))}
                        className="bg-[#23272F] border border-[#353C46] rounded px-2 py-1 text-xs text-[#D5DAE2]"
                      >
                        <option value="critical">critical</option>
                        <option value="high">high</option>
                        <option value="medium">medium</option>
                        <option value="optional">optional</option>
                      </select>
                    </div>
                    <button
                      disabled={!isAdmin || busyKey !== null}
                      onClick={() =>
                        void runAction(
                          'contract',
                          `/api/v1/architecture/edges/${encodeURIComponent(selectedEdge.edgeId)}/contract`,
                          'POST',
                          contractForm,
                          `Contract updated on ${selectedEdge.edgeId}.`
                        )
                      }
                      className="px-3 py-1.5 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] disabled:opacity-45 text-xs text-[#D5DAE2]"
                    >
                      Save Contract Policy
                    </button>
                  </div>
                </>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center py-16 text-xs text-[#9099A6] space-y-2">
                  <Network className="w-7 h-7 text-[#4B6B9B]" />
                  <p className="max-w-xs">
                    {lang === 'fa'
                      ? 'روی هر گره (سرویس، ایجنت، MCP یا دیتابیس) یا خط اتصال در گراف کلیک کنید تا جزئیات زنده، قرارداد و تحلیل اثر قطع ارتباط نمایش داده شود.'
                      : 'Click any node or edge in the live topology canvas to inspect metadata, runtime metrics, data contracts, or run blast-radius impact analysis.'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: SERVICE REGISTRY & COMPONENT REGISTRATION */}
      {subTab === 'registry' && snapshot && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  onClick={() => setRegistryTypeFilter('all')}
                  className={`px-2.5 py-1 rounded text-xs ${
                    registryTypeFilter === 'all' ? 'bg-[#4B6B9B] text-white' : 'bg-[#292E36] text-[#9099A6] border border-[#353C46]'
                  }`}
                >
                  All ({snapshot.nodes.length})
                </button>
                {registryCategories.map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setRegistryTypeFilter(cat)}
                    className={`px-2.5 py-1 rounded text-xs font-mono ${
                      registryTypeFilter === cat
                        ? 'bg-[#4B6B9B] text-white'
                        : 'bg-[#292E36] text-[#9099A6] border border-[#353C46]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
              <div className="divide-y divide-[#353C46] max-h-[520px] overflow-y-auto">
                {registryFilteredNodes.map((comp) => {
                  const Icon = categoryIcon(comp.category);
                  const isCustom = comp.sourceMode === 'registered_service';
                  return (
                    <div key={comp.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Icon className="w-3.5 h-3.5 text-[#89A2CE] shrink-0" />
                          <span className="font-semibold text-[#D5DAE2]">
                            {lang === 'fa' ? comp.labelFa : comp.label}
                          </span>
                          <span className="font-mono text-[11px] text-[#9099A6]">
                            {comp.id} · v{comp.version}
                          </span>
                          <span className={`font-mono text-[11px] font-semibold ${statusTextColor(comp.status)}`}>
                            · {comp.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#9099A6] truncate">{comp.summary}</div>
                        <div className="text-[10px] font-mono text-[#89A2CE]">
                          {comp.protocol} · in:{comp.incomingConnections.length} · out:{comp.outgoingConnections.length} · mode:{comp.sourceMode}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => {
                            setSubTab('graph');
                            setSelectedNodeId(comp.id);
                          }}
                          className="px-2 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-[11px] text-[#D5DAE2]"
                        >
                          Inspect
                        </button>
                        {isOperator && (
                          <button
                            onClick={() =>
                              void runAction(
                                `hb-${comp.id}`,
                                `/api/v1/registry/components/${encodeURIComponent(comp.id)}/heartbeat`,
                                'POST',
                                { healthStatus: 'online' },
                                `Heartbeat updated for ${comp.id}.`
                              )
                            }
                            className="px-2 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#323842] text-[11px] text-[#85AFA1]"
                          >
                            Ping
                          </button>
                        )}
                        {isAdmin && isCustom && (
                          <button
                            onClick={() =>
                              void runAction(
                                `del-${comp.id}`,
                                `/api/v1/registry/components/${encodeURIComponent(comp.id)}`,
                                'DELETE',
                                undefined,
                                `Component ${comp.id} deregistered.`
                              )
                            }
                            className="p-1.5 rounded border border-red-400/35 bg-red-500/10 hover:bg-red-500/20 text-red-300"
                            title="Deregister component"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Register New Component Form */}
          <div className="xl:col-span-4 bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3 h-fit">
            <div className="flex items-center gap-2 text-xs font-bold text-[#D5DAE2] border-b border-[#353C46] pb-2.5">
              <Plus className="w-4 h-4 text-[#89A2CE]" />
              <span>{t('archRegisterBtn')}</span>
            </div>

            <div className="space-y-2.5 text-xs">
              <input
                type="text"
                value={regForm.id}
                onChange={(e) => setRegForm((f) => ({ ...f, id: e.target.value }))}
                placeholder="Component ID (e.g. svc-render-farm)"
                className="w-full bg-[#23272F] border border-[#353C46] rounded px-2.5 py-1.5 text-xs font-mono text-[#D5DAE2] outline-none"
              />
              <input
                type="text"
                value={regForm.name}
                onChange={(e) => setRegForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Display Name"
                className="w-full bg-[#23272F] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={regForm.componentType}
                  onChange={(e) => setRegForm((f) => ({ ...f, componentType: e.target.value }))}
                  className="bg-[#23272F] border border-[#353C46] rounded px-2 py-1.5 text-xs text-[#D5DAE2]"
                >
                  <option value="external">external</option>
                  <option value="worker">worker</option>
                  <option value="ai">ai</option>
                  <option value="mcp">mcp</option>
                  <option value="database">database</option>
                  <option value="studio">studio</option>
                </select>
                <input
                  type="text"
                  value={regForm.version}
                  onChange={(e) => setRegForm((f) => ({ ...f, version: e.target.value }))}
                  placeholder="Version (1.0.0)"
                  className="bg-[#23272F] border border-[#353C46] rounded px-2 py-1.5 text-xs font-mono text-[#D5DAE2]"
                />
              </div>
              <input
                type="text"
                value={regForm.endpointUrl}
                onChange={(e) => setRegForm((f) => ({ ...f, endpointUrl: e.target.value }))}
                placeholder="Public HTTPS Endpoint (optional, SSRF-checked)"
                className="w-full bg-[#23272F] border border-[#353C46] rounded px-2.5 py-1.5 text-xs font-mono text-[#D5DAE2] outline-none"
              />
              <input
                type="text"
                value={regForm.dependenciesCsv}
                onChange={(e) => setRegForm((f) => ({ ...f, dependenciesCsv: e.target.value }))}
                placeholder="Dependencies CSV (e.g. comm-layer, db-studio-core)"
                className="w-full bg-[#23272F] border border-[#353C46] rounded px-2.5 py-1.5 text-xs font-mono text-[#D5DAE2] outline-none"
              />
              <textarea
                rows={2}
                value={regForm.description}
                onChange={(e) => setRegForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Service responsibility..."
                className="w-full bg-[#23272F] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none"
              />
              <button
                disabled={!isOperator || busyKey !== null || !regForm.id.trim() || !regForm.name.trim()}
                onClick={async () => {
                  const res = await runAction(
                    'register-comp',
                    '/api/v1/registry/components',
                    'POST',
                    {
                      id: regForm.id.trim(),
                      name: regForm.name.trim(),
                      componentType: regForm.componentType,
                      layer: regForm.layer,
                      version: regForm.version.trim() || '1.0.0',
                      protocol: regForm.protocol,
                      endpointUrl: regForm.endpointUrl.trim(),
                      description: regForm.description.trim(),
                      dependencies: regForm.dependenciesCsv
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    },
                    `Registered "${regForm.id.trim()}" in Dynamic Registry.`
                  );
                  if (res?.ok !== false && res?.component) {
                    setRegForm((f) => ({ ...f, id: '', name: '', endpointUrl: '', description: '' }));
                  }
                }}
                className="w-full py-2 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 disabled:opacity-45 text-xs font-semibold text-white"
              >
                {t('archRegisterBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: INTEGRATION MANAGER & 10-POINT DEPENDENCY AUDIT */}
      {subTab === 'audit' && snapshot && (
        <div className="space-y-5">
          {/* 10-Point Audit Summary */}
          <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#D5DAE2]">
                {snapshot.audit.healthy ? (
                  <CheckCircle2 className="w-4 h-4 text-[#85AFA1]" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-[#C9AD7D]" />
                )}
                <span>10-Point Automated Architectural Dependency Audit</span>
              </div>
              <span className="text-[11px] font-mono text-[#9099A6] tabular-nums">
                {snapshot.audit.enabledEdges}/{snapshot.audit.totalEdges} edges active · {snapshot.audit.totalNodes} nodes
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
              {Object.entries(snapshot.audit.checksSummary).map(([k, count]) => (
                <div key={k} className="bg-[#23272F] border border-[#353C46] rounded px-2.5 py-2 flex items-center justify-between">
                  <span className="text-[#9099A6] truncate">{k.replace(/_/g, ' ')}</span>
                  <span className={`font-mono font-bold tabular-nums ${count === 0 ? 'text-[#85AFA1]' : 'text-[#C9AD7D]'}`}>
                    {count}
                  </span>
                </div>
              ))}
            </div>

            {snapshot.audit.anomalies.length > 0 && (
              <div className="divide-y divide-[#353C46] border border-[#353C46] rounded bg-[#23272F] max-h-48 overflow-y-auto">
                {snapshot.audit.anomalies.map((a) => (
                  <div key={a.id} className="px-3 py-2 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#D5DAE2]">{a.title}</div>
                      <div className="text-[11px] text-[#9099A6]">{a.description}</div>
                    </div>
                    <span className="font-mono text-[10px] uppercase text-[#C9AD7D] shrink-0">{a.severity}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All Integration Edges Table */}
          <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
              Managed Integration Edges ({snapshot.edges.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#23272F] text-[11px] text-[#9099A6] border-b border-[#353C46]">
                  <tr>
                    <th className="px-3 py-2">Edge ID</th>
                    <th className="px-3 py-2">Route</th>
                    <th className="px-3 py-2">Type / Origin</th>
                    <th className="px-3 py-2">Contract</th>
                    <th className="px-3 py-2">Req / Err</th>
                    <th className="px-3 py-2">Latency</th>
                    <th className="px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#353C46] tabular-nums">
                  {snapshot.edges.map((edge) => (
                    <tr key={edge.edgeId} className="hover:bg-[#23272F]/60">
                      <td className="px-3 py-2 font-mono text-[11px] text-[#89A2CE]">{edge.edgeId}</td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#D5DAE2]">
                        {edge.sourceNode} → {edge.targetNode}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[#9099A6]">
                        {edge.connectionType} · {edge.edgeOrigin === 'observed_runtime' ? 'observed' : 'declared'}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#D5DAE2]">
                        {edge.dataContract}@{edge.contractVersion}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">
                        {edge.requestCount} / <span className={edge.errorCount > 0 ? 'text-red-300' : 'text-[#85AFA1]'}>{edge.errorCount}</span>
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-[#85AFA1]">
                        {edge.lastLatencyMs !== null ? `${edge.lastLatencyMs}ms` : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          onClick={() => {
                            setSubTab('graph');
                            setSelectedEdgeId(edge.edgeId);
                            setSelectedNodeId(null);
                          }}
                          className="text-[11px] text-[#89A2CE] hover:underline"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 5: OBSERVABILITY CENTER (TRACES, OUTBOX & CHANGE LOG) */}
      {subTab === 'observability' && snapshot && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Correlated E2E Traces */}
          <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between text-xs font-semibold text-[#D5DAE2]">
              <span>Correlated Request Traces ({groupedTraces.length})</span>
              <span className="font-mono text-[11px] text-[#9099A6]">Click to highlight on Graph</span>
            </div>
            <div className="divide-y divide-[#353C46] max-h-[420px] overflow-y-auto">
              {groupedTraces.length === 0 ? (
                <div className="p-4 text-xs text-[#9099A6]">No correlated trace spans recorded yet. Run an E2E Trace.</div>
              ) : (
                groupedTraces.map(([corrId, spans]) => (
                  <div
                    key={corrId}
                    onClick={() => {
                      setHighlightedTraceCorrId(corrId);
                      setSubTab('graph');
                    }}
                    className="px-4 py-3 hover:bg-[#23272F]/70 cursor-pointer space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-[#89A2CE]">{corrId}</span>
                      <span className="font-mono text-[11px] text-[#85AFA1] tabular-nums">{spans.length} hops</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1 text-[10px] font-mono text-[#9099A6]">
                      {spans
                        .slice()
                        .reverse()
                        .map((sp) => (
                          <span key={sp.id} className="bg-[#23272F] border border-[#353C46] rounded px-1.5 py-0.5">
                            {sp.sourceNode}→{sp.targetNode} ({sp.latencyMs}ms · {sp.status})
                          </span>
                        ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Transactional Outbox */}
          <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between text-xs font-semibold text-[#D5DAE2]">
              <span>Transactional Outbox Domain Events ({snapshot.outboxEvents.length})</span>
              {isOperator && (
                <button
                  disabled={busyKey !== null}
                  onClick={() =>
                    void runAction(
                      'flush-outbox',
                      '/api/v1/architecture/outbox/flush',
                      'POST',
                      {},
                      'Pending Outbox domain events flushed to subscribers.'
                    )
                  }
                  className="px-2 py-1 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-[11px] font-semibold text-white"
                >
                  {t('archFlushOutboxBtn')}
                </button>
              )}
            </div>
            <div className="divide-y divide-[#353C46] max-h-[420px] overflow-y-auto">
              {snapshot.outboxEvents.map((ev) => (
                <div key={ev.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#D5DAE2] truncate">{ev.eventType}</div>
                    <div className="font-mono text-[10px] text-[#9099A6] truncate">
                      {ev.aggregateType}:{ev.aggregateId} · corr:{ev.correlationId}
                    </div>
                  </div>
                  <span className={`font-mono text-[11px] shrink-0 ${statusTextColor(ev.status)}`}>
                    {ev.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Graph Governance Change Log */}
          <div className="lg:col-span-2 bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] text-xs font-semibold text-[#D5DAE2]">
              Graph Governance & Policy Change History ({snapshot.changeHistory.length})
            </div>
            <div className="divide-y divide-[#353C46] max-h-56 overflow-y-auto">
              {snapshot.changeHistory.length === 0 ? (
                <div className="p-4 text-xs text-[#9099A6]">No governance mutations logged yet.</div>
              ) : (
                snapshot.changeHistory.map((chg) => (
                  <div key={chg.id} className="px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono text-[#89A2CE]">{chg.action}</span>
                      <span className="text-[#D5DAE2] ms-2">{chg.edgeId}</span>
                      {chg.reason && <span className="text-[#9099A6] ms-2">· {chg.reason}</span>}
                    </div>
                    <span className="font-mono text-[11px] text-[#9099A6]">
                      {chg.actor} ({chg.actorRole})
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
