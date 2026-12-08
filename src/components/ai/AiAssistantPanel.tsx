import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Layer, ToolType, WorkspacePreset } from '../../types/animation';
import {
  Sparkles,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Undo2,
  Redo2,
  Square,
  Wand2,
  Wrench,
  History,
  ThumbsUp,
  ThumbsDown,
  ShieldAlert,
  Lock,
  Layers,
  Activity,
  X,
} from 'lucide-react';
import { AiApplyResult, describeSkipped } from '../../engine/aiCommands';
import { apiRequest, errorMessage, postJson } from '../../lib/api';
import { AiProjectContext, EditorDiagnosticIssue } from '../../lib/aiContext';
import { useI18n } from '../../i18n/LanguageContext';

interface HistorySummaryItem {
  id: string;
  name: string;
  timestamp: number;
}

interface PlanStep {
  stepNumber: number;
  toolName: string;
  targetLayer?: string;
  description: string;
}

interface AiAssistantPanelProps {
  activeLayer: Layer | null;
  currentFrame: number;
  totalFrames?: number;
  activeTool?: ToolType | string;
  activeWorkspace?: WorkspacePreset | string;
  canUndo?: boolean;
  canRedo?: boolean;
  undoHistory?: HistorySummaryItem[];
  redoHistory?: HistorySummaryItem[];
  onUndo?: () => void;
  onRedo?: () => void;
  onExecuteCommands: (commands: any[], summary: string) => AiApplyResult;
  projectContext?: AiProjectContext;
  onClose: () => void;
}

type CopilotTab = 'chat' | 'optimize' | 'tools';
type PipelineStage =
  | 'idle'
  | 'context_sync'
  | 'thinking'
  | 'planning'
  | 'validating'
  | 'applying'
  | 'awaiting_confirmation';

interface CopilotFeedItem {
  id: string;
  prompt: string;
  summary: string;
  explanation: string;
  time: string;
  status: 'ok' | 'warn' | 'error' | 'awaiting' | 'clarify';
  intent?: string;
  riskLevel?: 'safe' | 'moderate' | 'destructive';
  beforeSummary?: string;
  afterSummary?: string;
  planSteps?: PlanStep[];
  pendingCommands?: any[];
  clarifyingQuestion?: string;
  clarificationOptions?: string[];
  proactiveSuggestions?: string[];
  appliedTools?: string[];
  canRollback?: boolean;
  rolledBack?: boolean;
  feedbackSent?: 'accepted' | 'rejected' | 'undone';
}

interface RegistryTool {
  name: string;
  category: string;
  riskLevel: 'safe' | 'moderate' | 'destructive';
  description: string;
  parameters: string[];
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  activeLayer,
  currentFrame,
  totalFrames = 120,
  activeTool = 'select',
  activeWorkspace = 'animation',
  canUndo = false,
  canRedo = false,
  undoHistory = [],
  redoHistory = [],
  onUndo,
  onRedo,
  onExecuteCommands,
  projectContext,
  onClose,
}) => {
  const { lang, dir, t } = useI18n();
  const [activeTab, setActiveTab] = useState<CopilotTab>('chat');
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [stage, setStage] = useState<PipelineStage>('idle');
  const [feed, setFeed] = useState<CopilotFeedItem[]>([]);
  const [toolsRegistry, setToolsRegistry] = useState<RegistryTool[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [aiAnalyzeResult, setAiAnalyzeResult] = useState<{
    summary: string;
    aiRecommendations?: { title: string; detail: string; targetLayerName?: string; suggestedPrompt: string }[];
  } | null>(null);

  const sessionIdRef = useRef<string>(`studio-${Math.random().toString(36).slice(2, 10)}`);
  const abortRef = useRef<AbortController | null>(null);

  const quickPrompts = useMemo(
    () => [
      { label: t('copilotQpSmoothLabel'), query: t('copilotQpSmoothQuery') },
      { label: t('copilotQpSlowerLabel'), query: t('copilotQpSlowerQuery') },
      { label: t('copilotQpLoopLabel'), query: t('copilotQpLoopQuery') },
      { label: t('copilotQpAtmosphereLabel'), query: t('copilotQpAtmosphereQuery') },
    ],
    [t]
  );

  // Load real authoritative Editor Tools Registry + subscribe to real-time SSE stages
  useEffect(() => {
    let active = true;
    apiRequest<{ tools?: RegistryTool[] }>('GET', '/api/v1/copilot/tools')
      .then((res) => {
        if (active && Array.isArray(res?.tools)) {
          setToolsRegistry(res.tools);
        }
      })
      .catch(() => {
        /* ignore offline/registry prefetch error */
      });

    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/v1/events/stream');
      es.addEventListener('copilot_stage', (ev: MessageEvent) => {
        if (!active) return;
        try {
          const payload = JSON.parse(ev.data);
          if (payload?.sessionId === sessionIdRef.current && payload?.stage) {
            const incoming = payload.stage as string;
            if (
              incoming === 'context_sync' ||
              incoming === 'thinking' ||
              incoming === 'planning' ||
              incoming === 'validating' ||
              incoming === 'awaiting_confirmation'
            ) {
              setStage(incoming);
            } else if (incoming === 'ready') {
              setStage('idle');
            }
          }
        } catch {
          /* ignore malformed SSE */
        }
      });
    } catch {
      /* EventSource not available */
    }

    return () => {
      active = false;
      es?.close();
      abortRef.current?.abort();
    };
  }, []);

  const stageLabel = useMemo(() => {
    switch (stage) {
      case 'context_sync':
        return t('copilotStageContext');
      case 'thinking':
        return t('copilotStageThinking');
      case 'planning':
        return t('copilotStagePlanning');
      case 'validating':
        return t('copilotStageValidating');
      case 'applying':
        return t('copilotStageApplying');
      case 'awaiting_confirmation':
        return t('copilotStageAwaiting');
      default:
        return t('copilotStageIdle');
    }
  }, [stage, t]);

  const sendFeedback = async (
    itemId: string,
    outcome: 'accepted' | 'rejected' | 'undone',
    intent?: string,
    toolsUsed?: string[]
  ) => {
    setFeed((prev) => prev.map((it) => (it.id === itemId ? { ...it, feedbackSent: outcome } : it)));
    try {
      await postJson('/api/v1/copilot/feedback', {
        sessionId: sessionIdRef.current,
        outcome,
        intent,
        toolsUsed,
      });
    } catch {
      /* non-fatal telemetry feedback */
    }
  };

  const executePlanCommands = (
    itemId: string,
    userPrompt: string,
    summaryText: string,
    explanationText: string,
    commands: any[],
    extra?: Partial<CopilotFeedItem>
  ) => {
    setStage('applying');
    const result = onExecuteCommands(commands || [], summaryText);
    const notes = [
      describeSkipped(result.skipped),
      extra?.riskLevel ? '' : '',
    ]
      .filter(Boolean)
      .join(' · ');

    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const nextItem: CopilotFeedItem = {
      id: itemId,
      prompt: userPrompt,
      summary:
        result.applied > 0
          ? t('appliedSummary', { summary: summaryText, count: result.applied })
          : t('nothingApplied', { summary: summaryText }),
      explanation: [explanationText, notes].filter(Boolean).join(' — '),
      time,
      status: result.applied > 0 && !notes ? 'ok' : 'warn',
      appliedTools: result.appliedTools,
      canRollback: result.applied > 0,
      ...extra,
      pendingCommands: undefined,
    };
    setFeed((prev) => {
      const exists = prev.some((p) => p.id === itemId);
      return exists ? prev.map((p) => (p.id === itemId ? nextItem : p)) : [nextItem, ...prev];
    });
    setStage('idle');
    return result;
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
    setStage('idle');
    setFeed((prev) => [
      {
        id: `stop-${Date.now()}`,
        prompt: '',
        summary: t('copilotStopBtn'),
        explanation: t('copilotStoppedMsg'),
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        status: 'warn',
      },
      ...prev,
    ]);
  };

  const handleSubmit = async (userPrompt: string) => {
    const cleanPrompt = userPrompt.trim();
    if (!cleanPrompt || isLoading) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setStage('context_sync');
    setActiveTab('chat');
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const itemId = `cp-${Date.now()}`;

    try {
      const data = await postJson(
        '/api/v1/copilot/chat',
        {
          sessionId: sessionIdRef.current,
          prompt: cleanPrompt,
          activeLayerId: activeLayer?.id || null,
          currentFrame,
          projectContext,
          language: lang,
        },
        controller.signal
      );

      if (data.needsClarification) {
        setStage('idle');
        setFeed((prev) => [
          {
            id: itemId,
            prompt: cleanPrompt,
            summary: t('copilotClarifyTitle'),
            explanation: data.explanation || data.summary || '',
            time,
            status: 'clarify',
            intent: data.intent,
            clarifyingQuestion: data.clarifyingQuestion || data.explanation,
            clarificationOptions: Array.isArray(data.clarificationOptions) ? data.clarificationOptions : [],
          },
          ...prev,
        ]);
        setPrompt('');
        return;
      }

      const cmds = Array.isArray(data.commands) ? data.commands : [];
      const summaryText = data.summary || t('defaultAiActionSummary');
      const droppedNote = data.droppedCommands ? t('droppedCommandsNote', { count: data.droppedCommands }) : '';
      const fullExplanation = [data.explanation, droppedNote].filter(Boolean).join(' — ');

      if (data.requiresConfirmation && cmds.length > 0) {
        setStage('awaiting_confirmation');
        setFeed((prev) => [
          {
            id: itemId,
            prompt: cleanPrompt,
            summary: summaryText,
            explanation: fullExplanation,
            time,
            status: 'awaiting',
            intent: data.intent,
            riskLevel: data.riskLevel || 'moderate',
            beforeSummary: data.beforeSummary || '',
            afterSummary: data.afterSummary || '',
            planSteps: Array.isArray(data.planSteps) ? data.planSteps : [],
            pendingCommands: cmds,
            proactiveSuggestions: Array.isArray(data.proactiveSuggestions) ? data.proactiveSuggestions : [],
          },
          ...prev,
        ]);
        setPrompt('');
        return;
      }

      const result = executePlanCommands(itemId, cleanPrompt, summaryText, fullExplanation, cmds, {
        intent: data.intent,
        riskLevel: data.riskLevel || 'safe',
        beforeSummary: data.beforeSummary || '',
        afterSummary: data.afterSummary || '',
        planSteps: Array.isArray(data.planSteps) ? data.planSteps : [],
        proactiveSuggestions: Array.isArray(data.proactiveSuggestions) ? data.proactiveSuggestions : [],
      });

      if (result.applied > 0) {
        setPrompt('');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setStage('idle');
      setFeed((prev) => [
        {
          id: itemId,
          prompt: cleanPrompt,
          summary: t('aiRequestFailed'),
          explanation: errorMessage(err),
          time,
          status: 'error',
        },
        ...prev,
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmPending = (item: CopilotFeedItem) => {
    if (!item.pendingCommands || item.pendingCommands.length === 0) return;
    executePlanCommands(item.id, item.prompt, item.summary, item.explanation, item.pendingCommands, {
      intent: item.intent,
      riskLevel: item.riskLevel,
      beforeSummary: item.beforeSummary,
      afterSummary: item.afterSummary,
      planSteps: item.planSteps,
      proactiveSuggestions: item.proactiveSuggestions,
    });
    sendFeedback(item.id, 'accepted', item.intent, item.pendingCommands.map((c) => c.type));
  };

  const handleRejectPending = (item: CopilotFeedItem) => {
    setStage('idle');
    setFeed((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              status: 'warn',
              pendingCommands: undefined,
              explanation: t('copilotRejectedMsg'),
            }
          : it
      )
    );
    sendFeedback(item.id, 'rejected', item.intent, item.pendingCommands?.map((c) => c.type));
  };

  const handleRollbackItem = (item: CopilotFeedItem) => {
    if (!canUndo || !onUndo) return;
    onUndo();
    setFeed((prev) =>
      prev.map((it) =>
        it.id === item.id
          ? {
              ...it,
              rolledBack: true,
              canRollback: false,
              explanation: `${it.explanation} — ${t('copilotRolledBackMsg')}`,
            }
          : it
      )
    );
    sendFeedback(item.id, 'undone', item.intent, item.appliedTools);
  };

  const handleAnalyzeScene = async () => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    try {
      const res = await postJson('/api/v1/copilot/analyze', {
        sessionId: sessionIdRef.current,
        projectContext,
        language: lang,
      });
      setAiAnalyzeResult({
        summary: res.summary || '',
        aiRecommendations: Array.isArray(res.aiRecommendations) ? res.aiRecommendations : [],
      });
    } catch {
      /* fallback diagnostics remain visible directly from live projectContext.diagnostics */
    } finally {
      setIsAnalyzing(false);
    }
  };

  const liveDiagnostics: EditorDiagnosticIssue[] = projectContext?.diagnostics || [];

  return (
    <aside className="flex flex-col h-full bg-[#292E36] border-s border-[#353C46] select-none text-xs w-[352px] shrink-0 text-[#D5DAE2]">
      {/* Header with Transactional Undo / Redo */}
      <div className="h-11 px-3 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded bg-[#B194BF]/20 border border-[#B194BF]/40 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-[#B194BF]" />
          </div>
          <span className="font-semibold text-[12px] text-[#D5DAE2] truncate">{t('copilotTitle')}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => onUndo?.()}
            disabled={!canUndo}
            title={t('undoTitle')}
            className="p-1.5 rounded bg-[#292E36] hover:bg-[#353C46] border border-[#353C46] text-[#D5DAE2] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onRedo?.()}
            disabled={!canRedo}
            title={t('redoTitle')}
            className="p-1.5 rounded bg-[#292E36] hover:bg-[#353C46] border border-[#353C46] text-[#D5DAE2] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#353C46] transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Live Editor Awareness Bar */}
      <div className="px-3 py-2 bg-[#202329] border-b border-[#353C46] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-[#89A2CE] shrink-0" />
          <span className="font-medium text-[#89A2CE] truncate max-w-[140px]">
            {activeLayer ? activeLayer.name : t('allProjectLayers')}
          </span>
          {activeLayer?.locked && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#C9AD7D]/15 border border-[#C9AD7D]/35 text-[#C9AD7D] text-[10px] whitespace-nowrap shrink-0">
              <Lock className="w-2.5 h-2.5" />
              {t('copilotLockedBadge')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[10px] text-[#9099A6] font-mono tabular-nums shrink-0" dir="ltr">
          <span className="uppercase">{String(activeTool)}</span>
          <span>·</span>
          <span>
            F{currentFrame}/{totalFrames}
          </span>
        </div>
      </div>

      {/* Pipeline Status Banner (real SSE & execution stage) */}
      {(isLoading || stage !== 'idle') && (
        <div className="px-3 py-1.5 bg-[#4B6B9B]/15 border-b border-[#4B6B9B]/35 flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 text-[#89A2CE] min-w-0">
            <Loader2 className={`w-3.5 h-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="truncate font-medium">{stageLabel}</span>
          </div>
          {isLoading && (
            <button
              onClick={handleStop}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#C9AD7D]/20 hover:bg-[#C9AD7D]/30 border border-[#C9AD7D]/40 text-[#C9AD7D] text-[10px] font-medium whitespace-nowrap shrink-0"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              {t('copilotStopBtn')}
            </button>
          )}
        </div>
      )}

      {/* 3 Sub-Tabs: Co-Pilot / Optimize / Tools & History */}
      <div className="grid grid-cols-3 bg-[#23272F] border-b border-[#353C46] p-1 gap-1 shrink-0">
        <button
          onClick={() => setActiveTab('chat')}
          className={`py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activeTab === 'chat'
              ? 'bg-[#4B6B9B] text-white'
              : 'text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#292E36]'
          }`}
        >
          <Sparkles className="w-3 h-3 shrink-0" />
          <span>{t('copilotTabChat')}</span>
        </button>

        <button
          onClick={() => setActiveTab('optimize')}
          className={`py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activeTab === 'optimize'
              ? 'bg-[#4B6B9B] text-white'
              : 'text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#292E36]'
          }`}
        >
          <Wand2 className="w-3 h-3 shrink-0" />
          <span>{t('copilotTabOptimize')}</span>
          {liveDiagnostics.length > 0 && (
            <span className="px-1.5 rounded bg-[#C9AD7D]/20 text-[#C9AD7D] text-[10px] font-mono tabular-nums">
              {liveDiagnostics.length}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('tools')}
          className={`py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activeTab === 'tools'
              ? 'bg-[#4B6B9B] text-white'
              : 'text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#292E36]'
          }`}
        >
          <Wrench className="w-3 h-3 shrink-0" />
          <span>{t('copilotTabTools')}</span>
        </button>
      </div>

      {/* TAB 1: CONVERSATIONAL CO-PILOT */}
      {activeTab === 'chat' && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Quick Context Actions */}
          <div className="p-2.5 border-b border-[#353C46] flex flex-col gap-1.5 shrink-0">
            <span className="text-[10px] uppercase font-semibold text-[#9099A6] tracking-wider">
              {t('quickWorkflows')}
            </span>
            <div className="grid grid-cols-1 gap-1">
              {quickPrompts.map((qp, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setPrompt(qp.query);
                    handleSubmit(qp.query);
                  }}
                  disabled={isLoading}
                  className="px-2.5 py-1.5 rounded bg-[#23272F] hover:bg-[#303641] border border-[#353C46] text-start text-[11px] text-[#D5DAE2] transition-colors flex items-center justify-between gap-2 group disabled:opacity-40"
                >
                  <span className="truncate">{qp.label}</span>
                  {dir === 'rtl' ? (
                    <ArrowLeft className="w-3 h-3 opacity-60 group-hover:opacity-100 text-[#89A2CE] shrink-0" />
                  ) : (
                    <ArrowRight className="w-3 h-3 opacity-60 group-hover:opacity-100 text-[#89A2CE] shrink-0" />
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Action & Conversation Feed */}
          <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2.5 min-h-0">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase font-semibold text-[#9099A6] tracking-wider">
                {t('executedActions')}
              </span>
              <span className="text-[10px] text-[#9099A6] font-mono tabular-nums" dir="ltr">
                {String(activeWorkspace)}
              </span>
            </div>

            {feed.length === 0 && (
              <div className="p-3 rounded bg-[#23272F] border border-[#353C46] text-[#9099A6] text-[11px] leading-relaxed">
                {t('noActionsYet')}
              </div>
            )}

            {feed.map((item) => (
              <div
                key={item.id}
                className={`p-2.5 rounded border flex flex-col gap-2 text-[11px] ${
                  item.status === 'awaiting'
                    ? 'bg-[#23272F] border-[#C9AD7D]/50'
                    : item.status === 'error'
                    ? 'bg-[#23272F] border-red-400/40'
                    : item.status === 'clarify'
                    ? 'bg-[#23272F] border-[#B194BF]/45'
                    : 'bg-[#23272F] border-[#353C46]'
                }`}
              >
                {/* User Query Snippet */}
                {item.prompt && (
                  <div className="text-[10px] text-[#9099A6] border-b border-[#353C46] pb-1.5 leading-snug">
                    {item.prompt}
                  </div>
                )}

                {/* Result Header */}
                <div className="flex items-start gap-1.5 text-[#D5DAE2] font-medium">
                  {item.status === 'ok' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#85AFA1] shrink-0 mt-0.5" />
                  ) : item.status === 'awaiting' ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-[#C9AD7D] shrink-0 mt-0.5" />
                  ) : item.status === 'clarify' ? (
                    <Sparkles className="w-3.5 h-3.5 text-[#B194BF] shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                        item.status === 'error' ? 'text-red-400' : 'text-[#C9AD7D]'
                      }`}
                    />
                  )}
                  <span className="flex-1 leading-snug">{item.summary}</span>
                  <span className="text-[10px] text-[#9099A6] font-mono tabular-nums shrink-0" dir="ltr">
                    {item.time}
                  </span>
                </div>

                {item.explanation && (
                  <p className="text-[#9099A6] text-[11px] leading-relaxed">{item.explanation}</p>
                )}

                {/* Before / After Diff Preview */}
                {(item.beforeSummary || item.afterSummary) && (
                  <div className="grid grid-cols-1 gap-1.5 p-2 rounded bg-[#202329] border border-[#353C46] text-[10px]">
                    {item.beforeSummary && (
                      <div>
                        <span className="font-semibold text-[#C9AD7D]">{t('copilotBeforeLabel')}: </span>
                        <span className="text-[#9099A6]">{item.beforeSummary}</span>
                      </div>
                    )}
                    {item.afterSummary && (
                      <div>
                        <span className="font-semibold text-[#85AFA1]">{t('copilotAfterLabel')}: </span>
                        <span className="text-[#D5DAE2]">{item.afterSummary}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Plan Steps Breakdown */}
                {item.planSteps && item.planSteps.length > 0 && (
                  <div className="flex flex-col gap-1 p-2 rounded bg-[#202329] border border-[#353C46]">
                    <span className="text-[10px] font-semibold text-[#9099A6]">{t('copilotPlanLabel')}</span>
                    {item.planSteps.map((st, idx) => (
                      <div key={idx} className="flex items-start gap-1.5 text-[10px] text-[#D5DAE2]">
                        <span className="font-mono text-[#89A2CE] tabular-nums shrink-0">{st.stepNumber}.</span>
                        <span className="font-mono text-[#B194BF] shrink-0">{st.toolName}</span>
                        <span className="text-[#9099A6] leading-snug">{st.description}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Clarification Options */}
                {item.status === 'clarify' && item.clarifyingQuestion && (
                  <div className="flex flex-col gap-1.5">
                    <p className="text-[#D5DAE2] text-[11px] font-medium">{item.clarifyingQuestion}</p>
                    {item.clarificationOptions && item.clarificationOptions.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {item.clarificationOptions.map((opt, idx) => (
                          <button
                            key={idx}
                            onClick={() => handleSubmit(opt)}
                            className="px-2 py-1 rounded bg-[#202329] hover:bg-[#4B6B9B]/25 border border-[#4B6B9B]/40 text-[#89A2CE] text-[10px] font-medium transition-colors"
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Confirmation Gate for Destructive / Broad Changes */}
                {item.status === 'awaiting' && item.pendingCommands && item.pendingCommands.length > 0 && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={() => handleConfirmPending(item)}
                      className="flex-1 py-1.5 px-2.5 rounded bg-[#3B6D5F] hover:bg-[#85AFA1]/30 border border-[#85AFA1]/40 text-white font-medium text-[11px] whitespace-nowrap transition-colors"
                    >
                      {t('copilotConfirmApply')}
                    </button>
                    <button
                      onClick={() => handleRejectPending(item)}
                      className="py-1.5 px-2.5 rounded bg-[#202329] hover:bg-[#353C46] border border-[#353C46] text-[#D5DAE2] font-medium text-[11px] whitespace-nowrap transition-colors"
                    >
                      {t('copilotRejectPlan')}
                    </button>
                  </div>
                )}

                {/* Rollback + Feedback Row */}
                {item.status === 'ok' && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#353C46]">
                    {item.canRollback && !item.rolledBack ? (
                      <button
                        onClick={() => handleRollbackItem(item)}
                        disabled={!canUndo}
                        className="inline-flex items-center gap-1 text-[10px] text-[#C9AD7D] hover:text-[#D5DAE2] disabled:opacity-40 whitespace-nowrap"
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>{t('copilotRollbackBtn')}</span>
                      </button>
                    ) : (
                      <span className="text-[10px] text-[#9099A6]">
                        {item.rolledBack ? t('copilotRolledBackMsg') : item.appliedTools?.join(', ')}
                      </span>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      {item.feedbackSent ? (
                        <span className="text-[10px] text-[#85AFA1]">{t('copilotFeedbackSaved')}</span>
                      ) : (
                        <>
                          <button
                            onClick={() => sendFeedback(item.id, 'accepted', item.intent, item.appliedTools)}
                            title={t('copilotHelpful')}
                            className="p-1 rounded text-[#9099A6] hover:text-[#85AFA1] hover:bg-[#202329]"
                          >
                            <ThumbsUp className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => sendFeedback(item.id, 'rejected', item.intent, item.appliedTools)}
                            title={t('copilotNotHelpful')}
                            className="p-1 rounded text-[#9099A6] hover:text-[#C9AD7D] hover:bg-[#202329]"
                          >
                            <ThumbsDown className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Proactive Suggestions */}
                {item.proactiveSuggestions && item.proactiveSuggestions.length > 0 && item.status === 'ok' && (
                  <div className="flex flex-col gap-1 pt-1">
                    <span className="text-[10px] text-[#9099A6]">{t('copilotSuggestionsLabel')}</span>
                    <div className="flex flex-wrap gap-1">
                      {item.proactiveSuggestions.map((sg, idx) => (
                        <button
                          key={idx}
                          onClick={() => handleSubmit(sg)}
                          className="px-2 py-1 rounded bg-[#202329] hover:bg-[#303641] border border-[#353C46] text-[#89A2CE] text-[10px] text-start"
                        >
                          {sg}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: PROACTIVE SCENE OPTIMIZATION & DIAGNOSTICS */}
      {activeTab === 'optimize' && (
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 min-h-0">
          <button
            onClick={handleAnalyzeScene}
            disabled={isAnalyzing}
            className="w-full py-2 px-3 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white font-medium text-[11px] flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
            <span>{isAnalyzing ? t('copilotAnalyzingBtn') : t('copilotAnalyzeBtn')}</span>
          </button>

          {aiAnalyzeResult && (
            <div className="p-2.5 rounded bg-[#23272F] border border-[#4B6B9B]/40 flex flex-col gap-2">
              <p className="text-[11px] text-[#D5DAE2] leading-relaxed">{aiAnalyzeResult.summary}</p>
              {aiAnalyzeResult.aiRecommendations?.map((rec, idx) => (
                <div key={idx} className="p-2 rounded bg-[#202329] border border-[#353C46] flex flex-col gap-1.5">
                  <div className="font-medium text-[#89A2CE] text-[11px]">{rec.title}</div>
                  <p className="text-[#9099A6] text-[10px] leading-relaxed">{rec.detail}</p>
                  <button
                    onClick={() => handleSubmit(rec.suggestedPrompt)}
                    className="self-start px-2 py-1 rounded bg-[#4B6B9B]/20 hover:bg-[#4B6B9B]/35 border border-[#4B6B9B]/40 text-[#89A2CE] text-[10px] font-medium"
                  >
                    {t('copilotFixOneClick')}
                  </button>
                </div>
              ))}
            </div>
          )}

          {liveDiagnostics.length === 0 ? (
            <div className="p-3 rounded bg-[#23272F] border border-[#85AFA1]/35 text-[#85AFA1] text-[11px] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t('copilotNoIssues')}</span>
            </div>
          ) : (
            liveDiagnostics.map((diag) => (
              <div
                key={diag.id}
                className="p-2.5 rounded bg-[#23272F] border border-[#353C46] flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`font-medium text-[11px] ${
                      diag.severity === 'warning'
                        ? 'text-[#C9AD7D]'
                        : diag.severity === 'optimization'
                        ? 'text-[#89A2CE]'
                        : 'text-[#D5DAE2]'
                    }`}
                  >
                    {lang === 'fa' ? diag.titleFa : diag.titleEn}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-[#202329] border border-[#353C46] text-[9px] font-mono text-[#9099A6] uppercase shrink-0">
                    {diag.category}
                  </span>
                </div>
                <p className="text-[#9099A6] text-[10px] leading-relaxed">
                  {lang === 'fa' ? diag.detailFa : diag.detailEn}
                </p>
                <button
                  onClick={() => handleSubmit(lang === 'fa' ? diag.suggestedPromptFa : diag.suggestedPromptEn)}
                  className="self-start mt-0.5 px-2.5 py-1 rounded bg-[#4B6B9B]/20 hover:bg-[#4B6B9B]/35 border border-[#4B6B9B]/40 text-[#89A2CE] text-[10px] font-medium whitespace-nowrap"
                >
                  {t('copilotFixOneClick')}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: AUTHORITATIVE TOOLS REGISTRY & TRANSACTION HISTORY */}
      {activeTab === 'tools' && (
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3 min-h-0">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[10px] uppercase font-semibold text-[#9099A6] tracking-wider">
              <History className="w-3 h-3" />
              <span>{t('copilotUndoStackTitle')}</span>
            </div>
            {undoHistory.length === 0 && redoHistory.length === 0 ? (
              <div className="p-2.5 rounded bg-[#23272F] border border-[#353C46] text-[11px] text-[#9099A6]">
                {t('copilotEmptyUndo')}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                {undoHistory.slice(0, 8).map((item) => (
                  <div
                    key={item.id}
                    className="px-2.5 py-1.5 rounded bg-[#23272F] border border-[#353C46] flex items-center justify-between gap-2 text-[10px]"
                  >
                    <span className="text-[#D5DAE2] truncate">{item.name}</span>
                    <span className="text-[#9099A6] font-mono tabular-nums shrink-0" dir="ltr">
                      {new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] uppercase font-semibold text-[#9099A6] tracking-wider">
              {t('copilotRegistryTitle')} ({toolsRegistry.length})
            </span>
            <div className="flex flex-col gap-1.5">
              {toolsRegistry.map((tool) => (
                <div
                  key={tool.name}
                  className="p-2 rounded bg-[#23272F] border border-[#353C46] flex flex-col gap-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] text-[#89A2CE] font-semibold">{tool.name}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono uppercase ${
                        tool.riskLevel === 'destructive'
                          ? 'bg-[#C9AD7D]/20 text-[#C9AD7D]'
                          : tool.riskLevel === 'moderate'
                          ? 'bg-[#B194BF]/20 text-[#B194BF]'
                          : 'bg-[#85AFA1]/15 text-[#85AFA1]'
                      }`}
                    >
                      {tool.riskLevel}
                    </span>
                  </div>
                  <p className="text-[10px] text-[#9099A6] leading-snug">{tool.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Prompt Input Dock */}
      <div className="p-3 bg-[#23272F] border-t border-[#353C46] shrink-0">
        <div className="relative">
          <textarea
            rows={3}
            placeholder={t('copilotPlaceholder')}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(prompt);
              }
            }}
            className="w-full bg-[#202329] text-[#D5DAE2] border border-[#353C46] rounded p-2.5 pe-10 outline-none text-xs resize-none placeholder:text-[#7B8492] focus:border-[#4B6B9B] leading-snug"
          />

          <button
            onClick={() => handleSubmit(prompt)}
            disabled={!prompt.trim() || isLoading}
            className="absolute bottom-2.5 end-2.5 p-1.5 rounded bg-[#4B6B9B] hover:bg-[#4B6B9B]/85 text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            title={t('executeCommandTitle')}
          >
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          </button>
        </div>
        <div className="text-[10px] text-[#9099A6] mt-1.5 flex items-center justify-between gap-2">
          <span className="truncate">{t('supportsBilingual')}</span>
          <span className="font-mono text-[#89A2CE] shrink-0">Gateway · Gemini</span>
        </div>
      </div>
    </aside>
  );
};
