import React, { useState } from 'react';
import { Layer } from '../../types/animation';
import { Sparkles, Flame, Activity, Zap, Cpu, Radio, Waves } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface MotionPresetsPanelProps {
  selectedLayer: Layer | null;
  currentFrame: number;
  onApplyPreset: (layerId: string, presetName: string, startFrame: number) => void;
  onEmitParticles?: (options: {
    emissionRate: number;
    velocitySpread: number;
    color: string;
    startFrame: number;
  }) => void;
}

export const MotionPresetsPanel: React.FC<MotionPresetsPanelProps> = ({
  selectedLayer,
  currentFrame,
  onApplyPreset,
  onEmitParticles,
}) => {
  const { t } = useI18n();
  const [emissionRate, setEmissionRate] = useState<number>(120);
  const [velocitySpread, setVelocitySpread] = useState<number>(45);
  const [particleColor, setParticleColor] = useState<string>('#f59e0b');
  const [emitNotice, setEmitNotice] = useState<string | null>(null);

  const presets = [
    {
      id: 'bounceIn',
      name: t('presetBounceIn'),
      category: t('presetBounceInCat'),
      icon: Activity,
      accent: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
      desc: t('presetBounceInDesc'),
    },
    {
      id: 'elasticScale',
      name: t('presetElasticScale'),
      category: t('presetElasticScaleCat'),
      icon: Zap,
      accent: 'text-[#89A2CE] bg-[#89A2CE]/12 border-[#89A2CE]/20',
      desc: t('presetElasticScaleDesc'),
    },
    {
      id: 'glitch',
      name: t('presetGlitch'),
      category: t('presetGlitchCat'),
      icon: Cpu,
      accent: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20',
      desc: t('presetGlitchDesc'),
    },
    {
      id: 'cameraShake',
      name: t('presetCameraShake'),
      category: t('presetCameraShakeCat'),
      icon: Radio,
      accent: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
      desc: t('presetCameraShakeDesc'),
    },
    {
      id: 'smoothFade',
      name: t('presetSmoothFade'),
      category: t('presetSmoothFadeCat'),
      icon: Waves,
      accent: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
      desc: t('presetSmoothFadeDesc'),
    },
  ];

  const handleEmit = () => {
    if (!onEmitParticles) return;
    onEmitParticles({
      emissionRate,
      velocitySpread,
      color: particleColor,
      startFrame: currentFrame,
    });
    const spawned = Math.max(4, Math.min(12, Math.round(emissionRate / 25)));
    setEmitNotice(`+${spawned} animated particles @ F${currentFrame}`);
    setTimeout(() => setEmitNotice(null), 2600);
  };

  return (
    <div className="flex flex-col h-full bg-[#292E36] border-s border-[#353C46] select-none text-xs w-72 shrink-0 overflow-y-auto">
      {/* Header */}
      <div className="h-9 px-3 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between font-semibold text-zinc-200">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#89A2CE]" />
          <span>{t('motionPresetsTitle')}</span>
        </div>
      </div>

      <div className="p-3 flex flex-col gap-4">
        {/* Notice if no layer selected */}
        {!selectedLayer && (
          <div className="p-2.5 rounded bg-[#23272F] border border-[#353C46] text-zinc-400 text-[11px]">
            {t('motionSelectLayerTip', { frame: currentFrame })}
          </div>
        )}

        {/* Preset Cards List */}
        <div className="flex flex-col gap-2">
          {presets.map((preset) => {
            const Icon = preset.icon;
            return (
              <div
                key={preset.id}
                className="bg-[#23272F] border border-[#353C46] hover:border-[#89A2CE]/55 p-2.5 rounded-lg transition-colors flex flex-col gap-2 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className={`w-7 h-7 rounded-md border flex items-center justify-center shrink-0 ${preset.accent}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-zinc-200 text-xs group-hover:text-[#89A2CE] transition-colors truncate">
                        {preset.name}
                      </div>
                      <div className="text-[10px] text-zinc-500 font-mono truncate">{preset.category}</div>
                    </div>
                  </div>

                  <button
                    disabled={!selectedLayer}
                    onClick={() => selectedLayer && onApplyPreset(selectedLayer.id, preset.id, currentFrame)}
                    className="px-2.5 py-1 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-medium text-[11px] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                  >
                    {t('apply')}
                  </button>
                </div>

                <p className="text-[11px] text-zinc-400 leading-snug">{preset.desc}</p>
              </div>
            );
          })}
        </div>

        {/* Real-time Particle Generator Settings */}
        <div className="border-t border-[#353C46] pt-3">
          <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
            <Flame className="w-3 h-3 text-amber-400" />
            <span>{t('particleFxGenerator')}</span>
          </div>

          <div className="bg-[#23272F] p-2.5 rounded-lg border border-[#353C46] flex flex-col gap-2.5 text-[11px]">
            <div className="flex items-center justify-between text-zinc-300">
              <span>{t('emissionRate')}</span>
              <span className="font-mono-numbers text-zinc-400" dir="ltr">{emissionRate} p/s</span>
            </div>
            <input
              type="range"
              min="20"
              max="300"
              value={emissionRate}
              onChange={(e) => setEmissionRate(Number(e.target.value))}
              className="w-full accent-amber-500 cursor-pointer"
              dir="ltr"
            />

            <div className="flex items-center justify-between text-zinc-300">
              <span>{t('velocitySpread')}</span>
              <span className="font-mono-numbers text-zinc-400" dir="ltr">{velocitySpread}°</span>
            </div>
            <input
              type="range"
              min="10"
              max="180"
              value={velocitySpread}
              onChange={(e) => setVelocitySpread(Number(e.target.value))}
              className="w-full accent-amber-500 cursor-pointer"
              dir="ltr"
            />

            <div className="flex items-center justify-between pt-1">
              <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                <input
                  type="color"
                  value={particleColor}
                  onChange={(e) => setParticleColor(e.target.value)}
                  className="w-5 h-5 rounded bg-transparent border border-[#353C46] cursor-pointer"
                />
                <span>Color</span>
              </label>

              <button
                type="button"
                onClick={handleEmit}
                disabled={!onEmitParticles}
                className="px-2.5 py-1 rounded bg-amber-600/80 hover:bg-amber-500 text-white font-semibold text-[11px] disabled:opacity-40 transition-colors"
              >
                Emit Burst @ F{currentFrame}
              </button>
            </div>

            {emitNotice && (
              <div className="text-[10px] text-emerald-400 font-mono" dir="ltr">
                {emitNotice}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
