import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  Repeat,
  Magnet,
  Volume2,
  VolumeX,
  Eye,
  Lock,
  ChevronDown,
  Trash2,
  Sliders,
  Scissors,
  SplitSquareHorizontal,
  Gauge,
} from 'lucide-react';
import { Layer, Keyframe, InterpolationType, AudioTrack, Shot } from '../../types/animation';
import { audioEngine } from '../../engine/audioEngine';
import { downsampleWaveform } from '../../engine/timelineEditor';
import { useI18n } from '../../i18n/LanguageContext';
import { FRAME_RATE_OPTIONS } from '../../data/videoProfiles';

interface KeyframeRef {
  layerId: string;
  prop: string;
  kfId: string;
}

interface TimelinePanelProps {
  layers: Layer[];
  shots?: Shot[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  currentFrame: number;
  totalFrames: number;
  fps: number;
  isPlaying: boolean;
  playbackSpeed?: number;
  loop: boolean;
  snapping: boolean;
  workArea: { start: number; end: number };
  audioTracks: AudioTrack[];
  onSetCurrentFrame: (frame: number) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onChangePlaybackSpeed?: (speed: number) => void;
  onToggleLoop: () => void;
  onToggleSnapping: () => void;
  onChangeFps: (fps: number) => void;
  onSetWorkAreaStart?: (frame: number) => void;
  onSetWorkAreaEnd?: (frame: number) => void;
  onSplitShotAtFrame?: (frame: number) => void;
  onCutWorkAreaRange?: () => void;
  onUpdateAudioTrack?: (trackId: string, updates: Partial<AudioTrack>) => void;
  onDeleteAudioTrack?: (trackId: string) => void;
  onAddKeyframe: (layerId: string, property: string, frame: number, value: number) => void;
  onDeleteKeyframe: (layerId: string, property: string, keyframeId: string) => void;
  onUpdateKeyframeInterpolation: (
    layerId: string,
    property: string,
    keyframeId: string,
    interpolation: InterpolationType
  ) => void;
  onBatchUpdateKeyframeInterpolation?: (
    items: { layerId: string; property: string; keyframeId: string }[],
    interpolation: InterpolationType
  ) => void;
  onBatchDeleteKeyframes?: (
    items: { layerId: string; property: string; keyframeId: string }[]
  ) => void;
  onToggleLayerVisibility: (layerId: string) => void;
  onToggleLayerLock: (layerId: string) => void;
  onToggleLayerExpanded: (layerId: string) => void;
  onOpenGraphEditor: () => void;
  isGraphEditorOpen: boolean;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  layers,
  shots,
  selectedLayerId,
  onSelectLayer,
  currentFrame,
  totalFrames,
  fps,
  isPlaying,
  playbackSpeed = 1,
  loop,
  snapping,
  workArea,
  audioTracks,
  onSetCurrentFrame,
  onTogglePlay,
  onStop,
  onChangePlaybackSpeed,
  onToggleLoop,
  onToggleSnapping,
  onChangeFps,
  onSetWorkAreaStart,
  onSetWorkAreaEnd,
  onSplitShotAtFrame,
  onCutWorkAreaRange,
  onUpdateAudioTrack,
  onDeleteAudioTrack,
  onAddKeyframe,
  onDeleteKeyframe,
  onUpdateKeyframeInterpolation,
  onBatchUpdateKeyframeInterpolation,
  onBatchDeleteKeyframes,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onToggleLayerExpanded,
  onOpenGraphEditor,
  isGraphEditorOpen,
}) => {
  const { t } = useI18n();
  const rulerRef = useRef<HTMLDivElement>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [selectedKeyRefs, setSelectedKeyRefs] = useState<KeyframeRef[]>([]);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    layerId: string;
    prop: string;
    kf: Keyframe;
  } | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(() =>
    totalFrames > 600 ? Math.max(0.025, Number((90 / Math.max(1, totalFrames)).toFixed(3))) : 1
  );
  const [timelineHeight, setTimelineHeight] = useState<number>(215);
  const [isResizingHeight, setIsResizingHeight] = useState(false);

  // Resolve live Keyframe objects for all selected references
  const resolvedSelectedKeyframes = useMemo(() => {
    if (selectedKeyRefs.length === 0) return [];
    const results: { layerId: string; prop: string; kf: Keyframe }[] = [];
    for (const ref of selectedKeyRefs) {
      const layer = layers.find((l) => l.id === ref.layerId);
      const kf = layer?.keyframes?.[ref.prop]?.find((k) => k.id === ref.kfId);
      if (kf) results.push({ layerId: ref.layerId, prop: ref.prop, kf });
    }
    return results;
  }, [selectedKeyRefs, layers]);

  const selectedKeyIdSet = useMemo(() => {
    const s = new Set<string>();
    for (const r of selectedKeyRefs) {
      s.add(`${r.layerId}::${r.prop}::${r.kfId}`);
    }
    return s;
  }, [selectedKeyRefs]);

  const primarySelectedKeyframe =
    resolvedSelectedKeyframes[resolvedSelectedKeyframes.length - 1] || null;

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  const handleSelectKeyframeDiamond = (
    e: React.MouseEvent,
    layerId: string,
    prop: string,
    kf: Keyframe
  ) => {
    e.stopPropagation();
    setContextMenu(null);
    const keyToken = `${layerId}::${prop}::${kf.id}`;

    if (e.shiftKey && selectedKeyRefs.length > 0) {
      const anchor = [...selectedKeyRefs].reverse().find((r) => r.layerId === layerId && r.prop === prop);
      if (anchor) {
        const layer = layers.find((l) => l.id === layerId);
        const track = [...(layer?.keyframes?.[prop] || [])].sort((a, b) => a.frame - b.frame);
        const anchorIdx = track.findIndex((k) => k.id === anchor.kfId);
        const targetIdx = track.findIndex((k) => k.id === kf.id);
        if (anchorIdx >= 0 && targetIdx >= 0) {
          const [lo, hi] = anchorIdx <= targetIdx ? [anchorIdx, targetIdx] : [targetIdx, anchorIdx];
          const rangeRefs = track.slice(lo, hi + 1).map((item) => ({
            layerId,
            prop,
            kfId: item.id,
          }));
          setSelectedKeyRefs((prev) => {
            const merged = new Map<string, KeyframeRef>();
            for (const item of prev) merged.set(`${item.layerId}::${item.prop}::${item.kfId}`, item);
            for (const item of rangeRefs) merged.set(`${item.layerId}::${item.prop}::${item.kfId}`, item);
            return Array.from(merged.values());
          });
          return;
        }
      }
    }

    if (e.ctrlKey || e.metaKey) {
      setSelectedKeyRefs((prev) => {
        const exists = prev.some((r) => `${r.layerId}::${r.prop}::${r.kfId}` === keyToken);
        if (exists) {
          return prev.filter((r) => `${r.layerId}::${r.prop}::${r.kfId}` !== keyToken);
        }
        return [...prev, { layerId, prop, kfId: kf.id }];
      });
      return;
    }

    setSelectedKeyRefs([{ layerId, prop, kfId: kf.id }]);
  };

  const handleKeyframeContextMenu = (
    e: React.MouseEvent,
    layerId: string,
    prop: string,
    kf: Keyframe
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const token = `${layerId}::${prop}::${kf.id}`;
    if (!selectedKeyIdSet.has(token)) {
      setSelectedKeyRefs([{ layerId, prop, kfId: kf.id }]);
    }
    const menuW = 228;
    const menuH = 340;
    const clampedX = Math.max(8, Math.min(e.clientX, window.innerWidth - menuW));
    const clampedY = Math.max(8, Math.min(e.clientY, window.innerHeight - menuH));
    setContextMenu({ x: clampedX, y: clampedY, layerId, prop, kf });
  };

  const applyInterpolationToTargets = (
    targets: { layerId: string; property: string; keyframeId: string }[],
    interpolation: InterpolationType
  ) => {
    if (targets.length === 0) return;
    if (targets.length > 1 && onBatchUpdateKeyframeInterpolation) {
      onBatchUpdateKeyframeInterpolation(targets, interpolation);
    } else if (targets.length === 1) {
      onUpdateKeyframeInterpolation(
        targets[0].layerId,
        targets[0].property,
        targets[0].keyframeId,
        interpolation
      );
    } else {
      targets.forEach((item) =>
        onUpdateKeyframeInterpolation(item.layerId, item.property, item.keyframeId, interpolation)
      );
    }
  };

  const deleteTargets = (targets: { layerId: string; property: string; keyframeId: string }[]) => {
    if (targets.length === 0) return;
    if (targets.length > 1 && onBatchDeleteKeyframes) {
      onBatchDeleteKeyframes(targets);
    } else if (targets.length === 1) {
      onDeleteKeyframe(targets[0].layerId, targets[0].property, targets[0].keyframeId);
    } else {
      targets.forEach((item) => onDeleteKeyframe(item.layerId, item.property, item.keyframeId));
    }
    setSelectedKeyRefs([]);
  };

  const selectAllOnTrack = (layerId: string, prop: string) => {
    const layer = layers.find((l) => l.id === layerId);
    const list = layer?.keyframes?.[prop] || [];
    setSelectedKeyRefs(list.map((k) => ({ layerId, prop, kfId: k.id })));
  };

  const handleFitZoom = () => {
    const availW = Math.max(480, (rulerRef.current?.clientWidth || 760) - 48);
    const ideal = availW / (Math.max(1, totalFrames) * 10);
    setZoomLevel(Math.max(0.02, Math.min(2.5, Number(ideal.toFixed(3)))));
  };

  useEffect(() => {
    if (totalFrames > 600) {
      const availW = Math.max(480, (rulerRef.current?.clientWidth || 760) - 48);
      const ideal = availW / (Math.max(1, totalFrames) * 10);
      setZoomLevel(Math.max(0.02, Math.min(2.5, Number(ideal.toFixed(3)))));
    } else if (zoomLevel < 0.25) {
      setZoomLevel(1);
    }
  }, [totalFrames]);

  const shotBoundaries = useMemo(() => {
    if (!shots || shots.length === 0) return [];
    let cursor = 0;
    return shots.map((sh, i) => {
      const start = cursor;
      cursor += Math.max(1, sh.duration);
      return { id: sh.id, num: i + 1, start, end: cursor, title: sh.title };
    });
  }, [shots]);

  const pixelsPerFrame = Math.max(0.2, 10 * zoomLevel);
  const timelineContentWidth = Math.max(320, totalFrames * pixelsPerFrame);
  const tickStep =
    pixelsPerFrame < 0.5
      ? 240
      : pixelsPerFrame < 1.2
      ? 120
      : pixelsPerFrame < 2.8
      ? 24
      : pixelsPerFrame < 5.5
      ? 10
      : 5;
  const majorTickMod = tickStep * 2;

  // Handle Playhead Scrubbing on Ruler
  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    setIsScrubbing(true);
    handleRulerMove(e);
  };

  const handleRulerMove = (e: React.MouseEvent<HTMLDivElement> | MouseEvent) => {
    if (!rulerRef.current) return;
    const rect = rulerRef.current.getBoundingClientRect();
    const scrollLeft = rulerRef.current.scrollLeft || 0;
    const clickX = e.clientX - rect.left + scrollLeft;
    let frame = Math.round(clickX / pixelsPerFrame);
    frame = Math.max(0, Math.min(totalFrames, frame));

    onSetCurrentFrame(frame);
    audioEngine.playScrubTick(frame);
  };

  useEffect(() => {
    const handleGlobalMouseMove = (e: MouseEvent) => {
      if (isScrubbing) {
        handleRulerMove(e);
      }
      if (isResizingHeight) {
        const newH = window.innerHeight - e.clientY;
        setTimelineHeight(Math.max(160, Math.min(500, newH)));
      }
    };

    const handleGlobalMouseUp = () => {
      setIsScrubbing(false);
      setIsResizingHeight(false);
    };

    if (isScrubbing || isResizingHeight) {
      window.addEventListener('mousemove', handleGlobalMouseMove);
      window.addEventListener('mouseup', handleGlobalMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleGlobalMouseMove);
      window.removeEventListener('mouseup', handleGlobalMouseUp);
    };
  }, [isScrubbing, isResizingHeight, pixelsPerFrame, totalFrames]);

  // Jump to next or previous keyframe
  const jumpKeyframe = (direction: 'prev' | 'next') => {
    const allFrames = new Set<number>();
    layers.forEach((l) => {
      Object.values(l.keyframes).forEach((kfs) => {
        kfs?.forEach((k) => allFrames.add(k.frame));
      });
    });
    const sorted = Array.from(allFrames).sort((a, b) => a - b);
    if (direction === 'prev') {
      const prev = [...sorted].reverse().find((f) => f < currentFrame);
      if (prev !== undefined) onSetCurrentFrame(prev);
    } else {
      const next = sorted.find((f) => f > currentFrame);
      if (next !== undefined) onSetCurrentFrame(next);
    }
  };

  // Convert frame to SMPTE timecode (HH:MM:SS:FF)
  const formatTimecode = (frame: number) => {
    const totalSeconds = Math.floor(frame / fps);
    const ff = String(frame % fps).padStart(2, '0');
    const ss = String(totalSeconds % 60).padStart(2, '0');
    const mm = String(Math.floor(totalSeconds / 60) % 60).padStart(2, '0');
    return `${mm}:${ss}:${ff}`;
  };

  return (
    <div
      style={{ height: `${timelineHeight}px` }}
      className="bg-[#292E36] border-t border-[#353C46] flex flex-col select-none relative z-20 shrink-0 text-xs"
    >
      {/* Resizable Height Handle */}
      <div
        onMouseDown={() => setIsResizingHeight(true)}
        className="h-1.5 w-full bg-[#151822] hover:bg-[#5A7CAD]/45 cursor-row-resize transition-colors flex items-center justify-center"
        title={t('dragResizeTimeline')}
      >
        <div className="w-10 h-0.5 bg-zinc-700 rounded" />
      </div>

      {/* Timeline Header Controls Bar */}
      <div className="h-9 px-3 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between">
        {/* Left: Transport Playback Controls */}
        <div className="flex items-center gap-2">
          {/* Step Back 1 Frame */}
          <button
            onClick={() => onSetCurrentFrame(Math.max(0, currentFrame - 1))}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252839]"
            title={t('prevFrame')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          {/* Jump to Prev Keyframe */}
          <button
            onClick={() => jumpKeyframe('prev')}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252839]"
            title={t('prevKeyframe')}
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          {/* Play / Pause Toggle */}
          <button
            onClick={onTogglePlay}
            className={`w-7 h-7 rounded flex items-center justify-center font-bold transition-all ${
              isPlaying
                ? 'bg-amber-500 hover:bg-amber-600 text-black shadow-sm'
                : 'bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white shadow-sm'
            }`}
            title={t('playPause')}
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
          </button>

          {/* Stop / Reset */}
          <button
            onClick={onStop}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252839]"
            title={t('stopRewind')}
          >
            <Square className="w-3.5 h-3.5" />
          </button>

          {/* Jump to Next Keyframe */}
          <button
            onClick={() => jumpKeyframe('next')}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252839]"
            title={t('nextKeyframe')}
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          {/* Step Forward 1 Frame */}
          <button
            onClick={() => onSetCurrentFrame(Math.min(totalFrames, currentFrame + 1))}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252839]"
            title={t('nextFrame')}
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          {/* Timecode & Frame Readout */}
          <div dir="ltr" className="flex items-center gap-1.5 ms-2 px-2 py-0.5 rounded bg-[#0f1016] border border-[#262939] font-mono-numbers">
            <span className="text-[#89A2CE] font-bold text-xs">{formatTimecode(currentFrame)}</span>
            <span className="text-zinc-600">|</span>
            <span className="text-zinc-400 text-[11px]">
              F <strong className="text-zinc-200">{String(currentFrame).padStart(3, '0')}</strong> / {totalFrames}
            </span>
          </div>
        </div>

        {/* Center: Graph Editor, Work-Area Trim & Cut/Split Tools */}
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            onClick={onOpenGraphEditor}
            className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 transition-colors border shrink-0 ${
              isGraphEditorOpen
                ? 'bg-[#4B6B9B] border-[#89A2CE] text-white'
                : 'bg-[#1b1d28] border-[#292c3d] text-zinc-300 hover:bg-[#242738]'
            }`}
            title={t('toggleGraphEditorTitle')}
          >
            <Sliders className="w-3 h-3" />
            <span>{t('graphEditor')}</span>
          </button>

          {onSetWorkAreaStart && (
            <button
              onClick={() => onSetWorkAreaStart(currentFrame)}
              className="px-1.5 py-1 rounded bg-[#1b1d28] border border-[#292c3d] text-[10px] font-mono text-zinc-300 hover:text-white hover:bg-[#242738] shrink-0"
              title={t('setInTitle')}
              dir="ltr"
            >
              [ {workArea.start}
            </button>
          )}
          {onSetWorkAreaEnd && (
            <button
              onClick={() => onSetWorkAreaEnd(currentFrame)}
              className="px-1.5 py-1 rounded bg-[#1b1d28] border border-[#292c3d] text-[10px] font-mono text-zinc-300 hover:text-white hover:bg-[#242738] shrink-0"
              title={t('setOutTitle')}
              dir="ltr"
            >
              {workArea.end} ]
            </button>
          )}
          {onSplitShotAtFrame && (
            <button
              onClick={() => onSplitShotAtFrame(currentFrame)}
              className="px-2 py-1 rounded bg-[#1b1d28] border border-[#292c3d] text-[10px] font-medium text-cyan-300 hover:bg-[#242738] flex items-center gap-1 shrink-0"
              title={t('splitShotTitle')}
            >
              <SplitSquareHorizontal className="w-3 h-3" />
              <span>{t('splitShotBtn')}</span>
            </button>
          )}
          {onCutWorkAreaRange && (
            <button
              onClick={onCutWorkAreaRange}
              disabled={workArea.end <= workArea.start || totalFrames - (workArea.end - workArea.start) < 24}
              className="px-2 py-1 rounded bg-[#1b1d28] border border-rose-500/35 text-[10px] font-medium text-rose-300 hover:bg-rose-950/35 disabled:opacity-35 flex items-center gap-1 shrink-0"
              title={t('cutSectionTitle')}
            >
              <Scissors className="w-3 h-3" />
              <span>{t('cutSectionBtn')}</span>
            </button>
          )}
        </div>

        {/* Right: Snapping, Loop, Playback Speed, FPS & Zoom */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Snapping Toggle */}
          <button
            onClick={onToggleSnapping}
            className={`p-1 rounded transition-colors ${
              snapping ? 'text-[#89A2CE] bg-[#4B6B9B]/22' : 'text-zinc-500 hover:text-zinc-300'
            }`}
            title={t('snappingTitle')}
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          {/* Loop Toggle */}
          <button
            onClick={onToggleLoop}
            className={`p-1 rounded transition-colors ${
              loop ? 'text-cyan-400 bg-cyan-600/20' : 'text-zinc-500 hover:text-zinc-300'
            }`}
            title={t('loopTitle')}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          {/* Playback Speed Selector */}
          {onChangePlaybackSpeed && (
            <div className="flex items-center gap-1 text-[11px] text-zinc-400" title={t('playbackSpeedLabel')}>
              <Gauge className="w-3 h-3 text-[#89A2CE]" />
              <select
                value={playbackSpeed}
                onChange={(e) => onChangePlaybackSpeed(Number(e.target.value))}
                className="bg-[#1a1c26] text-zinc-200 border border-[#2b2e40] rounded px-1 py-0.5 outline-none font-mono text-[10px]"
                dir="ltr"
              >
                {[0.25, 0.5, 1, 1.5, 2].map((sp) => (
                  <option key={sp} value={sp}>
                    {sp}x
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* FPS Selector */}
          <div className="flex items-center gap-1 text-[11px] text-zinc-400">
            <span>{t('fpsLabel')}</span>
            <select
              value={fps}
              onChange={(e) => onChangeFps(Number(e.target.value))}
              className="bg-[#1a1c26] text-zinc-200 border border-[#2b2e40] rounded px-1 py-0.5 outline-none font-mono text-[10px]"
            >
              {FRAME_RATE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value}
                </option>
              ))}
            </select>
          </div>

          {/* Timeline Zoom Slider + Fit Button */}
          <div className="flex items-center gap-1 text-[11px] text-zinc-400">
            <input
              type="range"
              min="0.02"
              max="2.5"
              step="0.02"
              value={zoomLevel}
              onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
              className="w-14 accent-[#4B6B9B] cursor-pointer"
              title={t('zoomLabel')}
            />
            <button
              onClick={handleFitZoom}
              className="px-1.5 py-0.5 rounded bg-[#1b1d28] border border-[#292c3d] text-[10px] text-zinc-300 hover:text-white"
            >
              {t('fitTimelineBtn')}
            </button>
          </div>
        </div>
      </div>

      {/* Main Multi-Track Timeline Content */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Track Names & Headers Column (Width: 240px) */}
        <div className="w-60 bg-[#14151e] border-e border-[#222533] flex flex-col shrink-0 overflow-y-auto">
          {/* Header Row */}
          <div className="h-6 px-3 bg-[#181a24] border-b border-[#252838] flex items-center justify-between text-[10px] text-zinc-400 font-medium">
            <span>{t('layersAndTracks')}</span>
            <span className="text-zinc-500">{t('propertiesHeader')}</span>
          </div>

          {/* Audio Tracks Row Header with real Mute/Volume/Offset/Delete Controls */}
          {audioTracks.map((audio) => (
            <div
              key={audio.id}
              className="h-8 px-2 border-b border-[#1f212f] flex items-center justify-between gap-1 bg-[#151722]"
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <button
                  onClick={() => onUpdateAudioTrack?.(audio.id, { muted: !audio.muted })}
                  title={t('muteAudioTitle')}
                  className="p-0.5 rounded hover:bg-[#232736] shrink-0"
                >
                  {audio.muted ? (
                    <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                </button>
                <span className="text-[10px] text-zinc-200 truncate" title={audio.name}>
                  {audio.name}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0" dir="ltr">
                {onUpdateAudioTrack && (
                  <>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={audio.muted ? 0 : audio.volume}
                      onChange={(e) =>
                        onUpdateAudioTrack(audio.id, {
                          volume: parseFloat(e.target.value),
                          muted: false,
                        })
                      }
                      className="w-10 accent-emerald-500 cursor-pointer"
                      title={`${Math.round(audio.volume * 100)}%`}
                    />
                    <button
                      onClick={() =>
                        onUpdateAudioTrack(audio.id, { offsetFrame: audio.offsetFrame - 12 })
                      }
                      title={t('nudgeAudioLeftTitle')}
                      className="px-1 rounded text-[9px] font-mono text-zinc-400 hover:text-white hover:bg-[#232736]"
                    >
                      -12
                    </button>
                    <button
                      onClick={() =>
                        onUpdateAudioTrack(audio.id, { offsetFrame: audio.offsetFrame + 12 })
                      }
                      title={t('nudgeAudioRightTitle')}
                      className="px-1 rounded text-[9px] font-mono text-zinc-400 hover:text-white hover:bg-[#232736]"
                    >
                      +12
                    </button>
                  </>
                )}
                {onDeleteAudioTrack && (
                  <button
                    onClick={() => onDeleteAudioTrack(audio.id)}
                    title={t('deleteAudioTitle')}
                    className="p-0.5 rounded text-zinc-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {/* Visual Layer Tracks */}
          {layers.map((layer) => {
            const isSelected = layer.id === selectedLayerId;
            return (
              <React.Fragment key={layer.id}>
                {/* Master Layer Row */}
                <div
                  onClick={() => onSelectLayer(layer.id)}
                  className={`h-8 px-2.5 border-b border-[#303640] flex items-center justify-between cursor-pointer transition-colors ${
                    isSelected ? 'bg-[#89A2CE]/15 text-white' : 'hover:bg-[#171925]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    {/* Expand Sub-Properties arrow */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLayerExpanded(layer.id);
                      }}
                      className="p-0.5 text-zinc-400 hover:text-white"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform ${
                          layer.expandedInTimeline ? 'rotate-0' : '-rotate-90'
                        }`}
                      />
                    </button>

                    {/* Color Tag */}
                    <div
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: layer.colorTag }}
                    />

                    {/* Layer Name */}
                    <span className="text-[11px] font-medium text-zinc-200 truncate max-w-[110px]">
                      {layer.name}
                    </span>
                  </div>

                  {/* Visibility & Lock Quick Toggles */}
                  <div className="flex items-center gap-1 text-zinc-500">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLayerVisibility(layer.id);
                      }}
                      className={`p-0.5 rounded hover:text-white ${layer.visible ? '' : 'text-zinc-600'}`}
                    >
                      <Eye className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLayerLock(layer.id);
                      }}
                      className={`p-0.5 rounded hover:text-white ${layer.locked ? 'text-amber-400' : ''}`}
                    >
                      <Lock className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Sub-Property Tracks when expanded (Position, Scale, Rotation, Opacity) */}
                {layer.expandedInTimeline && (
                  <div className="bg-[#111219] text-[10px] text-zinc-400 font-mono">
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('posTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'x', currentFrame, layer.transform.x)}
                        className="text-[#89A2CE] hover:text-[#89A2CE]"
                        title={t('addPosKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('scaleTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'scaleX', currentFrame, layer.transform.scaleX)}
                        className="text-[#89A2CE] hover:text-[#89A2CE]"
                        title={t('addScaleKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('rotTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'rotation', currentFrame, layer.transform.rotation)}
                        className="text-[#89A2CE] hover:text-[#89A2CE]"
                        title={t('addRotKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('opacityTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'opacity', currentFrame, layer.transform.opacity)}
                        className="text-[#89A2CE] hover:text-[#89A2CE]"
                        title={t('addOpacityKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Right Scrollable Timeline Canvas & Keyframe Grid (always LTR for frame coordinates) */}
        <div
          ref={rulerRef}
          dir="ltr"
          onMouseDown={handleRulerMouseDown}
          className="flex-1 overflow-x-auto overflow-y-auto relative bg-[#0e0f15]"
        >
          {/* Inner Width Container */}
          <div style={{ width: `${timelineContentWidth + 120}px` }} className="relative min-h-full">
            {/* Top Time Ruler with Frame Markers & Shot Markers */}
            <div className="h-6 bg-[#23272F] border-b border-[#222638] sticky top-0 z-30 flex items-center cursor-pointer select-none">
              {shotBoundaries.map((sb) => (
                <div
                  key={`shot-mk-${sb.id}`}
                  style={{ left: `${sb.start * pixelsPerFrame}px` }}
                  className="absolute top-0 h-2.5 border-l border-cyan-400/70 pointer-events-none"
                  title={sb.title}
                >
                  <span className="text-[8px] font-mono-numbers text-cyan-300/90 pl-1 leading-none block">
                    S{sb.num}
                  </span>
                </div>
              ))}
              {Array.from({ length: Math.ceil(totalFrames / tickStep) + 1 }).map((_, i) => {
                const frame = i * tickStep;
                const isMajor = frame % majorTickMod === 0;
                return (
                  <div
                    key={`ruler-tick-${frame}`}
                    style={{ left: `${frame * pixelsPerFrame}px` }}
                    className="absolute top-0 bottom-0 flex flex-col justify-end pointer-events-none"
                  >
                    <div
                      className={`w-px ${isMajor ? 'h-3 bg-zinc-400' : 'h-1.5 bg-zinc-600/80'}`}
                    />
                    {isMajor && (
                      <span className="text-[9px] font-mono-numbers text-zinc-400 pl-1 -translate-y-1.5">
                        {frame}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Draggable Red Playhead Needle line running across all tracks */}
            <div
              style={{ left: `${currentFrame * pixelsPerFrame}px` }}
              className="absolute top-0 bottom-0 w-px bg-rose-500 z-40 pointer-events-none shadow-[0_0_8px_rgba(244,63,94,0.6)]"
            >
              {/* Playhead Needle Head */}
              <div className="w-3 h-4 bg-rose-500 text-white rounded-b -translate-x-1/2 flex items-center justify-center shadow">
                <div className="w-1 h-1 bg-white rounded-full"></div>
              </div>
            </div>

            {/* Work Area Range Bracket (Start & End) */}
            <div
              style={{
                left: `${workArea.start * pixelsPerFrame}px`,
                width: `${Math.max(2, (workArea.end - workArea.start) * pixelsPerFrame)}px`,
              }}
              className="absolute top-0 h-1 bg-[#89A2CE]/65 z-20 pointer-events-none"
            />

            {/* Audio Track Waveform Lanes (Downsampled to <= 220 bars for 3-minute speed) */}
            {audioTracks.map((audio) => {
              const bars = downsampleWaveform(audio.waveforms, totalFrames, 220);
              return (
                <div
                  key={`lane-${audio.id}`}
                  className={`h-8 border-b border-[#1f212f] relative flex items-center ${
                    audio.muted ? 'bg-zinc-900/35 opacity-40' : 'bg-emerald-950/10'
                  }`}
                >
                  <div
                    style={{
                      left: `${audio.offsetFrame * pixelsPerFrame}px`,
                      width: `${Math.max(12, audio.durationFrames * pixelsPerFrame)}px`,
                    }}
                    className="absolute inset-y-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 overflow-hidden flex items-center"
                  >
                    {bars.map((bar, idx) => (
                      <div
                        key={`wave-${idx}`}
                        style={{
                          left: `${bar.frame * pixelsPerFrame}px`,
                          height: `${Math.max(3, bar.peak * 22 * audio.volume)}px`,
                        }}
                        className="absolute w-0.5 bg-emerald-400/75 rounded-full"
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Layer Keyframe Tracks */}
            {layers.map((layer) => {
              const isSelected = layer.id === selectedLayerId;
              return (
                <React.Fragment key={`lane-layer-${layer.id}`}>
                  {/* Master Layer Summary Lane */}
                  <div
                    onClick={() => onSelectLayer(layer.id)}
                    className={`h-8 border-b border-[#1f212f] relative ${
                      isSelected ? 'bg-[#4B6B9B]/12' : 'bg-transparent'
                    }`}
                  >
                    {/* Render aggregated keyframes */}
                    {Object.entries(layer.keyframes).flatMap(([prop, kfs]) =>
                      kfs?.map((kf) => (
                        <KeyframeDiamond
                          key={`${layer.id}-${prop}-${kf.id}`}
                          kf={kf}
                          layerId={layer.id}
                          prop={prop}
                          pixelsPerFrame={pixelsPerFrame}
                          isSelected={selectedKeyIdSet.has(`${layer.id}::${prop}::${kf.id}`)}
                          onClick={(e) => handleSelectKeyframeDiamond(e, layer.id, prop, kf)}
                          onContextMenu={(e) => handleKeyframeContextMenu(e, layer.id, prop, kf)}
                        />
                      ))
                    )}
                  </div>

                  {/* Expanded Sub-Property Lanes */}
                  {layer.expandedInTimeline && (
                    <>
                      {/* X / Y Position Lane */}
                      <div className="h-6 border-b border-[#191a24] relative bg-[#0b0c11]">
                        {layer.keyframes.x?.map((kf) => (
                          <KeyframeDiamond
                            key={`x-${kf.id}`}
                            kf={kf}
                            layerId={layer.id}
                            prop="x"
                            pixelsPerFrame={pixelsPerFrame}
                            isSelected={selectedKeyIdSet.has(`${layer.id}::x::${kf.id}`)}
                            onClick={(e) => handleSelectKeyframeDiamond(e, layer.id, 'x', kf)}
                            onContextMenu={(e) => handleKeyframeContextMenu(e, layer.id, 'x', kf)}
                          />
                        ))}
                      </div>

                      {/* Scale Lane */}
                      <div className="h-6 border-b border-[#191a24] relative bg-[#0b0c11]">
                        {layer.keyframes.scaleX?.map((kf) => (
                          <KeyframeDiamond
                            key={`s-${kf.id}`}
                            kf={kf}
                            layerId={layer.id}
                            prop="scaleX"
                            pixelsPerFrame={pixelsPerFrame}
                            isSelected={selectedKeyIdSet.has(`${layer.id}::scaleX::${kf.id}`)}
                            onClick={(e) => handleSelectKeyframeDiamond(e, layer.id, 'scaleX', kf)}
                            onContextMenu={(e) => handleKeyframeContextMenu(e, layer.id, 'scaleX', kf)}
                          />
                        ))}
                      </div>

                      {/* Rotation Lane */}
                      <div className="h-6 border-b border-[#191a24] relative bg-[#0b0c11]">
                        {layer.keyframes.rotation?.map((kf) => (
                          <KeyframeDiamond
                            key={`r-${kf.id}`}
                            kf={kf}
                            layerId={layer.id}
                            prop="rotation"
                            pixelsPerFrame={pixelsPerFrame}
                            isSelected={selectedKeyIdSet.has(`${layer.id}::rotation::${kf.id}`)}
                            onClick={(e) => handleSelectKeyframeDiamond(e, layer.id, 'rotation', kf)}
                            onContextMenu={(e) => handleKeyframeContextMenu(e, layer.id, 'rotation', kf)}
                          />
                        ))}
                      </div>

                      {/* Opacity Lane */}
                      <div className="h-6 border-b border-[#191a24] relative bg-[#0b0c11]">
                        {layer.keyframes.opacity?.map((kf) => (
                          <KeyframeDiamond
                            key={`o-${kf.id}`}
                            kf={kf}
                            layerId={layer.id}
                            prop="opacity"
                            pixelsPerFrame={pixelsPerFrame}
                            isSelected={selectedKeyIdSet.has(`${layer.id}::opacity::${kf.id}`)}
                            onClick={(e) => handleSelectKeyframeDiamond(e, layer.id, 'opacity', kf)}
                            onContextMenu={(e) => handleKeyframeContextMenu(e, layer.id, 'opacity', kf)}
                          />
                        ))}
                      </div>
                    </>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Keyframe(s) Inspector Popover */}
      {resolvedSelectedKeyframes.length > 0 && primarySelectedKeyframe && (() => {
        const isMulti = resolvedSelectedKeyframes.length > 1;
        const interps = new Set(resolvedSelectedKeyframes.map((item) => item.kf.interpolation));
        const sharedInterp = interps.size === 1 ? primarySelectedKeyframe.kf.interpolation : '';
        const batchTargets = resolvedSelectedKeyframes.map((item) => ({
          layerId: item.layerId,
          property: item.prop,
          keyframeId: item.kf.id,
        }));

        return (
          <div className="absolute bottom-3 end-6 bg-[#1a1c27] border border-[#2b2e40] rounded-md shadow-2xl p-2.5 z-50 flex flex-col gap-1.5 text-xs">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5">
                {isMulti ? (
                  <span className="text-[#89A2CE] font-semibold tabular-nums">
                    {t('keyframesSelectedCount', { count: resolvedSelectedKeyframes.length })}
                  </span>
                ) : (
                  <>
                    <span className="text-zinc-400">
                      {t('keyframePrefix', { frame: primarySelectedKeyframe.kf.frame })}
                    </span>
                    <span className="font-mono tabular-nums text-zinc-100 font-bold">
                      {primarySelectedKeyframe.kf.value}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-zinc-400">
                  {isMulti ? t('batchApplyEasing') : t('easingLabel')}
                </span>
                <select
                  value={sharedInterp}
                  onChange={(e) => {
                    if (!e.target.value) return;
                    applyInterpolationToTargets(batchTargets, e.target.value as InterpolationType);
                  }}
                  className="bg-[#232635] text-zinc-200 border border-[#34384d] rounded px-2 py-0.5 outline-none text-[11px]"
                >
                  {sharedInterp === '' && <option value="" disabled>—</option>}
                  <option value="linear">{t('interpLinear')}</option>
                  <option value="easeIn">{t('interpEaseIn')}</option>
                  <option value="easeOut">{t('interpEaseOut')}</option>
                  <option value="easeInOut">{t('interpEaseInOut')}</option>
                  <option value="bounce">{t('interpBounce')}</option>
                  <option value="elastic">{t('interpElastic')}</option>
                  <option value="bezier">{t('interpBezier')}</option>
                  <option value="hold">{t('interpHold')}</option>
                </select>
              </div>

              <button
                onClick={() => deleteTargets(batchTargets)}
                className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded transition-colors"
                title={
                  isMulti
                    ? t('deleteSelectedKeyframes', { count: resolvedSelectedKeyframes.length })
                    : t('deleteKeyframe')
                }
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setSelectedKeyRefs([])}
                className="text-zinc-500 hover:text-zinc-300 text-xs px-1"
                title={t('clearKeyframeSelection')}
              >
                ✕
              </button>
            </div>
            <div className="text-[10px] text-zinc-500">{t('keyframeMultiSelectHint')}</div>
          </div>
        );
      })()}

      {/* Right-Click Keyframe Context Menu */}
      {contextMenu && (() => {
        const targets =
          resolvedSelectedKeyframes.length > 0
            ? resolvedSelectedKeyframes.map((item) => ({
                layerId: item.layerId,
                property: item.prop,
                keyframeId: item.kf.id,
              }))
            : [{ layerId: contextMenu.layerId, property: contextMenu.prop, keyframeId: contextMenu.kf.id }];

        const easingItems: { id: InterpolationType; label: string; color: string }[] = [
          { id: 'linear', label: t('interpLinear'), color: '#e4e4e7' },
          { id: 'easeIn', label: t('interpEaseIn'), color: '#ec4899' },
          { id: 'easeOut', label: t('interpEaseOut'), color: '#06b6d4' },
          { id: 'easeInOut', label: t('interpEaseInOut'), color: '#8b5cf6' },
          { id: 'bounce', label: t('interpBounce'), color: '#10b981' },
          { id: 'elastic', label: t('interpElastic'), color: '#14b8a6' },
          { id: 'bezier', label: t('interpBezier'), color: '#f59e0b' },
          { id: 'hold', label: t('interpHold'), color: '#ef4444' },
        ];

        return (
          <div
            style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-[120] w-56 bg-[#1a1d26] border border-[#353C46] rounded-md shadow-2xl py-1.5 text-[11px] text-zinc-200"
          >
            <div className="px-3 py-1 border-b border-[#2c313d] flex items-center justify-between text-[10px] text-zinc-400">
              <span className="font-mono tabular-nums">
                {targets.length > 1
                  ? t('keyframesSelectedCount', { count: targets.length })
                  : `F${contextMenu.kf.frame} · ${contextMenu.prop}`}
              </span>
              <span className="text-zinc-500 font-mono tabular-nums">{contextMenu.kf.value}</span>
            </div>

            <button
              onClick={() => {
                onSetCurrentFrame(contextMenu.kf.frame);
                setContextMenu(null);
              }}
              className="w-full text-start px-3 py-1.5 hover:bg-[#2a303d] transition-colors flex items-center justify-between"
            >
              <span>{t('jumpToKeyframeFrame', { frame: contextMenu.kf.frame })}</span>
            </button>

            <button
              onClick={() => {
                selectAllOnTrack(contextMenu.layerId, contextMenu.prop);
                setContextMenu(null);
              }}
              className="w-full text-start px-3 py-1.5 hover:bg-[#2a303d] transition-colors border-b border-[#2c313d]"
            >
              <span>{t('selectTrackKeyframes')}</span>
            </button>

            <div className="px-3 pt-1.5 pb-1 text-[10px] text-zinc-400 font-medium">
              {targets.length > 1 ? t('batchApplyEasing') : t('easingLabel')}
            </div>

            <div className="px-1.5 pb-1 grid grid-cols-1 gap-0.5">
              {easingItems.map((item) => {
                const isActive = contextMenu.kf.interpolation === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      applyInterpolationToTargets(targets, item.id);
                      setContextMenu(null);
                    }}
                    className={`w-full text-start px-2 py-1 rounded flex items-center gap-2 transition-colors ${
                      isActive
                        ? 'bg-[#4B6B9B]/35 text-white font-medium'
                        : 'hover:bg-[#2a303d] text-zinc-300'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="border-t border-[#2c313d] mt-1 pt-1 px-1.5">
              <button
                onClick={() => {
                  deleteTargets(targets);
                  setContextMenu(null);
                }}
                className="w-full text-start px-2 py-1.5 rounded text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 transition-colors flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {targets.length > 1
                    ? t('deleteSelectedKeyframes', { count: targets.length })
                    : t('deleteKeyframe')}
                </span>
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

// Sub-component for individual Keyframe Diamond (◆)
function KeyframeDiamond({
  kf,
  layerId,
  prop,
  pixelsPerFrame,
  isSelected,
  onClick,
  onContextMenu,
}: {
  kf: Keyframe;
  layerId: string;
  prop: string;
  pixelsPerFrame: number;
  isSelected: boolean;
  onClick: (e: React.MouseEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const getInterpolationColor = () => {
    switch (kf.interpolation) {
      case 'easeInOut':
        return '#8b5cf6';
      case 'easeOut':
        return '#06b6d4';
      case 'easeIn':
        return '#ec4899';
      case 'bounce':
        return '#10b981';
      case 'elastic':
        return '#14b8a6';
      case 'bezier':
        return '#f59e0b';
      case 'hold':
        return '#ef4444';
      default:
        return '#e4e4e7';
    }
  };

  return (
    <div
      data-kf-id={`${layerId}-${prop}-${kf.id}`}
      onClick={(e) => onClick(e)}
      onContextMenu={(e) => onContextMenu(e)}
      style={{
        left: `${kf.frame * pixelsPerFrame}px`,
      }}
      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 cursor-pointer z-10 hover:scale-125 transition-transform"
      title={`Frame ${kf.frame} | Value: ${kf.value} (${kf.interpolation})`}
    >
      <div
        style={{
          backgroundColor: getInterpolationColor(),
          borderColor: isSelected ? '#ffffff' : '#1e1f2b',
        }}
        className={`w-2.5 h-2.5 rotate-45 border shadow-sm ${
          isSelected ? 'ring-2 ring-[#89A2CE] ring-offset-1 ring-offset-black' : ''
        }`}
      />
    </div>
  );
}
