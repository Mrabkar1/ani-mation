import React, { useState } from 'react';
import { Scene, Project, Shot, SceneAtmosphere, SceneLens } from '../../types/animation';
import {
  Clapperboard,
  Camera,
  Sun,
  Sliders,
  Plus,
  Trash2,
  Copy,
  Check,
  ChevronUp,
  ChevronDown,
  Wand2,
  CheckCircle2,
  X,
  AlertTriangle,
  Sparkles,
  Moon,
  CloudRain,
  Sunrise,
} from 'lucide-react';
import { errorMessage, postJson } from '../../lib/api';
import { useI18n } from '../../i18n/LanguageContext';

interface SceneDirectorConsoleProps {
  project: Project;
  activeScene: Scene;
  onSelectScene: (sceneId: string) => void;
  onAddScene: (name?: string) => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
  onReorderScene?: (sceneId: string, direction: 'up' | 'down') => void;
  onUpdateScene: (sceneId: string, updates: Partial<Scene>) => void;
  onClose: () => void;
}

export const SceneDirectorConsole: React.FC<SceneDirectorConsoleProps> = ({
  project,
  activeScene,
  onSelectScene,
  onAddScene,
  onDuplicateScene,
  onDeleteScene,
  onReorderScene,
  onUpdateScene,
  onClose,
}) => {
  const { lang, t } = useI18n();
  const [activeTab, setActiveTab] = useState<'manual' | 'prompt-engineering'>('prompt-engineering');

  // Prompt Engineering State
  const [rawPrompt, setRawPrompt] = useState('');
  const [directorStyle, setDirectorStyle] = useState('Ridley Scott (Blade Runner Cyberpunk)');
  const [isCompilingPrompt, setIsCompilingPrompt] = useState(false);
  const [engineeredPrompt, setEngineeredPrompt] = useState<string | null>(null);
  const [generationFeedback, setGenerationFeedback] = useState<string | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [compiled, setCompiled] = useState<{
    atmosphere: SceneAtmosphere;
    focalLength?: number;
    aperture?: number;
  } | null>(null);

  // Manual Directing State for active scene
  const atmosphere: SceneAtmosphere = activeScene.atmosphere || {
    lighting: 'neon-cyberpunk',
    ambientColor: '#8b5cf6',
    fogDensity: 0.35,
    vignette: 0.4,
  };

  const lens: SceneLens = activeScene.lens || {
    focalLength: 35,
    aperture: 2.8,
    depthOfField: true,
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

  // Compile & Engineer the Director Prompt
  const handleCompilePrompt = async () => {
    if (!rawPrompt.trim()) return;

    setIsCompilingPrompt(true);
    setGenerationFeedback(null);
    setCompileError(null);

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
        `[DIRECTOR SPECIFICATION - ${directorStyle.toUpperCase()}]`,
        `• SCENE: ${data.sceneTitle}`,
        `• CONCEPT: "${rawPrompt}"`,
        `• VISION: ${data.directorVision}`,
        `• ATMOSPHERE: ${atm.lighting}, fog ${Math.round(atm.fogDensity * 100)}%, vignette ${Math.round(atm.vignette * 100)}%, tint ${atm.ambientColor}` +
          (first ? `, lens ${first.focalLength}mm f/${first.aperture}` : ''),
        '• SHOT CHOREOGRAPHY:',
        ...shots.map(
          (s, i) =>
            `  ${i + 1}. ${s.shotType} — ${s.title} (${s.duration}f, ${s.cameraMove})` +
            (s.decoupageNotes?.characterBlocking ? `\n     Blocking: ${s.decoupageNotes.characterBlocking}` : '') +
            (s.decoupageNotes?.lightingScheme ? `\n     Lighting: ${s.decoupageNotes.lightingScheme}` : '')
        ),
      ];
      setEngineeredPrompt(lines.join('\n'));
      setCompiled({ atmosphere: atm, focalLength: first?.focalLength, aperture: first?.aperture });
    } catch (err) {
      setEngineeredPrompt(null);
      setCompiled(null);
      setCompileError(t('couldNotCompileDirection', { msg: errorMessage(err) }));
    } finally {
      setIsCompilingPrompt(false);
    }
  };

  // Apply Engineered Prompt to generate/update the Scene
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
          ([18, 24, 35, 50, 85, 135] as const).find((f) => f === compiled?.focalLength) ||
          matchedStyle?.lens ||
          35,
        aperture: compiled?.aperture || 2.0,
        depthOfField: true,
      },
    });

    setGenerationFeedback(
      t('directedSceneFeedback', { name: activeScene.name, style: directorStyle })
    );
  };

  // Create a brand new Scene from the prompt
  const handleCreateNewSceneFromPrompt = () => {
    const sceneName = t('defaultSceneSeq', {
      num: project.scenes.length + 1,
      title: rawPrompt.slice(0, 24) || 'Director Sequence',
    });
    onAddScene(sceneName);
    setGenerationFeedback(t('createdSceneFeedback', { name: sceneName }));
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-[#292E36] border border-[#353C46] rounded-xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200 max-h-[88vh]">
        {/* Header */}
        <div className="h-14 px-5 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-[#4B6B9B] flex items-center justify-center shadow">
              <Clapperboard className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="font-bold text-white text-sm flex items-center gap-2">
                <span>{t('directorConsoleTitle')}</span>
                <span className="text-[#89A2CE] font-mono text-[10px]" dir="ltr">
                  DIRECTOR v3.0
                </span>
              </h2>
              <p className="text-[11px] text-zinc-400">{t('directorConsoleSub')}</p>
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[#202329] p-1 rounded-lg border border-[#353C46]">
              <button
                onClick={() => setActiveTab('prompt-engineering')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'prompt-engineering'
                    ? 'bg-[#4B6B9B] text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5 text-pink-400" />
                <span>{t('tabPromptEngineering')}</span>
              </button>
              <button
                onClick={() => setActiveTab('manual')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-colors ${
                  activeTab === 'manual'
                    ? 'bg-[#4B6B9B] text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                <span>{t('tabManualControls')}</span>
              </button>
            </div>

            <button
              onClick={onClose}
              className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#232635]"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Feedback Alert Bar */}
        {generationFeedback && (
          <div className="bg-[#4B6B9B]/18 border-b border-[#89A2CE]/45 px-5 py-2 flex items-center gap-2 text-[#D5DAE2] text-xs">
            <CheckCircle2 className="w-4 h-4 text-[#89A2CE] shrink-0" />
            <span>{generationFeedback}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Scene Hierarchy Tree (Width: 260px) */}
          <div className="w-64 bg-[#202329] border-e border-[#353C46] p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
            <div className="flex items-center justify-between text-zinc-400 font-semibold text-[11px] uppercase tracking-wider">
              <span>{t('sceneHierarchy')}</span>
              <button
                onClick={() => onAddScene()}
                className="px-2 py-0.5 rounded bg-[#4B6B9B]/30 hover:bg-[#4B6B9B] text-[#D5DAE2] hover:text-white flex items-center gap-1 text-[10px] transition-colors"
                title={t('addNewSceneTitle')}
              >
                <Plus className="w-3 h-3" />
                <span>{t('addBtn')}</span>
              </button>
            </div>

            {/* Scene List Cards */}
            <div className="flex flex-col gap-1.5">
              {project.scenes.map((scene, idx) => {
                const isActive = scene.id === activeScene.id;
                return (
                  <div
                    key={scene.id}
                    onClick={() => onSelectScene(scene.id)}
                    className={`p-2.5 rounded-lg border cursor-pointer transition-all flex flex-col gap-1.5 ${
                      isActive
                        ? 'bg-[#4B6B9B]/18 border-[#89A2CE] text-white shadow-sm'
                        : 'bg-[#151722] border-[#222536] text-zinc-400 hover:bg-[#1a1c27] hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs truncate max-w-[150px]">
                        {scene.name}
                      </span>
                      <span className="text-[10px] font-mono text-zinc-500">#{idx + 1}</span>
                    </div>

                    <div className="flex items-center justify-between text-[10px] text-zinc-500 font-mono">
                      <span>{t('shotsCount', { count: scene.shots.length })}</span>
                      <span>{t('layersCount', { count: scene.layers.length })}</span>
                    </div>

                    {/* Scene Quick Actions */}
                    <div className="flex items-center justify-end gap-1 pt-1 border-t border-[#232635] mt-0.5">
                      {onReorderScene && (
                        <>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onReorderScene(scene.id, 'up');
                            }}
                            disabled={idx === 0}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252838] disabled:opacity-30"
                            title={t('moveSceneUpTitle')}
                          >
                            <ChevronUp className="w-3 h-3" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onReorderScene(scene.id, 'down');
                            }}
                            disabled={idx === project.scenes.length - 1}
                            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252838] disabled:opacity-30"
                            title={t('moveSceneDownTitle')}
                          >
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateScene(scene.id);
                        }}
                        className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252838]"
                        title={t('duplicateScene')}
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (project.scenes.length > 1) onDeleteScene(scene.id);
                        }}
                        disabled={project.scenes.length <= 1}
                        className="p-1 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 disabled:opacity-30"
                        title={t('deleteScene')}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Directing Console (Prompt Engineering OR Manual) */}
          <div className="flex-1 p-5 overflow-y-auto flex flex-col gap-5">
            {/* TAB A: PROMPT ENGINEERING DIRECTING */}
            {activeTab === 'prompt-engineering' && (
              <div className="flex flex-col gap-5">
                <div>
                  <h3 className="text-sm font-bold text-white mb-0.5 flex items-center gap-1.5">
                    <Wand2 className="w-4 h-4 text-[#89A2CE]" />
                    <span>{t('promptEngStudioTitle')}</span>
                  </h3>
                  <p className="text-zinc-400 text-xs">{t('promptEngStudioDesc')}</p>
                </div>

                {/* Director Style Presets */}
                <div>
                  <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-2">
                    {t('auteurVisionLabel')}
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {directorStyles.map((style) => (
                      <button
                        key={style.name}
                        onClick={() => setDirectorStyle(style.name)}
                        className={`p-2.5 rounded-lg border text-start flex flex-col gap-1 transition-all ${
                          directorStyle === style.name
                            ? 'bg-[#4B6B9B]/25 border-[#89A2CE] text-white shadow-sm'
                            : 'bg-[#161824] border-[#252839] text-zinc-400 hover:bg-[#1d1f2e]'
                        }`}
                      >
                        <div className="font-bold text-xs text-zinc-200">{style.name.split('(')[0]}</div>
                        <div className="text-[10px] text-zinc-500 leading-snug line-clamp-2">
                          {style.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Director Concept Input */}
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                    {t('directorConceptLabel')}
                  </label>
                  <textarea
                    rows={3}
                    value={rawPrompt}
                    onChange={(e) => setRawPrompt(e.target.value)}
                    placeholder={t('directorConceptPlaceholder')}
                    className="w-full bg-[#161824] border border-[#272b3c] rounded-lg p-3 outline-none text-zinc-100 text-xs leading-relaxed focus:border-[#89A2CE]"
                  />

                  {/* Clickable Directorial Grammar Chips */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-zinc-500 font-mono">{t('cinematicChips')}</span>
                    {promptGrammarChips.map((chip, idx) => (
                      <button
                        key={idx}
                        onClick={() =>
                          setRawPrompt((prev) => (prev ? `${prev}, ${chip}` : chip))
                        }
                        className="px-2 py-0.5 rounded-full bg-[#1b1d2a] hover:bg-[#252839] border border-[#282c3f] text-zinc-400 hover:text-white text-[10px] transition-colors"
                      >
                        + {chip}
                      </button>
                    ))}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-end gap-2 mt-1">
                    <button
                      onClick={handleCompilePrompt}
                      disabled={!rawPrompt.trim() || isCompilingPrompt}
                      className="px-4 py-2 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-bold flex items-center gap-2 shadow disabled:opacity-40"
                    >
                      <Wand2 className="w-4 h-4" />
                      <span>{t('engineerPromptBtn')}</span>
                    </button>
                  </div>
                </div>

                {compileError && (
                  <div role="alert" className="p-3 rounded-lg bg-red-950/40 border border-red-500/40 flex items-start gap-2 text-red-200 text-xs">
                    <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{compileError}</span>
                  </div>
                )}

                {/* Engineered Output Specification Preview */}
                {engineeredPrompt && (
                  <div className="bg-[#151722] border border-[#89A2CE]/55 rounded-lg p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between text-zinc-200 font-bold text-xs">
                      <span className="flex items-center gap-1.5 text-[#89A2CE]">
                        <Check className="w-4 h-4" />
                        <span>{t('engineeredSpecTitle')}</span>
                      </span>
                    </div>

                    <pre
                      dir="auto"
                      className="font-mono text-[11px] text-zinc-300 whitespace-pre-wrap bg-[#0f1017] p-3 rounded border border-[#222538] leading-relaxed"
                    >
                      {engineeredPrompt}
                    </pre>

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        onClick={handleCreateNewSceneFromPrompt}
                        className="px-3 py-1.5 rounded bg-[#202334] hover:bg-[#272b3f] text-zinc-200 text-xs font-semibold"
                      >
                        {t('createNewSceneBtn')}
                      </button>
                      <button
                        onClick={handleApplyEngineeredScene}
                        className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow"
                      >
                        {t('applyActiveSceneBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB B: MANUAL DIRECTING CONTROLS */}
            {activeTab === 'manual' && (
              <div className="flex flex-col gap-5">
                <div>
                  <h3 className="text-sm font-bold text-white mb-0.5 flex items-center gap-1.5">
                    <Sliders className="w-4 h-4 text-cyan-400" />
                    <span>{t('manualConsoleTitle', { name: activeScene.name })}</span>
                  </h3>
                  <p className="text-zinc-400 text-xs">{t('manualConsoleDesc')}</p>
                </div>

                {/* Scene Name & Directorial Notes */}
                <div className="grid grid-cols-2 gap-3 bg-[#151722] p-4 rounded-lg border border-[#232635]">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                      {t('sceneNameLabel')}
                    </label>
                    <input
                      type="text"
                      value={activeScene.name}
                      onChange={(e) => onUpdateScene(activeScene.id, { name: e.target.value })}
                      className="bg-[#101117] border border-[#272b3c] rounded p-2 text-zinc-100 text-xs outline-none focus:border-[#89A2CE]"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                      {t('targetDurationLabel')}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-zinc-300 text-sm">
                        {activeScene.shots.reduce((acc, s) => acc + s.duration, 0)} {t('framesUnit')}
                      </span>
                      <span className="text-zinc-500 text-[11px]" dir="ltr">
                        ({(activeScene.shots.reduce((acc, s) => acc + s.duration, 0) / project.fps).toFixed(1)}s)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Lighting & Atmospheric Presets */}
                <div className="bg-[#151722] p-4 rounded-lg border border-[#232635] flex flex-col gap-4">
                  <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>{t('atmosphericLightingTitle')}</span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {[
                      { id: 'neon-cyberpunk', label: t('lightingNeon'), icon: Sparkles, color: '#8b5cf6' },
                      { id: 'noir-contrast', label: t('lightingNoir'), icon: Moon, color: '#64748b' },
                      { id: 'golden-hour', label: t('lightingGolden'), icon: Sunrise, color: '#f59e0b' },
                      { id: 'foggy-night', label: t('lightingRain'), icon: CloudRain, color: '#06b6d4' },
                      { id: 'daylight-highkey', label: t('lightingDaylight'), icon: Sun, color: '#38bdf8' },
                    ].map((preset) => {
                      const PresetIcon = preset.icon;
                      return (
                        <button
                          key={preset.id}
                          onClick={() =>
                            onUpdateScene(activeScene.id, {
                              atmosphere: {
                                ...atmosphere,
                                lighting: preset.id as SceneAtmosphere['lighting'],
                                ambientColor: preset.color,
                              },
                            })
                          }
                          className={`p-2.5 rounded-lg border text-center flex flex-col items-center gap-1.5 transition-colors ${
                            atmosphere.lighting === preset.id
                              ? 'bg-[#4B6B9B]/22 border-[#89A2CE]/70 text-white'
                              : 'bg-[#202329] border-[#353C46] text-zinc-400 hover:bg-[#292E36]'
                          }`}
                        >
                          <PresetIcon className="w-4 h-4" style={{ color: preset.color }} />
                          <span className="font-semibold text-[10px] leading-tight">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Sliders: Fog Density, Vignette & Ambient Color */}
                  <div className="grid grid-cols-3 gap-4 border-t border-[#232635] pt-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>{t('volumetricFogLabel')}</span>
                        <span className="font-mono text-zinc-200" dir="ltr">
                          {Math.round(atmosphere.fogDensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={atmosphere.fogDensity}
                        onChange={(e) =>
                          onUpdateScene(activeScene.id, {
                            atmosphere: { ...atmosphere, fogDensity: parseFloat(e.target.value) },
                          })
                        }
                        className="w-full accent-cyan-500 cursor-pointer"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>{t('cinematicVignetteLabel')}</span>
                        <span className="font-mono text-zinc-200" dir="ltr">
                          {Math.round(atmosphere.vignette * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={atmosphere.vignette}
                        onChange={(e) =>
                          onUpdateScene(activeScene.id, {
                            atmosphere: { ...atmosphere, vignette: parseFloat(e.target.value) },
                          })
                        }
                        className="w-full accent-[#4B6B9B] cursor-pointer"
                        dir="ltr"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>{t('ambientTintLabel')}</span>
                        <span className="font-mono text-zinc-200" dir="ltr">{atmosphere.ambientColor}</span>
                      </div>
                      <input
                        type="color"
                        value={atmosphere.ambientColor}
                        onChange={(e) =>
                          onUpdateScene(activeScene.id, {
                            atmosphere: { ...atmosphere, ambientColor: e.target.value },
                          })
                        }
                        className="w-full h-7 rounded border border-[#2b2e40] bg-transparent cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Master Camera Lens Selector */}
                <div className="bg-[#151722] p-4 rounded-lg border border-[#232635] flex flex-col gap-3">
                  <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-blue-400" />
                    <span>{t('masterLensTitle')}</span>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2">
                    {[
                      { focal: 18, label: t('lens18Label'), desc: t('lens18Desc') },
                      { focal: 24, label: t('lens24Label'), desc: t('lens24Desc') },
                      { focal: 35, label: t('lens35Label'), desc: t('lens35Desc') },
                      { focal: 50, label: t('lens50Label'), desc: t('lens50Desc') },
                      { focal: 85, label: t('lens85Label'), desc: t('lens85Desc') },
                      { focal: 135, label: t('lens135Label'), desc: t('lens135Desc') },
                    ].map((opt) => (
                      <button
                        key={opt.focal}
                        onClick={() =>
                          onUpdateScene(activeScene.id, {
                            lens: { ...lens, focalLength: opt.focal as SceneLens['focalLength'] },
                          })
                        }
                        className={`p-2.5 rounded-lg border text-start flex flex-col gap-1 transition-all ${
                          lens.focalLength === opt.focal
                            ? 'bg-[#4B6B9B]/30 border-[#89A2CE] text-white'
                            : 'bg-[#101117] border-[#252839] text-zinc-400 hover:bg-[#1a1c26]'
                        }`}
                      >
                        <span className="font-bold text-xs text-zinc-200">{opt.label}</span>
                        <span className="text-[10px] text-zinc-500 leading-snug">{opt.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
