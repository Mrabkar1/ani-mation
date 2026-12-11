import React from 'react';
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
  PanelLeftClose,
  PanelLeftOpen,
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
}) => {
  const { dir, t } = useI18n();
  const normalizedPage: WorkspacePreset = activePage === 'graph' ? 'motion' : activePage;

  // 4 streamlined workflow phases (reduced cognitive overload)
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

  const handleSelectItem = (page: WorkspacePreset) => {
    onSelectPage(page);
    onCloseMobile?.();
  };

  const renderNavBody = (isMobileDrawer: boolean) => {
    const isCollapsed = !isMobileDrawer && collapsed;
    return (
      <>
        {isMobileDrawer && (
          <div className="h-12 px-3 border-b border-[#353C46] bg-[#23272F] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-md bg-[#4B6B9B] flex items-center justify-center font-black text-[#F1F5FA] text-xs">
                K
              </span>
              <span className="font-bold text-xs text-[#E4E8EE]">{t('brandName')}</span>
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label={t('closeMenu')}
              className="p-1.5 rounded-lg text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#303640]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Categorized Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-2 py-3 flex flex-col gap-4">
          {groups.map((group, gIdx) => (
            <div key={group.id} className="flex flex-col gap-1">
              {!isCollapsed ? (
                <div className="px-2.5 pb-1 text-[11px] font-semibold text-[#8E97A6] tracking-tight truncate">
                  {group.label}
                </div>
              ) : (
                gIdx > 0 && <div className="mx-2 my-0.5 h-px bg-[#353C46]" />
              )}

              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = normalizedPage === item.id;
                const isAiOrRig =
                  item.id === 'ai-studio' ||
                  item.id === 'reverse-engineering' ||
                  item.id === 'character' ||
                  item.id === 'motion' ||
                  item.id === 'lens';
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelectItem(item.id)}
                    title={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center ${
                      isCollapsed ? 'justify-center px-0 py-2' : 'justify-between px-2.5 py-2'
                    } rounded-lg text-xs transition-colors border whitespace-nowrap ${
                      isActive
                        ? 'bg-[#4B6B9B]/22 border-[#89A2CE]/45 text-[#E4E8EE] font-semibold'
                        : 'border-transparent text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#292E36] font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#89A2CE]' : isAiOrRig ? 'text-[#B194BF]/85' : 'text-[#8E97A6]'
                        }`}
                      />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </span>

                    {!isCollapsed && typeof item.meta === 'number' && (
                      <span
                        className={`text-[11px] font-mono-numbers shrink-0 ${
                          isActive ? 'text-[#89A2CE]' : 'text-[#8E97A6]'
                        }`}
                      >
                        {item.meta}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Active Scene Context + Collapse Toggle */}
        <div className="border-t border-[#353C46] p-2 flex flex-col gap-2 bg-[#202329]">
          {!isCollapsed && (
            <div className="px-1.5 flex flex-col gap-1">
              <label className="text-[10px] font-medium text-[#8E97A6]">
                {t('activeSceneLabel')}
              </label>
              <select
                value={activeScene.id}
                onChange={(e) => onSelectScene(e.target.value)}
                className="w-full bg-[#292E36] border border-[#353C46] rounded-md px-2 py-1.5 text-[11px] text-[#D5DAE2] outline-none focus:border-[#89A2CE] truncate"
              >
                {scenes.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isMobileDrawer && (
            <button
              onClick={onToggleCollapse}
              title={collapsed ? t('expandSidebar') : t('collapseSidebar')}
              className={`w-full flex items-center ${
                collapsed ? 'justify-center py-2' : 'justify-between px-2.5 py-1.5'
              } rounded-lg text-[11px] text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#292E36] transition-colors whitespace-nowrap`}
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
          collapsed ? 'w-14' : 'w-56'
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
