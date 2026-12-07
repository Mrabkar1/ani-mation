import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  User,
  Film,
  Camera,
  Wand2,
  Send,
  Loader2,
  CheckCircle2,
  Volume2,
  Image as ImageIcon,
  AlertTriangle,
  Sliders,
  Check,
} from 'lucide-react';
import { Layer, Project, Scene, SceneAtmosphere, SceneLens, Shot } from '../../types/animation';
import { AiApplyResult, describeSkipped } from '../../engine/aiCommands';
import { errorMessage, postJson } from '../../lib/api';
import { buildAiContext } from '../../lib/aiContext';
import { useI18n } from '../../i18n/LanguageContext';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  composeIntelligentMotion,
  detectLayerRole,
  MotionIntent,
  SemanticRole,
  TimingFeel,
} from '../../motion/intelligentComposer';
import { useMotionSystem } from '../../motion/MotionSystemContext';

interface AiProductionPageProps {
  project: Project;
  activeScene: Scene;
  activeLayer: Layer | null;
  currentFrame: number;
  onExecuteCommands: (commands: any[], summary: string) => AiApplyResult;
  onImportStoryboardShots: (shots: Shot[]) => void;
  onAddGeneratedLayer: (layer: Layer) => void;
  onApplyLipSyncKeyframes: (phonemeKeyframes: { frame: number; phoneme: any }[]) => string;
  onUpdateScene: (sceneId: string, updates: Partial<Scene>) => void;
  onAddScene: (name?: string) => void;
}

type AiTab = 'agent' | 'prompt' | 'motion' | 'lipsync' | 'storyboard' | 'background' | 'camera';

export const AiProductionPage: React.FC<AiProductionPageProps> = ({
  project,
  activeScene,
  activeLayer,
  currentFrame,
  onExecuteCommands,
  onImportStoryboardShots,
  onAddGeneratedLayer,
  onApplyLipSyncKeyframes,
  onUpdateScene,
  onAddScene,
}) => {
  const { lang, t } = useI18n();
  const { config: motionConfig } = useMotionSystem();
  const [activeTab, setActiveTab] = useState<AiTab>('agent');

  // Shared feedback
  const [feedback, setFeedback] = useState<string | null>(null);
  const [hubError, setHubError] = useState<string | null>(null);

  // 1. Agent state
  const [prompt, setPrompt] = useState('');
  const [isAgentLoading, setIsAgentLoading] = useState(false);

  // 2. Prompt Engineering & Look Compiler state
  const [rawPrompt, setRawPrompt] = useState('');
  const [directorStyle, setDirectorStyle] = useState(
    activeScene.directorStyle || 'Ridley Scott (Blade Runner Cyberpunk)'
  );
  const [isCompilingPrompt, setIsCompilingPrompt] = useState(false);
  const [engineeredPrompt, setEngineeredPrompt] = useState<string | null>(null);
  const [compiled, setCompiled] = useState<{
    atmosphere: SceneAtmosphere;
    focalLength?: number;
    aperture?: number;
  } | null>(null);

  // 3. Motion Cycle + Intelligent Composer state
  const [motionSubMode, setMotionSubMode] = useState<'intelligent' | 'cycles'>('intelligent');
  const [composerRole, setComposerRole] = useState<SemanticRole>('auto');
  const [composerIntent, setComposerIntent] = useState<MotionIntent>('natural-entrance');
  const [composerTiming, setComposerTiming] = useState<TimingFeel>('editorial');
  const [motionType, setMotionType] = useState<'walk' | 'run' | 'jump' | 'combat'>('walk');
  const [motionDuration, setMotionDuration] = useState(48);
  const [motionBounceIntensity, setMotionBounceIntensity] = useState(25);

  // 4. Lip-Sync state
  const [dialogueText, setDialogueText] = useState(() => t('defaultDialogueText'));
  const [isLipSyncLoading, setIsLipSyncLoading] = useState(false);
  const [generatedPhonemes, setGeneratedPhonemes] = useState<
    { frame: number; phoneme: string }[] | null
  >(null);
  const [lipSyncMethod, setLipSyncMethod] = useState<string | null>(null);

  // 5. Storyboard state
  const [storyPremise, setStoryPremise] = useState(() => t('defaultStoryPremise'));
  const [isStoryLoading, setIsStoryLoading] = useState(false);
  const [storyResult, setStoryResult] = useState<Shot[] | null>(null);

  // 6. Background state
  const [bgPrompt, setBgPrompt] = useState(() => t('defaultBgPrompt'));
  const [isBgLoading, setIsBgLoading] = useState(false);

  // 7. Camera choreography state
  const [cameraPreset, setCameraPreset] = useState<'dolly' | 'shake'>('dolly');

  useEffect(() => {
    setDialogueText((prev) =>
      prev === TRANSLATIONS.en.defaultDialogueText || prev === TRANSLATIONS.fa.defaultDialogueText
        ? t('defaultDialogueText')
        : prev
    );
    setStoryPremise((prev) =>
      prev === TRANSLATIONS.en.defaultStoryPremise || prev === TRANSLATIONS.fa.defaultStoryPremise
        ? t('defaultStoryPremise')
        : prev
    );
    setBgPrompt((prev) =>
      prev === TRANSLATIONS.en.defaultBgPrompt || prev === TRANSLATIONS.fa.defaultBgPrompt
        ? t('defaultBgPrompt')
        : prev
    );
  }, [lang, t]);

  const resultText = (r: AiApplyResult, what: string) => {
    const skipped = describeSkipped(r.skipped);
    if (r.applied === 0) return t('nothingAppliedDot', { skipped }).trim();
    return t('changesAppliedText', {
      what,
      count: r.applied,
      skipped: skipped ? ' ' + skipped : '',
    });
  };

  // Handlers
  const handleAgentSubmit = async (textToRun: string) => {
    const q = textToRun || prompt;
    if (!q.trim() || isAgentLoading) return;
    setIsAgentLoading(true);
    setFeedback(null);
    setHubError(null);
    try {
      const data = await postJson('/api/ai/agent', {
        prompt: q,
        activeLayerId: activeLayer?.id || null,
        currentFrame,
        projectContext: buildAiContext(project, activeScene),
        language: lang,
      });
      const result = onExecuteCommands(
        data.commands || [],
        data.summary || t('defaultAiActionSummary')
      );
      const rejected = data.droppedCommands
        ? t('rejectedCommandsText', { count: data.droppedCommands })
        : '';
      setFeedback(
        `${data.summary} — ${resultText(result, t('tabAgent'))}${rejected}${
          data.explanation ? ' ' + data.explanation : ''
        }`
      );
      if (result.applied > 0) setPrompt('');
    } catch (err) {
      setHubError(t('aiAgentFailed', { msg: errorMessage(err) }));
    } finally {
      setIsAgentLoading(false);
    }
  };

  const directorStyles = [
    {
      name: 'Ridley Scott (Blade Runner Cyberpunk)',
      desc: t('directorStyleRidleyDesc'),
      lighting: 'neon-cyberpunk' as const,
      color: '#06b6d4',
      lens: 35 as const,
    },
    {
      name: 'Denis Villeneuve (Dune / Blade Runner 2049)',
      desc: t('directorStyleDenisDesc'),
      lighting: 'noir-contrast' as const,
      color: '#d97706',
      lens: 24 as const,
    },
    {
      name: 'Christopher Nolan (Inception / Interstellar)',
      desc: t('directorStyleNolanDesc'),
      lighting: 'daylight-highkey' as const,
      color: '#3b82f6',
      lens: 50 as const,
    },
    {
      name: 'David Fincher (Se7en / Fight Club)',
      desc: t('directorStyleFincherDesc'),
      lighting: 'noir-contrast' as const,
      color: '#84cc16',
      lens: 35 as const,
    },
    {
      name: 'Studio Ghibli (Spirited Away / Mononoke)',
      desc: t('directorStyleGhibliDesc'),
      lighting: 'golden-hour' as const,
      color: '#f59e0b',
      lens: 50 as const,
    },
  ];

  const promptGrammarChips = [
    t('chipVolumetricLight'),
    t('chipChiaroscuro'),
    t('chipAnamorphicStreak'),
    t('chipVertigoDolly'),
    t('chipDutchAngle'),
    t('chipRainReflections'),
    t('chipCyberBeacon'),
    t('chipTickingRhythm'),
    t('chipMacroDof'),
  ];

  const handleCompilePrompt = async () => {
    if (!rawPrompt.trim()) return;
    setIsCompilingPrompt(true);
    setFeedback(null);
    setHubError(null);
    try {
      const data = await postJson('/api/ai/decoupage', {
        scriptPrompt: rawPrompt,
        directorStyle,
        fps: project.fps,
        language: lang,
      });
      const shots: Shot[] = data.shots || [];
      const first = shots[0]?.cameraSetup;
      const atm = data.atmosphere as SceneAtmosphere;
      const lines = [
        `${directorStyle}`,
        `Scene: ${data.sceneTitle}`,
        `Concept: "${rawPrompt}"`,
        `Vision: ${data.directorVision}`,
        `Atmosphere: ${atm.lighting}, fog ${Math.round(atm.fogDensity * 100)}%, vignette ${Math.round(atm.vignette * 100)}%` +
          (first ? `, lens ${first.focalLength}mm f/${first.aperture}` : ''),
        ...shots.map(
          (s, i) => `  ${i + 1}. ${s.shotType} — ${s.title} (${s.duration}f, ${s.cameraMove})`
        ),
      ];
      setEngineeredPrompt(lines.join('\n'));
      setCompiled({ atmosphere: atm, focalLength: first?.focalLength, aperture: first?.aperture });
    } catch (err) {
      setEngineeredPrompt(null);
      setCompiled(null);
      setHubError(t('couldNotCompileDirection', { msg: errorMessage(err) }));
    } finally {
      setIsCompilingPrompt(false);
    }
  };

  const handleApplyEngineeredScene = () => {
    const matchedStyle = directorStyles.find((s) => s.name === directorStyle);
    onUpdateScene(activeScene.id, {
      directorStyle,
      directorialNotes: engineeredPrompt || rawPrompt,
      atmosphere: compiled?.atmosphere || {
        lighting: matchedStyle?.lighting || 'neon-cyberpunk',
        ambientColor: matchedStyle?.color || '#8b5cf6',
        fogDensity: 0.45,
        vignette: 0.45,
      },
      lens: {
        focalLength:
          ([24, 35, 50, 85] as const).find((f) => f === compiled?.focalLength) ||
          matchedStyle?.lens ||
          35,
        aperture: compiled?.aperture || 2.0,
        depthOfField: true,
      },
    });
    setFeedback(t('directedSceneFeedback', { name: activeScene.name, style: directorStyle }));
  };

  const handleGenerateCharacterMotion = () => {
    if (!activeLayer) return;
    const commands: any[] = [];
    const baseFrame = currentFrame;

    if (motionType === 'walk' || motionType === 'run') {
      const step = motionType === 'run' ? 8 : 12;
      for (let f = 0; f <= motionDuration; f += step) {
        const isUp = (f / step) % 2 === 1;
        commands.push({
          type: 'ADD_KEYFRAME',
          payload: {
            layerId: activeLayer.id,
            property: 'y',
            frame: baseFrame + f,
            value: activeLayer.transform.y + (isUp ? -motionBounceIntensity : 0),
            interpolation: 'easeInOut',
          },
        });
        commands.push({
          type: 'ADD_KEYFRAME',
          payload: {
            layerId: activeLayer.id,
            property: 'x',
            frame: baseFrame + f,
            value: activeLayer.transform.x + f * (motionType === 'run' ? 8 : 5),
            interpolation: 'linear',
          },
        });
      }
    } else if (motionType === 'jump') {
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame, value: activeLayer.transform.y, interpolation: 'easeIn' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame + 24, value: activeLayer.transform.y - 120, interpolation: 'easeInOut' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame + 40, value: activeLayer.transform.y, interpolation: 'easeOut' },
      });
    } else if (motionType === 'combat') {
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'rotation', frame: baseFrame, value: -15, interpolation: 'easeInOut' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'rotation', frame: baseFrame + 12, value: 25, interpolation: 'easeOut' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'rotation', frame: baseFrame + 28, value: 0, interpolation: 'easeInOut' },
      });
    }

    setHubError(null);
    const result = onExecuteCommands(
      commands,
      `Generated ${motionType.toUpperCase()} Sequence (${motionDuration}f)`
    );
    setFeedback(resultText(result, `${motionType} (${activeLayer.name})`));
  };

  const handleComposeIntelligentMotion = () => {
    if (!activeLayer) return;
    setHubError(null);
    const composed = composeIntelligentMotion({
      layer: activeLayer,
      scene: activeScene,
      fps: project.fps,
      totalFrames: project.totalFrames,
      startFrame: currentFrame,
      role: composerRole,
      intent: composerIntent,
      timingFeel: composerTiming,
      intensity: motionConfig.intensity,
    });
    const result = onExecuteCommands(
      composed.commands,
      lang === 'fa' ? composed.summaryFa : composed.summaryEn
    );
    const rationale = lang === 'fa' ? composed.rationaleFa : composed.rationaleEn;
    setFeedback(`${resultText(result, activeLayer.name)} — ${rationale}`);
  };

  const handleGenerateLipSync = async () => {
    if (!dialogueText.trim()) return;
    setIsLipSyncLoading(true);
    setHubError(null);
    setGeneratedPhonemes(null);
    try {
      const data = await postJson('/api/ai/lip-sync', {
        text: dialogueText,
        fps: project.fps,
        startFrame: currentFrame,
      });
      setGeneratedPhonemes(data.phonemeKeyframes || []);
      setLipSyncMethod(
        data.method === 'model'
          ? t('methodAiModel', { provider: data.provider, model: data.model })
          : t('methodRuleBased')
      );
    } catch (err) {
      setHubError(t('lipSyncFailed', { msg: errorMessage(err) }));
    } finally {
      setIsLipSyncLoading(false);
    }
  };

  const handleGenerateStoryboard = async () => {
    setIsStoryLoading(true);
    setHubError(null);
    try {
      const data = await postJson('/api/ai/decoupage', {
        scriptPrompt: storyPremise,
        fps: project.fps,
        language: lang,
      });
      setStoryResult(data.shots as Shot[]);
    } catch (err) {
      setHubError(t('storyGenFailed', { msg: errorMessage(err) }));
    } finally {
      setIsStoryLoading(false);
    }
  };

  const handleGenerateBackground = async () => {
    setIsBgLoading(true);
    setHubError(null);
    try {
      const data = await postJson('/api/ai/background', {
        prompt: bgPrompt,
        language: lang,
      });
      const newBgLayer: Layer = {
        id: `layer-bg-${Date.now()}`,
        name: data.layerName || 'AI Background: ' + bgPrompt,
        type: 'vector',
        visible: true,
        locked: false,
        solo: false,
        opacity: 0.9,
        blendMode: 'normal',
        parentId: null,
        colorTag: '#6366f1',
        width: data.width || 960,
        height: data.height || 540,
        vectorShapes: data.shapes,
        gradientStops: data.gradient,
        transform: {
          x: project.width / 2,
          y: project.height / 2,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 0.9,
        },
        effects: [],
        keyframes: {
          x: [
            { id: `bg-k1-${Date.now()}`, frame: 0, value: project.width / 2, interpolation: 'linear' },
            { id: `bg-k2-${Date.now()}`, frame: project.totalFrames, value: project.width / 2 - 40, interpolation: 'linear' },
          ],
        },
      };
      onAddGeneratedLayer(newBgLayer);
      setFeedback(t('addedBgFeedback', { name: newBgLayer.name, count: data.shapes.length }));
    } catch (err) {
      setHubError(t('bgGenFailed', { msg: errorMessage(err) }));
    } finally {
      setIsBgLoading(false);
    }
  };

  const handleApplyCameraChoreography = () => {
    setHubError(null);
    if (!activeLayer) {
      setHubError(t('selectLayerForCamErr'));
      return;
    }
    const commands: any[] = [];
    const base = currentFrame;
    const sx = activeLayer.transform.scaleX;
    const sy = activeLayer.transform.scaleY;
    const r0 = activeLayer.transform.rotation;

    if (cameraPreset === 'dolly') {
      commands.push({
        type: 'SET_TRANSFORM',
        payload: { layerId: activeLayer.id, frame: base, scaleX: sx, scaleY: sy, rotation: r0, interpolation: 'easeInOut' },
      });
      commands.push({
        type: 'SET_TRANSFORM',
        payload: { layerId: activeLayer.id, frame: base + 36, scaleX: sx * 1.5, scaleY: sy * 1.5, rotation: r0 + 2, interpolation: 'easeInOut' },
      });
    } else {
      commands.push({
        type: 'APPLY_PRESET',
        payload: { layerId: activeLayer.id, presetName: 'cameraShake', startFrame: base },
      });
    }
    const result = onExecuteCommands(
      commands,
      t('appliedCamChoresSummary', { preset: cameraPreset.toUpperCase() })
    );
    setFeedback(resultText(result, t('camMoveTarget', { preset: cameraPreset, name: activeLayer.name })));
  };

  const tabs: { id: AiTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'agent', label: t('aiTabAgent'), icon: Wand2 },
    { id: 'prompt', label: t('aiTabPrompt'), icon: Sliders },
    { id: 'motion', label: t('aiTabMotion'), icon: User },
    { id: 'lipsync', label: t('aiTabLipsync'), icon: Volume2 },
    { id: 'storyboard', label: t('aiTabStoryboard'), icon: Film },
    { id: 'background', label: t('aiTabBackground'), icon: ImageIcon },
    { id: 'camera', label: t('aiTabCamera'), icon: Camera },
  ];

  return (
    <div className="flex-1 bg-[#090a0f] overflow-y-auto text-zinc-200 select-none">
      <div className="max-w-6xl mx-auto px-6 py-7 flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1f2230] pb-5">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-violet-400" />
              <span>{t('pageAiStudioTitle')}</span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1">{t('pageAiStudioDesc')}</p>
          </div>
          <div className="text-xs text-zinc-400 font-mono-numbers flex items-center gap-2">
            <span>{t('activeTargetLayer')}</span>
            <span className="text-violet-300 font-semibold">
              {activeLayer ? activeLayer.name : t('projectGlobal')}
            </span>
            <span aria-hidden="true">·</span>
            <span dir="ltr">F{currentFrame}</span>
          </div>
        </div>

        {/* Sub-Navigation & Content Split */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-start">
          {/* Sub-module Selector */}
          <nav className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-2 flex flex-col gap-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3 py-2 rounded-lg flex items-center gap-2.5 text-xs font-medium text-start transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-violet-600/20 border border-violet-500/40 text-white font-semibold'
                      : 'border border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-[#141722]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-violet-400' : 'text-zinc-500'}`} />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Module Canvas */}
          <section className="lg:col-span-3 bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-5">
            {feedback && (
              <div className="p-3 rounded-lg bg-violet-950/35 border border-violet-500/40 flex items-start gap-2 text-violet-200 text-xs">
                <CheckCircle2 className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{feedback}</span>
              </div>
            )}
            {hubError && (
              <div role="alert" className="p-3 rounded-lg bg-red-950/35 border border-red-500/40 flex items-start gap-2 text-red-200 text-xs">
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{hubError}</span>
              </div>
            )}

            {/* 1. AI DIRECTOR AGENT */}
            {activeTab === 'agent' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('agentHeading')}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{t('agentDesc')}</p>
                </div>
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder={t('agentPlaceholder')}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-lg p-3 outline-none text-zinc-100 text-xs leading-relaxed focus:border-violet-500"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[11px] text-zinc-500">{t('supportsBilingual')}</span>
                  <button
                    onClick={() => handleAgentSubmit(prompt)}
                    disabled={!prompt.trim() || isAgentLoading}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
                  >
                    {isAgentLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    <span>{t('executeActionBtn')}</span>
                  </button>
                </div>
                <div className="border-t border-[#1f2230] pt-4">
                  <span className="text-xs font-medium text-zinc-400 block mb-2.5">
                    {t('oneClickRecipes')}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[t('recipe1'), t('recipe2'), t('recipe3'), t('recipe4')].map((recipe, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          setPrompt(recipe);
                          handleAgentSubmit(recipe);
                        }}
                        className="p-2.5 bg-[#090a0f] border border-[#1f2230] hover:border-violet-500/50 rounded-lg text-start text-xs text-zinc-300 hover:text-white transition-colors"
                      >
                        {recipe}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 2. PROMPT ENGINEERING & LOOK COMPILER */}
            {activeTab === 'prompt' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('promptEngStudioTitle')}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{t('promptEngStudioDesc')}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {directorStyles.map((style) => (
                    <button
                      key={style.name}
                      onClick={() => setDirectorStyle(style.name)}
                      className={`p-3 rounded-lg border text-start flex flex-col gap-1 transition-colors ${
                        directorStyle === style.name
                          ? 'bg-violet-600/20 border-violet-500/70 text-white'
                          : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:bg-[#141722]'
                      }`}
                    >
                      <span className="font-semibold text-xs text-zinc-100">{style.name.split('(')[0]}</span>
                      <span className="text-[11px] text-zinc-500 line-clamp-2">{style.desc}</span>
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  value={rawPrompt}
                  onChange={(e) => setRawPrompt(e.target.value)}
                  placeholder={t('directorConceptPlaceholder')}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-lg p-3 outline-none text-zinc-100 text-xs focus:border-violet-500"
                />
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-zinc-500">{t('cinematicChips')}</span>
                  {promptGrammarChips.map((chip, idx) => (
                    <button
                      key={idx}
                      onClick={() => setRawPrompt((prev) => (prev ? `${prev}, ${chip}` : chip))}
                      className="px-2 py-1 rounded-md bg-[#13151e] hover:bg-[#1b1e2c] border border-[#1f2230] text-zinc-300 text-[11px] transition-colors"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    onClick={handleCompilePrompt}
                    disabled={!rawPrompt.trim() || isCompilingPrompt}
                    className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-40 whitespace-nowrap"
                  >
                    {isCompilingPrompt ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                    <span>{t('engineerPromptBtn')}</span>
                  </button>
                </div>
                {engineeredPrompt && (
                  <div className="bg-[#090a0f] border border-[#1f2230] rounded-lg p-4 flex flex-col gap-3">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-300">
                      <Check className="w-4 h-4" />
                      <span>{t('engineeredSpecTitle')}</span>
                    </div>
                    <pre dir="auto" className="font-mono text-[11px] text-zinc-300 whitespace-pre-wrap leading-relaxed">
                      {engineeredPrompt}
                    </pre>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => {
                          const name = t('defaultSceneSeq', {
                            num: project.scenes.length + 1,
                            title: rawPrompt.slice(0, 24) || 'Director Sequence',
                          });
                          onAddScene(name);
                          setFeedback(t('createdSceneFeedback', { name }));
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#161925] hover:bg-[#1f2334] border border-[#1f2230] text-xs font-medium text-zinc-200"
                      >
                        {t('createNewSceneBtn')}
                      </button>
                      <button
                        onClick={handleApplyEngineeredScene}
                        className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                      >
                        {t('applyActiveSceneBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. INTELLIGENT MOTION COMPOSER & CHARACTER MOTION CYCLES */}
            {activeTab === 'motion' && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-white">{t('motionHeading')}</h2>
                    <p className="text-xs text-zinc-400 mt-1">{t('motionDesc')}</p>
                  </div>
                  <div className="flex items-center bg-[#090a0f] p-1 rounded-lg border border-[#1f2230]">
                    <button
                      onClick={() => setMotionSubMode('intelligent')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                        motionSubMode === 'intelligent'
                          ? 'bg-violet-600 text-white font-semibold'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {t('aiComposerModeIntelligent')}
                    </button>
                    <button
                      onClick={() => setMotionSubMode('cycles')}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                        motionSubMode === 'cycles'
                          ? 'bg-violet-600 text-white font-semibold'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {t('aiComposerModeCycles')}
                    </button>
                  </div>
                </div>

                {motionSubMode === 'intelligent' ? (
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#090a0f] p-4 rounded-lg border border-[#1f2230]">
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1.5">
                          {t('aiComposerRoleLabel')}
                        </label>
                        <select
                          value={composerRole}
                          onChange={(e) => setComposerRole(e.target.value as SemanticRole)}
                          className="w-full bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
                        >
                          <option value="auto">
                            {t('aiComposerRoleAuto')}
                            {activeLayer ? ` (${detectLayerRole(activeLayer)})` : ''}
                          </option>
                          <option value="hero">{t('aiComposerRoleHero')}</option>
                          <option value="typography">{t('aiComposerRoleTypography')}</option>
                          <option value="parallax-backdrop">{t('aiComposerRoleBackdrop')}</option>
                          <option value="kinetic-accent">{t('aiComposerRoleAccent')}</option>
                          <option value="camera-rig">{t('aiComposerRoleCamera')}</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1.5">
                          {t('aiComposerIntentLabel')}
                        </label>
                        <select
                          value={composerIntent}
                          onChange={(e) => setComposerIntent(e.target.value as MotionIntent)}
                          className="w-full bg-[#13151e] border border-[#1f2230] rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
                        >
                          <option value="natural-entrance">{t('aiComposerIntentEntrance')}</option>
                          <option value="cinematic-reveal">{t('aiComposerIntentReveal')}</option>
                          <option value="organic-float">{t('aiComposerIntentFloat')}</option>
                          <option value="impact-settle">{t('aiComposerIntentImpact')}</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1.5">
                        {t('aiComposerTimingLabel')}
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'editorial', label: t('motionEaseEditorial') },
                            { id: 'crisp-micro', label: t('motionEaseSnappy') },
                            { id: 'weighty-cinema', label: t('motionEaseCinematic') },
                          ] as { id: TimingFeel; label: string }[]
                        ).map((tf) => (
                          <button
                            key={tf.id}
                            onClick={() => setComposerTiming(tf.id)}
                            className={`py-2 px-3 rounded-lg border text-xs font-medium transition-colors ${
                              composerTiming === tf.id
                                ? 'bg-violet-600/20 border-violet-500/70 text-white'
                                : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:text-zinc-100'
                            }`}
                          >
                            {tf.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      onClick={handleComposeIntelligentMotion}
                      disabled={!activeLayer}
                      className="py-2.5 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{t('aiComposerGenerateBtn')}</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {[
                        { id: 'walk', label: t('motionWalkLabel'), desc: t('motionWalkDesc') },
                        { id: 'run', label: t('motionRunLabel'), desc: t('motionRunDesc') },
                        { id: 'jump', label: t('motionJumpLabel'), desc: t('motionJumpDesc') },
                        { id: 'combat', label: t('motionCombatLabel'), desc: t('motionCombatDesc') },
                      ].map((m) => (
                        <button
                          key={m.id}
                          onClick={() => setMotionType(m.id as any)}
                          className={`p-3 rounded-lg border text-start flex flex-col gap-1 transition-colors ${
                            motionType === m.id
                              ? 'bg-violet-600/20 border-violet-500/70 text-white'
                              : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:bg-[#141722]'
                          }`}
                        >
                          <span className="font-semibold text-zinc-100 text-xs">{m.label}</span>
                          <span className="text-[11px] text-zinc-500">{m.desc}</span>
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#090a0f] p-3.5 rounded-lg border border-[#1f2230]">
                      <div>
                        <label className="text-zinc-400 text-xs block mb-1">
                          {t('cycleDurationLabel', {
                            frames: motionDuration,
                            secs: (motionDuration / Math.max(1, project.fps)).toFixed(1),
                          })}
                        </label>
                        <input
                          type="range"
                          min="24"
                          max="96"
                          step="12"
                          value={motionDuration}
                          onChange={(e) => setMotionDuration(Number(e.target.value))}
                          className="w-full accent-violet-600 cursor-pointer"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="text-zinc-400 text-xs block mb-1">
                          {t('pelvisBounceLabel', { px: motionBounceIntensity })}
                        </label>
                        <input
                          type="range"
                          min="5"
                          max="50"
                          value={motionBounceIntensity}
                          onChange={(e) => setMotionBounceIntensity(Number(e.target.value))}
                          className="w-full accent-violet-600 cursor-pointer"
                          dir="ltr"
                        />
                      </div>
                    </div>
                    <button
                      onClick={handleGenerateCharacterMotion}
                      disabled={!activeLayer}
                      className="py-2.5 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
                    >
                      <User className="w-4 h-4" />
                      <span>{t('generateKeyframesBtn')}</span>
                    </button>
                  </>
                )}
              </div>
            )}

            {/* 4. SPEECH & AUTO LIP-SYNC */}
            {activeTab === 'lipsync' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('lipsyncHeading')}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{t('lipsyncDesc')}</p>
                </div>
                <input
                  type="text"
                  value={dialogueText}
                  onChange={(e) => setDialogueText(e.target.value)}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-lg p-2.5 outline-none text-zinc-100 text-xs focus:border-violet-500"
                />
                <button
                  onClick={handleGenerateLipSync}
                  disabled={!dialogueText.trim() || isLipSyncLoading}
                  className="self-end px-4 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-zinc-950 text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  {isLipSyncLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                  <span>{t('analyzePhonemesBtn')}</span>
                </button>

                {generatedPhonemes && (
                  <div className="bg-[#090a0f] p-3.5 rounded-lg border border-[#1f2230] flex flex-col gap-2.5">
                    <span className="font-semibold text-zinc-200 text-xs">
                      {t('phonemeSeqLabel', { count: generatedPhonemes.length })}
                    </span>
                    {lipSyncMethod && (
                      <span className="text-[11px] text-zinc-500">{t('methodPrefix', { method: lipSyncMethod })}</span>
                    )}
                    <div className="flex items-center gap-1.5 overflow-x-auto py-1" dir="ltr">
                      {generatedPhonemes.map((ph, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col items-center px-2 py-1.5 bg-[#13151e] border border-[#1f2230] rounded shrink-0"
                        >
                          <span className="text-cyan-400 font-bold font-mono text-xs">{ph.phoneme}</span>
                          <span className="text-[10px] text-zinc-500 font-mono-numbers">F{ph.frame}</span>
                        </div>
                      ))}
                    </div>
                    <button
                      onClick={() => setFeedback(onApplyLipSyncKeyframes(generatedPhonemes as any))}
                      className="py-2 px-4 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-zinc-950 text-xs font-semibold"
                    >
                      {t('applyLipsyncBtn')}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 5. STORYBOARD GENERATOR */}
            {activeTab === 'storyboard' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('storyboardGenHeading')}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{t('storyboardGenDesc')}</p>
                </div>
                <textarea
                  rows={3}
                  value={storyPremise}
                  onChange={(e) => setStoryPremise(e.target.value)}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-lg p-3 outline-none text-zinc-100 text-xs focus:border-violet-500"
                />
                <button
                  onClick={handleGenerateStoryboard}
                  disabled={isStoryLoading}
                  className="self-end px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  {isStoryLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
                  <span>{t('generateShotsBtn')}</span>
                </button>

                {storyResult && (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-200 text-xs">{t('generatedShotsLabel')}</span>
                      <button
                        onClick={() => onImportStoryboardShots(storyResult)}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg"
                      >
                        {t('importStoryboardBtn')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {storyResult.map((shot, idx) => (
                        <div
                          key={shot.id}
                          className="p-3 bg-[#090a0f] border border-[#1f2230] rounded-lg flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-100 text-xs truncate">
                              {t('shotNumTitle', { num: idx + 1, title: shot.title })}
                            </span>
                            <span className="text-violet-300 text-[11px] font-mono shrink-0">
                              {shot.shotType}
                            </span>
                          </div>
                          <p className="text-zinc-400 text-[11px] leading-snug">{shot.action}</p>
                          <span className="text-cyan-400 text-[11px] font-mono-numbers mt-0.5" dir="ltr">
                            {shot.cameraMove} · {shot.duration}f
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 6. BACKGROUND SYNTHESIZER */}
            {activeTab === 'background' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('envHeading')}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{t('envDesc')}</p>
                </div>
                <input
                  type="text"
                  value={bgPrompt}
                  onChange={(e) => setBgPrompt(e.target.value)}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-lg p-2.5 outline-none text-zinc-100 text-xs focus:border-violet-500"
                />
                <button
                  onClick={handleGenerateBackground}
                  disabled={isBgLoading}
                  className="self-end px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  {isBgLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                  <span>{t('synthesizeBgBtn')}</span>
                </button>
              </div>
            )}

            {/* 7. CAMERA CHOREOGRAPHY */}
            {activeTab === 'camera' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('camHeading')}</h2>
                  <p className="text-xs text-zinc-400 mt-1">{t('camDesc')}</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { id: 'dolly', label: t('camDollyLabel'), desc: t('camDollyDesc') },
                    { id: 'shake', label: t('camShakeLabel'), desc: t('camShakeDesc') },
                  ].map((cp) => (
                    <button
                      key={cp.id}
                      onClick={() => setCameraPreset(cp.id as any)}
                      className={`p-3 rounded-lg border text-start flex flex-col gap-1 transition-colors ${
                        cameraPreset === cp.id
                          ? 'bg-violet-600/20 border-violet-500/70 text-white'
                          : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:bg-[#141722]'
                      }`}
                    >
                      <span className="font-semibold text-zinc-100 text-xs">{cp.label}</span>
                      <span className="text-[11px] text-zinc-500">{cp.desc}</span>
                    </button>
                  ))}
                </div>
                <button
                  onClick={handleApplyCameraChoreography}
                  className="py-2.5 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  <span>{t('applyCamMoveBtn')}</span>
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
