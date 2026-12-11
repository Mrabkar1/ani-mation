import React, { useState } from 'react';
import {
  CameraSetup,
  DecoupageNotes,
  Scene,
  SceneAtmosphere,
  SceneLens,
  Shot,
} from '../../types/animation';
import {
  Camera,
  Film,
  Sun,
  Focus,
  Clapperboard,
  Volume2,
  Sliders,
  Wand2,
  Aperture,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface ShotInspectorPanelProps {
  activeScene: Scene;
  selectedShot?: Shot;
  shotStartFrame: number;
  fps: number;
  onUpdateShot: (shotId: string, updates: Partial<Shot>) => void;
  onUpdateScene: (sceneId: string, updates: Partial<Scene>) => void;
  onBakeCameraMove: (shot: Shot, startFrame: number) => void;
  onOpenDirectorConsole: () => void;
  onOpenSmartLens?: () => void;
}

const FOCAL_LENGTHS = [18, 24, 35, 50, 85, 135] as const;
const SHOT_COLORS = ['#1e1b4b', '#311042', '#0c2e3b', '#172554', '#3b0764', '#064e3b'];

export const ShotInspectorPanel: React.FC<ShotInspectorPanelProps> = ({
  activeScene,
  selectedShot,
  shotStartFrame,
  fps,
  onUpdateShot,
  onUpdateScene,
  onBakeCameraMove,
  onOpenDirectorConsole,
  onOpenSmartLens,
}) => {
  const { t } = useI18n();
  const [tab, setTab] = useState<'camera' | 'notes' | 'scene'>('camera');

  const cam: CameraSetup = selectedShot?.cameraSetup || {
    angleName: 'Master Angle',
    focalLength: 35,
    aperture: 2.8,
    movementType: 'static',
    framingRule: 'rule-of-thirds',
    cameraCoords: { x: 480, y: 270, z: -200 },
    targetCoords: { x: 480, y: 270, z: 0 },
    fov: 54,
  };

  const notes: DecoupageNotes = selectedShot?.decoupageNotes || {
    visualIntent: '',
    transition: 'cut',
    lightingScheme: '',
    soundCue: '',
    characterBlocking: '',
  };

  const atmosphere: SceneAtmosphere = activeScene.atmosphere || {
    lighting: 'neon-cyberpunk',
    ambientColor: '#8b5cf6',
    fogDensity: 0.35,
    vignette: 0.4,
  };

  const lens: SceneLens = activeScene.lens || {
    focalLength: 35,
    aperture: 2.8,
    depthOfField: true,
  };

  const patchCamera = (patch: Partial<CameraSetup>) => {
    if (!selectedShot) return;
    onUpdateShot(selectedShot.id, {
      cameraSetup: { ...cam, ...patch },
    });
  };

  const patchNotes = (patch: Partial<DecoupageNotes>) => {
    if (!selectedShot) return;
    onUpdateShot(selectedShot.id, {
      decoupageNotes: { ...notes, ...patch },
    });
  };

  const lightingOptions: { id: SceneAtmosphere['lighting']; label: string; color: string }[] = [
    { id: 'neon-cyberpunk', label: t('lightingNeon'), color: '#8b5cf6' },
    { id: 'noir-contrast', label: t('lightingNoir'), color: '#64748b' },
    { id: 'golden-hour', label: t('lightingGolden'), color: '#f59e0b' },
    { id: 'foggy-night', label: t('lightingRain'), color: '#06b6d4' },
    { id: 'daylight-highkey', label: t('lightingDaylight'), color: '#38bdf8' },
  ];

  return (
    <aside className="w-full lg:w-[340px] bg-[#292E36] border-s border-[#353C46] flex flex-col overflow-hidden shrink-0">
      {/* Segmented Inspector Tabs */}
      <div className="p-2 bg-[#23272F] border-b border-[#353C46] flex items-center gap-1 shrink-0">
        <button
          onClick={() => setTab('camera')}
          className={`flex-1 py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'camera'
              ? 'bg-[#4B6B9B] text-white'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1d2b]'
          }`}
        >
          <Camera className="w-3.5 h-3.5 shrink-0" />
          <span>{t('inspectorTabCamera')}</span>
        </button>
        <button
          onClick={() => setTab('notes')}
          className={`flex-1 py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'notes'
              ? 'bg-[#4B6B9B] text-white'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1d2b]'
          }`}
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span>{t('inspectorTabNotes')}</span>
        </button>
        <button
          onClick={() => setTab('scene')}
          className={`flex-1 py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
            tab === 'scene'
              ? 'bg-[#4B6B9B] text-white'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1d2b]'
          }`}
        >
          <Sun className="w-3.5 h-3.5 shrink-0" />
          <span>{t('inspectorTabScene')}</span>
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3.5 text-xs">
        {/* TAB 1: SHOT & CAMERA RIG */}
        {tab === 'camera' && selectedShot && (
          <>
            {/* Shot Title & Color Swatch */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-zinc-400">{t('shotTitleLabel')}</label>
              <input
                type="text"
                value={selectedShot.title}
                onChange={(e) => onUpdateShot(selectedShot.id, { title: e.target.value })}
                className="bg-[#151722] border border-[#262a3d] rounded-md px-2.5 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
              />
            </div>

            {/* Shot Type + Duration */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-zinc-400">{t('framingLabel')}</label>
                <select
                  value={selectedShot.shotType}
                  onChange={(e) =>
                    onUpdateShot(selectedShot.id, { shotType: e.target.value as Shot['shotType'] })
                  }
                  className="bg-[#151722] border border-[#262a3d] rounded-md px-2 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
                >
                  <option value="Wide">{t('shotTypeWide')}</option>
                  <option value="Medium">{t('shotTypeMedium')}</option>
                  <option value="Close-Up">{t('shotTypeCloseUp')}</option>
                  <option value="Extreme Close-Up">{t('shotTypeExtremeCloseUp')}</option>
                  <option value="Over-the-Shoulder">{t('shotTypeOts')}</option>
                  <option value="Crane">{t('shotTypeCrane')}</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-zinc-400">
                  <span>{t('durationFramesLabel')}</span>
                  <span className="font-mono tabular-nums text-cyan-300" dir="ltr">
                    {(selectedShot.duration / Math.max(1, fps)).toFixed(1)}s
                  </span>
                </div>
                <input
                  type="number"
                  min={6}
                  max={600}
                  step={6}
                  value={selectedShot.duration}
                  onChange={(e) =>
                    onUpdateShot(selectedShot.id, {
                      duration: Math.max(6, parseInt(e.target.value, 10) || 24),
                    })
                  }
                  dir="ltr"
                  className="bg-[#151722] border border-[#262a3d] rounded-md px-2 py-1.5 text-zinc-100 font-mono tabular-nums outline-none focus:border-[#89A2CE]"
                />
              </div>
            </div>

            {/* Quick Duration Presets */}
            <div className="flex items-center gap-1" dir="ltr">
              {[24, 36, 48, 72, 96].map((f) => (
                <button
                  key={f}
                  onClick={() => onUpdateShot(selectedShot.id, { duration: f })}
                  className={`flex-1 py-1 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    selectedShot.duration === f
                      ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                      : 'bg-[#141621] border-[#24283a] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {f}f
                </button>
              ))}
            </div>

            {/* Focal Length Optical Picker */}
            <div className="pt-2 border-t border-[#1e2130] flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-400">{t('focalLengthLabel')}</span>
                <span className="font-mono tabular-nums text-cyan-300">{cam.focalLength}mm</span>
              </div>
              <div className="grid grid-cols-6 gap-1" dir="ltr">
                {FOCAL_LENGTHS.map((mm) => (
                  <button
                    key={mm}
                    onClick={() => patchCamera({ focalLength: mm })}
                    className={`py-1 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      cam.focalLength === mm
                        ? 'bg-[#4B6B9B] border-[#89A2CE] text-white font-semibold'
                        : 'bg-[#151722] border-[#25283a] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {mm}
                  </button>
                ))}
              </div>
            </div>

            {/* Aperture f-stop Slider */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-400">{t('apertureLabel')}</span>
                <span className="font-mono tabular-nums text-zinc-200" dir="ltr">
                  f/{cam.aperture.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={1.4}
                max={16}
                step={0.2}
                value={cam.aperture}
                onChange={(e) => patchCamera({ aperture: parseFloat(e.target.value) })}
                className="w-full accent-cyan-500 cursor-pointer"
                dir="ltr"
              />
            </div>

            {/* Camera Motion Type & Framing Rule */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-zinc-400">{t('movementTypeLabel')}</label>
                <select
                  value={cam.movementType}
                  onChange={(e) => {
                    const mt = e.target.value as CameraSetup['movementType'];
                    patchCamera({ movementType: mt });
                  }}
                  className="bg-[#151722] border border-[#262a3d] rounded-md px-2 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
                >
                  <option value="static">{t('moveStatic')}</option>
                  <option value="pan">{t('movePan')}</option>
                  <option value="tilt">{t('moveTilt')}</option>
                  <option value="dolly-in">{t('moveDollyIn')}</option>
                  <option value="dolly-out">{t('moveDollyOut')}</option>
                  <option value="crane-up">{t('moveCraneUp')}</option>
                  <option value="crane-down">{t('moveCraneDown')}</option>
                  <option value="tracking">{t('moveTracking')}</option>
                  <option value="whip-pan">{t('moveWhipPan')}</option>
                  <option value="handheld">{t('moveHandheld')}</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-zinc-400">{t('framingRuleLabel')}</label>
                <select
                  value={cam.framingRule}
                  onChange={(e) =>
                    patchCamera({ framingRule: e.target.value as CameraSetup['framingRule'] })
                  }
                  className="bg-[#151722] border border-[#262a3d] rounded-md px-2 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
                >
                  <option value="rule-of-thirds">{t('ruleThirds')}</option>
                  <option value="center">{t('ruleCenter')}</option>
                  <option value="golden-ratio">{t('ruleGolden')}</option>
                  <option value="dutch-angle">{t('ruleDutch')}</option>
                  <option value="lead-room">{t('ruleLeadRoom')}</option>
                </select>
              </div>
            </div>

            {/* Transition Out & Shot Color Swatch */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-zinc-400">{t('transitionOutLabel')}</label>
                <select
                  value={notes.transition}
                  onChange={(e) =>
                    patchNotes({ transition: e.target.value as DecoupageNotes['transition'] })
                  }
                  className="bg-[#151722] border border-[#262a3d] rounded-md px-2 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
                >
                  <option value="cut">{t('transCut')}</option>
                  <option value="whip-pan">{t('transWhipPan')}</option>
                  <option value="dissolve">{t('transDissolve')}</option>
                  <option value="match-cut">{t('transMatchCut')}</option>
                  <option value="fade-to-black">{t('transFadeBlack')}</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] font-medium text-zinc-400">{t('thumbColorLabel')}</label>
                <div className="flex items-center gap-1.5 pt-1">
                  {SHOT_COLORS.map((c) => (
                    <button
                      key={c}
                      onClick={() => onUpdateShot(selectedShot.id, { thumbnailColor: c })}
                      style={{ backgroundColor: c }}
                      className={`w-5 h-5 rounded border transition-transform ${
                        selectedShot.thumbnailColor === c
                          ? 'border-white scale-110'
                          : 'border-white/20 hover:scale-105'
                      }`}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Camera Move Description */}
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('cameraMovementLabel')}</label>
              <input
                type="text"
                value={selectedShot.cameraMove}
                onChange={(e) => onUpdateShot(selectedShot.id, { cameraMove: e.target.value })}
                placeholder={t('cameraMovementPlaceholder')}
                className="bg-[#151722] border border-[#262a3d] rounded-md px-2.5 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
              />
            </div>

            {/* Bake Camera Motion Action */}
            <button
              onClick={() => onBakeCameraMove(selectedShot, shotStartFrame)}
              className="mt-1 py-2 px-3 rounded-md bg-[#4B6B9B]/25 hover:bg-[#4B6B9B]/40 border border-cyan-500/50 text-cyan-100 font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Clapperboard className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span className="truncate">{t('bakeCameraBtn')}</span>
            </button>
          </>
        )}

        {/* TAB 2: DECOUPAGE & AUDIO NOTES */}
        {tab === 'notes' && selectedShot && (
          <>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">
                {t('actionChoreographyLabel')}
              </label>
              <textarea
                rows={3}
                value={selectedShot.action}
                onChange={(e) => onUpdateShot(selectedShot.id, { action: e.target.value })}
                placeholder={t('actionPlaceholder')}
                className="bg-[#151722] border border-[#262a3d] rounded-md p-2 text-zinc-100 leading-relaxed outline-none focus:border-[#89A2CE]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('dialogueLineLabel')}</label>
              <textarea
                rows={2}
                value={selectedShot.dialogue || ''}
                onChange={(e) => onUpdateShot(selectedShot.id, { dialogue: e.target.value })}
                placeholder={t('dialoguePlaceholder')}
                className="bg-[#151722] border border-[#262a3d] rounded-md p-2 text-amber-100 leading-relaxed outline-none focus:border-[#89A2CE]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">
                {t('characterBlockingLabel')}
              </label>
              <textarea
                rows={2}
                value={notes.characterBlocking}
                onChange={(e) => patchNotes({ characterBlocking: e.target.value })}
                className="bg-[#151722] border border-[#262a3d] rounded-md p-2 text-zinc-100 leading-relaxed outline-none focus:border-[#89A2CE]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('visualIntentLabel')}</label>
              <textarea
                rows={2}
                value={notes.visualIntent}
                onChange={(e) => patchNotes({ visualIntent: e.target.value })}
                className="bg-[#151722] border border-[#262a3d] rounded-md p-2 text-zinc-100 leading-relaxed outline-none focus:border-[#89A2CE]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('lightingSchemeLabel')}</label>
              <input
                type="text"
                value={notes.lightingScheme}
                onChange={(e) => patchNotes({ lightingScheme: e.target.value })}
                className="bg-[#151722] border border-[#262a3d] rounded-md px-2.5 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('soundCueLabel')}</label>
              <input
                type="text"
                value={notes.soundCue}
                onChange={(e) => patchNotes({ soundCue: e.target.value })}
                className="bg-[#151722] border border-[#262a3d] rounded-md px-2.5 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('charactersInShotLabel')}</label>
              <input
                type="text"
                value={selectedShot.characters.join(', ')}
                onChange={(e) =>
                  onUpdateShot(selectedShot.id, {
                    characters: e.target.value
                      .split(',')
                      .map((c) => c.trim())
                      .filter(Boolean),
                  })
                }
                className="bg-[#151722] border border-[#262a3d] rounded-md px-2.5 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
              />
            </div>
          </>
        )}

        {/* TAB 3: SCENE LOOK, LIGHTING & LENS */}
        {tab === 'scene' && (
          <>
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">{t('sceneNameLabel')}</label>
              <input
                type="text"
                value={activeScene.name}
                onChange={(e) => onUpdateScene(activeScene.id, { name: e.target.value })}
                className="bg-[#151722] border border-[#262a3d] rounded-md px-2.5 py-1.5 text-zinc-100 outline-none focus:border-[#89A2CE]"
              />
            </div>

            {/* Atmospheric Lighting Mood */}
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-zinc-400">
                {t('atmosphericLightingTitle')}
              </label>
              <div className="grid grid-cols-1 gap-1.5">
                {lightingOptions.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() =>
                      onUpdateScene(activeScene.id, {
                        atmosphere: {
                          ...atmosphere,
                          lighting: opt.id,
                          ambientColor: opt.color,
                        },
                      })
                    }
                    className={`px-2.5 py-1.5 rounded-md border text-start flex items-center justify-between transition-colors ${
                      atmosphere.lighting === opt.id
                        ? 'bg-[#4B6B9B]/25 border-[#89A2CE] text-white'
                        : 'bg-[#151722] border-[#252839] text-zinc-300 hover:bg-[#303640]'
                    }`}
                  >
                    <span className="text-[11px] font-medium">{opt.label}</span>
                    <span
                      style={{ backgroundColor: opt.color }}
                      className="w-3.5 h-3.5 rounded border border-white/25 shrink-0"
                    />
                  </button>
                ))}
              </div>
            </div>

            {/* Fog, Vignette & Ambient Color */}
            <div className="pt-2 border-t border-[#1e2130] flex flex-col gap-2.5">
              <div>
                <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                  <span>{t('volumetricFogLabel')}</span>
                  <span className="font-mono tabular-nums text-zinc-200" dir="ltr">
                    {Math.round(atmosphere.fogDensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={atmosphere.fogDensity}
                  onChange={(e) =>
                    onUpdateScene(activeScene.id, {
                      atmosphere: { ...atmosphere, fogDensity: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-cyan-500 cursor-pointer"
                  dir="ltr"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                  <span>{t('cinematicVignetteLabel')}</span>
                  <span className="font-mono tabular-nums text-zinc-200" dir="ltr">
                    {Math.round(atmosphere.vignette * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={atmosphere.vignette}
                  onChange={(e) =>
                    onUpdateScene(activeScene.id, {
                      atmosphere: { ...atmosphere, vignette: parseFloat(e.target.value) },
                    })
                  }
                  className="w-full accent-[#4B6B9B] cursor-pointer"
                  dir="ltr"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-400">{t('ambientTintLabel')}</span>
                <div className="flex items-center gap-2" dir="ltr">
                  <span className="font-mono text-[11px] text-zinc-300">{atmosphere.ambientColor}</span>
                  <input
                    type="color"
                    value={atmosphere.ambientColor}
                    onChange={(e) =>
                      onUpdateScene(activeScene.id, {
                        atmosphere: { ...atmosphere, ambientColor: e.target.value },
                      })
                    }
                    className="w-8 h-6 rounded border border-[#2b2e40] bg-transparent cursor-pointer"
                  />
                </div>
              </div>
            </div>

            {/* Master Lens & DOF */}
            <div className="pt-2 border-t border-[#1e2130] flex flex-col gap-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-zinc-400">{t('masterLensTitle')}</span>
                <span className="font-mono tabular-nums text-[#89A2CE]" dir="ltr">
                  {lens.focalLength}mm · f/{lens.aperture.toFixed(1)}
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1" dir="ltr">
                {FOCAL_LENGTHS.map((fl) => (
                  <button
                    key={fl}
                    onClick={() =>
                      onUpdateScene(activeScene.id, { lens: { ...lens, focalLength: fl } })
                    }
                    className={`py-1.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                      lens.focalLength === fl
                        ? 'bg-[#4B6B9B] border-[#89A2CE] text-white font-semibold'
                        : 'bg-[#151722] border-[#252839] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {fl}
                  </button>
                ))}
              </div>

              <input
                type="range"
                min={1.2}
                max={16}
                step={0.2}
                value={lens.aperture}
                onChange={(e) =>
                  onUpdateScene(activeScene.id, {
                    lens: { ...lens, aperture: parseFloat(e.target.value) },
                  })
                }
                className="w-full accent-[#4B6B9B] cursor-pointer"
                dir="ltr"
              />

              <button
                onClick={() =>
                  onUpdateScene(activeScene.id, {
                    lens: { ...lens, depthOfField: !lens.depthOfField },
                  })
                }
                className={`py-1.5 px-2.5 rounded-md border text-[11px] flex items-center justify-between transition-colors ${
                  lens.depthOfField
                    ? 'bg-[#4B6B9B]/20 border-[#89A2CE]/55 text-[#D5DAE2]'
                    : 'bg-[#151722] border-[#252839] text-zinc-400'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Focus className="w-3.5 h-3.5" />
                  <span>{t('depthOfFieldToggle')}</span>
                </span>
                <span className="font-mono text-[10px]">
                  {lens.depthOfField ? 'ON' : 'OFF'}
                </span>
              </button>

              {onOpenSmartLens && (
                <button
                  onClick={onOpenSmartLens}
                  className="py-1.5 px-2.5 rounded-md bg-[#4B6B9B]/18 hover:bg-[#4B6B9B]/32 border border-[#89A2CE]/45 text-[#E4E8EE] text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Aperture className="w-3.5 h-3.5 text-[#89A2CE]" />
                  <span>{t('openSmartLensBtn')}</span>
                </button>
              )}
            </div>

            {/* Director Notes */}
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-zinc-400">
                {t('directorNotesLabel')}
              </label>
              <textarea
                rows={3}
                value={activeScene.directorialNotes || ''}
                onChange={(e) =>
                  onUpdateScene(activeScene.id, { directorialNotes: e.target.value })
                }
                className="bg-[#151722] border border-[#262a3d] rounded-md p-2 text-zinc-100 leading-relaxed outline-none focus:border-[#89A2CE]"
              />
            </div>

            <button
              onClick={onOpenDirectorConsole}
              className="py-2 px-3 rounded-md bg-[#171925] hover:bg-[#1f2233] border border-[#2a2e42] text-zinc-200 font-medium flex items-center justify-center gap-1.5 transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-[#89A2CE]" />
              <span>{t('openAdvancedConsoleBtn')}</span>
            </button>
          </>
        )}

        {(tab === 'camera' || tab === 'notes') && !selectedShot && (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4 text-zinc-500 gap-2">
            <Film className="w-6 h-6 text-zinc-600" />
            <p className="text-xs font-medium text-zinc-400">{t('noShotsTitle')}</p>
            <p className="text-[11px]">{t('noShotsDesc')}</p>
          </div>
        )}
      </div>
    </aside>
  );
};
