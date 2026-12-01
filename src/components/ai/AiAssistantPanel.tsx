import React, { useState } from 'react';
import { Layer } from '../../types/animation';
import {
  Sparkles,
  Send,
  Loader2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Wand2,
  Zap,
  ArrowRight,
  Film,
  Camera,
  Play,
  RotateCw,
} from 'lucide-react';
import { AiApplyResult, describeSkipped } from '../../engine/aiCommands';
import { errorMessage, postJson } from '../../lib/api';
import { AiProjectContext } from '../../lib/aiContext';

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
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [history, setHistory] = useState<
    { prompt: string; summary: string; explanation: string; time: string; status: 'ok' | 'warn' | 'error' }[]
  >([]);

  const quickPrompts = [
    {
      label: 'Smooth 200px Right + Ease Out',
      query: 'کاراکتر را 24 فریم به سمت راست حرکت بده، سپس Rotate کن و با Ease Out متوقفش کن',
    },
    {
      label: 'Dynamic Bounce In',
      query: 'Apply an elastic bounce in animation with squash and stretch physics',
    },
    {
      label: 'Cinematic Camera Push-In',
      query: 'Generate dramatic 1.45x push-in camera zoom with subtle shake',
    },
    {
      label: 'Storyboard 3-Shot Progression',
      query: 'Generate a 3-shot cinematic storyboard sequence for this scene',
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
      });
      const result = onExecuteCommands(data.commands || [], data.summary || 'AI Animation Action');
      const notes = [describeSkipped(result.skipped), data.droppedCommands ? `${data.droppedCommands} invalid command(s) rejected by the server` : '']
        .filter(Boolean)
        .join(' · ');
      setHistory((prev) => [
        {
          prompt: userPrompt,
          summary: result.applied > 0 ? `${data.summary} (${result.applied} applied)` : `Nothing applied: ${data.summary}`,
          explanation: [data.explanation, notes].filter(Boolean).join(' — '),
          time,
          status: result.applied > 0 && !notes ? 'ok' : 'warn',
        },
        ...prev,
      ]);
      if (result.applied > 0) setPrompt('');
    } catch (err) {
      setHistory((prev) => [
        { prompt: userPrompt, summary: 'AI request failed', explanation: errorMessage(err), time, status: 'error' },
        ...prev,
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#13141b] border-l border-[#222533] select-none text-xs w-80 shrink-0">
      {/* Header */}
      <div className="h-10 px-3 bg-[#171924] border-b border-[#242738] flex items-center justify-between font-bold text-zinc-100">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded bg-gradient-to-tr from-violet-600 to-pink-500 flex items-center justify-center shadow-sm">
            <Sparkles className="w-3 h-3 text-white" />
          </div>
          <span>AI Animation Engine</span>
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
        <span className="text-zinc-400">Target Layer:</span>
        <span className="font-semibold text-violet-400 truncate max-w-44">
          {activeLayer ? activeLayer.name : 'All Project Layers'}
        </span>
      </div>

      {/* Quick Action Prompt Chips */}
      <div className="p-3 border-b border-[#222533] flex flex-col gap-1.5">
        <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
          Quick Workflows
        </span>
        <div className="flex flex-col gap-1">
          {quickPrompts.map((qp, i) => (
            <button
              key={i}
              onClick={() => {
                setPrompt(qp.query);
                handleSubmit(qp.query);
              }}
              className="px-2 py-1.5 rounded bg-[#181a25] hover:bg-[#202334] border border-[#262939] text-left text-[11px] text-zinc-300 hover:text-white transition-colors flex items-center justify-between group"
            >
              <span>{qp.label}</span>
              <ArrowRight className="w-3 h-3 opacity-0 group-hover:opacity-100 transition-opacity text-violet-400" />
            </button>
          ))}
        </div>
      </div>

      {/* History Log Stream */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        <span className="text-[10px] uppercase font-bold text-zinc-500 tracking-wider">
          Executed Actions
        </span>

        {history.length === 0 && (
          <p className="text-zinc-500 text-[11px]">No actions yet. Describe an animation below.</p>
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
                <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${item.status === 'error' ? 'text-red-400' : 'text-amber-400'}`} />
              )}
              <span>{item.summary}</span>
              <span className="ml-auto text-[9px] text-zinc-600 font-mono shrink-0">{item.time}</span>
            </div>
            <p className="text-zinc-400 text-[10px] leading-relaxed pl-5">
              {item.explanation}
            </p>
          </div>
        ))}
      </div>

      {/* Prompt Input Form */}
      <div className="p-3 bg-[#161822] border-t border-[#232635]">
        <div className="relative">
          <textarea
            rows={3}
            placeholder="Type animation command (e.g. Move hero 200px right, rotate and ease out)..."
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
            className="absolute bottom-2.5 right-2.5 p-1.5 rounded bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-30 disabled:cursor-not-allowed shadow transition-all"
            title="Execute Animation Command"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
        <div className="text-[9px] text-zinc-500 mt-1 flex items-center justify-between">
          <span>Supports English & فارسی instructions</span>
          <span className="font-mono">AI AGENT</span>
        </div>
      </div>
    </div>
  );
};
