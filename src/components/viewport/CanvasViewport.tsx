import React, { useRef, useState, useEffect } from 'react';
import {
  Layer,
  Shot,
  ToolType,
  ShapeSubtype,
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
import { evaluateActiveShotAndTransition } from '../../engine/timelineEditor';
import { useMotionSystem } from '../../motion/MotionSystemContext';
import {
  Grid,
  Compass,
  Crosshair,
  Layers,
  ZoomIn,
  ZoomOut,
  HelpCircle,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface CanvasViewportProps {
  layers: Layer[];
  shots?: Shot[];
  fps?: number;
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  currentFrame: number;
  totalFrames: number;
  isPlaying?: boolean;
  playbackSpeed?: number;
  canvasWidth: number;
  canvasHeight: number;
  activeTool: ToolType;
  activeShapeSubtype?: ShapeSubtype;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  camera: CameraData;
  onUpdateLayerTransform: (layerId: string, transform: Partial<LayerTransform>) => void;
  onBeginTransform?: () => void;
  onCommitTransform?: (label?: string) => void;
  onAddLayerFromTool?: (layer: Layer, label?: string) => void;
  onDeleteLayer?: (layerId: string) => void;
  onUpdateLayer?: (layerId: string, updates: Partial<Layer>) => void;
  onUpdateCamera?: (updates: Partial<CameraData>) => void;
  onUpdateBoneAngle?: (layerId: string, boneId: string, angle: number) => void;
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
  shots,
  fps = 24,
  selectedLayerId,
  onSelectLayer,
  currentFrame,
  totalFrames,
  isPlaying = false,
  playbackSpeed = 1,
  canvasWidth,
  canvasHeight,
  activeTool,
  activeShapeSubtype = 'rect',
  fillColor = '#8b5cf6',
  strokeColor = '#ffffff',
  strokeWidth = 2,
  camera,
  onUpdateLayerTransform,
  onBeginTransform,
  onCommitTransform,
  onAddLayerFromTool,
  onDeleteLayer,
  onUpdateLayer,
  onUpdateCamera,
  onUpdateBoneAngle,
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
  const stageRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState<number>(0.85);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [showToolHint, setShowToolHint] = useState<boolean>(true);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Transform handle dragging
  const [isDraggingLayer, setIsDraggingLayer] = useState(false);
  const [dragStartPos, setDragStartPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [initialTransform, setInitialTransform] = useState<LayerTransform | null>(null);
  const [activeHandle, setActiveHandle] = useState<string | null>(null);
  const [didDragChange, setDidDragChange] = useState(false);

  // Camera tool dragging
  const [isDraggingCamera, setIsDraggingCamera] = useState(false);
  const [initialCamera, setInitialCamera] = useState<CameraData | null>(null);

  // Bone drag tool state
  const [isDraggingBone, setIsDraggingBone] = useState(false);
  const [boneDragInfo, setBoneDragInfo] = useState<{ layerId: string; boneId: string; baseAngle: number } | null>(null);

  // Freehand Pen / Brush / Pencil stroke points in stage coordinates
  const [drawingPoints, setDrawingPoints] = useState<{ x: number; y: number }[] | null>(null);

  // Inline text edit overlay on double click
  const [editingTextLayerId, setEditingTextLayerId] = useState<string | null>(null);
  const [editingTextValue, setEditingTextValue] = useState<string>('');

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

  const clientToStage = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) {
      return { x: canvasWidth / 2, y: canvasHeight / 2 };
    }
    return {
      x: Math.round(((clientX - rect.left) / rect.width) * canvasWidth),
      y: Math.round(((clientY - rect.top) / rect.height) * canvasHeight),
    };
  };

  // Handle Mouse Down on Viewport
  const handleMouseDown = (e: React.MouseEvent) => {
    if (editingTextLayerId) return;

    // If Middle mouse or Hand tool or Alt+drag (unless Zoom tool Alt+click), start panning
    if (e.button === 1 || activeTool === 'hand' || (e.altKey && activeTool !== 'zoom')) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }

    if (activeTool === 'zoom') {
      const zoomOut = e.altKey || e.shiftKey;
      setZoom((prev) => Math.max(0.15, Math.min(3.5, prev * (zoomOut ? 0.8 : 1.25))));
      return;
    }

    if (activeTool === 'camera') {
      onBeginTransform?.();
      setIsDraggingCamera(true);
      setDragStartPos({ x: e.clientX, y: e.clientY });
      setInitialCamera({ ...camera });
      setDidDragChange(false);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'brush' || activeTool === 'pencil') {
      const pt = clientToStage(e.clientX, e.clientY);
      setDrawingPoints([pt]);
      return;
    }

    if (activeTool === 'shape' && onAddLayerFromTool) {
      const pt = clientToStage(e.clientX, e.clientY);
      const newLayer: Layer = {
        id: `layer-${Date.now()}`,
        name: `${activeShapeSubtype.charAt(0).toUpperCase() + activeShapeSubtype.slice(1)} ${layers.length + 1}`,
        type: 'shape',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        blendMode: 'normal',
        parentId: null,
        colorTag: fillColor,
        fill: fillColor,
        stroke: strokeColor,
        strokeWidth,
        shapeSubtype: activeShapeSubtype,
        width: 140,
        height: 140,
        transform: {
          x: pt.x,
          y: pt.y,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 1,
        },
        effects: [],
        keyframes: {},
      };
      onAddLayerFromTool(newLayer, `Draw ${activeShapeSubtype} Shape`);
      return;
    }

    if (activeTool === 'text' && onAddLayerFromTool) {
      const pt = clientToStage(e.clientX, e.clientY);
      const newLayer: Layer = {
        id: `layer-${Date.now()}`,
        name: `Text ${layers.length + 1}`,
        type: 'text',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        blendMode: 'normal',
        parentId: null,
        colorTag: fillColor,
        fill: fillColor,
        stroke: strokeColor,
        strokeWidth: 0,
        width: 240,
        height: 54,
        text: 'ANIMATION TEXT',
        fontSize: 42,
        transform: {
          x: pt.x,
          y: pt.y,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 1,
        },
        effects: [],
        keyframes: {},
      };
      onAddLayerFromTool(newLayer, 'Add Text Layer');
      setEditingTextLayerId(newLayer.id);
      setEditingTextValue(newLayer.text || 'ANIMATION TEXT');
      return;
    }

    if (e.target === containerRef.current || e.target === stageRef.current || (e.target as HTMLElement).tagName === 'CANVAS') {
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

    if (drawingPoints) {
      const pt = clientToStage(e.clientX, e.clientY);
      const last = drawingPoints[drawingPoints.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 3) {
        setDrawingPoints((prev) => (prev ? [...prev, pt] : [pt]));
      }
      return;
    }

    if (isDraggingCamera && initialCamera && onUpdateCamera) {
      const dx = e.clientX - dragStartPos.x;
      const dy = e.clientY - dragStartPos.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) setDidDragChange(true);
      if (e.shiftKey) {
        const nextZoom = Number(Math.max(0.4, Math.min(2.5, initialCamera.zoom + dx / 220)).toFixed(2));
        onUpdateCamera({ zoom: nextZoom });
      } else {
        onUpdateCamera({
          panX: Math.round(initialCamera.panX + dx),
          panY: Math.round(initialCamera.panY + dy),
        });
      }
      return;
    }

    if (isDraggingBone && boneDragInfo && onUpdateBoneAngle) {
      const dx = e.clientX - dragStartPos.x;
      const dy = e.clientY - dragStartPos.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) setDidDragChange(true);
      const nextAngle = Math.round(Math.max(-160, Math.min(160, boneDragInfo.baseAngle + (dx - dy) * 0.65)));
      onUpdateBoneAngle(boneDragInfo.layerId, boneDragInfo.boneId, nextAngle);
      return;
    }

    if (isDraggingLayer && selectedLayer && initialTransform) {
      const dx = (e.clientX - dragStartPos.x) / zoom;
      const dy = (e.clientY - dragStartPos.y) / zoom;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        setDidDragChange(true);
      }

      if (activeHandle === 'anchor' || activeTool === 'anchor') {
        const lw = selectedLayer.width || 140;
        const lh = selectedLayer.height || 140;
        const nextAx = Number(Math.max(-0.5, Math.min(1.5, initialTransform.anchorX + dx / lw)).toFixed(2));
        const nextAy = Number(Math.max(-0.5, Math.min(1.5, initialTransform.anchorY + dy / lh)).toFixed(2));
        onUpdateLayerTransform(selectedLayer.id, {
          anchorX: nextAx,
          anchorY: nextAy,
        });
      } else if (activeHandle === 'rotate' || (activeHandle === 'move' && activeTool === 'rotate') || activeTool === 'rotate') {
        const rad = Math.atan2(dy, dx);
        const deg = (rad * 180) / Math.PI;
        onUpdateLayerTransform(selectedLayer.id, {
          rotation: Math.round((initialTransform.rotation + deg) % 360),
        });
      } else if (
        activeHandle === 'se' ||
        activeHandle === 'nw' ||
        activeHandle === 'ne' ||
        activeHandle === 'sw' ||
        activeTool === 'scale'
      ) {
        const sign = activeHandle === 'nw' || activeHandle === 'sw' ? -1 : 1;
        const factor = Math.max(0.1, 1 + (dx * sign) / 150);
        onUpdateLayerTransform(selectedLayer.id, {
          scaleX: Number((initialTransform.scaleX * factor).toFixed(2)),
          scaleY: Number((initialTransform.scaleY * factor).toFixed(2)),
        });
      } else {
        onUpdateLayerTransform(selectedLayer.id, {
          x: Math.round(initialTransform.x + dx),
          y: Math.round(initialTransform.y + dy),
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
    if (drawingPoints && drawingPoints.length >= 2 && onAddLayerFromTool) {
      const xs = drawingPoints.map((p) => p.x);
      const ys = drawingPoints.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const span = Math.hypot(maxX - minX, maxY - minY);
      if (span >= 4) {
        const pad = Math.max(8, strokeWidth * 2);
        const w = Math.max(24, Math.round(maxX - minX + pad * 2));
        const h = Math.max(24, Math.round(maxY - minY + pad * 2));
        const ox = minX - pad;
        const oy = minY - pad;
        const d =
          drawingPoints
            .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${Math.round(p.x - ox)} ${Math.round(p.y - oy)}`)
            .join(' ') + (activeTool === 'pen' ? ' Z' : '');

        const toolLabel = activeTool === 'pen' ? 'Pen Path' : activeTool === 'brush' ? 'Brush Stroke' : 'Pencil Sketch';
        const effectiveWidth = activeTool === 'brush' ? Math.max(4, strokeWidth * 2) : activeTool === 'pencil' ? Math.max(1, Math.min(2, strokeWidth)) : Math.max(2, strokeWidth);
        const newLayer: Layer = {
          id: `layer-${Date.now()}`,
          name: `${toolLabel} ${layers.length + 1}`,
          type: 'vector',
          visible: true,
          locked: false,
          solo: false,
          opacity: 1,
          blendMode: 'normal',
          parentId: null,
          colorTag: strokeColor,
          fill: activeTool === 'pen' ? fillColor : 'none',
          stroke: strokeColor,
          strokeWidth: effectiveWidth,
          width: w,
          height: h,
          vectorShapes: [
            {
              d,
              fill: activeTool === 'pen' ? fillColor : 'none',
              stroke: activeTool === 'pen' ? strokeColor : fillColor,
              strokeWidth: effectiveWidth,
              opacity: activeTool === 'pencil' ? 0.85 : 1,
            },
          ],
          transform: {
            x: Math.round(ox + w / 2),
            y: Math.round(oy + h / 2),
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            anchorX: 0.5,
            anchorY: 0.5,
            opacity: 1,
          },
          effects: [],
          keyframes: {},
        };
        onAddLayerFromTool(newLayer, `Draw ${toolLabel}`);
      }
    }
    setDrawingPoints(null);

    if (isDraggingLayer && didDragChange) {
      onCommitTransform?.(activeTool === 'anchor' ? 'Move Anchor Point' : 'Transform Layer');
    }
    if (isDraggingCamera && didDragChange) {
      onCommitTransform?.('Adjust Viewport Camera');
    }
    if (isDraggingBone && didDragChange) {
      onCommitTransform?.('Rotate Character Bone');
    }

    setIsPanning(false);
    setIsDraggingLayer(false);
    setIsDraggingCamera(false);
    setIsDraggingBone(false);
    setBoneDragInfo(null);
    setInitialCamera(null);
    setActiveHandle(null);
    setInitialTransform(null);
    setDidDragChange(false);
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
    if (!selectedLayer || selectedLayer.locked) return;

    if (activeTool === 'bone' && selectedLayer.type === 'character' && selectedLayer.rig && selectedLayer.rig.bones.length > 0) {
      const movable =
        selectedLayer.rig.bones.find((b) => b.id === 'r_arm' || b.id === 'arm_r' || b.parentId !== null) ||
        selectedLayer.rig.bones[0];
      onBeginTransform?.();
      setIsDraggingBone(true);
      setDragStartPos({ x: e.clientX, y: e.clientY });
      setBoneDragInfo({ layerId: selectedLayer.id, boneId: movable.id, baseAngle: movable.currentAngle });
      setDidDragChange(false);
      return;
    }

    onBeginTransform?.();
    const currentT = getInterpolatedLayerTransform(selectedLayer, currentFrame);
    setIsDraggingLayer(true);
    setActiveHandle(handle);
    setDragStartPos({ x: e.clientX, y: e.clientY });
    setInitialTransform(currentT);
    setDidDragChange(false);
  };

  const handleLayerInteraction = (e: React.MouseEvent, layer: Layer) => {
    e.stopPropagation();

    if (activeTool === 'eraser') {
      if (!layer.locked && onDeleteLayer) {
        onDeleteLayer(layer.id);
      }
      return;
    }

    onSelectLayer(layer.id);

    if (activeTool === 'mask' && !layer.locked && onUpdateLayer) {
      const cur = layer.borderRadius || 0;
      const nextRadius = cur === 0 ? 28 : cur < 999 ? 999 : 0;
      onUpdateLayer(layer.id, { borderRadius: nextRadius });
      return;
    }

    if (
      !layer.locked &&
      (activeTool === 'move' ||
        activeTool === 'rotate' ||
        activeTool === 'scale' ||
        activeTool === 'anchor' ||
        activeTool === 'bone')
    ) {
      if (activeTool === 'bone' && layer.type === 'character' && layer.rig && layer.rig.bones.length > 0) {
        const movable =
          layer.rig.bones.find((b) => b.id === 'r_arm' || b.id === 'arm_r' || b.parentId !== null) ||
          layer.rig.bones[0];
        onBeginTransform?.();
        setIsDraggingBone(true);
        setDragStartPos({ x: e.clientX, y: e.clientY });
        setBoneDragInfo({ layerId: layer.id, boneId: movable.id, baseAngle: movable.currentAngle });
        setDidDragChange(false);
        return;
      }

      onBeginTransform?.();
      const currentT = getInterpolatedLayerTransform(layer, currentFrame);
      setIsDraggingLayer(true);
      setActiveHandle(activeTool);
      setDragStartPos({ x: e.clientX, y: e.clientY });
      setInitialTransform(currentT);
      setDidDragChange(false);
    }
  };

  // Motion path points for selected layer (adapt step for multi-minute timelines)
  const motionPathStep = Math.max(2, Math.ceil(totalFrames / 120));
  const motionPathPoints =
    showMotionPath && selectedLayer
      ? computeMotionPathPoints(selectedLayer, layers, 0, totalFrames, motionPathStep)
      : [];

  const shotState = evaluateActiveShotAndTransition(shots, currentFrame, 12);

  // Onion skin frames
  const onionFrames = onionSkinEnabled
    ? [-4, -2, 2, 4].filter((offset) => currentFrame + offset >= 0 && currentFrame + offset <= totalFrames)
    : [];

  const viewportCursorClass =
    isPanning || activeTool === 'hand'
      ? isPanning
        ? 'cursor-grabbing'
        : 'cursor-grab'
      : activeTool === 'zoom'
      ? 'cursor-zoom-in'
      : activeTool === 'pen' || activeTool === 'brush' || activeTool === 'pencil' || activeTool === 'shape'
      ? 'cursor-crosshair'
      : activeTool === 'text'
      ? 'cursor-text'
      : activeTool === 'camera'
      ? 'cursor-move'
      : 'cursor-default';

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={() => {
        setParallaxOffset({ x: 0, y: 0 });
        if (drawingPoints || isDraggingLayer || isDraggingCamera || isDraggingBone || isPanning) {
          handleMouseUp();
        }
      }}
      onWheel={handleWheel}
      className={`relative flex-1 h-full bg-[#141518] overflow-hidden select-none flex items-center justify-center ${viewportCursorClass}`}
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

          <button
            onClick={onToggleGrid}
            title={t('gridTitle')}
            className={`p-1 rounded transition-colors ${
              showGrid ? 'bg-[#4B6B9B]/35 text-[#89A2CE]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          <button
            onClick={onToggleSafeAreas}
            title={t('safeAreasTitle')}
            className={`p-1 rounded transition-colors ${
              showSafeAreas ? 'bg-[#C9AD7D]/25 text-[#C9AD7D]' : 'text-[#9DA5B4] hover:text-[#D5DAE2]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>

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

      {/* Main Transformable Canvas Container */}
      {(() => {
        const focalScale = viewMode === 'camera' && lens
          ? Number(Math.max(0.86, Math.min(1.24, 1 + ((lens.focalLength - 35) / 100) * 0.24)).toFixed(3))
          : 1;
        const perspDeg = viewMode === 'camera' && lens?.perspectiveCorrection ? lens.perspectiveCorrection * 0.25 : 0;
        return (
      <div
        ref={stageRef}
        dir="ltr"
        style={{
          transform: `translate(${pan.x + (camera?.panX || 0)}px, ${pan.y + (camera?.panY || 0)}px) rotate(${(camera?.roll || 0) + perspDeg}deg) scale(${zoom * (camera?.zoom || 1) * focalScale})`,
          transformOrigin: 'center center',
          width: canvasWidth,
          height: canvasHeight,
        }}
        className="relative bg-[#18191D] shadow-2xl transition-transform duration-75 ease-out select-none border border-[#353C46]"
      >
        {showGrid && (
          <div className="absolute inset-0 studio-grid-bg pointer-events-none opacity-40"></div>
        )}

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

        {atmosphere && atmosphere.vignette > 0 && (
          <div
            className="absolute inset-0 pointer-events-none z-25 transition-all duration-300"
            style={{
              boxShadow: `inset 0 0 ${atmosphere.vignette * 180}px rgba(0,0,0,0.85)`,
            }}
          />
        )}

        {showSafeAreas && (
          <div className="absolute inset-0 pointer-events-none z-20">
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
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 pointer-events-none flex items-center justify-center opacity-30">
              <div className="w-full h-px bg-white"></div>
              <div className="h-full w-px bg-white absolute"></div>
            </div>
          </div>
        )}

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

        {/* ONION SKINNING RENDER */}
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
                  const tr = getGlobalLayerTransform(l, layers, frame);
                  return (
                    <div
                      key={`onion-${l.id}-${offset}`}
                      style={{
                        position: 'absolute',
                        left: `${tr.x}px`,
                        top: `${tr.y}px`,
                        transform: `translate(-${tr.anchorX * 100}%, -${tr.anchorY * 100}%) rotate(${tr.rotation}deg) scale(${tr.scaleX}, ${tr.scaleY})`,
                        filter: isPast
                          ? 'drop-shadow(0 0 6px #06b6d4) hue-rotate(180deg)'
                          : 'drop-shadow(0 0 6px #ec4899) hue-rotate(300deg)',
                      }}
                      className="opacity-60"
                    >
                      {renderLayerGraphic(l, tr, frame, true, fps)}
                    </div>
                  );
                })}
              </div>
            );
          })}

        {/* MOTION PATH SPLINE OVERLAY */}
        {showMotionPath && selectedLayer && motionPathPoints.length > 1 && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-20 overflow-visible">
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
          const tr = getGlobalLayerTransform(layer, layers, currentFrame);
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

          const isEditingThisText = editingTextLayerId === layer.id && layer.type === 'text';

          return (
            <div
              key={layer.id}
              onMouseDown={(e) => handleLayerInteraction(e, layer)}
              onDoubleClick={(e) => {
                if (layer.type === 'text' && !layer.locked && onUpdateLayer) {
                  e.stopPropagation();
                  setEditingTextLayerId(layer.id);
                  setEditingTextValue(layer.text || '');
                }
              }}
              style={{
                position: 'absolute',
                left: `${tr.x}px`,
                top: `${tr.y}px`,
                transform: `translate3d(${px}px, ${py}px, 0) translate(-${tr.anchorX * 100}%, -${tr.anchorY * 100}%) rotate(${tr.rotation}deg) scale(${tr.scaleX}, ${tr.scaleY})`,
                opacity: tr.opacity,
                mixBlendMode: layer.blendMode as any,
                filter: effectFilters.length > 0 ? effectFilters.join(' ') : undefined,
                borderRadius: layer.borderRadius ? `${layer.borderRadius}px` : undefined,
                overflow: layer.borderRadius ? 'hidden' : undefined,
              }}
              className={`transition-opacity duration-75 ${
                viewMode === 'wireframe' ? 'border border-[#89A2CE] bg-transparent' : ''
              } ${activeTool === 'eraser' && !layer.locked ? 'hover:ring-2 hover:ring-rose-500/80 cursor-crosshair' : ''}`}
            >
              {isEditingThisText ? (
                <input
                  autoFocus
                  type="text"
                  value={editingTextValue}
                  onMouseDown={(e) => e.stopPropagation()}
                  onChange={(e) => setEditingTextValue(e.target.value)}
                  onBlur={() => {
                    if (onUpdateLayer && editingTextValue.trim()) {
                      onUpdateLayer(layer.id, { text: editingTextValue.trim() });
                    }
                    setEditingTextLayerId(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      if (onUpdateLayer && editingTextValue.trim()) {
                        onUpdateLayer(layer.id, { text: editingTextValue.trim() });
                      }
                      setEditingTextLayerId(null);
                    } else if (e.key === 'Escape') {
                      setEditingTextLayerId(null);
                    }
                  }}
                  style={{
                    color: layer.fill || '#ffffff',
                    fontSize: `${layer.fontSize || 36}px`,
                    fontWeight: layer.fontWeight || 'bold',
                  }}
                  className="bg-[#141518]/90 border border-[#89A2CE] rounded px-2 py-0.5 outline-none min-w-[160px]"
                />
              ) : (
                renderLayerGraphic(layer, tr, currentFrame, false, fps, isPlaying, playbackSpeed)
              )}

              {layer.type === 'character' && layer.rig && (
                <CharacterRigBonesCanvas layer={layer} currentFrame={currentFrame} />
              )}
            </div>
          );
        })}

        {/* SHOT BOUNDARY TRANSITION OVERLAY (fade-to-black, dissolve, whip-pan) */}
        {shotState.transitionOpacity > 0.01 && shotState.transitionType !== 'cut' && (
          <div
            className="absolute inset-0 pointer-events-none z-35"
            style={{
              backgroundColor:
                shotState.transitionType === 'fade-to-black'
                  ? '#000000'
                  : shotState.transitionType === 'whip-pan'
                  ? 'rgba(220,232,250,0.4)'
                  : 'rgba(18,22,34,0.85)',
              opacity:
                shotState.transitionType === 'fade-to-black'
                  ? shotState.transitionOpacity * 0.92
                  : shotState.transitionOpacity * 0.55,
              backdropFilter:
                shotState.transitionType === 'whip-pan'
                  ? `blur(${Math.round(shotState.transitionOpacity * 10)}px)`
                  : undefined,
            }}
          />
        )}

        {/* FREEHAND PEN / BRUSH / PENCIL LIVE STROKE PREVIEW */}
        {drawingPoints && drawingPoints.length > 1 && (
          <svg
            width={canvasWidth}
            height={canvasHeight}
            viewBox={`0 0 ${canvasWidth} ${canvasHeight}`}
            className="absolute inset-0 pointer-events-none z-50"
          >
            <path
              d={
                drawingPoints
                  .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                  .join(' ') + (activeTool === 'pen' ? ' Z' : '')
              }
              fill={activeTool === 'pen' ? `${fillColor}44` : 'none'}
              stroke={activeTool === 'pen' ? strokeColor : fillColor}
              strokeWidth={activeTool === 'brush' ? Math.max(4, strokeWidth * 2) : Math.max(2, strokeWidth)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}

        {/* INTERACTIVE TRANSFORM HANDLES & BOUNDING BOX FOR SELECTED LAYER */}
        {selectedLayer && viewMode !== 'render' && (
          <TransformBoundingBox
            layer={selectedLayer}
            allLayers={layers}
            currentFrame={currentFrame}
            onStartDrag={startDragTransform}
            dragToRepositionLabel={t('dragToReposition')}
            dragToRotateLabel={t('dragToRotate')}
            anchorLabel={t('toolAnchor')}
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

      {/* Contextual Active Tool Usage Hint (Beginner-Friendly & Dismissible) */}
      {(() => {
        const toolMeta: Record<ToolType, { name: string; hint: string }> = {
          select: { name: t('toolSelect'), hint: t('toolHintSelect') },
          move: { name: t('toolMove'), hint: t('toolHintMove') },
          rotate: { name: t('toolRotate'), hint: t('toolHintRotate') },
          scale: { name: t('toolScale'), hint: t('toolHintScale') },
          transform: { name: t('toolSelect'), hint: t('toolHintSelect') },
          anchor: { name: t('toolAnchor'), hint: t('toolHintAnchor') },
          pen: { name: t('toolPen'), hint: t('toolHintPen') },
          brush: { name: t('toolBrush'), hint: t('toolHintBrush') },
          pencil: { name: t('toolPencil'), hint: t('toolHintPencil') },
          eraser: { name: t('toolEraser'), hint: t('toolHintEraser') },
          shape: { name: t('toolShape'), hint: t('toolHintShape') },
          text: { name: t('toolText'), hint: t('toolHintText') },
          gradient: { name: t('fillColor'), hint: t('toolHintShape') },
          fill: { name: t('fillColor'), hint: t('toolHintShape') },
          stroke: { name: t('strokeColor'), hint: t('toolHintShape') },
          mask: { name: t('toolMask'), hint: t('toolHintMask') },
          crop: { name: t('toolMask'), hint: t('toolHintMask') },
          bone: { name: t('toolBone'), hint: t('toolHintBone') },
          puppet: { name: t('toolBone'), hint: t('toolHintBone') },
          camera: { name: t('toolCamera'), hint: t('toolHintCamera') },
          hand: { name: t('toolHand'), hint: t('toolHintHand') },
          zoom: { name: t('toolZoom'), hint: t('toolHintZoom') },
        };
        const currentMeta = toolMeta[activeTool];
        if (!showToolHint) {
          return (
            <button
              type="button"
              onClick={() => setShowToolHint(true)}
              title={t('toolHintShow')}
              className="hidden md:flex absolute bottom-2 end-3 items-center gap-1 text-[11px] text-[#9DA5B4] hover:text-[#E4E8EE] bg-[#292E36]/90 px-2 py-1 rounded border border-[#353C46] transition-colors"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#89A2CE]" />
              <span>{currentMeta.name}</span>
            </button>
          );
        }
        return (
          <div className="hidden lg:flex absolute bottom-2 end-3 max-w-md items-center gap-2 text-[11px] text-[#D5DAE2] bg-[#23272F]/95 px-2.5 py-1 rounded border border-[#353C46] shadow-lg select-none">
            <HelpCircle className="w-3.5 h-3.5 text-[#89A2CE] shrink-0" />
            <span className="font-semibold text-[#89A2CE] whitespace-nowrap">{currentMeta.name}:</span>
            <span className="text-[#BAC2CE] truncate">{currentMeta.hint}</span>
            <button
              type="button"
              onClick={() => setShowToolHint(false)}
              title={t('toolHintDismiss')}
              aria-label={t('toolHintDismiss')}
              className="p-0.5 rounded text-[#8E97A6] hover:text-white hover:bg-[#303640] shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        );
      })()}
    </div>
  );
};

// Sub-component: Visual Graphic for each Layer Type
function VideoLayerPlayer({
  layer,
  currentFrame,
  fps,
  isPlaying,
  playbackSpeed,
}: {
  layer: Layer;
  currentFrame: number;
  fps: number;
  isPlaying: boolean;
  playbackSpeed: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !layer.videoSrc) return;
    const targetTime = Math.max(0, (currentFrame - (layer.startFrame || 0)) / Math.max(1, fps));
    const safeSpeed = Math.max(0.25, Math.min(2, playbackSpeed || 1));

    if (isPlaying) {
      el.playbackRate = safeSpeed;
      if (Math.abs(el.currentTime - targetTime) > 0.35) {
        try {
          el.currentTime = targetTime;
        } catch {
          // Ignore seek before metadata loaded
        }
      }
      if (el.paused) {
        el.play().catch(() => {});
      }
    } else {
      if (!el.paused) {
        el.pause();
      }
      if (Math.abs(el.currentTime - targetTime) > 0.04) {
        try {
          el.currentTime = targetTime;
        } catch {
          // Ignore seek before metadata loaded
        }
      }
    }
  }, [currentFrame, fps, isPlaying, playbackSpeed, layer.videoSrc, layer.startFrame]);

  if (!layer.videoSrc) return null;
  return (
    <video
      ref={videoRef}
      src={layer.videoSrc}
      muted
      playsInline
      preload="auto"
      style={{
        width: `${layer.width || 640}px`,
        height: `${layer.height || 360}px`,
        objectFit: 'contain',
        borderRadius: layer.borderRadius ? `${layer.borderRadius}px` : undefined,
      }}
      className="pointer-events-auto select-none bg-black"
    />
  );
}

function renderLayerGraphic(
  layer: Layer,
  transform: LayerTransform,
  currentFrame: number,
  isOnionSkin: boolean,
  fps = 24,
  isPlaying = false,
  playbackSpeed = 1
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
              borderRadius: `${layer.borderRadius || 10}px`,
            }}
            className="pointer-events-auto select-none shadow-md"
          />
        );
      }

      return (
        <div className="relative w-40 h-64 pointer-events-auto">
          <div className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-14 bg-gradient-to-b from-zinc-800 to-zinc-900 rounded-2xl border border-[#89A2CE] shadow-md flex flex-col items-center justify-center gap-1.5 pt-1">
            <div className="w-9 h-3.5 bg-cyan-400 rounded-sm shadow-[0_0_8px_#06b6d4] flex items-center justify-between px-1">
              <span className="w-1 h-1 bg-white rounded-full" />
              <span className="text-[7px] text-zinc-900 font-mono font-black">HUD</span>
            </div>
            <div className="h-3.5 flex items-center justify-center">
              <div className={`${mouthClass} transition-all duration-75 shadow-[0_0_6px_rgba(34,211,238,0.65)]`} />
            </div>
          </div>

          <div className="absolute top-16 left-1/2 -translate-x-1/2 w-20 h-24 bg-gradient-to-b from-zinc-900 to-zinc-950 rounded-xl border border-zinc-700 shadow-xl overflow-hidden">
            <div className="absolute top-4 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-[#4B6B9B] border border-[#89A2CE] flex items-center justify-center shadow-[0_0_12px_#4B6B9B]">
              <div className="w-2 h-2 rounded-full bg-white" />
            </div>
            <div className="absolute bottom-2 inset-x-2 h-1 bg-pink-500/60 rounded"></div>
          </div>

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
              borderRadius: layer.borderRadius ? `${layer.borderRadius}px` : undefined,
            }}
            className="pointer-events-auto select-none"
          />
        );
      }
      return null;

    case 'vector':
      if (layer.id === 'layer-ground-grid') {
        return (
          <div className="w-[960px] h-48 relative overflow-hidden pointer-events-none">
            <svg className="w-full h-full" viewBox="0 0 960 200">
              <defs>
                <linearGradient id="gridFade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.8" />
                  <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.05" />
                </linearGradient>
              </defs>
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
        const vw = layer.width || 960;
        const vh = layer.height || 540;
        const gradId = `vgrad-${layer.id.replace(/[^A-Za-z0-9_-]/g, '')}`;
        return (
          <svg width={vw} height={vh} viewBox={`0 0 ${vw} ${vh}`} className="pointer-events-auto">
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
              <path
                key={i}
                d={s.d}
                fill={s.fill}
                stroke={s.stroke}
                strokeWidth={s.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={s.opacity}
              />
            ))}
          </svg>
        );
      }
      return null;

    case 'video':
      return (
        <VideoLayerPlayer
          layer={layer}
          currentFrame={currentFrame}
          fps={fps}
          isPlaying={!isOnionSkin && isPlaying}
          playbackSpeed={playbackSpeed}
        />
      );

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
          <line
            x1={b.startX}
            y1={b.startY}
            x2={b.endX}
            y2={b.endY}
            stroke="#a855f7"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx={b.startX} cy={b.startY} r="4" fill="#ec4899" stroke="#ffffff" strokeWidth="1" />
          <circle cx={b.endX} cy={b.endY} r="3" fill="#06b6d4" stroke="#ffffff" strokeWidth="1" />
        </g>
      ))}
    </svg>
  );
}

// Sub-component: Transform Bounding Box with 4 resize handles, rotate handle & draggable anchor
function TransformBoundingBox({
  layer,
  allLayers,
  currentFrame,
  onStartDrag,
  dragToRepositionLabel,
  dragToRotateLabel,
  anchorLabel,
}: {
  layer: Layer;
  allLayers: Layer[];
  currentFrame: number;
  onStartDrag: (handle: string, e: React.MouseEvent) => void;
  dragToRepositionLabel: string;
  dragToRotateLabel: string;
  anchorLabel: string;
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
      <div
        onMouseDown={(e) => onStartDrag('move', e)}
        className="absolute inset-0 cursor-move pointer-events-auto"
        title={dragToRepositionLabel}
      />

      <div className="absolute -top-7 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-auto">
        <div
          onMouseDown={(e) => onStartDrag('rotate', e)}
          className="w-4 h-4 rounded-full bg-[#4B6B9B] border-2 border-[#D5DAE2] cursor-grab hover:scale-125 transition-transform shadow-md"
          title={dragToRotateLabel}
        />
        <div className="w-px h-3 bg-[#89A2CE]"></div>
      </div>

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

      {/* Interactive Anchor Point Crosshair */}
      <div
        onMouseDown={(e) => onStartDrag('anchor', e)}
        style={{
          left: `${t.anchorX * 100}%`,
          top: `${t.anchorY * 100}%`,
        }}
        title={anchorLabel}
        className="absolute -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full border border-[#C9AD7D] flex items-center justify-center pointer-events-auto cursor-crosshair hover:scale-125 transition-transform"
      >
        <div className="w-1.5 h-1.5 rounded-full bg-[#C9AD7D]"></div>
      </div>
    </div>
  );
}
