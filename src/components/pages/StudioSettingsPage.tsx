import React, { useState } from 'react';
import { Settings, Keyboard, Languages, ArrowRight, ArrowLeft, Sliders, RotateCcw } from 'lucide-react';
import { Project, WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import {
  EasingPersonality,
  MotionCategory,
  ReducedMotionMode,
  useMotionSystem,
} from '../../motion/MotionSystemContext';

interface StudioSettingsPageProps {
  project: Project;
  onUpdateProjectSpecs: (
    updates: Partial<Pick<Project, 'fps' | 'totalFrames' | 'width' | 'height' | 'loop' | 'snapping'>>
  ) => void;
  onNavigate?: (page: WorkspacePreset) => void;
}

export const StudioSettingsPage: React.FC<StudioSettingsPageProps> = ({
  project,
  onUpdateProjectSpecs,
  onNavigate,
}) => {
  const { lang, dir, setLang, t } = useI18n();
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;
  const [activeTab, setActiveTab] = useState<'general' | 'motion' | 'shortcuts'>('general');
  const [savedToast, setSavedToast] = useState(false);
  const {
    config: motionConfig,
    systemPrefersReduced,
    effectiveReducedMotion,
    updateConfig: updateMotionConfig,
    toggleCategory: toggleMotionCategory,
    resetToDefaults: resetMotionDefaults,
  } = useMotionSystem();

  const updateField = (
    updates: Partial<Pick<Project, 'fps' | 'totalFrames' | 'width' | 'height' | 'loop' | 'snapping'>>
  ) => {
    onUpdateProjectSpecs(updates);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const shortcuts = [
    {
      category: t('kbCatGeneral'),
      items: [
        { key: 'Space', desc: t('kbSpace') },
        { key: 'Ctrl / ⌘ + Z', desc: t('kbUndo') },
        { key: 'Ctrl / ⌘ + Shift + Z', desc: t('kbRedo') },
        { key: 'Ctrl / ⌘ + S', desc: t('kbSave') },
        { key: 'Ctrl / ⌘ + K', desc: t('kbCmdK') },
        { key: 'Ctrl / ⌘ + E', desc: t('kbExport') },
      ],
    },
    {
      category: t('kbCatTools'),
      items: [
        { key: 'V', desc: t('kbSelect') },
        { key: 'W', desc: t('kbMove') },
        { key: 'R', desc: t('kbRotate') },
        { key: 'S', desc: t('kbScale') },
        { key: 'Y', desc: t('kbAnchor') },
        { key: 'P', desc: t('kbPen') },
        { key: 'B', desc: t('kbBrush') },
        { key: 'U', desc: t('kbShape') },
        { key: 'T', desc: t('kbText') },
        { key: 'M', desc: t('kbMask') },
        { key: 'K', desc: t('kbBone') },
        { key: 'H', desc: t('kbHand') },
        { key: 'Z', desc: t('kbZoom') },
      ],
    },
    {
      category: t('kbCatTimeline'),
      items: [
        { key: 'Left Arrow', desc: t('kbPrevFrame') },
        { key: 'Right Arrow', desc: t('kbNextFrame') },
        { key: 'J', desc: t('kbPrevKf') },
        { key: 'K', desc: t('kbNextKf') },
        { key: 'Shift + F3', desc: t('kbGraphEditor') },
        { key: 'Ctrl + D', desc: t('kbDupLayer') },
      ],
    },
  ];

  return (
    <div className="flex-1 bg-[#090a0f] overflow-y-auto text-zinc-200 select-none">
      <div className="max-w-5xl mx-auto px-6 py-7 flex flex-col gap-6">
        {/* Header + Segmented Tabs */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1f2230] pb-5">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <Settings className="w-5 h-5 text-violet-400" />
              <span>{t('pageSettingsTitle')}</span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1">{t('pageSettingsDesc')}</p>
          </div>

          <div className="flex items-center gap-3">
            {savedToast && (
              <span className="text-xs text-emerald-400 font-medium">{t('applySettingsFeedback')}</span>
            )}
            <div className="flex items-center bg-[#0f1118] p-1 rounded-lg border border-[#1f2230]">
              <button
                onClick={() => setActiveTab('general')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'general'
                    ? 'bg-violet-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {t('settingsTabGeneral')}
              </button>
              <button
                onClick={() => setActiveTab('motion')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'motion'
                    ? 'bg-violet-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>{t('settingsTabMotion')}</span>
              </button>
              <button
                onClick={() => setActiveTab('shortcuts')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'shortcuts'
                    ? 'bg-violet-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5" />
                <span>{t('settingsTabShortcuts')}</span>
              </button>
            </div>
          </div>
        </div>

        {/* TAB 1: General Composition, Playback & Interface Preferences */}
        {activeTab === 'general' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-4">
              <h2 className="text-sm font-semibold text-white">{t('generalPrefsTitle')}</h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">
                    {t('canvasSizeLabel')} (W × H)
                  </label>
                  <div className="flex items-center gap-1.5" dir="ltr">
                    <input
                      type="number"
                      min="320"
                      max="3840"
                      value={project.width}
                      onChange={(e) =>
                        updateField({ width: Math.max(320, Number(e.target.value) || 960) })
                      }
                      className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2 py-1.5 text-xs font-mono-numbers text-zinc-100 outline-none focus:border-violet-500"
                    />
                    <span className="text-zinc-500">×</span>
                    <input
                      type="number"
                      min="240"
                      max="2160"
                      value={project.height}
                      onChange={(e) =>
                        updateField({ height: Math.max(240, Number(e.target.value) || 540) })
                      }
                      className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2 py-1.5 text-xs font-mono-numbers text-zinc-100 outline-none focus:border-violet-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">
                    {t('totalFramesSettingLabel')}
                  </label>
                  <input
                    type="number"
                    min="24"
                    max="3600"
                    value={project.totalFrames}
                    onChange={(e) =>
                      updateField({ totalFrames: Math.max(24, Number(e.target.value) || 180) })
                    }
                    className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2.5 py-1.5 text-xs font-mono-numbers text-zinc-100 outline-none focus:border-violet-500"
                    dir="ltr"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-2 border-t border-[#1f2230]">
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="text-zinc-300">{t('loopPlaybackToggle')}</span>
                  <input
                    type="checkbox"
                    checked={project.loop}
                    onChange={(e) => updateField({ loop: e.target.checked })}
                    className="accent-violet-600 w-4 h-4 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="text-zinc-300">{t('snappingToggle')}</span>
                  <input
                    type="checkbox"
                    checked={project.snapping}
                    onChange={(e) => updateField({ snapping: e.target.checked })}
                    className="accent-violet-600 w-4 h-4 cursor-pointer"
                  />
                </label>
              </div>
            </section>

            {/* Right Column: Language + Link to Delivery Profiles */}
            <div className="flex flex-col gap-5">
              <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Languages className="w-4 h-4 text-cyan-400" />
                  <span>{t('languagePrefTitle')}</span>
                </h2>
                <div className="grid grid-cols-2 gap-2 bg-[#090a0f] p-1 rounded-lg border border-[#1f2230]">
                  <button
                    onClick={() => setLang('fa')}
                    className={`py-2 rounded-md text-xs font-semibold transition-colors ${
                      lang === 'fa' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    فارسی (RTL)
                  </button>
                  <button
                    onClick={() => setLang('en')}
                    className={`py-2 rounded-md text-xs font-semibold transition-colors ${
                      lang === 'en' ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    English (LTR)
                  </button>
                </div>
              </section>

              <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">{t('activeProfileLabel')}</h2>
                  <span className="font-mono-numbers text-xs text-violet-300 font-semibold" dir="ltr">
                    {project.settings?.resolution || '1080p'} · {project.fps} FPS
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {t('settingsOutputProfileHint')}
                </p>
                {onNavigate && (
                  <button
                    onClick={() => onNavigate('render')}
                    className="self-start px-3.5 py-2 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center gap-2 transition-colors"
                  >
                    <span>{t('settingsOpenRenderProfiles')}</span>
                    <ArrowIcon className="w-3.5 h-3.5 text-violet-400" />
                  </button>
                )}
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: Global Motion Governance & Physics */}
        {activeTab === 'motion' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-white">{t('motionGovTitle')}</h2>
                  <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">{t('motionGovSub')}</p>
                </div>
                <button
                  onClick={() => {
                    resetMotionDefaults();
                    setSavedToast(true);
                    setTimeout(() => setSavedToast(false), 1800);
                  }}
                  className="px-2.5 py-1 rounded-md bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-[11px] text-zinc-300 flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('motionResetDefaultsBtn')}</span>
                </button>
              </div>

              <label className="p-3 rounded-lg bg-[#090a0f] border border-[#1f2230] flex items-center justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-zinc-100">{t('motionGlobalEnabledLabel')}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{t('motionGlobalEnabledDesc')}</div>
                </div>
                <input
                  type="checkbox"
                  checked={motionConfig.enabled}
                  onChange={(e) => updateMotionConfig({ enabled: e.target.checked })}
                  className="accent-violet-600 w-4 h-4 shrink-0 cursor-pointer"
                />
              </label>

              {/* Speed Multiplier & Intensity */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-zinc-400">{t('motionSpeedLabel')}</span>
                    <span className="font-mono-numbers text-violet-300 font-semibold" dir="ltr">
                      {motionConfig.speedMultiplier.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="1.8"
                    step="0.05"
                    value={motionConfig.speedMultiplier}
                    onChange={(e) => updateMotionConfig({ speedMultiplier: Number(e.target.value) })}
                    className="w-full accent-violet-600 cursor-pointer"
                    dir="ltr"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-zinc-400">{t('motionIntensityLabel')}</span>
                    <span className="font-mono-numbers text-cyan-300 font-semibold" dir="ltr">
                      {Math.round(motionConfig.intensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.25"
                    max="1.5"
                    step="0.05"
                    value={motionConfig.intensity}
                    onChange={(e) => updateMotionConfig({ intensity: Number(e.target.value) })}
                    className="w-full accent-violet-600 cursor-pointer"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* Easing Personality */}
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1.5">
                  {t('motionPersonalityLabel')}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'editorial', label: t('motionEaseEditorial') },
                      { id: 'snappy', label: t('motionEaseSnappy') },
                      { id: 'cinematic', label: t('motionEaseCinematic') },
                    ] as { id: EasingPersonality; label: string }[]
                  ).map((item) => (
                    <button
                      key={item.id}
                      onClick={() => updateMotionConfig({ personality: item.id })}
                      className={`py-2 px-2 rounded-lg border text-[11px] font-medium transition-colors ${
                        motionConfig.personality === item.id
                          ? 'bg-violet-600/20 border-violet-500/70 text-white'
                          : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Motion Blur + Parallax */}
              <div className="flex flex-col gap-2.5 pt-2 border-t border-[#1f2230]">
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="text-zinc-200">{t('motionBlurToggle')}</span>
                  <input
                    type="checkbox"
                    checked={motionConfig.motionBlurEnabled}
                    onChange={(e) => updateMotionConfig({ motionBlurEnabled: e.target.checked })}
                    className="accent-violet-600 w-4 h-4 cursor-pointer"
                  />
                </label>
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="text-zinc-200">{t('motionParallaxToggle')}</span>
                  <input
                    type="checkbox"
                    checked={motionConfig.parallaxEnabled}
                    onChange={(e) => updateMotionConfig({ parallaxEnabled: e.target.checked })}
                    className="accent-violet-600 w-4 h-4 cursor-pointer"
                  />
                </label>
                {motionConfig.parallaxEnabled && (
                  <div className="pt-1">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span className="text-zinc-400">{t('motionParallaxStrengthLabel')}</span>
                      <span className="font-mono-numbers text-zinc-200" dir="ltr">
                        {Math.round(motionConfig.parallaxStrength * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1.5"
                      step="0.05"
                      value={motionConfig.parallaxStrength}
                      onChange={(e) => updateMotionConfig({ parallaxStrength: Number(e.target.value) })}
                      className="w-full accent-violet-600 cursor-pointer"
                      dir="ltr"
                    />
                  </div>
                )}
              </div>
            </section>

            {/* Right Column: Accessibility & Per-Module Switches */}
            <div className="flex flex-col gap-5">
              <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-white">{t('motionReducedModeLabel')}</h2>
                  <span className="text-[11px] font-mono text-zinc-400" dir="ltr">
                    {effectiveReducedMotion ? 'reduced: ON' : 'reduced: OFF'}
                    {systemPrefersReduced ? ' (OS)' : ''}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 bg-[#090a0f] p-1 rounded-lg border border-[#1f2230]">
                  {(
                    [
                      { id: 'system', label: t('motionReducedSystem') },
                      { id: 'always', label: t('motionReducedAlways') },
                      { id: 'never', label: t('motionReducedNever') },
                    ] as { id: ReducedMotionMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      onClick={() => updateMotionConfig({ reducedMotionMode: mode.id })}
                      className={`py-1.5 px-2 rounded-md text-[11px] font-medium transition-colors ${
                        motionConfig.reducedMotionMode === mode.id
                          ? 'bg-violet-600 text-white font-semibold'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3">
                <h2 className="text-sm font-semibold text-white">{t('motionCategoriesTitle')}</h2>
                <div className="divide-y divide-[#1f2230]">
                  {(
                    [
                      { id: 'pageTransitions', label: t('motionCatPageTransitions') },
                      { id: 'microInteractions', label: t('motionCatMicroInteractions') },
                      { id: 'modalsAndOverlays', label: t('motionCatModals') },
                      { id: 'canvasMotionBlur', label: t('motionCatBlur') },
                      { id: 'parallaxDepth', label: t('motionCatParallax') },
                      { id: 'aiComposer', label: t('motionCatAiComposer') },
                    ] as { id: MotionCategory; label: string }[]
                  ).map((cat) => (
                    <label
                      key={cat.id}
                      className="py-2.5 flex items-center justify-between text-xs cursor-pointer"
                    >
                      <span className="text-zinc-300">{cat.label}</span>
                      <input
                        type="checkbox"
                        checked={motionConfig.categories[cat.id]}
                        onChange={(e) => toggleMotionCategory(cat.id, e.target.checked)}
                        className="accent-violet-600 w-4 h-4 cursor-pointer"
                      />
                    </label>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: Keyboard Shortcuts Reference */}
        {activeTab === 'shortcuts' && (
          <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {shortcuts.map((group) => (
                <div key={group.category} className="flex flex-col gap-2">
                  <h3 className="text-[11px] font-semibold text-zinc-400 border-b border-[#1f2230] pb-1.5">
                    {group.category}
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    {group.items.map((item) => (
                      <div
                        key={item.key}
                        className="py-1.5 px-2.5 bg-[#090a0f] border border-[#1f2230] rounded-md flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-zinc-300 truncate">{item.desc}</span>
                        <kbd
                          dir="ltr"
                          className="text-violet-300 font-mono text-[10px] font-semibold shrink-0"
                        >
                          {item.key}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
