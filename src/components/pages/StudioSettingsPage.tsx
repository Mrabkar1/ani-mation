import React, { useEffect, useState } from 'react';
import { Settings, Keyboard, Server, RefreshCw, Languages, Clapperboard } from 'lucide-react';
import { FrameRatePreset, Project, ResolutionPresetId } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import {
  COMBO_QUALITY_PRESETS,
  FRAME_RATE_OPTIONS,
  RESOLUTION_PRESETS,
  USE_CASE_PROFILES,
} from '../../data/videoProfiles';

interface StudioSettingsPageProps {
  project: Project;
  onUpdateProjectSpecs: (updates: Partial<Pick<Project, 'fps' | 'totalFrames' | 'width' | 'height' | 'loop' | 'snapping'>>) => void;
  onUpdateOutputProfile?: (resolution: ResolutionPresetId, fps: FrameRatePreset) => void;
}

interface HealthResponse {
  status?: string;
  service?: string;
  version?: string;
  database?: string;
  ai?: { configured?: boolean; provider?: string; model?: string | null };
}

export const StudioSettingsPage: React.FC<StudioSettingsPageProps> = ({
  project,
  onUpdateProjectSpecs,
  onUpdateOutputProfile,
}) => {
  const { lang, setLang, t } = useI18n();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const checkHealth = async () => {
    setIsChecking(true);
    setHealthError(false);
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      setHealth(data);
    } catch {
      setHealth(null);
      setHealthError(true);
    } finally {
      setIsChecking(false);
    }
  };

  useEffect(() => {
    checkHealth();
  }, []);

  const updateField = (updates: Partial<Pick<Project, 'fps' | 'totalFrames' | 'width' | 'height' | 'loop' | 'snapping'>>) => {
    onUpdateProjectSpecs(updates);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const applyProfile = (res: ResolutionPresetId, fpsVal: FrameRatePreset) => {
    onUpdateOutputProfile?.(res, fpsVal);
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
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#1f2230] pb-5">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <Settings className="w-5 h-5 text-violet-400" />
              <span>{t('pageSettingsTitle')}</span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1">{t('pageSettingsDesc')}</p>
          </div>
          {savedToast && (
            <span className="text-xs text-emerald-400 font-medium">{t('applySettingsFeedback')}</span>
          )}
        </div>

        {/* Settings Cards Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* General Composition & Playback */}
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
                    onChange={(e) => updateField({ width: Math.max(320, Number(e.target.value) || 960) })}
                    className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2 py-1.5 text-xs font-mono-numbers text-zinc-100 outline-none focus:border-violet-500"
                  />
                  <span className="text-zinc-500">×</span>
                  <input
                    type="number"
                    min="240"
                    max="2160"
                    value={project.height}
                    onChange={(e) => updateField({ height: Math.max(240, Number(e.target.value) || 540) })}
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
                  onChange={(e) => updateField({ totalFrames: Math.max(24, Number(e.target.value) || 180) })}
                  className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2.5 py-1.5 text-xs font-mono-numbers text-zinc-100 outline-none focus:border-violet-500"
                  dir="ltr"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] text-zinc-400">{t('outputResolutionLabel')}</label>
                <span className="text-[10px] font-mono-numbers text-zinc-500" dir="ltr">
                  {project.settings?.width || 1920} × {project.settings?.height || 1080}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1.5" dir="ltr">
                {RESOLUTION_PRESETS.slice(0, 6).map((res) => (
                  <button
                    key={res.id}
                    onClick={() => applyProfile(res.id, (project.fps as FrameRatePreset) || 24)}
                    className={`py-1.5 px-2 rounded-md border font-mono-numbers text-xs font-semibold transition-colors ${
                      project.settings?.resolution === res.id
                        ? 'bg-violet-600 border-violet-500 text-white'
                        : 'bg-[#090a0f] border-[#1f2230] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {res.id}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] text-zinc-400">{t('framerateFps')}</label>
                <span className="text-[10px] font-mono-numbers text-zinc-500" dir="ltr">
                  24–120 FPS
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 bg-[#090a0f] p-1 rounded-lg border border-[#1f2230]" dir="ltr">
                {FRAME_RATE_OPTIONS.map((rate) => (
                  <button
                    key={rate.value}
                    onClick={() =>
                      applyProfile(project.settings?.resolution || '1080p', rate.value)
                    }
                    className={`py-1.5 rounded-md font-mono-numbers text-xs font-semibold transition-colors ${
                      project.fps === rate.value
                        ? 'bg-violet-600 text-white'
                        : 'text-zinc-400 hover:text-white hover:bg-[#161925]'
                    }`}
                  >
                    {rate.value}
                  </button>
                ))}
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

          {/* Language & Backend Diagnostics */}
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
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Server className="w-4 h-4 text-emerald-400" />
                  <span>{t('serverHealthTitle')}</span>
                </h2>
                <button
                  onClick={checkHealth}
                  disabled={isChecking}
                  className="px-2.5 py-1 rounded-md bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-[11px] text-zinc-300 flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <RefreshCw className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`} />
                  <span>{t('checkHealthBtn')}</span>
                </button>
              </div>

              <div className="divide-y divide-[#1f2230] text-xs">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-zinc-400">API</span>
                  <span className={healthError ? 'text-rose-400 font-medium' : 'text-emerald-400 font-medium'}>
                    {healthError ? t('healthUnavailable') : health?.status === 'ok' ? t('healthConnected') : '—'}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-zinc-400">{t('storageModeLabel')}</span>
                  <span className="font-mono text-zinc-200">{health?.database || '—'}</span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-zinc-400">{t('aiProviderLabel')}</span>
                  <span className="font-mono text-zinc-200">
                    {health?.ai?.configured ? `${health.ai.provider}:${health.ai.model}` : health?.ai?.provider || 'rule-based'}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Use-Case Profiles & Quality Presets Matrix */}
        <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Clapperboard className="w-4 h-4 text-cyan-400" />
                <span>{t('useCaseProfilesHeading')}</span>
              </h2>
              <p className="text-[11px] text-zinc-400 mt-0.5">{t('applyProfileHint')}</p>
            </div>
            <span className="text-xs font-mono-numbers text-violet-300" dir="ltr">
              {project.settings?.resolution || '1080p'} · {project.fps} FPS
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {USE_CASE_PROFILES.map((uc) => {
              const active = uc.variants
                ? uc.variants.some(
                    (v) => v.resolution === project.settings?.resolution && v.fps === project.fps
                  )
                : project.settings?.resolution === uc.resolution && project.fps === uc.fps;
              return (
                <button
                  key={uc.id}
                  onClick={() => applyProfile(uc.resolution, uc.fps)}
                  className={`p-3 rounded-lg border text-start transition-colors flex flex-col gap-1 ${
                    active
                      ? 'bg-violet-600/20 border-violet-500/70 text-white'
                      : 'bg-[#090a0f] border-[#1f2230] text-zinc-300 hover:bg-[#141722]'
                  }`}
                >
                  <span className="text-xs font-semibold text-white">
                    {lang === 'fa' ? uc.titleFa : uc.titleEn}
                  </span>
                  <span className="text-[11px] text-zinc-400 font-mono-numbers" dir="ltr">
                    {lang === 'fa' ? uc.specLabelFa : uc.specLabelEn}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 pt-2 border-t border-[#1f2230]">
            {COMBO_QUALITY_PRESETS.map((combo) => {
              const active =
                project.settings?.resolution === combo.resolution && project.fps === combo.fps;
              return (
                <button
                  key={combo.id}
                  onClick={() => applyProfile(combo.resolution, combo.fps)}
                  className={`p-2 rounded-lg border text-start transition-colors flex flex-col gap-0.5 ${
                    active
                      ? 'bg-cyan-500/15 border-cyan-500/60 text-white'
                      : 'bg-[#090a0f] border-[#1f2230] text-zinc-300 hover:bg-[#141722]'
                  }`}
                >
                  <span className="text-[11px] font-bold font-mono-numbers text-white" dir="ltr">
                    {combo.title}
                  </span>
                  <span className="text-[10px] text-zinc-400 leading-snug">
                    {lang === 'fa' ? combo.descFa : combo.descEn}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Keyboard Shortcuts Reference */}
        <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-violet-400" />
            <span>{t('shortcutsModalTitle')}</span>
          </h2>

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
      </div>
    </div>
  );
};
