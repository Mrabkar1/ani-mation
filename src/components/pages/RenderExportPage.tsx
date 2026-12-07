import React, { useState } from 'react';
import { Film, Download, Check, Loader2, AlertTriangle } from 'lucide-react';
import { Project, RenderSettings, Scene } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';

interface RenderExportPageProps {
  project: Project;
  activeScene: Scene;
}

export const RenderExportPage: React.FC<RenderExportPageProps> = ({ project, activeScene }) => {
  const { t } = useI18n();
  const [resolution, setResolution] = useState<'4K' | '1080p' | '720p' | 'Square' | 'Story'>('1080p');
  const [format, setFormat] = useState<'mp4' | 'webm' | 'gif' | 'png-seq' | 'json'>('json');
  const [fps, setFps] = useState<number>(project.fps);
  const [quality, setQuality] = useState<number>(90);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRenderFrame, setCurrentRenderFrame] = useState(0);
  const [renderedFileUrl, setRenderedFileUrl] = useState<string | null>(null);

  const AVAILABLE = new Set(['json']);
  const RES_DIMS: Record<string, [number, number]> = {
    '4K': [3840, 2160],
    '1080p': [1920, 1080],
    '720p': [1280, 720],
    Square: [1080, 1080],
    Story: [1080, 1920],
  };

  const startRender = () => {
    if (!AVAILABLE.has(format)) return;
    setIsRendering(true);
    setProgress(0);
    setCurrentRenderFrame(0);
    if (renderedFileUrl) URL.revokeObjectURL(renderedFileUrl);
    setRenderedFileUrl(null);
    const [width, height] = RES_DIMS[resolution];
    const settings: RenderSettings = {
      ...project.settings,
      resolution,
      width,
      height,
      fps: fps as RenderSettings['fps'],
      quality,
      format,
      frameRange: [project.workArea.start, project.workArea.end],
    };
    const payload = { ...project, isPlaying: false, settings, exportedAt: new Date().toISOString() };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    setRenderedFileUrl(URL.createObjectURL(blob));
    setCurrentRenderFrame(project.totalFrames);
    setProgress(100);
    setIsRendering(false);
  };

  const downloadFile = () => {
    if (!renderedFileUrl) return;
    const a = document.createElement('a');
    a.href = renderedFileUrl;
    a.download = `${project.name.replace(/[^\w\-]+/g, '_')}_project.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="flex-1 bg-[#090a0f] overflow-y-auto text-zinc-200 select-none">
      <div className="max-w-5xl mx-auto px-6 py-7 flex flex-col gap-6">
        {/* Header */}
        <div className="border-b border-[#1f2230] pb-5">
          <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <Film className="w-5 h-5 text-violet-400" />
            <span>{t('pageRenderTitle')}</span>
          </h1>
          <p className="text-xs text-zinc-400 mt-1">{t('pageRenderDesc')}</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Export Configuration */}
          <section className="lg:col-span-2 bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-5">
            {/* Format Tabs */}
            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-2">
                {t('outputFormat')}
              </label>
              <div className="grid grid-cols-5 gap-1.5 bg-[#090a0f] p-1 rounded-lg border border-[#1f2230]" dir="ltr">
                {(['webm', 'mp4', 'gif', 'png-seq', 'json'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    onClick={() => {
                      setFormat(fmt);
                      setRenderedFileUrl(null);
                    }}
                    title={AVAILABLE.has(fmt) ? t('exportJsonTooltip') : t('encoderUnavailableTooltip')}
                    className={`py-2 rounded-md font-mono font-medium text-xs uppercase transition-colors whitespace-nowrap ${
                      !AVAILABLE.has(fmt) ? 'opacity-50 ' : ''
                    }${
                      format === fmt
                        ? 'bg-violet-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#161925]'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution Presets */}
            <div>
              <label className="text-xs font-semibold text-zinc-300 block mb-2">
                {t('resolutionPreset')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {[
                  { id: '1080p', label: t('res1080'), dims: '1920 × 1080' },
                  { id: '4K', label: t('res4k'), dims: '3840 × 2160' },
                  { id: 'Square', label: t('resSquare'), dims: '1080 × 1080' },
                  { id: 'Story', label: t('resStory'), dims: '1080 × 1920' },
                  { id: '720p', label: t('res720'), dims: '1280 × 720' },
                ].map((res) => (
                  <button
                    key={res.id}
                    onClick={() => setResolution(res.id as any)}
                    className={`p-3 rounded-lg border text-start transition-colors ${
                      resolution === res.id
                        ? 'bg-violet-600/20 border-violet-500/70 text-white'
                        : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:bg-[#141722]'
                    }`}
                  >
                    <div className="font-semibold text-zinc-100 text-xs">{res.label}</div>
                    <div className="text-[11px] text-zinc-500 font-mono-numbers mt-0.5" dir="ltr">
                      {res.dims}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* FPS & Quality */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-zinc-300 block mb-1.5">
                  {t('framerateFps')}
                </label>
                <select
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-lg px-3 py-2 outline-none font-mono text-xs text-zinc-100 focus:border-violet-500"
                >
                  <option value={24}>{t('fps24Opt')}</option>
                  <option value={30}>{t('fps30Opt')}</option>
                  <option value={60}>{t('fps60Opt')}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-zinc-300 block mb-1.5">
                  {t('encodingQuality', { q: quality })}
                </label>
                <input
                  type="range"
                  min="50"
                  max="100"
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="w-full mt-2 accent-violet-600 cursor-pointer"
                  dir="ltr"
                />
              </div>
            </div>

            {!AVAILABLE.has(format) && (
              <div role="alert" className="p-3 rounded-lg bg-amber-950/30 border border-amber-500/40 flex items-start gap-2 text-amber-200 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{t('formatUnavailableWarning', { fmt: format.toUpperCase() })}</span>
              </div>
            )}

            {isRendering && (
              <div className="bg-[#090a0f] p-3 rounded-lg border border-[#1f2230] flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 text-violet-400 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{t('encodingFrame', { cur: currentRenderFrame, total: project.totalFrames })}</span>
                  </span>
                  <span className="font-mono-numbers font-bold text-white" dir="ltr">
                    {progress}%
                  </span>
                </div>
                <div className="w-full bg-[#1a1d2a] h-2 rounded-full overflow-hidden" dir="ltr">
                  <div
                    style={{ width: `${progress}%` }}
                    className="bg-violet-600 h-full transition-all duration-100"
                  />
                </div>
              </div>
            )}

            {renderedFileUrl && (
              <div className="p-3.5 rounded-lg bg-emerald-950/30 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-emerald-300 font-medium text-xs">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{t('projectJsonReady', { total: project.totalFrames })}</span>
                </div>
                <button
                  onClick={downloadFile}
                  className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('saveFile')}</span>
                </button>
              </div>
            )}

            <div className="pt-3 border-t border-[#1f2230] flex items-center justify-between gap-4">
              <span className="text-xs text-zinc-500 font-mono-numbers">
                {t('framesSummary', { name: project.name, count: project.totalFrames })}
              </span>
              <button
                onClick={startRender}
                disabled={isRendering || !AVAILABLE.has(format)}
                className="flex items-center gap-2 px-5 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>
                  {isRendering
                    ? t('renderingBtn')
                    : format === 'json'
                    ? t('exportJsonBtn')
                    : t('startRenderBtn')}
                </span>
              </button>
            </div>
          </section>

          {/* Right Column: Pre-Flight Summary */}
          <aside className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-white">{t('preflightSummaryTitle')}</h2>
            <p className="text-[11px] text-zinc-400 leading-relaxed">{t('exportBundleDesc')}</p>

            <div className="divide-y divide-[#1f2230] text-xs mt-1">
              <div className="py-2 flex items-center justify-between">
                <span className="text-zinc-400">{t('activeSceneLabel')}</span>
                <span className="text-zinc-100 font-medium truncate max-w-[140px]">{activeScene.name}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-zinc-400">{t('statScenes')}</span>
                <span className="font-mono-numbers text-zinc-100">{project.scenes.length}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-zinc-400">{t('statActiveLayers')}</span>
                <span className="font-mono-numbers text-zinc-100">{activeScene.layers.length}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-zinc-400">{t('playheadWorkArea')}</span>
                <span className="font-mono-numbers text-zinc-100" dir="ltr">
                  F{project.workArea.start}–F{project.workArea.end}
                </span>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
