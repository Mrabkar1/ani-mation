import React, { useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Save,
  Download,
  Upload,
  Settings,
  Search,
  Bell,
  Sliders,
  CheckCircle2,
  FolderOpen,
  Film,
  Sparkles,
  User,
  LayoutGrid,
  Clapperboard,
} from 'lucide-react';
import { WorkspacePreset } from '../../types/animation';

interface TopNavigationProps {
  projectName: string;
  onUpdateProjectName: (name: string) => void;
  activeWorkspace: WorkspacePreset;
  onSelectWorkspace: (ws: WorkspacePreset) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  lastSavedText: string;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onOpenRenderModal: () => void;
  onOpenImportModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenCommandPalette: () => void;
  onToggleAiPanel: () => void;
  isAiPanelOpen: boolean;
  onOpenAiHubModal: () => void;
  onOpenDirectorConsole: () => void;
  activeSceneName: string;
}

export const TopNavigation: React.FC<TopNavigationProps> = ({
  projectName,
  onUpdateProjectName,
  activeWorkspace,
  onSelectWorkspace,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSave,
  lastSavedText,
  isPlaying,
  onTogglePlay,
  onOpenRenderModal,
  onOpenImportModal,
  onOpenSettingsModal,
  onOpenCommandPalette,
  onToggleAiPanel,
  isAiPanelOpen,
  onOpenAiHubModal,
  onOpenDirectorConsole,
  activeSceneName,
}) => {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(projectName);
  const [showNotifications, setShowNotifications] = useState(false);

  const workspaces: { id: WorkspacePreset; label: string }[] = [
    { id: 'decoupage', label: '🎬 AI Decoupage' },
    { id: 'animation', label: 'Animation' },
    { id: 'character', label: 'Rigging' },
    { id: 'motion', label: 'Motion' },
    { id: 'graph', label: 'Graph' },
    { id: 'storyboard', label: 'Storyboard' },
    { id: 'render', label: 'Render' },
  ];

  const handleTitleSubmit = () => {
    if (titleInput.trim()) {
      onUpdateProjectName(titleInput.trim());
    }
    setIsEditingTitle(false);
  };

  return (
    <header className="h-12 bg-[#12131a] border-b border-[#222533] px-3 flex items-center justify-between z-30 select-none text-xs">
      {/* Left: Brand, Project Title, Save & History */}
      <div className="flex items-center gap-3">
        {/* Studio Logo */}
        <div className="flex items-center gap-2 pr-2 border-r border-[#242738]">
          <div className="w-6 h-6 rounded bg-gradient-to-tr from-violet-600 to-pink-500 flex items-center justify-center font-black text-white text-xs shadow-sm">
            K
          </div>
          <span className="font-bold text-zinc-100 tracking-tight hidden sm:inline">KINETIX</span>
        </div>

        {/* Editable Project Title */}
        <div className="flex items-center gap-2">
          {isEditingTitle ? (
            <input
              type="text"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
              onBlur={handleTitleSubmit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleTitleSubmit();
                if (e.key === 'Escape') setIsEditingTitle(false);
              }}
              autoFocus
              className="bg-[#1b1e2b] text-zinc-100 px-2 py-1 rounded border border-violet-500 outline-none text-xs font-medium w-52"
            />
          ) : (
            <button
              onClick={() => {
                setTitleInput(projectName);
                setIsEditingTitle(true);
              }}
              title="Click to rename project"
              className="font-medium text-zinc-200 hover:text-white px-2 py-1 rounded hover:bg-[#1a1c26] transition-colors truncate max-w-[200px]"
            >
              {projectName}
            </button>
          )}

          {/* Auto-save status */}
          <span className="text-[11px] text-zinc-500 flex items-center gap-1">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
            {lastSavedText}
          </span>
        </div>

        {/* History: Undo / Redo */}
        <div className="flex items-center gap-0.5 ml-2 bg-[#171923] p-0.5 rounded border border-[#262939]">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            className={`p-1 rounded transition-colors ${
              canUndo ? 'text-zinc-300 hover:text-white hover:bg-[#252839]' : 'text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            className={`p-1 rounded transition-colors ${
              canRedo ? 'text-zinc-300 hover:text-white hover:bg-[#252839]' : 'text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Scene Director & Prompt Engineering Trigger */}
        <button
          onClick={onOpenDirectorConsole}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#171923] hover:bg-[#202334] border border-[#272b3c] text-zinc-300 hover:text-white transition-colors"
          title="Open Scene Director & Prompt Engineering Console"
        >
          <Clapperboard className="w-3.5 h-3.5 text-cyan-400" />
          <span className="font-semibold text-[11px] truncate max-w-32">{activeSceneName}</span>
        </button>
      </div>

      {/* Center: Workspace Presets Switcher */}
      <div className="hidden md:flex items-center gap-1 bg-[#171923] p-1 rounded-md border border-[#252838]">
        {workspaces.map((ws) => (
          <button
            key={ws.id}
            onClick={() => onSelectWorkspace(ws.id)}
            className={`px-3 py-1 rounded text-[11px] font-medium transition-all ${
              activeWorkspace === ws.id
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#222535]'
            }`}
          >
            {ws.label}
          </button>
        ))}
      </div>

      {/* Right: Quick Tools, Search (Cmd+K), AI Panel, Export */}
      <div className="flex items-center gap-2">
        {/* Command Search */}
        <button
          onClick={onOpenCommandPalette}
          className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#171923] hover:bg-[#222535] border border-[#252838] text-zinc-400 hover:text-zinc-200 transition-colors"
          title="Command Palette (Cmd+K / Ctrl+K)"
        >
          <Search className="w-3.5 h-3.5" />
          <span className="hidden lg:inline text-[11px]">Search...</span>
          <kbd className="hidden lg:inline text-[9px] bg-[#222538] text-zinc-400 px-1 py-0.5 rounded font-mono">⌘K</kbd>
        </button>

        {/* AI Studio Hub Button */}
        <button
          onClick={onOpenAiHubModal}
          className="flex items-center gap-1.5 px-3 py-1 rounded font-medium transition-all bg-gradient-to-r from-violet-600/30 to-pink-600/30 border border-violet-500/60 hover:border-violet-400 text-violet-200 hover:text-white shadow-[0_0_12px_rgba(139,92,246,0.3)]"
          title="Open AI Animation Production Studio Hub"
        >
          <Sparkles className="w-3.5 h-3.5 text-pink-400 animate-pulse" />
          <span className="text-[11px] font-bold">AI Studio Hub</span>
        </button>

        {/* AI Quick Assistant Toggle */}
        <button
          onClick={onToggleAiPanel}
          className={`p-1.5 rounded transition-all border ${
            isAiPanelOpen
              ? 'bg-violet-600 text-white border-violet-400'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1f2230] border-[#252838]'
          }`}
          title="Toggle Quick AI Assistant Panel"
        >
          <Sparkles className="w-3.5 h-3.5" />
        </button>

        {/* Import Assets */}
        <button
          onClick={onOpenImportModal}
          className="p-1.5 rounded text-zinc-400 hover:text-zinc-200 hover:bg-[#1f2230] transition-colors"
          title="Import Media (Image, Audio, SVG, Lottie)"
        >
          <Upload className="w-4 h-4" />
        </button>

        {/* Settings */}
        <button
          onClick={onOpenSettingsModal}
          className="p-1.5 rounded text-zinc-400 hover:text-zinc-200 hover:bg-[#1f2230] transition-colors"
          title="Project & Studio Settings"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Save button */}
        <button
          onClick={onSave}
          className="p-1.5 rounded text-zinc-400 hover:text-zinc-200 hover:bg-[#1f2230] transition-colors"
          title="Save Project (Ctrl+S)"
        >
          <Save className="w-4 h-4" />
        </button>

        {/* Render / Export Button */}
        <button
          onClick={onOpenRenderModal}
          className="flex items-center gap-1.5 px-3 py-1 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-semibold rounded shadow-sm hover:shadow transition-all"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Render</span>
        </button>
      </div>
    </header>
  );
};
