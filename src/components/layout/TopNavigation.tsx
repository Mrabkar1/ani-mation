import React, { useState } from 'react';
import {
  RotateCcw,
  RotateCw,
  Save,
  Download,
  Search,
  Sparkles,
  Languages,
  ChevronRight,
  ChevronLeft,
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
  onOpenCommandPalette: () => void;
  onToggleAiPanel: () => void;
  isAiPanelOpen: boolean;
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
  onOpenCommandPalette,
  onToggleAiPanel,
  isAiPanelOpen,
  activeSceneName,
}) => {
  const { lang, dir, setLang, t } = useI18n();
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(projectName);

  const pageLabels: Record<WorkspacePreset, string> = {
    overview: t('wsOverview'),
    reports: t('wsReports'),
    decoupage: t('wsDecoupage'),
    storyboard: t('wsStoryboard'),
    animation: t('wsAnimation'),
    character: t('wsCharacter'),
    motion: t('wsMotion'),
    graph: t('wsMotion'),
    'ai-studio': t('wsAiStudio'),
    assets: t('wsAssets'),
    render: t('wsRender'),
    infra: t('wsInfra'),
    settings: t('wsSettings'),
  };

  const handleTitleSubmit = () => {
    if (titleInput.trim()) {
      onUpdateProjectName(titleInput.trim());
    }
    setIsEditingTitle(false);
  };

  const Sep = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <header className="h-12 bg-[#0f1118] border-b border-[#1f2230] px-4 flex items-center justify-between gap-6 z-30 select-none text-xs shrink-0">
      {/* Zone 1: Brand Wordmark + Project & Page Breadcrumb */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          onClick={() => onSelectWorkspace('overview')}
          className="flex items-center gap-2 pe-3 border-e border-[#1f2230] shrink-0 whitespace-nowrap hover:opacity-90 transition-opacity"
        >
          <span className="w-6 h-6 rounded-md bg-gradient-to-tr from-violet-600 to-indigo-500 flex items-center justify-center font-black text-white text-xs shadow-sm">
            K
          </span>
          <span className="font-bold text-zinc-100 tracking-tight hidden sm:inline">
            {t('brandName')}
          </span>
        </button>

        {/* Editable Project Title + Breadcrumb */}
        <div className="flex items-center gap-1.5 min-w-0">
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
              className="bg-[#161925] text-zinc-100 px-2 py-1 rounded-md border border-violet-500 outline-none text-xs font-medium w-44"
            />
          ) : (
            <button
              onClick={() => {
                setTitleInput(projectName);
                setIsEditingTitle(true);
              }}
              title={t('clickToRename')}
              className="font-semibold text-zinc-200 hover:text-white px-1.5 py-1 rounded-md hover:bg-[#171a26] transition-colors truncate max-w-[170px] whitespace-nowrap"
            >
              {projectName}
            </button>
          )}

          <Sep className="w-3.5 h-3.5 text-zinc-600 shrink-0 hidden md:block" />

          <span className="hidden md:inline font-medium text-zinc-400 truncate max-w-[160px] whitespace-nowrap">
            {pageLabels[activeWorkspace]}
          </span>

          <span className="hidden xl:inline text-zinc-600" aria-hidden="true">
            ·
          </span>

          <span className="hidden xl:inline text-[11px] text-zinc-500 truncate max-w-[150px] whitespace-nowrap">
            {activeSceneName}
          </span>
        </div>
      </div>

      {/* Zone 2: Quiet Save State + History */}
      <div className="hidden lg:flex items-center gap-3 shrink-0">
        <span className="text-[11px] text-zinc-500 font-mono-numbers whitespace-nowrap">
          {lastSavedText}
        </span>

        <div className="flex items-center bg-[#13151e] p-0.5 rounded-md border border-[#1f2230]">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title={t('undoTitle')}
            className={`p-1 rounded transition-colors ${
              canUndo ? 'text-zinc-300 hover:text-white hover:bg-[#1f2230]' : 'text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title={t('redoTitle')}
            className={`p-1 rounded transition-colors ${
              canRedo ? 'text-zinc-300 hover:text-white hover:bg-[#1f2230]' : 'text-zinc-600 cursor-not-allowed'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Zone 3: Language Switcher + Quick Tools + Export CTA */}
      <div className="flex items-center gap-2 shrink-0">
        <div
          className="flex items-center bg-[#13151e] p-0.5 rounded-md border border-[#1f2230] shrink-0"
          title={t('switchLangTitle')}
        >
          <Languages className="w-3.5 h-3.5 text-zinc-500 mx-1 hidden xl:block" />
          <button
            onClick={() => setLang('fa')}
            className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              lang === 'fa' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            فارسی
          </button>
          <button
            onClick={() => setLang('en')}
            className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              lang === 'en' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            EN
          </button>
        </div>

        <div className="flex items-center bg-[#13151e] p-0.5 rounded-md border border-[#1f2230] shrink-0">
          <button
            onClick={onOpenCommandPalette}
            className="flex items-center gap-1.5 px-2 py-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-[#1f2230] transition-colors whitespace-nowrap"
            title={t('commandPaletteTitle')}
          >
            <Search className="w-3.5 h-3.5" />
            <kbd className="hidden xl:inline text-[10px] text-zinc-500 font-mono">⌘K</kbd>
          </button>

          <button
            onClick={onToggleAiPanel}
            className={`p-1 rounded transition-colors ${
              isAiPanelOpen
                ? 'bg-violet-600 text-white'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#1f2230]'
            }`}
            title={t('toggleAiPanelTitle')}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onSave}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-[#1f2230] transition-colors"
            title={t('saveProjectTitle')}
          >
            <Save className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          onClick={() => onSelectWorkspace('render')}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white font-semibold rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{t('render')}</span>
        </button>
      </div>
    </header>
  );
};
