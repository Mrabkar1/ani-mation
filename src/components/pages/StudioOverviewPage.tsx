import React from 'react';
import {
  Clapperboard,
  Film,
  Layers,
  GitBranch,
  Activity,
  Sparkles,
  FolderOpen,
  Download,
  Plus,
  Copy,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Play,
  Sparkles as SparklesIcon,
} from 'lucide-react';
import { Project, Scene, WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { SAMPLE_ANIMATIONS } from '../../data/sampleAnimations';

interface StudioOverviewPageProps {
  project: Project;
  activeScene: Scene;
  onSelectScene: (sceneId: string) => void;
  onAddScene: (name?: string) => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
  onNavigate: (page: WorkspacePreset) => void;
  onLoadSampleAnimation: (sampleId: string, targetWorkspace: 'animation' | 'decoupage') => void;
  onImportAllSamples: () => void;
}

export const StudioOverviewPage: React.FC<StudioOverviewPageProps> = ({
  project,
  activeScene,
  onSelectScene,
  onAddScene,
  onDuplicateScene,
  onDeleteScene,
  onNavigate,
  onLoadSampleAnimation,
  onImportAllSamples,
}) => {
  const { dir, t } = useI18n();
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  const totalShots = project.scenes.reduce((acc, s) => acc + s.shots.length, 0);
  const totalKeyframes = activeScene.layers.reduce((acc, l) => {
    const counts = Object.values(l.keyframes).reduce(
      (kAcc, arr) => kAcc + (Array.isArray(arr) ? arr.length : 0),
      0
    );
    return acc + counts;
  }, 0);
  const durationSecs = (project.totalFrames / Math.max(1, project.fps)).toFixed(1);

  const departments: {
    id: WorkspacePreset;
    title: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
  }[] = [
    {
      id: 'decoupage',
      title: t('wsDecoupage'),
      desc: t('pageDirectingDesc'),
      icon: Clapperboard,
      accent: 'text-cyan-400',
    },
    {
      id: 'storyboard',
      title: t('wsStoryboard'),
      desc: t('pageStoryboardDesc'),
      icon: Film,
      accent: 'text-blue-400',
    },
    {
      id: 'animation',
      title: t('wsAnimation'),
      desc: t('pageAnimationDesc'),
      icon: Layers,
      accent: 'text-violet-400',
    },
    {
      id: 'character',
      title: t('wsCharacter'),
      desc: t('pageRiggingDesc'),
      icon: GitBranch,
      accent: 'text-pink-400',
    },
    {
      id: 'motion',
      title: t('wsMotion'),
      desc: t('pageMotionDesc'),
      icon: Activity,
      accent: 'text-emerald-400',
    },
    {
      id: 'ai-studio',
      title: t('wsAiStudio'),
      desc: t('pageAiStudioDesc'),
      icon: Sparkles,
      accent: 'text-amber-400',
    },
  ];

  return (
    <div className="flex-1 bg-[#090a0f] overflow-y-auto text-zinc-200 select-none">
      <div className="max-w-6xl mx-auto px-6 py-7 flex flex-col gap-7">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1f2230] pb-5">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight">
              {t('pageOverviewTitle')}
            </h1>
            <p className="text-xs text-zinc-400 mt-1 max-w-2xl">
              {t('pageOverviewDesc')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => onNavigate('decoupage')}
              className="px-3.5 py-2 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Clapperboard className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t('editSceneInDirector')}</span>
            </button>
            <button
              onClick={() => onNavigate('animation')}
              className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{t('wsAnimation')}</span>
            </button>
          </div>
        </div>

        {/* Clean Tabular KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[#1f2230] border border-[#1f2230] rounded-xl overflow-hidden">
          {[
            { label: t('statScenes'), value: project.scenes.length },
            { label: t('statTotalShots'), value: totalShots },
            { label: t('statActiveLayers'), value: activeScene.layers.length },
            { label: t('statKeyframes'), value: totalKeyframes },
            { label: t('statAssets'), value: project.assets.length },
            { label: t('statDuration'), value: `${durationSecs}s` },
          ].map((stat) => (
            <div key={stat.label} className="bg-[#0f1118] px-4 py-3.5 flex flex-col gap-1">
              <span className="text-[11px] text-zinc-400 truncate">{stat.label}</span>
              <span className="text-lg font-bold text-white font-mono-numbers" dir="ltr">
                {stat.value}
              </span>
            </div>
          ))}
        </div>

        {/* Scene Hierarchy & Composition Specs Split */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Scenes & Sequence Hierarchy */}
          <section className="lg:col-span-2 bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#1f2230] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white truncate">
                  {t('sceneManagerTitle')}
                </h2>
                <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                  {t('sceneManagerSub')}
                </p>
              </div>
              <button
                onClick={() => onAddScene()}
                className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('newSceneBtn')}</span>
              </button>
            </div>

            <div className="divide-y divide-[#1f2230]">
              {project.scenes.map((scene, idx) => {
                const isActive = scene.id === activeScene.id;
                const sceneFrames = scene.shots.reduce((sum, sh) => sum + sh.duration, 0);
                const sceneSecs = (sceneFrames / Math.max(1, project.fps)).toFixed(1);
                return (
                  <div
                    key={scene.id}
                    onClick={() => onSelectScene(scene.id)}
                    className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isActive ? 'bg-violet-600/10' : 'hover:bg-[#13151e]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-mono-numbers text-zinc-500 shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-zinc-100 truncate">
                            {scene.name}
                          </span>
                          {isActive && (
                            <span className="text-[11px] font-medium text-violet-300 shrink-0">
                              · {t('activeBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 font-mono-numbers mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{t('shotsCount', { count: scene.shots.length })}</span>
                          <span aria-hidden="true">·</span>
                          <span>{t('layersCount', { count: scene.layers.length })}</span>
                          <span aria-hidden="true">·</span>
                          <span dir="ltr">{sceneSecs}s</span>
                          {scene.lens && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span dir="ltr">{scene.lens.focalLength}mm</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => {
                          onSelectScene(scene.id);
                          onNavigate('decoupage');
                        }}
                        className="px-2.5 py-1 rounded-md bg-[#161925] hover:bg-[#202436] border border-[#1f2230] text-[11px] text-zinc-300 hover:text-white whitespace-nowrap transition-colors"
                      >
                        {t('editSceneInDirector')}
                      </button>
                      <button
                        onClick={() => onDuplicateScene(scene.id)}
                        title={t('duplicateScene')}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-[#1b1e2c] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => project.scenes.length > 1 && onDeleteScene(scene.id)}
                        disabled={project.scenes.length <= 1}
                        title={t('deleteScene')}
                        className="p-1.5 rounded-md text-zinc-400 hover:text-rose-300 hover:bg-rose-950/40 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right Column: Project Specs & Quick Actions */}
          <aside className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-4">
            <h2 className="text-sm font-semibold text-white">
              {t('projectSpecsCard')}
            </h2>

            <div className="divide-y divide-[#1f2230] text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-zinc-400">{t('outputResolutionLabel')}</span>
                <span className="font-mono-numbers text-violet-300 font-semibold" dir="ltr">
                  {project.settings?.resolution || '1080p'} ({project.settings?.width || 1920}×{project.settings?.height || 1080})
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-zinc-400">{t('canvasSizeLabel')}</span>
                <span className="font-mono-numbers text-zinc-100" dir="ltr">
                  {project.width} × {project.height}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-zinc-400">{t('frameRateLabel')}</span>
                <span className="font-mono-numbers text-zinc-100" dir="ltr">
                  {project.fps} FPS
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-zinc-400">{t('targetDurationLabel')}</span>
                <span className="font-mono-numbers text-zinc-100" dir="ltr">
                  {project.totalFrames}f ({durationSecs}s)
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-zinc-400">{t('sceneLookSummary')}</span>
                <span className="font-mono-numbers text-zinc-200 truncate" dir="ltr">
                  {activeScene.atmosphere?.lighting || 'default'} · {activeScene.lens?.focalLength || 35}mm
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-[#1f2230] flex flex-col gap-2">
              <button
                onClick={() => onNavigate('assets')}
                className="w-full px-3 py-2 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{t('wsAssets')}</span>
                </span>
                <ArrowIcon className="w-3.5 h-3.5 text-zinc-500" />
              </button>
              <button
                onClick={() => onNavigate('render')}
                className="w-full px-3 py-2 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-violet-400" />
                  <span>{t('wsRender')}</span>
                </span>
                <ArrowIcon className="w-3.5 h-3.5 text-zinc-500" />
              </button>
            </div>
          </aside>
        </div>

        {/* Ready-to-Play Test Animations */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">
                {t('testAnimationsTitle')}
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                {t('testAnimationsSub')}
              </p>
            </div>
            <button
              onClick={onImportAllSamples}
              className="px-3 py-1.5 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <SparklesIcon className="w-3.5 h-3.5 text-violet-400" />
              <span>{t('loadAllTestsBtn')}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {SAMPLE_ANIMATIONS.map((sample) => (
              <div
                key={sample.id}
                className="bg-[#0f1118] border border-[#1f2230] hover:border-violet-500/40 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span className="font-medium truncate" style={{ color: sample.accentColor }}>
                      {t(sample.categoryKey)}
                    </span>
                    <span className="font-mono-numbers text-zinc-500 shrink-0" dir="ltr">
                      {sample.durationFrames}f · {sample.fps}fps
                    </span>
                  </div>
                  <h3 className="text-xs font-semibold text-white">
                    {t(sample.titleKey)}
                  </h3>
                  <p className="text-[11px] text-zinc-400 leading-relaxed line-clamp-2">
                    {t(sample.descKey)}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t border-[#1f2230]">
                  <button
                    onClick={() => onLoadSampleAnimation(sample.id, 'animation')}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
                  >
                    <Play className="w-3 h-3" />
                    <span>{t('loadAndPlayTest')}</span>
                  </button>
                  <button
                    onClick={() => onLoadSampleAnimation(sample.id, 'decoupage')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-[11px] font-medium text-zinc-300 hover:text-white whitespace-nowrap transition-colors"
                  >
                    {t('openInDirector')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Studio Departments Directory */}
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold text-white">
            {t('quickEnterProduction')}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {departments.map((dept) => {
              const Icon = dept.icon;
              return (
                <button
                  key={dept.id}
                  onClick={() => onNavigate(dept.id)}
                  className="bg-[#0f1118] hover:bg-[#131620] border border-[#1f2230] hover:border-violet-500/40 rounded-xl p-4 text-start flex flex-col gap-2 transition-colors group"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="flex items-center gap-2">
                      <Icon className={`w-4 h-4 ${dept.accent} shrink-0`} />
                      <span className="text-sm font-semibold text-white group-hover:text-violet-200 transition-colors">
                        {dept.title}
                      </span>
                    </div>
                    <ArrowIcon className="w-3.5 h-3.5 text-zinc-600 group-hover:text-violet-300 transition-colors shrink-0" />
                  </div>
                  <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                    {dept.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
