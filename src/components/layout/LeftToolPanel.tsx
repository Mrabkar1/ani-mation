import React, { useState } from 'react';
import {
  MousePointer,
  Move,
  RotateCw,
  Maximize2,
  Anchor,
  PenTool,
  Paintbrush,
  Pencil,
  Eraser,
  Square,
  Circle,
  Type,
  Scissors,
  Camera,
  GitBranch,
  Hand,
  ZoomIn,
  Sparkles,
  Layers,
  Activity,
  SlidersHorizontal,
  ChevronRight,
  Disc,
} from 'lucide-react';
import { ToolType, ShapeSubtype } from '../../types/animation';

interface LeftToolPanelProps {
  activeTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  activeShapeSubtype: ShapeSubtype;
  onSelectShapeSubtype: (st: ShapeSubtype) => void;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  onChangeFillColor: (color: string) => void;
  onChangeStrokeColor: (color: string) => void;
  onChangeStrokeWidth: (width: number) => void;
}

export const LeftToolPanel: React.FC<LeftToolPanelProps> = ({
  activeTool,
  onSelectTool,
  activeShapeSubtype,
  onSelectShapeSubtype,
  fillColor,
  strokeColor,
  strokeWidth,
  onChangeFillColor,
  onChangeStrokeColor,
  onChangeStrokeWidth,
}) => {
  const [showShapeMenu, setShowShapeMenu] = useState(false);

  const tools: {
    id: ToolType;
    label: string;
    shortcut: string;
    icon: React.ReactNode;
    hasSubmenu?: boolean;
  }[] = [
    { id: 'select', label: 'Select Tool', shortcut: 'V', icon: <MousePointer className="w-4 h-4" /> },
    { id: 'move', label: 'Move / Position', shortcut: 'W', icon: <Move className="w-4 h-4" /> },
    { id: 'rotate', label: 'Rotate Tool', shortcut: 'R', icon: <RotateCw className="w-4 h-4" /> },
    { id: 'scale', label: 'Scale Tool', shortcut: 'S', icon: <Maximize2 className="w-4 h-4" /> },
    { id: 'anchor', label: 'Pan Behind / Anchor Point', shortcut: 'Y', icon: <Anchor className="w-4 h-4" /> },
    { id: 'pen', label: 'Pen Tool', shortcut: 'P', icon: <PenTool className="w-4 h-4" /> },
    { id: 'brush', label: 'Brush Tool', shortcut: 'B', icon: <Paintbrush className="w-4 h-4" /> },
    { id: 'pencil', label: 'Pencil Tool', shortcut: 'N', icon: <Pencil className="w-4 h-4" /> },
    { id: 'eraser', label: 'Eraser Tool', shortcut: 'E', icon: <Eraser className="w-4 h-4" /> },
    {
      id: 'shape',
      label: 'Shape Tool (Rectangle, Circle, Star)',
      shortcut: 'U',
      icon: activeShapeSubtype === 'circle' ? <Circle className="w-4 h-4" /> : <Square className="w-4 h-4" />,
      hasSubmenu: true,
    },
    { id: 'text', label: 'Horizontal Type Tool', shortcut: 'T', icon: <Type className="w-4 h-4" /> },
    { id: 'mask', label: 'Mask & Crop Tool', shortcut: 'M', icon: <Scissors className="w-4 h-4" /> },
    { id: 'bone', label: 'Bone / Rigging Tool', shortcut: 'K', icon: <GitBranch className="w-4 h-4" /> },
    { id: 'camera', label: 'Unified Camera Tool', shortcut: 'C', icon: <Camera className="w-4 h-4" /> },
    { id: 'hand', label: 'Hand Tool (Pan Viewport)', shortcut: 'H', icon: <Hand className="w-4 h-4" /> },
    { id: 'zoom', label: 'Zoom Tool', shortcut: 'Z', icon: <ZoomIn className="w-4 h-4" /> },
  ];

  return (
    <aside className="w-12 bg-[#12131a] border-r border-[#222533] flex flex-col items-center py-2 select-none z-20 justify-between">
      {/* Primary Tool Icons */}
      <div className="flex flex-col items-center gap-1 w-full px-1">
        {tools.map((t) => {
          const isActive = activeTool === t.id;
          return (
            <div key={t.id} className="relative group w-full flex justify-center">
              <button
                onClick={() => {
                  onSelectTool(t.id);
                  if (t.id === 'shape') {
                    setShowShapeMenu(!showShapeMenu);
                  } else {
                    setShowShapeMenu(false);
                  }
                }}
                className={`w-9 h-9 rounded flex items-center justify-center transition-all ${
                  isActive
                    ? 'bg-violet-600 text-white shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#1f2230]'
                }`}
                title={`${t.label} (${t.shortcut})`}
              >
                {t.icon}
                {t.hasSubmenu && (
                  <span className="absolute bottom-1 right-1 w-1 h-1 bg-zinc-400 rounded-full"></span>
                )}
              </button>

              {/* Submenu for Shape Tool */}
              {t.id === 'shape' && showShapeMenu && (
                <div
                  className="absolute left-11 top-0 bg-[#191b26] border border-[#2b2e40] rounded shadow-xl p-1 z-50 flex flex-col gap-1 w-28"
                  onMouseLeave={() => setShowShapeMenu(false)}
                >
                  <button
                    onClick={() => {
                      onSelectShapeSubtype('rect');
                      onSelectTool('shape');
                      setShowShapeMenu(false);
                    }}
                    className={`flex items-center gap-2 px-2 py-1 rounded text-xs ${
                      activeShapeSubtype === 'rect' ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:bg-[#252839]'
                    }`}
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Rectangle</span>
                  </button>
                  <button
                    onClick={() => {
                      onSelectShapeSubtype('circle');
                      onSelectTool('shape');
                      setShowShapeMenu(false);
                    }}
                    className={`flex items-center gap-2 px-2 py-1 rounded text-xs ${
                      activeShapeSubtype === 'circle' ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:bg-[#252839]'
                    }`}
                  >
                    <Circle className="w-3.5 h-3.5" />
                    <span>Circle</span>
                  </button>
                  <button
                    onClick={() => {
                      onSelectShapeSubtype('polygon');
                      onSelectTool('shape');
                      setShowShapeMenu(false);
                    }}
                    className={`flex items-center gap-2 px-2 py-1 rounded text-xs ${
                      activeShapeSubtype === 'polygon' ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:bg-[#252839]'
                    }`}
                  >
                    <Disc className="w-3.5 h-3.5" />
                    <span>Polygon</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom: Color Fill / Stroke Swatches */}
      <div className="flex flex-col items-center gap-2 pt-2 border-t border-[#222533] w-full px-2">
        <div className="relative w-8 h-8">
          {/* Fill Color Swatch */}
          <label
            className="absolute top-0 left-0 w-5 h-5 rounded border border-zinc-500 shadow cursor-pointer z-10 hover:scale-105 transition-transform"
            style={{ backgroundColor: fillColor }}
            title="Fill Color"
          >
            <input
              type="color"
              value={fillColor.startsWith('#') ? fillColor : '#8b5cf6'}
              onChange={(e) => onChangeFillColor(e.target.value)}
              className="opacity-0 w-0 h-0 absolute pointer-events-none"
            />
          </label>

          {/* Stroke Color Swatch */}
          <label
            className="absolute bottom-0 right-0 w-5 h-5 rounded border-2 border-zinc-400 bg-transparent shadow cursor-pointer hover:scale-105 transition-transform"
            style={{ borderColor: strokeColor }}
            title="Stroke Color"
          >
            <input
              type="color"
              value={strokeColor.startsWith('#') ? strokeColor : '#ffffff'}
              onChange={(e) => onChangeStrokeColor(e.target.value)}
              className="opacity-0 w-0 h-0 absolute pointer-events-none"
            />
          </label>
        </div>

        {/* Stroke Width Indicator */}
        <span className="text-[10px] text-zinc-500 font-mono" title="Stroke Width">
          {strokeWidth}px
        </span>
      </div>
    </aside>
  );
};
