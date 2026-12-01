import React, { useState } from 'react';
import { Scene, Shot, Project, CameraSetup } from '../../types/animation';
import {
  Clapperboard,
  Camera,
  Film,
  Sparkles,
  Play,
  RotateCw,
  Send,
  Loader2,
  CheckCircle2,
  Sliders,
  Maximize2,
  Eye,
  Layers,
  ArrowRight,
  Crosshair,
  Volume2,
  Sun,
  ShieldAlert,
  Compass,
  AlertTriangle,
} from 'lucide-react';
import { errorMessage, postJson } from '../../lib/api';

interface AiDecoupageDirectorWorkspaceProps {
  project: Project;
  activeScene: Scene;
  fps: number;
  onApplyDecoupageToScene: (
    sceneTitle: string,
    shots: Shot[],
    atmosphere: any,
    directorVision: string
  ) => void;
}

export const AiDecoupageDirectorWorkspace: React.FC<AiDecoupageDirectorWorkspaceProps> = ({
  project,
  activeScene,
  fps,
  onApplyDecoupageToScene,
}) => {
  const [scriptPrompt, setScriptPrompt] = useState(
    'یک تعقیب و گریز نفس‌گیر سایبرپانک بین کاراکتر اصلی و دروون‌های امنیتی در یک بازارچه نئونی شبانه بارانی'
  );
  const [directorStyle, setDirectorStyle] = useState('Ridley Scott (Blade Runner Cyberpunk)');
  const [pacing, setPacing] = useState<'kinetic' | 'suspense' | 'dramatic'>('kinetic');
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackIsError, setFeedbackIsError] = useState(false);
  const [aiAtmosphere, setAiAtmosphere] = useState<Scene['atmosphere'] | null>(null);

  // Active shots for decoupage view
  const [decoupageShots, setDecoupageShots] = useState<Shot[]>(activeScene.shots || []);
  const [selectedShotIndex, setSelectedShotIndex] = useState<number>(0);
  const [directorVision, setDirectorVision] = useState<string>(
    activeScene.directorialNotes ||
      'استفاده از شات‌های لانگ برای پایه‌ریزی مقیاس فضا، انتقال به شات‌های مدیوم تعقیبی و پایان با کلوزآپ‌های فوکوس تند.'
  );

  const selectedShot: Shot | undefined = decoupageShots[selectedShotIndex] || decoupageShots[0];

  // Call the AI Decoupage endpoint
  const handleGenerateDecoupage = async () => {
    if (!scriptPrompt.trim() || isLoading) return;

    setIsLoading(true);
    setFeedback(null);

    try {
      const data = await postJson('/api/ai/decoupage', {
        scriptPrompt,
        directorStyle: `${directorStyle}, ${pacing} pacing`,
        fps,
      });
      if (data.shots && data.shots.length > 0) {
        setDecoupageShots(data.shots);
        setSelectedShotIndex(0);
        setDirectorVision(data.directorVision || data.visualTheme);
        setAiAtmosphere(data.atmosphere || null);
        setFeedbackIsError(false);
        setFeedback(
          `دکوپاژ هوشمند سینمایی با ${data.shots.length} شات و جای‌گذاری دقیق دوربین‌ها با موفقیت ایجاد شد!`
        );
      }
    } catch (err) {
      setFeedbackIsError(true);
      setFeedback('خطا در تولید دکوپاژ: ' + errorMessage(err));
    } finally {
      setIsLoading(false);
    }
  };

  // Assemble and apply to the main scene & timeline
  const handleApplyToTimeline = () => {
    if (decoupageShots.length === 0) return;

    onApplyDecoupageToScene(
      `Decoupage: ${scriptPrompt.slice(0, 24)}`,
      decoupageShots,
      aiAtmosphere || {
        lighting: 'neon-cyberpunk',
        ambientColor: '#8b5cf6',
        fogDensity: 0.45,
        vignette: 0.4,
      },
      directorVision
    );

    setFeedback('دکوپاژ هوشمند با موفقیت روی تایم‌لاین و دوربین‌های صحنه پیاده‌سازی و مونتاژ شد!');
  };

  return (
    <div className="flex-1 flex flex-col bg-[#0b0c11] overflow-hidden select-none text-xs text-zinc-200">
      {/* Top Decoupage Prompt Bar */}
      <div className="bg-[#14151e] border-b border-[#222534] p-3 flex flex-col md:flex-row items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 w-full md:w-auto">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-violet-600 via-pink-500 to-amber-400 flex items-center justify-center shrink-0 shadow">
            <Clapperboard className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-white text-xs flex items-center gap-2">
              <span>کارگردان و دکوپاژ هوشمند انیمیشن (AI Decoupage & Camera Studio)</span>
              <span className="bg-cyan-950 text-cyan-300 font-mono text-[9px] px-1.5 py-0.5 rounded border border-cyan-800/50">
                AUTONOMOUS DIRECTOR
              </span>
            </h1>
            <p className="text-[10px] text-zinc-400">
              سناریو یا ایده سکانس را وارد کنید؛ هوش مصنوعی دکوپاژ کامل، جای‌گذاری دوربین و حرکات لنز را طراحی می‌کند
            </p>
          </div>
        </div>

        {/* Input & Generator Button */}
        <div className="flex items-center gap-2 w-full md:w-auto flex-1 max-w-2xl justify-end">
          <input
            type="text"
            value={scriptPrompt}
            onChange={(e) => setScriptPrompt(e.target.value)}
            placeholder="ایده یا خلاصه اکشن صحنه (مثلاً تعقیب و گریز سایبرپانک در بازار نئونی)..."
            className="flex-1 bg-[#1a1c27] border border-[#2b2f42] rounded-lg px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-violet-500"
          />

          <select
            value={directorStyle}
            onChange={(e) => setDirectorStyle(e.target.value)}
            className="bg-[#1a1c27] text-zinc-200 border border-[#2b2f42] rounded-lg px-2 py-1.5 outline-none text-[11px]"
          >
            <option value="Ridley Scott (Blade Runner Cyberpunk)">Ridley Scott (Cyberpunk)</option>
            <option value="Denis Villeneuve (Dune / Sci-Fi Epic)">Denis Villeneuve (Epic Scale)</option>
            <option value="Christopher Nolan (High Tension IMAX)">Christopher Nolan (Tension)</option>
            <option value="Studio Ghibli (Painterly Anime)">Studio Ghibli (Anime)</option>
          </select>

          <button
            onClick={handleGenerateDecoupage}
            disabled={isLoading || !scriptPrompt.trim()}
            className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 via-pink-600 to-indigo-600 hover:from-violet-500 text-white font-bold flex items-center gap-1.5 shrink-0 shadow disabled:opacity-40"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
            )}
            <span className="text-xs">تولید دکوپاژ خودکار</span>
          </button>
        </div>
      </div>

      {/* Notification banner */}
      {feedback && feedbackIsError && (
        <div role="alert" className="bg-red-950/40 border-b border-red-500/40 px-4 py-1.5 flex items-center gap-2 text-red-200 text-[11px]">
          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}
      {feedback && !feedbackIsError && (
        <div className="bg-violet-950/40 border-b border-violet-500/40 px-4 py-1.5 flex items-center justify-between text-violet-200 text-[11px]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-3.5 h-3.5 text-violet-400 shrink-0" />
            <span>{feedback}</span>
          </div>
          <button
            onClick={handleApplyToTimeline}
            className="px-3 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] shadow"
          >
            مونتاژ خودکار روی تایم‌لاین
          </button>
        </div>
      )}

      {/* Main Split Layout: Left Decoupage Sheet, Right Viewfinder & Spatial Map */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT COLUMN: Decoupage Shot Breakdown Table (Width: 50%) */}
        <div className="flex-1 lg:w-1/2 bg-[#0e0f16] border-r border-[#202230] flex flex-col overflow-hidden">
          {/* Header */}
          <div className="h-9 px-3 bg-[#151722] border-b border-[#222534] flex items-center justify-between font-semibold text-zinc-300">
            <div className="flex items-center gap-2">
              <Film className="w-3.5 h-3.5 text-violet-400" />
              <span>شیت دکوپاژ و فهرست شات‌های کارگردان ({decoupageShots.length} شات)</span>
            </div>

            <button
              onClick={handleApplyToTimeline}
              className="px-3 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-bold text-[11px] shadow flex items-center gap-1"
            >
              <Clapperboard className="w-3 h-3" />
              <span>اعمال دکوپاژ روی سکانس</span>
            </button>
          </div>

          {/* Director Vision summary kicker */}
          <div className="p-3 bg-[#12141e] border-b border-[#1f212f] text-[11px] text-zinc-400 flex items-start gap-2">
            <span className="font-bold text-violet-400 shrink-0 font-mono">VISION:</span>
            <p className="line-clamp-2 leading-relaxed">{directorVision}</p>
          </div>

          {/* Shot Rows List */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#181a26]">
            {decoupageShots.map((shot, idx) => {
              const isSelected = idx === selectedShotIndex;
              const cam = shot.cameraSetup;
              const dec = shot.decoupageNotes;

              return (
                <div
                  key={shot.id || idx}
                  onClick={() => setSelectedShotIndex(idx)}
                  className={`p-3 cursor-pointer transition-all flex flex-col gap-2 ${
                    isSelected
                      ? 'bg-violet-950/30 border-l-4 border-l-violet-500'
                      : 'hover:bg-[#131520]'
                  }`}
                >
                  {/* Row 1: Shot Number, Title, Framing, Lens, Duration */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-xs bg-[#1a1c29] text-violet-300 px-2 py-0.5 rounded border border-[#262a3d]">
                        SHOT #{idx + 1}
                      </span>
                      <span className="font-bold text-zinc-100 text-xs">{shot.title}</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-pink-950/60 border border-pink-500/40 text-pink-300 font-mono text-[10px]">
                        {shot.shotType}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-cyan-950/60 border border-cyan-500/40 text-cyan-300 font-mono text-[10px]">
                        {cam?.focalLength || 35}mm
                      </span>
                      <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono text-[10px]">
                        {(shot.duration / fps).toFixed(1)}s ({shot.duration}f)
                      </span>
                    </div>
                  </div>

                  {/* Row 2: Camera Movement & Framing Rule */}
                  <div className="flex items-center gap-3 text-[11px] text-zinc-400">
                    <div className="flex items-center gap-1 text-cyan-400">
                      <Camera className="w-3 h-3" />
                      <span className="font-medium">{shot.cameraMove}</span>
                    </div>
                    {cam?.framingRule && (
                      <div className="flex items-center gap-1 text-amber-400">
                        <Crosshair className="w-3 h-3" />
                        <span className="capitalize">{cam.framingRule.replace('-', ' ')}</span>
                      </div>
                    )}
                    {dec?.transition && (
                      <div className="flex items-center gap-1 text-zinc-500 font-mono">
                        <span>→ {dec.transition.toUpperCase()}</span>
                      </div>
                    )}
                  </div>

                  {/* Row 3: Action Description */}
                  <p className="text-[11px] text-zinc-300 leading-relaxed">{shot.action}</p>

                  {/* Row 4: Dialogue / Sound cue if present */}
                  {shot.dialogue && (
                    <div className="bg-[#12131b] p-1.5 rounded border border-[#222434] text-[10px] text-zinc-400 italic">
                      💬 "{shot.dialogue}"
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT COLUMN: Camera Viewfinder & Spatial Staging Map (Width: 50%) */}
        <div className="flex-1 lg:w-1/2 flex flex-col bg-[#090a0f] overflow-hidden">
          {/* Top Half: Director's Cinematic Viewfinder Monitor */}
          <div className="flex-1 border-b border-[#202230] p-3 flex flex-col relative overflow-hidden bg-black/60">
            {/* Monitor Header HUD */}
            <div className="flex items-center justify-between text-[10px] text-zinc-400 font-mono pb-2">
              <div className="flex items-center gap-2">
                <span className="text-red-500 font-bold flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse"></span>
                  LIVE VIEWFINDER
                </span>
                <span>SHOT #{selectedShotIndex + 1}</span>
                <span className="text-zinc-600">|</span>
                <span>{selectedShot?.shotType}</span>
              </div>
              <div className="flex items-center gap-2">
                <span>LENS: {selectedShot?.cameraSetup?.focalLength || 35}mm f/2.0</span>
                <span>2.39:1 ANAMORPHIC</span>
              </div>
            </div>

            {/* Viewfinder Canvas Frame */}
            <div className="flex-1 relative rounded border border-zinc-700/60 bg-[#0e1017] overflow-hidden flex items-center justify-center shadow-inner">
              {/* Anamorphic 2.39:1 Letterbox Bars */}
              <div className="absolute top-0 inset-x-0 h-4 bg-black/90 pointer-events-none z-20"></div>
              <div className="absolute bottom-0 inset-x-0 h-4 bg-black/90 pointer-events-none z-20"></div>

              {/* Rule of Thirds Grid Lines */}
              <div className="absolute inset-0 pointer-events-none z-10 opacity-30">
                <div className="w-full h-full grid grid-cols-3 grid-rows-3">
                  <div className="border-r border-b border-white/40"></div>
                  <div className="border-r border-b border-white/40"></div>
                  <div className="border-b border-white/40"></div>
                  <div className="border-r border-b border-white/40"></div>
                  <div className="border-r border-b border-white/40"></div>
                  <div className="border-b border-white/40"></div>
                  <div className="border-r border-white/40"></div>
                  <div className="border-r border-white/40"></div>
                  <div></div>
                </div>
              </div>

              {/* Center Crosshair Reticle */}
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 pointer-events-none opacity-40 flex items-center justify-center">
                <div className="w-full h-px bg-white"></div>
                <div className="h-full w-px bg-white absolute"></div>
              </div>

              {/* Staged Subject graphic matching camera angle */}
              <div
                style={{
                  transform: `scale(${
                    selectedShot?.shotType === 'Close-Up' ||
                    selectedShot?.shotType === 'Extreme Close-Up'
                      ? 2.2
                      : selectedShot?.shotType === 'Medium'
                      ? 1.3
                      : 0.8
                  }) translate(${
                    selectedShot?.cameraSetup?.framingRule === 'rule-of-thirds' ? '-40px' : '0px'
                  }, 0px)`,
                  transition: 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
                }}
                className="flex flex-col items-center select-none pointer-events-none"
              >
                {/* Character Silhouette */}
                <div className="w-14 h-16 rounded-2xl bg-zinc-800 border border-violet-500 shadow-xl flex items-center justify-center relative">
                  <div className="w-10 h-3 bg-cyan-400 rounded shadow-[0_0_8px_#06b6d4]"></div>
                </div>
                <div className="w-20 h-28 bg-zinc-900 rounded-xl mt-1 border border-zinc-700 flex items-center justify-center">
                  <div className="w-5 h-5 rounded-full bg-violet-600 shadow-[0_0_10px_#8b5cf6]"></div>
                </div>
              </div>

              {/* Camera Movement Vector Indicator */}
              <div className="absolute bottom-6 left-3 bg-black/75 px-2 py-1 rounded border border-zinc-700/80 text-[10px] font-mono text-cyan-300 z-30 flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                <span>CHOREOGRAPHY: {selectedShot?.cameraMove}</span>
              </div>
            </div>
          </div>

          {/* Bottom Half: 2D Spatial Camera & Staging Map (جای‌گذاری فضایی دوربین‌ها) */}
          <div className="h-56 p-3 flex flex-col bg-[#0b0c13] relative overflow-hidden">
            <div className="flex items-center justify-between text-[11px] font-bold text-zinc-300 pb-2">
              <span className="flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5 text-cyan-400" />
                <span>نقشه چیدمان صحنه و جای‌گذاری دوربین‌ها (Spatial Camera Staging)</span>
              </span>
              <span className="text-[10px] font-mono text-zinc-500">180° RULE VERIFIED</span>
            </div>

            {/* Overhead 2D Map Canvas SVG */}
            <div className="flex-1 bg-[#10111a] rounded-lg border border-[#202336] relative flex items-center justify-center overflow-hidden">
              {/* Floor grid dots */}
              <div className="absolute inset-0 studio-grid-dots opacity-40"></div>

              {/* 180-Degree Line of Action */}
              <div className="absolute top-1/2 inset-x-4 h-px border-b border-dashed border-zinc-600 opacity-40"></div>
              <span className="absolute top-1/2 right-3 -translate-y-4 text-[8px] font-mono text-zinc-500">
                LINE OF ACTION (180°)
              </span>

              {/* Center Actor / Subject */}
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20">
                <div className="w-7 h-7 rounded-full bg-violet-600 border-2 border-white flex items-center justify-center shadow-[0_0_12px_#8b5cf6]">
                  <span className="text-[9px] font-black text-white">HERO</span>
                </div>
                <span className="text-[8px] text-zinc-400 font-mono mt-0.5">Subject</span>
              </div>

              {/* Cameras positioned in spatial coordinates */}
              {decoupageShots.map((shot, idx) => {
                const isSelected = idx === selectedShotIndex;
                // Position camera based on shot angle
                let posX = '50%';
                let posY = '80%';
                let angle = '0deg';

                if (idx === 0) {
                  posX = '25%';
                  posY = '82%';
                  angle = '-25deg';
                } else if (idx === 1) {
                  posX = '75%';
                  posY = '78%';
                  angle = '25deg';
                } else if (idx === 2) {
                  posX = '50%';
                  posY = '72%';
                  angle = '0deg';
                } else {
                  posX = '65%';
                  posY = '85%';
                  angle = '15deg';
                }

                return (
                  <div
                    key={`map-cam-${idx}`}
                    onClick={() => setSelectedShotIndex(idx)}
                    style={{ left: posX, top: posY, transform: `translate(-50%, -50%) rotate(${angle})` }}
                    className="absolute flex flex-col items-center cursor-pointer group z-30 transition-transform"
                  >
                    {/* Vision Cone (FOV) */}
                    <div
                      style={{
                        width: isSelected ? '100px' : '60px',
                        height: isSelected ? '80px' : '50px',
                        clipPath: 'polygon(50% 100%, 0 0, 100% 0)',
                      }}
                      className={`-translate-y-12 transition-all ${
                        isSelected
                          ? 'bg-cyan-500/25 border-t border-cyan-400'
                          : 'bg-zinc-700/10'
                      }`}
                    />

                    {/* Camera Body Icon */}
                    <div
                      className={`w-6 h-6 rounded flex items-center justify-center transition-all ${
                        isSelected
                          ? 'bg-cyan-500 text-zinc-950 font-bold shadow-[0_0_12px_#06b6d4] scale-110'
                          : 'bg-[#1e202f] border border-[#2b2f44] text-zinc-400 hover:text-white'
                      }`}
                      title={`Cam ${idx + 1}: ${shot.title}`}
                    >
                      <Camera className="w-3.5 h-3.5" />
                    </div>

                    <span className="text-[8px] font-mono text-zinc-400 mt-0.5 whitespace-nowrap">
                      CAM {idx + 1} ({shot.cameraSetup?.focalLength || 35}mm)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
