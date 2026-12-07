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
        return <GitBranch className="w-3.5 h-3.5 text-violet-400" />;
      case 'camera':
        return <Camera className="w-3.5 h-3.5 text-amber-400" />;
      case 'audio':
        return <Volume2 className="w-3.5 h-3.5 text-emerald-400" />;
      default:
        return <LayersIcon className="w-3.5 h-3.5 text-blue-400" />;
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0f1118] border-s border-[#1f2230] select-none text-xs w-72 shrink-0">
      {/* Header */}
      <div className="h-9 px-3 bg-[#13151e] border-b border-[#1f2230] flex items-center justify-between font-semibold text-zinc-200">
        <div className="flex items-center gap-1.5">
          <LayersIcon className="w-3.5 h-3.5 text-violet-400" />
          <span>{t('layerInspector')}</span>
        </div>

        {/* Add Layer Quick Menu */}
        <div className="flex items-center gap-1">
          <button
            onClick={() => onAddLayer('shape')}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#232635]"
            title={t('addShapeLayer')}
          >
            <Square className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onAddLayer('text')}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#232635]"
            title={t('addTextLayer')}
          >
            <Type className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onAddLayer('character')}
            className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#232635]"
            title={t('addRigLayer')}
          >
            <GitBranch className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Layer List Stack (Top is highest z-index) */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#1b1d28]">
        {layers.map((layer, index) => {
          const isSelected = layer.id === selectedLayerId;
          return (
            <div
              key={layer.id}
              onClick={() => onSelectLayer(layer.id)}
              className={`p-2 flex flex-col gap-1.5 cursor-pointer transition-colors ${
                isSelected
                  ? 'bg-violet-500/15 text-white'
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
                      layer.solo ? 'text-violet-400' : 'text-zinc-500'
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
                    className="w-14 accent-violet-600 cursor-pointer"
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
        })}
      </div>

      {/* Selected Layer Properties Inspector Box */}
      {selectedLayer && (
        <div className="p-3 bg-[#13151e] border-t border-[#1f2230] flex flex-col gap-2">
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

          {/* Coordinate numerical inputs (X, Y, Rotation, Scale) */}
          <div className="grid grid-cols-2 gap-2 text-[11px] font-mono-numbers" dir="ltr">
            <div className="flex items-center gap-1 bg-[#090a0f] p-1 rounded border border-[#1f2230]">
              <span className="text-zinc-500">X:</span>
              <input
                type="number"
                value={selectedLayer.transform.x}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, {
                    transform: { ...selectedLayer.transform, x: Number(e.target.value) },
                  })
                }
                className="w-full bg-transparent text-zinc-200 outline-none"
              />
            </div>
            <div className="flex items-center gap-1 bg-[#101117] p-1 rounded border border-[#242738]">
              <span className="text-zinc-500">Y:</span>
              <input
                type="number"
                value={selectedLayer.transform.y}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, {
                    transform: { ...selectedLayer.transform, y: Number(e.target.value) },
                  })
                }
                className="w-full bg-transparent text-zinc-200 outline-none"
              />
            </div>
            <div className="flex items-center gap-1 bg-[#101117] p-1 rounded border border-[#242738]">
              <span className="text-zinc-500">Rot:</span>
              <input
                type="number"
                value={selectedLayer.transform.rotation}
                onChange={(e) =>
                  onUpdateLayer(selectedLayer.id, {
                    transform: { ...selectedLayer.transform, rotation: Number(e.target.value) },
                  })
                }
                className="w-full bg-transparent text-zinc-200 outline-none"
              />
              <span className="text-zinc-500">°</span>
            </div>
            <div className="flex items-center gap-1 bg-[#101117] p-1 rounded border border-[#242738]">
              <span className="text-zinc-500">S:</span>
              <input
                type="number"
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
                className="w-full bg-transparent text-zinc-200 outline-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
