import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Upload,
  ScanSearch,
  Users,
  Layers as LayersIcon,
  Activity,
  Sparkles,
  Pause,
  Play,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Sliders,
  FolderPlus,
  ArrowRight,
  RefreshCw,
  Crop,
  Film,
  Info,
} from 'lucide-react';
import { Asset, CharacterRig, Layer, Scene } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { localizeErrorText } from '../../lib/api';

const RE_JOBS_URL = '/api/v1/reverse-engineering/jobs';
const RE_UPLOAD_URL = '/api/v1/reverse-engineering/upload';

export interface ReverseEngineeringPageProps {
  sessionId: string;
  activeJob: any | null;
  onJobChange: (job: any | null) => void;
  activeScene: Scene;
  activeLayer: Layer | null;
  onSaveCharacterAsset: (asset: Asset) => void;
  onSendLayersToEditor: (layers: Layer[], options?: { openEditor?: boolean }) => void;
  onApplyMotionToSelectedLayer: (keyframes: Layer['keyframes'], rig?: CharacterRig) => void;
  onCreateSceneFromReanimation: (payload: {
    name: string;
    fps: number;
    totalFrames: number;
    loop: boolean;
    layers: Layer[];
  }) => void;
}

type ReTab = 'ingest' | 'characters' | 'layers' | 'motion' | 'reanimate';

export const ReverseEngineeringPage: React.FC<ReverseEngineeringPageProps> = ({
  sessionId,
  activeJob,
  onJobChange,
  activeLayer,
  onSaveCharacterAsset,
  onSendLayersToEditor,
  onApplyMotionToSelectedLayer,
  onCreateSceneFromReanimation,
}) => {
  const { lang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<ReTab>('ingest');
  const [jobs, setJobs] = useState<any[]>([]);
  const [rightsConfirmed, setRightsConfirmed] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRefiningMask, setIsRefiningMask] = useState(false);
  const [isReanimating, setIsReanimating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Selections inside analyzed job
  const [selectedCharId, setSelectedCharId] = useState<string>('');
  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>([]);
  const [scrubStepIdx, setScrubStepIdx] = useState(0);

  // Interactive mask crop sliders (0..1000 normalized bbox)
  const [cropBox, setCropBox] = useState<[number, number, number, number]>([120, 260, 880, 680]);
  const [cropFrameIdx, setCropFrameIdx] = useState(0);

  // Reference-based reanimation configuration
  const [reCharName, setReCharName] = useState('Kinetix Hero');
  const [reMode, setReMode] = useState<'studio-rig' | 'restyle-ai' | 'extracted-cutout'>('studio-rig');
  const [rePrimaryColor, setRePrimaryColor] = useState('#89A2CE');
  const [reSecondaryColor, setReSecondaryColor] = useState('#B194BF');
  const [reBgStyle, setReBgStyle] = useState('Clean minimalist night skyline');
  const [reBgColor, setReBgColor] = useState('#1C212B');
  const [reSpeed, setReSpeed] = useState(1);
  const [reTrimStart, setReTrimStart] = useState(0);
  const [reTrimEnd, setReTrimEnd] = useState(100);
  const [reLoop, setReLoop] = useState(true);
  const [reanimatedResult, setReanimatedResult] = useState<any | null>(null);

  // Before/After synced preview timer
  const [comparePlaying, setComparePlaying] = useState(true);
  const [compareProgress, setCompareProgress] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const withSession = (rawUrl: string | null | undefined): string => {
    if (!rawUrl) return '';
    const sep = rawUrl.includes('?') ? '&' : '?';
    return `${rawUrl}${sep}session=${encodeURIComponent(sessionId)}`;
  };

  const fetchSessionJobs = async () => {
    try {
      const res = await fetch(RE_JOBS_URL, {
        headers: { 'x-studio-session': sessionId },
      });
      const data = await res.json();
      if (data?.success && Array.isArray(data.jobs)) {
        setJobs(data.jobs);
        if (!activeJob && data.jobs[0]) {
          onJobChange(data.jobs[0]);
        }
      }
    } catch {
      /* ignore transient background fetch errors */
    }
  };

  useEffect(() => {
    fetchSessionJobs();
  }, [sessionId]);

  // Sync character/layer selections when job updates
  const result = activeJob?.result || null;
  const meta = activeJob?.metadata || {};
  const characters: any[] = result?.characters || [];
  const layers: any[] = result?.layers || [];

  useEffect(() => {
    if (characters.length > 0 && !characters.some((c) => c.id === selectedCharId)) {
      const first = characters[0];
      setSelectedCharId(first.id);
      if (first.tracking?.[0]?.bbox) {
        setCropBox(first.tracking[0].bbox);
      }
      setCropFrameIdx(first.bestFrameIndex || 0);
      setReCharName(`${first.name} Re-Animated`);
    }
    if (layers.length > 0 && selectedLayerIds.length === 0) {
      setSelectedLayerIds(layers.map((l) => l.id));
    }
  }, [activeJob?.id, characters.length, layers.length]);

  const activeCharacter = useMemo(
    () => characters.find((c) => c.id === selectedCharId) || characters[0] || null,
    [characters, selectedCharId]
  );

  useEffect(() => {
    if (activeCharacter?.tracking?.[0]?.bbox) {
      setCropBox(activeCharacter.tracking[0].bbox);
      setCropFrameIdx(activeCharacter.bestFrameIndex || 0);
    }
  }, [activeCharacter?.id]);

  // Before / After preview loop
  useEffect(() => {
    if (!comparePlaying || activeTab !== 'reanimate') return;
    const id = window.setInterval(() => {
      setCompareProgress((p) => (p + 0.025) % 1);
    }, 40);
    return () => window.clearInterval(id);
  }, [comparePlaying, activeTab]);

  const handleUploadFile = async (file: File) => {
    if (!rightsConfirmed) {
      setErrorMessage(
        lang === 'fa'
          ? 'لطفاً پیش از بارگذاری، تأییدیه حقوق استفاده را فعال کنید.'
          : 'Please confirm media usage rights before uploading.'
      );
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setIsUploading(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await fetch(RE_UPLOAD_URL, {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'video/mp4',
          'x-studio-session': sessionId,
          'x-file-name': encodeURIComponent(file.name),
          'x-rights-confirmed': 'true',
        },
        body: buf,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(localizeErrorText(data?.error, res.status, data?.code, lang));
      }
      onJobChange(data.job);
      setJobs((prev) => [data.job, ...prev.filter((j) => j.id !== data.job.id)]);
      setReanimatedResult(null);
      setStatusMessage(
        lang === 'fa'
          ? `فایل «${data.job.fileName}» بررسی و ${data.job.metadata?.sampledFrames?.length || 0} فریم استخراج شد.`
          : `Ingested "${data.job.fileName}" and extracted ${data.job.metadata?.sampledFrames?.length || 0} frames.`
      );
    } catch (err: any) {
      setErrorMessage(localizeErrorText(err?.message, undefined, undefined, lang));
    } finally {
      setIsUploading(false);
    }
  };

  const handleAnalyze = async () => {
    if (!activeJob) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsAnalyzing(true);
    try {
      const res = await fetch(`${RE_JOBS_URL}/${encodeURIComponent(activeJob.id)}/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-studio-session': sessionId,
        },
        body: JSON.stringify({ language: lang }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(localizeErrorText(data?.error, res.status, data?.code, lang));
      }
      onJobChange(data.job);
      setJobs((prev) => prev.map((j) => (j.id === data.job.id ? data.job : j)));
      setStatusMessage(
        lang === 'fa'
          ? `تحلیل کامل شد: ${data.job.result?.characters?.length || 0} کاراکتر و ${data.job.result?.layers?.length || 0} لایه استخراج شد.`
          : `Analysis completed: extracted ${data.job.result?.characters?.length || 0} character(s) and ${data.job.result?.layers?.length || 0} layer(s).`
      );
    } catch (err: any) {
      setErrorMessage(localizeErrorText(err?.message, undefined, undefined, lang));
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleTogglePause = async () => {
    if (!activeJob) return;
    const nextPause = !activeJob.pauseRequested;
    try {
      const res = await fetch(`${RE_JOBS_URL}/${encodeURIComponent(activeJob.id)}/pause`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-studio-session': sessionId,
        },
        body: JSON.stringify({ pause: nextPause }),
      });
      const data = await res.json();
      if (data?.success && data.job) {
        onJobChange(data.job);
        setJobs((prev) => prev.map((j) => (j.id === data.job.id ? data.job : j)));
      }
    } catch {
      /* ignore */
    }
  };

  const handlePurgeJob = async (jobId: string) => {
    try {
      const res = await fetch(`${RE_JOBS_URL}/${encodeURIComponent(jobId)}`, {
        method: 'DELETE',
        headers: { 'x-studio-session': sessionId },
      });
      if (res.ok) {
        const remaining = jobs.filter((j) => j.id !== jobId);
        setJobs(remaining);
        if (activeJob?.id === jobId) {
          onJobChange(remaining[0] || null);
          setReanimatedResult(null);
        }
        setStatusMessage(
          lang === 'fa'
            ? 'فایل ویدئو و فریم‌های موقت با موفقیت پاک‌سازی شدند.'
            : 'Temporary video and frame workspace purged.'
        );
      }
    } catch {
      /* ignore */
    }
  };

  const handleRefineMask = async () => {
    if (!activeJob || !activeCharacter) return;
    setErrorMessage(null);
    setIsRefiningMask(true);
    try {
      const res = await fetch(`${RE_JOBS_URL}/${encodeURIComponent(activeJob.id)}/refine-mask`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-studio-session': sessionId,
        },
        body: JSON.stringify({
          characterId: activeCharacter.id,
          bbox: cropBox,
          frameIndex: cropFrameIdx,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(localizeErrorText(data?.error, res.status, data?.code, lang));
      onJobChange(data.job);
      setJobs((prev) => prev.map((j) => (j.id === data.job.id ? data.job : j)));
      setStatusMessage(
        lang === 'fa'
          ? `برش و ماسک «${activeCharacter.name}» با موفقیت به‌روزرسانی شد.`
          : `Updated cutout crop and silhouette mask for "${activeCharacter.name}".`
      );
    } catch (err: any) {
      setErrorMessage(localizeErrorText(err?.message, undefined, undefined, lang));
    } finally {
      setIsRefiningMask(false);
    }
  };

  const prepareLayerUrls = (rawLayer: Layer): Layer => ({
    ...rawLayer,
    imageSrc: rawLayer.imageSrc ? withSession(rawLayer.imageSrc) : undefined,
  });

  const handleSaveAsset = (ch: any) => {
    const cutoutSrc = withSession(ch.cutoutUrl);
    const asset: Asset = {
      id: `re-asset-${ch.id}-${Date.now().toString(36)}`,
      name: `${ch.name} (Extracted)`,
      type: 'character',
      category: 'Characters',
      thumbnail: cutoutSrc || '#89A2CE',
      dataUrl: cutoutSrc || undefined,
      tags: ['reverse-engineered', ch.motionPattern?.cycleType || 'character'],
      dimensions: { width: 160, height: 240 },
    };
    onSaveCharacterAsset(asset);
    setStatusMessage(
      lang === 'fa'
        ? `کاراکتر «${ch.name}» در Asset Library ذخیره شد.`
        : `Saved "${ch.name}" to your Asset Library.`
    );
  };

  const handleIsolateCharInScene = (ch: any) => {
    const templateLayers: Layer[] = result?.editableScene?.layers || [];
    const matched = templateLayers.find((l) => l.id === `re-layer-${ch.id}`);
    const layerToPush: Layer = matched
      ? prepareLayerUrls({
          ...JSON.parse(JSON.stringify(matched)),
          id: `re-char-${ch.id}-${Date.now().toString(36)}`,
        })
      : {
          id: `re-char-${ch.id}-${Date.now().toString(36)}`,
          name: `${ch.name} (Extracted)`,
          type: 'character',
          visible: true,
          locked: false,
          solo: false,
          opacity: 1,
          blendMode: 'normal',
          parentId: null,
          colorTag: '#89A2CE',
          imageSrc: ch.cutoutUrl ? withSession(ch.cutoutUrl) : undefined,
          width: 160,
          height: 220,
          transform: { x: 480, y: 270, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
          effects: [],
          keyframes: {},
        };
    onSendLayersToEditor([layerToPush], { openEditor: true });
  };

  const handleSendSelectedLayers = () => {
    const sceneLayers: Layer[] = result?.editableScene?.layers || [];
    const chosen = sceneLayers
      .filter((l) => {
        const rawId = l.id.replace(/^re-layer-/, '');
        return selectedLayerIds.includes(l.id) || selectedLayerIds.includes(rawId);
      })
      .map((l) =>
        prepareLayerUrls({
          ...JSON.parse(JSON.stringify(l)),
          id: `${l.id}-${Date.now().toString(36)}`,
        })
      );
    const list = chosen.length > 0 ? chosen : sceneLayers.map((l) => prepareLayerUrls({ ...l, id: `${l.id}-${Date.now().toString(36)}` }));
    onSendLayersToEditor(list, { openEditor: true });
  };

  const handleApplyMotion = () => {
    if (!activeCharacter) return;
    const sceneLayers: Layer[] = result?.editableScene?.layers || [];
    const matched = sceneLayers.find((l) => l.id === `re-layer-${activeCharacter.id}`);
    if (!matched) return;
    onApplyMotionToSelectedLayer(JSON.parse(JSON.stringify(matched.keyframes || {})), matched.rig);
    setStatusMessage(
      lang === 'fa'
        ? `الگوی حرکت و پوز «${activeCharacter.name}» روی لایه انتخاب‌شده اعمال شد.`
        : `Transferred extracted motion & pose onto "${activeLayer?.name || 'target layer'}".`
    );
  };

  const handleGenerateReferenceAnimation = async () => {
    if (!activeJob || !activeCharacter) return;
    setErrorMessage(null);
    setIsReanimating(true);
    try {
      const res = await fetch(`${RE_JOBS_URL}/${encodeURIComponent(activeJob.id)}/reanimate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-studio-session': sessionId,
        },
        body: JSON.stringify({
          sourceCharacterId: activeCharacter.id,
          newCharacterName: reCharName.trim() || `${activeCharacter.name} New`,
          replacementMode: reMode,
          characterColor: rePrimaryColor,
          secondaryColor: reSecondaryColor,
          backgroundStyle: reBgStyle,
          backgroundColor: reBgColor,
          speedMultiplier: reSpeed,
          loopMotion: reLoop,
          trimStartRatio: reTrimStart / 100,
          trimEndRatio: reTrimEnd / 100,
          language: lang,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(localizeErrorText(data?.error, res.status, data?.code, lang));
      }
      setReanimatedResult(data.reanimatedScene);
      setStatusMessage(
        lang === 'fa'
          ? 'انیمیشن جدید بر پایه الگوی حرکتی مرجع آماده است و در مقایسه قبل/بعد نمایش داده می‌شود.'
          : 'New reference-based animation synthesized and ready for Before/After comparison.'
      );
    } catch (err: any) {
      setErrorMessage(localizeErrorText(err?.message, undefined, undefined, lang));
    } finally {
      setIsReanimating(false);
    }
  };

  const handleOpenReanimatedInEditor = () => {
    if (!reanimatedResult) return;
    const preparedLayers = (reanimatedResult.layers || []).map((l: Layer) => prepareLayerUrls(JSON.parse(JSON.stringify(l))));
    onCreateSceneFromReanimation({
      name: reanimatedResult.name,
      fps: reanimatedResult.fps || 24,
      totalFrames: reanimatedResult.totalFrames || 120,
      loop: Boolean(reanimatedResult.loop),
      layers: preparedLayers,
    });
  };

  const trackingPoints = activeCharacter?.tracking || [];
  const activeTrackPoint = trackingPoints[Math.min(scrubStepIdx, Math.max(0, trackingPoints.length - 1))] || null;
  const activeEditableCharLayer = useMemo(() => {
    if (!activeCharacter || !result?.editableScene?.layers) return null;
    return result.editableScene.layers.find((l: any) => l.id === `re-layer-${activeCharacter.id}`) || null;
  }, [activeCharacter, result]);

  const sampledFrames: any[] = meta?.sampledFrames || [];
  const compareBeforeFrame =
    sampledFrames.length > 0
      ? sampledFrames[Math.min(sampledFrames.length - 1, Math.floor(compareProgress * sampledFrames.length))]
      : null;

  const evalKeyframesLinear = (kfs: { frame: number; value: number }[] | undefined, frame: number, def: number) => {
    if (!kfs || kfs.length === 0) return def;
    const sorted = [...kfs].sort((a, b) => a.frame - b.frame);
    if (frame <= sorted[0].frame) return sorted[0].value;
    if (frame >= sorted[sorted.length - 1].frame) return sorted[sorted.length - 1].value;
    for (let i = 0; i < sorted.length - 1; i++) {
      if (frame >= sorted[i].frame && frame <= sorted[i + 1].frame) {
        const span = Math.max(1, sorted[i + 1].frame - sorted[i].frame);
        const ratio = (frame - sorted[i].frame) / span;
        return sorted[i].value + (sorted[i + 1].value - sorted[i].value) * ratio;
      }
    }
    return def;
  };

  const reHeroLayer = reanimatedResult?.layers?.[0] || activeEditableCharLayer;
  const reTotalF = reanimatedResult?.totalFrames || result?.estimatedTimeline?.totalFrames || 120;
  const reCurrentF = Math.round(compareProgress * reTotalF);
  const previewX = reHeroLayer ? evalKeyframesLinear(reHeroLayer.keyframes?.x, reCurrentF, 480) : 480;
  const previewY = reHeroLayer ? evalKeyframesLinear(reHeroLayer.keyframes?.y, reCurrentF, 270) : 270;
  const previewRot = reHeroLayer ? evalKeyframesLinear(reHeroLayer.keyframes?.rotation, reCurrentF, 0) : 0;

  return (
    <div className="flex-1 flex flex-col bg-[#202329] text-[#D5DAE2] overflow-hidden">
      {/* Header */}
      <div className="bg-[#292E36] border-b border-[#353C46] px-6 py-4 flex flex-wrap items-center justify-between gap-4 shrink-0">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#4B6B9B]/20 border border-[#89A2CE]/40 flex items-center justify-center shrink-0">
            <ScanSearch className="w-5 h-5 text-[#89A2CE]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-[#E4E8EE] truncate">{t('reTitle')}</h1>
            <p className="text-xs text-[#9099A6] mt-0.5 line-clamp-1">{t('reSubtitle')}</p>
          </div>
        </div>

        {/* Recent Session Jobs + Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          {jobs.length > 0 && (
            <select
              value={activeJob?.id || ''}
              onChange={(e) => {
                const found = jobs.find((j) => j.id === e.target.value) || null;
                onJobChange(found);
                setReanimatedResult(null);
              }}
              className="bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none focus:border-[#89A2CE] max-w-[220px]"
            >
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.fileName} ({j.status})
                </option>
              ))}
            </select>
          )}

          {activeJob && (
            <>
              <button
                onClick={handleTogglePause}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-xs text-[#C9AD7D]"
              >
                {activeJob.pauseRequested ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{activeJob.pauseRequested ? t('reResumeBtn') : t('rePauseBtn')}</span>
              </button>
              <button
                onClick={() => handlePurgeJob(activeJob.id)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#23272F] hover:bg-[#3A282D] border border-[#353C46] text-xs text-[#E29D9D]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t('rePurgeBtn')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Pipeline Navigation Tabs */}
      <div className="bg-[#23272F] border-b border-[#353C46] px-6 py-2 flex items-center gap-2 overflow-x-auto shrink-0">
        {(
          [
            { id: 'ingest', label: t('reTabIngest'), icon: Upload, enabled: true },
            { id: 'characters', label: t('reTabCharacters'), icon: Users, enabled: Boolean(result) },
            { id: 'layers', label: t('reTabLayers'), icon: LayersIcon, enabled: Boolean(result) },
            { id: 'motion', label: t('reTabMotion'), icon: Activity, enabled: Boolean(result) },
            { id: 'reanimate', label: t('reTabReanimate'), icon: Sparkles, enabled: Boolean(result) },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              disabled={!tab.enabled}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors border ${
                active
                  ? 'bg-[#4B6B9B]/25 border-[#89A2CE]/55 text-[#E4E8EE]'
                  : tab.enabled
                  ? 'bg-transparent border-transparent text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#292E36]'
                  : 'bg-transparent border-transparent text-[#59616E] cursor-not-allowed'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? 'text-[#89A2CE]' : ''}`} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Status & Error Banners */}
      {(errorMessage || statusMessage) && (
        <div className="px-6 pt-3 shrink-0 space-y-2">
          {errorMessage && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-[#3B262B] border border-[#7F464E] text-xs text-[#F3D1D5]">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#E29D9D]" />
              <span>{errorMessage}</span>
            </div>
          )}
          {statusMessage && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-md bg-[#243632] border border-[#3B6D5F] text-xs text-[#D0EBE2]">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#85AFA1]" />
              <span>{statusMessage}</span>
            </div>
          )}
        </div>
      )}

      {/* Main Content Body */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* TAB 1: UPLOAD, INGESTION, TELEMETRY & LIMITATIONS */}
        {activeTab === 'ingest' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Upload & Control Card */}
            <div className="xl:col-span-5 space-y-4">
              <div className="bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Film className="w-4 h-4 text-[#89A2CE]" />
                  <h2 className="text-sm font-semibold text-[#E4E8EE]">{t('reUploadDropTitle')}</h2>
                </div>
                <p className="text-xs text-[#9099A6]">{t('reUploadDropHint')}</p>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp4,.mov,.webm,video/mp4,video/quicktime,video/webm"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadFile(f);
                    e.currentTarget.value = '';
                  }}
                />

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) handleUploadFile(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-[#353C46] hover:border-[#89A2CE]/60 bg-[#23272F] rounded-lg p-6 text-center cursor-pointer transition-colors"
                >
                  <Upload className="w-7 h-7 text-[#89A2CE] mx-auto mb-2" />
                  <div className="text-xs font-medium text-[#D5DAE2]">{t('reSelectFileBtn')}</div>
                  <div className="text-[11px] text-[#8E97A6] mt-1">MP4 / MOV / WebM</div>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-[#B6BECA] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rightsConfirmed}
                    onChange={(e) => setRightsConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-[#353C46] bg-[#23272F] accent-[#4B6B9B]"
                  />
                  <span>{t('reRightsCheckbox')}</span>
                </label>

                <div className="flex items-start gap-2 p-3 rounded-lg bg-[#23272F] border border-[#353C46] text-[11px] text-[#9099A6]">
                  <ShieldCheck className="w-4 h-4 text-[#85AFA1] shrink-0 mt-0.5" />
                  <span>{t('rePrivacyNotice')}</span>
                </div>

                {activeJob && (
                  <button
                    onClick={handleAnalyze}
                    disabled={isAnalyzing || isUploading}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] disabled:opacity-60 text-[#F1F5FA] text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <ScanSearch className={`w-4 h-4 ${isAnalyzing ? 'animate-spin' : ''}`} />
                    <span>{isAnalyzing ? t('reAnalyzingBtn') : t('reAnalyzeBtn')}</span>
                  </button>
                )}
              </div>

              {/* Job Progress & Overview */}
              {result && (
                <div className="bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-[#E4E8EE] uppercase tracking-wide">
                      {t('reConfidenceLabel')}
                    </h3>
                    <span className="text-xs font-mono-numbers text-[#85AFA1] font-semibold">
                      {Math.round((result.overview?.overallConfidence || 0) * 100)}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#23272F] overflow-hidden">
                    <div
                      className="h-full bg-[#85AFA1]"
                      style={{ width: `${Math.round((result.overview?.overallConfidence || 0) * 100)}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                      <div className="text-[11px] text-[#8E97A6]">{t('reStyleLabel')}</div>
                      <div className="text-[#E4E8EE] font-medium mt-0.5">{result.overview?.visualStyle}</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                      <div className="text-[11px] text-[#8E97A6]">{t('reAnimTypeLabel')}</div>
                      <div className="text-[#E4E8EE] font-medium mt-0.5">{result.overview?.animationType}</div>
                    </div>
                  </div>

                  <p className="text-xs text-[#B6BECA] leading-relaxed">{result.overview?.sceneSummary}</p>

                  {Array.isArray(result.overview?.limitations) && result.overview.limitations.length > 0 && (
                    <div className="p-3 rounded-lg bg-[#23272F] border border-[#C9AD7D]/35 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#C9AD7D]">
                        <Info className="w-3.5 h-3.5" />
                        <span>{t('reLimitationsTitle')}</span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-[#B6BECA] list-disc list-inside">
                        {result.overview.limitations.map((lim: string, i: number) => (
                          <li key={i}>{lim}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Telemetry & Sampled Frames Panel */}
            <div className="xl:col-span-7 space-y-4">
              {!activeJob ? (
                <div className="bg-[#292E36] border border-[#353C46] rounded-xl p-10 text-center text-xs text-[#8E97A6]">
                  {t('reNoJobsYet')}
                </div>
              ) : (
                <>
                  <div className="bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <h3 className="text-sm font-semibold text-[#E4E8EE]">{t('reVideoMetaTitle')}</h3>
                      <span className="text-[11px] font-mono-numbers px-2 py-0.5 rounded bg-[#23272F] border border-[#353C46] text-[#89A2CE]">
                        {activeJob.stage} · {activeJob.progressPct}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                      <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                        <div className="text-[10px] text-[#8E97A6]">{t('reResolutionLabel')}</div>
                        <div className="font-mono-numbers font-semibold text-[#E4E8EE] mt-0.5">
                          {meta.width}×{meta.height}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                        <div className="text-[10px] text-[#8E97A6]">{t('reFpsLabel')}</div>
                        <div className="font-mono-numbers font-semibold text-[#E4E8EE] mt-0.5">{meta.fps}</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                        <div className="text-[10px] text-[#8E97A6]">{t('reDurationLabel')}</div>
                        <div className="font-mono-numbers font-semibold text-[#E4E8EE] mt-0.5">
                          {meta.durationSec}s
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                        <div className="text-[10px] text-[#8E97A6]">{t('reFramesLabel')}</div>
                        <div className="font-mono-numbers font-semibold text-[#E4E8EE] mt-0.5">
                          {meta.totalFrames}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                        <div className="text-[10px] text-[#8E97A6]">{t('reCodecLabel')}</div>
                        <div className="font-mono-numbers font-semibold text-[#E4E8EE] mt-0.5">
                          {meta.codecName}
                        </div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#23272F] border border-[#353C46]">
                        <div className="text-[10px] text-[#8E97A6]">{t('reSceneCutsLabel')}</div>
                        <div className="font-mono-numbers font-semibold text-[#C9AD7D] mt-0.5">
                          {(meta.sceneCutFrames || []).length}
                        </div>
                      </div>
                    </div>

                    {/* Sampled Frames True-Color Strip */}
                    <div className="space-y-2">
                      <div className="text-xs font-medium text-[#B6BECA]">{t('reSampledFramesTitle')}</div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        {sampledFrames.map((sf) => (
                          <div
                            key={sf.index}
                            className="rounded-lg overflow-hidden bg-[#141518] border border-[#353C46]"
                          >
                            <img
                              src={withSession(sf.url)}
                              alt={`Frame ${sf.frameNumber}`}
                              className="w-full h-24 object-contain"
                            />
                            <div className="px-2 py-1 bg-[#23272F] flex items-center justify-between text-[10px] font-mono-numbers text-[#9099A6]">
                              <span>F{sf.frameNumber}</span>
                              <span>{sf.timestampSec}s</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: CHARACTER EXTRACTION, TRAITS, BODY PARTS & MASK REFINEMENT */}
        {activeTab === 'characters' && (
          <div className="space-y-6">
            {characters.length === 0 ? (
              <div className="bg-[#292E36] border border-[#353C46] rounded-xl p-10 text-center text-xs text-[#8E97A6]">
                {t('reNoCharacters')}
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Character Cards */}
                <div className="xl:col-span-7 space-y-4">
                  {characters.map((ch) => {
                    const isSelected = activeCharacter?.id === ch.id;
                    return (
                      <div
                        key={ch.id}
                        onClick={() => setSelectedCharId(ch.id)}
                        className={`bg-[#292E36] rounded-xl p-4 border transition-colors cursor-pointer space-y-4 ${
                          isSelected ? 'border-[#89A2CE]' : 'border-[#353C46] hover:border-[#4B6B9B]/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-start gap-4">
                          {/* Neutral True-Color Cutout Preview */}
                          <div className="w-28 h-28 rounded-lg bg-[#141518] border border-[#353C46] flex items-center justify-center overflow-hidden shrink-0">
                            {ch.cutoutUrl ? (
                              <img
                                src={withSession(ch.cutoutUrl)}
                                alt={ch.name}
                                className="max-w-full max-h-full object-contain"
                              />
                            ) : (
                              <svg viewBox="0 0 1000 1000" className="w-full h-full">
                                <path d={ch.maskSvgPath} fill="#89A2CE" fillOpacity="0.45" stroke="#89A2CE" strokeWidth="18" />
                              </svg>
                            )}
                          </div>

                          <div className="flex-1 min-w-[200px] space-y-2">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div>
                                <h3 className="text-sm font-bold text-[#E4E8EE]">{ch.name}</h3>
                                <div className="text-[11px] text-[#9099A6]">
                                  ID: {ch.id} · {ch.role}
                                </div>
                              </div>
                              <span className="px-2 py-0.5 rounded bg-[#23272F] border border-[#353C46] text-[11px] font-mono-numbers text-[#85AFA1]">
                                {Math.round((ch.confidence || 0) * 100)}% {t('reConfidenceLabel')}
                              </span>
                            </div>

                            {/* Visual Traits + Palette */}
                            <div className="text-xs text-[#B6BECA] space-y-1">
                              <div>
                                <span className="text-[#8E97A6]">{t('reTraitsTitle')}: </span>
                                {ch.visualTraits?.clothing} · {ch.visualTraits?.hair}
                              </div>
                              {ch.visualTraits?.distinctiveFeatures && (
                                <div className="text-[11px] text-[#9099A6]">{ch.visualTraits.distinctiveFeatures}</div>
                              )}
                              <div className="flex items-center gap-1.5 pt-1">
                                {(ch.visualTraits?.palette || []).map((hex: string, idx: number) => (
                                  <span
                                    key={idx}
                                    title={hex}
                                    className="w-4 h-4 rounded border border-[#353C46]"
                                    style={{ backgroundColor: hex }}
                                  />
                                ))}
                              </div>
                            </div>

                            {/* Editor Direct Actions */}
                            <div className="flex flex-wrap items-center gap-2 pt-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSaveAsset(ch);
                                }}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-[11px] text-[#D5DAE2]"
                              >
                                <FolderPlus className="w-3.5 h-3.5 text-[#85AFA1]" />
                                <span>{t('reSendToAssetLib')}</span>
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleIsolateCharInScene(ch);
                                }}
                                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[11px] font-semibold text-[#F1F5FA]"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                                <span>{t('reIsolateInScene')}</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Body Parts & Motion Pattern */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#353C46] text-[11px]">
                          <div className="p-2.5 rounded-lg bg-[#23272F] space-y-1">
                            <div className="font-semibold text-[#89A2CE]">{t('reBodyPartsTitle')}</div>
                            <div className="text-[#B6BECA]">Head: {ch.bodyParts?.head}</div>
                            <div className="text-[#B6BECA]">Torso: {ch.bodyParts?.torso}</div>
                            <div className="text-[#B6BECA]">
                              Arms: {ch.bodyParts?.leftArm} / {ch.bodyParts?.rightArm}
                            </div>
                            <div className="text-[#B6BECA]">
                              Legs: {ch.bodyParts?.leftLeg} / {ch.bodyParts?.rightLeg}
                            </div>
                          </div>

                          <div className="p-2.5 rounded-lg bg-[#23272F] space-y-1">
                            <div className="font-semibold text-[#B194BF]">{t('reMotionCycleTitle')}</div>
                            <div className="text-[#B6BECA]">{ch.motionPattern?.primaryAction}</div>
                            <div className="font-mono-numbers text-[#9099A6]">
                              Cycle: {ch.motionPattern?.cycleType} ({ch.motionPattern?.cyclePeriodFrames}f) ·{' '}
                              {ch.motionPattern?.avgVelocityPxPerSec} px/s
                            </div>
                            <div className="text-[#9099A6]">Direction: {ch.motionPattern?.dominantDirection}</div>
                          </div>
                        </div>

                        {Array.isArray(ch.overlapWarnings) && ch.overlapWarnings.length > 0 && (
                          <div className="flex items-center gap-2 text-[11px] text-[#C9AD7D] bg-[#23272F] px-3 py-1.5 rounded-md">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{ch.overlapWarnings.join(' · ')}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Interactive Bounding Crop & Silhouette Mask Refiner */}
                {activeCharacter && (
                  <div className="xl:col-span-5 bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4 h-fit">
                    <div className="flex items-center gap-2">
                      <Crop className="w-4 h-4 text-[#89A2CE]" />
                      <h3 className="text-sm font-semibold text-[#E4E8EE]">{t('reRefineMaskTitle')}</h3>
                    </div>

                    {sampledFrames[cropFrameIdx] && (
                      <div className="relative rounded-lg overflow-hidden bg-[#141518] border border-[#353C46]">
                        <img
                          src={withSession(sampledFrames[cropFrameIdx].url)}
                          alt="Crop Frame Reference"
                          className="w-full h-56 object-contain"
                        />
                        <div
                          className="absolute border-2 border-[#89A2CE] bg-[#89A2CE]/15 pointer-events-none"
                          style={{
                            top: `${cropBox[0] / 10}%`,
                            left: `${cropBox[1] / 10}%`,
                            height: `${Math.max(2, (cropBox[2] - cropBox[0]) / 10)}%`,
                            width: `${Math.max(2, (cropBox[3] - cropBox[1]) / 10)}%`,
                          }}
                        />
                      </div>
                    )}

                    <div className="space-y-2.5 text-xs">
                      <label className="flex items-center justify-between gap-3">
                        <span className="text-[#9099A6] w-24">Frame Index</span>
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0, sampledFrames.length - 1)}
                          value={cropFrameIdx}
                          onChange={(e) => setCropFrameIdx(Number(e.target.value))}
                          className="flex-1 accent-[#4B6B9B]"
                        />
                        <span className="font-mono-numbers w-10 text-end">{cropFrameIdx}</span>
                      </label>
                      {(['Top (Ymin)', 'Left (Xmin)', 'Bottom (Ymax)', 'Right (Xmax)'] as const).map((lbl, idx) => (
                        <label key={lbl} className="flex items-center justify-between gap-3">
                          <span className="text-[#9099A6] w-24">{lbl}</span>
                          <input
                            type="range"
                            min={0}
                            max={1000}
                            step={10}
                            value={cropBox[idx]}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCropBox((prev) => {
                                const next: [number, number, number, number] = [...prev] as any;
                                next[idx] = val;
                                if (idx === 0 && next[2] <= val + 20) next[2] = Math.min(1000, val + 20);
                                if (idx === 1 && next[3] <= val + 20) next[3] = Math.min(1000, val + 20);
                                if (idx === 2 && next[0] >= val - 20) next[0] = Math.max(0, val - 20);
                                if (idx === 3 && next[1] >= val - 20) next[1] = Math.max(0, val - 20);
                                return next;
                              });
                            }}
                            className="flex-1 accent-[#4B6B9B]"
                          />
                          <span className="font-mono-numbers w-10 text-end">{cropBox[idx]}</span>
                        </label>
                      ))}
                    </div>

                    <button
                      onClick={handleRefineMask}
                      disabled={isRefiningMask}
                      className="w-full py-2 px-3 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] disabled:opacity-60 text-[#F1F5FA] text-xs font-semibold flex items-center justify-center gap-2"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefiningMask ? 'animate-spin' : ''}`} />
                      <span>{t('reApplyMaskRefine')}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MULTI-PLANE LAYER DECOMPOSITION */}
        {activeTab === 'layers' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-[#292E36] border border-[#353C46] rounded-xl p-4">
              <div className="text-xs text-[#B6BECA]">
                {layers.length} decomposed layers ({selectedLayerIds.length} selected)
              </div>
              <button
                onClick={handleSendSelectedLayers}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] text-xs font-semibold"
              >
                <LayersIcon className="w-3.5 h-3.5" />
                <span>{t('reSendLayersToEditor')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {layers.map((ly) => {
                const checked = selectedLayerIds.includes(ly.id);
                return (
                  <div
                    key={ly.id}
                    className={`bg-[#292E36] border rounded-xl p-4 space-y-3 transition-colors ${
                      checked ? 'border-[#89A2CE]' : 'border-[#353C46]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedLayerIds((prev) => Array.from(new Set([...prev, ly.id])));
                            } else {
                              setSelectedLayerIds((prev) => prev.filter((id) => id !== ly.id));
                            }
                          }}
                          className="accent-[#4B6B9B]"
                        />
                        <span className="text-sm font-semibold text-[#E4E8EE]">{ly.name}</span>
                      </label>
                      <span className="px-2 py-0.5 rounded bg-[#23272F] text-[10px] font-mono-numbers text-[#85AFA1]">
                        {Math.round((ly.confidence || 0) * 100)}%
                      </span>
                    </div>

                    <div className="h-32 rounded-lg bg-[#141518] border border-[#353C46] flex items-center justify-center overflow-hidden">
                      {ly.cutoutUrl ? (
                        <img
                          src={withSession(ly.cutoutUrl)}
                          alt={ly.name}
                          className="max-w-full max-h-full object-contain"
                        />
                      ) : (
                        <svg viewBox="0 0 1000 1000" className="w-full h-full">
                          <path d={ly.maskSvgPath} fill="#85AFA1" fillOpacity="0.35" stroke="#85AFA1" strokeWidth="14" />
                        </svg>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-[#23272F] border border-[#353C46] text-[#89A2CE]">
                        {ly.category}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#23272F] border border-[#353C46] text-[#B194BF]">
                        {ly.depthPlane}
                      </span>
                    </div>

                    <p className="text-xs text-[#9099A6] line-clamp-2">{ly.visualDescription}</p>
                    {ly.occlusionNote && (
                      <div className="text-[11px] text-[#C9AD7D] bg-[#23272F] px-2.5 py-1.5 rounded">
                        {ly.occlusionNote}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 4: MOTION TRAJECTORY, POSE LANDMARKS & RECONSTRUCTED KEYFRAMES */}
        {activeTab === 'motion' && activeCharacter && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Motion Path & Pose Skeleton */}
            <div className="xl:col-span-6 bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-semibold text-[#E4E8EE]">{t('reMotionPathTitle')}</h3>
                <span className="px-2 py-0.5 rounded bg-[#23272F] border border-[#C9AD7D]/50 text-[10px] text-[#C9AD7D]">
                  {t('reEstimatedBadge')}
                </span>
              </div>

              {/* Neutral Stage Motion Trajectory & Pose SVG */}
              <div className="rounded-lg bg-[#141518] border border-[#353C46] overflow-hidden">
                <svg viewBox="0 0 960 540" className="w-full h-64">
                  <rect x="0" y="0" width="960" height="540" fill="#141518" />
                  {/* Subtle grid */}
                  <line x1="0" y1="270" x2="960" y2="270" stroke="#252A33" strokeWidth="1" />
                  <line x1="480" y1="0" x2="480" y2="540" stroke="#252A33" strokeWidth="1" />

                  {/* Motion trajectory curve */}
                  {trackingPoints.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#89A2CE"
                      strokeWidth="3"
                      strokeDasharray="6 4"
                      points={trackingPoints
                        .map((pt: any) => {
                          const cx = ((pt.bbox[1] + pt.bbox[3]) / 2000) * 960;
                          const cy = ((pt.bbox[0] + pt.bbox[2]) / 2000) * 540;
                          return `${cx.toFixed(1)},${cy.toFixed(1)}`;
                        })
                        .join(' ')}
                    />
                  )}

                  {/* Active pose skeleton at scrubbed frame */}
                  {activeTrackPoint && (() => {
                    const cx = ((activeTrackPoint.bbox[1] + activeTrackPoint.bbox[3]) / 2000) * 960;
                    const cy = ((activeTrackPoint.bbox[0] + activeTrackPoint.bbox[2]) / 2000) * 540;
                    const p = activeTrackPoint.pose || {};
                    const rad = (deg: number) => (deg * Math.PI) / 180;
                    const torsoRad = rad(p.torsoTilt || 0);
                    const hipX = cx;
                    const hipY = cy + 20;
                    const shoulderX = hipX + Math.sin(torsoRad) * 54;
                    const shoulderY = hipY - Math.cos(torsoRad) * 54;
                    const headX = shoulderX + Math.sin(rad(p.headAngle || 0)) * 26;
                    const headY = shoulderY - Math.cos(rad(p.headAngle || 0)) * 26;
                    const lArmX = shoulderX + Math.sin(rad(p.leftArmAngle ?? -35)) * 46;
                    const lArmY = shoulderY + Math.cos(rad(p.leftArmAngle ?? -35)) * 46;
                    const rArmX = shoulderX + Math.sin(rad(p.rightArmAngle ?? 35)) * 46;
                    const rArmY = shoulderY + Math.cos(rad(p.rightArmAngle ?? 35)) * 46;
                    const lLegX = hipX + Math.sin(rad(p.leftLegAngle ?? -18)) * 56;
                    const lLegY = hipY + Math.cos(rad(p.leftLegAngle ?? -18)) * 56;
                    const rLegX = hipX + Math.sin(rad(p.rightLegAngle ?? 18)) * 56;
                    const rLegY = hipY + Math.cos(rad(p.rightLegAngle ?? 18)) * 56;
                    return (
                      <g>
                        <line x1={hipX} y1={hipY} x2={shoulderX} y2={shoulderY} stroke="#85AFA1" strokeWidth="5" strokeLinecap="round" />
                        <line x1={shoulderX} y1={shoulderY} x2={lArmX} y2={lArmY} stroke="#89A2CE" strokeWidth="4" strokeLinecap="round" />
                        <line x1={shoulderX} y1={shoulderY} x2={rArmX} y2={rArmY} stroke="#89A2CE" strokeWidth="4" strokeLinecap="round" />
                        <line x1={hipX} y1={hipY} x2={lLegX} y2={lLegY} stroke="#C9AD7D" strokeWidth="4" strokeLinecap="round" />
                        <line x1={hipX} y1={hipY} x2={rLegX} y2={rLegY} stroke="#C9AD7D" strokeWidth="4" strokeLinecap="round" />
                        <circle cx={headX} cy={headY} r="14" fill="#B194BF" />
                      </g>
                    );
                  })()}
                </svg>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between text-[#9099A6]">
                  <span>Sampled Tracking Step</span>
                  <span className="font-mono-numbers text-[#E4E8EE]">
                    Step {scrubStepIdx + 1}/{Math.max(1, trackingPoints.length)} · Frame {activeTrackPoint?.frameNumber ?? 0}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, trackingPoints.length - 1)}
                  value={scrubStepIdx}
                  onChange={(e) => setScrubStepIdx(Number(e.target.value))}
                  className="w-full accent-[#4B6B9B]"
                />
                {activeTrackPoint && (
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-numbers pt-1">
                    <div className="p-2 rounded bg-[#23272F]">Head: {activeTrackPoint.pose?.headAngle}°</div>
                    <div className="p-2 rounded bg-[#23272F]">Torso: {activeTrackPoint.pose?.torsoTilt}°</div>
                    <div className="p-2 rounded bg-[#23272F]">Expr: {activeTrackPoint.expression}</div>
                  </div>
                )}
              </div>

              <button
                onClick={handleApplyMotion}
                className="w-full py-2 px-4 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] text-xs font-semibold flex items-center justify-center gap-2"
              >
                <Activity className="w-4 h-4" />
                <span>{t('reTransferMotionBtn')}</span>
              </button>
            </div>

            {/* Keyframes Table & Timeline Spec */}
            <div className="xl:col-span-6 bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-semibold text-[#E4E8EE]">{t('reKeyframesTableTitle')}</h3>
                <span className="text-[11px] font-mono-numbers text-[#8E97A6]">
                  {result?.estimatedTimeline?.fps} fps · {result?.estimatedTimeline?.totalFrames} frames
                </span>
              </div>

              <div className="p-3 rounded-lg bg-[#23272F] border border-[#353C46] text-[11px] text-[#9099A6]">
                {result?.estimatedTimeline?.isEstimatedNotice}
              </div>

              <div className="max-h-72 overflow-y-auto rounded-lg border border-[#353C46]">
                <table className="w-full text-xs text-start">
                  <thead className="bg-[#23272F] text-[#9099A6] text-[11px]">
                    <tr>
                      <th className="px-3 py-2 text-start">Property</th>
                      <th className="px-3 py-2 text-start">Frame</th>
                      <th className="px-3 py-2 text-start">Value</th>
                      <th className="px-3 py-2 text-start">Easing</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#353C46]">
                    {Object.entries(activeEditableCharLayer?.keyframes || {}).flatMap(([prop, kfs]: [string, any]) =>
                      (kfs || []).map((k: any) => (
                        <tr key={k.id} className="bg-[#292E36]">
                          <td className="px-3 py-1.5 font-mono-numbers text-[#89A2CE]">{prop}</td>
                          <td className="px-3 py-1.5 font-mono-numbers">F{k.frame}</td>
                          <td className="px-3 py-1.5 font-mono-numbers">{k.value}</td>
                          <td className="px-3 py-1.5 text-[11px] text-[#85AFA1]">{k.interpolation}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: REFERENCE-BASED NEW ANIMATION GENERATION & BEFORE/AFTER COMPARISON */}
        {activeTab === 'reanimate' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Configuration Panel */}
            <div className="xl:col-span-5 bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-[#89A2CE]" />
                <h2 className="text-sm font-semibold text-[#E4E8EE]">{t('reGenTitle')}</h2>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="block text-[11px] text-[#9099A6] mb-1">{t('reSourceCharLabel')}</label>
                  <select
                    value={selectedCharId}
                    onChange={(e) => setSelectedCharId(e.target.value)}
                    className="w-full bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-2 text-[#D5DAE2]"
                  >
                    {characters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} ({ch.motionPattern?.cycleType})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#9099A6] mb-1">{t('reReplaceModeLabel')}</label>
                  <select
                    value={reMode}
                    onChange={(e) => setReMode(e.target.value as any)}
                    className="w-full bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-2 text-[#D5DAE2]"
                  >
                    <option value="studio-rig">{t('reModeRig')}</option>
                    <option value="restyle-ai">{t('reModeRestyle')}</option>
                    <option value="extracted-cutout">{t('reModeCutout')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-[#9099A6] mb-1">{t('reNewCharNameLabel')}</label>
                  <input
                    type="text"
                    value={reCharName}
                    onChange={(e) => setReCharName(e.target.value)}
                    className="w-full bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-1.5 text-[#D5DAE2]"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#9099A6] mb-1">{t('rePrimaryColorLabel')}</label>
                    <input
                      type="color"
                      value={rePrimaryColor}
                      onChange={(e) => setRePrimaryColor(e.target.value)}
                      className="w-full h-8 rounded bg-[#23272F] border border-[#353C46]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#9099A6] mb-1">{t('reSecondaryColorLabel')}</label>
                    <input
                      type="color"
                      value={reSecondaryColor}
                      onChange={(e) => setReSecondaryColor(e.target.value)}
                      className="w-full h-8 rounded bg-[#23272F] border border-[#353C46]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#9099A6] mb-1">{t('reBgColorLabel')}</label>
                    <input
                      type="color"
                      value={reBgColor}
                      onChange={(e) => setReBgColor(e.target.value)}
                      className="w-full h-8 rounded bg-[#23272F] border border-[#353C46]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-[#9099A6] mb-1">{t('reBgStyleLabel')}</label>
                  <input
                    type="text"
                    value={reBgStyle}
                    onChange={(e) => setReBgStyle(e.target.value)}
                    className="w-full bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-1.5 text-[#D5DAE2]"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-[#9099A6]">
                    <span>{t('reSpeedLabel')}</span>
                    <span className="font-mono-numbers text-[#E4E8EE]">{reSpeed}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={2.5}
                    step={0.05}
                    value={reSpeed}
                    onChange={(e) => setReSpeed(Number(e.target.value))}
                    className="w-full accent-[#4B6B9B]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-[11px] text-[#9099A6]">
                      <span>{t('reTrimStartLabel')}</span>
                      <span className="font-mono-numbers">{reTrimStart}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={80}
                      step={5}
                      value={reTrimStart}
                      onChange={(e) => setReTrimStart(Math.min(Number(e.target.value), reTrimEnd - 15))}
                      className="w-full accent-[#4B6B9B]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] text-[#9099A6]">
                      <span>{t('reTrimEndLabel')}</span>
                      <span className="font-mono-numbers">{reTrimEnd}%</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      value={reTrimEnd}
                      onChange={(e) => setReTrimEnd(Math.max(Number(e.target.value), reTrimStart + 15))}
                      className="w-full accent-[#4B6B9B]"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reLoop}
                    onChange={(e) => setReLoop(e.target.checked)}
                    className="accent-[#4B6B9B]"
                  />
                  <span>{t('reLoopLabel')}</span>
                </label>

                <button
                  onClick={handleGenerateReferenceAnimation}
                  disabled={isReanimating}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] disabled:opacity-60 text-[#F1F5FA] font-semibold flex items-center justify-center gap-2"
                >
                  <Sparkles className={`w-4 h-4 ${isReanimating ? 'animate-spin' : ''}`} />
                  <span>{isReanimating ? t('reGeneratingBtn') : t('reGenerateBtn')}</span>
                </button>
              </div>
            </div>

            {/* Before vs After Synced Comparison Monitor */}
            <div className="xl:col-span-7 bg-[#292E36] border border-[#353C46] rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h3 className="text-sm font-semibold text-[#E4E8EE]">{t('reCompareTitle')}</h3>
                <button
                  onClick={() => setComparePlaying((p) => !p)}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#23272F] border border-[#353C46] text-xs text-[#D5DAE2]"
                >
                  {comparePlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{comparePlaying ? 'Pause' : 'Play'}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* BEFORE (Original Frames on True-Color Neutral Monitor) */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#9099A6]">{t('reBeforeHeader')}</div>
                  <div className="h-56 rounded-lg bg-[#141518] border border-[#353C46] flex items-center justify-center overflow-hidden">
                    {compareBeforeFrame ? (
                      <img
                        src={withSession(compareBeforeFrame.url)}
                        alt="Reference Frame"
                        className="max-w-full max-h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-[#6B7380]">No source frame</span>
                    )}
                  </div>
                </div>

                {/* AFTER (Re-Animated Character Inheriting Trajectory on True-Color Monitor) */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#85AFA1]">{t('reAfterHeader')}</div>
                  <div className="h-56 rounded-lg bg-[#141518] border border-[#353C46] overflow-hidden">
                    <svg viewBox="0 0 960 540" className="w-full h-full">
                      <rect x="0" y="0" width="960" height="540" fill={reBgColor || '#1C212B'} />
                      {(reanimatedResult?.layers?.[1]?.vectorShapes || []).map((vs: any, idx: number) => (
                        <path key={idx} d={vs.d} fill={vs.fill} fillOpacity={vs.opacity ?? 0.8} />
                      ))}
                      <g transform={`translate(${previewX}, ${previewY}) rotate(${previewRot})`}>
                        {reMode === 'extracted-cutout' && activeCharacter?.cutoutUrl ? (
                          <image
                            href={withSession(activeCharacter.cutoutUrl)}
                            x="-75"
                            y="-110"
                            width="150"
                            height="220"
                          />
                        ) : (
                          <>
                            <rect x="-26" y="-42" width="52" height="86" rx="14" fill={rePrimaryColor} />
                            <circle cx="0" cy="-68" r="22" fill={reSecondaryColor} />
                            <line x1="-26" y1="-26" x2="-52" y2="24" stroke="#85AFA1" strokeWidth="9" strokeLinecap="round" />
                            <line x1="26" y1="-26" x2="52" y2="24" stroke="#85AFA1" strokeWidth="9" strokeLinecap="round" />
                            <line x1="-12" y1="44" x2="-22" y2="108" stroke="#C9AD7D" strokeWidth="10" strokeLinecap="round" />
                            <line x1="12" y1="44" x2="22" y2="108" stroke="#C9AD7D" strokeWidth="10" strokeLinecap="round" />
                          </>
                        )}
                      </g>
                    </svg>
                  </div>
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={0.99}
                step={0.01}
                value={compareProgress}
                onChange={(e) => {
                  setComparePlaying(false);
                  setCompareProgress(Number(e.target.value));
                }}
                className="w-full accent-[#4B6B9B]"
              />

              {reanimatedResult && (
                <button
                  onClick={handleOpenReanimatedInEditor}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#3B6D5F] hover:bg-[#468271] text-[#F1F5FA] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>{t('reOpenInEditorBtn')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
