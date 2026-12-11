import React, { useEffect, useMemo, useState } from 'react';
import { CameraSetup, Project, Scene, Shot } from '../../types/animation';
import {
  Clapperboard,
  Film,
  Sparkles,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Trash2,
  Copy,
  ChevronUp,
  ChevronDown,
  Clock,
  Layers,
} from 'lucide-react';
import { errorMessage, postJson } from '../../lib/api';
import { useI18n } from '../../i18n/LanguageContext';
import { TRANSLATIONS } from '../../i18n/translations';
import { DirectorViewfinder } from './DirectorViewfinder';
import { SpatialCameraStage } from './SpatialCameraStage';
import { ShotInspectorPanel } from './ShotInspectorPanel';

interface AiDecoupageDirectorWorkspaceProps {
  project: Project;
  activeScene: Scene;
  fps: number;
  currentFrame: number;
  isPlaying: boolean;
  selectedLayerName: string | null;
  onTogglePlay: () => void;
  onSeekFrame: (frame: number) => void;
  onSelectScene: (sceneId: string) => void;
  onAddScene: (name?: string) => void;
  onUpdateScene: (sceneId: string, updates: Partial<Scene>) => void;
  onAddShot: () => void;
  onUpdateShot: (shotId: string, updates: Partial<Shot>) => void;
  onDeleteShot: (shotId: string) => void;
  onDuplicateShot: (shotId: string) => void;
  onReorderShot: (shotId: string, direction: 'up' | 'down') => void;
  onSyncTimelineToShots: () => number;
  onBakeShotCameraMove: (shot: Shot, startFrame: number) => string | null;
  onOpenDirectorConsole: () => void;
  onOpenSmartLens?: () => void;
  onApplyDecoupageToScene: (
    sceneTitle: string,
    shots: Shot[],
    atmosphere: any,
    directorVision: string
  ) => void;
}

function fmtSec(frames: number, fps: number): string {
  return (frames / Math.max(1, fps)).toFixed(1);
}

export const AiDecoupageDirectorWorkspace: React.FC<AiDecoupageDirectorWorkspaceProps> = ({
  project,
  activeScene,
  fps,
  currentFrame,
  isPlaying,
  onTogglePlay,
  onSeekFrame,
  onSelectScene,
  onAddScene,
  onUpdateScene,
  onAddShot,
  onUpdateShot,
  onDeleteShot,
  onDuplicateShot,
  onReorderShot,
  onSyncTimelineToShots,
  onBakeShotCameraMove,
  onOpenDirectorConsole,
  onOpenSmartLens,
  onApplyDecoupageToScene,
}) => {
  const { lang, t } = useI18n();
  const [scriptPrompt, setScriptPrompt] = useState(() => t('decoupageDefaultPrompt'));
  const [directorStyle, setDirectorStyle] = useState(
    activeScene.directorStyle || 'Ridley Scott (Blade Runner Cyberpunk)'
  );
  const [pacing, setPacing] = useState<'kinetic' | 'suspense' | 'dramatic' | 'lyrical'>('kinetic');
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackIsError, setFeedbackIsError] = useState(false);

  const [selectedShotId, setSelectedShotId] = useState<string | null>(
    activeScene.shots[0]?.id || null
  );
  const [followPlayhead, setFollowPlayhead] = useState<boolean>(true);

  // Sync default script prompt when toggling language
  useEffect(() => {
    setScriptPrompt((prev) =>
      prev === TRANSLATIONS.en.decoupageDefaultPrompt ||
      prev === TRANSLATIONS.fa.decoupageDefaultPrompt
        ? t('decoupageDefaultPrompt')
        : prev
    );
  }, [lang, t]);

  // Ensure selectedShotId remains valid when switching scenes or deleting shots
  useEffect(() => {
    if (activeScene.shots.length === 0) {
      setSelectedShotId(null);
      return;
    }
    if (!selectedShotId || !activeScene.shots.some((s) => s.id === selectedShotId)) {
      setSelectedShotId(activeScene.shots[0].id);
    }
  }, [activeScene.id, activeScene.shots, selectedShotId]);

  // Compute cumulative frame ranges for all shots in the active scene
  const shotTimings = useMemo(() => {
    let cursor = 0;
    return activeScene.shots.map((shot, index) => {
      const startFrame = cursor;
      const endFrame = cursor + Math.max(1, shot.duration);
      cursor = endFrame;
      return { shot, index, startFrame, endFrame };
    });
  }, [activeScene.shots]);

  const totalShotFrames = shotTimings.length > 0 ? shotTimings[shotTimings.length - 1].endFrame : 0;

  // Which shot spans currentFrame
  const playingShotTiming = useMemo(() => {
    return (
      shotTimings.find((st) => currentFrame >= st.startFrame && currentFrame < st.endFrame) ||
      shotTimings[shotTimings.length - 1]
    );
  }, [shotTimings, currentFrame]);

  // Follow playhead during playback or scrubbing when enabled
  useEffect(() => {
    if (followPlayhead && playingShotTiming) {
      setSelectedShotId(playingShotTiming.shot.id);
    }
  }, [followPlayhead, playingShotTiming]);

  const selectedTiming =
    shotTimings.find((st) => st.shot.id === selectedShotId) || shotTimings[0];
  const selectedShotIndex = selectedTiming?.index ?? 0;

  // Select a shot and seek playhead to its start
  const handleSelectShot = (index: number) => {
    const target = shotTimings[index];
    if (!target) return;
    setSelectedShotId(target.shot.id);
    onSeekFrame(target.startFrame);
  };

  // Update shot camera setup directly (used by SpatialCameraStage dragging)
  const handleUpdateShotCamera = (shotId: string, cameraSetup: CameraSetup) => {
    onUpdateShot(shotId, { cameraSetup });
  };

  // Reset camera positions cleanly in a semicircular front arc
  const handleResetCameraPositions = () => {
    const count = activeScene.shots.length;
    if (count === 0) return;
    activeScene.shots.forEach((shot, idx) => {
      const spread = count === 1 ? 0 : (idx / (count - 1) - 0.5) * 520;
      const depth = -160 - (idx % 2) * 90;
      const existing = shot.cameraSetup || {
        angleName: shot.cameraMove || `Angle ${idx + 1}`,
        focalLength: 35,
        aperture: 2.8,
        movementType: 'static' as const,
        framingRule: 'rule-of-thirds' as const,
        cameraCoords: { x: 480, y: 270, z: -200 },
        targetCoords: { x: 480, y: 270, z: 0 },
        fov: 54,
      };
      onUpdateShot(shot.id, {
        cameraSetup: {
          ...existing,
          cameraCoords: { x: Math.round(480 + spread), y: 270, z: depth },
          targetCoords: { x: 480, y: 270, z: 0 },
        },
      });
    });
  };

  // Call the AI Decoupage endpoint and apply to scene
  const handleGenerateDecoupage = async () => {
    if (!scriptPrompt.trim() || isLoading) return;
    setIsLoading(true);
    setFeedback(null);

    try {
      const data = await postJson('/api/ai/decoupage', {
        scriptPrompt,
        directorStyle: `${directorStyle}, ${pacing} pacing`,
        fps,
        language: lang,
      });
      if (data.shots && data.shots.length > 0) {
        onApplyDecoupageToScene(
          data.sceneTitle || activeScene.name,
          data.shots,
          data.atmosphere || activeScene.atmosphere,
          data.directorVision || data.visualTheme || ''
        );
        setSelectedShotId(data.shots[0].id);
        setFeedbackIsError(false);
        setFeedback(t('decoupageSuccess', { count: data.shots.length }));
      }
    } catch (err) {
      setFeedbackIsError(true);
      setFeedback(t('decoupageError', { msg: errorMessage(err) }));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSyncTimeline = () => {
    const frames = onSyncTimelineToShots();
    setFeedbackIsError(false);
    setFeedback(t('syncedTimelineMsg', { frames, secs: fmtSec(frames, fps) }));
  };

  const handleBakeCamera = (shot: Shot, startFrame: number) => {
    const targetLayer = onBakeShotCameraMove(shot, startFrame);
    if (!targetLayer) {
      setFeedbackIsError(true);
      setFeedback(t('noLayerToBake'));
      return;
    }
    setFeedbackIsError(false);
    setFeedback(
      t('bakedCameraMsg', {
        move: shot.cameraSetup?.movementType || shot.cameraMove,
        start: startFrame,
        end: startFrame + shot.duration,
        layer: targetLayer,
      })
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-[#202329] overflow-hidden select-none text-xs text-zinc-200">
      {/* Top Directing Command Bar */}
      <div className="bg-[#292E36] border-b border-[#353C46] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        {/* Title + Inline Scene Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#4B6B9B]/22 border border-[#89A2CE]/35 flex items-center justify-center shrink-0">
            <Clapperboard className="w-4 h-4 text-[#89A2CE]" />
          </div>
          <div className="min-w-0">
            <h1 className="font-bold text-white text-sm truncate">
              {t('directorWorkspaceTitle')}
            </h1>
            <p className="text-[11px] text-zinc-400 truncate max-w-md">
              {t('directorWorkspaceSub')}
            </p>
          </div>

          {/* Scene Selector + New Scene */}
          <div className="hidden lg:flex items-center gap-1.5 ps-3 border-s border-[#353C46]">
            <span className="text-[11px] text-zinc-400 whitespace-nowrap">
              {t('sceneSelectorLabel')}:
            </span>
            <select
              value={activeScene.id}
              onChange={(e) => onSelectScene(e.target.value)}
              className="bg-[#202329] border border-[#353C46] rounded-md px-2 py-1 text-[11px] text-zinc-100 outline-none focus:border-[#89A2CE] max-w-[180px]"
            >
              {project.scenes.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name}
                </option>
              ))}
            </select>
            <button
              onClick={() => onAddScene()}
              title={t('addNewSceneTitle')}
              className="px-2 py-1 rounded-md bg-[#23272F] hover:bg-[#1c202e] border border-[#353C46] text-zinc-300 hover:text-white text-[11px] flex items-center gap-1 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>{t('newSceneBtn')}</span>
            </button>
          </div>
        </div>

        {/* AI Script Premise + Auteur Style + Pacing + Generate */}
        <div className="flex items-center gap-2 flex-1 max-w-3xl justify-end min-w-[280px]">
          <input
            type="text"
            value={scriptPrompt}
            onChange={(e) => setScriptPrompt(e.target.value)}
            placeholder={t('decoupagePromptPlaceholder')}
            className="flex-1 min-w-[160px] bg-[#1a1c27] border border-[#2b2f42] rounded-md px-2.5 py-1.5 text-xs text-zinc-100 outline-none focus:border-[#89A2CE]"
          />

          <select
            value={directorStyle}
            onChange={(e) => {
              setDirectorStyle(e.target.value);
              onUpdateScene(activeScene.id, { directorStyle: e.target.value });
            }}
            className="bg-[#1a1c27] text-zinc-200 border border-[#2b2f42] rounded-md px-2 py-1.5 outline-none text-[11px] max-w-[170px]"
            dir="ltr"
          >
            <option value="Ridley Scott (Blade Runner Cyberpunk)">Ridley Scott (Cyberpunk)</option>
            <option value="Denis Villeneuve (Dune / Sci-Fi Epic)">Denis Villeneuve (Epic)</option>
            <option value="Christopher Nolan (High Tension IMAX)">Christopher Nolan (IMAX)</option>
            <option value="David Fincher (Se7en Noir)">David Fincher (Noir)</option>
            <option value="Studio Ghibli (Painterly Anime)">Studio Ghibli (Anime)</option>
          </select>

          <select
            value={pacing}
            onChange={(e) => setPacing(e.target.value as any)}
            title={t('pacingLabel')}
            className="bg-[#1a1c27] text-zinc-200 border border-[#2b2f42] rounded-md px-2 py-1.5 outline-none text-[11px] hidden md:block"
          >
            <option value="kinetic">{t('pacingKinetic')}</option>
            <option value="suspense">{t('pacingSuspense')}</option>
            <option value="dramatic">{t('pacingDramatic')}</option>
            <option value="lyrical">{t('pacingLyrical')}</option>
          </select>

          <button
            onClick={handleGenerateDecoupage}
            disabled={isLoading || !scriptPrompt.trim()}
            className="px-3 py-1.5 rounded-md bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-semibold flex items-center gap-1.5 shrink-0 shadow disabled:opacity-40 whitespace-nowrap transition-colors"
          >
            {isLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            )}
            <span>{t('generateDecoupageBtn')}</span>
          </button>

          <button
            onClick={handleSyncTimeline}
            title={t('syncTimelineTitle')}
            className="px-2.5 py-1.5 rounded-md bg-[#1a1c27] hover:bg-[#232638] border border-[#2d3248] text-zinc-200 font-medium flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors"
          >
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">{t('syncTimelineBtn')}</span>
          </button>
        </div>
      </div>

      {/* Status / Feedback Banner */}
      {feedback && (
        <div
          role={feedbackIsError ? 'alert' : 'status'}
          className={`border-b px-4 py-1.5 flex items-center justify-between text-[11px] shrink-0 ${
            feedbackIsError
              ? 'bg-red-950/40 border-red-500/40 text-red-200'
              : 'bg-[#4B6B9B]/18 border-[#89A2CE]/35 text-[#D5DAE2]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackIsError ? (
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            )}
            <span>{feedback}</span>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="text-zinc-400 hover:text-white px-1.5 text-[10px]"
          >
            ✕
          </button>
        </div>
      )}

      {/* 3-Column Pro Directing Studio Grid */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT COLUMN: Shot Beat Sheet & Decoupage List */}
        <div className="w-full lg:w-[340px] bg-[#292E36] border-e border-[#353C46] flex flex-col overflow-hidden shrink-0">
          {/* Header */}
          <div className="px-3 py-2.5 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-semibold text-zinc-200 text-xs">
                <Film className="w-3.5 h-3.5 text-[#89A2CE] shrink-0" />
                <span className="truncate">{activeScene.name}</span>
              </div>
              <div className="text-[10px] text-zinc-400 font-mono tabular-nums mt-0.5">
                {t('totalSequenceMeta', {
                  count: activeScene.shots.length,
                  frames: totalShotFrames,
                  secs: fmtSec(totalShotFrames, fps),
                })}
                {' · '}
                <span className="inline-flex items-center gap-1 text-zinc-400">
                  <Layers className="w-2.5 h-2.5 inline" />
                  {t('layersCount', { count: activeScene.layers.length })}
                </span>
              </div>
            </div>

            <button
              onClick={onAddShot}
              className="px-2.5 py-1 rounded-md bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-semibold text-[11px] flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('addShotBtn')}</span>
            </button>
          </div>

          {/* Director Vision Summary */}
          {activeScene.directorialNotes && (
            <div className="px-3 py-2 bg-[#0c0e14] border-b border-[#353C46] text-[11px] text-zinc-400">
              <span className="font-semibold text-[#89A2CE] me-1.5">{t('visionLabel')}</span>
              <span className="line-clamp-2 leading-relaxed">{activeScene.directorialNotes}</span>
            </div>
          )}

          {/* Shot Rows */}
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
            {shotTimings.length === 0 && (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4 text-zinc-500 gap-2">
                <Film className="w-7 h-7 text-zinc-700" />
                <p className="text-xs font-medium text-zinc-300">{t('noShotsTitle')}</p>
                <p className="text-[11px]">{t('noShotsDesc')}</p>
              </div>
            )}

            {shotTimings.map(({ shot, index, startFrame, endFrame }) => {
              const isSelected = shot.id === selectedTiming?.shot.id;
              const isOnAir =
                currentFrame >= startFrame &&
                (currentFrame < endFrame ||
                  (index === shotTimings.length - 1 && currentFrame >= startFrame));
              const focal = shot.cameraSetup?.focalLength || 35;
              const transition = shot.decoupageNotes?.transition || 'cut';

              return (
                <div
                  key={shot.id || index}
                  onClick={() => handleSelectShot(index)}
                  className={`p-2.5 rounded-lg border cursor-pointer transition-colors flex flex-col gap-1.5 ${
                    isSelected
                      ? 'bg-[#161926] border-[#89A2CE]/70'
                      : 'bg-[#23272F] border-[#353C46] hover:bg-[#171a26] hover:border-[#2a2f42]'
                  }`}
                >
                  {/* Top Line: Shot Number + Title + Live Timecode */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        style={{ backgroundColor: shot.thumbnailColor || '#1e1b4b' }}
                        className="w-2.5 h-2.5 rounded-sm border border-white/25 shrink-0"
                      />
                      <span className="font-mono tabular-nums font-bold text-[11px] text-[#89A2CE] shrink-0">
                        #{index + 1}
                      </span>
                      <span className="font-semibold text-zinc-100 text-xs truncate">
                        {shot.title}
                      </span>
                    </div>

                    {isOnAir && isPlaying && (
                      <span className="text-[10px] font-mono font-bold text-emerald-400 shrink-0">
                        {t('activePlaybackTag')}
                      </span>
                    )}
                  </div>

                  {/* Clean Typographic Metadata (zero pills) */}
                  <div
                    className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[10px] text-zinc-400 font-mono tabular-nums"
                    dir="ltr"
                  >
                    <span className="text-pink-300">{shot.shotType}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-cyan-300">{focal}mm</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      F{startFrame}–{endFrame} ({fmtSec(shot.duration, fps)}s)
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-zinc-500 uppercase">{transition}</span>
                  </div>

                  {/* Action Summary */}
                  <p className="text-[11px] text-zinc-300 line-clamp-2 leading-snug">
                    {shot.action}
                  </p>

                  {/* Row Actions */}
                  <div className="flex items-center justify-between pt-1 border-t border-[#1e2130] text-[10px] text-zinc-500">
                    <span className="truncate max-w-[175px] text-cyan-400/90">
                      {shot.cameraMove}
                    </span>

                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        onClick={() => onReorderShot(shot.id, 'up')}
                        disabled={index === 0}
                        title={t('moveShotUp')}
                        className="p-1 rounded hover:bg-[#23273a] text-zinc-400 hover:text-white disabled:opacity-30"
                      >
                        <ChevronUp className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onReorderShot(shot.id, 'down')}
                        disabled={index === shotTimings.length - 1}
                        title={t('moveShotDown')}
                        className="p-1 rounded hover:bg-[#23273a] text-zinc-400 hover:text-white disabled:opacity-30"
                      >
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onDuplicateShot(shot.id)}
                        title={t('duplicateShot')}
                        className="p-1 rounded hover:bg-[#23273a] text-zinc-400 hover:text-white"
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                      <button
                        onClick={() => onDeleteShot(shot.id)}
                        disabled={activeScene.shots.length <= 1}
                        title={t('deleteShot')}
                        className="p-1 rounded hover:bg-rose-950/50 text-zinc-400 hover:text-rose-300 disabled:opacity-30"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* CENTER COLUMN: Live Animatic Viewfinder + 2D Spatial Camera Stage */}
        <div className="flex-1 flex flex-col bg-[#202329] overflow-hidden min-w-0">
          <DirectorViewfinder
            shots={shotTimings}
            selectedShotIndex={selectedShotIndex}
            selectedShot={selectedTiming}
            layers={activeScene.layers}
            canvasWidth={project.width}
            canvasHeight={project.height}
            fps={fps}
            currentFrame={currentFrame}
            isPlaying={isPlaying}
            followPlayhead={followPlayhead}
            onToggleFollowPlayhead={() => setFollowPlayhead((p) => !p)}
            onTogglePlay={onTogglePlay}
            onSelectShot={handleSelectShot}
            onSeekFrame={onSeekFrame}
            atmosphere={activeScene.atmosphere}
            lens={activeScene.lens}
          />

          {/* Interactive Proportional Shot Sequencer Filmstrip */}
          {shotTimings.length > 0 && (
            <div className="px-3 py-1.5 bg-[#0c0e15] border-b border-[#353C46] flex flex-col gap-1 shrink-0">
              <div className="flex items-center justify-between text-[10px] text-zinc-400">
                <span className="font-semibold tracking-tight">{t('filmstripLabel')}</span>
                <span className="font-mono-numbers text-zinc-400" dir="ltr">
                  F{currentFrame} / {totalShotFrames}f ({fmtSec(totalShotFrames, fps)}s)
                </span>
              </div>
              <div
                dir="ltr"
                className="relative h-7 bg-[#202329] rounded border border-[#353C46] flex overflow-hidden"
              >
                {shotTimings.map(({ shot, index, startFrame }) => {
                  const pct = totalShotFrames > 0 ? (shot.duration / totalShotFrames) * 100 : 100;
                  const isSelected = shot.id === selectedTiming?.shot.id;
                  return (
                    <button
                      key={`strip-${shot.id || index}`}
                      onClick={() => handleSelectShot(index)}
                      style={{
                        width: `${pct}%`,
                        backgroundColor: isSelected ? 'rgba(139, 92, 246, 0.25)' : undefined,
                      }}
                      title={`#${index + 1} ${shot.title} (${shot.duration}f)`}
                      className={`h-full border-r border-[#353C46] last:border-r-0 px-1.5 flex items-center justify-between gap-1 text-[10px] overflow-hidden transition-colors ${
                        isSelected
                          ? 'text-white ring-1 ring-inset ring-[#89A2CE]/70'
                          : 'bg-[#12141e] hover:bg-[#191c2a] text-zinc-300'
                      }`}
                    >
                      <span className="font-mono-numbers font-bold text-cyan-300 shrink-0">
                        S{index + 1}
                      </span>
                      <span className="truncate text-[10px]">{shot.title}</span>
                      <span className="font-mono-numbers text-zinc-500 shrink-0 hidden sm:inline">
                        {shot.duration}f
                      </span>
                    </button>
                  );
                })}
                {totalShotFrames > 0 && (
                  <div
                    style={{
                      left: `${Math.max(0, Math.min(100, (currentFrame / totalShotFrames) * 100))}%`,
                    }}
                    className="absolute top-0 bottom-0 w-0.5 bg-rose-500 pointer-events-none z-10 shadow-[0_0_6px_rgba(244,63,94,0.8)]"
                  />
                )}
              </div>
            </div>
          )}

          <SpatialCameraStage
            shots={activeScene.shots}
            selectedShotIndex={selectedShotIndex}
            onSelectShot={handleSelectShot}
            onUpdateShotCamera={handleUpdateShotCamera}
            onResetCameraPositions={handleResetCameraPositions}
          />
        </div>

        {/* RIGHT COLUMN: Tabbed Pro Shot & Scene Directing Inspector */}
        <ShotInspectorPanel
          activeScene={activeScene}
          selectedShot={selectedTiming?.shot}
          shotStartFrame={selectedTiming?.startFrame ?? 0}
          fps={fps}
          onUpdateShot={onUpdateShot}
          onUpdateScene={onUpdateScene}
          onBakeCameraMove={handleBakeCamera}
          onOpenDirectorConsole={onOpenDirectorConsole}
          onOpenSmartLens={onOpenSmartLens}
        />
      </div>
    </div>
  );
};
