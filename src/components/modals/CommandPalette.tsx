import React, { useState, useEffect } from 'react';
import { Search, Sparkles, Film, Sliders, Layers, Eye, Download, Play, BarChart3, Server } from 'lucide-react';
import { WorkspacePreset, ToolType } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { MotionModalBackdrop, MotionModalCard } from '../../motion/motionPrimitives';

interface CommandPaletteProps {
  onClose: () => void;
  onSelectTool: (tool: ToolType) => void;
  onSelectWorkspace: (ws: WorkspacePreset) => void;
  onTogglePlay: () => void;
  onToggleOnionSkin: () => void;
  onOpenRenderModal: () => void;
  onToggleAiPanel: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  onClose,
  onSelectTool,
  onSelectWorkspace,
  onTogglePlay,
  onToggleOnionSkin,
  onOpenRenderModal,
  onToggleAiPanel,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');

  const commands = [
    { label: t('wsOverview'), category: t('navCatManagement'), action: () => onSelectWorkspace('overview'), icon: <Layers className="w-4 h-4 text-zinc-300" /> },
    { label: t('wsReports'), category: t('navCatManagement'), action: () => onSelectWorkspace('reports'), icon: <BarChart3 className="w-4 h-4 text-cyan-400" /> },
    { label: t('wsDecoupage'), category: t('navCatPreProd'), action: () => onSelectWorkspace('decoupage'), icon: <Film className="w-4 h-4 text-cyan-400" /> },
    { label: t('wsStoryboard'), category: t('cmdCatWorkspace'), action: () => onSelectWorkspace('storyboard'), icon: <Film className="w-4 h-4 text-blue-400" /> },
    { label: t('wsAnimation'), category: t('navCatProduction'), action: () => onSelectWorkspace('animation'), icon: <Layers className="w-4 h-4 text-violet-400" /> },
    { label: t('cmdWsRigging'), category: t('cmdCatWorkspace'), action: () => onSelectWorkspace('character'), icon: <Layers className="w-4 h-4 text-amber-400" /> },
    { label: t('cmdWsMotion'), category: t('cmdCatWorkspace'), action: () => onSelectWorkspace('motion'), icon: <Sliders className="w-4 h-4 text-violet-400" /> },
    { label: t('wsAiStudio'), category: t('cmdCatAi'), action: () => onSelectWorkspace('ai-studio'), icon: <Sparkles className="w-4 h-4 text-pink-400" /> },
    { label: t('wsAssets'), category: t('navCatAiAssets'), action: () => onSelectWorkspace('assets'), icon: <Layers className="w-4 h-4 text-emerald-400" /> },
    { label: t('cmdOpenRender'), category: t('cmdCatExport'), action: onOpenRenderModal, icon: <Download className="w-4 h-4 text-violet-400" /> },
    { label: t('wsInfra'), category: t('navCatOutputSystem'), action: () => onSelectWorkspace('infra'), icon: <Server className="w-4 h-4 text-emerald-400" /> },
    { label: t('wsSettings'), category: t('navCatOutputSystem'), action: () => onSelectWorkspace('settings'), icon: <Sliders className="w-4 h-4 text-zinc-400" /> },
    { label: t('cmdPlayPause'), category: t('cmdCatPlayback'), action: onTogglePlay, icon: <Play className="w-4 h-4 text-emerald-400" /> },
    { label: t('cmdToggleAi'), category: t('cmdCatAi'), action: onToggleAiPanel, icon: <Sparkles className="w-4 h-4 text-pink-400" /> },
    { label: t('cmdToggleOnion'), category: t('cmdCatView'), action: onToggleOnionSkin, icon: <Eye className="w-4 h-4 text-cyan-400" /> },
    { label: t('cmdToolPen'), category: t('cmdCatTool'), action: () => onSelectTool('pen'), icon: <Search className="w-4 h-4 text-zinc-400" /> },
    { label: t('cmdToolBone'), category: t('cmdCatTool'), action: () => onSelectTool('bone'), icon: <Search className="w-4 h-4 text-zinc-400" /> },
    { label: t('cmdToolText'), category: t('cmdCatTool'), action: () => onSelectTool('text'), icon: <Search className="w-4 h-4 text-zinc-400" /> },
  ];

  const filtered = commands.filter(
    (c) =>
      c.label.toLowerCase().includes(query.toLowerCase()) ||
      c.category.toLowerCase().includes(query.toLowerCase())
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <MotionModalBackdrop className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center pt-24 p-4">
      <MotionModalCard className="bg-[#0f1118] border border-[#1f2230] rounded-xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200">
        {/* Search Input Bar */}
        <div className="h-12 px-4 bg-[#13151e] border-b border-[#1f2230] flex items-center gap-3">
          <Search className="w-4 h-4 text-zinc-400" />
          <input
            type="text"
            placeholder={t('searchCommandsPlaceholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
            className="w-full bg-transparent text-sm text-white placeholder:text-zinc-500 outline-none"
          />
          <kbd className="bg-[#242738] text-zinc-400 px-1.5 py-0.5 rounded text-[10px] font-mono">ESC</kbd>
        </div>

        {/* Command List */}
        <div className="max-h-80 overflow-y-auto p-2 flex flex-col gap-1">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-zinc-500">{t('noMatchingCommands')}</div>
          ) : (
            filtered.map((cmd, i) => (
              <button
                key={i}
                onClick={() => {
                  cmd.action();
                  onClose();
                }}
                className="p-2.5 rounded-lg hover:bg-violet-600 hover:text-white flex items-center justify-between text-start transition-colors group"
              >
                <div className="flex items-center gap-2.5">
                  {cmd.icon}
                  <span className="font-medium text-zinc-200 group-hover:text-white text-xs">
                    {cmd.label}
                  </span>
                </div>
                <span className="text-[10px] font-mono text-zinc-500 group-hover:text-violet-200 uppercase">
                  {cmd.category}
                </span>
              </button>
            ))
          )}
        </div>
      </MotionModalCard>
    </MotionModalBackdrop>
  );
};
