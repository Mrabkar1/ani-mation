import React, { useState } from 'react';
import { Scene, Project, Shot, SceneAtmosphere, SceneLens } from '../../types/animation';
import {
  Film,
  Clapperboard,
  Camera,
  Sun,
  Moon,
  Sparkles,
  Sliders,
  Plus,
  Trash2,
  Copy,
  ChevronRight,
  Move,
  Check,
  Wand2,
  Send,
  Eye,
  Settings,
  Layers,
  CheckCircle2,
  X,
  AlertTriangle,
} from 'lucide-react';
import { errorMessage, postJson } from '../../lib/api';

interface SceneDirectorConsoleProps {
  project: Project;
  activeScene: Scene;
  onSelectScene: (sceneId: string) => void;
  onAddScene: (name?: string) => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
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
  onUpdateScene,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'manual' | 'prompt-engineering'>('prompt-engineering');

  // Prompt Engineering State
  const [rawPrompt, setRawPrompt] = useState('');
  const [directorStyle, setDirectorStyle] = useState('Ridley Scott (Blade Runner Cyberpunk)');
  const [isCompilingPrompt, setIsCompilingPrompt] = useState(false);
  const [engineeredPrompt, setEngineeredPrompt] = useState<string | null>(null);
  const [generationFeedback, setGenerationFeedback] = useState<string | null>(null);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [compiled, setCompiled] = useState<{ atmosphere: SceneAtmosphere; focalLength?: number; aperture?: number } | null>(null);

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
      desc: 'Atmospheric neon, rain-slicked reflections, heavy volumetric fog shafts',
      lighting: 'neon-cyberpunk' as const,
      color: '#06b6d4',
      lens: 35 as const,
    },
    {
      name: 'Denis Villeneuve (Dune / Blade Runner 2049)',
      desc: 'Monolithic scale, brutalist geometry, desaturated sand & cyan palette',
      lighting: 'noir-contrast' as const,
      color: '#d97706',
      lens: 24 as const,
    },
    {
      name: 'Christopher Nolan (Inception / Interstellar)',
      desc: 'IMAX anamorphic clarity, rapid cross-cutting rhythm, high-contrast realism',
      lighting: 'daylight-highkey' as const,
      color: '#3b82f6',
      lens: 50 as const,
    },
    {
      name: 'David Fincher (Se7en / Fight Club)',
      desc: 'Calculated methodical framing, low-key lighting, sickly green-yellow ambiance',
      lighting: 'noir-contrast' as const,
      color: '#84cc16',
      lens: 35 as const,
    },
    {
      name: 'Studio Ghibli (Spirited Away / Mononoke)',
      desc: 'Lush painterly naturalism, organic golden hour illumination, emotional pauses',
      lighting: 'golden-hour' as const,
      color: '#f59e0b',
      lens: 50 as const,
    },
  ];

  const promptGrammarChips = [
    'Volumetric light shafts',
    'Chiaroscuro shadows',
    'Anamorphic 2.39:1 horizontal streak',
    'Slow vertigo dolly zoom',
    'Low Dutch angle 20°',
    'Silky rain reflections',
    'Pulsing cybernetic beacon',
    'High-stakes ticking rhythm',
    'Extreme macro depth-of-field',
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
      setCompileError('Could not compile the direction: ' + errorMessage(err));
    } finally {
      setIsCompilingPrompt(false);
    }
  };

  // Apply Engineered Prompt to generate/update the Scene
  const handleApplyEngineeredScene = () => {
    const matchedStyle = directorStyles.find((s) => s.name === directorStyle);

    // Update active scene with directorial attributes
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
        // SceneLens supports 24/35/50/85 mm
        focalLength: ([24, 35, 50, 85] as const).find((f) => f === compiled?.focalLength) || matchedStyle?.lens || 35,
        aperture: compiled?.aperture || 2.0,
        depthOfField: true,
      },
    });

    setGenerationFeedback(
      `Directed Scene "${activeScene.name}" with style: ${directorStyle}. Atmosphere, lighting, and camera lens updated!`
    );
  };

  // Create a brand new Scene from the prompt
  const handleCreateNewSceneFromPrompt = () => {
    const sceneName = `Scene ${project.scenes.length + 1}: ${rawPrompt.slice(0, 24) || 'Director Sequence'}`;
    onAddScene(sceneName);
    setGenerationFeedback(`Created new scene "${sceneName}" in the project hierarchy.`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-[#12131b] border border-[#252838] rounded-xl w-full max-w-5xl shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200 max-h-[88vh]">
        {/* Header */}
        <div className="h-14 px-5 bg-[#161824] border-b border-[#232635] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-violet-600 via-indigo-600 to-cyan-500 flex items-center justify-center shadow">
              <Clapperboard className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="font-bold text-white text-sm flex items-center gap-2">
                <span>Scene Manager & Director Console</span>
                <span className="bg-violet-950 text-violet-300 font-mono text-[10px] px-2 py-0.5 rounded border border-violet-800/50">
                  DIRECTOR v3.0
                </span>
              </h2>
              <p className="text-[11px] text-zinc-400">
                Prompt Engineering Directing & Manual Scene Hierarchy Management
              </p>
            </div>
          </div>

          {/* Mode Switcher Tabs */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 bg-[#101117] p-1 rounded-lg border border-[#232636]">
              <button
                onClick={() => setActiveTab('prompt-engineering')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-colors ${
                  activeTab === 'prompt-engineering'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5 text-pink-400" />
                <span>Prompt Engineering</span>
              </button>
              <button
                onClick={() => setActiveTab('manual')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md font-medium transition-colors ${
                  activeTab === 'manual'
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                <span>Manual Controls</span>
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
          <div className="bg-violet-950/40 border-b border-violet-500/40 px-5 py-2 flex items-center gap-2 text-violet-200 text-xs">
            <CheckCircle2 className="w-4 h-4 text-violet-400 shrink-0" />
            <span>{generationFeedback}</span>
          </div>
        )}

        {/* Modal Body */}
        <div className="flex flex-1 overflow-hidden">
          {/* Left Column: Scene Hierarchy Tree (Width: 260px) */}
          <div className="w-64 bg-[#0e0f15] border-r border-[#222533] p-3 flex flex-col gap-3 shrink-0 overflow-y-auto">
            <div className="flex items-center justify-between text-zinc-400 font-semibold text-[11px] uppercase tracking-wider">
              <span>Scene Hierarchy</span>
              <button
                onClick={() => onAddScene()}
                className="px-2 py-0.5 rounded bg-violet-600/30 hover:bg-violet-600 text-violet-200 hover:text-white flex items-center gap-1 text-[10px] transition-colors"
                title="Add New Scene"
              >
                <Plus className="w-3 h-3" />
                <span>Add</span>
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
                        ? 'bg-violet-950/40 border-violet-500 text-white shadow-sm'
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
                      <span>{scene.shots.length} Shots</span>
                      <span>{scene.layers.length} Layers</span>
                    </div>

                    {/* Scene Quick Actions */}
                    <div className="flex items-center justify-end gap-1 pt-1 border-t border-[#232635] mt-0.5">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateScene(scene.id);
                        }}
                        className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252838]"
                        title="Duplicate Scene"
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
                        title="Delete Scene"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Directing Console (Prompt Engineering OR Manual) */}
          <div className="flex-1 p-5 overflow-y-auto flex flex-col gap-5">
            {/* TAB A: PROMPT ENGINEERING DIRECTING */}
            {activeTab === 'prompt-engineering' && (
              <div className="flex flex-col gap-5">
                <div>
                  <h3 className="text-sm font-bold text-white mb-0.5 flex items-center gap-1.5">
                    <Wand2 className="w-4 h-4 text-violet-400" />
                    <span>Directorial Prompt Engineering Studio</span>
                  </h3>
                  <p className="text-zinc-400 text-xs">
                    Synthesize complex cinematic vision into actionable animation parameters, camera choreography, and atmospheric color grading.
                  </p>
                </div>

                {/* Director Style Presets */}
                <div>
                  <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider block mb-2">
                    Auteur Directorial Vision & Style
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {directorStyles.map((style) => (
                      <button
                        key={style.name}
                        onClick={() => setDirectorStyle(style.name)}
                        className={`p-2.5 rounded-lg border text-left flex flex-col gap-1 transition-all ${
                          directorStyle === style.name
                            ? 'bg-violet-600/25 border-violet-500 text-white shadow-sm'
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
                    Director's Scene Concept & Stage Directions (فارسی / English)
                  </label>
                  <textarea
                    rows={3}
                    value={rawPrompt}
                    onChange={(e) => setRawPrompt(e.target.value)}
                    placeholder="e.g. قهرمان زیر باران اسیدی روی لبه آسمان‌خراش با درون‌های امنیتی درگیر می‌شود و با طناب مغناطیسی به سمت پایین سقوط آزاد می‌کند..."
                    className="w-full bg-[#161824] border border-[#272b3c] rounded-lg p-3 outline-none text-zinc-100 text-xs leading-relaxed focus:border-violet-500"
                  />

                  {/* Clickable Directorial Grammar Chips */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-zinc-500 font-mono">Cinematic Chips:</span>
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
                      className="px-4 py-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 text-white font-bold flex items-center gap-2 shadow disabled:opacity-40"
                    >
                      <Wand2 className="w-4 h-4" />
                      <span>Engineer & Optimize Prompt</span>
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
                  <div className="bg-[#151722] border border-violet-500/50 rounded-lg p-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between text-zinc-200 font-bold text-xs">
                      <span className="flex items-center gap-1.5 text-violet-400">
                        <Check className="w-4 h-4" />
                        <span>Engineered Directorial Specification</span>
                      </span>
                    </div>

                    <pre className="font-mono text-[11px] text-zinc-300 whitespace-pre-wrap bg-[#0f1017] p-3 rounded border border-[#222538] leading-relaxed">
                      {engineeredPrompt}
                    </pre>

                    <div className="flex items-center justify-end gap-2 pt-2">
                      <button
                        onClick={handleCreateNewSceneFromPrompt}
                        className="px-3 py-1.5 rounded bg-[#202334] hover:bg-[#272b3f] text-zinc-200 text-xs font-semibold"
                      >
                        Create as New Scene
                      </button>
                      <button
                        onClick={handleApplyEngineeredScene}
                        className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow"
                      >
                        Apply Directly to Active Scene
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
                    <span>Manual Directing & Lighting Console: {activeScene.name}</span>
                  </h3>
                  <p className="text-zinc-400 text-xs">
                    Fine-tune atmosphere, volumetric fog, color grading tint, and camera lenses manually.
                  </p>
                </div>

                {/* Scene Name & Directorial Notes */}
                <div className="grid grid-cols-2 gap-3 bg-[#151722] p-4 rounded-lg border border-[#232635]">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                      Scene Name
                    </label>
                    <input
                      type="text"
                      value={activeScene.name}
                      onChange={(e) => onUpdateScene(activeScene.id, { name: e.target.value })}
                      className="bg-[#101117] border border-[#272b3c] rounded p-2 text-zinc-100 text-xs outline-none focus:border-violet-500"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider">
                      Target Duration (Frames)
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-zinc-300 text-sm">
                        {activeScene.shots.reduce((acc, s) => acc + s.duration, 0)} Frames
                      </span>
                      <span className="text-zinc-500 text-[11px]">
                        ({(activeScene.shots.reduce((acc, s) => acc + s.duration, 0) / project.fps).toFixed(1)}s)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Lighting & Atmospheric Presets */}
                <div className="bg-[#151722] p-4 rounded-lg border border-[#232635] flex flex-col gap-4">
                  <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                    <span>Atmospheric Lighting & Color Grading</span>
                  </div>

                  <div className="grid grid-cols-5 gap-2">
                    {[
                      { id: 'neon-cyberpunk', label: 'Neon Cyberpunk', icon: '🌆', color: '#8b5cf6' },
                      { id: 'noir-contrast', label: 'Film Noir Chiaroscuro', icon: '🕶️', color: '#64748b' },
                      { id: 'golden-hour', label: 'Golden Hour Dawn', icon: '🌅', color: '#f59e0b' },
                      { id: 'foggy-night', label: 'Toxic Rain Night', icon: '🌧️', color: '#06b6d4' },
                      { id: 'daylight-highkey', label: 'Pristine Daylight', icon: '☀️', color: '#38bdf8' },
                    ].map((preset) => (
                      <button
                        key={preset.id}
                        onClick={() =>
                          onUpdateScene(activeScene.id, {
                            atmosphere: {
                              ...atmosphere,
                              lighting: preset.id as any,
                              ambientColor: preset.color,
                            },
                          })
                        }
                        className={`p-2.5 rounded-lg border text-center flex flex-col items-center gap-1 transition-all ${
                          atmosphere.lighting === preset.id
                            ? 'bg-violet-600/30 border-violet-500 text-white'
                            : 'bg-[#101117] border-[#252839] text-zinc-400 hover:bg-[#1a1c26]'
                        }`}
                      >
                        <span className="text-lg">{preset.icon}</span>
                        <span className="font-semibold text-[10px] leading-tight">
                          {preset.label}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Sliders: Fog Density, Vignette & Ambient Color */}
                  <div className="grid grid-cols-3 gap-4 border-t border-[#232635] pt-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Volumetric Fog Density</span>
                        <span className="font-mono text-zinc-200">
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
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Cinematic Vignette</span>
                        <span className="font-mono text-zinc-200">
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
                        className="w-full accent-violet-500 cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Ambient Tint Tint</span>
                        <span className="font-mono text-zinc-200">{atmosphere.ambientColor}</span>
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
                    <span>Master Camera Lens & Perspective</span>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { focal: 24, label: '24mm Ultra Wide', desc: 'Dynamic perspective distortion, expansive background' },
                      { focal: 35, label: '35mm Anamorphic', desc: 'Cinematic storytelling standard, natural horizontal spread' },
                      { focal: 50, label: '50mm Prime', desc: 'Neutral human eye perspective, zero distortion' },
                      { focal: 85, label: '85mm Telephoto', desc: 'Compression of space, intimate character isolation' },
                    ].map((opt) => (
                      <button
                        key={opt.focal}
                        onClick={() =>
                          onUpdateScene(activeScene.id, {
                            lens: { ...lens, focalLength: opt.focal as any },
                          })
                        }
                        className={`p-2.5 rounded-lg border text-left flex flex-col gap-1 transition-all ${
                          lens.focalLength === opt.focal
                            ? 'bg-blue-600/30 border-blue-500 text-white'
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
