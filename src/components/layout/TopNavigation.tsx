import React, { useEffect, useRef, useState } from 'react';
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
  FolderOpen,
  Settings,
  Maximize2,
  Minimize2,
  Network,
  Activity,
  ShieldAlert,
  Terminal,
  Clapperboard,
  Film,
  Layers,
  Spline,
  Bone,
  Camera,
  LayoutGrid,
  Cpu,
  BarChart3,
  HelpCircle,
} from 'lucide-react';
import { WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { useSystemStatus } from '../../context/SystemStatusContext';
import { PWAInstallButton } from './PWAInstallButton';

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
  onOpenInfraModule?: (mod: 'arch-graph' | 'alerts' | 'health') => void;
  onOpenDirectorConsole?: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onOpenQuickGuide?: () => void;
}

type DesktopMenuKey = 'file' | 'edit' | 'view' | 'system';

interface DesktopMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
  disabled?: boolean;
  active?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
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
  onOpenInfraModule,
  onOpenDirectorConsole,
  isFullscreen = false,
  onToggleFullscreen,
  onOpenQuickGuide,
}) => {
  const { lang, dir, setLang, t } = useI18n();
  const { unreadCount, isNotificationOpen, setIsNotificationOpen, overallHealth } = useSystemStatus();
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleInput, setTitleInput] = useState(projectName);
  const [openMenu, setOpenMenu] = useState<DesktopMenuKey | null>(null);
  const menuBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (menuBarRef.current && !menuBarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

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

  const menus: Record<DesktopMenuKey, { title: string; items: DesktopMenuItem[] }> = {
    file: {
      title: t('menuFile'),
      items: [
        {
          id: 'file-hub',
          label: lang === 'fa' ? 'مرکز پروژه‌ها و سکانس‌ها' : 'Project & Scenes Hub',
          icon: <LayoutGrid className="w-3.5 h-3.5 text-[#89A2CE]" />,
          active: activeWorkspace === 'overview',
          onSelect: () => onSelectWorkspace('overview'),
        },
        {
          id: 'file-save',
          label: lang === 'fa' ? 'ذخیره پروژه' : 'Save Project',
          shortcut: 'Ctrl+S',
          icon: <Save className="w-3.5 h-3.5 text-[#85AFA1]" />,
          onSelect: onSave,
        },
        {
          id: 'file-assets',
          label: t('wsAssets'),
          icon: <FolderOpen className="w-3.5 h-3.5 text-[#C9AD7D]" />,
          active: activeWorkspace === 'assets',
          dividerBefore: true,
          onSelect: () => onSelectWorkspace('assets'),
        },
        {
          id: 'file-render',
          label: lang === 'fa' ? 'صف رندر و خروجی' : 'Render & Export',
          shortcut: 'Ctrl+E',
          icon: <Download className="w-3.5 h-3.5 text-[#89A2CE]" />,
          active: activeWorkspace === 'render',
          onSelect: () => onSelectWorkspace('render'),
        },
        {
          id: 'file-settings',
          label: t('wsSettings'),
          icon: <Settings className="w-3.5 h-3.5 text-[#9DA5B4]" />,
          active: activeWorkspace === 'settings',
          dividerBefore: true,
          onSelect: () => onSelectWorkspace('settings'),
        },
      ],
    },
    edit: {
      title: t('menuEdit'),
      items: [
        {
          id: 'edit-undo',
          label: lang === 'fa' ? 'بازگردانی (Undo)' : 'Undo',
          shortcut: 'Ctrl+Z',
          icon: <RotateCcw className="w-3.5 h-3.5" />,
          disabled: !canUndo,
          onSelect: onUndo,
        },
        {
          id: 'edit-redo',
          label: lang === 'fa' ? 'تکرار (Redo)' : 'Redo',
          shortcut: 'Ctrl+Shift+Z',
          icon: <RotateCw className="w-3.5 h-3.5" />,
          disabled: !canRedo,
          onSelect: onRedo,
        },
        {
          id: 'edit-palette',
          label: lang === 'fa' ? 'پالت دستورات سریع' : 'Command Palette',
          shortcut: 'Ctrl+K',
          icon: <Search className="w-3.5 h-3.5 text-[#89A2CE]" />,
          dividerBefore: true,
          onSelect: onOpenCommandPalette,
        },
        {
          id: 'edit-copilot',
          label: t('copilotTitle'),
          icon: <Sparkles className="w-3.5 h-3.5 text-[#B194BF]" />,
          active: isAiPanelOpen,
          onSelect: onToggleAiPanel,
        },
        ...(onOpenDirectorConsole
          ? [
              {
                id: 'edit-director',
                label: t('directorConsoleTitle'),
                icon: <Clapperboard className="w-3.5 h-3.5 text-[#C9AD7D]" />,
                dividerBefore: true,
                onSelect: onOpenDirectorConsole,
              },
            ]
          : []),
      ],
    },
    view: {
      title: t('menuView'),
      items: [
        {
          id: 'view-animation',
          label: lang === 'fa' ? 'میزکار تولید انیمیشن' : 'Studio Workbench',
          icon: <Layers className="w-3.5 h-3.5 text-[#89A2CE]" />,
          active: activeWorkspace === 'animation',
          onSelect: () => onSelectWorkspace('animation'),
        },
        {
          id: 'view-motion',
          label: lang === 'fa' ? 'موشن و منحنی حرکت' : 'Motion & Graph Curves',
          icon: <Spline className="w-3.5 h-3.5 text-[#85AFA1]" />,
          active: activeWorkspace === 'motion' || activeWorkspace === 'graph',
          onSelect: () => onSelectWorkspace('motion'),
        },
        {
          id: 'view-character',
          label: t('wsCharacter'),
          icon: <Bone className="w-3.5 h-3.5 text-[#C9AD7D]" />,
          active: activeWorkspace === 'character',
          onSelect: () => onSelectWorkspace('character'),
        },
        {
          id: 'view-storyboard',
          label: t('wsStoryboard'),
          icon: <Film className="w-3.5 h-3.5 text-[#9DA5B4]" />,
          active: activeWorkspace === 'storyboard',
          dividerBefore: true,
          onSelect: () => onSelectWorkspace('storyboard'),
        },
        {
          id: 'view-decoupage',
          label: t('wsDecoupage'),
          icon: <Clapperboard className="w-3.5 h-3.5 text-[#B194BF]" />,
          active: activeWorkspace === 'decoupage',
          onSelect: () => onSelectWorkspace('decoupage'),
        },
        {
          id: 'view-lens',
          label: t('wsLens'),
          icon: <Camera className="w-3.5 h-3.5 text-[#89A2CE]" />,
          active: activeWorkspace === 'lens',
          onSelect: () => onSelectWorkspace('lens'),
        },
        ...(onToggleFullscreen
          ? [
              {
                id: 'view-fullscreen',
                label: t('statusBarFullscreen'),
                shortcut: 'F11',
                icon: isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#85AFA1]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 text-[#89A2CE]" />
                ),
                dividerBefore: true,
                onSelect: onToggleFullscreen,
              },
            ]
          : []),
      ],
    },
    system: {
      title: t('menuSystem'),
      items: [
        {
          id: 'sys-arch-graph',
          label: t('infraTabArchGraph'),
          icon: <Network className="w-3.5 h-3.5 text-[#89A2CE]" />,
          onSelect: () => {
            if (onOpenInfraModule) onOpenInfraModule('arch-graph');
            else onSelectWorkspace('infra');
          },
        },
        {
          id: 'sys-health',
          label: t('infraTabHealth'),
          icon: <Activity className="w-3.5 h-3.5 text-[#85AFA1]" />,
          onSelect: () => {
            if (onOpenInfraModule) onOpenInfraModule('health');
            else onSelectWorkspace('infra');
          },
        },
        {
          id: 'sys-alerts',
          label: t('infraTabAlerts'),
          icon: <ShieldAlert className="w-3.5 h-3.5 text-[#CF7A83]" />,
          onSelect: () => {
            if (onOpenInfraModule) onOpenInfraModule('alerts');
            else onSelectWorkspace('infra');
          },
        },
        {
          id: 'sys-infra',
          label: t('wsInfra'),
          icon: <Cpu className="w-3.5 h-3.5 text-[#C9AD7D]" />,
          active: activeWorkspace === 'infra',
          dividerBefore: true,
          onSelect: () => onSelectWorkspace('infra'),
        },
        {
          id: 'sys-reports',
          label: t('wsReports'),
          icon: <BarChart3 className="w-3.5 h-3.5 text-[#9DA5B4]" />,
          active: activeWorkspace === 'reports',
          onSelect: () => onSelectWorkspace('reports'),
        },
        {
          id: 'sys-ai-hub',
          label: t('wsAiStudio'),
          icon: <Terminal className="w-3.5 h-3.5 text-[#B194BF]" />,
          active: activeWorkspace === 'ai-studio',
          onSelect: () => onSelectWorkspace('ai-studio'),
        },
        ...(onOpenQuickGuide
          ? [
              {
                id: 'sys-quick-guide',
                label: t('quickGuideBtn'),
                icon: <HelpCircle className="w-3.5 h-3.5 text-[#89A2CE]" />,
                dividerBefore: true,
                onSelect: onOpenQuickGuide,
              },
            ]
          : []),
      ],
    },
  };

  const Sep = dir === 'rtl' ? ChevronLeft : ChevronRight;

  return (
    <header className="h-11 bg-[#292E36] border-b border-[#353C46] px-2.5 sm:px-3.5 flex items-center justify-between gap-2 sm:gap-3 z-40 select-none text-xs shrink-0">
      {/* Zone 1: Mobile Menu Trigger + App Brand + Desktop Menu Bar + Active Document */}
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
          type="button"
          onClick={() => onSelectWorkspace('animation')}
          className="flex items-center gap-2 pe-2 border-e border-[#353C46] shrink-0 whitespace-nowrap hover:opacity-90 transition-opacity"
          title={t('wsAnimation')}
        >
          <span className="w-6 h-6 rounded-md bg-[#4B6B9B] border border-[#89A2CE]/40 flex items-center justify-center font-black text-[#F1F5FA] text-xs shadow-sm">
            K
          </span>
          <span className="font-bold text-[#E4E8EE] tracking-tight hidden sm:inline">
            {t('brandName')}
          </span>
        </button>

        {/* Native Desktop Application Menu Bar */}
        <nav
          ref={menuBarRef}
          aria-label="System application menu"
          className="hidden md:flex items-center gap-0.5 pe-2 border-e border-[#353C46] shrink-0 relative"
        >
          {(Object.keys(menus) as DesktopMenuKey[]).map((key) => {
            const isOpen = openMenu === key;
            const menu = menus[key];
            return (
              <div key={key} className="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu((prev) => (prev === key ? null : key))}
                  onMouseEnter={() => {
                    if (openMenu && openMenu !== key) setOpenMenu(key);
                  }}
                  aria-expanded={isOpen}
                  className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    isOpen
                      ? 'bg-[#353C46] text-[#F1F5FA]'
                      : 'text-[#BAC2CE] hover:text-[#F1F5FA] hover:bg-[#303640]'
                  }`}
                >
                  {menu.title}
                </button>

                {isOpen && (
                  <div
                    role="menu"
                    className="absolute top-full start-0 mt-1 w-64 rounded-md bg-[#23272F] border border-[#3B4350] shadow-2xl py-1 z-50"
                  >
                    {menu.items.map((item) => (
                      <React.Fragment key={item.id}>
                        {item.dividerBefore && <div className="my-1 border-t border-[#353C46]" />}
                        <button
                          type="button"
                          role="menuitem"
                          disabled={item.disabled}
                          onClick={() => {
                            if (item.disabled) return;
                            setOpenMenu(null);
                            item.onSelect();
                          }}
                          className={`w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-start text-[11px] transition-colors ${
                            item.disabled
                              ? 'text-[#5C6472] cursor-not-allowed'
                              : item.active
                              ? 'bg-[#4B6B9B]/25 text-[#F1F5FA]'
                              : 'text-[#D5DAE2] hover:bg-[#303640] hover:text-white'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="shrink-0">{item.icon}</span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.shortcut && (
                            <kbd className="text-[10px] font-mono tabular-nums text-[#7A8392] shrink-0" dir="ltr">
                              {item.shortcut}
                            </kbd>
                          )}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Editable Project Title + Active Stage Breadcrumb */}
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
              type="button"
              onClick={() => {
                setTitleInput(projectName);
                setIsEditingTitle(true);
              }}
              title={t('clickToRename')}
              className="font-semibold text-[#D5DAE2] hover:text-[#E4E8EE] px-1.5 py-1 rounded-md hover:bg-[#303640] transition-colors truncate max-w-[110px] sm:max-w-[160px] whitespace-nowrap"
            >
              {projectName}
            </button>
          )}

          <Sep className="w-3.5 h-3.5 text-[#7A8392] shrink-0 hidden lg:block" />

          <span className="hidden lg:inline font-medium text-[#9DA5B4] truncate max-w-[140px] whitespace-nowrap">
            {pageLabels[activeWorkspace]}
          </span>

          <span className="hidden 2xl:inline text-[#656E7D]" aria-hidden="true">
            ·
          </span>

          <span className="hidden 2xl:inline text-[11px] text-[#8E97A6] truncate max-w-[140px] whitespace-nowrap">
            {activeSceneName}
          </span>
        </div>
      </div>

      {/* Zone 2: Quiet Save State + History */}
      <div className="hidden lg:flex items-center gap-2.5 shrink-0">
        <span className="hidden xl:inline text-[11px] text-[#8E97A6] font-mono-numbers whitespace-nowrap">
          {lastSavedText}
        </span>

        <div className="flex items-center bg-[#23272F] p-0.5 rounded-md border border-[#353C46]">
          <button
            type="button"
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
            type="button"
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

      {/* Zone 3: Inspector Toggle + Install App + Language + Quick Tools + Export CTA */}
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

        <PWAInstallButton />

        <div
          className="flex items-center bg-[#23272F] p-0.5 rounded-md border border-[#353C46] shrink-0"
          title={t('switchLangTitle')}
        >
          <Languages className="w-3.5 h-3.5 text-[#8E97A6] mx-1 hidden xl:block" />
          <button
            type="button"
            onClick={() => setLang('fa')}
            className={`px-1.5 sm:px-2 py-0.5 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              lang === 'fa' ? 'bg-[#4B6B9B] text-[#F1F5FA]' : 'text-[#9DA5B4] hover:text-[#E4E8EE]'
            }`}
          >
            فارسی
          </button>
          <button
            type="button"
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
            type="button"
            onClick={onOpenCommandPalette}
            className="hidden sm:flex items-center gap-1.5 px-2 py-1 rounded text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640] transition-colors whitespace-nowrap"
            title={t('commandPaletteTitle')}
          >
            <Search className="w-3.5 h-3.5" />
            <kbd className="hidden xl:inline text-[10px] text-[#7A8392] font-mono">⌘K</kbd>
          </button>

          <button
            type="button"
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
            type="button"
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

          {onOpenQuickGuide && (
            <button
              type="button"
              onClick={onOpenQuickGuide}
              title={t('quickGuideBtn')}
              aria-label={t('quickGuideBtn')}
              className="p-1 rounded text-[#89A2CE] hover:text-white hover:bg-[#303640] transition-colors"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectWorkspace('render')}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">{t('render')}</span>
        </button>
      </div>
    </header>
  );
};
