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
  Menu,
  SlidersHorizontal,
  Bell,
} from 'lucide-react';
import { WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { useSystemStatus } from '../../context/SystemStatusContext';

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
  onToggleMobileMenu?: () => void;
  showInspectorToggle?: boolean;
  isInspectorOpen?: boolean;
  onToggleInspector?: () => void;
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
  onToggleMobileMenu,
  showInspectorToggle = false,
  isInspectorOpen = false,
  onToggleInspector,
}) => {
  const { lang, dir, setLang, t } = useI18n();
  const { unreadCount, isNotificationOpen, setIsNotificationOpen, overallHealth } = useSystemStatus();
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
    'reverse-engineering': t('wsReverseEng'),
    lens: t('wsLens'),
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
    <header className="h-12 bg-[#292E36] border-b border-[#353C46] px-2.5 sm:px-4 flex items-center justify-between gap-2 sm:gap-4 z-30 select-none text-xs shrink-0">
      {/* Zone 1: Mobile Menu Trigger + Brand Wordmark + Project & Page Breadcrumb */}
      <div className="flex items-center gap-2 min-w-0">
        {onToggleMobileMenu && (
          <button
            type="button"
            onClick={onToggleMobileMenu}
            title={t('mobileMenuToggle')}
            aria-label={t('mobileMenuToggle')}
            className="md:hidden p-1.5 rounded-md bg-[#23272F] border border-[#353C46] text-[#D5DAE2] hover:bg-[#303640] transition-colors shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => onSelectWorkspace('overview')}
          className="flex items-center gap-2 pe-2 sm:pe-3 border-e border-[#353C46] shrink-0 whitespace-nowrap hover:opacity-90 transition-opacity"
        >
          <span className="w-6 h-6 rounded-md bg-[#4B6B9B] border border-[#89A2CE]/40 flex items-center justify-center font-black text-[#F1F5FA] text-xs shadow-sm">
            K
          </span>
          <span className="font-bold text-[#E4E8EE] tracking-tight hidden sm:inline">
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
              className="bg-[#23272F] text-[#D5DAE2] px-2 py-1 rounded-md border border-[#89A2CE] outline-none text-xs font-medium w-32 sm:w-44"
            />
          ) : (
            <button
              onClick={() => {
                setTitleInput(projectName);
                setIsEditingTitle(true);
              }}
              title={t('clickToRename')}
              className="font-semibold text-[#D5DAE2] hover:text-[#E4E8EE] px-1.5 py-1 rounded-md hover:bg-[#303640] transition-colors truncate max-w-[110px] sm:max-w-[170px] whitespace-nowrap"
            >
              {projectName}
            </button>
          )}

          <Sep className="w-3.5 h-3.5 text-[#7A8392] shrink-0 hidden md:block" />

          <span className="hidden md:inline font-medium text-[#9DA5B4] truncate max-w-[160px] whitespace-nowrap">
            {pageLabels[activeWorkspace]}
          </span>

          <span className="hidden xl:inline text-[#656E7D]" aria-hidden="true">
            ·
          </span>

          <span className="hidden xl:inline text-[11px] text-[#8E97A6] truncate max-w-[150px] whitespace-nowrap">
            {activeSceneName}
          </span>
        </div>
      </div>

      {/* Zone 2: Quiet Save State + History */}
      <div className="hidden lg:flex items-center gap-3 shrink-0">
        <span className="text-[11px] text-[#8E97A6] font-mono-numbers whitespace-nowrap">
          {lastSavedText}
        </span>

        <div className="flex items-center bg-[#23272F] p-0.5 rounded-md border border-[#353C46]">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title={t('undoTitle')}
            className={`p-1 rounded transition-colors ${
              canUndo ? 'text-[#D5DAE2] hover:text-[#E4E8EE] hover:bg-[#303640]' : 'text-[#5C6472] cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title={t('redoTitle')}
            className={`p-1 rounded transition-colors ${
              canRedo ? 'text-[#D5DAE2] hover:text-[#E4E8EE] hover:bg-[#303640]' : 'text-[#5C6472] cursor-not-allowed'
            }`}
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Zone 3: Language Switcher + Quick Tools + Inspector Toggle + Export CTA */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {showInspectorToggle && onToggleInspector && (
          <button
            type="button"
            onClick={onToggleInspector}
            title={t('toggleInspector')}
            className={`lg:hidden flex items-center gap-1 px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
              isInspectorOpen
                ? 'bg-[#4B6B9B]/25 border-[#89A2CE]/50 text-[#E4E8EE]'
                : 'bg-[#23272F] border-[#353C46] text-[#9DA5B4] hover:text-[#E4E8EE]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px] font-medium">{t('toggleInspector')}</span>
          </button>
        )}

        <div
          className="flex items-center bg-[#23272F] p-0.5 rounded-md border border-[#353C46] shrink-0"
          title={t('switchLangTitle')}
        >
          <Languages className="w-3.5 h-3.5 text-[#8E97A6] mx-1 hidden xl:block" />
          <button
            onClick={() => setLang('fa')}
            className={`px-1.5 sm:px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              lang === 'fa' ? 'bg-[#4B6B9B] text-[#F1F5FA]' : 'text-[#9DA5B4] hover:text-[#E4E8EE]'
            }`}
          >
            فارسی
          </button>
          <button
            onClick={() => setLang('en')}
            className={`px-1.5 sm:px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              lang === 'en' ? 'bg-[#4B6B9B] text-[#F1F5FA]' : 'text-[#9DA5B4] hover:text-[#E4E8EE]'
            }`}
          >
            EN
          </button>
        </div>

        <div className="flex items-center bg-[#23272F] p-0.5 rounded-md border border-[#353C46] shrink-0">
          <button
            onClick={onOpenCommandPalette}
            className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640] transition-colors whitespace-nowrap"
            title={t('commandPaletteTitle')}
          >
            <Search className="w-3.5 h-3.5" />
            <kbd className="hidden xl:inline text-[10px] text-[#7A8392] font-mono">⌘K</kbd>
          </button>

          <button
            onClick={onToggleAiPanel}
            className={`p-1 rounded transition-colors ${
              isAiPanelOpen
                ? 'bg-[#B194BF]/25 text-[#B194BF]'
                : 'text-[#9DA5B4] hover:text-[#B194BF] hover:bg-[#303640]'
            }`}
            title={t('toggleAiPanelTitle')}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onSave}
            className="p-1 rounded text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640] transition-colors"
            title={t('saveProjectTitle')}
          >
            <Save className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setIsNotificationOpen(!isNotificationOpen)}
            title={t('notifBellTitle')}
            aria-label={t('notifBellTitle')}
            className={`relative p-1 rounded transition-colors flex items-center gap-1 ${
              isNotificationOpen
                ? 'bg-[#4B6B9B]/30 text-[#E4E8EE]'
                : overallHealth === 'unavailable'
                ? 'text-[#CF7A83] hover:bg-[#303640]'
                : overallHealth === 'degraded'
                ? 'text-[#C9AD7D] hover:bg-[#303640]'
                : 'text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640]'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            {unreadCount > 0 && (
              <span className="px-1 rounded bg-[#CF7A83] text-white text-[10px] font-mono tabular-nums leading-tight">
                {unreadCount}
              </span>
            )}
          </button>
        </div>

        <button
          onClick={() => onSelectWorkspace('render')}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t('render')}</span>
        </button>
      </div>
    </header>
  );
};
