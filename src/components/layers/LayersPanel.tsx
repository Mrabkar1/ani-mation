import React from 'react';
import {
  Layer,
  LayerType,
  BlendMode,
} from '../../types/animation';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Headphones,
  Link2,
  Trash2,
  Copy,
  Plus,
  Type,
  Square,
  Sparkles,
  GitBranch,
  Volume2,
  Camera,
  Layers as LayersIcon,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface LayersPanelProps {
  layers: Layer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onToggleVisibility: (id: string) => void;
  onToggleLock: (id: string) => void;
  onToggleSolo: (id: string) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>) => void;
  onDeleteLayer: (id: string) => void;
  onDuplicateLayer: (id: string) => void;
  onReorderLayer: (id: string, direction: 'up' | 'down') => void;
  onAddLayer: (type: LayerType) => void;
}

export const LayersPanel: React.FC<LayersPanelProps> = ({
  layers,
  selectedLayerId,
  onSelectLayer,
  onToggleVisibility,
  onToggleLock,
  onToggleSolo,
  onUpdateLayer,
  onDeleteLayer,
  onDuplicateLayer,
  onReorderLayer,
  onAddLayer,
}) => {
  const { t } = useI18n();
  const selectedLayer = layers.find((l) => l.id === selectedLayerId);

  const getLayerIcon = (type: LayerType) => {
    switch (type) {
      case 'text':
        return <Type className="w-3.5 h-3.5 text-pink-400" />;
      case 'shape':
        return <Square className="w-3.5 h-3.5 text-cyan-400" />;
      case 'character':
        return <GitBranch className="w-3.5 h-3.5 text-[#89A2CE]" />;
      case 'camera':
        return <Camera className="w-3.5 h-3.5 text-amber-400" />;
      case 'audio':
        return <Volume2 className="w-3.5 h-3.5 text-emerald-400" />;
      default:
        return <LayersIcon className="w-3.5 h-3.5 text-blue-400" />;
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#292E36] border-s border-[#353C46] select-none text-xs w-72 shrink-0">
      {/* Header */}
      <div className="h-9 px-3 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between font-semibold text-[#E4E8EE]">
        <div className="flex items-center gap-1.5">
          <LayersIcon className="w-3.5 h-3.5 text-[#89A2CE]" />
          <span>{t('layerInspector')}</span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-[#8E97A6]">
          {layers.length}
        </span>
      </div>

      {/* Clear Labeled Quick-Add Bar */}
      <div className="px-2.5 py-2 bg-[#23272F]/60 border-b border-[#353C46] grid grid-cols-3 gap-1.5">
        <button
          type="button"
          onClick={() => onAddLayer('shape')}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded bg-[#202329] border border-[#353C46] text-[11px] font-medium text-[#D5DAE2] hover:border-[#89A2CE]/60 hover:text-white transition-colors whitespace-nowrap"
          title={t('addShapeLayer')}
        >
          <Square className="w-3 h-3 text-cyan-400 shrink-0" />
          <span className="truncate">{t('addShapeShort')}</span>
        </button>
        <button
          type="button"
          onClick={() => onAddLayer('text')}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded bg-[#202329] border border-[#353C46] text-[11px] font-medium text-[#D5DAE2] hover:border-[#89A2CE]/60 hover:text-white transition-colors whitespace-nowrap"
          title={t('addTextLayer')}
        >
          <Type className="w-3 h-3 text-pink-400 shrink-0" />
          <span className="truncate">{t('addTextShort')}</span>
        </button>
        <button
          type="button"
          onClick={() => onAddLayer('character')}
          className="flex items-center justify-center gap-1 py-1.5 px-1.5 rounded bg-[#202329] border border-[#353C46] text-[11px] font-medium text-[#D5DAE2] hover:border-[#89A2CE]/60 hover:text-white transition-colors whitespace-nowrap"
          title={t('addRigLayer')}
        >
          <GitBranch className="w-3 h-3 text-[#89A2CE] shrink-0" />
          <span className="truncate">{t('addRigShort')}</span>
        </button>
      </div>

      {/* Layer List Stack (Top is highest z-index) */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#303640]">
        {layers.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <LayersIcon className="w-7 h-7 text-[#5C6472] mx-auto" />
            <div className="font-medium text-[#D5DAE2]">{t('layersEmptyTitle')}</div>
            <p className="text-[11px] text-[#9099A6] leading-relaxed">{t('layersEmptyDesc')}</p>
          </div>
        ) : (
          layers.map((layer, index) => {
          const isSelected = layer.id === selectedLayerId;
          return (
            <div
              key={layer.id}
              onClick={() => onSelectLayer(layer.id)}
              className={`p-2 flex flex-col gap-1.5 cursor-pointer transition-colors ${
                isSelected
                  ? 'bg-[#89A2CE]/15 text-white'
                  : 'hover:bg-[#171925]'
              }`}
            >
              {/* Row 1: Icon, Name, Reorder, Quick Toggles */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 truncate">
                  {getLayerIcon(layer.type)}
                  <span className="font-medium text-zinc-200 truncate max-w-[120px]">
                    {layer.name}
                  </span>
                </div>

                {/* Visibility, Lock, Solo */}
                <div className="flex items-center gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleVisibility(layer.id);
                    }}
                    className={`p-0.5 rounded hover:text-white ${
                      layer.visible ? 'text-zinc-400' : 'text-zinc-600'
                    }`}
                    title={t('toggleVisibility')}
                  >
                    {layer.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLock(layer.id);
                    }}
                    className={`p-0.5 rounded hover:text-white ${
                      layer.locked ? 'text-amber-400' : 'text-zinc-500'
                    }`}
                    title={t('toggleLock')}
                  >
                    {layer.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleSolo(layer.id);
                    }}
                    className={`p-0.5 rounded hover:text-white ${
                      layer.solo ? 'text-[#89A2CE]' : 'text-zinc-500'
                    }`}
                    title={t('soloLayer')}
                  >
                    <Headphones className="w-3 h-3" />
                  </button>

                  {/* Reorder Buttons */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onReorderLayer(layer.id, 'up');
                    }}
                    disabled={index === 0}
                    className="p-0.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                    title={t('moveLayerUp')}
                  >
                    <ChevronUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onReorderLayer(layer.id, 'down');
                    }}
                    disabled={index === layers.length - 1}
                    className="p-0.5 text-zinc-500 hover:text-zinc-200 disabled:opacity-30"
                    title={t('moveLayerDown')}
                  >
                    <ChevronDown className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Row 2: Blend Mode, Opacity & Parent Pickwhip */}
              <div className="flex items-center justify-between text-[11px] text-zinc-400 ps-5">
                {/* Blend Mode */}
                <select
                  value={layer.blendMode}
                  onChange={(e) =>
                    onUpdateLayer(layer.id, { blendMode: e.target.value as BlendMode })
                  }
                  className="bg-[#1a1c26] text-zinc-300 border border-[#2b2e40] rounded px-1 py-0.5 outline-none text-[10px]"
                >
                  <option value="normal">{t('blendNormal')}</option>
                  <option value="multiply">{t('blendMultiply')}</option>
                  <option value="screen">{t('blendScreen')}</option>
                  <option value="overlay">{t('blendOverlay')}</option>
                  <option value="add">{t('blendAdd')}</option>
                </select>

                {/* Opacity Slider */}
                <div className="flex items-center gap-1">
                  <span>{Math.round(layer.opacity * 100)}%</span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={layer.opacity}
                    onChange={(e) =>
                      onUpdateLayer(layer.id, { opacity: parseFloat(e.target.value) })
                    }
                    className="w-14 accent-[#4B6B9B] cursor-pointer"
                  />
                </div>

                {/* Parent Link Pickwhip */}
                <div className="flex items-center gap-1" title={t('parentLayerLink')}>
                  <Link2 className="w-3 h-3 text-zinc-500" />
                  <select
                    value={layer.parentId || ''}
                    onChange={(e) =>
                      onUpdateLayer(layer.id, { parentId: e.target.value || null })
                    }
                    className="bg-[#1a1c26] text-zinc-300 border border-[#2b2e40] rounded px-1 py-0.5 outline-none text-[10px] max-w-16 truncate"
                  >
                    <option value="">{t('none')}</option>
                    {layers
                      .filter((l) => l.id !== layer.id)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            </div>
          );
        })
        )}
      </div>

      {/* Selected Layer Properties Inspector Box */}
      {selectedLayer && (
        <div className="p-3 bg-[#23272F] border-t border-[#353C46] flex flex-col gap-2">
          <div className="flex items-center justify-between text-zinc-300 font-medium">
            <span className="truncate">{t('transformLabel', { name: selectedLayer.name })}</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => onDuplicateLayer(selectedLayer.id)}
                className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#1e2230]"
                title={t('duplicateLayer')}
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onDeleteLayer(selectedLayer.id)}
                className="p-1 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-950/40"
                title={t('deleteLayer')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Coordinate numerical inputs (Pos X, Pos Y, Rotation, Scale) */}
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-numbers">
            <label className="flex items-center justify-between gap-1.5 bg-[#202329] px-2 py-1.5 rounded border border-[#353C46]">
              <span className="text-[#9099A6] whitespace-nowrap">{t('propPosXShort')}</span>
              <input
                type="number"
                dir="ltr"
                value={selectedLayer.transform.x}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, {
                    transform: { ...selectedLayer.transform, x: Number(e.target.value) },
                  })
                }
                className="w-16 bg-transparent text-[#D5DAE2] text-end outline-none"
              />
            </label>
            <label className="flex items-center justify-between gap-1.5 bg-[#202329] px-2 py-1.5 rounded border border-[#353C46]">
              <span className="text-[#9099A6] whitespace-nowrap">{t('propPosYShort')}</span>
              <input
                type="number"
                dir="ltr"
                value={selectedLayer.transform.y}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, {
                    transform: { ...selectedLayer.transform, y: Number(e.target.value) },
                  })
                }
                className="w-16 bg-transparent text-[#D5DAE2] text-end outline-none"
              />
            </label>
            <label className="flex items-center justify-between gap-1.5 bg-[#202329] px-2 py-1.5 rounded border border-[#353C46]">
              <span className="text-[#9099A6] whitespace-nowrap">{t('propRotShort')}</span>
              <span className="flex items-center gap-0.5" dir="ltr">
                <input
                  type="number"
                  value={selectedLayer.transform.rotation}
                  onChange={(e) =>
                    onUpdateLayer(selectedLayer.id, {
                      transform: { ...selectedLayer.transform, rotation: Number(e.target.value) },
                    })
                  }
                  className="w-14 bg-transparent text-[#D5DAE2] text-end outline-none"
                />
                <span className="text-[#7A8392]">°</span>
              </span>
            </label>
            <label className="flex items-center justify-between gap-1.5 bg-[#202329] px-2 py-1.5 rounded border border-[#353C46]">
              <span className="text-[#9099A6] whitespace-nowrap">{t('propScaleShort')}</span>
              <input
                type="number"
                dir="ltr"
                step="0.1"
                value={selectedLayer.transform.scaleX}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, {
                    transform: {
                      ...selectedLayer.transform,
                      scaleX: Number(e.target.value),
                      scaleY: Number(e.target.value),
                    },
                  })
                }
                className="w-16 bg-transparent text-[#D5DAE2] text-end outline-none"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
