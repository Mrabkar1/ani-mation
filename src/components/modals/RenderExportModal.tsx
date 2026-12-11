import React, { useState, useEffect } from 'react';
import { FrameRatePreset, Project, RenderSettings, ResolutionPresetId } from '../../types/animation';
import { Download, Film, X, Check, Loader2, AlertTriangle } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';
import {
  FRAME_RATE_OPTIONS,
  RESOLUTION_DIMS_MAP,
  RESOLUTION_PRESETS,
} from '../../data/videoProfiles';
import { exportSceneFrameToPng, exportSceneToWebM, transcodeWebMOnServer } from '../../engine/videoExporter';

interface RenderExportModalProps {
  project: Project;
  onClose: () => void;
}

export const RenderExportModal: React.FC<RenderExportModalProps> = ({ project, onClose }) => {
  const { lang, t } = useI18n();
  const [resolution, setResolution] = useState<ResolutionPresetId>(
    project.settings?.resolution || '1080p'
  );
  const [format, setFormat] = useState<'mp4' | 'webm' | 'gif' | 'png-seq' | 'json'>('mp4');
  const [fps, setFps] = useState<FrameRatePreset>((project.fps as FrameRatePreset) || 24);
  const [quality, setQuality] = useState<number>(project.settings?.quality || 90);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRenderFrame, setCurrentRenderFrame] = useState(0);
  const [renderedFileUrl, setRenderedFileUrl] = useState<string | null>(null);
  const [renderedKind, setRenderedKind] = useState<'mp4' | 'webm' | 'gif' | 'png' | 'json' | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (renderedFileUrl) URL.revokeObjectURL(renderedFileUrl);
    };
  }, [renderedFileUrl]);

  const AVAILABLE = new Set(['webm', 'mp4', 'gif', 'png-seq', 'json']);
  const RES_DIMS = RESOLUTION_DIMS_MAP;

  const activeScene =
    project.scenes.find((s) => s.id === project.activeSceneId) || project.scenes[0];

  const startRender = async () => {
    if (!AVAILABLE.has(format)) return;
    setIsRendering(true);
    setRenderError(null);
    setProgress(0);
    setCurrentRenderFrame(project.workArea.start);
    if (renderedFileUrl) URL.revokeObjectURL(renderedFileUrl);
    setRenderedFileUrl(null);
    setRenderedKind(null);
    const [width, height] = RES_DIMS[resolution] || [1920, 1080];

    try {
      if ((format === 'webm' || format === 'mp4' || format === 'gif') && activeScene) {
        const needsTranscode = format === 'mp4' || format === 'gif';
        const result = await exportSceneToWebM(
          activeScene,
          project.width,
          project.height,
          width,
          height,
          fps,
          project.workArea.start,
          project.workArea.end,
          quality,
          (cur, pct) => {
            setCurrentRenderFrame(cur);
            setProgress(needsTranscode ? Math.round(pct * 0.75) : pct);
          }
        );
        let finalBlob = result.blob;
        if (format === 'mp4' || format === 'gif') {
          setProgress(82);
          finalBlob = await transcodeWebMOnServer(result.blob, format, fps);
        }
        setRenderedFileUrl(URL.createObjectURL(finalBlob));
        setRenderedKind(format);
        setProgress(100);
      } else if (format === 'png-seq' && activeScene) {
        const blob = await exportSceneFrameToPng(
          activeScene,
          project.width,
          project.height,
          width,
          height,
          project.currentFrame
        );
        setRenderedFileUrl(URL.createObjectURL(blob));
        setRenderedKind('png');
        setCurrentRenderFrame(project.currentFrame);
        setProgress(100);
      } else {
        const settings: RenderSettings = {
          ...project.settings,
          resolution,
          width,
          height,
          fps,
          quality,
          format: 'json',
          frameRange: [project.workArea.start, project.workArea.end],
        };
        const payload = { ...project, isPlaying: false, settings, exportedAt: new Date().toISOString() };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        setRenderedFileUrl(URL.createObjectURL(blob));
        setRenderedKind('json');
        setCurrentRenderFrame(project.totalFrames);
        setProgress(100);
      }
    } catch (err: any) {
      setRenderError(t('renderFailedMsg', { msg: err?.message || 'Error' }));
    } finally {
      setIsRendering(false);
    }
  };

  const downloadFile = () => {
    if (!renderedFileUrl || !renderedKind) return;
    const base = project.name.replace(/[^\w\-]+/g, '_') || 'kinetix_animation';
    const ext = renderedKind;
    const a = document.createElement('a');
    a.href = renderedFileUrl;
    a.download = `${base}_${resolution}_${fps}fps.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#14151e] border border-[#262939] rounded-xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200 max-h-[90vh]">
        {/* Modal Header */}
        <div className="h-12 px-4 bg-[#181a24] border-b border-[#252838] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-bold text-white text-sm">
            <Film className="w-4 h-4 text-[#89A2CE]" />
            <span>{t('renderModalTitle')}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 flex flex-col gap-4 overflow-y-auto">
          {/* Format Selection Tabs */}
          <div>
            <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-1.5">
              {t('outputFormat')}
            </label>
            <div className="grid grid-cols-5 gap-1.5 bg-[#101117] p-1 rounded-lg border border-[#222536]" dir="ltr">
              {(['mp4', 'webm', 'gif', 'png-seq', 'json'] as const).map((fmt) => (
                <button
                  key={fmt}
                  onClick={() => {
                    setFormat(fmt);
                    setRenderedFileUrl(null);
                    setRenderedKind(null);
                    setRenderError(null);
                  }}
                  title={
                    fmt === 'mp4'
                      ? 'Export H.264 MP4 video'
                      : fmt === 'webm'
                      ? t('exportWebmTooltip')
                      : fmt === 'gif'
                      ? 'Export Animated GIF'
                      : fmt === 'png-seq'
                      ? t('exportPngTooltip')
                      : t('exportJsonTooltip')
                  }
                  className={`py-1.5 rounded font-mono font-medium text-[11px] uppercase transition-colors ${
                    format === fmt
                      ? 'bg-[#4B6B9B] text-white shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                  }`}
                >
                  {fmt === 'png-seq' ? 'PNG' : fmt}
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
                      ? 'bg-[#4B6B9B]/22 border-[#89A2CE] text-white'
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
                className="w-full mt-2 accent-[#4B6B9B] cursor-pointer"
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

          {renderError && (
            <div role="alert" className="p-3 rounded-lg bg-red-950/40 border border-red-500/40 flex items-start gap-2 text-red-200 text-xs">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{renderError}</span>
            </div>
          )}

          {/* Render Progress Bar */}
          {isRendering && (
            <div className="bg-[#101117] p-3 rounded-lg border border-[#222536] flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 text-[#89A2CE] font-medium">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('encodingFrame', { cur: currentRenderFrame, total: project.totalFrames })}</span>
                </span>
                <span className="font-mono font-bold text-white" dir="ltr">{progress}%</span>
              </div>
              <div className="w-full bg-[#1e202e] h-2 rounded-full overflow-hidden" dir="ltr">
                <div
                  style={{ width: `${progress}%` }}
                  className="bg-[#4B6B9B] h-full transition-all duration-75"
                />
              </div>
            </div>
          )}

          {/* Completed Video / Image / JSON Download Prompt */}
          {renderedFileUrl && (
            <div className="p-3 rounded-lg bg-emerald-950/30 border border-emerald-500/40 flex flex-col gap-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-300 font-medium text-xs">
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {renderedKind === 'webm' || renderedKind === 'mp4'
                      ? t('testPlayerTitle')
                      : renderedKind === 'gif'
                      ? 'Animated GIF Ready'
                      : t('projectJsonReady', { total: project.totalFrames })}
                  </span>
                </div>
                <button
                  onClick={downloadFile}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1.5 shadow transition-all shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t('saveFile')} (.{renderedKind})</span>
                </button>
              </div>
              {(renderedKind === 'webm' || renderedKind === 'mp4') && (
                <video
                  src={renderedFileUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="w-full max-h-52 rounded bg-black border border-white/10"
                />
              )}
              {(renderedKind === 'png' || renderedKind === 'gif') && (
                <img
                  src={renderedFileUrl}
                  alt="Rendered output"
                  className="w-full max-h-52 object-contain rounded bg-black border border-white/10"
                />
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="h-14 px-5 bg-[#181a24] border-t border-[#252838] flex items-center justify-between shrink-0">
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
              className="flex items-center gap-2 px-4 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-bold disabled:opacity-50 transition-all shadow"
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
