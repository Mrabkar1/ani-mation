import React, { useState } from 'react';
import { Layer } from '../../types/animation';
import {
  Sparkles,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import { AiApplyResult, describeSkipped } from '../../engine/aiCommands';
import { errorMessage, postJson } from '../../lib/api';
import { AiProjectContext } from '../../lib/aiContext';
import { useI18n } from '../../i18n/LanguageContext';

interface AiAssistantPanelProps {
  activeLayer: Layer | null;
  currentFrame: number;
  onExecuteCommands: (commands: any[], summary: string) => AiApplyResult;
  projectContext?: AiProjectContext;
  onClose: () => void;
}

export const AiAssistantPanel: React.FC<AiAssistantPanelProps> = ({
  activeLayer,
  currentFrame,
  onExecuteCommands,
  projectContext,
  onClose,
}) => {
  const { lang, dir, t } = useI18n();
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [history, setHistory] = useState<
    { prompt: string; summary: string; explanation: string; time: string; status: 'ok' | 'warn' | 'error' }[]
  >([]);

  const quickPrompts = [
    {
      label: t('qpSmoothRightLabel'),
      query: t('qpSmoothRightQuery'),
    },
    {
      label: t('qpBounceLabel'),
      query: t('qpBounceQuery'),
    },
    {
      label: t('qpPushInLabel'),
      query: t('qpPushInQuery'),
    },
    {
      label: t('qpStoryboardLabel'),
      query: t('qpStoryboardQuery'),
    },
  ];

  const handleSubmit = async (userPrompt: string) => {
    if (!userPrompt.trim() || isLoading) return;

    setIsLoading(true);
    const time = new Date().toLocaleTimeString();
    try {
      const data = await postJson('/api/ai/agent', {
        prompt: userPrompt,
        activeLayerId: activeLayer?.id || null,
        currentFrame,
        projectContext,
        language: lang,
      });
      const summaryText = data.summary || t('defaultAiActionSummary');
      const result = onExecuteCommands(data.commands || [], summaryText);
      const notes = [
        describeSkipped(result.skipped),
        data.droppedCommands ? t('droppedCommandsNote', { count: data.droppedCommands }) : '',
      ]
        .filter(Boolean)
        .join(' · ');
      setHistory((prev) => [
        {
          prompt: userPrompt,
          summary:
            result.applied > 0
              ? t('appliedSummary', { summary: summaryText, count: result.applied })
              : t('nothingApplied', { summary: summaryText }),
          explanation: [data.explanation, notes].filter(Boolean).join(' — '),
          time,
          status: result.applied > 0 && !notes ? 'ok' : 'warn',
        },
        ...prev,
      ]);
      if (result.applied > 0) setPrompt('');
    } catch (err) {
      setHistory((prev) => [
        {
          prompt: userPrompt,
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

  return (
    <div className="flex flex-col h-full bg-[#13141b] border-s border-[#222533] select-none text-xs w-80 shrink-0">
      {/* Header */}
      <div className="h-10 px-3 bg-[#171924] border-b border-[#242738] flex items-center justify-between font-bold text-zinc-100">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded bg-gradient-to-tr from-violet-600 to-pink-500 flex items-center justify-center shadow-sm">
            <Sparkles className="w-3 h-3 text-white" />
          </div>
          <span>{t('aiEngineTitle')}</span>
        </div>
        <button
          onClick={onClose}
          className="text-zinc-500 hover:text-white p-1 rounded hover:bg-[#222535]"
        >
          ✕
        </button>
      </div>

      {/* Target Layer Indicator */}
      <div className="p-2.5 bg-[#171925] border-b border-[#232635] flex items-center justify-between text-[11px]">
        <span className="text-zinc-400">{t('targetLayerLabel')}</span>
        <span className="font-semibold text-violet-400 truncate max-w-44">
          {activeLayer ? activeLayer.name : t('allProjectLayers')}
        </span>
      </div>

      {/* Quick Action Prompt Chips */}
      <div className="p-3 border-b border-[#222533] flex flex-col gap-1.5">
        <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
          {t('quickWorkflows')}
        </span>
        <div className="flex flex-col gap-1">
          {quickPrompts.map((qp, i) => (
            <button
              key={i}
              onClick={() => {
                setPrompt(qp.query);
                handleSubmit(qp.query);
              }}
              className="px-2 py-1.5 rounded bg-[#181a25] hover:bg-[#202334] border border-[#262939] text-start text-[11px] text-zinc-300 hover:text-white transition-colors flex items-center justify-between group"
            >
              <span>{qp.label}</span>
              {dir === 'rtl' ? (
                <ArrowLeft className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-violet-400 shrink-0" />
              ) : (
                <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-violet-400 shrink-0" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* History Log Stream */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
          {t('executedActions')}
        </span>

        {history.length === 0 && (
          <p className="text-zinc-500 text-[11px]">{t('noActionsYet')}</p>
        )}

        {history.map((item, idx) => (
          <div
            key={idx}
            className="p-2.5 rounded bg-[#161823] border border-[#242738] flex flex-col gap-1.5 text-[11px]"
          >
            <div className="flex items-center gap-1.5 text-zinc-300 font-medium">
              {item.status === 'ok' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle
                  className={`w-3.5 h-3.5 shrink-0 ${
                    item.status === 'error' ? 'text-red-400' : 'text-amber-400'
                  }`}
                />
              )}
              <span>{item.summary}</span>
              <span className="ms-auto text-[9px] text-zinc-600 font-mono shrink-0" dir="ltr">
                {item.time}
              </span>
            </div>
            <p className="text-zinc-400 text-[10px] leading-relaxed ps-5">{item.explanation}</p>
          </div>
        ))}
      </div>

      {/* Prompt Input Form */}
      <div className="p-3 bg-[#161822] border-t border-[#232635]">
        <div className="relative">
          <textarea
            rows={3}
            placeholder={t('aiPanelPlaceholder')}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(prompt);
              }
            }}
            className="w-full bg-[#101117] text-zinc-100 border border-[#272a3c] rounded p-2.5 outline-none text-xs resize-none placeholder:text-zinc-600 focus:border-violet-500 leading-snug"
          />

          <button
            onClick={() => handleSubmit(prompt)}
            disabled={!prompt.trim() || isLoading}
            className="absolute bottom-2.5 end-2.5 p-1.5 rounded bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-30 disabled:cursor-not-allowed shadow transition-all"
            title={t('executeCommandTitle')}
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
        <div className="text-[9px] text-zinc-500 mt-1 flex items-center justify-between">
          <span>{t('supportsBilingual')}</span>
          <span className="font-mono">{t('aiAgentLabel')}</span>
        </div>
      </div>
    </div>
  );
};
