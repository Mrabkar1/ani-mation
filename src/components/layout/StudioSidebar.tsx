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
}) => {
  const { dir, t } = useI18n();
  const normalizedPage: WorkspacePreset = activePage === 'graph' ? 'motion' : activePage;

  const groups: NavGroup[] = [
    {
      id: 'management',
      label: t('navCatManagement'),
      items: [
        { id: 'overview', label: t('wsOverview'), icon: LayoutDashboard, meta: scenes.length },
        { id: 'reports', label: t('wsReports'), icon: BarChart3 },
      ],
    },
    {
      id: 'preprod',
      label: t('navCatPreProd'),
      items: [
        { id: 'decoupage', label: t('wsDecoupage'), icon: Clapperboard, meta: activeScene.shots.length },
        { id: 'storyboard', label: t('wsStoryboard'), icon: Film },
      ],
    },
    {
      id: 'production',
      label: t('navCatProduction'),
      items: [
        { id: 'animation', label: t('wsAnimation'), icon: Layers, meta: activeScene.layers.length },
        { id: 'character', label: t('wsCharacter'), icon: GitBranch },
        { id: 'motion', label: t('wsMotion'), icon: Activity },
        { id: 'lens', label: t('wsLens'), icon: Aperture },
      ],
    },
    {
      id: 'ai-assets',
      label: t('navCatAiAssets'),
      items: [
        { id: 'ai-studio', label: t('wsAiStudio'), icon: Sparkles },
        { id: 'reverse-engineering', label: t('wsReverseEng'), icon: ScanSearch },
        { id: 'assets', label: t('wsAssets'), icon: FolderOpen, meta: totalAssets },
      ],
    },
    {
      id: 'output',
      label: t('navCatOutputSystem'),
      items: [
        { id: 'render', label: t('wsRender'), icon: Download },
        { id: 'infra', label: t('wsInfra'), icon: Server },
        { id: 'settings', label: t('wsSettings'), icon: Settings },
      ],
    },
  ];

  return (
    <aside
      aria-label="Studio Navigation"
      className={`h-full bg-[#242830] border-e border-[#353C46] flex flex-col justify-between select-none shrink-0 transition-[width] duration-150 ${
        collapsed ? 'w-14' : 'w-56'
      }`}
    >
      {/* Categorized Navigation Groups */}
      <nav className="flex-1 overflow-y-auto px-2 py-3 flex flex-col gap-4">
        {groups.map((group, gIdx) => (
          <div key={group.id} className="flex flex-col gap-1">
            {!collapsed ? (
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
                  onClick={() => onSelectPage(item.id)}
                  title={item.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center ${
                    collapsed ? 'justify-center px-0 py-2' : 'justify-between px-2.5 py-2'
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
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!collapsed && typeof item.meta === 'number' && (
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
        {!collapsed && (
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
      </div>
    </aside>
  );
};
