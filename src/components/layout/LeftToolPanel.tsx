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
  Disc,
} from 'lucide-react';
import { ToolType, ShapeSubtype } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';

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

const STROKE_PRESETS = [1, 2, 4, 6, 8];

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
  const { t } = useI18n();
  const [showShapeMenu, setShowShapeMenu] = useState(false);

  const toolGroups: {
    group: string;
    items: {
      id: ToolType;
      label: string;
      shortcut: string;
      icon: React.ReactNode;
      hasSubmenu?: boolean;
    }[];
  }[] = [
    {
      group: 'transform',
      items: [
        { id: 'select', label: t('toolSelect'), shortcut: 'V', icon: <MousePointer className="w-4 h-4" /> },
        { id: 'move', label: t('toolMove'), shortcut: 'W', icon: <Move className="w-4 h-4" /> },
        { id: 'rotate', label: t('toolRotate'), shortcut: 'R', icon: <RotateCw className="w-4 h-4" /> },
        { id: 'scale', label: t('toolScale'), shortcut: 'S', icon: <Maximize2 className="w-4 h-4" /> },
        { id: 'anchor', label: t('toolAnchor'), shortcut: 'Y', icon: <Anchor className="w-4 h-4" /> },
      ],
    },
    {
      group: 'draw',
      items: [
        { id: 'pen', label: t('toolPen'), shortcut: 'P', icon: <PenTool className="w-4 h-4" /> },
        { id: 'brush', label: t('toolBrush'), shortcut: 'B', icon: <Paintbrush className="w-4 h-4" /> },
        { id: 'pencil', label: t('toolPencil'), shortcut: 'N', icon: <Pencil className="w-4 h-4" /> },
        { id: 'eraser', label: t('toolEraser'), shortcut: 'E', icon: <Eraser className="w-4 h-4" /> },
        {
          id: 'shape',
          label: t('toolShape'),
          shortcut: 'U',
          icon: activeShapeSubtype === 'circle' ? <Circle className="w-4 h-4" /> : <Square className="w-4 h-4" />,
          hasSubmenu: true,
        },
        { id: 'text', label: t('toolText'), shortcut: 'T', icon: <Type className="w-4 h-4" /> },
        { id: 'mask', label: t('toolMask'), shortcut: 'M', icon: <Scissors className="w-4 h-4" /> },
      ],
    },
    {
      group: 'stage',
      items: [
        { id: 'bone', label: t('toolBone'), shortcut: 'K', icon: <GitBranch className="w-4 h-4" /> },
        { id: 'camera', label: t('toolCamera'), shortcut: 'C', icon: <Camera className="w-4 h-4" /> },
        { id: 'hand', label: t('toolHand'), shortcut: 'H', icon: <Hand className="w-4 h-4" /> },
        { id: 'zoom', label: t('toolZoom'), shortcut: 'Z', icon: <ZoomIn className="w-4 h-4" /> },
      ],
    },
  ];

  const cycleStrokeWidth = () => {
    const idx = STROKE_PRESETS.indexOf(strokeWidth);
    const next = STROKE_PRESETS[(idx + 1) % STROKE_PRESETS.length];
    onChangeStrokeWidth(next);
  };

  return (
    <aside className="w-12 bg-[#0f1118] border-e border-[#1f2230] flex flex-col items-center py-2 select-none z-20 justify-between shrink-0">
      {/* Grouped Tool Icons */}
      <div className="flex flex-col items-center gap-1.5 w-full px-1 overflow-y-auto">
        {toolGroups.map((grp, gIdx) => (
          <React.Fragment key={grp.group}>
            {gIdx > 0 && <div className="w-6 h-px bg-[#222536] my-0.5 shrink-0" />}
            <div className="flex flex-col items-center gap-0.5 w-full">
              {grp.items.map((tool) => {
                const isActive = activeTool === tool.id;
                return (
                  <div key={tool.id} className="relative group w-full flex justify-center">
                    <button
                      onClick={() => {
                        onSelectTool(tool.id);
                        if (tool.id === 'shape') {
                          setShowShapeMenu(!showShapeMenu);
                        } else {
                          setShowShapeMenu(false);
                        }
                      }}
                      className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors ${
                        isActive
                          ? 'bg-violet-600 text-white shadow-sm'
                          : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#1b1e2b]'
                      }`}
                      title={`${tool.label} (${tool.shortcut})`}
                    >
                      {tool.icon}
                      {tool.hasSubmenu && (
                        <span className="absolute bottom-1 end-1 w-1 h-1 bg-zinc-400 rounded-full" />
                      )}
                    </button>

                    {/* Submenu for Shape Tool */}
                    {tool.id === 'shape' && showShapeMenu && (
                      <div
                        className="absolute start-11 top-0 bg-[#171925] border border-[#2a2e42] rounded-lg shadow-2xl p-1 z-50 flex flex-col gap-0.5 w-32"
                        onMouseLeave={() => setShowShapeMenu(false)}
                      >
                        <button
                          onClick={() => {
                            onSelectShapeSubtype('rect');
                            onSelectTool('shape');
                            setShowShapeMenu(false);
                          }}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs transition-colors ${
                            activeShapeSubtype === 'rect'
                              ? 'bg-violet-600 text-white'
                              : 'text-zinc-300 hover:bg-[#232739]'
                          }`}
                        >
                          <Square className="w-3.5 h-3.5" />
                          <span>{t('shapeRect')}</span>
                        </button>
                        <button
                          onClick={() => {
                            onSelectShapeSubtype('circle');
                            onSelectTool('shape');
                            setShowShapeMenu(false);
                          }}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs transition-colors ${
                            activeShapeSubtype === 'circle'
                              ? 'bg-violet-600 text-white'
                              : 'text-zinc-300 hover:bg-[#232739]'
                          }`}
                        >
                          <Circle className="w-3.5 h-3.5" />
                          <span>{t('shapeCircle')}</span>
                        </button>
                        <button
                          onClick={() => {
                            onSelectShapeSubtype('polygon');
                            onSelectTool('shape');
                            setShowShapeMenu(false);
                          }}
                          className={`flex items-center gap-2 px-2 py-1.5 rounded text-xs transition-colors ${
                            activeShapeSubtype === 'polygon'
                              ? 'bg-violet-600 text-white'
                              : 'text-zinc-300 hover:bg-[#232739]'
                          }`}
                        >
                          <Disc className="w-3.5 h-3.5" />
                          <span>{t('shapePolygon')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </React.Fragment>
        ))}
      </div>

      {/* Bottom: Color Fill / Stroke Swatches & Interactive Stroke Width */}
      <div className="flex flex-col items-center gap-2 pt-2 border-t border-[#1f2230] w-full px-2 shrink-0">
        <div className="relative w-8 h-8">
          <label
            className="absolute top-0 left-0 w-5 h-5 rounded border border-zinc-400/70 shadow cursor-pointer z-10 hover:scale-105 transition-transform"
            style={{ backgroundColor: fillColor }}
            title={t('fillColor')}
          >
            <input
              type="color"
              value={fillColor.startsWith('#') ? fillColor : '#8b5cf6'}
              onChange={(e) => onChangeFillColor(e.target.value)}
              className="opacity-0 w-0 h-0 absolute pointer-events-none"
            />
          </label>

          <label
            className="absolute bottom-0 right-0 w-5 h-5 rounded border-2 border-zinc-400 bg-transparent shadow cursor-pointer hover:scale-105 transition-transform"
            style={{ borderColor: strokeColor }}
            title={t('strokeColor')}
          >
            <input
              type="color"
              value={strokeColor.startsWith('#') ? strokeColor : '#ffffff'}
              onChange={(e) => onChangeStrokeColor(e.target.value)}
              className="opacity-0 w-0 h-0 absolute pointer-events-none"
            />
          </label>
        </div>

        <button
          onClick={cycleStrokeWidth}
          className="px-1.5 py-0.5 rounded bg-[#161822] hover:bg-[#202434] border border-[#25293b] text-[10px] text-zinc-300 font-mono-numbers transition-colors"
          title={t('strokeWidth')}
        >
          {strokeWidth}px
        </button>
      </div>
    </aside>
  );
};
