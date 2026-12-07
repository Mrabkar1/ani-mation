import React, { useState } from 'react';
import { FrameRatePreset, Project, RenderSettings, ResolutionPresetId } from '../../types/animation';
import { Download, Film, X, Check, Loader2, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';
import {
  FRAME_RATE_OPTIONS,
  RESOLUTION_DIMS_MAP,
  RESOLUTION_PRESETS,
} from '../../data/videoProfiles';

interface RenderExportModalProps {
  project: Project;
  onClose: () => void;
}

export const RenderExportModal: React.FC<RenderExportModalProps> = ({ project, onClose }) => {
  const { lang, t } = useI18n();
  const [resolution, setResolution] = useState<ResolutionPresetId>(
    project.settings?.resolution || '1080p'
  );
  const [format, setFormat] = useState<'mp4' | 'webm' | 'gif' | 'png-seq' | 'json'>('json');
  const [fps, setFps] = useState<FrameRatePreset>((project.fps as FrameRatePreset) || 24);
  const [quality, setQuality] = useState<number>(project.settings?.quality || 90);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRenderFrame, setCurrentRenderFrame] = useState(0);
  const [renderedFileUrl, setRenderedFileUrl] = useState<string | null>(null);

  const AVAILABLE = new Set(['json']);
  const RES_DIMS = RESOLUTION_DIMS_MAP;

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
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#14151e] border border-[#262939] rounded-xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200">
        {/* Modal Header */}
        <div className="h-12 px-4 bg-[#181a24] border-b border-[#252838] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-white text-sm">
            <Film className="w-4 h-4 text-violet-400" />
            <span>{t('renderModalTitle')}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex flex-col gap-4">
          {/* Format Selection Tabs */}
          <div>
            <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-1.5">
              {t('outputFormat')}
            </label>
            <div className="grid grid-cols-5 gap-1.5 bg-[#101117] p-1 rounded-lg border border-[#222536]" dir="ltr">
              {(['webm', 'mp4', 'gif', 'png-seq', 'json'] as const).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => {
                    setFormat(fmt);
                    setRenderedFileUrl(null);
                  }}
                  title={AVAILABLE.has(fmt) ? t('exportJsonTooltip') : t('encoderUnavailableTooltip')}
                  className={`py-1.5 rounded font-mono font-medium text-[11px] uppercase transition-colors ${
                    !AVAILABLE.has(fmt) ? 'opacity-50 ' : ''
                  }${
                    format === fmt
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {/* Resolution Presets */}
          <div>
            <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-1.5">
              {t('outputResolutionLabel')}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {RESOLUTION_PRESETS.map((res) => (
                <button
                  key={res.id}
                  onClick={() => setResolution(res.id)}
                  className={`p-2 rounded border text-start transition-all ${
                    resolution === res.id
                      ? 'bg-violet-600/20 border-violet-500 text-white'
                      : 'bg-[#181a25] border-[#252839] text-zinc-400 hover:bg-[#202333]'
                  }`}
                >
                  <div className="font-semibold text-zinc-200 text-xs">
                    {lang === 'fa' ? res.labelFa : res.labelEn}
                  </div>
                  <div className="text-[10px] text-zinc-500 font-mono mt-0.5" dir="ltr">
                    {res.width} × {res.height}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Frame Rate & Quality */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
                {t('framerateFps')}
              </label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value) as FrameRatePreset)}
                className="w-full bg-[#181a25] border border-[#252839] rounded p-2 outline-none font-mono text-xs"
              >
                {FRAME_RATE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {lang === 'fa' ? opt.labelFa : opt.labelEn}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-1">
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

          {/* Render Progress Bar */}
          {isRendering && (
            <div className="bg-[#101117] p-3 rounded-lg border border-[#222536] flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-violet-400 font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('encodingFrame', { cur: currentRenderFrame, total: project.totalFrames })}</span>
                </span>
                <span className="font-mono font-bold text-white" dir="ltr">{progress}%</span>
              </div>
              <div className="w-full bg-[#1e202e] h-2 rounded-full overflow-hidden" dir="ltr">
                <div
                  style={{ width: `${progress}%` }}
                  className="bg-gradient-to-r from-violet-600 to-pink-500 h-full transition-all duration-75"
                />
              </div>
            </div>
          )}

          {/* Completed Download Prompt */}
          {renderedFileUrl && (
            <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-300 font-medium text-xs">
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{t('projectJsonReady', { total: project.totalFrames })}</span>
              </div>
              <button
                onClick={downloadFile}
                className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 shadow transition-all shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('saveFile')}</span>
              </button>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="h-14 px-5 bg-[#181a24] border-t border-[#252838] flex items-center justify-between">
          <span className="text-[11px] text-zinc-500 font-mono">
            {t('framesSummary', { name: project.name, count: project.totalFrames })}
          </span>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded text-zinc-400 hover:text-white hover:bg-[#232635] font-medium"
            >
              {t('cancel')}
            </button>
            <button
              onClick={startRender}
              disabled={isRendering || !AVAILABLE.has(format)}
              className="flex items-center gap-2 px-4 py-1.5 rounded bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-bold disabled:opacity-50 transition-all shadow"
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
        </div>
      </div>
    </div>
  );
};
