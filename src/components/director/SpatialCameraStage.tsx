import React, { useRef, useState } from 'react';
import { CameraSetup, Shot } from '../../types/animation';
import { Camera, Compass, RotateCcw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface SpatialCameraStageProps {
  shots: Shot[];
  selectedShotIndex: number;
  onSelectShot: (index: number) => void;
  onUpdateShotCamera: (shotId: string, cameraSetup: CameraSetup) => void;
  onResetCameraPositions: () => void;
}

const DEFAULT_POSITIONS = [
  { x: 240, z: -260 },
  { x: 680, z: -200 },
  { x: 480, z: -110 },
  { x: 320, z: -140 },
  { x: 620, z: -280 },
];

function getCameraCoords(shot: Shot, idx: number): { x: number; y: number; z: number } {
  if (shot.cameraSetup?.cameraCoords) {
    return shot.cameraSetup.cameraCoords;
  }
  const fallback = DEFAULT_POSITIONS[idx % DEFAULT_POSITIONS.length];
  return { x: fallback.x, y: 270, z: fallback.z };
}

function getTargetCoords(shot: Shot): { x: number; y: number; z: number } {
  return shot.cameraSetup?.targetCoords || { x: 480, y: 270, z: 0 };
}

// Convert world cameraCoords (x: 0..960, z: -380..120) -> stage %
function worldToStagePercent(x: number, z: number): { leftPct: number; topPct: number } {
  const clampedX = Math.max(40, Math.min(920, x));
  const clampedZ = Math.max(-360, Math.min(140, z));
  const leftPct = (clampedX / 960) * 100;
  // z = 140 (top 14%), z = 0 (subject line 44%), z = -360 (bottom 92%)
  const topPct = 44 - (clampedZ / 360) * 48;
  return {
    leftPct: Math.max(6, Math.min(94, leftPct)),
    topPct: Math.max(10, Math.min(90, topPct)),
  };
}

function stagePercentToWorld(leftPct: number, topPct: number): { x: number; z: number } {
  const clampedLeft = Math.max(6, Math.min(94, leftPct));
  const clampedTop = Math.max(10, Math.min(90, topPct));
  const x = Math.round((clampedLeft / 100) * 960);
  const z = Math.round(((44 - clampedTop) / 48) * 360);
  return { x, z };
}

function focalToFovConeWidth(focalLength: number): number {
  if (focalLength <= 20) return 118;
  if (focalLength <= 28) return 96;
  if (focalLength <= 40) return 72;
  if (focalLength <= 60) return 54;
  if (focalLength <= 90) return 36;
  return 26;
}

export const SpatialCameraStage: React.FC<SpatialCameraStageProps> = ({
  shots,
  selectedShotIndex,
  onSelectShot,
  onUpdateShotCamera,
  onResetCameraPositions,
}) => {
  const { t } = useI18n();
  const stageRef = useRef<HTMLDivElement>(null);
  const [draggingIdx, setDraggingIdx] = useState<number | null>(null);

  // Detect 180-degree axis crossing across consecutive shots (if camera flips sign of z relative to z=0 line of action)
  const hasAxisCrossing = shots.some((shot, idx) => {
    if (idx === 0) return false;
    const prevZ = getCameraCoords(shots[idx - 1], idx - 1).z;
    const currZ = getCameraCoords(shot, idx).z;
    return (prevZ < -15 && currZ > 15) || (prevZ > 15 && currZ < -15);
  });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draggingIdx === null || !stageRef.current) return;
    const shot = shots[draggingIdx];
    if (!shot) return;

    const rect = stageRef.current.getBoundingClientRect();
    const leftPct = ((e.clientX - rect.left) / rect.width) * 100;
    const topPct = ((e.clientY - rect.top) / rect.height) * 100;
    const { x, z } = stagePercentToWorld(leftPct, topPct);

    const existing = shot.cameraSetup || {
      angleName: shot.cameraMove || 'Master Angle',
      focalLength: 35,
      aperture: 2.8,
      movementType: 'static' as const,
      framingRule: 'rule-of-thirds' as const,
      cameraCoords: { x, y: 270, z },
      targetCoords: { x: 480, y: 270, z: 0 },
      fov: 54,
    };

    onUpdateShotCamera(shot.id, {
      ...existing,
      cameraCoords: { ...existing.cameraCoords, x, z },
    });
  };

  const stopDragging = () => {
    setDraggingIdx(null);
  };

  return (
    <div className="h-[220px] p-3 flex flex-col bg-[#0b0c13] relative overflow-hidden shrink-0">
      <div className="flex items-center justify-between gap-2 pb-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span className="text-[11px] font-bold text-zinc-200 truncate">
            {t('spatialMapTitle')}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`text-[10px] font-mono flex items-center gap-1 whitespace-nowrap ${
              hasAxisCrossing ? 'text-amber-400' : 'text-emerald-400'
            }`}
          >
            {hasAxisCrossing ? (
              <AlertTriangle className="w-3 h-3" />
            ) : (
              <CheckCircle2 className="w-3 h-3" />
            )}
            <span>{hasAxisCrossing ? t('axisWarning') : t('axisClear')}</span>
          </span>

          <button
            onClick={onResetCameraPositions}
            className="px-2 py-0.5 rounded bg-[#151722] hover:bg-[#1e2131] border border-[#25283a] text-[10px] text-zinc-300 hover:text-white flex items-center gap-1 whitespace-nowrap transition-colors"
          >
            <RotateCcw className="w-2.5 h-2.5" />
            <span>{t('resetCamPos')}</span>
          </button>
        </div>
      </div>

      {/* Overhead 2D Stage (always LTR for accurate spatial XY/XZ geometry) */}
      <div
        ref={stageRef}
        dir="ltr"
        onPointerMove={handlePointerMove}
        onPointerUp={stopDragging}
        onPointerLeave={stopDragging}
        className="flex-1 bg-[#10111a] rounded-lg border border-[#202336] relative overflow-hidden select-none touch-none"
      >
        <div className="absolute inset-0 studio-grid-dots opacity-40 pointer-events-none" />

        {/* 180-Degree Line of Action (z = 0, top 44%) */}
        <div className="absolute top-[44%] inset-x-4 h-px border-b border-dashed border-amber-400/35 pointer-events-none" />
        <span className="absolute top-[44%] right-3 -translate-y-4 text-[9px] font-mono text-zinc-500 pointer-events-none">
          {t('lineOfAction')}
        </span>

        {/* Sightlines SVG layer */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none z-10">
          {shots.map((shot, idx) => {
            const cam = getCameraCoords(shot, idx);
            const target = getTargetCoords(shot);
            const cPos = worldToStagePercent(cam.x, cam.z);
            const tPos = worldToStagePercent(target.x, target.z);
            const isSelected = idx === selectedShotIndex;

            return (
              <line
                key={`ray-${shot.id || idx}`}
                x1={`${cPos.leftPct}%`}
                y1={`${cPos.topPct}%`}
                x2={`${tPos.leftPct}%`}
                y2={`${tPos.topPct}%`}
                stroke={isSelected ? '#06b6d4' : '#64748b'}
                strokeWidth={isSelected ? 1.5 : 1}
                strokeDasharray={isSelected ? '4 2' : '2 4'}
                strokeOpacity={isSelected ? 0.75 : 0.3}
              />
            );
          })}
        </svg>

        {/* Subject Anchor */}
        <div
          style={{ left: '50%', top: '44%' }}
          className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-20 pointer-events-none"
        >
          <div className="w-7 h-7 rounded-full bg-violet-600 border-2 border-white flex items-center justify-center shadow-[0_0_12px_#8b5cf6]">
            <span className="text-[8px] font-black text-white">{t('heroLabel')}</span>
          </div>
          <span className="text-[8px] text-zinc-400 font-mono mt-0.5">{t('subjectLabel')}</span>
        </div>

        {/* Camera Nodes */}
        {shots.map((shot, idx) => {
          const isSelected = idx === selectedShotIndex;
          const cam = getCameraCoords(shot, idx);
          const target = getTargetCoords(shot);
          const pos = worldToStagePercent(cam.x, cam.z);
          const tgt = worldToStagePercent(target.x, target.z);

          // Angle pointing camera cone from camera position toward target
          const dx = tgt.leftPct - pos.leftPct;
          const dy = tgt.topPct - pos.topPct;
          const deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
          const focal = shot.cameraSetup?.focalLength || 35;
          const coneW = focalToFovConeWidth(focal);
          const coneH = isSelected ? 72 : 48;

          return (
            <div
              key={`map-cam-${shot.id || idx}`}
              onPointerDown={(e) => {
                e.stopPropagation();
                onSelectShot(idx);
                setDraggingIdx(idx);
              }}
              style={{
                left: `${pos.leftPct}%`,
                top: `${pos.topPct}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute flex flex-col items-center cursor-grab active:cursor-grabbing z-30"
              title={`Cam ${idx + 1}: ${shot.title} (${focal}mm)`}
            >
              {/* Rotated FOV Vision Cone */}
              <div
                style={{
                  width: `${coneW}px`,
                  height: `${coneH}px`,
                  transform: `rotate(${deg}deg)`,
                  transformOrigin: '50% 100%',
                  clipPath: 'polygon(50% 100%, 0 0, 100% 0)',
                }}
                className={`absolute bottom-1/2 left-1/2 -translate-x-1/2 pointer-events-none transition-colors ${
                  isSelected
                    ? 'bg-cyan-500/25 border-t border-cyan-400/70'
                    : 'bg-zinc-600/10'
                }`}
              />

              {/* Camera Icon Body */}
              <div
                className={`relative w-6 h-6 rounded flex items-center justify-center transition-transform ${
                  isSelected
                    ? 'bg-cyan-400 text-zinc-950 font-bold shadow-[0_0_12px_#06b6d4] scale-110'
                    : 'bg-[#1c1f2e] border border-[#2c3148] text-zinc-300 hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
              </div>

              <span
                className={`text-[9px] font-mono tabular-nums mt-0.5 whitespace-nowrap px-1 rounded ${
                  isSelected ? 'bg-black/75 text-cyan-300' : 'text-zinc-400'
                }`}
              >
                C{idx + 1} · {focal}mm
              </span>
            </div>
          );
        })}

        {/* Hint Footer */}
        <div className="absolute bottom-1.5 left-2.5 text-[9px] text-zinc-500 pointer-events-none">
          {t('dragCameraHint')}
        </div>
      </div>
    </div>
  );
};
