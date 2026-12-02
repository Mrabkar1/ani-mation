import React, { useState } from 'react';
import {
  RotateCcw,
  RotateCw,
  Save,
  Download,
  Upload,
  Settings,
  Search,
  Sparkles,
  Clapperboard,
  Languages,
} from 'lucide-react';
import { WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';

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
  const { lang, setLang, t } = useI18n();
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(projectName);

  const workspaces: { id: WorkspacePreset; label: string }[] = [
    { id: 'decoupage', label: t('wsDecoupage') },
    { id: 'animation', label: t('wsAnimation') },
    { id: 'character', label: t('wsCharacter') },
    { id: 'motion', label: t('wsMotion') },
    { id: 'graph', label: t('wsGraph') },
    { id: 'storyboard', label: t('wsStoryboard') },
    { id: 'render', label: t('wsRender') },
  ];

  const handleTitleSubmit = () => {
    if (titleInput.trim()) {
      onUpdateProjectName(titleInput.trim());
    }
    setIsEditingTitle(false);
  };

  return (
    <header className="h-12 bg-[#0f1118] border-b border-[#1f2230] px-3 flex items-center justify-between gap-3 z-30 select-none text-xs shrink-0">
      {/* Left Zone: Brand, Project Title, Save State, Undo/Redo, Scene Trigger */}
      <div className="flex items-center gap-2.5 min-w-0">
        {/* Studio Wordmark */}
        <div className="flex items-center gap-2 pe-2.5 border-e border-[#222536] shrink-0">
          <div className="w-6 h-6 rounded-md bg-gradient-to-tr from-violet-600 to-indigo-500 flex items-center justify-center font-black text-white text-xs shadow-sm">
            K
          </div>
          <span className="font-bold text-zinc-100 tracking-tight hidden sm:inline whitespace-nowrap">
            {t('brandName')}
          </span>
        </div>

        {/* Editable Project Title + Quiet Save Status */}
        <div className="flex items-center gap-2 min-w-0">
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
              className="bg-[#181b26] text-zinc-100 px-2 py-1 rounded-md border border-violet-500 outline-none text-xs font-medium w-48"
            />
          ) : (
            <button
              onClick={() => {
                setTitleInput(projectName);
                setIsEditingTitle(true);
              }}
              title={t('clickToRename')}
              className="font-semibold text-zinc-200 hover:text-white px-2 py-1 rounded-md hover:bg-[#191c28] transition-colors truncate max-w-[175px]"
            >
              {projectName}
            </button>
          )}

          <span className="hidden xl:inline text-[11px] text-zinc-500 font-mono-numbers whitespace-nowrap truncate max-w-[140px]">
            {lastSavedText}
          </span>
        </div>

        {/* History Controls */}
        <div className="flex items-center bg-[#151822] p-0.5 rounded-md border border-[#232738] shrink-0">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title={t('undoTitle')}
            className={`p-1 rounded transition-colors ${
              canUndo ? 'text-zinc-300 hover:text-white hover:bg-[#23273a]' : 'text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title={t('redoTitle')}
            className={`p-1 rounded transition-colors ${
              canRedo ? 'text-zinc-300 hover:text-white hover:bg-[#23273a]' : 'text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Active Scene Quick Console */}
        <button
          onClick={onOpenDirectorConsole}
          className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#151822] hover:bg-[#1e2230] border border-[#232738] text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
          title={t('openDirectorConsole')}
        >
          <Clapperboard className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="font-medium text-[11px] truncate max-w-[130px]">{activeSceneName}</span>
        </button>
      </div>

      {/* Center Zone: Unified Workspace Switcher */}
      <nav className="hidden md:flex items-center gap-0.5 bg-[#151822] p-0.5 rounded-lg border border-[#232738] overflow-x-auto">
        {workspaces.map((ws) => (
          <button
            key={ws.id}
            onClick={() => onSelectWorkspace(ws.id)}
            className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              activeWorkspace === ws.id
                ? 'bg-violet-600 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#1e2230]'
            }`}
          >
            {ws.id === 'decoupage' && <Clapperboard className="w-3 h-3 shrink-0" />}
            <span>{ws.label}</span>
          </button>
        ))}
      </nav>

      {/* Right Zone: Language, Search/Tools Dock, AI Hub & Primary Render CTA */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Bilingual Switcher */}
        <div
          className="flex items-center bg-[#151822] p-0.5 rounded-md border border-[#232738] shrink-0"
          title={t('switchLangTitle')}
        >
          <Languages className="w-3.5 h-3.5 text-zinc-500 mx-1 hidden 2xl:block" />
          <button
            onClick={() => setLang('fa')}
            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors whitespace-nowrap ${
              lang === 'fa' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            فارسی
          </button>
          <button
            onClick={() => setLang('en')}
            className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors whitespace-nowrap ${
              lang === 'en' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            EN
          </button>
        </div>

        {/* Grouped Utility Actions */}
        <div className="flex items-center bg-[#151822] p-0.5 rounded-md border border-[#232738] shrink-0">
          <button
            onClick={onOpenCommandPalette}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-[#202434] transition-colors whitespace-nowrap"
            title={t('commandPaletteTitle')}
          >
            <Search className="w-3.5 h-3.5" />
            <kbd className="hidden xl:inline text-[9px] text-zinc-500 font-mono">⌘K</kbd>
          </button>

          <button
            onClick={onToggleAiPanel}
            className={`p-1 rounded transition-colors ${
              isAiPanelOpen
                ? 'bg-violet-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#202434]'
            }`}
            title={t('toggleAiPanelTitle')}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-3.5 bg-[#262a3d] mx-0.5" />

          <button
            onClick={onOpenImportModal}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-[#202434] transition-colors"
            title={t('importMediaTitle')}
          >
            <Upload className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onOpenSettingsModal}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-[#202434] transition-colors"
            title={t('settingsTitle')}
          >
            <Settings className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onSave}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-[#202434] transition-colors"
            title={t('saveProjectTitle')}
          >
            <Save className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* AI Studio Hub */}
        <button
          onClick={onOpenAiHubModal}
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors bg-[#1a1829] border border-violet-500/45 hover:border-violet-400 text-violet-200 hover:text-white whitespace-nowrap shrink-0"
          title={t('openAiHubTitle')}
        >
          <Sparkles className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="text-[11px] font-semibold">{t('aiStudioHub')}</span>
        </button>

        {/* Primary Export / Render CTA */}
        <button
          onClick={onOpenRenderModal}
          className="flex items-center gap-1.5 px-3 py-1 bg-violet-600 hover:bg-violet-500 text-white font-semibold rounded-md shadow-sm transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('render')}</span>
        </button>
      </div>
    </header>
  );
};
