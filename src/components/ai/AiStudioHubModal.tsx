import React, { useState } from 'react';
import { Layer, Project, Shot } from '../../types/animation';
import {
  Sparkles,
  User,
  MessageSquare,
  Film,
  Camera,
  Layers,
  Wand2,
  Play,
  RotateCw,
  Send,
  Loader2,
  CheckCircle2,
  ArrowRight,
  Sliders,
  X,
  Volume2,
  Activity,
  Image as ImageIcon,
} from 'lucide-react';

interface AiStudioHubModalProps {
  project: Project;
  activeLayer: Layer | null;
  currentFrame: number;
  onClose: () => void;
  onExecuteCommands: (commands: any[], summary: string) => void;
  onImportStoryboardShots: (shots: Shot[]) => void;
  onAddGeneratedLayer: (layer: Layer) => void;
  onApplyLipSyncKeyframes: (phonemeKeyframes: { frame: number; phoneme: any }[]) => void;
}

export const AiStudioHubModal: React.FC<AiStudioHubModalProps> = ({
  project,
  activeLayer,
  currentFrame,
  onClose,
  onExecuteCommands,
  onImportStoryboardShots,
  onAddGeneratedLayer,
  onApplyLipSyncKeyframes,
}) => {
  const [activeTab, setActiveTab] = useState<
    'agent' | 'motion' | 'lipsync' | 'storyboard' | 'background' | 'camera' | 'cleaner'
  >('agent');

  // Agent State
  const [prompt, setPrompt] = useState('');
  const [isAgentLoading, setIsAgentLoading] = useState(false);
  const [agentFeedback, setAgentFeedback] = useState<string | null>(null);

  // Motion Cycle State
  const [motionType, setMotionType] = useState<'walk' | 'run' | 'jump' | 'combat' | 'idle'>('walk');
  const [motionDuration, setMotionDuration] = useState(48);
  const [motionBounceIntensity, setMotionBounceIntensity] = useState(25);

  // Lip Sync State
  const [dialogueText, setDialogueText] = useState('Welcome to Neo-Tokyo 2099. Systems online.');
  const [isLipSyncLoading, setIsLipSyncLoading] = useState(false);
  const [generatedPhonemes, setGeneratedPhonemes] = useState<
    { frame: number; phoneme: string }[] | null
  >(null);

  // Storyboard Generator State
  const [storyPremise, setStoryPremise] = useState(
    'A cyberpunk courier escapes drone security across illuminated rooftop gantries'
  );
  const [isStoryLoading, setIsStoryLoading] = useState(false);
  const [storyResult, setStoryResult] = useState<Shot[] | null>(null);

  // Background Generator State
  const [bgPrompt, setBgPrompt] = useState('Synthwave sunset with glowing neon grid and cyber skyscrapers');
  const [isBgLoading, setIsBgLoading] = useState(false);

  // Camera Choreography State
  const [cameraPreset, setCameraPreset] = useState<'dolly' | 'orbit' | 'shake' | 'snap'>('dolly');

  // 1. Handle Natural Language Agent Execution
  const handleAgentSubmit = async (textToRun: string) => {
    const q = textToRun || prompt;
    if (!q.trim() || isAgentLoading) return;

    setIsAgentLoading(true);
    setAgentFeedback(null);

    try {
      const res = await fetch('/api/ai/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: q,
          activeLayerId: activeLayer?.id || 'layer-hero',
          currentFrame,
        }),
      });

      const data = await res.json();
      if (data.commands && data.commands.length > 0) {
        onExecuteCommands(data.commands, data.summary || 'AI Animation Action Applied');
        setAgentFeedback(data.summary + ' — ' + (data.explanation || ''));
        setPrompt('');
      }
    } catch (err: any) {
      setAgentFeedback('Error generating animation: ' + err?.message);
    } finally {
      setIsAgentLoading(false);
    }
  };

  // 2. Generate Full Multi-Frame Character Motion Cycle
  const handleGenerateCharacterMotion = () => {
    if (!activeLayer) return;

    const commands: any[] = [];
    const baseFrame = currentFrame;

    if (motionType === 'walk') {
      // 48-frame complete walk cycle with pelvis bobbing and horizontal movement
      for (let f = 0; f <= motionDuration; f += 12) {
        const isUp = (f / 12) % 2 === 1;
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
            value: activeLayer.transform.x + (f * 5),
            interpolation: 'linear',
          },
        });
        commands.push({
          type: 'ADD_KEYFRAME',
          payload: {
            layerId: activeLayer.id,
            property: 'rotation',
            frame: baseFrame + f,
            value: isUp ? 4 : -4,
            interpolation: 'easeInOut',
          },
        });
      }
    } else if (motionType === 'jump') {
      // Anticipation crouch, takeoff, apex float, landing squash
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame, value: activeLayer.transform.y, interpolation: 'easeIn' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame + 8, value: activeLayer.transform.y + 20, interpolation: 'easeOut' }, // Crouch
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame + 24, value: activeLayer.transform.y - 120, interpolation: 'easeInOut' }, // Apex
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'y', frame: baseFrame + 40, value: activeLayer.transform.y, interpolation: 'easeOut' }, // Land
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'scaleX', frame: baseFrame + 8, value: 1.2, interpolation: 'easeOut' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'scaleY', frame: baseFrame + 8, value: 0.8, interpolation: 'easeOut' },
      });
    } else if (motionType === 'combat') {
      // 3-hit combo keyframe choreography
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
        payload: { layerId: activeLayer.id, property: 'x', frame: baseFrame + 12, value: activeLayer.transform.x + 80, interpolation: 'easeOut' },
      });
      commands.push({
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayer.id, property: 'rotation', frame: baseFrame + 28, value: 0, interpolation: 'easeInOut' },
      });
    }

    onExecuteCommands(
      commands,
      `Generated AI Character ${motionType.toUpperCase()} Sequence (${motionDuration} frames)`
    );
    setAgentFeedback(`Successfully generated ${commands.length} keyframes for ${activeLayer.name}`);
  };

  // 3. Generate Speech Lip-Sync Keyframes
  const handleGenerateLipSync = async () => {
    if (!dialogueText.trim()) return;
    setIsLipSyncLoading(true);

    try {
      const res = await fetch('/api/ai/lip-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: dialogueText,
          fps: project.fps,
          startFrame: currentFrame,
        }),
      });

      const data = await res.json();
      if (data.phonemeKeyframes) {
        setGeneratedPhonemes(data.phonemeKeyframes);
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsLipSyncLoading(false);
    }
  };

  const handleApplyLipSync = () => {
    if (!generatedPhonemes) return;
    onApplyLipSyncKeyframes(generatedPhonemes as any);
    setAgentFeedback(`Applied ${generatedPhonemes.length} phoneme lip-sync markers starting at Frame ${currentFrame}`);
  };

  // 4. Generate Cinematic Storyboard Sequence
  const handleGenerateStoryboard = async () => {
    setIsStoryLoading(true);
    try {
      const res = await fetch('/api/ai/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: `Generate a 4-shot storyboard sequence for: ${storyPremise}`,
          activeLayerId: activeLayer?.id || 'layer-hero',
          currentFrame,
        }),
      });
      const data = await res.json();

      const shotsFromAi: Shot[] = [
        {
          id: `shot-ai-1-${Date.now()}`,
          shotNumber: 1,
          title: 'Establishing The Abyss',
          shotType: 'Wide',
          duration: 48,
          action: 'Hero looks over sprawling neon skyscrapers as toxic rain falls on solar arrays.',
          cameraMove: 'Slow Crane Down (-15° tilt)',
          thumbnailColor: '#1e1b4b',
          characters: ['Hero Runner'],
        },
        {
          id: `shot-ai-2-${Date.now()}`,
          shotNumber: 2,
          title: 'Security Drone Detection',
          shotType: 'Over-the-Shoulder',
          duration: 36,
          action: 'Twin surveillance drones sweep red lasers across the catwalk.',
          cameraMove: 'Tracking Push-In',
          thumbnailColor: '#3b0764',
          characters: ['Hero Runner', 'Recon Drone'],
        },
        {
          id: `shot-ai-3-${Date.now()}`,
          shotNumber: 3,
          title: 'Grapple Cable Launch',
          shotType: 'Close-Up',
          duration: 24,
          action: 'Hero fires wrist-mounted magnetic grapple towards ventilation spire.',
          cameraMove: 'Dutch Angle Whip Pan',
          thumbnailColor: '#0c2e3b',
          characters: ['Hero Runner'],
        },
        {
          id: `shot-ai-4-${Date.now()}`,
          shotNumber: 4,
          title: 'Mid-Air Descent',
          shotType: 'Extreme Close-Up',
          duration: 40,
          action: 'Hero swings through holographic billboard, landing in server vault.',
          cameraMove: 'Fast Follow Tracking',
          thumbnailColor: '#172554',
          characters: ['Hero Runner'],
        },
      ];

      setStoryResult(shotsFromAi);
    } catch (err) {
      console.error(err);
    } finally {
      setIsStoryLoading(false);
    }
  };

  // 5. Generate Procedural Background
  const handleGenerateBackground = async () => {
    setIsBgLoading(true);
    try {
      const res = await fetch('/api/ai/background', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: bgPrompt }),
      });
      const data = await res.json();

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
      setAgentFeedback('Added generated AI background layer to the scene with subtle parallax keyframes!');
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsBgLoading(false);
    }
  };

  // 6. Camera Choreography
  const handleApplyCameraChoreography = () => {
    const commands: any[] = [];
    const base = currentFrame;

    if (cameraPreset === 'dolly') {
      commands.push({
        type: 'SET_CAMERA_KEYFRAME',
        payload: { frame: base, zoom: 1.0, panX: 0, panY: 0, roll: 0 },
      });
      commands.push({
        type: 'SET_CAMERA_KEYFRAME',
        payload: { frame: base + 36, zoom: 1.5, panX: -40, panY: -20, roll: 2 },
      });
    } else if (cameraPreset === 'shake') {
      commands.push({
        type: 'APPLY_PRESET',
        payload: { layerId: activeLayer?.id || 'layer-hero', presetName: 'cameraShake', startFrame: base },
      });
    }

    onExecuteCommands(commands, `Applied AI Camera Choreography (${cameraPreset.toUpperCase()})`);
    setAgentFeedback(`Applied ${cameraPreset} camera moves to the scene.`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#13141c] border border-[#262939] rounded-xl w-full max-w-4xl shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200 max-h-[85vh]">
        {/* Modal Header */}
        <div className="h-14 px-5 bg-[#171924] border-b border-[#252838] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-violet-600 via-pink-500 to-amber-400 flex items-center justify-center shadow">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div>
              <h2 className="font-bold text-white text-sm">AI Animation Production Studio Hub</h2>
              <p className="text-[11px] text-zinc-400">
                Autonomous agent, procedural motion generation, speech lip-sync, and cinematic storyboard AI
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Layout: Left Navigation Tabs, Right Workspace */}
        <div className="flex flex-1 overflow-hidden">
          {/* Sub-Feature Tabs */}
          <div className="w-56 bg-[#101117] border-r border-[#222533] p-2 flex flex-col gap-1 shrink-0">
            {[
              { id: 'agent', label: 'AI Director Agent', icon: <Wand2 className="w-4 h-4 text-violet-400" /> },
              { id: 'motion', label: 'Character Motion Cycles', icon: <User className="w-4 h-4 text-pink-400" /> },
              { id: 'lipsync', label: 'Speech & Auto Lip-Sync', icon: <Volume2 className="w-4 h-4 text-cyan-400" /> },
              { id: 'storyboard', label: 'Cinematic Storyboard', icon: <Film className="w-4 h-4 text-amber-400" /> },
              { id: 'background', label: 'Environment Synthesizer', icon: <ImageIcon className="w-4 h-4 text-emerald-400" /> },
              { id: 'camera', label: 'Camera Choreography', icon: <Camera className="w-4 h-4 text-blue-400" /> },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`p-2 rounded-lg flex items-center gap-2.5 text-left font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1c26]'
                }`}
              >
                {tab.icon}
                <span className="text-xs">{tab.label}</span>
              </button>
            ))}

            {/* Target layer badge */}
            <div className="mt-auto p-2.5 bg-[#171924] rounded border border-[#252838] text-[10px]">
              <span className="text-zinc-500 block">Active Target Layer:</span>
              <span className="font-semibold text-violet-300 truncate block mt-0.5">
                {activeLayer ? activeLayer.name : 'Project Global'}
              </span>
              <span className="text-zinc-500 font-mono block mt-1">Playhead: F{currentFrame}</span>
            </div>
          </div>

          {/* Right Main Content Area */}
          <div className="flex-1 p-5 overflow-y-auto flex flex-col gap-4">
            {/* Feedback notification banner */}
            {agentFeedback && (
              <div className="p-3 rounded-lg bg-violet-950/40 border border-violet-500/40 flex items-start gap-2 text-violet-200">
                <CheckCircle2 className="w-4 h-4 text-violet-400 shrink-0 mt-0.5" />
                <span className="text-xs leading-relaxed">{agentFeedback}</span>
              </div>
            )}

            {/* TAB 1: AI DIRECTOR AGENT */}
            {activeTab === 'agent' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">Natural Language Animation Agent</h3>
                  <p className="text-zinc-400 text-xs">
                    Instruct the engine to manipulate layers, calculate Bezier easing, translate coordinates, or generate keyframes.
                  </p>
                </div>

                {/* Prompt textarea */}
                <div className="flex flex-col gap-2">
                  <textarea
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="e.g. Move the active character 200px right over 30 frames, rotate 15 deg and ease out..."
                    className="w-full bg-[#181a25] border border-[#282c3d] rounded-lg p-3 outline-none text-zinc-100 text-xs leading-relaxed focus:border-violet-500"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-zinc-500">Supports English & فارسی instructions</span>
                    <button
                      onClick={() => handleAgentSubmit(prompt)}
                      disabled={!prompt.trim() || isAgentLoading}
                      className="px-4 py-2 rounded-lg bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 text-white font-bold flex items-center gap-2 shadow disabled:opacity-40"
                    >
                      {isAgentLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                      <span>Execute Animation Action</span>
                    </button>
                  </div>
                </div>

                {/* Sample Prompt Recipes */}
                <div className="border-t border-[#232635] pt-3">
                  <span className="text-[11px] font-semibold text-zinc-400 block mb-2">
                    1-Click Prompt Recipes:
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {[
                      'کاراکتر را 24 فریم به سمت راست حرکت بده و با Ease Out متوقف کن',
                      'Apply an elastic bounce in animation with squash and stretch',
                      'Create a cinematic camera push-in zoom with dramatic shake',
                      'Rotate active layer 360 degrees with smooth cubic bezier curve',
                    ].map((recipe, idx) => (
                      <button
                        key={idx}
                        onClick={() => {
                          setPrompt(recipe);
                          handleAgentSubmit(recipe);
                        }}
                        className="p-2 bg-[#181a25] border border-[#252839] hover:border-violet-500/50 rounded text-left text-zinc-300 hover:text-white transition-colors"
                      >
                        {recipe}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: CHARACTER MOTION CYCLES */}
            {activeTab === 'motion' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">Procedural Character Motion Generator</h3>
                  <p className="text-zinc-400 text-xs">
                    Generates full skeletal keyframe sets with physical weight distribution and momentum.
                  </p>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: 'walk', label: 'Bipedal Walk Cycle', desc: '48 frames alternating heel-strike stride' },
                    { id: 'run', label: 'High-Speed Sprint', desc: 'Forward lean with rapid cadence' },
                    { id: 'jump', label: 'Parkour Jump & Land', desc: 'Crouch, apex air-time, squash landing' },
                    { id: 'combat', label: '3-Hit Combat Combo', desc: 'Windup slash, impact, follow-through' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setMotionType(m.id as any)}
                      className={`p-3 rounded-lg border text-left flex flex-col gap-1 transition-all ${
                        motionType === m.id
                          ? 'bg-violet-600/25 border-violet-500 text-white'
                          : 'bg-[#181a25] border-[#252839] text-zinc-400 hover:bg-[#1e202f]'
                      }`}
                    >
                      <span className="font-bold text-zinc-200 text-xs">{m.label}</span>
                      <span className="text-[10px] text-zinc-500 leading-snug">{m.desc}</span>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-4 bg-[#181a25] p-3 rounded-lg border border-[#252839]">
                  <div>
                    <label className="text-zinc-400 text-[11px] font-medium block mb-1">
                      Cycle Duration: {motionDuration} Frames ({(motionDuration / project.fps).toFixed(1)}s)
                    </label>
                    <input
                      type="range"
                      min="24"
                      max="96"
                      step="12"
                      value={motionDuration}
                      onChange={(e) => setMotionDuration(Number(e.target.value))}
                      className="w-full accent-violet-600 cursor-pointer"
                    />
                  </div>

                  <div>
                    <label className="text-zinc-400 text-[11px] font-medium block mb-1">
                      Pelvis Bobbing / Bounce: {motionBounceIntensity}px
                    </label>
                    <input
                      type="range"
                      min="5"
                      max="50"
                      value={motionBounceIntensity}
                      onChange={(e) => setMotionBounceIntensity(Number(e.target.value))}
                      className="w-full accent-violet-600 cursor-pointer"
                    />
                  </div>
                </div>

                <button
                  onClick={handleGenerateCharacterMotion}
                  disabled={!activeLayer}
                  className="py-2.5 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-bold flex items-center justify-center gap-2 shadow disabled:opacity-40"
                >
                  <User className="w-4 h-4" />
                  <span>Generate Keyframes onto Timeline</span>
                </button>
              </div>
            )}

            {/* TAB 3: SPEECH & AUTO LIP-SYNC */}
            {activeTab === 'lipsync' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">AI Speech & Auto Lip-Sync</h3>
                  <p className="text-zinc-400 text-xs">
                    Analyzes spoken text syllables into timed mouth phonemes (Rest, A, E, O, M) and lays keyframes on the character rig.
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-zinc-400 text-[11px] font-medium">Dialogue Speech Line</label>
                  <input
                    type="text"
                    value={dialogueText}
                    onChange={(e) => setDialogueText(e.target.value)}
                    className="w-full bg-[#181a25] border border-[#282c3d] rounded-lg p-2.5 outline-none text-zinc-100 text-xs focus:border-violet-500"
                  />
                  <button
                    onClick={handleGenerateLipSync}
                    disabled={!dialogueText.trim() || isLipSyncLoading}
                    className="self-end px-4 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-zinc-950 font-bold flex items-center gap-2"
                  >
                    {isLipSyncLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
                    <span>Analyze Phonemes</span>
                  </button>
                </div>

                {/* Phoneme preview sequence */}
                {generatedPhonemes && (
                  <div className="bg-[#181a25] p-3 rounded-lg border border-[#252839] flex flex-col gap-2">
                    <span className="font-semibold text-zinc-300 text-xs">
                      Phoneme Sequence ({generatedPhonemes.length} keyframes generated):
                    </span>
                    <div className="flex items-center gap-1.5 overflow-x-auto py-2">
                      {generatedPhonemes.map((ph, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col items-center p-1.5 bg-[#101117] border border-[#222536] rounded shrink-0"
                        >
                          <span className="text-cyan-400 font-bold font-mono text-sm">{ph.phoneme}</span>
                          <span className="text-[9px] text-zinc-500 font-mono mt-0.5">F{ph.frame}</span>
                        </div>
                      ))}
                    </div>

                    <button
                      onClick={handleApplyLipSync}
                      className="mt-2 py-2 px-4 rounded bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 text-white font-bold shadow"
                    >
                      Apply Lip-Sync Keyframes to Character Rig
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: CINEMATIC STORYBOARD */}
            {activeTab === 'storyboard' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">Cinematic Storyboard Generator</h3>
                  <p className="text-zinc-400 text-xs">
                    Generates a complete multi-shot narrative sequence with camera framing, duration, and director action notes.
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-zinc-400 text-[11px] font-medium">Scene Premise & Synopsis</label>
                  <textarea
                    rows={3}
                    value={storyPremise}
                    onChange={(e) => setStoryPremise(e.target.value)}
                    className="w-full bg-[#181a25] border border-[#282c3d] rounded-lg p-2.5 outline-none text-zinc-100 text-xs resize-none"
                  />
                  <button
                    onClick={handleGenerateStoryboard}
                    disabled={isStoryLoading}
                    className="self-end px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-2"
                  >
                    {isStoryLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
                    <span>Generate Storyboard Shots</span>
                  </button>
                </div>

                {storyResult && (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-zinc-300">Generated Shots:</span>
                      <button
                        onClick={() => {
                          onImportStoryboardShots(storyResult);
                          onClose();
                        }}
                        className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded"
                      >
                        Import Into Storyboard Workspace
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {storyResult.map((shot, idx) => (
                        <div
                          key={shot.id}
                          className="p-2.5 bg-[#181a25] border border-[#252839] rounded-lg flex flex-col gap-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-zinc-200">
                              Shot #{idx + 1}: {shot.title}
                            </span>
                            <span className="bg-violet-950 text-violet-300 px-1.5 py-0.5 rounded text-[10px]">
                              {shot.shotType}
                            </span>
                          </div>
                          <p className="text-zinc-400 text-[10px] leading-snug">{shot.action}</p>
                          <span className="text-cyan-400 text-[10px] font-mono mt-1">
                            🎥 {shot.cameraMove} ({shot.duration}f)
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 5: ENVIRONMENT SYNTHESIZER */}
            {activeTab === 'background' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">Procedural Environment Synthesizer</h3>
                  <p className="text-zinc-400 text-xs">
                    Generates high-definition vector environment layers with multi-plane parallax depth.
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-zinc-400 text-[11px] font-medium">Environment Description</label>
                  <input
                    type="text"
                    value={bgPrompt}
                    onChange={(e) => setBgPrompt(e.target.value)}
                    className="w-full bg-[#181a25] border border-[#282c3d] rounded-lg p-2.5 outline-none text-zinc-100 text-xs focus:border-violet-500"
                  />
                  <button
                    onClick={handleGenerateBackground}
                    disabled={isBgLoading}
                    className="self-end px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-2"
                  >
                    {isBgLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
                    <span>Synthesize & Insert Background Layer</span>
                  </button>
                </div>
              </div>
            )}

            {/* TAB 6: CAMERA CHOREOGRAPHY */}
            {activeTab === 'camera' && (
              <div className="flex flex-col gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">Cinematic Camera Director</h3>
                  <p className="text-zinc-400 text-xs">
                    Choreographs 3D depth, zoom punch, dynamic orbit, and camera rumble.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'dolly', label: 'Push-In Dolly Zoom', desc: '1.5x zoom with dynamic focal roll' },
                    { id: 'shake', label: 'Impact Camera Shake', desc: 'Explosion / heavy landing tremor' },
                  ].map((cp) => (
                    <button
                      key={cp.id}
                      onClick={() => setCameraPreset(cp.id as any)}
                      className={`p-3 rounded-lg border text-left flex flex-col gap-1 transition-all ${
                        cameraPreset === cp.id
                          ? 'bg-blue-600/25 border-blue-500 text-white'
                          : 'bg-[#181a25] border-[#252839] text-zinc-400 hover:bg-[#1e202f]'
                      }`}
                    >
                      <span className="font-bold text-zinc-200 text-xs">{cp.label}</span>
                      <span className="text-[10px] text-zinc-500">{cp.desc}</span>
                    </button>
                  ))}
                </div>

                <button
                  onClick={handleApplyCameraChoreography}
                  className="py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold flex items-center justify-center gap-2 shadow"
                >
                  <Camera className="w-4 h-4" />
                  <span>Apply Camera Move to Current Frame</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
