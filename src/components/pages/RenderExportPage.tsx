import React, { useState, useEffect } from 'react';
import {
  Film,
  Download,
  Check,
  Loader2,
  AlertTriangle,
  SlidersHorizontal,
  Clapperboard,
  Play,
} from 'lucide-react';
import { FrameRatePreset, Project, RenderSettings, ResolutionPresetId, Scene } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import {
  COMBO_QUALITY_PRESETS,
  FRAME_RATE_OPTIONS,
  RESOLUTION_DIMS_MAP,
  RESOLUTION_PRESETS,
  USE_CASE_PROFILES,
} from '../../data/videoProfiles';
import { exportSceneFrameToPng, exportSceneToWebM, transcodeWebMOnServer } from '../../engine/videoExporter';
import { useMotionSystem } from '../../motion/MotionSystemContext';
import { errorMessage } from '../../lib/api';

interface RenderExportPageProps {
  project: Project;
  activeScene: Scene;
  onUpdateOutputProfile?: (resolution: ResolutionPresetId, fps: FrameRatePreset) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const RenderExportPage: React.FC<RenderExportPageProps> = ({
  project,
  activeScene,
  onUpdateOutputProfile,
}) => {
  const { lang, t } = useI18n();
  const { isCategoryActive } = useMotionSystem();
  const [activeTab, setActiveTab] = useState<'export' | 'profiles'>('export');
  const [resolution, setResolution] = useState<ResolutionPresetId>(
    project.settings?.resolution || '1080p'
  );
  const [format, setFormat] = useState<'mp4' | 'webm' | 'gif' | 'png-seq' | 'json'>('mp4');
  const [fps, setFps] = useState<FrameRatePreset>(
    (project.fps as FrameRatePreset) || 24
  );
  const [quality, setQuality] = useState<number>(project.settings?.quality || 90);
  const [isRendering, setIsRendering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentRenderFrame, setCurrentRenderFrame] = useState(0);
  const [renderedFileUrl, setRenderedFileUrl] = useState<string | null>(null);
  const [renderedKind, setRenderedKind] = useState<'mp4' | 'webm' | 'gif' | 'png' | 'json' | null>(null);
  const [renderedSize, setRenderedSize] = useState<string>('');
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    if (project.settings?.resolution) setResolution(project.settings.resolution);
    if (project.fps) setFps(project.fps as FrameRatePreset);
  }, [project.settings?.resolution, project.fps]);

  useEffect(() => {
    return () => {
      if (renderedFileUrl) URL.revokeObjectURL(renderedFileUrl);
    };
  }, [renderedFileUrl]);

  const AVAILABLE = new Set(['webm', 'mp4', 'gif', 'png-seq', 'json']);

  const applyProfile = (nextRes: ResolutionPresetId, nextFps: FrameRatePreset) => {
    setResolution(nextRes);
    setFps(nextFps);
    setRenderedFileUrl(null);
    setRenderedKind(null);
    setRenderError(null);
    onUpdateOutputProfile?.(nextRes, nextFps);
  };

  const startRender = async (overrideFormat?: 'mp4' | 'webm' | 'gif' | 'png-seq' | 'json') => {
    const targetFormat = overrideFormat || format;
    if (!AVAILABLE.has(targetFormat)) return;
    if (overrideFormat && overrideFormat !== format) setFormat(overrideFormat);

    setIsRendering(true);
    setRenderError(null);
    setProgress(0);
    setCurrentRenderFrame(project.workArea.start);
    if (renderedFileUrl) URL.revokeObjectURL(renderedFileUrl);
    setRenderedFileUrl(null);
    setRenderedKind(null);

    const [width, height] = RESOLUTION_DIMS_MAP[resolution] || [1920, 1080];

    try {
      if ((targetFormat === 'webm' || targetFormat === 'mp4' || targetFormat === 'gif') && activeScene) {
        const needsTranscode = targetFormat === 'mp4' || targetFormat === 'gif';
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
          },
          { motionBlurEnabled: isCategoryActive('canvasMotionBlur') }
        );

        let finalBlob = result.blob;
        if (targetFormat === 'mp4' || targetFormat === 'gif') {
          setProgress(82);
          finalBlob = await transcodeWebMOnServer(result.blob, targetFormat, fps);
        }

        setRenderedFileUrl(URL.createObjectURL(finalBlob));
        setRenderedKind(targetFormat);
        setRenderedSize(formatBytes(finalBlob.size));
        setProgress(100);
      } else if (targetFormat === 'png-seq' && activeScene) {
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
        setRenderedSize(formatBytes(blob.size));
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
        setRenderedSize(formatBytes(blob.size));
        setCurrentRenderFrame(project.totalFrames);
        setProgress(100);
      }
    } catch (err: any) {
      setRenderError(t('renderFailedMsg', { msg: errorMessage(err, lang) }));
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

  const activeDims = RESOLUTION_DIMS_MAP[resolution] || [1920, 1080];

  return (
    <div className="flex-1 bg-[#202329] overflow-y-auto overflow-x-hidden text-[#D5DAE2] select-none">
      <div className="max-w-7xl mx-auto px-4 py-5 sm:px-6 sm:py-6 flex flex-col gap-6">
        {/* Page Header + Segmented View Switcher */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#353C46] pb-5">
          <div>
            <h1 className="text-xl font-bold text-[#E4E8EE] tracking-tight flex items-center gap-2">
              <Film className="w-5 h-5 text-[#89A2CE]" />
              <span>{t('pageRenderTitle')}</span>
            </h1>
            <p className="text-xs text-[#9DA5B4] mt-1">{t('pageRenderDesc')}</p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center bg-[#23272F] p-1 rounded-lg border border-[#353C46]">
              <button
                onClick={() => setActiveTab('export')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'export'
                    ? 'bg-[#4B6B9B] text-[#F1F5FA] font-semibold'
                    : 'text-[#9DA5B4] hover:text-[#E4E8EE]'
                }`}
              >
                {t('renderTabExport')}
              </button>
              <button
                onClick={() => setActiveTab('profiles')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'profiles'
                    ? 'bg-[#4B6B9B] text-[#F1F5FA] font-semibold'
                    : 'text-[#9DA5B4] hover:text-[#E4E8EE]'
                }`}
              >
                {t('renderTabProfiles')}
              </button>
            </div>

            <button
              onClick={() => startRender('webm')}
              disabled={isRendering}
              className="px-3.5 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40 transition-colors"
            >
              {isRendering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              <span>{t('renderAndTestBtn')}</span>
            </button>
          </div>
        </div>

        {/* Rendered Test Video / GIF / PNG Preview Player (achromatic #141518 surround for true colors) */}
        {renderedFileUrl && (renderedKind === 'webm' || renderedKind === 'mp4') && (
          <section className="bg-[#292E36] border border-[#85AFA1]/50 rounded-xl p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#85AFA1] font-semibold text-xs">
                <Check className="w-4 h-4 text-[#85AFA1] shrink-0" />
                <span>{t('testPlayerTitle')}</span>
                <span className="text-[#9DA5B4] font-mono-numbers" dir="ltr">
                  · {renderedKind.toUpperCase()} · {resolution} · {fps}fps · {renderedSize} · {t('trueColorPreviewBadge')}
                </span>
              </div>
              <button
                onClick={downloadFile}
                className="px-4 py-1.5 rounded-lg bg-[#3B6D5F] hover:bg-[#487F70] text-[#F1F5FA] text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('saveFile')} (.{renderedKind})</span>
              </button>
            </div>
            <div className="rounded-lg overflow-hidden bg-[#141518] border border-[#353C46] flex items-center justify-center max-h-[380px]">
              <video
                src={renderedFileUrl}
                controls
                autoPlay
                loop
                playsInline
                className="max-h-[380px] w-auto max-w-full"
              />
            </div>
          </section>
        )}

        {renderedFileUrl && (renderedKind === 'png' || renderedKind === 'gif') && (
          <section className="bg-[#292E36] border border-[#85AFA1]/50 rounded-xl p-5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#85AFA1] font-semibold text-xs">
                <Check className="w-4 h-4 text-[#85AFA1] shrink-0" />
                <span>
                  {renderedKind === 'gif'
                    ? `GIF (${renderedSize}) · ${t('trueColorPreviewBadge')}`
                    : `${t('pngReadyNotice', { size: renderedSize })} · ${t('trueColorPreviewBadge')}`}
                </span>
              </div>
              <button
                onClick={downloadFile}
                className="px-4 py-1.5 rounded-lg bg-[#3B6D5F] hover:bg-[#487F70] text-[#F1F5FA] text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t('saveFile')} (.{renderedKind})</span>
              </button>
            </div>
            <div className="rounded-lg overflow-hidden bg-[#141518] border border-[#353C46] flex items-center justify-center max-h-[340px]">
              <img src={renderedFileUrl} alt="Rendered output" className="max-h-[340px] w-auto object-contain" />
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Clean Segmented Workspace */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            {activeTab === 'export' ? (
              <section className="bg-[#292E36] border border-[#353C46] rounded-xl p-5 flex flex-col gap-5">
                {/* Format Tabs */}
                <div>
                  <label className="text-xs font-semibold text-[#D5DAE2] block mb-2">
                    {t('outputFormat')}
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 bg-[#23272F] p-1 rounded-lg border border-[#353C46]" dir="ltr">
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
                        className={`py-2 rounded-md font-mono font-medium text-xs uppercase transition-colors whitespace-nowrap ${
                          format === fmt
                            ? 'bg-[#4B6B9B] text-[#F1F5FA]'
                            : 'text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#303640]'
                        }`}
                      >
                        {fmt === 'png-seq' ? 'PNG' : fmt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Full Resolution Presets (360p to 4K + Square/Story) */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xs font-semibold text-[#D5DAE2]">
                      {t('outputResolutionLabel')}
                    </label>
                    <span className="text-[11px] font-mono-numbers text-[#8E97A6]" dir="ltr">
                      {t('resolutionRangeBadge')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {RESOLUTION_PRESETS.map((res) => (
                      <button
                        key={res.id}
                        onClick={() => applyProfile(res.id, fps)}
                        className={`p-2.5 rounded-lg border text-start transition-colors ${
                          resolution === res.id
                            ? 'bg-[#4B6B9B]/22 border-[#89A2CE]/65 text-[#E4E8EE]'
                            : 'bg-[#23272F] border-[#353C46] text-[#9DA5B4] hover:bg-[#303640]'
                        }`}
                      >
                        <div className="font-semibold text-[#E4E8EE] text-xs">
                          {lang === 'fa' ? res.labelFa : res.labelEn}
                        </div>
                        <div className="text-[11px] text-[#8E97A6] font-mono-numbers mt-0.5" dir="ltr">
                          {res.width} × {res.height}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* FPS (24 to 120) & Quality */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-[#D5DAE2] block mb-1.5">
                      {t('framerateFps')}
                    </label>
                    <select
                      value={fps}
                      onChange={(e) => applyProfile(resolution, Number(e.target.value) as FrameRatePreset)}
                      className="w-full bg-[#23272F] border border-[#353C46] rounded-lg px-3 py-2 outline-none font-mono text-xs text-[#D5DAE2] focus:border-[#89A2CE]"
                    >
                      {FRAME_RATE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {lang === 'fa' ? opt.labelFa : opt.labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-[#D5DAE2] block mb-1.5">
                      {t('encodingQuality', { q: quality })}
                    </label>
                    <input
                      type="range"
                      min="50"
                      max="100"
                      value={quality}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="w-full mt-2 cursor-pointer"
                      dir="ltr"
                    />
                  </div>
                </div>

                {!AVAILABLE.has(format) && (
                  <div role="alert" className="p-3 rounded-lg bg-[#C9AD7D]/12 border border-[#C9AD7D]/45 flex items-start gap-2 text-[#C9AD7D] text-xs">
                    <AlertTriangle className="w-4 h-4 text-[#C9AD7D] shrink-0 mt-0.5" />
                    <span>{t('formatUnavailableWarning', { fmt: format.toUpperCase() })}</span>
                  </div>
                )}

                {renderError && (
                  <div role="alert" className="p-3 rounded-lg bg-[#CF7A83]/15 border border-[#CF7A83]/45 flex items-start gap-2 text-[#CF7A83] text-xs">
                    <AlertTriangle className="w-4 h-4 text-[#CF7A83] shrink-0 mt-0.5" />
                    <span>{renderError}</span>
                  </div>
                )}

                {isRendering && (
                  <div className="bg-[#23272F] p-3 rounded-lg border border-[#353C46] flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 text-[#89A2CE] font-medium">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>
                          {format === 'webm'
                            ? t('renderingWebmNotice')
                            : t('encodingFrame', { cur: currentRenderFrame, total: project.totalFrames })}
                        </span>
                      </span>
                      <span className="font-mono-numbers font-bold text-[#E4E8EE]" dir="ltr">
                        {progress}%
                      </span>
                    </div>
                    <div className="w-full bg-[#353C46] h-2 rounded-full overflow-hidden" dir="ltr">
                      <div
                        style={{ width: `${progress}%` }}
                        className="bg-[#89A2CE] h-full transition-all duration-100"
                      />
                    </div>
                  </div>
                )}

                {renderedFileUrl && renderedKind === 'json' && (
                  <div className="p-3.5 rounded-lg bg-[#85AFA1]/12 border border-[#85AFA1]/45 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-[#85AFA1] font-medium text-xs">
                      <Check className="w-4 h-4 text-[#85AFA1] shrink-0" />
                      <span>{t('projectJsonReady', { total: project.totalFrames })} · {renderedSize}</span>
                    </div>
                    <button
                      onClick={downloadFile}
                      className="px-4 py-1.5 rounded-lg bg-[#3B6D5F] hover:bg-[#487F70] text-[#F1F5FA] font-semibold flex items-center gap-1.5 transition-colors shrink-0 whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{t('saveFile')} (.json)</span>
                    </button>
                  </div>
                )}

                <div className="pt-3 border-t border-[#353C46] flex items-center justify-between gap-4">
                  <span className="text-xs text-[#8E97A6] font-mono-numbers">
                    {t('framesSummary', { name: project.name, count: project.totalFrames })}
                  </span>
                  <button
                    onClick={() => startRender()}
                    disabled={isRendering || !AVAILABLE.has(format)}
                    className="flex items-center gap-2 px-5 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] font-semibold disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                  >
                    {isRendering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    <span>
                      {isRendering
                        ? t('renderingBtn')
                        : format === 'json'
                        ? t('exportJsonBtn')
                        : format === 'webm'
                        ? t('renderAndTestBtn')
                        : t('startRenderBtn')}
                    </span>
                  </button>
                </div>
              </section>
            ) : (
              <>
                {/* Combo Quality Presets (720p 30 .. 4K 120) */}
                <section className="bg-[#292E36] border border-[#353C46] rounded-xl p-5 flex flex-col gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#E4E8EE] flex items-center gap-2">
                      <SlidersHorizontal className="w-4 h-4 text-[#89A2CE]" />
                      <span>{t('qualityCombosHeading')}</span>
                    </h2>
                    <p className="text-[11px] text-[#9DA5B4] mt-0.5">{t('qualityCombosSub')}</p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {COMBO_QUALITY_PRESETS.map((combo) => {
                      const active = resolution === combo.resolution && fps === combo.fps;
                      return (
                        <button
                          key={combo.id}
                          onClick={() => applyProfile(combo.resolution, combo.fps)}
                          className={`p-3 rounded-lg border text-start transition-colors flex flex-col gap-0.5 ${
                            active
                              ? 'bg-[#4B6B9B]/22 border-[#89A2CE]/65 text-[#E4E8EE]'
                              : 'bg-[#23272F] border-[#353C46] text-[#D5DAE2] hover:bg-[#303640]'
                          }`}
                        >
                          <span className="text-xs font-bold font-mono-numbers text-[#E4E8EE]" dir="ltr">
                            {combo.title}
                          </span>
                          <span className="text-[11px] text-[#9DA5B4]">
                            {lang === 'fa' ? combo.descFa : combo.descEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Production Use-Case Profiles */}
                <section className="bg-[#292E36] border border-[#353C46] rounded-xl p-5 flex flex-col gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-[#E4E8EE] flex items-center gap-2">
                      <Clapperboard className="w-4 h-4 text-[#C9AD7D]" />
                      <span>{t('useCaseProfilesHeading')}</span>
                    </h2>
                    <p className="text-[11px] text-[#9DA5B4] mt-0.5">{t('useCaseProfilesSub')}</p>
                  </div>

                  <div className="divide-y divide-[#353C46] border border-[#353C46] rounded-lg overflow-hidden bg-[#23272F]">
                    {USE_CASE_PROFILES.map((uc) => {
                      const isSelected = uc.variants
                        ? uc.variants.some((v) => v.resolution === resolution && v.fps === fps)
                        : resolution === uc.resolution && fps === uc.fps;

                      return (
                        <div
                          key={uc.id}
                          className={`px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                            isSelected ? 'bg-[#4B6B9B]/16' : 'hover:bg-[#303640]'
                          }`}
                        >
                          <button
                            onClick={() => applyProfile(uc.resolution, uc.fps)}
                            className="text-start flex-1 min-w-[140px]"
                          >
                            <div className="text-xs font-semibold text-[#E4E8EE]">
                              {lang === 'fa' ? uc.titleFa : uc.titleEn}
                            </div>
                            <div className="text-[11px] text-[#9DA5B4] mt-0.5">
                              {lang === 'fa' ? uc.specLabelFa : uc.specLabelEn}
                            </div>
                          </button>

                          <div className="flex items-center gap-1 flex-wrap" dir="ltr">
                            {uc.variants ? (
                              uc.variants.map((v) => {
                                const vActive = resolution === v.resolution && fps === v.fps;
                                return (
                                  <button
                                    key={v.label}
                                    onClick={() => applyProfile(v.resolution, v.fps)}
                                    className={`px-2 py-1 rounded text-[10px] font-mono-numbers border transition-colors whitespace-nowrap ${
                                      vActive
                                        ? 'bg-[#4B6B9B] border-[#89A2CE]/60 text-[#F1F5FA] font-semibold'
                                        : 'bg-[#292E36] border-[#353C46] text-[#9DA5B4] hover:text-[#E4E8EE]'
                                    }`}
                                  >
                                    {v.label}
                                  </button>
                                );
                              })
                            ) : (
                              <button
                                onClick={() => applyProfile(uc.resolution, uc.fps)}
                                className={`px-2.5 py-1 rounded text-[10px] font-mono-numbers border transition-colors whitespace-nowrap ${
                                  isSelected
                                    ? 'bg-[#4B6B9B] border-[#89A2CE]/60 text-[#F1F5FA] font-semibold'
                                    : 'bg-[#292E36] border-[#353C46] text-[#9DA5B4] hover:text-[#E4E8EE]'
                                }`}
                              >
                                {uc.resolution} / {uc.fps}fps
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>

          {/* Right Column: Persistent Pre-Flight Summary */}
          <aside className="bg-[#292E36] border border-[#353C46] rounded-xl p-4 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-[#E4E8EE]">{t('preflightSummaryTitle')}</h2>
            <p className="text-[11px] text-[#9DA5B4] leading-relaxed">{t('exportBundleDesc')}</p>

            <div className="divide-y divide-[#353C46] text-xs mt-1">
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('activeProfileLabel')}</span>
                <span className="font-mono-numbers text-[#89A2CE] font-semibold" dir="ltr">
                  {resolution} · {fps} FPS
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('canvasSizeLabel')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                  {activeDims[0]} × {activeDims[1]}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('activeSceneLabel')}</span>
                <span className="text-[#D5DAE2] font-medium truncate max-w-[140px]">{activeScene.name}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('statScenes')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]">{project.scenes.length}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('statActiveLayers')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]">{activeScene.layers.length}</span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-[#9DA5B4]">{t('playheadWorkArea')}</span>
                <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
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
