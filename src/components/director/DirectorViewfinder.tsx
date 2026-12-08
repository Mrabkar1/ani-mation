import React, { useState } from 'react';
import { Layer, SceneAtmosphere, SceneLens, Shot } from '../../types/animation';
import { getGlobalLayerTransform } from '../../engine/animationEngine';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Crosshair,
  Lock,
  Unlock,
  Compass,
  Grid,
  Shield,
  Sparkles,
  Focus,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

export type AspectPreset = '2.39:1' | '16:9' | '1.85:1' | '9:16';
export type GuideMode = 'thirds' | 'golden' | 'crosshair' | 'safe';

interface ShotTiming {
  shot: Shot;
  index: number;
  startFrame: number;
  endFrame: number;
}

interface DirectorViewfinderProps {
  shots: ShotTiming[];
  selectedShotIndex: number;
  selectedShot?: ShotTiming;
  layers: Layer[];
  canvasWidth: number;
  canvasHeight: number;
  fps: number;
  currentFrame: number;
  isPlaying: boolean;
  followPlayhead: boolean;
  onToggleFollowPlayhead: () => void;
  onTogglePlay: () => void;
  onSelectShot: (index: number) => void;
  onSeekFrame: (frame: number) => void;
  atmosphere?: SceneAtmosphere;
  lens?: SceneLens;
}

function formatTimecode(frame: number, fps: number): string {
  const safeFps = Math.max(1, fps);
  const totalSeconds = frame / safeFps;
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const remFrames = Math.floor(frame % safeFps);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}:${String(remFrames).padStart(2, '0')}`;
}

export const DirectorViewfinder: React.FC<DirectorViewfinderProps> = ({
  shots,
  selectedShotIndex,
  selectedShot,
  layers,
  canvasWidth,
  canvasHeight,
  fps,
  currentFrame,
  isPlaying,
  followPlayhead,
  onToggleFollowPlayhead,
  onTogglePlay,
  onSelectShot,
  onSeekFrame,
  atmosphere,
  lens,
}) => {
  const { t } = useI18n();
  const [aspect, setAspect] = useState<AspectPreset>('2.39:1');
  const [guides, setGuides] = useState<Record<GuideMode, boolean>>({
    thirds: true,
    golden: false,
    crosshair: true,
    safe: false,
  });

  const toggleGuide = (g: GuideMode) => {
    setGuides((prev) => ({ ...prev, [g]: !prev[g] }));
  };

  const shotData = selectedShot?.shot;
  const cam = shotData?.cameraSetup;
  const focalLength = cam?.focalLength || lens?.focalLength || 35;
  const aperture = cam?.aperture || lens?.aperture || 2.8;
  const movementType = cam?.movementType || 'static';
  const framingRule = cam?.framingRule || 'rule-of-thirds';

  // Local normalized progress 0..1 within the active shot range
  const shotStart = selectedShot?.startFrame ?? 0;
  const shotDuration = Math.max(1, shotData?.duration ?? 48);
  const rawProgress = (currentFrame - shotStart) / shotDuration;
  const progress = Math.max(0, Math.min(1, rawProgress));
  // Smooth ease-in-out curve for camera preview motion
  const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;

  // Base zoom from shotType + focal length optical compression
  const shotTypeZoom =
    shotData?.shotType === 'Extreme Close-Up'
      ? 2.05
      : shotData?.shotType === 'Close-Up'
      ? 1.65
      : shotData?.shotType === 'Over-the-Shoulder'
      ? 1.35
      : shotData?.shotType === 'Medium'
      ? 1.18
      : shotData?.shotType === 'Crane'
      ? 0.92
      : 0.96;

  const lensFactor = Math.max(0.75, Math.min(1.6, focalLength / 35));
  let camZoom = shotTypeZoom * (0.85 + (lensFactor - 1) * 0.28);
  let camX = 0;
  let camY = 0;
  let camRot = 0;

  // Dynamic camera choreography simulation over shot progress
  switch (movementType) {
    case 'dolly-in':
      camZoom *= 1 + eased * 0.24;
      break;
    case 'dolly-out':
      camZoom *= 1.22 - eased * 0.22;
      break;
    case 'pan':
      camX += (eased - 0.5) * 90;
      break;
    case 'tilt':
      camY += (eased - 0.5) * 55;
      break;
    case 'crane-up':
      camY -= eased * 48;
      camZoom *= 1 - eased * 0.08;
      break;
    case 'crane-down':
      camY += (eased - 0.3) * 44;
      camZoom *= 0.94 + eased * 0.1;
      break;
    case 'tracking':
      camX += (0.5 - eased) * 75;
      break;
    case 'whip-pan':
      camX += (eased < 0.7 ? eased * 18 : 12.6 + (eased - 0.7) * 280) - 45;
      break;
    case 'handheld':
      camX += Math.sin(currentFrame * 0.45) * 5;
      camY += Math.cos(currentFrame * 0.62) * 4;
      camRot += Math.sin(currentFrame * 0.33) * 0.9;
      break;
    default:
      break;
  }

  // Framing rule composition bias
  if (framingRule === 'rule-of-thirds') camX -= 32;
  else if (framingRule === 'golden-ratio') camX -= 22;
  else if (framingRule === 'lead-room') camX += 38;
  else if (framingRule === 'dutch-angle') camRot += -7;

  // Compute stage scale to fit viewfinder neatly (460x260 preview footprint inside responsive frame)
  const previewScale = 0.46;
  const dofBlurPx =
    lens?.depthOfField && aperture <= 2.2 ? (2.4 - aperture) * 1.1 : 0;

  return (
    <div className="flex-1 min-h-[250px] border-b border-[#353C46] p-3 flex flex-col bg-[#202329] overflow-hidden">
      {/* Top Monitor Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-bold text-[#E4E8EE] whitespace-nowrap">
            {t('liveViewfinder')}
          </span>
          <span className="text-[#656E7D]">·</span>
          <span className="font-mono tabular-nums text-[11px] text-[#89A2CE] whitespace-nowrap">
            {t('shotLabelUpper', { num: selectedShotIndex + 1 })}
            {shots.length > 0 ? `/${shots.length}` : ''}
          </span>
          {shotData && (
            <>
              <span className="text-[#656E7D] hidden sm:inline">·</span>
              <span className="text-[11px] text-[#D5DAE2] truncate max-w-[160px] hidden sm:inline">
                {shotData.title}
              </span>
            </>
          )}
        </div>

        {/* Aspect Ratio & Guide Toggles */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* Aspect Ratio Switcher */}
          <div className="flex items-center bg-[#292E36] border border-[#353C46] rounded p-0.5">
            {(['2.39:1', '16:9', '1.85:1', '9:16'] as AspectPreset[]).map((ar) => (
              <button
                key={ar}
                onClick={() => setAspect(ar)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums transition-colors whitespace-nowrap ${
                  aspect === ar
                    ? 'bg-[#4B6B9B] text-[#F1F5FA] font-semibold'
                    : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
                }`}
              >
                {ar}
              </button>
            ))}
          </div>

          {/* Guide Overlays */}
          <div className="flex items-center bg-[#292E36] border border-[#353C46] rounded p-0.5 gap-0.5">
            <button
              onClick={() => toggleGuide('thirds')}
              title={t('guideThirds')}
              className={`px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 transition-colors whitespace-nowrap ${
                guides.thirds ? 'bg-[#4B6B9B]/30 text-[#89A2CE]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
              }`}
            >
              <Grid className="w-3 h-3" />
              <span className="hidden xl:inline">{t('guideThirds')}</span>
            </button>
            <button
              onClick={() => toggleGuide('golden')}
              title={t('guideGolden')}
              className={`px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 transition-colors whitespace-nowrap ${
                guides.golden ? 'bg-[#C9AD7D]/20 text-[#C9AD7D]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span className="hidden xl:inline">{t('guideGolden')}</span>
            </button>
            <button
              onClick={() => toggleGuide('crosshair')}
              title={t('guideCrosshair')}
              className={`px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 transition-colors whitespace-nowrap ${
                guides.crosshair ? 'bg-[#B194BF]/20 text-[#B194BF]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
              }`}
            >
              <Crosshair className="w-3 h-3" />
            </button>
            <button
              onClick={() => toggleGuide('safe')}
              title={t('guideSafe')}
              className={`px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 transition-colors whitespace-nowrap ${
                guides.safe ? 'bg-[#85AFA1]/20 text-[#85AFA1]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
              }`}
            >
              <Shield className="w-3 h-3" />
            </button>
          </div>

          {/* Lock to Playhead Toggle */}
          <button
            onClick={onToggleFollowPlayhead}
            className={`px-2 py-1 rounded border text-[10px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
              followPlayhead
                ? 'bg-[#4B6B9B]/25 border-[#89A2CE]/55 text-[#D5DAE2]'
                : 'bg-[#292E36] border-[#353C46] text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            {followPlayhead ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            <span>{t('lockPlayheadLabel')}</span>
          </button>
        </div>
      </div>

      {/* Viewfinder Frame (neutral achromatic surround & stage for True-Color Preview) */}
      <div
        dir="ltr"
        className="flex-1 relative rounded-md border border-[#353C46] bg-[#141518] overflow-hidden flex items-center justify-center shadow-inner"
      >
        {/* Scaled Live Stage Layer Stack */}
        <div
          style={{
            width: canvasWidth,
            height: canvasHeight,
            transform: `scale(${previewScale * camZoom}) translate(${camX}px, ${camY}px) rotate(${camRot}deg)`,
            transformOrigin: 'center center',
            transition: isPlaying ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
          }}
          className="relative bg-[#18191D] shrink-0 overflow-hidden border border-white/5"
        >
          {/* Subtle studio grid */}
          <div className="absolute inset-0 studio-grid-bg opacity-25 pointer-events-none" />

          {/* Live Layers */}
          {layers.length > 0 ? (
            layers.map((layer) => {
              if (!layer.visible) return null;
              const lt = getGlobalLayerTransform(layer, layers, currentFrame);
              const isBg = layer.id.includes('bg') || layer.id.includes('grid');
              const blurStr = isBg && dofBlurPx > 0 ? ` blur(${dofBlurPx.toFixed(1)}px)` : '';
              const effectsFilter = layer.effects
                .filter((eff) => eff.enabled)
                .map((eff) => {
                  if (eff.type === 'blur') return `blur(${eff.intensity * 10}px)`;
                  if (eff.type === 'glow')
                    return `drop-shadow(0 0 ${eff.intensity * 12}px ${layer.fill || '#8b5cf6'})`;
                  return '';
                })
                .join(' ');

              return (
                <div
                  key={layer.id}
                  style={{
                    position: 'absolute',
                    left: `${lt.x}px`,
                    top: `${lt.y}px`,
                    transform: `translate(-${lt.anchorX * 100}%, -${lt.anchorY * 100}%) rotate(${lt.rotation}deg) scale(${lt.scaleX}, ${lt.scaleY})`,
                    opacity: lt.opacity,
                    mixBlendMode: layer.blendMode as any,
                    filter: `${effectsFilter}${blurStr}`.trim() || undefined,
                  }}
                >
                  {renderPreviewLayer(layer, currentFrame)}
                </div>
              );
            })
          ) : (
            /* Clean blocking rig silhouette when scene has no custom layers yet */
            <div className="w-full h-full flex flex-col items-center justify-center relative">
              <div className="flex flex-col items-center">
                <div className="w-16 h-18 rounded-2xl bg-zinc-800 border border-[#89A2CE]/80 shadow-xl flex items-center justify-center">
                  <div className="w-11 h-3 bg-cyan-400 rounded shadow-[0_0_8px_#06b6d4]" />
                </div>
                <div className="w-24 h-32 bg-zinc-900 rounded-xl mt-1.5 border border-zinc-700 flex items-center justify-center">
                  <div className="w-6 h-6 rounded-full bg-[#4B6B9B] shadow-[0_0_10px_#4B6B9B]" />
                </div>
              </div>
              <span className="mt-4 text-xs text-zinc-400 font-sans bg-black/50 px-3 py-1 rounded">
                {t('emptyStageNotice')}
              </span>
            </div>
          )}
        </div>

        {/* Atmospheric Volumetric Fog Tint */}
        {atmosphere && atmosphere.fogDensity > 0 && (
          <div
            className="absolute inset-0 pointer-events-none z-10"
            style={{
              backgroundColor: atmosphere.ambientColor,
              opacity: atmosphere.fogDensity * 0.22,
              mixBlendMode: 'screen',
            }}
          />
        )}

        {/* Cinematic Vignette */}
        {atmosphere && atmosphere.vignette > 0 && (
          <div
            className="absolute inset-0 pointer-events-none z-10"
            style={{
              boxShadow: `inset 0 0 ${Math.round(atmosphere.vignette * 140)}px rgba(0,0,0,0.88)`,
            }}
          />
        )}

        {/* Aspect Ratio Letterbox / Pillarbox Masks */}
        {aspect === '2.39:1' && (
          <>
            <div className="absolute top-0 inset-x-0 h-5 bg-black/95 pointer-events-none z-20 border-b border-white/10" />
            <div className="absolute bottom-0 inset-x-0 h-5 bg-black/95 pointer-events-none z-20 border-t border-white/10" />
          </>
        )}
        {aspect === '1.85:1' && (
          <>
            <div className="absolute top-0 inset-x-0 h-2 bg-black/90 pointer-events-none z-20" />
            <div className="absolute bottom-0 inset-x-0 h-2 bg-black/90 pointer-events-none z-20" />
          </>
        )}
        {aspect === '9:16' && (
          <>
            <div className="absolute inset-y-0 left-0 w-[30%] bg-black/90 pointer-events-none z-20 border-r border-white/15" />
            <div className="absolute inset-y-0 right-0 w-[30%] bg-black/90 pointer-events-none z-20 border-l border-white/15" />
          </>
        )}

        {/* Rule of Thirds Grid */}
        {guides.thirds && (
          <div className="absolute inset-0 pointer-events-none z-20 opacity-25">
            <div className="w-full h-full grid grid-cols-3 grid-rows-3">
              <div className="border-r border-b border-white/60" />
              <div className="border-r border-b border-white/60" />
              <div className="border-b border-white/60" />
              <div className="border-r border-b border-white/60" />
              <div className="border-r border-b border-white/60" />
              <div className="border-b border-white/60" />
              <div className="border-r border-white/60" />
              <div className="border-r border-white/60" />
              <div />
            </div>
          </div>
        )}

        {/* Golden Ratio Phi Grid */}
        {guides.golden && (
          <div className="absolute inset-0 pointer-events-none z-20 opacity-30">
            <div className="absolute inset-y-0 left-[38.2%] w-px bg-amber-400" />
            <div className="absolute inset-y-0 left-[61.8%] w-px bg-amber-400" />
            <div className="absolute inset-x-0 top-[38.2%] h-px bg-amber-400" />
            <div className="absolute inset-x-0 top-[61.8%] h-px bg-amber-400" />
          </div>
        )}

        {/* Safe Zones */}
        {guides.safe && (
          <div className="absolute inset-0 pointer-events-none z-20">
            <div className="absolute inset-[6%] border border-dashed border-cyan-400/40" />
            <div className="absolute inset-[12%] border border-dashed border-amber-400/40" />
          </div>
        )}

        {/* Center Crosshair */}
        {guides.crosshair && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 pointer-events-none z-20 opacity-45 flex items-center justify-center">
            <div className="w-full h-px bg-white" />
            <div className="h-full w-px bg-white absolute" />
          </div>
        )}

        {/* Top Optical Telemetry Strip */}
        <div className="absolute top-2 left-3 right-3 flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-200/90 z-30 pointer-events-none">
          <div className="bg-black/70 px-2 py-0.5 rounded border border-white/10 flex items-center gap-2">
            <span>{focalLength}mm</span>
            <span className="text-zinc-500">·</span>
            <span>f/{aperture.toFixed(1)}</span>
            {lens?.depthOfField && (
              <>
                <span className="text-zinc-500">·</span>
                <span className="text-cyan-300 flex items-center gap-1">
                  <Focus className="w-2.5 h-2.5" />
                  DOF
                </span>
              </>
            )}
          </div>

          <div className="bg-black/70 px-2 py-0.5 rounded border border-white/10 flex items-center gap-2">
            <span>TC {formatTimecode(currentFrame, fps)}</span>
            <span className="text-zinc-500">·</span>
            <span className="text-[#89A2CE]">F{currentFrame}</span>
          </div>
        </div>

        {/* Bottom Choreography & Dialogue Scrim */}
        <div className="absolute bottom-2 left-3 right-3 flex flex-col gap-1 z-30 pointer-events-none">
          {shotData?.dialogue && (
            <div className="mx-auto max-w-[85%] bg-black/80 px-3 py-1 rounded border border-white/10 text-[11px] text-amber-100 text-center" dir="auto">
              &ldquo;{shotData.dialogue}&rdquo;
            </div>
          )}
          <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300">
            <div className="bg-black/75 px-2 py-0.5 rounded border border-zinc-700/80 flex items-center gap-1.5">
              <Compass className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[240px]" dir="auto">
                {shotData?.cameraMove || movementType}
              </span>
            </div>
            {selectedShot && (
              <div className="bg-black/75 px-2 py-0.5 rounded border border-zinc-700/80 text-zinc-300 tabular-nums">
                F{selectedShot.startFrame}–F{selectedShot.endFrame}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Transport & Shot Stepping Bar */}
      <div className="pt-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            onClick={() => {
              if (shots.length === 0) return;
              const prevIdx = Math.max(0, selectedShotIndex - 1);
              onSelectShot(prevIdx);
              onSeekFrame(shots[prevIdx].startFrame);
            }}
            disabled={selectedShotIndex <= 0}
            title={t('prevShotTitle')}
            className="p-1.5 rounded bg-[#292E36] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2] disabled:opacity-35 transition-colors"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onTogglePlay}
            title={t('playPause')}
            className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] font-semibold flex items-center gap-1.5 text-[11px] transition-colors"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? t('activePlaybackTag') : t('playPause').split('(')[0].trim()}</span>
          </button>

          <button
            onClick={() => {
              if (shots.length === 0) return;
              const nextIdx = Math.min(shots.length - 1, selectedShotIndex + 1);
              onSelectShot(nextIdx);
              onSeekFrame(shots[nextIdx].startFrame);
            }}
            disabled={selectedShotIndex >= shots.length - 1}
            title={t('nextShotTitle')}
            className="p-1.5 rounded bg-[#292E36] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2] disabled:opacity-35 transition-colors"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Shot local progress scrub bar */}
        {selectedShot && (
          <div className="flex-1 max-w-xs flex items-center gap-2" dir="ltr">
            <input
              type="range"
              min={selectedShot.startFrame}
              max={Math.max(selectedShot.startFrame, selectedShot.endFrame - 1)}
              value={Math.max(
                selectedShot.startFrame,
                Math.min(Math.max(selectedShot.startFrame, selectedShot.endFrame - 1), currentFrame)
              )}
              onChange={(e) => onSeekFrame(parseInt(e.target.value, 10))}
              className="w-full cursor-pointer h-1.5"
            />
          </div>
        )}

        {selectedShot && (
          <button
            onClick={() => onSeekFrame(selectedShot.startFrame)}
            className="px-2.5 py-1 rounded bg-[#292E36] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2] hover:text-[#E4E8EE] text-[10px] font-medium whitespace-nowrap transition-colors"
          >
            {t('jumpToShotTitle')}
          </button>
        )}
      </div>
    </div>
  );
};

function renderPreviewLayer(layer: Layer, currentFrame: number) {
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
      if (layer.shapeSubtype === 'circle') {
        return (
          <div
            style={{
              width: `${w}px`,
              height: `${h}px`,
              backgroundColor: layer.fill || '#8b5cf6',
              border: layer.strokeWidth ? `${layer.strokeWidth}px solid ${layer.stroke}` : undefined,
              borderRadius: '9999px',
            }}
          />
        );
      }
      if (layer.shapeSubtype === 'star') {
        return (
          <svg width={w} height={h} viewBox="0 0 100 100" className="overflow-visible">
            <polygon
              points="50,5 63,36 96,38 70,60 79,93 50,74 21,93 30,60 4,38 37,36"
              fill={layer.fill || '#f59e0b'}
              stroke={layer.stroke || '#fef08a'}
              strokeWidth={layer.strokeWidth || 2}
            />
          </svg>
        );
      }
      if (layer.shapeSubtype === 'polygon') {
        return (
          <svg width={w} height={h} viewBox="0 0 100 100" className="overflow-visible">
            <polygon
              points="50,5 95,90 5,90"
              fill={layer.fill || '#ec4899'}
              stroke={layer.stroke || '#f43f5e'}
              strokeWidth={layer.strokeWidth || 2}
            />
          </svg>
        );
      }
      return (
        <div
          style={{
            width: `${w}px`,
            height: `${h}px`,
            backgroundColor: layer.fill || '#3b82f6',
            border: layer.strokeWidth ? `${layer.strokeWidth}px solid ${layer.stroke}` : undefined,
            borderRadius: `${layer.borderRadius || 6}px`,
          }}
        />
      );
    }
    case 'character': {
      let activePhoneme = layer.rig?.currentPhoneme || 'Rest';
      if (layer.rig?.lipSyncTrack && layer.rig.lipSyncTrack.length > 0) {
        const sorted = [...layer.rig.lipSyncTrack].sort((a, b) => a.frame - b.frame);
        const match = [...sorted].reverse().find((k) => k.frame <= currentFrame);
        if (match) activePhoneme = match.phoneme;
      }
      const mouthClass =
        activePhoneme === 'A'
          ? 'w-5 h-3 rounded-full bg-cyan-300'
          : activePhoneme === 'O'
          ? 'w-3.5 h-3.5 rounded-full bg-cyan-300'
          : activePhoneme === 'E'
          ? 'w-6 h-1.5 rounded-full bg-cyan-300'
          : activePhoneme === 'M'
          ? 'w-4 h-0.5 rounded-full bg-cyan-400'
          : 'w-3.5 h-0.5 rounded-full bg-zinc-500';
      return (
        <div className="relative w-40 h-64">
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-14 bg-gradient-to-b from-zinc-800 to-zinc-900 rounded-2xl border border-[#89A2CE] shadow-md flex flex-col items-center justify-center gap-1.5 pt-1">
            <div className="w-9 h-3.5 bg-cyan-400 rounded-sm shadow-[0_0_8px_#06b6d4]" />
            <div className="h-3 flex items-center justify-center">
              <div className={mouthClass} />
            </div>
          </div>
          <div className="absolute top-16 left-1/2 -translate-x-1/2 w-20 h-24 bg-gradient-to-b from-zinc-900 to-zinc-950 rounded-xl border border-zinc-700 shadow-xl flex items-center justify-center">
            <div className="w-6 h-6 rounded-full bg-[#4B6B9B] border border-[#89A2CE] shadow-[0_0_10px_#4B6B9B]" />
          </div>
          <div className="absolute top-40 left-8 w-6 h-20 bg-zinc-800 rounded-full border border-zinc-700" />
          <div className="absolute top-40 right-8 w-6 h-20 bg-zinc-800 rounded-full border border-zinc-700" />
        </div>
      );
    }
    case 'vector':
      if (layer.id === 'layer-ground-grid') {
        return (
          <svg width="960" height="200" viewBox="0 0 960 200">
            {Array.from({ length: 17 }).map((_, i) => (
              <line
                key={i}
                x1="480"
                y1="10"
                x2={i * 60}
                y2="200"
                stroke="#8b5cf6"
                strokeOpacity="0.45"
                strokeWidth="1.2"
              />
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
        const gradId = `vfgrad-${layer.id.replace(/[^A-Za-z0-9_-]/g, '')}`;
        return (
          <svg width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`}>
            {layer.gradientStops && (
              <>
                <defs>
                  <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={layer.gradientStops[0]} />
                    <stop offset="100%" stopColor={layer.gradientStops[1]} />
                  </linearGradient>
                </defs>
                <rect width={vw} height={vh} fill={`url(#${gradId})`} />
              </>
            )}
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
