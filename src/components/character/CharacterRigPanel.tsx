import React from 'react';
import { Layer, CharacterRig } from '../../types/animation';
import { GitBranch, User, Smile, Activity } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface CharacterRigPanelProps {
  layer: Layer | null;
  onUpdateRig: (rigUpdates: Partial<CharacterRig>) => void;
  onUpdateBoneAngle: (boneId: string, angle: number) => void;
}

export const CharacterRigPanel: React.FC<CharacterRigPanelProps> = ({
  layer,
  onUpdateRig,
  onUpdateBoneAngle,
}) => {
  const { t } = useI18n();

  if (!layer || layer.type !== 'character' || !layer.rig) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-6 text-center text-zinc-500 text-xs bg-[#0f1118] border-s border-[#1f2230] w-72 shrink-0">
        <GitBranch className="w-8 h-8 mb-2 text-violet-400 opacity-40" />
        <p className="font-medium text-zinc-400">{t('noRigSelected')}</p>
        <p className="mt-1 text-[11px]">{t('noRigDesc')}</p>
      </div>
    );
  }

  const { rig } = layer;

  const poses = [
    { id: 'Walk Contact', name: t('poseWalkContact'), desc: t('poseWalkContactDesc') },
    { id: 'Walk Passing', name: t('poseWalkPassing'), desc: t('poseWalkPassingDesc') },
    { id: 'Hero Idle', name: t('poseHeroIdle'), desc: t('poseHeroIdleDesc') },
    { id: 'Jump Apex', name: t('poseJumpApex'), desc: t('poseJumpApexDesc') },
    { id: 'Victory Pose', name: t('poseVictory'), desc: t('poseVictoryDesc') },
  ];

  const phonemes: ('Rest' | 'A' | 'E' | 'O' | 'M')[] = ['Rest', 'A', 'E', 'O', 'M'];

  const handleApplyPose = (poseName: string) => {
    onUpdateRig({ activePose: poseName });

    // Apply procedural bone angles for standard poses
    if (poseName === 'Walk Contact') {
      onUpdateBoneAngle('bone-leg-l', 65);
      onUpdateBoneAngle('bone-shin-l', 85);
      onUpdateBoneAngle('bone-leg-r', 115);
      onUpdateBoneAngle('bone-shin-r', 95);
      onUpdateBoneAngle('bone-arm-l', 55);
      onUpdateBoneAngle('bone-arm-r', -55);
    } else if (poseName === 'Walk Passing') {
      onUpdateBoneAngle('bone-leg-l', 80);
      onUpdateBoneAngle('bone-shin-l', 110);
      onUpdateBoneAngle('bone-leg-r', 95);
      onUpdateBoneAngle('bone-shin-r', 80);
      onUpdateBoneAngle('bone-arm-l', 35);
      onUpdateBoneAngle('bone-arm-r', -35);
    } else if (poseName === 'Hero Idle') {
      onUpdateBoneAngle('bone-leg-l', 80);
      onUpdateBoneAngle('bone-shin-l', 90);
      onUpdateBoneAngle('bone-leg-r', 100);
      onUpdateBoneAngle('bone-shin-r', 90);
      onUpdateBoneAngle('bone-arm-l', 25);
      onUpdateBoneAngle('bone-arm-r', -25);
    } else if (poseName === 'Jump Apex') {
      onUpdateBoneAngle('bone-leg-l', 50);
      onUpdateBoneAngle('bone-shin-l', 130);
      onUpdateBoneAngle('bone-leg-r', 60);
      onUpdateBoneAngle('bone-shin-r', 135);
      onUpdateBoneAngle('bone-arm-l', -60);
      onUpdateBoneAngle('bone-arm-r', 60);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0f1118] border-s border-[#1f2230] select-none text-xs w-72 shrink-0 overflow-y-auto">
      {/* Header */}
      <div className="h-9 px-3 bg-[#13151e] border-b border-[#1f2230] flex items-center justify-between font-semibold text-zinc-200">
        <div className="flex items-center gap-1.5">
          <GitBranch className="w-3.5 h-3.5 text-violet-400" />
          <span>{t('riggingAndPoses')}</span>
        </div>
        <span className="text-[10px] text-zinc-500 font-mono-numbers">FK/IK ENGINE</span>
      </div>

      <div className="p-3 flex flex-col gap-4">
        {/* Preset Poses Library */}
        <div>
          <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
            <User className="w-3 h-3 text-pink-400" />
            <span>{t('poseLibrary')}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {poses.map((p) => (
              <button
                key={p.id}
                onClick={() => handleApplyPose(p.id)}
                className={`p-2 rounded border text-start transition-colors ${
                  rig.activePose === p.id
                    ? 'bg-violet-600/20 border-violet-500/70 text-violet-100'
                    : 'bg-[#13151e] border-[#1f2230] text-zinc-300 hover:bg-[#191c28]'
                }`}
              >
                <div className="font-medium text-[11px]">{p.name}</div>
                <div className="text-[10px] text-zinc-500 truncate">{p.desc}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Facial Animation & Lip Sync Phonemes */}
        <div>
          <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2 flex items-center gap-1">
            <Smile className="w-3 h-3 text-cyan-400" />
            <span>{t('facialLipSync')}</span>
          </div>
          <div className="flex items-center gap-1 bg-[#13151e] p-1 rounded border border-[#1f2230]" dir="ltr">
            {phonemes.map((ph) => (
              <button
                key={ph}
                onClick={() => onUpdateRig({ currentPhoneme: ph })}
                className={`flex-1 py-1 rounded text-center font-semibold text-xs transition-colors ${
                  rig.currentPhoneme === ph
                    ? 'bg-cyan-500 text-zinc-950 shadow-sm'
                    : 'text-zinc-400 hover:text-white hover:bg-[#1d202e]'
                }`}
              >
                {ph}
              </button>
            ))}
          </div>
        </div>

        {/* Bone Angles Inspector (Forward Kinematics) */}
        <div>
          <div className="text-[11px] font-semibold text-zinc-400 uppercase tracking-wider mb-2 flex items-center justify-between">
            <div className="flex items-center gap-1">
              <Activity className="w-3 h-3 text-violet-400" />
              <span>{t('boneAnglesFk')}</span>
            </div>
            <span className="text-[10px] text-zinc-500 font-mono-numbers">
              {t('bonesCount', { count: rig.bones.length })}
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {rig.bones.slice(1).map((bone) => (
              <div
                key={bone.id}
                className="bg-[#13151e] p-2 rounded border border-[#1f2230] flex flex-col gap-1"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: bone.color }}
                    />
                    <span className="font-medium text-zinc-200 text-[11px]">{bone.name}</span>
                  </div>
                  <span className="font-mono-numbers text-[10px] text-zinc-400" dir="ltr">
                    {Math.round(bone.currentAngle)}°
                  </span>
                </div>

                <input
                  type="range"
                  min="-180"
                  max="180"
                  value={bone.currentAngle}
                  onChange={(e) => onUpdateBoneAngle(bone.id, Number(e.target.value))}
                  className="w-full accent-violet-500 cursor-pointer"
                  dir="ltr"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
