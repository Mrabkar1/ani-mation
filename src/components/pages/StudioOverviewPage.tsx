import React from 'react';
import {
  Clapperboard,
  Layers,
  FolderOpen,
  Download,
  BarChart3,
  Plus,
  Copy,
  Trash2,
  ArrowRight,
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  Play,
  Download as DownloadIcon,
  Sparkles,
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
  onReorderScene?: (sceneId: string, direction: 'up' | 'down') => void;
  onNavigate: (page: WorkspacePreset) => void;
  onLoadSampleAnimation: (sampleId: string, targetWorkspace: 'animation' | 'decoupage' | 'render') => void;
  onImportAllSamples: () => void;
}

export const StudioOverviewPage: React.FC<StudioOverviewPageProps> = ({
  project,
  activeScene,
  onSelectScene,
  onAddScene,
  onDuplicateScene,
  onDeleteScene,
  onReorderScene,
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

  return (
    <div className="flex-1 bg-[#202329] overflow-y-auto overflow-x-hidden text-[#D5DAE2] select-none">
      <div className="max-w-7xl mx-auto px-4 py-5 sm:px-6 sm:py-6 flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#353C46] pb-5">
          <div>
            <h1 className="text-xl font-bold text-[#E4E8EE] tracking-tight">
              {t('pageOverviewTitle')}
            </h1>
            <p className="text-xs text-[#9DA5B4] mt-1 max-w-2xl">
              {t('pageOverviewDesc')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => onNavigate('decoupage')}
              className="px-3.5 py-2 rounded-lg bg-[#292E36] hover:bg-[#303640] border border-[#353C46] text-xs font-medium text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Clapperboard className="w-3.5 h-3.5 text-[#89A2CE]" />
              <span>{t('editSceneInDirector')}</span>
            </button>
            <button
              onClick={() => onNavigate('animation')}
              className="px-4 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-xs font-semibold text-[#F1F5FA] flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>{t('wsAnimation')}</span>
            </button>
          </div>
        </div>

        {/* Clean Tabular KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-[#353C46] border border-[#353C46] rounded-xl overflow-hidden">
          {[
            { label: t('statScenes'), value: project.scenes.length },
            { label: t('statTotalShots'), value: totalShots },
            { label: t('statActiveLayers'), value: activeScene.layers.length },
            { label: t('statKeyframes'), value: totalKeyframes },
            { label: t('statAssets'), value: project.assets.length },
            { label: t('statDuration'), value: `${durationSecs}s` },
          ].map((stat) => (
            <div key={stat.label} className="bg-[#292E36] px-4 py-3.5 flex flex-col gap-1">
              <span className="text-[11px] text-[#9DA5B4] truncate">{stat.label}</span>
              <span className="text-lg font-bold text-[#E4E8EE] font-mono-numbers" dir="ltr">
                {stat.value}
              </span>
            </div>
          ))}
        </div>

        {/* Scene Hierarchy & Composition Specs Split */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Scenes & Sequence Hierarchy */}
          <section className="lg:col-span-2 bg-[#292E36] border border-[#353C46] rounded-xl overflow-hidden">
            <div className="px-4 py-3.5 border-b border-[#353C46] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#E4E8EE] truncate">
                  {t('sceneManagerTitle')}
                </h2>
                <p className="text-[11px] text-[#9DA5B4] mt-0.5 truncate">
                  {t('sceneManagerSub')}
                </p>
              </div>
              <button
                onClick={() => onAddScene()}
                className="px-3 py-1.5 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('newSceneBtn')}</span>
              </button>
            </div>

            <div className="divide-y divide-[#353C46]">
              {project.scenes.map((scene, idx) => {
                const isActive = scene.id === activeScene.id;
                const sceneFrames = scene.shots.reduce((sum, sh) => sum + sh.duration, 0);
                const sceneSecs = (sceneFrames / Math.max(1, project.fps)).toFixed(1);
                return (
                  <div
                    key={scene.id}
                    onClick={() => onSelectScene(scene.id)}
                    className={`px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 cursor-pointer transition-colors ${
                      isActive ? 'bg-[#4B6B9B]/18' : 'hover:bg-[#303640]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-mono-numbers text-[#8E97A6] shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-[#E4E8EE] truncate">
                            {scene.name}
                          </span>
                          {isActive && (
                            <span className="text-[11px] font-medium text-[#89A2CE] shrink-0">
                              · {t('activeBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#9DA5B4] font-mono-numbers mt-0.5 flex items-center gap-1.5 flex-wrap">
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
                      {onReorderScene && (
                        <>
                          <button
                            onClick={() => onReorderScene(scene.id, 'up')}
                            disabled={idx === 0}
                            title={t('moveSceneUpTitle')}
                            className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#303640] disabled:opacity-30 transition-colors"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onReorderScene(scene.id, 'down')}
                            disabled={idx === project.scenes.length - 1}
                            title={t('moveSceneDownTitle')}
                            className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#303640] disabled:opacity-30 transition-colors"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        onClick={() => {
                          onSelectScene(scene.id);
                          onNavigate('decoupage');
                        }}
                        className="px-2.5 py-1 rounded-md bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-[11px] text-[#D5DAE2] hover:text-[#E4E8EE] whitespace-nowrap transition-colors"
                      >
                        {t('editSceneInDirector')}
                      </button>
                      <button
                        onClick={() => onDuplicateScene(scene.id)}
                        title={t('duplicateScene')}
                        className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#303640] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => project.scenes.length > 1 && onDeleteScene(scene.id)}
                        disabled={project.scenes.length <= 1}
                        title={t('deleteScene')}
                        className="p-1.5 rounded-md text-[#9DA5B4] hover:text-[#CF7A83] hover:bg-[#CF7A83]/15 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right Column: Project Specs & Module Shortcuts */}
          <aside className="bg-[#292E36] border border-[#353C46] rounded-xl p-4 flex flex-col gap-4">
            <h2 className="text-sm font-semibold text-[#E4E8EE]">
              {t('projectSpecsCard')}
            </h2>

            <div className="divide-y divide-[#353C46] text-xs">
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('outputResolutionLabel')}</span>
                <span className="font-mono-numbers text-[#89A2CE] font-semibold" dir="ltr">
                  {project.settings?.resolution || '1080p'} ({project.settings?.width || 1920}×{project.settings?.height || 1080})
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('canvasSizeLabel')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                  {project.width} × {project.height}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('frameRateLabel')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                  {project.fps} FPS
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('targetDurationLabel')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                  {project.totalFrames}f ({durationSecs}s)
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-2">
                <span className="text-[#9DA5B4]">{t('sceneLookSummary')}</span>
                <span className="font-mono-numbers text-[#D5DAE2] truncate" dir="ltr">
                  {activeScene.atmosphere?.lighting || 'default'} · {activeScene.lens?.focalLength || 35}mm
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-[#353C46] flex flex-col gap-2">
              <button
                onClick={() => onNavigate('reports')}
                className="w-full px-3 py-2 rounded-lg bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-xs font-medium text-[#D5DAE2] flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <BarChart3 className="w-3.5 h-3.5 text-[#89A2CE]" />
                  <span>{t('wsReports')}</span>
                </span>
                <ArrowIcon className="w-3.5 h-3.5 text-[#8E97A6]" />
              </button>
              <button
                onClick={() => onNavigate('assets')}
                className="w-full px-3 py-2 rounded-lg bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-xs font-medium text-[#D5DAE2] flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <FolderOpen className="w-3.5 h-3.5 text-[#85AFA1]" />
                  <span>{t('wsAssets')}</span>
                </span>
                <ArrowIcon className="w-3.5 h-3.5 text-[#8E97A6]" />
              </button>
              <button
                onClick={() => onNavigate('render')}
                className="w-full px-3 py-2 rounded-lg bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-xs font-medium text-[#D5DAE2] flex items-center justify-between transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Download className="w-3.5 h-3.5 text-[#C9AD7D]" />
                  <span>{t('wsRender')}</span>
                </span>
                <ArrowIcon className="w-3.5 h-3.5 text-[#8E97A6]" />
              </button>
            </div>
          </aside>
        </div>

        {/* Ready-to-Play Sample Test Animations */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#E4E8EE]">
                {t('testAnimationsTitle')}
              </h2>
              <p className="text-[11px] text-[#9DA5B4] mt-0.5">
                {t('testAnimationsSub')}
              </p>
            </div>
            <button
              onClick={onImportAllSamples}
              className="px-3 py-1.5 rounded-lg bg-[#292E36] hover:bg-[#303640] border border-[#353C46] text-xs font-medium text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#B194BF]" />
              <span>{t('loadAllTestsBtn')}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {SAMPLE_ANIMATIONS.map((sample) => (
              <div
                key={sample.id}
                className="bg-[#292E36] border border-[#353C46] hover:border-[#89A2CE]/55 rounded-xl p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#9DA5B4]">
                    <span className="font-medium truncate" style={{ color: sample.accentColor }}>
                      {t(sample.categoryKey)}
                    </span>
                    <span className="font-mono-numbers text-[#8E97A6] shrink-0" dir="ltr">
                      {(() => {
                        const secs = Math.round(sample.durationFrames / Math.max(1, sample.fps));
                        const mm = String(Math.floor(secs / 60)).padStart(2, '0');
                        const ss = String(secs % 60).padStart(2, '0');
                        return secs >= 60
                          ? `${mm}:${ss} (${sample.durationFrames}f · ${sample.fps}fps)`
                          : `${sample.durationFrames}f · ${sample.fps}fps`;
                      })()}
                    </span>
                  </div>
                  <h3 className="text-xs font-semibold text-[#E4E8EE]">
                    {t(sample.titleKey)}
                  </h3>
                  <p className="text-[11px] text-[#9DA5B4] leading-relaxed line-clamp-2">
                    {t(sample.descKey)}
                  </p>
                  {sample.licenseLabel && (
                    <span className="text-[10px] font-mono text-[#85AFA1] truncate" dir="ltr">
                      {sample.licenseLabel}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t border-[#353C46]">
                  <button
                    onClick={() => onLoadSampleAnimation(sample.id, 'animation')}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] text-[11px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition-colors"
                  >
                    <Play className="w-3 h-3" />
                    <span>{t('loadAndPlayTest')}</span>
                  </button>
                  <button
                    onClick={() => onLoadSampleAnimation(sample.id, 'render')}
                    title={t('downloadTestBtn')}
                    className="px-2.5 py-1.5 rounded-lg bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-[11px] font-medium text-[#85AFA1] flex items-center gap-1 whitespace-nowrap transition-colors"
                  >
                    <DownloadIcon className="w-3 h-3" />
                    <span>{t('downloadTestBtn')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
