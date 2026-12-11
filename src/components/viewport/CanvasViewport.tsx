import React, { useRef, useState, useEffect } from 'react';
import {
  Layer,
  ToolType,
  ViewMode,
  LayerTransform,
  CameraData,
  SceneAtmosphere,
  SceneLens,
} from '../../types/animation';
import {
  getInterpolatedLayerTransform,
  getGlobalLayerTransform,
  computeMotionPathPoints,
  solveCharacterRigBones,
  evaluateLayerVelocity,
} from '../../engine/animationEngine';
import { useMotionSystem } from '../../motion/MotionSystemContext';
import {
  Grid,
  Maximize2,
  Minimize2,
  Eye,
  Sliders,
  Move,
  RotateCw,
  Compass,
  Crosshair,
  Layers,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface CanvasViewportProps {
  layers: Layer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  currentFrame: number;
  totalFrames: number;
  canvasWidth: number;
  canvasHeight: number;
  activeTool: ToolType;
  camera: CameraData;
  onUpdateLayerTransform: (layerId: string, transform: Partial<LayerTransform>) => void;
  onionSkinEnabled: boolean;
  onToggleOnionSkin: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showGuides: boolean;
  onToggleGuides: () => void;
  showSafeAreas: boolean;
  onToggleSafeAreas: () => void;
  showMotionPath: boolean;
  onToggleMotionPath: () => void;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  atmosphere?: SceneAtmosphere;
  lens?: SceneLens;
}

export const CanvasViewport: React.FC<CanvasViewportProps> = ({
  layers,
  selectedLayerId,
  onSelectLayer,
  currentFrame,
  totalFrames,
  canvasWidth,
  canvasHeight,
  activeTool,
  camera,
  onUpdateLayerTransform,
  onionSkinEnabled,
  onToggleOnionSkin,
  showGrid,
  onToggleGrid,
  showGuides,
  onToggleGuides,
  showSafeAreas,
  onToggleSafeAreas,
  showMotionPath,
  onToggleMotionPath,
  viewMode,
  onChangeViewMode,
  atmosphere,
  lens,
}) => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState<number>(0.85);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Transform handle dragging
  const [isDraggingLayer, setIsDraggingLayer] = useState(false);
  const [dragStartPos, setDragStartPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [initialTransform, setInitialTransform] = useState<LayerTransform | null>(null);
  const [activeHandle, setActiveHandle] = useState<string | null>(null);

  const { config, isCategoryActive, effectiveReducedMotion } = useMotionSystem();
  const motionBlurActive = isCategoryActive('canvasMotionBlur') && !effectiveReducedMotion;
  const parallaxActive = isCategoryActive('parallaxDepth') && !effectiveReducedMotion;
  const [parallaxOffset, setParallaxOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const selectedLayer = layers.find((l) => l.id === selectedLayerId);

  // Auto-fit canvas on initial mount
  useEffect(() => {
    if (containerRef.current) {
      const { clientWidth, clientHeight } = containerRef.current;
      const scaleX = (clientWidth - 80) / canvasWidth;
      const scaleY = (clientHeight - 80) / canvasHeight;
      const fitZoom = Math.min(scaleX, scaleY, 1);
      setZoom(Math.max(0.2, fitZoom));
      setPan({ x: 0, y: 0 });
    }
  }, [canvasWidth, canvasHeight]);

  // Handle Mouse Down on Viewport
  const handleMouseDown = (e: React.MouseEvent) => {
    // If Space is pressed or Hand tool is active, start panning
    if (e.button === 1 || activeTool === 'hand' || e.altKey) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }

    if (e.target === containerRef.current || (e.target as HTMLElement).tagName === 'CANVAS') {
      // Clicked empty background
      if (activeTool === 'select') {
        onSelectLayer(null);
      }
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      setPan({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    if (isDraggingLayer && selectedLayer && initialTransform) {
      const dx = (e.clientX - dragStartPos.x) / zoom;
      const dy = (e.clientY - dragStartPos.y) / zoom;

      if (activeHandle === 'move' || activeTool === 'move' || activeTool === 'select') {
        onUpdateLayerTransform(selectedLayer.id, {
          x: Math.round(initialTransform.x + dx),
          y: Math.round(initialTransform.y + dy),
        });
      } else if (activeHandle === 'rotate' || activeTool === 'rotate') {
        const rad = Math.atan2(dy, dx);
        const deg = (rad * 180) / Math.PI;
        onUpdateLayerTransform(selectedLayer.id, {
          rotation: Math.round((initialTransform.rotation + deg) % 360),
        });
      } else if (activeHandle === 'se' || activeTool === 'scale') {
        const factor = 1 + dx / 150;
        onUpdateLayerTransform(selectedLayer.id, {
          scaleX: Number((initialTransform.scaleX * factor).toFixed(2)),
          scaleY: Number((initialTransform.scaleY * factor).toFixed(2)),
        });
      }
      return;
    }

    if (parallaxActive && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
        const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
        const strength = 10 * config.parallaxStrength * config.intensity;
        setParallaxOffset({
          x: Number((nx * strength).toFixed(2)),
          y: Number((ny * strength).toFixed(2)),
        });
      }
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    setIsDraggingLayer(false);
    setActiveHandle(null);
    setInitialTransform(null);
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const zoomFactor = e.deltaY > 0 ? 0.9 : 1.1;
      setZoom((prev) => Math.max(0.15, Math.min(3.5, prev * zoomFactor)));
    } else {
      setPan((prev) => ({
        x: prev.x - e.deltaX,
        y: prev.y - e.deltaY,
      }));
    }
  };

  // Start dragging a layer / handle
  const startDragTransform = (handle: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!selectedLayer) return;
    const currentT = getInterpolatedLayerTransform(selectedLayer, currentFrame);
    setIsDraggingLayer(true);
    setActiveHandle(handle);
    setDragStartPos({ x: e.clientX, y: e.clientY });
    setInitialTransform(currentT);
  };

  // Motion path points for selected layer
  const motionPathPoints =
    showMotionPath && selectedLayer
      ? computeMotionPathPoints(selectedLayer, layers, 0, totalFrames, 2)
      : [];

  // Onion skin frames: [current - 4, current - 2, current + 2, current + 4]
  const onionFrames = onionSkinEnabled
    ? [-4, -2, 2, 4].filter((offset) => currentFrame + offset >= 0 && currentFrame + offset <= totalFrames)
    : [];

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={() => setParallaxOffset({ x: 0, y: 0 })}
      onWheel={handleWheel}
      className="relative flex-1 h-full bg-[#141518] overflow-hidden select-none cursor-default flex items-center justify-center"
    >
      {/* Viewport Control Bar Header */}
      <div className="absolute top-2 left-3 right-3 flex items-center justify-between z-30 pointer-events-none">
        {/* Left: View Mode Selector */}
        <div className="flex items-center gap-1 bg-[#292E36]/95 backdrop-blur border border-[#353C46] p-1 rounded-md pointer-events-auto text-[11px] shadow-lg">
          {([
            { id: 'design', label: t('viewModeDesign') },
            { id: 'animation', label: t('viewModeAnimation') },
            { id: 'camera', label: t('viewModeCamera') },
            { id: 'wireframe', label: t('viewModeWireframe') },
            { id: 'render', label: t('viewModeRender') },
          ] as { id: ViewMode; label: string }[]).map((mode) => (
            <button
              key={mode.id}
              onClick={() => onChangeViewMode(mode.id)}
              className={`px-2 py-0.5 rounded capitalize font-medium transition-colors ${
                viewMode === mode.id
                  ? 'bg-[#4B6B9B] text-[#F1F5FA]'
                  : 'text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        {/* Center / Right: Overlays, Guides & Zoom Controls */}
        <div className="flex items-center gap-1.5 bg-[#292E36]/95 backdrop-blur border border-[#353C46] p-1 rounded-md pointer-events-auto text-xs shadow-lg">
          {/* Onion Skin */}
          <button
            onClick={onToggleOnionSkin}
            title={t('onionSkinTitle')}
            className={`px-2 py-0.5 rounded flex items-center gap-1 text-[11px] font-medium transition-colors ${
              onionSkinEnabled
                ? 'bg-[#85AFA1]/20 text-[#85AFA1] border border-[#85AFA1]/45'
                : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{t('onionSkin')}</span>
          </button>

          {/* Grid Toggle */}
          <button
            onClick={onToggleGrid}
            title={t('gridTitle')}
            className={`p-1 rounded transition-colors ${
              showGrid ? 'bg-[#4B6B9B]/35 text-[#89A2CE]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          {/* Safe Areas */}
          <button
            onClick={onToggleSafeAreas}
            title={t('safeAreasTitle')}
            className={`p-1 rounded transition-colors ${
              showSafeAreas ? 'bg-[#C9AD7D]/25 text-[#C9AD7D]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>

          {/* Motion Path */}
          <button
            onClick={onToggleMotionPath}
            title={t('motionPathTitle')}
            className={`p-1 rounded transition-colors ${
              showMotionPath ? 'bg-[#B194BF]/25 text-[#B194BF]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-3.5 bg-[#353C46]"></span>

          {/* Zoom In / Out / Reset */}
          <button
            onClick={() => setZoom((z) => Math.max(0.2, z - 0.1))}
            className="p-1 rounded text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640]"
            title={t('zoomOutTitle')}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <span className="text-[11px] font-mono text-[#D5DAE2] min-w-10 text-center">
            {Math.round(zoom * 100)}%
          </span>

          <button
            onClick={() => setZoom((z) => Math.min(3, z + 0.1))}
            className="p-1 rounded text-[#9DA5B4] hover:text-[#D5DAE2] hover:bg-[#303640]"
            title={t('zoomInTitle')}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={() => {
              setZoom(0.85);
              setPan({ x: 0, y: 0 });
            }}
            className="px-1.5 py-0.5 text-[10px] text-[#9DA5B4] hover:text-[#E4E8EE] rounded hover:bg-[#303640]"
            title={t('fitTitle')}
          >
            {t('fit')}
          </button>
        </div>
      </div>

      {/* Main Transformable Canvas Container (achromatic neutral stage for true-color artwork accuracy) */}
      {(() => {
        const focalScale = viewMode === 'camera' && lens
          ? Number(Math.max(0.86, Math.min(1.24, 1 + ((lens.focalLength - 35) / 100) * 0.24)).toFixed(3))
          : 1;
        const perspDeg = viewMode === 'camera' && lens?.perspectiveCorrection ? lens.perspectiveCorrection * 0.25 : 0;
        return (
      <div
        dir="ltr"
        style={{
          transform: `translate(${pan.x + (camera?.panX || 0)}px, ${pan.y + (camera?.panY || 0)}px) rotate(${(camera?.roll || 0) + perspDeg}deg) scale(${zoom * (camera?.zoom || 1) * focalScale})`,
          transformOrigin: 'center center',
          width: canvasWidth,
          height: canvasHeight,
        }}
        className="relative bg-[#18191D] shadow-2xl transition-transform duration-75 ease-out select-none border border-[#353C46]"
      >
        {/* Background Grid Pattern if active */}
        {showGrid && (
          <div className="absolute inset-0 studio-grid-bg pointer-events-none opacity-40"></div>
        )}

        {/* Cinematic Atmospheric Volumetric Fog & Color Tint */}
        {atmosphere && atmosphere.fogDensity > 0 && (
          <div
            className="absolute inset-0 pointer-events-none z-10 transition-all duration-300"
            style={{
              backgroundColor: atmosphere.ambientColor,
              opacity: atmosphere.fogDensity * 0.18,
              mixBlendMode: 'screen',
            }}
          />
        )}

        {/* Cinematic Vignette Overlay */}
        {atmosphere && atmosphere.vignette > 0 && (
          <div
            className="absolute inset-0 pointer-events-none z-25 transition-all duration-300"
            style={{
              boxShadow: `inset 0 0 ${atmosphere.vignette * 180}px rgba(0,0,0,0.85)`,
            }}
          />
        )}

        {/* Safe Area Guides (Action 80%, Title 90%) */}
        {showSafeAreas && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {/* Title Safe 90% */}
            <div
              className="absolute border border-cyan-500/25 border-dashed"
              style={{
                top: `${canvasHeight * 0.05}px`,
                bottom: `${canvasHeight * 0.05}px`,
                left: `${canvasWidth * 0.05}px`,
                right: `${canvasWidth * 0.05}px`,
              }}
            >
              <span className="absolute top-1 left-2 text-[9px] text-cyan-500/50 font-mono">
                {t('titleSafe')}
              </span>
            </div>
            {/* Action Safe 80% */}
            <div
              className="absolute border border-amber-500/25 border-dashed"
              style={{
                top: `${canvasHeight * 0.1}px`,
                bottom: `${canvasHeight * 0.1}px`,
                left: `${canvasWidth * 0.1}px`,
                right: `${canvasWidth * 0.1}px`,
              }}
            >
              <span className="absolute top-1 left-2 text-[9px] text-amber-500/50 font-mono">
                {t('actionSafe')}
              </span>
            </div>
            {/* Center Crosshair */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 pointer-events-none flex items-center justify-center opacity-30">
              <div className="w-full h-px bg-white"></div>
              <div className="h-full w-px bg-white absolute"></div>
            </div>
          </div>
        )}

        {/* Active Smart Lens Composition Overlay when Camera view or Guides active */}
        {showGuides && lens?.framingRule && (
          <div className="absolute inset-0 pointer-events-none z-20 opacity-25">
            {lens.framingRule === 'rule-of-thirds' && (
              <div className="w-full h-full grid grid-cols-3 grid-rows-3">
                <div className="border-r border-b border-[#89A2CE]/60" />
                <div className="border-r border-b border-[#89A2CE]/60" />
                <div className="border-b border-[#89A2CE]/60" />
                <div className="border-r border-b border-[#89A2CE]/60" />
                <div className="border-r border-b border-[#89A2CE]/60" />
                <div className="border-b border-[#89A2CE]/60" />
                <div className="border-r border-[#89A2CE]/60" />
                <div className="border-r border-[#89A2CE]/60" />
                <div />
              </div>
            )}
            {lens.framingRule === 'golden-ratio' && (
              <>
                <div className="absolute inset-y-0 left-[38.2%] w-px bg-[#C9AD7D]" />
                <div className="absolute inset-y-0 left-[61.8%] w-px bg-[#C9AD7D]" />
                <div className="absolute inset-x-0 top-[38.2%] h-px bg-[#C9AD7D]" />
                <div className="absolute inset-x-0 top-[61.8%] h-px bg-[#C9AD7D]" />
              </>
            )}
            {lens.framingRule === 'center' && (
              <>
                <div className="absolute inset-y-0 left-1/2 w-px bg-[#89A2CE]/70" />
                <div className="absolute inset-x-0 top-1/2 h-px bg-[#89A2CE]/70" />
              </>
            )}
            {lens.framingRule === 'lead-room' && (
              <>
                <div className="absolute inset-y-0 left-[33%] w-px bg-[#85AFA1]" />
                <div className="absolute inset-y-0 left-[74%] w-px border-l border-dashed border-[#85AFA1]" />
              </>
            )}
          </div>
        )}

        {/* ONION SKINNING RENDER (Past in Cyan, Future in Magenta) */}
        {onionSkinEnabled &&
          onionFrames.map((offset) => {
            const frame = currentFrame + offset;
            const isPast = offset < 0;
            const opacity = Math.max(0.1, 0.45 - Math.abs(offset) * 0.08);

            return (
              <div
                key={`onion-${offset}`}
                className="absolute inset-0 pointer-events-none z-10"
                style={{ opacity }}
              >
                {layers.map((l) => {
                  if (!l.visible) return null;
                  const t = getGlobalLayerTransform(l, layers, frame);
                  return (
                    <div
                      key={`onion-${l.id}-${offset}`}
                      style={{
                        position: 'absolute',
                        left: `${t.x}px`,
                        top: `${t.y}px`,
                        transform: `translate(-${t.anchorX * 100}%, -${t.anchorY * 100}%) rotate(${t.rotation}deg) scale(${t.scaleX}, ${t.scaleY})`,
                        filter: isPast
                          ? 'drop-shadow(0 0 6px #06b6d4) hue-rotate(180deg)'
                          : 'drop-shadow(0 0 6px #ec4899) hue-rotate(300deg)',
                      }}
                      className="opacity-60"
                    >
                      {renderLayerGraphic(l, t, frame, true)}
                    </div>
                  );
                })}
              </div>
            );
          })}

        {/* MOTION PATH SPLINE OVERLAY */}
        {showMotionPath && selectedLayer && motionPathPoints.length > 1 && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible">
            {/* Path Line */}
            <path
              d={motionPathPoints.reduce((acc, p, idx) => {
                return idx === 0 ? `M ${p.x} ${p.y}` : `${acc} L ${p.x} ${p.y}`;
              }, '')}
              fill="none"
              stroke="#8b5cf6"
              strokeWidth="1.5"
              strokeDasharray="3 3"
              className="opacity-70"
            />
            {/* Frame Dots & Keyframe Diamonds */}
            {motionPathPoints.map((pt) =>
              pt.isKeyframe ? (
                <rect
                  key={`kf-${pt.frame}`}
                  x={pt.x - 3.5}
                  y={pt.y - 3.5}
                  width="7"
                  height="7"
                  transform={`rotate(45, ${pt.x}, ${pt.y})`}
                  fill="#f43f5e"
                  stroke="#ffffff"
                  strokeWidth="1"
                />
              ) : (
                <circle
                  key={`dot-${pt.frame}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.frame === currentFrame ? '4' : '1.5'}
                  fill={pt.frame === currentFrame ? '#06b6d4' : '#a78bfa'}
                />
              )
            )}
          </svg>
        )}

        {/* ACTUAL LAYER STACK RENDERING */}
        {layers.map((layer) => {
          if (!layer.visible) return null;
          const t = getGlobalLayerTransform(layer, layers, currentFrame);
          const vel = motionBlurActive
            ? evaluateLayerVelocity(layer, layers, currentFrame)
            : { vx: 0, vy: 0, speed: 0 };
          const motionBlurPx =
            motionBlurActive && vel.speed > 1.4
              ? Math.min(5.5, Number((vel.speed * 0.14 * config.intensity).toFixed(2)))
              : 0;

          const depthFactor = !parallaxActive || layer.locked
            ? 0
            : layer.type === 'vector'
            ? 0.35
            : layer.type === 'text'
            ? 0.55
            : layer.type === 'character'
            ? 1.0
            : 0.75;
          const px = parallaxOffset.x * depthFactor;
          const py = parallaxOffset.y * depthFactor;

          const effectFilters = layer.effects
            .filter((eff) => eff.enabled)
            .map((eff) => {
              if (eff.type === 'blur') return `blur(${eff.intensity * 12}px)`;
              if (eff.type === 'glow') return `drop-shadow(0 0 ${eff.intensity * 16}px ${layer.fill || '#89A2CE'})`;
              if (eff.type === 'dropShadow') return `drop-shadow(0 ${Math.round(eff.intensity * 8)}px ${Math.round(eff.intensity * 14)}px rgba(0,0,0,0.65))`;
              if (eff.type === 'colorAdjust') return `contrast(${(1 + (eff.intensity - 0.5) * 0.45).toFixed(2)}) saturate(${(1 + eff.intensity * 0.35).toFixed(2)})`;
              if (eff.type === 'glitch') return `hue-rotate(${Math.round(eff.intensity * 35)}deg) contrast(1.15)`;
              return '';
            })
            .filter(Boolean);

          if (motionBlurPx > 0) {
            effectFilters.push(`blur(${motionBlurPx}px)`);
          }

          // Optical Depth of Field (DOF): keep focusTargetLayerId (or character layers) sharp, gently defocus background planes
          if (lens?.depthOfField && lens.aperture < 5.6) {
            const isFocusLayer = lens.focusTargetLayerId
              ? layer.id === lens.focusTargetLayerId
              : layer.type === 'character';
            if (!isFocusLayer) {
              const isDistant =
                layer.type === 'vector' ||
                layer.id.includes('bg') ||
                layer.id.includes('grid');
              const blurFactor = isDistant ? 1 : 0.45;
              const dofBlur = Number(
                Math.min(7, Math.max(0.4, (5.6 - lens.aperture) * 1.15 * blurFactor)).toFixed(2)
              );
              effectFilters.push(`blur(${dofBlur}px)`);
            }
          }

          return (
            <div
              key={layer.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelectLayer(layer.id);
              }}
              style={{
                position: 'absolute',
                left: `${t.x}px`,
                top: `${t.y}px`,
                transform: `translate3d(${px}px, ${py}px, 0) translate(-${t.anchorX * 100}%, -${t.anchorY * 100}%) rotate(${t.rotation}deg) scale(${t.scaleX}, ${t.scaleY})`,
                opacity: t.opacity,
                mixBlendMode: layer.blendMode as any,
                filter: effectFilters.length > 0 ? effectFilters.join(' ') : undefined,
              }}
              className={`transition-opacity duration-75 ${
                viewMode === 'wireframe' ? 'border border-[#89A2CE] bg-transparent' : ''
              }`}
            >
              {renderLayerGraphic(layer, t, currentFrame, false)}

              {/* Character Rig Bones Visualizer if Character Layer */}
              {layer.type === 'character' && layer.rig && (
                <CharacterRigBonesCanvas layer={layer} currentFrame={currentFrame} />
              )}
            </div>
          );
        })}

        {/* INTERACTIVE TRANSFORM HANDLES & BOUNDING BOX FOR SELECTED LAYER */}
        {selectedLayer && (
          <TransformBoundingBox
            layer={selectedLayer}
            allLayers={layers}
            currentFrame={currentFrame}
            onStartDrag={startDragTransform}
          />
        )}
      </div>
        );
      })()}

      {/* Viewport Footer Status: Frame info, resolution, True-Color guarantee */}
      <div className="absolute bottom-2 start-3 flex items-center gap-3 text-[11px] text-[#9DA5B4] font-mono select-none bg-[#292E36]/90 px-2.5 py-1 rounded border border-[#353C46]">
        <span dir="ltr">{canvasWidth} × {canvasHeight}</span>
        <span>·</span>
        <span>{t('frameWord')} {currentFrame} / {totalFrames}</span>
        <span>·</span>
        <span className="text-[#85AFA1] font-sans">{t('trueColorPreviewBadge')}</span>
        {selectedLayer && (
          <>
            <span>·</span>
            <span className="text-[#89A2CE] font-sans truncate max-w-44">
              {selectedLayer.name}
            </span>
          </>
        )}
      </div>
    </div>
  );
};

// Sub-component: Visual Graphic for each Layer Type
function renderLayerGraphic(
  layer: Layer,
  transform: LayerTransform,
  currentFrame: number,
  isOnionSkin: boolean
) {
  switch (layer.type) {
    case 'text':
      return (
        <div
          style={{
            color: layer.fill || '#ffffff',
            fontSize: `${layer.fontSize || 36}px`,
            fontFamily: layer.fontFamily || 'inherit',
            fontWeight: layer.fontWeight || 'bold',
            WebkitTextStroke: layer.strokeWidth ? `${layer.strokeWidth}px ${layer.stroke}` : undefined,
            whiteSpace: 'nowrap',
          }}
          className="cursor-pointer select-none"
        >
          {layer.text || 'Animation Title'}
        </div>
      );

    case 'shape':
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

    case 'character': {
      // Evaluate current phoneme from lipSyncTrack if present, otherwise fallback to static currentPhoneme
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

      if (layer.imageSrc) {
        return (
          <img
            src={layer.imageSrc}
            alt={layer.name}
            draggable={false}
            style={{
              width: `${layer.width || 160}px`,
              height: `${layer.height || 220}px`,
              objectFit: 'contain',
              borderRadius: '10px',
            }}
            className="pointer-events-auto select-none shadow-md"
          />
        );
      }

      // Procedural stylized Cyberpunk character vector puppet
      return (
        <div className="relative w-40 h-64 pointer-events-auto">
          {/* Head & Glowing Visor */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-14 bg-gradient-to-b from-zinc-800 to-zinc-900 rounded-2xl border border-[#89A2CE] shadow-md flex flex-col items-center justify-center gap-1.5 pt-1">
            {/* Cyber Visor */}
            <div className="w-9 h-3.5 bg-cyan-400 rounded-sm shadow-[0_0_8px_#06b6d4] flex items-center justify-between px-1">
              <span className="w-1 h-1 bg-white rounded-full" />
              <span className="text-[7px] text-zinc-900 font-mono font-black">HUD</span>
            </div>
            {/* Animated Mouth Viseme */}
            <div className="h-3.5 flex items-center justify-center">
              <div className={`${mouthClass} transition-all duration-75 shadow-[0_0_6px_rgba(34,211,238,0.65)]`} />
            </div>
          </div>

          {/* Torso & Armor Vest */}
          <div className="absolute top-16 left-1/2 -translate-x-1/2 w-20 h-24 bg-gradient-to-b from-zinc-900 to-zinc-950 rounded-xl border border-zinc-700 shadow-xl overflow-hidden">
            {/* Power Core */}
            <div className="absolute top-4 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#4B6B9B] border border-[#89A2CE] flex items-center justify-center shadow-[0_0_12px_#4B6B9B]">
              <div className="w-2 h-2 rounded-full bg-white" />
            </div>
            {/* Cybernetic Straps */}
            <div className="absolute bottom-2 inset-x-2 h-1 bg-pink-500/60 rounded"></div>
          </div>

          {/* Limbs & Silhouette */}
          <div className="absolute top-40 left-8 w-6 h-20 bg-zinc-800 rounded-full border border-zinc-700"></div>
          <div className="absolute top-40 right-8 w-6 h-20 bg-zinc-800 rounded-full border border-zinc-700"></div>
        </div>
      );
    }

    case 'raster':
      if (layer.imageSrc) {
        return (
          <img
            src={layer.imageSrc}
            alt={layer.name}
            draggable={false}
            style={{
              width: `${layer.width || 320}px`,
              height: `${layer.height || 180}px`,
              objectFit: 'contain',
            }}
            className="pointer-events-auto select-none"
          />
        );
      }
      return null;

    case 'vector':
      if (layer.id === 'layer-ground-grid') {
        // Futuristic Cyber Perspective Grid
        return (
          <div className="w-[960px] h-48 relative overflow-hidden pointer-events-none">
            <svg className="w-full h-full" viewBox="0 0 960 200">
              <defs>
                <linearGradient id="gridFade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.8" />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.05" />
                </linearGradient>
              </defs>
              {/* Vanishing Lines */}
              {Array.from({ length: 19 }).map((_, i) => (
                <line
                  key={`line-${i}`}
                  x1="480"
                  y1="10"
                  x2={i * 54}
                  y2="200"
                  stroke="url(#gridFade)"
                  strokeWidth="1.2"
                />
              ))}
              {/* Horizontal rungs */}
              {[20, 35, 55, 80, 115, 155, 195].map((y, idx) => (
                <line
                  key={`rung-${idx}`}
                  x1="0"
                  y1={y}
                  x2="960"
                  y2={y}
                  stroke="#6366f1"
                  strokeOpacity={0.15 + idx * 0.1}
                  strokeWidth="1"
                />
              ))}
            </svg>
          </div>
        );
      }
      if (layer.id === 'layer-bg-city') {
        // Neo City Skyline SVG
        return (
          <svg width="1200" height="260" viewBox="0 0 1200 260" className="overflow-visible pointer-events-none">
            <path
              d="M0,260 L0,180 L40,180 L40,120 L80,120 L80,210 L140,210 L140,80 L200,80 L200,240 L280,240 L280,140 L340,140 L340,50 L400,50 L400,220 L480,220 L480,110 L560,110 L560,240 L640,240 L640,90 L700,90 L700,40 L740,40 L740,200 L820,200 L820,130 L900,130 L900,250 L980,250 L980,70 L1060,70 L1060,190 L1120,190 L1120,100 L1200,100 L1200,260 Z"
              fill="#181926"
            />
          </svg>
        );
      }
      if (layer.vectorShapes && layer.vectorShapes.length > 0) {
        // Generated vector artwork (AI environment synthesizer)
        const vw = layer.width || 960;
        const vh = layer.height || 540;
        const gradId = `vgrad-${layer.id.replace(/[^A-Za-z0-9_-]/g, '')}`;
        return (
          <svg width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`} className="pointer-events-none">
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

// Sub-component: Skeleton Bones forward-kinematic overlay
function CharacterRigBonesCanvas({ layer, currentFrame }: { layer: Layer; currentFrame: number }) {
  const bones = solveCharacterRigBones(layer, currentFrame);

  if (bones.length === 0) return null;

  return (
    <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30">
      {bones.map((b) => (
        <g key={b.boneId}>
          {/* Bone Segment */}
          <line
            x1={b.startX}
            y1={b.startY}
            x2={b.endX}
            y2={b.endY}
            stroke="#a855f7"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Joint Node */}
          <circle cx={b.startX} cy={b.startY} r="4" fill="#ec4899" stroke="#ffffff" strokeWidth="1" />
          <circle cx={b.endX} cy={b.endY} r="3" fill="#06b6d4" stroke="#ffffff" strokeWidth="1" />
        </g>
      ))}
    </svg>
  );
}

// Sub-component: Transform Bounding Box with 8 resize handles & rotate handle
function TransformBoundingBox({
  layer,
  allLayers,
  currentFrame,
  onStartDrag,
}: {
  layer: Layer;
  allLayers: Layer[];
  currentFrame: number;
  onStartDrag: (handle: string, e: React.MouseEvent) => void;
}) {
  const t = getGlobalLayerTransform(layer, allLayers, currentFrame);
  const w = layer.width || (layer.type === 'text' ? (layer.text?.length || 10) * 28 : 140);
  const h = layer.height || (layer.type === 'text' ? 50 : 140);

  return (
    <div
      style={{
        position: 'absolute',
        left: `${t.x}px`,
        top: `${t.y}px`,
        width: `${w}px`,
        height: `${h}px`,
        transform: `translate(-${t.anchorX * 100}%, -${t.anchorY * 100}%) rotate(${t.rotation}deg)`,
      }}
      className="pointer-events-none z-40 border border-[#89A2CE] shadow-[0_0_8px_rgba(137,162,206,0.28)]"
    >
      {/* Center Drag Pivot / Move area */}
      <div
        onMouseDown={(e) => onStartDrag('move', e)}
        className="absolute inset-0 cursor-move pointer-events-auto"
        title="Drag to reposition"
      />

      {/* Rotation Handle with stem */}
      <div className="absolute -top-7 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-auto">
        <div
          onMouseDown={(e) => onStartDrag('rotate', e)}
          className="w-4 h-4 rounded-full bg-[#4B6B9B] border-2 border-[#D5DAE2] cursor-grab hover:scale-125 transition-transform shadow-md"
          title="Drag to rotate"
        />
        <div className="w-px h-3 bg-[#89A2CE]"></div>
      </div>

      {/* 4 Corner Resize Handles */}
      <div
        onMouseDown={(e) => onStartDrag('nw', e)}
        className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-[#D5DAE2] border border-[#4B6B9B] pointer-events-auto cursor-nwse-resize"
      />
      <div
        onMouseDown={(e) => onStartDrag('ne', e)}
        className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-[#D5DAE2] border border-[#4B6B9B] pointer-events-auto cursor-nesw-resize"
      />
      <div
        onMouseDown={(e) => onStartDrag('sw', e)}
        className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-[#D5DAE2] border border-[#4B6B9B] pointer-events-auto cursor-nesw-resize"
      />
      <div
        onMouseDown={(e) => onStartDrag('se', e)}
        className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-[#D5DAE2] border border-[#4B6B9B] pointer-events-auto cursor-nwse-resize"
      />

      {/* Center Anchor Point Crosshair */}
      <div
        style={{
          left: `${t.anchorX * 100}%`,
          top: `${t.anchorY * 100}%`,
        }}
        className="absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border border-[#C9AD7D] flex items-center justify-center pointer-events-none"
      >
        <div className="w-1.5 h-1.5 rounded-full bg-[#C9AD7D]"></div>
      </div>
    </div>
  );
}
