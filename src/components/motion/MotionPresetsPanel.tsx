import React, { useState } from 'react';
import { Layer } from '../../types/animation';
import { Sparkles, Zap, Flame, Move, Sliders } from 'lucide-react';

interface MotionPresetsPanelProps {
  selectedLayer: Layer | null;
  currentFrame: number;
  onApplyPreset: (layerId: string, presetName: string, startFrame: number) => void;
}

export const MotionPresetsPanel: React.FC<MotionPresetsPanelProps> = ({
  selectedLayer,
  currentFrame,
  onApplyPreset,
}) => {
  const presets = [
    {
      id: 'bounceIn',
      name: 'Dynamic Bounce In',
      category: 'Entrances',
      icon: '🏀',
      desc: 'Overshoot bounce with squash & stretch physics',
    },
    {
      id: 'elasticScale',
      name: 'Elastic Spring Pop',
      category: 'Scaling',
      icon: '⚡',
      desc: 'Rapid oscillation before settling',
    },
    {
      id: 'glitch',
      name: 'Cyberpunk Glitch Jitter',
      category: 'Stylized',
      icon: '👾',
      desc: 'High-frequency horizontal shift with chromatic blur',
    },
    {
      id: 'cameraShake',
      name: 'Cinematic Camera Shake',
      category: 'Impact',
      icon: '💥',
      desc: 'Heavy multi-axis rumbling impact simulation',
    },
    {
      id: 'smoothFade',
      name: 'Silky Ease In-Out',
      category: 'Transitions',
      icon: '🌊',
      desc: '30-frame cinematic opacity and position float',
    },
  ];

  return (
    <div className="flex flex-col h-full bg-[#13141b] border-l border-[#222533] select-none text-xs w-72 shrink-0 overflow-y-auto">
      {/* Header */}
      <div className="h-9 px-3 bg-[#161822] border-b border-[#232635] flex items-center justify-between font-semibold text-zinc-200">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-violet-400" />
          <span>Motion Design Presets</span>
        </div>
      </div>

      <div className="p-3 flex flex-col gap-4">
        {/* Notice if no layer selected */}
        {!selectedLayer && (
          <div className="p-2.5 rounded bg-[#1c1e2b] border border-[#2b2e40] text-zinc-400 text-[11px]">
            💡 Select a layer on the canvas or timeline to apply a preset at Frame {currentFrame}.
          </div>
        )}

        {/* Preset Cards List */}
        <div className="flex flex-col gap-2">
          {presets.map((preset) => (
            <div
              key={preset.id}
              className="bg-[#181a25] border border-[#252839] hover:border-violet-500/50 p-2.5 rounded transition-all flex flex-col gap-2 group"
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">{preset.icon}</span>
                  <div>
                    <div className="font-semibold text-zinc-200 text-xs group-hover:text-violet-300 transition-colors">
                      {preset.name}
                    </div>
                    <div className="text-[10px] text-zinc-500 font-mono">{preset.category}</div>
                  </div>
                </div>

                <button
                  disabled={!selectedLayer}
                  onClick={() => selectedLayer && onApplyPreset(selectedLayer.id, preset.id, currentFrame)}
                  className="px-2 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-medium text-[11px] disabled:opacity-40 disabled:cursor-not-allowed shadow-sm transition-all"
                >
                  Apply
                </button>
              </div>

              <p className="text-[11px] text-zinc-400 leading-snug">{preset.desc}</p>
            </div>
          ))}
        </div>

        {/* Real-time Particle Generator Settings */}
        <div className="border-t border-[#232635] pt-3">
          <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
            <Flame className="w-3 h-3 text-amber-400" />
            <span>Particle FX Generator</span>
          </div>

          <div className="bg-[#181a25] p-2.5 rounded border border-[#252839] flex flex-col gap-2.5 text-[11px]">
            <div className="flex items-center justify-between text-zinc-300">
              <span>Emission Rate</span>
              <span className="font-mono text-zinc-400">120 p/s</span>
            </div>
            <input
              type="range"
              min="20"
              max="300"
              defaultValue="120"
              className="w-full accent-amber-500 cursor-pointer"
            />

            <div className="flex items-center justify-between text-zinc-300">
              <span>Velocity Spread</span>
              <span className="font-mono text-zinc-400">45°</span>
            </div>
            <input
              type="range"
              min="10"
              max="180"
              defaultValue="45"
              className="w-full accent-amber-500 cursor-pointer"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
