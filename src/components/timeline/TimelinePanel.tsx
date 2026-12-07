import React, { useRef, useState, useEffect } from 'react';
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
  Plus,
  Trash2,
  Sliders,
  MoveHorizontal,
  Maximize2,
} from 'lucide-react';
import { Layer, Keyframe, InterpolationType, AudioTrack, Shot } from '../../types/animation';
import { audioEngine } from '../../engine/audioEngine';
import { useI18n } from '../../i18n/LanguageContext';
import { FRAME_RATE_OPTIONS } from '../../data/videoProfiles';

interface TimelinePanelProps {
  layers: Layer[];
  shots?: Shot[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  currentFrame: number;
  totalFrames: number;
  fps: number;
  isPlaying: boolean;
  loop: boolean;
  snapping: boolean;
  workArea: { start: number; end: number };
  audioTracks: AudioTrack[];
  onSetCurrentFrame: (frame: number) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onToggleLoop: () => void;
  onToggleSnapping: () => void;
  onChangeFps: (fps: number) => void;
  onAddKeyframe: (layerId: string, property: string, frame: number, value: number) => void;
  onDeleteKeyframe: (layerId: string, property: string, keyframeId: string) => void;
  onUpdateKeyframeInterpolation: (
    layerId: string,
    property: string,
    keyframeId: string,
    interpolation: InterpolationType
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
  loop,
  snapping,
  workArea,
  audioTracks,
  onSetCurrentFrame,
  onTogglePlay,
  onStop,
  onToggleLoop,
  onToggleSnapping,
  onChangeFps,
  onAddKeyframe,
  onDeleteKeyframe,
  onUpdateKeyframeInterpolation,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onToggleLayerExpanded,
  onOpenGraphEditor,
  isGraphEditorOpen,
}) => {
  const { t } = useI18n();
  const rulerRef = useRef<HTMLDivElement>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [selectedKeyframe, setSelectedKeyframe] = useState<{
    layerId: string;
    prop: string;
    kf: Keyframe;
  } | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1); // Pixels per frame multiplier
  const [timelineHeight, setTimelineHeight] = useState<number>(210);
  const [isResizingHeight, setIsResizingHeight] = useState(false);

  const shotBoundaries = React.useMemo(() => {
    if (!shots || shots.length === 0) return [];
    let cursor = 0;
    return shots.map((sh, i) => {
      const start = cursor;
      cursor += Math.max(1, sh.duration);
      return { id: sh.id, num: i + 1, start, end: cursor, title: sh.title };
    });
  }, [shots]);

  const pixelsPerFrame = Math.max(6, 10 * zoomLevel);
  const timelineContentWidth = totalFrames * pixelsPerFrame;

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
      className="bg-[#0f1118] border-t border-[#1f2230] flex flex-col select-none relative z-20 shrink-0 text-xs"
    >
      {/* Resizable Height Handle */}
      <div
        onMouseDown={() => setIsResizingHeight(true)}
        className="h-1.5 w-full bg-[#151822] hover:bg-violet-500/45 cursor-row-resize transition-colors flex items-center justify-center"
        title={t('dragResizeTimeline')}
      >
        <div className="w-10 h-0.5 bg-zinc-700 rounded" />
      </div>

      {/* Timeline Header Controls Bar */}
      <div className="h-9 px-3 bg-[#13151e] border-b border-[#1f2230] flex items-center justify-between">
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
                : 'bg-violet-600 hover:bg-violet-500 text-white shadow-sm'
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
            <span className="text-violet-400 font-bold text-xs">{formatTimecode(currentFrame)}</span>
            <span className="text-zinc-600">|</span>
            <span className="text-zinc-400 text-[11px]">
              F <strong className="text-zinc-200">{String(currentFrame).padStart(3, '0')}</strong> / {totalFrames}
            </span>
          </div>
        </div>

        {/* Center: Graph Editor & Property Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={onOpenGraphEditor}
            className={`px-2.5 py-1 rounded text-[11px] font-medium flex items-center gap-1.5 transition-colors border ${
              isGraphEditorOpen
                ? 'bg-violet-600 border-violet-500 text-white'
                : 'bg-[#1b1d28] border-[#292c3d] text-zinc-300 hover:bg-[#242738]'
            }`}
            title={t('toggleGraphEditorTitle')}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{t('graphEditor')}</span>
          </button>
        </div>

        {/* Right: Snapping, Loop, FPS & Zoom */}
        <div className="flex items-center gap-3">
          {/* Snapping Toggle */}
          <button
            onClick={onToggleSnapping}
            className={`p-1 rounded transition-colors ${
              snapping ? 'text-violet-400 bg-violet-600/20' : 'text-zinc-500 hover:text-zinc-300'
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

          {/* FPS Selector */}
          <div className="flex items-center gap-1 text-[11px] text-zinc-400">
            <span>{t('fpsLabel')}</span>
            <select
              value={fps}
              onChange={(e) => onChangeFps(Number(e.target.value))}
              className="bg-[#1a1c26] text-zinc-200 border border-[#2b2e40] rounded px-1.5 py-0.5 outline-none font-mono"
            >
              {FRAME_RATE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value}
                </option>
              ))}
            </select>
          </div>

          {/* Timeline Zoom Slider */}
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <span>{t('zoomLabel')}</span>
            <input
              type="range"
              min="0.4"
              max="2.5"
              step="0.1"
              value={zoomLevel}
              onChange={(e) => setZoomLevel(parseFloat(e.target.value))}
              className="w-16 accent-violet-600 cursor-pointer"
            />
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

          {/* Audio Tracks Row Header */}
          {audioTracks.map((audio) => (
            <div
              key={audio.id}
              className="h-8 px-3 border-b border-[#1f212f] flex items-center justify-between bg-[#151722]"
            >
              <div className="flex items-center gap-2 truncate">
                <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-[11px] text-zinc-200 truncate">{audio.name}</span>
              </div>
              <span className="text-[10px] text-emerald-400/80 font-mono">{t('audioBadge')}</span>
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
                  className={`h-8 px-2.5 border-b border-[#1b1e2c] flex items-center justify-between cursor-pointer transition-colors ${
                    isSelected ? 'bg-violet-500/15 text-white' : 'hover:bg-[#171925]'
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
                        className="text-violet-400 hover:text-violet-300"
                        title={t('addPosKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('scaleTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'scaleX', currentFrame, layer.transform.scaleX)}
                        className="text-violet-400 hover:text-violet-300"
                        title={t('addScaleKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('rotTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'rotation', currentFrame, layer.transform.rotation)}
                        className="text-violet-400 hover:text-violet-300"
                        title={t('addRotKf')}
                      >
                        {t('addKeyBtn')}
                      </button>
                    </div>
                    <div className="h-6 ps-8 pe-2 flex items-center justify-between border-b border-[#191a24]">
                      <span>{t('opacityTrack')}</span>
                      <button
                        onClick={() => onAddKeyframe(layer.id, 'opacity', currentFrame, layer.transform.opacity)}
                        className="text-violet-400 hover:text-violet-300"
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
            <div className="h-6 bg-[#13151e] border-b border-[#222638] sticky top-0 z-30 flex items-center cursor-pointer select-none">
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
              {Array.from({ length: Math.ceil(totalFrames / 5) + 1 }).map((_, i) => {
                const frame = i * 5;
                const isMajor = frame % 10 === 0;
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
                width: `${(workArea.end - workArea.start) * pixelsPerFrame}px`,
              }}
              className="absolute top-0 h-1 bg-violet-500/50 z-20 pointer-events-none"
            />

            {/* Audio Track Waveform Lanes */}
            {audioTracks.map((audio) => (
              <div
                key={`lane-${audio.id}`}
                className="h-8 border-b border-[#1f212f] relative bg-emerald-950/10 flex items-center"
              >
                {/* Pre-computed procedural audio waveforms */}
                <div className="flex items-center h-full w-full opacity-60">
                  {audio.waveforms.slice(0, totalFrames).map((peak, idx) => (
                    <div
                      key={`wave-${idx}`}
                      style={{
                        left: `${idx * pixelsPerFrame}px`,
                        height: `${Math.max(4, peak * 22)}px`,
                      }}
                      className="absolute w-1 bg-emerald-500/70 rounded-full"
                    />
                  ))}
                </div>
              </div>
            ))}

            {/* Layer Keyframe Tracks */}
            {layers.map((layer) => {
              const isSelected = layer.id === selectedLayerId;
              return (
                <React.Fragment key={`lane-layer-${layer.id}`}>
                  {/* Master Layer Summary Lane */}
                  <div
                    onClick={() => onSelectLayer(layer.id)}
                    className={`h-8 border-b border-[#1f212f] relative ${
                      isSelected ? 'bg-violet-950/20' : 'bg-transparent'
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
                          isSelected={selectedKeyframe?.kf.id === kf.id}
                          onClick={() => setSelectedKeyframe({ layerId: layer.id, prop, kf })}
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
                            isSelected={selectedKeyframe?.kf.id === kf.id}
                            onClick={() => setSelectedKeyframe({ layerId: layer.id, prop: 'x', kf })}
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
                            isSelected={selectedKeyframe?.kf.id === kf.id}
                            onClick={() => setSelectedKeyframe({ layerId: layer.id, prop: 'scaleX', kf })}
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
                            isSelected={selectedKeyframe?.kf.id === kf.id}
                            onClick={() => setSelectedKeyframe({ layerId: layer.id, prop: 'rotation', kf })}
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
                            isSelected={selectedKeyframe?.kf.id === kf.id}
                            onClick={() => setSelectedKeyframe({ layerId: layer.id, prop: 'opacity', kf })}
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

      {/* Selected Keyframe Inspector Popover */}
      {selectedKeyframe && (
        <div className="absolute bottom-3 end-6 bg-[#1a1c27] border border-[#2b2e40] rounded-md shadow-2xl p-2.5 z-50 flex items-center gap-3 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">{t('keyframePrefix', { frame: selectedKeyframe.kf.frame })}</span>
            <span className="font-mono text-zinc-100 font-bold">{selectedKeyframe.kf.value}</span>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-zinc-400">{t('easingLabel')}</span>
            <select
              value={selectedKeyframe.kf.interpolation}
              onChange={(e) =>
                onUpdateKeyframeInterpolation(
                  selectedKeyframe.layerId,
                  selectedKeyframe.prop,
                  selectedKeyframe.kf.id,
                  e.target.value as InterpolationType
                )
              }
              className="bg-[#232635] text-zinc-200 border border-[#34384d] rounded px-2 py-0.5 outline-none text-[11px]"
            >
              <option value="linear">{t('interpLinear')}</option>
              <option value="easeIn">{t('interpEaseIn')}</option>
              <option value="easeOut">{t('interpEaseOut')}</option>
              <option value="easeInOut">{t('interpEaseInOut')}</option>
              <option value="bezier">{t('interpBezier')}</option>
              <option value="hold">{t('interpHold')}</option>
            </select>
          </div>

          <button
            onClick={() => {
              onDeleteKeyframe(
                selectedKeyframe.layerId,
                selectedKeyframe.prop,
                selectedKeyframe.kf.id
              );
              setSelectedKeyframe(null);
            }}
            className="p-1 text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 rounded transition-colors"
            title={t('deleteKeyframe')}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => setSelectedKeyframe(null)}
            className="text-zinc-500 hover:text-zinc-300 text-xs px-1"
          >
            ✕
          </button>
        </div>
      )}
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
}: {
  kf: Keyframe;
  layerId: string;
  prop: string;
  pixelsPerFrame: number;
  isSelected: boolean;
  onClick: () => void;
}) {
  const getInterpolationColor = () => {
    switch (kf.interpolation) {
      case 'easeInOut':
        return '#8b5cf6';
      case 'easeOut':
        return '#06b6d4';
      case 'easeIn':
        return '#ec4899';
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
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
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
          isSelected ? 'ring-2 ring-violet-400 ring-offset-1 ring-offset-black' : ''
        }`}
      />
    </div>
  );
}
