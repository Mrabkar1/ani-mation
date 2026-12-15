import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  BarChart3,
  Clapperboard,
  Film,
  Layers,
  GitBranch,
  Activity,
  Sparkles,
  FolderOpen,
  Download,
  Settings,
  Server,
  ScanSearch,
  Aperture,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  HelpCircle,
  X,
} from 'lucide-react';
import { Scene, WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';

interface StudioSidebarProps {
  activePage: WorkspacePreset;
  onSelectPage: (page: WorkspacePreset) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  scenes: Scene[];
  activeScene: Scene;
  onSelectScene: (sceneId: string) => void;
  totalAssets: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onOpenQuickGuide?: () => void;
}

interface NavGroup {
  id: string;
  label: string;
  items: {
    id: WorkspacePreset;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    meta?: number;
  }[];
}

export const StudioSidebar: React.FC<StudioSidebarProps> = ({
  activePage,
  onSelectPage,
  collapsed,
  onToggleCollapse,
  scenes,
  activeScene,
  onSelectScene,
  totalAssets,
  mobileOpen = false,
  onCloseMobile,
  onOpenQuickGuide,
}) => {
  const { dir, t } = useI18n();
  const normalizedPage: WorkspacePreset = activePage === 'graph' ? 'motion' : activePage;

  // Clean 4-phase workflow architecture with collapsible sections
  const groups: NavGroup[] = [
    {
      id: 'studio',
      label: t('navGroupWorkspace'),
      items: [
        { id: 'overview', label: t('wsOverview'), icon: LayoutDashboard, meta: scenes.length },
        { id: 'reports', label: t('wsReports'), icon: BarChart3 },
      ],
    },
    {
      id: 'preprod-ai',
      label: t('navGroupPreProdAi'),
      items: [
        { id: 'decoupage', label: t('wsDecoupage'), icon: Clapperboard, meta: activeScene.shots.length },
        { id: 'storyboard', label: t('wsStoryboard'), icon: Film },
        { id: 'ai-studio', label: t('wsAiStudio'), icon: Sparkles },
        { id: 'lens', label: t('wsLens'), icon: Aperture },
        { id: 'reverse-engineering', label: t('wsReverseEng'), icon: ScanSearch },
      ],
    },
    {
      id: 'production',
      label: t('navGroupProduction'),
      items: [
        { id: 'animation', label: t('wsAnimation'), icon: Layers, meta: activeScene.layers.length },
        { id: 'character', label: t('wsCharacter'), icon: GitBranch },
        { id: 'motion', label: t('wsMotion'), icon: Activity },
        { id: 'assets', label: t('wsAssets'), icon: FolderOpen, meta: totalAssets },
      ],
    },
    {
      id: 'delivery-admin',
      label: t('navGroupDeliveryAdmin'),
      items: [
        { id: 'render', label: t('wsRender'), icon: Download },
        { id: 'infra', label: t('wsInfra'), icon: Server },
        { id: 'settings', label: t('wsSettings'), icon: Settings },
      ],
    },
  ];

  // Keep secondary groups collapsed by default unless active, reducing visual clutter
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    'preprod-ai': true,
    'delivery-admin': true,
  });

  useEffect(() => {
    const activeGroup = groups.find((g) => g.items.some((i) => i.id === normalizedPage));
    if (activeGroup && collapsedGroups[activeGroup.id]) {
      setCollapsedGroups((prev) => ({ ...prev, [activeGroup.id]: false }));
    }
  }, [normalizedPage]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleSelectItem = (page: WorkspacePreset) => {
    onSelectPage(page);
    onCloseMobile?.();
  };

  const renderNavBody = (isMobileDrawer: boolean) => {
    const isCollapsed = !isMobileDrawer && collapsed;
    return (
      <>
        {isMobileDrawer && (
          <div className="h-12 px-4 border-b border-[#353C46] bg-[#23272F] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-md bg-[#4B6B9B] flex items-center justify-center font-black text-[#F1F5FA] text-xs">
                K
              </span>
              <span className="font-bold text-xs text-[#E4E8EE]">{t('brandName')}</span>
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={t('closeMenu')}
              className="p-1.5 rounded-lg text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#303640] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Categorized Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 flex flex-col gap-3">
          {groups.map((group, gIdx) => {
            const isGroupCollapsed = !isCollapsed && Boolean(collapsedGroups[group.id]);
            const hasActiveInGroup = group.items.some((item) => item.id === normalizedPage);
            return (
              <div
                key={group.id}
                className={`flex flex-col gap-1 ${
                  gIdx > 0 && !isCollapsed ? 'pt-3 border-t border-[#303640]/80' : ''
                }`}
              >
                {!isCollapsed ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isGroupCollapsed}
                    className="w-full px-2.5 py-1 flex items-center justify-between rounded-md text-[11px] font-semibold text-[#8E97A6] hover:text-[#D5DAE2] transition-colors whitespace-nowrap"
                  >
                    <span className={`truncate ${hasActiveInGroup ? 'text-[#C8D3E6]' : ''}`}>
                      {group.label}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 text-[#758092] transition-transform duration-150 ${
                        isGroupCollapsed ? (dir === 'rtl' ? 'rotate-90' : '-rotate-90') : 'rotate-0'
                      }`}
                    />
                  </button>
                ) : (
                  gIdx > 0 && <div className="mx-2 my-1 h-px bg-[#353C46]" />
                )}

                {!isGroupCollapsed &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = normalizedPage === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectItem(item.id)}
                        title={item.label}
                        aria-current={isActive ? 'page' : undefined}
                        className={`group w-full h-9 flex items-center ${
                          isCollapsed ? 'justify-center px-0' : 'justify-between px-3'
                        } rounded-lg text-[12.5px] transition-colors duration-150 border whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#89A2CE] ${
                          isActive
                            ? 'bg-[#4B6B9B]/20 border-[#89A2CE]/45 text-[#F1F5FA] font-semibold'
                            : 'border-transparent text-[#A4ADBC] hover:text-[#ECEFF4] hover:bg-[#2C313A] font-medium'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 transition-colors ${
                              isActive
                                ? 'text-[#89A2CE]'
                                : 'text-[#7F8899] group-hover:text-[#C8D0DD]'
                            }`}
                          />
                          {!isCollapsed && <span className="truncate">{item.label}</span>}
                        </span>

                        {!isCollapsed && typeof item.meta === 'number' && (
                          <span
                            className={`ms-2 text-[11px] font-mono tabular-nums shrink-0 ${
                              isActive ? 'text-[#A8C0E4]' : 'text-[#768092] group-hover:text-[#A4ADBC]'
                            }`}
                          >
                            {item.meta}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        {/* Bottom Active Scene Context + Collapse Toggle */}
        <div className="border-t border-[#353C46] p-3 flex flex-col gap-2.5 bg-[#202329] shrink-0">
          {!isCollapsed && (
            <div className="flex flex-col gap-1">
              <label className="px-0.5 text-[11px] font-medium text-[#8E97A6]">
                {t('activeSceneLabel')}
              </label>
              <select
                value={activeScene.id}
                onChange={(e) => onSelectScene(e.target.value)}
                className="w-full h-8 bg-[#292E36] border border-[#353C46] rounded-lg px-2.5 text-xs text-[#D5DAE2] outline-none focus:border-[#89A2CE] truncate transition-colors"
              >
                {scenes.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {onOpenQuickGuide && (
            <button
              type="button"
              onClick={() => {
                onOpenQuickGuide();
                onCloseMobile?.();
              }}
              title={t('quickGuideBtn')}
              className={`w-full h-8 flex items-center ${
                isCollapsed ? 'justify-center' : 'gap-2 px-2.5'
              } rounded-lg text-[11px] font-medium text-[#89A2CE] hover:text-white hover:bg-[#292E36] border border-[#353C46]/70 transition-colors whitespace-nowrap`}
            >
              <HelpCircle className="w-4 h-4 shrink-0" />
              {!isCollapsed && <span className="truncate">{t('quickGuideBtn')}</span>}
            </button>
          )}

          {!isMobileDrawer && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={collapsed ? t('expandSidebar') : t('collapseSidebar')}
              className={`w-full h-8 flex items-center ${
                collapsed ? 'justify-center' : 'justify-between px-2.5'
              } rounded-lg text-[11px] text-[#9DA5B4] hover:text-[#ECEFF4] hover:bg-[#292E36] transition-colors whitespace-nowrap`}
            >
              {!collapsed && <span>{t('collapseSidebar')}</span>}
              {collapsed ? (
                <PanelLeftOpen className={`w-4 h-4 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
              ) : (
                <PanelLeftClose className={`w-4 h-4 ${dir === 'rtl' ? 'rotate-180' : ''}`} />
              )}
            </button>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      {/* Desktop & Tablet Rail */}
      <aside
        aria-label="Studio Navigation"
        className={`hidden md:flex h-full bg-[#242830] border-e border-[#353C46] flex-col justify-between select-none shrink-0 transition-[width] duration-150 ${
          collapsed ? 'w-14' : 'w-60'
        }`}
      >
        {renderNavBody(false)}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside
            aria-label="Mobile Studio Navigation"
            className="relative z-10 w-64 max-w-[82vw] h-full bg-[#242830] border-e border-[#353C46] flex flex-col justify-between select-none shadow-2xl"
          >
            {renderNavBody(true)}
          </aside>
        </div>
      )}
    </>
  );
};
