import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  Server,
  RefreshCw,
  Clock,
  Layers,
  Film,
  ArrowRight,
  ArrowLeft,
  Activity,
  Download,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { Project, Scene, WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { useMotionSystem, useMotionTelemetry } from '../../motion/MotionSystemContext';
import { QaAuditReport, runAnimationAcceptanceQa } from '../../motion/acceptanceQa';

interface StudioReportsPageProps {
  project: Project;
  activeScene: Scene;
  onSelectScene: (sceneId: string) => void;
  onSyncTimelineToShots: () => number;
  onNavigate: (page: WorkspacePreset) => void;
}

interface HealthResponse {
  status?: string;
  service?: string;
  version?: string;
  database?: string;
  ai?: { configured?: boolean; provider?: string; model?: string | null };
}

function countSceneKeyframes(scene: Scene): number {
  return scene.layers.reduce((acc, layer) => {
    const keys = Object.values(layer.keyframes).reduce(
      (sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0),
      0
    );
    return acc + keys;
  }, 0);
}

export const StudioReportsPage: React.FC<StudioReportsPageProps> = ({
  project,
  activeScene,
  onSelectScene,
  onSyncTimelineToShots,
  onNavigate,
}) => {
  const { lang, dir, t } = useI18n();
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  const [activeTab, setActiveTab] = useState<'analytics' | 'qa'>('analytics');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);
  const [isChecking, setIsChecking] = useState(false);

  const { config: motionConfig, effectiveReducedMotion, disableCategory } = useMotionSystem();
  const telemetry = useMotionTelemetry(activeTab === 'qa');
  const [qaReport, setQaReport] = useState<QaAuditReport | null>(null);
  const [isRunningQa, setIsRunningQa] = useState(false);

  const handleRunQaAudit = async () => {
    setIsRunningQa(true);
    try {
      const report = await runAnimationAcceptanceQa({
        config: motionConfig,
        effectiveReducedMotion,
        targetFps: project.fps,
        stressTest: true,
      });
      setQaReport(report);
    } finally {
      setIsRunningQa(false);
    }
  };

  const handleDownloadQaReport = () => {
    if (!qaReport) return;
    const blob = new Blob([JSON.stringify(qaReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kinetix_animation_qa_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const checkHealth = async () => {
    setIsChecking(true);
    setHealthError(false);
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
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

  const totalShots = project.scenes.reduce((s, sc) => s + sc.shots.length, 0);
  const totalLayersAll = project.scenes.reduce((s, sc) => s + sc.layers.length, 0);
  const totalKeyframesAll = project.scenes.reduce((s, sc) => s + countSceneKeyframes(sc), 0);

  const activeSceneShotFrames = activeScene.shots.reduce((s, sh) => s + sh.duration, 0);
  const activeKeyframes = countSceneKeyframes(activeScene);
  const avgKeyframesPerLayer = activeScene.layers.length
    ? (activeKeyframes / activeScene.layers.length).toFixed(1)
    : '0.0';
  const timelineInSync = Math.abs(activeSceneShotFrames - project.totalFrames) <= 12;

  const layerMixMap = activeScene.layers.reduce<Record<string, number>>((acc, layer) => {
    acc[layer.type] = (acc[layer.type] || 0) + 1;
    return acc;
  }, {});
  const layerMixEntries = Object.entries(layerMixMap).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex-1 bg-[#090a0f] overflow-y-auto text-zinc-200 select-none">
      <div className="max-w-6xl mx-auto px-6 py-7 flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1f2230] pb-5">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-cyan-400 shrink-0" />
              <span>{t('pageReportsTitle')}</span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1 max-w-2xl">{t('pageReportsDesc')}</p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="flex items-center bg-[#0f1118] p-1 rounded-lg border border-[#1f2230]">
              <button
                onClick={() => setActiveTab('analytics')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  activeTab === 'analytics'
                    ? 'bg-violet-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {t('reportsTabAnalytics')}
              </button>
              <button
                onClick={() => setActiveTab('qa')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  activeTab === 'qa'
                    ? 'bg-violet-600 text-white font-semibold'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{t('reportsTabQa')}</span>
              </button>
            </div>

            <button
              onClick={() => onNavigate('render')}
              className="px-3.5 py-2 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <span>{t('wsRender')}</span>
              <ArrowIcon className="w-3.5 h-3.5 text-violet-400" />
            </button>
          </div>
        </div>

        {activeTab === 'qa' ? (
          <div className="flex flex-col gap-6">
            {/* Live Telemetry + Run Acceptance Benchmark */}
            <div className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>{t('qaLiveTelemetryTitle')}</span>
                </h2>
                <div className="flex items-center gap-5 mt-2 text-xs">
                  <div>
                    <span className="text-zinc-500">{t('qaLiveFpsLabel')}: </span>
                    <span className="font-mono-numbers font-bold text-emerald-400" dir="ltr">
                      {telemetry.fps} FPS
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500">{t('qaFrameBudgetLabel')}: </span>
                    <span className="font-mono-numbers text-zinc-200" dir="ltr">
                      {telemetry.avgFrameMs} ms
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500">{t('qaDroppedFramesLabel')}: </span>
                    <span className="font-mono-numbers text-zinc-200" dir="ltr">
                      {telemetry.droppedFrames}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {qaReport && (
                  <button
                    onClick={handleDownloadQaReport}
                    className="px-3 py-2 rounded-lg bg-[#13151e] hover:bg-[#1a1d2a] border border-[#1f2230] text-xs font-medium text-zinc-200 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{t('qaDownloadReportBtn')}</span>
                  </button>
                )}
                <button
                  onClick={handleRunQaAudit}
                  disabled={isRunningQa}
                  className="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap disabled:opacity-40"
                >
                  {isRunningQa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  <span>{isRunningQa ? t('qaRunningAuditBtn') : t('qaRunAuditBtn')}</span>
                </button>
              </div>
            </div>

            {qaReport && (
              <>
                {/* Summary Verdict & Section 6 Technical Checklist */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white">{t('qaChecklistTitle')}</h3>
                      <span
                        className={`text-xs font-semibold ${
                          qaReport.overallPassed ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {qaReport.overallPassed ? t('qaOverallPass') : t('qaOverallWarn')}
                      </span>
                    </div>

                    <div className="divide-y divide-[#1f2230] text-xs">
                      {[
                        { label: t('qaCheckGpu'), ok: qaReport.gpuOnlyVerified },
                        { label: t('qaCheckReduced'), ok: qaReport.reducedMotionVerified },
                        { label: t('qaCheckCls'), ok: qaReport.zeroLayoutShiftVerified },
                      ].map((chk) => (
                        <div key={chk.label} className="py-2.5 flex items-center justify-between gap-2">
                          <span className="text-zinc-300">{chk.label}</span>
                          {chk.ok ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                          )}
                        </div>
                      ))}
                      <div className="py-2.5 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                        <span>Benchmark Stats ({qaReport.sampledFrames} frames, {qaReport.stressLayersTested} layers)</span>
                        <span className="font-mono-numbers text-zinc-200" dir="ltr">
                          {qaReport.measuredFps} FPS · P95 {qaReport.p95FrameMs}ms · {qaReport.jankPct}% jank
                        </span>
                      </div>
                    </div>
                  </section>

                  <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3">
                    <h3 className="text-sm font-semibold text-white">{t('qaCheckBrowsers')}</h3>
                    <div className="divide-y divide-[#1f2230] text-xs">
                      {qaReport.browserMatrix.map((row) => (
                        <div key={row.browser} className="py-2.5 flex items-center justify-between gap-2">
                          <div>
                            <div className="font-medium text-zinc-100">{row.browser}</div>
                            <div className="text-[11px] text-zinc-500 font-mono" dir="ltr">
                              GPU: {row.gpuCompositing} · WebM: {row.mediaRecorderWebm} · ReducedMotion: {row.reducedMotionMedia}
                            </div>
                          </div>
                          <span className={row.status === 'pass' ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
                            {row.status.toUpperCase()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                {/* Per-Animation QA Results Table */}
                <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-start">
                      <thead>
                        <tr className="border-b border-[#1f2230] bg-[#13151e] text-[11px] text-zinc-400">
                          <th className="py-2.5 px-4 font-medium text-start">{t('qaTableAnimCol')}</th>
                          <th className="py-2.5 px-3 font-medium text-start">{t('qaTableFpsCol')}</th>
                          <th className="py-2.5 px-3 font-medium text-start">{t('qaTableIssuesCol')}</th>
                          <th className="py-2.5 px-4 font-medium text-start">{t('qaTableResultCol')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1f2230]">
                        {qaReport.items.map((item) => {
                          const issues = lang === 'fa' ? item.issuesFa : item.issuesEn;
                          const isDisabled = item.category && !motionConfig.categories[item.category];
                          return (
                            <tr key={item.id} className="hover:bg-[#13151e]">
                              <td className="py-2.5 px-4 font-medium text-zinc-100">
                                {lang === 'fa' ? item.nameFa : item.nameEn}
                              </td>
                              <td className="py-2.5 px-3 font-mono-numbers text-zinc-300" dir="ltr">
                                {item.measuredFps} / {item.targetFps} FPS
                              </td>
                              <td className="py-2.5 px-3 text-zinc-400">
                                {issues.length > 0 ? issues.join(' · ') : '—'}
                              </td>
                              <td className="py-2.5 px-4">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`font-semibold uppercase text-[11px] ${
                                      item.status === 'pass'
                                        ? 'text-emerald-400'
                                        : item.status === 'warn'
                                        ? 'text-amber-400'
                                        : 'text-rose-400'
                                    }`}
                                  >
                                    {item.status}
                                  </span>
                                  {item.category && !isDisabled && item.status !== 'pass' && (
                                    <button
                                      onClick={() => {
                                        disableCategory(item.category!);
                                        handleRunQaAudit();
                                      }}
                                      className="px-2 py-0.5 rounded bg-rose-950/50 border border-rose-500/40 text-rose-200 text-[10px]"
                                    >
                                      {t('qaDisableModuleBtn')}
                                    </button>
                                  )}
                                  {isDisabled && (
                                    <span className="text-[10px] text-zinc-500">{t('qaModuleDisabledTag')}</span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            )}
          </div>
        ) : (
        <>

        {/* Project-Wide Metric Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#1f2230] border border-[#1f2230] rounded-xl overflow-hidden">
          {[
            { label: t('statScenes'), value: project.scenes.length },
            { label: t('statTotalShots'), value: totalShots },
            { label: t('reportsLayersCol'), value: totalLayersAll },
            { label: t('statKeyframes'), value: totalKeyframesAll },
          ].map((item) => (
            <div key={item.label} className="bg-[#0f1118] px-4 py-3.5 flex flex-col gap-1">
              <span className="text-[11px] text-zinc-400">{item.label}</span>
              <span className="text-lg font-bold text-white font-mono-numbers" dir="ltr">
                {item.value}
              </span>
            </div>
          ))}
        </div>

        {/* Main Analytical Split: Per-Scene Table + Readiness Audit & System Monitor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left 2 Columns: Per-Scene Production Table + Layer Distribution */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden">
              <div className="px-4 py-3.5 border-b border-[#1f2230] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Film className="w-4 h-4 text-violet-400" />
                  <span>{t('reportsSceneBreakdown')}</span>
                </h2>
                <span className="text-[11px] font-mono-numbers text-zinc-400" dir="ltr">
                  {project.settings?.resolution || '1080p'} · {project.fps} FPS
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead>
                    <tr className="border-b border-[#1f2230] bg-[#13151e] text-[11px] text-zinc-400">
                      <th className="py-2.5 px-4 font-medium text-start">{t('reportsSceneCol')}</th>
                      <th className="py-2.5 px-3 font-medium text-start">{t('reportsShotsCol')}</th>
                      <th className="py-2.5 px-3 font-medium text-start">{t('reportsLayersCol')}</th>
                      <th className="py-2.5 px-3 font-medium text-start">{t('reportsKeyframesCol')}</th>
                      <th className="py-2.5 px-3 font-medium text-start">{t('reportsDurationCol')}</th>
                      <th className="py-2.5 px-4 font-medium text-start">{t('reportsStatusCol')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1f2230]">
                    {project.scenes.map((sc) => {
                      const frames = sc.shots.reduce((s, sh) => s + sh.duration, 0);
                      const secs = (frames / Math.max(1, project.fps)).toFixed(1);
                      const kfs = countSceneKeyframes(sc);
                      const isReady = sc.shots.length > 0 && sc.layers.length > 0;
                      const isCurrent = sc.id === activeScene.id;

                      return (
                        <tr
                          key={sc.id}
                          onClick={() => onSelectScene(sc.id)}
                          className={`cursor-pointer transition-colors ${
                            isCurrent ? 'bg-violet-600/10' : 'hover:bg-[#13151e]'
                          }`}
                        >
                          <td className="py-2.5 px-4 font-medium text-zinc-100 max-w-[200px] truncate">
                            {sc.name}
                          </td>
                          <td className="py-2.5 px-3 font-mono-numbers text-zinc-300" dir="ltr">
                            {sc.shots.length}
                          </td>
                          <td className="py-2.5 px-3 font-mono-numbers text-zinc-300" dir="ltr">
                            {sc.layers.length}
                          </td>
                          <td className="py-2.5 px-3 font-mono-numbers text-zinc-300" dir="ltr">
                            {kfs}
                          </td>
                          <td className="py-2.5 px-3 font-mono-numbers text-zinc-400" dir="ltr">
                            {frames}f ({secs}s)
                          </td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`text-[11px] font-medium ${
                                isReady ? 'text-emerald-400' : 'text-amber-400'
                              }`}
                            >
                              {isReady ? t('reportsReadyStatus') : t('reportsWarnStatus')}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Layer Type Distribution */}
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-5 flex flex-col gap-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Layers className="w-4 h-4 text-cyan-400" />
                  <span>{t('reportsLayerMixTitle')}</span>
                </h2>
                <span className="text-[11px] text-zinc-400 truncate max-w-[220px]">
                  {activeScene.name}
                </span>
              </div>

              {layerMixEntries.length === 0 ? (
                <p className="text-xs text-zinc-500">{t('none')}</p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {layerMixEntries.map(([type, count]) => {
                    const pct = Math.round((count / Math.max(1, activeScene.layers.length)) * 100);
                    return (
                      <div key={type} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono text-zinc-200 uppercase">{type}</span>
                          <span className="font-mono-numbers text-zinc-400" dir="ltr">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#161924] rounded-full overflow-hidden" dir="ltr">
                          <div
                            style={{ width: `${pct}%` }}
                            className="h-full bg-violet-500 rounded-full"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Production Readiness Audit + Live Backend Diagnostics */}
          <div className="flex flex-col gap-6">
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-3">
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-violet-400" />
                <span>{t('reportsReadinessAudit')}</span>
              </h2>

              <div className="divide-y divide-[#1f2230] text-xs">
                <div className="py-2.5 flex items-start gap-2">
                  {activeScene.shots.length > 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <span className="text-zinc-300 leading-relaxed">
                    {activeScene.shots.length > 0
                      ? t('totalSequenceMeta', {
                          count: activeScene.shots.length,
                          frames: activeSceneShotFrames,
                          secs: (activeSceneShotFrames / Math.max(1, project.fps)).toFixed(1),
                        })
                      : t('reportsNoShotsWarn')}
                  </span>
                </div>

                <div className="py-2.5 flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    {timelineInSync ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    )}
                    <span className="text-zinc-300 leading-relaxed">
                      {timelineInSync
                        ? t('reportsTimelineSyncOk')
                        : t('reportsTimelineSyncWarn', {
                            tl: project.totalFrames,
                            sh: activeSceneShotFrames,
                          })}
                    </span>
                  </div>
                  {!timelineInSync && activeSceneShotFrames > 0 && (
                    <button
                      onClick={() => onSyncTimelineToShots()}
                      className="self-start px-2.5 py-1 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-semibold transition-colors"
                    >
                      {t('reportsSyncNow')}
                    </button>
                  )}
                </div>

                <div className="py-2.5 flex items-start gap-2">
                  {activeScene.audioTracks.length > 0 ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5" />
                  )}
                  <span className="text-zinc-300 leading-relaxed">
                    {activeScene.audioTracks.length > 0
                      ? t('reportsHasAudioOk', { count: activeScene.audioTracks.length })
                      : t('reportsHasAudioWarn')}
                  </span>
                </div>

                <div className="py-2.5 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <span className="text-zinc-300 leading-relaxed">
                    {t('reportsKeyframeDensity', { avg: avgKeyframesPerLayer })}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-[#1f2230] flex items-center justify-between text-xs">
                <span className="text-zinc-400">{t('reportsOutputTarget')}</span>
                <span className="font-mono-numbers text-violet-300 font-semibold" dir="ltr">
                  {project.settings?.resolution || '1080p'} · {project.fps} FPS
                </span>
              </div>
            </section>

            {/* Backend Server & AI Health Diagnostics */}
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-3">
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
        </>
        )}
      </div>
    </div>
  );
};
