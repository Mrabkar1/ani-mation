import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CameraData,
  CameraSetup,
  Layer,
  Scene,
  SceneLens,
  SmartLensAnalysisResult,
  SmartLensLearnedProfile,
  SmartLensModeId,
} from '../../types/animation';
import { getGlobalLayerTransform } from '../../engine/animationEngine';
import { deleteJson, errorMessage, getJson, postJson } from '../../lib/api';
import { useI18n } from '../../i18n/LanguageContext';
import {
  Aperture,
  Sparkles,
  Focus,
  Upload,
  X,
  RefreshCw,
  Check,
  AlertTriangle,
  Eye,
  Compass,
  Play,
  Pause,
  Sliders,
  Brain,
  Trash2,
  ArrowUpRight,
} from 'lucide-react';

interface SmartLensWorkspaceProps {
  sessionId: string;
  activeScene: Scene;
  camera: CameraData;
  currentFrame: number;
  totalFrames: number;
  canvasWidth: number;
  canvasHeight: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onUpdateSceneLens: (lens: SceneLens, summary?: string) => void;
  onApplyPredictivePatch: (
    patch: NonNullable<SmartLensAnalysisResult['predictiveSuggestions'][number]['actionPatch']>,
    summary: string
  ) => void;
}

const ALL_MODES: { id: SmartLensModeId; defaultFocal: SceneLens['focalLength'] }[] = [
  { id: 'portrait', defaultFocal: 85 },
  { id: 'landscape', defaultFocal: 24 },
  { id: 'architecture', defaultFocal: 18 },
  { id: 'street', defaultFocal: 35 },
  { id: 'product', defaultFocal: 50 },
  { id: 'night', defaultFocal: 35 },
  { id: 'macro', defaultFocal: 135 },
  { id: 'cinematic-action', defaultFocal: 35 },
];

const FOCAL_OPTIONS: SceneLens['focalLength'][] = [18, 24, 35, 50, 85, 135];
const FRAMING_OPTIONS: CameraSetup['framingRule'][] = [
  'rule-of-thirds',
  'golden-ratio',
  'center',
  'lead-room',
  'dutch-angle',
];

export const SmartLensWorkspace: React.FC<SmartLensWorkspaceProps> = ({
  sessionId,
  activeScene,
  camera,
  currentFrame,
  totalFrames,
  canvasWidth,
  canvasHeight,
  isPlaying,
  onTogglePlay,
  onUpdateSceneLens,
  onApplyPredictivePatch,
}) => {
  const { lang, t } = useI18n();

  const lens: SceneLens = activeScene.lens || {
    focalLength: 35,
    aperture: 2.8,
    depthOfField: true,
    mode: 'cinematic-action',
    framingRule: 'rule-of-thirds',
  };

  const [userGoalHint, setUserGoalHint] = useState('');
  const [referenceImage, setReferenceImage] = useState<{ dataUrl: string; mimeType: string; name: string } | null>(null);
  const [analysis, setAnalysis] = useState<SmartLensAnalysisResult | null>(null);
  const [learnedProfiles, setLearnedProfiles] = useState<SmartLensLearnedProfile[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showAllModes, setShowAllModes] = useState(false);
  const [showAllControls, setShowAllControls] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const latestReqRef = useRef(0);

  const modeLabel = useCallback(
    (id: SmartLensModeId) => {
      switch (id) {
        case 'portrait':
          return t('modePortrait');
        case 'landscape':
          return t('modeLandscape');
        case 'architecture':
          return t('modeArchitecture');
        case 'street':
          return t('modeStreet');
        case 'product':
          return t('modeProduct');
        case 'night':
          return t('modeNight');
        case 'macro':
          return t('modeMacro');
        default:
          return t('modeCinematicAction');
      }
    },
    [t]
  );

  const framingLabel = useCallback(
    (rule: CameraSetup['framingRule']) => {
      switch (rule) {
        case 'center':
          return t('ruleCenter');
        case 'golden-ratio':
          return t('ruleGolden');
        case 'dutch-angle':
          return t('ruleDutch');
        case 'lead-room':
          return t('ruleLeadRoom');
        default:
          return t('ruleThirds');
      }
    },
    [t]
  );

  const buildCompactSceneContext = useCallback(() => {
    const activeShot = activeScene.shots[0] || null;
    return {
      sceneId: activeScene.id,
      sceneName: activeScene.name,
      directorStyle: activeScene.directorStyle || '',
      directorialNotes: activeScene.directorialNotes || '',
      atmosphere: activeScene.atmosphere || null,
      currentLens: lens,
      camera,
      currentFrame,
      totalFrames,
      canvas: { width: canvasWidth, height: canvasHeight },
      shots: activeScene.shots.slice(0, 6).map((s) => ({
        title: s.title,
        shotType: s.shotType,
        action: s.action,
        cameraMove: s.cameraMove,
        characters: s.characters,
      })),
      activeShot,
      layers: activeScene.layers.slice(0, 24).map((l) => {
        const gt = getGlobalLayerTransform(l, activeScene.layers, currentFrame);
        return {
          id: l.id,
          name: l.name,
          type: l.type,
          visible: l.visible,
          x: Math.round(gt.x),
          y: Math.round(gt.y),
          scaleX: Number(gt.scaleX.toFixed(2)),
          rotation: Math.round(gt.rotation),
          text: l.text,
          hasRig: Boolean(l.rig),
          activePose: l.rig?.activePose,
        };
      }),
    };
  }, [activeScene, camera, canvasHeight, canvasWidth, currentFrame, lens, totalFrames]);

  const loadLearnedProfile = useCallback(async () => {
    try {
      const res = await getJson(`/api/v1/lens/profile?sessionId=${encodeURIComponent(sessionId)}`);
      if (Array.isArray(res?.profiles)) {
        setLearnedProfiles(res.profiles);
      }
    } catch {
      // ignore initial empty profile errors
    }
  }, [sessionId]);

  const runAnalysis = useCallback(
    async (imgOverride?: { dataUrl: string; mimeType: string; name: string } | null) => {
      const reqId = ++latestReqRef.current;
      setIsAnalyzing(true);
      setAnalyzeError(null);
      const activeImg = imgOverride !== undefined ? imgOverride : referenceImage;

      try {
        const payload = await postJson('/api/v1/lens/analyze', {
          sessionId,
          language: lang,
          userGoalHint: userGoalHint.trim() || undefined,
          sceneContext: buildCompactSceneContext(),
          imageBase64: activeImg?.dataUrl,
          imageMimeType: activeImg?.mimeType,
        });
        if (reqId !== latestReqRef.current) return;
        if (payload?.analysis) {
          setAnalysis(payload.analysis);
        }
        if (Array.isArray(payload?.learned?.profiles)) {
          setLearnedProfiles(payload.learned.profiles);
        }
      } catch (err) {
        if (reqId !== latestReqRef.current) return;
        setAnalyzeError(errorMessage(err));
      } finally {
        if (reqId === latestReqRef.current) {
          setIsAnalyzing(false);
        }
      }
    },
    [buildCompactSceneContext, lang, referenceImage, sessionId, userGoalHint]
  );

  // Load learned profile & analyze scene on mount or active scene change
  useEffect(() => {
    loadLearnedProfile();
    runAnalysis();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScene.id, lang]);

  const recordLearning = useCallback(
    async (nextLens: SceneLens, accepted: boolean, note?: string) => {
      try {
        const res = await postJson('/api/v1/lens/feedback', {
          sessionId,
          sceneType: analysis?.sceneUnderstanding.sceneType || activeScene.name,
          lightingCondition: analysis?.sceneUnderstanding.lightingCondition || activeScene.atmosphere?.lighting || '',
          recommendedMode: analysis?.recommendedMode.modeId || nextLens.mode || 'cinematic-action',
          chosenMode: nextLens.mode || analysis?.recommendedMode.modeId || 'cinematic-action',
          focalLength: nextLens.focalLength,
          aperture: nextLens.aperture,
          depthOfField: nextLens.depthOfField,
          framingRule: nextLens.framingRule || 'rule-of-thirds',
          accepted,
          feedbackNote: note,
        });
        if (Array.isArray(res?.profiles)) {
          setLearnedProfiles(res.profiles);
        }
      } catch {
        // non-blocking telemetry
      }
    },
    [activeScene.atmosphere?.lighting, activeScene.name, analysis, sessionId]
  );

  const handleApplyRecommendedSetup = () => {
    if (!analysis) return;
    const rec = analysis.opticalRecommendations;
    const nextLens: SceneLens = {
      focalLength: rec.focalLength,
      aperture: rec.aperture,
      depthOfField: rec.depthOfField,
      mode: analysis.recommendedMode.modeId,
      framingRule: rec.framingRule,
      focusTargetLayerId: rec.focusTargetLayerId ?? lens.focusTargetLayerId ?? null,
      shutterSpeed: rec.cameraSettings.shutterSpeed,
      iso: rec.cameraSettings.iso,
      exposureBias: rec.cameraSettings.exposureBias,
      perspectiveCorrection: rec.cameraSettings.perspectiveCorrection,
    };
    onUpdateSceneLens(nextLens, `Smart Lens: ${modeLabel(analysis.recommendedMode.modeId)} ${rec.focalLength}mm`);
    recordLearning(nextLens, true, 'Accepted AI Smart Lens setup');
    setStatusNotice(t('appliedSmartSetupMsg'));
  };

  const handleManualLensPatch = (patch: Partial<SceneLens>, summary: string) => {
    const nextLens: SceneLens = { ...lens, ...patch };
    onUpdateSceneLens(nextLens, summary);
    recordLearning(nextLens, false, summary);
  };

  const handleSelectMode = (modeId: SmartLensModeId) => {
    const isAiMatch = analysis?.recommendedMode.modeId === modeId;
    const nextLens: SceneLens = {
      ...lens,
      mode: modeId,
      ...(isAiMatch && analysis
        ? {
            focalLength: analysis.opticalRecommendations.focalLength,
            aperture: analysis.opticalRecommendations.aperture,
            depthOfField: analysis.opticalRecommendations.depthOfField,
            framingRule: analysis.opticalRecommendations.framingRule,
          }
        : {}),
    };
    onUpdateSceneLens(nextLens, `Lens Mode: ${modeLabel(modeId)}`);
    recordLearning(nextLens, isAiMatch, `Selected mode ${modeId}`);
  };

  const handleUploadReferenceImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const imgObj = {
        dataUrl,
        mimeType: file.type || 'image/jpeg',
        name: file.name,
      };
      setReferenceImage(imgObj);
      runAnalysis(imgObj);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleResetLearning = async () => {
    try {
      await deleteJson(`/api/v1/lens/profile?sessionId=${encodeURIComponent(sessionId)}`);
      setLearnedProfiles([]);
      runAnalysis();
    } catch {
      // ignore
    }
  };

  const essentialControls = useMemo(() => {
    if (showAllControls) {
      return [
        'focalLength',
        'aperture',
        'depthOfField',
        'framingRule',
        'focusTarget',
        'shutterSpeed',
        'iso',
        'exposureBias',
        'perspectiveCorrection',
      ];
    }
    return (
      analysis?.adaptiveUiConfig.essentialControls || [
        'focalLength',
        'aperture',
        'depthOfField',
        'framingRule',
      ]
    );
  }, [analysis, showAllControls]);

  const relevantModeIds = useMemo(() => {
    if (showAllModes) return ALL_MODES.map((m) => m.id);
    if (!analysis) return ['cinematic-action', 'portrait', 'landscape', 'night'] as SmartLensModeId[];
    const list: SmartLensModeId[] = [analysis.recommendedMode.modeId];
    for (const s of analysis.recommendedMode.secondaryModes) {
      if (!list.includes(s.modeId)) list.push(s.modeId);
    }
    return list;
  }, [analysis, showAllModes]);

  // Optical preview transform from focal length & camera
  const activeOverlay = lens.framingRule || analysis?.adaptiveUiConfig.suggestedOverlay || 'rule-of-thirds';
  const focalZoomFactor = Number(
    Math.max(0.84, Math.min(1.32, 1 + ((lens.focalLength - 35) / 100) * 0.28)).toFixed(3)
  );
  const perspRotate = (lens.perspectiveCorrection || 0) * 0.25 + (camera.roll || 0);
  const activeIso = lens.iso || analysis?.opticalRecommendations.cameraSettings.iso || 200;
  const activeShutter = lens.shutterSpeed || analysis?.opticalRecommendations.cameraSettings.shutterSpeed || '1/125s';

  return (
    <div className="flex-1 flex flex-col bg-[#202329] text-[#D5DAE2] overflow-hidden select-none text-xs">
      {/* Compact Top Header */}
      <div className="bg-[#292E36] border-b border-[#353C46] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#4B6B9B]/22 border border-[#89A2CE]/40 flex items-center justify-center shrink-0">
            <Aperture className="w-4 h-4 text-[#89A2CE]" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-[#E4E8EE] text-sm truncate">{t('smartLensTitle')}</h1>
            <p className="text-[11px] text-[#9DA5B4] truncate">{t('smartLensSub')}</p>
          </div>
        </div>

        {/* Context Hint + Reference Image Upload + Analyze */}
        <div className="flex items-center gap-2 flex-1 max-w-2xl justify-end min-w-[280px]">
          <input
            type="text"
            value={userGoalHint}
            onChange={(e) => setUserGoalHint(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') runAnalysis();
            }}
            placeholder={t('smartLensHintPlaceholder')}
            className="flex-1 min-w-[160px] bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none focus:border-[#89A2CE]"
          />

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleUploadReferenceImage}
            className="hidden"
          />

          {referenceImage ? (
            <button
              onClick={() => {
                setReferenceImage(null);
                runAnalysis(null);
              }}
              className="px-2.5 py-1.5 rounded-md bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <X className="w-3.5 h-3.5 text-[#C9AD7D]" />
              <span>{t('clearRefPhotoBtn')}</span>
            </button>
          ) : (
            <button
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 rounded-md bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#89A2CE]" />
              <span className="hidden sm:inline">{t('uploadRefPhotoBtn')}</span>
            </button>
          )}

          <button
            onClick={() => runAnalysis()}
            disabled={isAnalyzing}
            className="px-3 py-1.5 rounded-md bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
            <span>{isAnalyzing ? t('analyzingSceneBtn') : t('analyzeSceneBtn')}</span>
          </button>
        </div>
      </div>

      {/* Status or Real Error Banner */}
      {analyzeError && (
        <div
          role="alert"
          className="bg-red-950/40 border-b border-red-500/40 px-4 py-2 flex items-center justify-between text-[11px] text-red-200 shrink-0"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            <span>{analyzeError}</span>
          </div>
          <button
            onClick={() => runAnalysis()}
            className="px-2 py-0.5 rounded bg-red-500/20 hover:bg-red-500/30 text-red-100 font-medium"
          >
            Retry
          </button>
        </div>
      )}

      {statusNotice && !analyzeError && (
        <div className="bg-[#4B6B9B]/16 border-b border-[#89A2CE]/35 px-4 py-1.5 flex items-center justify-between text-[11px] text-[#D5DAE2] shrink-0">
          <div className="flex items-center gap-2">
            <Check className="w-3.5 h-3.5 text-[#85AFA1] shrink-0" />
            <span>{statusNotice}</span>
          </div>
          <button onClick={() => setStatusNotice(null)} className="text-[#9DA5B4] hover:text-white">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Workspace: Left Neutral Optical Viewfinder + Predictive Strip | Right Adaptive Intelligence */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT COLUMN: True-Color Optical Monitor & Predictive Next-Step Guidance */}
        <div className="flex-1 flex flex-col bg-[#202329] overflow-hidden min-w-0">
          {/* Optical Monitor Surround (Achromatic #141518 for color accuracy) */}
          <div className="flex-1 p-4 flex flex-col gap-3 overflow-hidden min-h-[280px]">
            <div className="flex items-center justify-between text-[11px] text-[#9DA5B4]">
              <div className="flex items-center gap-2 min-w-0">
                <Eye className="w-3.5 h-3.5 text-[#89A2CE] shrink-0" />
                <span className="font-semibold text-[#E4E8EE] truncate">
                  {referenceImage ? referenceImage.name : activeScene.name}
                </span>
                <span className="text-[#656E7D]">·</span>
                <span className="font-mono tabular-nums text-[#89A2CE]" dir="ltr">
                  {lens.focalLength}mm · f/{lens.aperture.toFixed(1)} · {activeShutter} · ISO {activeIso}
                </span>
              </div>

              {!referenceImage && (
                <button
                  onClick={onTogglePlay}
                  className="px-2.5 py-1 rounded bg-[#292E36] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2] flex items-center gap-1.5 text-[11px] transition-colors"
                >
                  {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{isPlaying ? t('activePlaybackTag') : t('playPause').split('(')[0].trim()}</span>
                </button>
              )}
            </div>

            {/* Neutral True-Color Stage */}
            <div
              dir="ltr"
              className="flex-1 relative rounded-lg border border-[#353C46] bg-[#141518] overflow-hidden flex items-center justify-center"
            >
              {referenceImage ? (
                <img
                  src={referenceImage.dataUrl}
                  alt={referenceImage.name}
                  style={{
                    transform: `scale(${focalZoomFactor}) rotate(${perspRotate}deg)`,
                    transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                  className="max-w-full max-h-full object-contain select-none"
                />
              ) : (
                <div
                  style={{
                    width: canvasWidth,
                    height: canvasHeight,
                    transform: `scale(${0.54 * focalZoomFactor * (camera.zoom || 1)}) translate(${camera.panX || 0}px, ${camera.panY || 0}px) rotate(${perspRotate}deg)`,
                    transformOrigin: 'center center',
                    transition: isPlaying ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                  }}
                  className="relative bg-[#18191D] shrink-0 overflow-hidden border border-white/5"
                >
                  {activeScene.layers.map((layer) => {
                    if (!layer.visible) return null;
                    const lt = getGlobalLayerTransform(layer, activeScene.layers, currentFrame);
                    const isFocusTarget = lens.focusTargetLayerId
                      ? layer.id === lens.focusTargetLayerId
                      : layer.type === 'character';
                    const isDistant =
                      layer.type === 'vector' || layer.id.includes('bg') || layer.id.includes('grid');
                    const dofBlur =
                      lens.depthOfField && lens.aperture < 5.6 && !isFocusTarget
                        ? Number(
                            Math.min(7, Math.max(0.4, (5.6 - lens.aperture) * 1.15 * (isDistant ? 1 : 0.45))).toFixed(2)
                          )
                        : 0;

                    return (
                      <div
                        key={layer.id}
                        style={{
                          position: 'absolute',
                          left: `${lt.x}px`,
                          top: `${lt.y}px`,
                          transform: `translate(-${lt.anchorX * 100}%, -${lt.anchorY * 100}%) rotate(${lt.rotation}deg) scale(${lt.scaleX}, ${lt.scaleY})`,
                          opacity: lt.opacity,
                          filter: dofBlur > 0 ? `blur(${dofBlur}px)` : undefined,
                        }}
                      >
                        {renderSmartLensLayer(layer, currentFrame)}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Adaptive Composition Reticle */}
              <div className="absolute inset-0 pointer-events-none z-20 opacity-35">
                {activeOverlay === 'rule-of-thirds' && (
                  <div className="w-full h-full grid grid-cols-3 grid-rows-3">
                    <div className="border-r border-b border-[#89A2CE]/60" />
                    <div className="border-r border-b border-[#89A2CE]/60" />
                    <div className="border-b border-[#89A2CE]/60" />
                    <div className="border-r border-b border-[#89A2CE]/60" />
                    <div className="border-r border-b border-[#89A2CE]/60" />
                    <div className="border-b border-[#89A2CE]/60" />
                    <div className="border-r border-[#89A2CE]/60" />
                    <div className="border-r border-[#89A2CE]/60" />
                    <div />
                  </div>
                )}
                {activeOverlay === 'golden-ratio' && (
                  <>
                    <div className="absolute inset-y-0 left-[38.2%] w-px bg-[#C9AD7D]" />
                    <div className="absolute inset-y-0 left-[61.8%] w-px bg-[#C9AD7D]" />
                    <div className="absolute inset-x-0 top-[38.2%] h-px bg-[#C9AD7D]" />
                    <div className="absolute inset-x-0 top-[61.8%] h-px bg-[#C9AD7D]" />
                  </>
                )}
                {activeOverlay === 'center' && (
                  <>
                    <div className="absolute inset-y-0 left-1/2 w-px bg-[#89A2CE]" />
                    <div className="absolute inset-x-0 top-1/2 h-px bg-[#89A2CE]" />
                  </>
                )}
                {activeOverlay === 'lead-room' && (
                  <>
                    <div className="absolute inset-y-0 left-[33%] w-px bg-[#85AFA1]" />
                    <div className="absolute inset-y-0 left-[74%] w-px border-l border-dashed border-[#85AFA1]" />
                  </>
                )}
                {activeOverlay === 'dutch-angle' && (
                  <div className="absolute inset-x-0 top-1/2 h-px bg-[#C9AD7D] -rotate-6" />
                )}
              </div>

              {/* Clean Optical HUD Corners */}
              <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-[10px] font-mono text-[#D5DAE2] pointer-events-none z-30">
                <div className="bg-black/70 px-2 py-0.5 rounded border border-white/10 flex items-center gap-2">
                  <span>{framingLabel(activeOverlay)}</span>
                  {lens.depthOfField && (
                    <>
                      <span className="text-[#656E7D]">·</span>
                      <span className="text-[#85AFA1] flex items-center gap-1">
                        <Focus className="w-2.5 h-2.5" />
                        DOF
                      </span>
                    </>
                  )}
                </div>
                <div className="bg-black/70 px-2 py-0.5 rounded border border-white/10 text-[#85AFA1]">
                  {t('trueColorPreviewBadge')}
                </div>
              </div>
            </div>
          </div>

          {/* Predictive Next-Step Guidance Strip */}
          <div className="border-t border-[#353C46] bg-[#23272F] px-4 py-3 shrink-0">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E4E8EE]">
                <Compass className="w-3.5 h-3.5 text-[#C9AD7D]" />
                <span>{t('predictiveTitle')}</span>
              </div>
              {analysis?.opticalRecommendations.perspectiveNote && (
                <span className="text-[11px] text-[#9DA5B4] truncate max-w-md">
                  {analysis.opticalRecommendations.perspectiveNote}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {(analysis?.predictiveSuggestions || []).map((sug) => (
                <div
                  key={sug.id}
                  className="bg-[#292E36] border border-[#353C46] rounded-lg p-2.5 flex flex-col justify-between gap-2"
                >
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E4E8EE] text-[11px] truncate">
                        {sug.title}
                      </span>
                      <span className="text-[10px] font-mono text-[#C9AD7D] shrink-0">
                        {sug.impactLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#9DA5B4] leading-snug line-clamp-2">
                      {sug.rationale}
                    </p>
                  </div>

                  <button
                    onClick={() => {
                      onApplyPredictivePatch(sug.actionPatch, sug.title);
                      if (sug.actionPatch.focalLength || sug.actionPatch.aperture || sug.actionPatch.mode) {
                        recordLearning(
                          {
                            ...lens,
                            ...(sug.actionPatch.focalLength ? { focalLength: sug.actionPatch.focalLength } : {}),
                            ...(sug.actionPatch.aperture ? { aperture: sug.actionPatch.aperture } : {}),
                            ...(sug.actionPatch.mode ? { mode: sug.actionPatch.mode } : {}),
                            ...(sug.actionPatch.framingRule ? { framingRule: sug.actionPatch.framingRule } : {}),
                          },
                          true,
                          `Applied predictive tip: ${sug.title}`
                        );
                      }
                      setStatusNotice(sug.title);
                    }}
                    className="self-start px-2.5 py-1 rounded bg-[#4B6B9B]/22 hover:bg-[#4B6B9B]/40 border border-[#89A2CE]/45 text-[#D5DAE2] text-[10px] font-semibold flex items-center gap-1 transition-colors"
                  >
                    <span>{t('applyPredictiveBtn')}</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </button>
                </div>
              ))}

              {(!analysis || analysis.predictiveSuggestions.length === 0) && (
                <div className="md:col-span-3 text-[11px] text-[#9DA5B4] py-2">
                  {isAnalyzing ? t('analyzingSceneBtn') : t('smartLensSub')}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN: Context-Aware Scene Intelligence, Purpose Modes & Adaptive Controls */}
        <aside className="w-full lg:w-[440px] bg-[#292E36] border-s border-[#353C46] flex flex-col overflow-y-auto shrink-0 p-4 gap-4">
          {/* 1. Scene Understanding & Intent */}
          <section className="flex flex-col gap-2 pb-3 border-b border-[#353C46]">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-[#E4E8EE] text-xs flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#B194BF]" />
                <span>{t('sceneUnderstandingTitle')}</span>
              </h2>
              {analysis && (
                <span className="text-[11px] font-mono tabular-nums text-[#85AFA1]" dir="ltr">
                  {Math.round(analysis.sceneUnderstanding.confidence * 100)}%
                </span>
              )}
            </div>

            {analysis ? (
              <div className="bg-[#23272F] border border-[#353C46] rounded-lg p-3 flex flex-col gap-2">
                <div className="text-[11px] font-medium text-[#89A2CE]">
                  {analysis.sceneUnderstanding.sceneType}
                  <span className="text-[#656E7D] mx-1.5">·</span>
                  <span className="text-[#D5DAE2]">{analysis.sceneUnderstanding.lightingCondition}</span>
                </div>

                <div className="text-[11px] text-[#D5DAE2] leading-relaxed">
                  <span className="text-[#9DA5B4] me-1">{t('whatsHappeningLabel')}:</span>
                  {analysis.sceneUnderstanding.sceneStoryIntent}
                </div>

                <div className="text-[11px] text-[#9DA5B4] leading-relaxed">
                  <span className="text-[#C9AD7D] me-1">{t('likelyGoalLabel')}:</span>
                  {analysis.sceneUnderstanding.userGoalHypothesis}
                </div>

                {analysis.sceneUnderstanding.detectedSubjects.length > 0 && (
                  <div className="pt-2 border-t border-[#353C46] flex flex-col gap-1">
                    <span className="text-[10px] font-medium text-[#9DA5B4]">
                      {t('detectedSubjectsLabel')}
                    </span>
                    <div className="flex flex-col gap-1">
                      {analysis.sceneUnderstanding.detectedSubjects.map((sub, idx) => {
                        const isFocused = Boolean(sub.layerId && lens.focusTargetLayerId === sub.layerId);
                        return (
                          <button
                            key={`${sub.name}-${idx}`}
                            disabled={!sub.layerId}
                            onClick={() =>
                              sub.layerId &&
                              handleManualLensPatch(
                                { focusTargetLayerId: sub.layerId },
                                `Focus target: ${sub.name}`
                              )
                            }
                            className={`text-start px-2 py-1 rounded border text-[11px] flex items-center justify-between gap-2 transition-colors ${
                              isFocused
                                ? 'bg-[#4B6B9B]/22 border-[#89A2CE] text-[#E4E8EE]'
                                : 'bg-[#202329] border-[#353C46] text-[#D5DAE2] hover:border-[#4B6B9B]/60 disabled:opacity-80 disabled:cursor-default'
                            }`}
                          >
                            <span className="truncate">
                              {sub.name}
                              <span className="text-[#9DA5B4] ms-1.5">· {sub.actionOrState}</span>
                            </span>
                            <span className="text-[10px] font-mono text-[#9DA5B4] shrink-0">
                              {sub.distancePlane}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="bg-[#23272F] border border-[#353C46] rounded-lg p-3 text-[11px] text-[#9DA5B4]">
                {isAnalyzing ? t('analyzingSceneBtn') : t('smartLensSub')}
              </div>
            )}
          </section>

          {/* 2. Purpose-Driven Lens Modes */}
          <section className="flex flex-col gap-2 pb-3 border-b border-[#353C46]">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-[#E4E8EE] text-xs">{t('purposeModesTitle')}</h2>
              <button
                onClick={() => setShowAllModes((p) => !p)}
                className="text-[11px] text-[#89A2CE] hover:underline"
              >
                {showAllModes ? t('hideExtraModes') : t('showAllModes')}
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              {relevantModeIds.map((mId) => {
                const isAiRec = analysis?.recommendedMode.modeId === mId;
                const isSelected = (lens.mode || analysis?.recommendedMode.modeId) === mId;
                const secondary = analysis?.recommendedMode.secondaryModes.find((s) => s.modeId === mId);
                const reasonText = isAiRec
                  ? analysis?.recommendedMode.reason
                  : secondary?.whyRelevant;

                return (
                  <button
                    key={mId}
                    onClick={() => handleSelectMode(mId)}
                    className={`w-full text-start p-2.5 rounded-lg border transition-colors flex flex-col gap-1 ${
                      isSelected
                        ? 'bg-[#4B6B9B]/22 border-[#89A2CE] text-[#E4E8EE]'
                        : 'bg-[#23272F] border-[#353C46] text-[#D5DAE2] hover:bg-[#303640]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs">{modeLabel(mId)}</span>
                      {isAiRec && (
                        <span className="text-[10px] font-medium text-[#85AFA1]">
                          {t('recommendedBadge')}
                        </span>
                      )}
                    </div>
                    {reasonText && (
                      <p className="text-[11px] text-[#9DA5B4] leading-snug">{reasonText}</p>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* 3. Adaptive Optical Controls ("Why This Lens") */}
          <section className="flex flex-col gap-2.5 pb-3 border-b border-[#353C46]">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-[#E4E8EE] text-xs flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5 text-[#89A2CE]" />
                <span>{t('opticalWhyTitle')}</span>
              </h2>
              <button
                onClick={() => setShowAllControls((p) => !p)}
                className="text-[11px] text-[#89A2CE] hover:underline"
              >
                {showAllControls ? t('adaptiveControlsOnly') : t('showAllControls')}
              </button>
            </div>

            {analysis?.adaptiveUiConfig.surfacePriorityNote && !showAllControls && (
              <p className="text-[11px] text-[#9DA5B4] leading-snug">
                {analysis.adaptiveUiConfig.surfacePriorityNote}
              </p>
            )}

            {analysis && (
              <button
                onClick={handleApplyRecommendedSetup}
                className="w-full py-2 px-3 rounded-md bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {t('applySmartSetupBtn')} ({analysis.opticalRecommendations.focalLength}mm · f/
                  {analysis.opticalRecommendations.aperture.toFixed(1)})
                </span>
              </button>
            )}

            {/* Focal Length */}
            {essentialControls.includes('focalLength') && (
              <div className="bg-[#23272F] border border-[#353C46] rounded-lg p-2.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[#D5DAE2]">{t('focalLengthLabel')}</span>
                  <span className="font-mono tabular-nums text-[#89A2CE]">{lens.focalLength}mm</span>
                </div>
                <div className="grid grid-cols-6 gap-1" dir="ltr">
                  {FOCAL_OPTIONS.map((mm) => (
                    <button
                      key={mm}
                      onClick={() => handleManualLensPatch({ focalLength: mm }, `Focal ${mm}mm`)}
                      className={`py-1 rounded text-[11px] font-mono tabular-nums border transition-colors ${
                        lens.focalLength === mm
                          ? 'bg-[#4B6B9B] border-[#89A2CE] text-white font-semibold'
                          : 'bg-[#202329] border-[#353C46] text-[#9DA5B4] hover:text-[#E4E8EE]'
                      }`}
                    >
                      {mm}
                    </button>
                  ))}
                </div>
                {analysis?.opticalRecommendations.focalReason && (
                  <p className="text-[11px] text-[#9DA5B4] leading-snug">
                    {analysis.opticalRecommendations.focalReason}
                  </p>
                )}
              </div>
            )}

            {/* Aperture & DOF */}
            {(essentialControls.includes('aperture') || essentialControls.includes('depthOfField')) && (
              <div className="bg-[#23272F] border border-[#353C46] rounded-lg p-2.5 flex flex-col gap-2">
                {essentialControls.includes('aperture') && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#D5DAE2]">{t('apertureLabel')}</span>
                      <span className="font-mono tabular-nums text-[#89A2CE]" dir="ltr">
                        f/{lens.aperture.toFixed(1)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1.2}
                      max={16}
                      step={0.2}
                      value={lens.aperture}
                      onChange={(e) =>
                        handleManualLensPatch(
                          { aperture: parseFloat(e.target.value) },
                          `Aperture f/${e.target.value}`
                        )
                      }
                      className="w-full accent-[#4B6B9B] cursor-pointer"
                      dir="ltr"
                    />
                    {analysis?.opticalRecommendations.apertureReason && (
                      <p className="text-[11px] text-[#9DA5B4] leading-snug">
                        {analysis.opticalRecommendations.apertureReason}
                      </p>
                    )}
                  </div>
                )}

                {essentialControls.includes('depthOfField') && (
                  <div className="flex flex-col gap-1 pt-1 border-t border-[#353C46]">
                    <button
                      onClick={() =>
                        handleManualLensPatch(
                          { depthOfField: !lens.depthOfField },
                          `DOF ${!lens.depthOfField ? 'ON' : 'OFF'}`
                        )
                      }
                      className={`py-1.5 px-2.5 rounded border text-[11px] flex items-center justify-between transition-colors ${
                        lens.depthOfField
                          ? 'bg-[#4B6B9B]/20 border-[#89A2CE]/60 text-[#E4E8EE]'
                          : 'bg-[#202329] border-[#353C46] text-[#9DA5B4]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        <Focus className="w-3.5 h-3.5" />
                        <span>{t('depthOfFieldToggle')}</span>
                      </span>
                      <span className="font-mono text-[10px]">
                        {lens.depthOfField ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    {analysis?.opticalRecommendations.dofReason && (
                      <p className="text-[11px] text-[#9DA5B4] leading-snug">
                        {analysis.opticalRecommendations.dofReason}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Framing & Focus Target */}
            {(essentialControls.includes('framingRule') || essentialControls.includes('focusTarget')) && (
              <div className="bg-[#23272F] border border-[#353C46] rounded-lg p-2.5 flex flex-col gap-2">
                {essentialControls.includes('framingRule') && (
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-[#D5DAE2]">
                      {t('framingRuleLabel')}
                    </label>
                    <select
                      value={lens.framingRule || 'rule-of-thirds'}
                      onChange={(e) =>
                        handleManualLensPatch(
                          { framingRule: e.target.value as CameraSetup['framingRule'] },
                          `Framing ${e.target.value}`
                        )
                      }
                      className="bg-[#202329] border border-[#353C46] rounded px-2 py-1.5 text-[11px] text-[#D5DAE2] outline-none focus:border-[#89A2CE]"
                    >
                      {FRAMING_OPTIONS.map((rule) => (
                        <option key={rule} value={rule}>
                          {framingLabel(rule)}
                        </option>
                      ))}
                    </select>
                    {analysis?.opticalRecommendations.framingReason && (
                      <p className="text-[11px] text-[#9DA5B4] leading-snug">
                        {analysis.opticalRecommendations.framingReason}
                      </p>
                    )}
                  </div>
                )}

                {essentialControls.includes('focusTarget') && activeScene.layers.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-medium text-[#D5DAE2]">
                      {t('focusTargetLabel')}
                    </label>
                    <select
                      value={lens.focusTargetLayerId || ''}
                      onChange={(e) =>
                        handleManualLensPatch(
                          { focusTargetLayerId: e.target.value || null },
                          `Focus target layer`
                        )
                      }
                      className="bg-[#202329] border border-[#353C46] rounded px-2 py-1.5 text-[11px] text-[#D5DAE2] outline-none focus:border-[#89A2CE]"
                    >
                      <option value="">Auto (Hero / Character)</option>
                      {activeScene.layers.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {/* Shutter / ISO / Exposure / Perspective (shown adaptively when relevant!) */}
            {(essentialControls.includes('shutterSpeed') ||
              essentialControls.includes('iso') ||
              essentialControls.includes('exposureBias') ||
              essentialControls.includes('perspectiveCorrection')) && (
              <div className="bg-[#23272F] border border-[#353C46] rounded-lg p-2.5 flex flex-col gap-2">
                {essentialControls.includes('shutterSpeed') && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#D5DAE2]">{t('shutterSpeedLabel')}</span>
                      <span className="font-mono text-[#89A2CE]" dir="ltr">{activeShutter}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1" dir="ltr">
                      {['1/30s', '1/60s', '1/250s', '1/1000s'].map((ss) => (
                        <button
                          key={ss}
                          onClick={() => handleManualLensPatch({ shutterSpeed: ss }, `Shutter ${ss}`)}
                          className={`py-1 rounded text-[10px] font-mono border transition-colors ${
                            activeShutter === ss
                              ? 'bg-[#4B6B9B] border-[#89A2CE] text-white'
                              : 'bg-[#202329] border-[#353C46] text-[#9DA5B4] hover:text-[#E4E8EE]'
                          }`}
                        >
                          {ss}
                        </button>
                      ))}
                    </div>
                    {analysis?.opticalRecommendations.cameraSettings.shutterReason && (
                      <p className="text-[11px] text-[#9DA5B4] leading-snug">
                        {analysis.opticalRecommendations.cameraSettings.shutterReason}
                      </p>
                    )}
                  </div>
                )}

                {essentialControls.includes('iso') && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#D5DAE2]">{t('isoLabel')}</span>
                      <span className="font-mono text-[#89A2CE]" dir="ltr">ISO {activeIso}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1" dir="ltr">
                      {[100, 400, 1600, 3200].map((val) => (
                        <button
                          key={val}
                          onClick={() => handleManualLensPatch({ iso: val }, `ISO ${val}`)}
                          className={`py-1 rounded text-[10px] font-mono border transition-colors ${
                            activeIso === val
                              ? 'bg-[#4B6B9B] border-[#89A2CE] text-white'
                              : 'bg-[#202329] border-[#353C46] text-[#9DA5B4] hover:text-[#E4E8EE]'
                          }`}
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                    {analysis?.opticalRecommendations.cameraSettings.isoReason && (
                      <p className="text-[11px] text-[#9DA5B4] leading-snug">
                        {analysis.opticalRecommendations.cameraSettings.isoReason}
                      </p>
                    )}
                  </div>
                )}

                {essentialControls.includes('exposureBias') && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#D5DAE2]">{t('exposureBiasLabel')}</span>
                      <span className="font-mono text-[#D5DAE2]" dir="ltr">
                        {(lens.exposureBias ?? 0) >= 0 ? '+' : ''}
                        {(lens.exposureBias ?? 0).toFixed(1)} EV
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-2}
                      max={2}
                      step={0.5}
                      value={lens.exposureBias ?? 0}
                      onChange={(e) =>
                        handleManualLensPatch(
                          { exposureBias: parseFloat(e.target.value) },
                          `Exposure ${e.target.value} EV`
                        )
                      }
                      className="w-full accent-[#4B6B9B] cursor-pointer"
                      dir="ltr"
                    />
                  </div>
                )}

                {essentialControls.includes('perspectiveCorrection') && (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#D5DAE2]">{t('perspectiveCorrLabel')}</span>
                      <span className="font-mono text-[#D5DAE2]" dir="ltr">
                        {(lens.perspectiveCorrection ?? 0).toFixed(1)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={0.5}
                      value={lens.perspectiveCorrection ?? 0}
                      onChange={(e) =>
                        handleManualLensPatch(
                          { perspectiveCorrection: parseFloat(e.target.value) },
                          `Perspective ${e.target.value}°`
                        )
                      }
                      className="w-full accent-[#4B6B9B] cursor-pointer"
                      dir="ltr"
                    />
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4. Continuous Learning Memory */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-[#E4E8EE] text-xs flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 text-[#85AFA1]" />
                <span>{t('learningMemoryTitle')}</span>
              </h2>
              {learnedProfiles.length > 0 && (
                <button
                  onClick={handleResetLearning}
                  className="text-[11px] text-[#9DA5B4] hover:text-rose-300 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>{t('resetLearningBtn')}</span>
                </button>
              )}
            </div>

            {analysis?.learningApplied.personalized && analysis.learningApplied.summary && (
              <p className="text-[11px] text-[#85AFA1] leading-snug">
                {analysis.learningApplied.summary}
              </p>
            )}

            {learnedProfiles.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {learnedProfiles.slice(0, 4).map((prof) => (
                  <div
                    key={prof.sceneType}
                    className="bg-[#23272F] border border-[#353C46] rounded-md px-2.5 py-2 flex items-center justify-between text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#D5DAE2] truncate">{prof.sceneType}</div>
                      <div className="text-[10px] text-[#9DA5B4] font-mono">
                        {modeLabel(prof.preferredMode)} · {prof.preferredFocalLength}mm · f/
                        {prof.preferredAperture.toFixed(1)}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-[#89A2CE] shrink-0">
                      {prof.interactionCount}×
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[#9DA5B4] leading-snug">{t('learningEmptyMsg')}</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};

function renderSmartLensLayer(layer: Layer, currentFrame: number) {
  switch (layer.type) {
    case 'text':
      return (
        <div
          style={{
            color: layer.fill || '#ffffff',
            fontSize: `${layer.fontSize || 36}px`,
            fontFamily: layer.fontFamily || 'inherit',
            fontWeight: layer.fontWeight || 'bold',
            whiteSpace: 'nowrap',
          }}
        >
          {layer.text || 'TITLE'}
        </div>
      );
    case 'shape': {
      const w = layer.width || 120;
      const h = layer.height || 120;
      return (
        <div
          style={{
            width: `${w}px`,
            height: `${h}px`,
            backgroundColor: layer.fill || '#4B6B9B',
            border: layer.strokeWidth ? `${layer.strokeWidth}px solid ${layer.stroke}` : undefined,
            borderRadius: layer.shapeSubtype === 'circle' ? '9999px' : `${layer.borderRadius || 6}px`,
          }}
        />
      );
    }
    case 'character': {
      if (layer.imageSrc) {
        return (
          <img
            src={layer.imageSrc}
            alt={layer.name}
            style={{
              width: `${layer.width || 160}px`,
              height: `${layer.height || 220}px`,
              objectFit: 'contain',
              borderRadius: '10px',
            }}
          />
        );
      }
      return (
        <div className="relative w-40 h-64">
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-14 bg-gradient-to-b from-zinc-800 to-zinc-900 rounded-2xl border border-[#89A2CE] shadow-md flex items-center justify-center">
            <div className="w-9 h-3.5 bg-cyan-400 rounded-sm shadow-[0_0_8px_#06b6d4]" />
          </div>
          <div className="absolute top-16 left-1/2 -translate-x-1/2 w-20 h-24 bg-gradient-to-b from-zinc-900 to-zinc-950 rounded-xl border border-zinc-700 shadow-xl flex items-center justify-center">
            <div className="w-6 h-6 rounded-full bg-[#4B6B9B] border border-[#89A2CE]" />
          </div>
          <div className="absolute top-40 left-8 w-6 h-20 bg-zinc-800 rounded-full border border-zinc-700" />
          <div className="absolute top-40 right-8 w-6 h-20 bg-zinc-800 rounded-full border border-zinc-700" />
        </div>
      );
    }
    case 'raster':
      return layer.imageSrc ? (
        <img
          src={layer.imageSrc}
          alt={layer.name}
          style={{ width: `${layer.width || 320}px`, height: `${layer.height || 180}px`, objectFit: 'contain' }}
        />
      ) : null;
    case 'vector':
      if (layer.id === 'layer-ground-grid') {
        return (
          <svg width="960" height="200" viewBox="0 0 960 200">
            {Array.from({ length: 17 }).map((_, i) => (
              <line key={i} x1="480" y1="10" x2={i * 60} y2="200" stroke="#8b5cf6" strokeOpacity="0.45" strokeWidth="1.2" />
            ))}
            {[30, 65, 110, 165].map((y, idx) => (
              <line key={idx} x1="0" y1={y} x2="960" y2={y} stroke="#6366f1" strokeOpacity="0.35" />
            ))}
          </svg>
        );
      }
      if (layer.id === 'layer-bg-city') {
        return (
          <svg width="1200" height="260" viewBox="0 0 1200 260">
            <path
              d="M0,260 L0,180 L40,180 L40,120 L80,120 L80,210 L140,210 L140,80 L200,80 L200,240 L280,240 L280,140 L340,140 L340,50 L400,50 L400,220 L480,220 L480,110 L560,110 L560,240 L640,240 L640,90 L700,90 L700,40 L740,40 L740,200 L820,200 L820,130 L900,130 L900,250 L980,250 L980,70 L1060,70 L1060,190 L1120,190 L1120,100 L1200,100 L1200,260 Z"
              fill="#181926"
            />
          </svg>
        );
      }
      if (layer.vectorShapes && layer.vectorShapes.length > 0) {
        const vw = layer.width || 960;
        const vh = layer.height || 540;
        return (
          <svg width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`}>
            {layer.vectorShapes.map((s, i) => (
              <path key={i} d={s.d} fill={s.fill} opacity={s.opacity} />
            ))}
          </svg>
        );
      }
      return null;
    default:
      return null;
  }
}
