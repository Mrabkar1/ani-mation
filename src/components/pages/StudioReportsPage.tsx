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
import {
  PageHeader,
  PageShell,
  SegmentedTabs,
  StatStrip,
  StudioButton,
  StudioCard,
} from '../ui/StudioPrimitives';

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
    <PageShell className="select-none">
      <PageHeader
        title={t('pageReportsTitle')}
        subtitle={t('pageReportsDesc')}
        icon={<BarChart3 className="w-4 h-4 text-[#89A2CE]" />}
        actions={
          <>
            <SegmentedTabs
              activeId={activeTab}
              onChange={setActiveTab}
              items={[
                { id: 'analytics', label: t('reportsTabAnalytics') },
                { id: 'qa', label: t('reportsTabQa'), icon: <Activity className="w-3.5 h-3.5" /> },
              ]}
            />
            <StudioButton variant="secondary" onClick={() => onNavigate('render')}>
              <span>{t('wsRender')}</span>
              <ArrowIcon className="w-3.5 h-3.5 text-[#89A2CE]" />
            </StudioButton>
          </>
        }
      />

      {activeTab === 'qa' ? (
        <div className="flex flex-col gap-6">
          <StudioCard>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[#E4E8EE] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#85AFA1]" />
                  <span>{t('qaLiveTelemetryTitle')}</span>
                </h2>
                <div className="flex flex-wrap items-center gap-5 mt-2 text-xs">
                  <div>
                    <span className="text-[#8E97A6]">{t('qaLiveFpsLabel')}: </span>
                    <span className="font-mono-numbers font-bold text-[#85AFA1]" dir="ltr">
                      {telemetry.fps} FPS
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8E97A6]">{t('qaFrameBudgetLabel')}: </span>
                    <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                      {telemetry.avgFrameMs} ms
                    </span>
                  </div>
                  <div>
                    <span className="text-[#8E97A6]">{t('qaDroppedFramesLabel')}: </span>
                    <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                      {telemetry.droppedFrames}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {qaReport && (
                  <StudioButton variant="secondary" onClick={handleDownloadQaReport}>
                    <Download className="w-3.5 h-3.5 text-[#89A2CE]" />
                    <span>{t('qaDownloadReportBtn')}</span>
                  </StudioButton>
                )}
                <StudioButton variant="primary" size="md" onClick={handleRunQaAudit} disabled={isRunningQa}>
                  {isRunningQa ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  <span>{isRunningQa ? t('qaRunningAuditBtn') : t('qaRunAuditBtn')}</span>
                </StudioButton>
              </div>
            </div>
          </StudioCard>

          {qaReport && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                <StudioCard
                  title={t('qaChecklistTitle')}
                  actions={
                    <span
                      className={`text-xs font-semibold ${
                        qaReport.overallPassed ? 'text-[#85AFA1]' : 'text-[#C9AD7D]'
                      }`}
                    >
                      {qaReport.overallPassed ? t('qaOverallPass') : t('qaOverallWarn')}
                    </span>
                  }
                >
                  <div className="divide-y divide-[#353C46] text-xs">
                    {[
                      { label: t('qaCheckGpu'), ok: qaReport.gpuOnlyVerified },
                      { label: t('qaCheckReduced'), ok: qaReport.reducedMotionVerified },
                      { label: t('qaCheckCls'), ok: qaReport.zeroLayoutShiftVerified },
                    ].map((chk) => (
                      <div key={chk.label} className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[#D5DAE2]">{chk.label}</span>
                        {chk.ok ? (
                          <CheckCircle2 className="w-4 h-4 text-[#85AFA1] shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-[#C9AD7D] shrink-0" />
                        )}
                      </div>
                    ))}
                    <div className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8E97A6]">
                      <span>
                        Benchmark Stats ({qaReport.sampledFrames} frames, {qaReport.stressLayersTested} layers)
                      </span>
                      <span className="font-mono-numbers text-[#D5DAE2]" dir="ltr">
                        {qaReport.measuredFps} FPS · P95 {qaReport.p95FrameMs}ms · {qaReport.jankPct}% jank
                      </span>
                    </div>
                  </div>
                </StudioCard>

                <StudioCard title={t('qaCheckBrowsers')}>
                  <div className="divide-y divide-[#353C46] text-xs">
                    {qaReport.browserMatrix.map((row) => (
                      <div key={row.browser} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium text-[#E4E8EE]">{row.browser}</div>
                          <div className="text-[11px] text-[#8E97A6] font-mono truncate" dir="ltr">
                            GPU: {row.gpuCompositing} · WebM: {row.mediaRecorderWebm} · ReducedMotion:{' '}
                            {row.reducedMotionMedia}
                          </div>
                        </div>
                        <span
                          className={`font-semibold shrink-0 ${
                            row.status === 'pass' ? 'text-[#85AFA1]' : 'text-[#C9AD7D]'
                          }`}
                        >
                          {row.status.toUpperCase()}
                        </span>
                      </div>
                    ))}
                  </div>
                </StudioCard>
              </div>

              <StudioCard noPadding>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead>
                      <tr className="border-b border-[#353C46] bg-[#23272F] text-[11px] text-[#8E97A6]">
                        <th className="py-2.5 px-4 font-medium text-start">{t('qaTableAnimCol')}</th>
                        <th className="py-2.5 px-3 font-medium text-start">{t('qaTableFpsCol')}</th>
                        <th className="py-2.5 px-3 font-medium text-start">{t('qaTableIssuesCol')}</th>
                        <th className="py-2.5 px-4 font-medium text-start">{t('qaTableResultCol')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#353C46]">
                      {qaReport.items.map((item) => {
                        const issues = lang === 'fa' ? item.issuesFa : item.issuesEn;
                        const isDisabled = item.category && !motionConfig.categories[item.category];
                        return (
                          <tr key={item.id} className="hover:bg-[#303640] transition-colors">
                            <td className="py-2.5 px-4 font-medium text-[#E4E8EE]">
                              {lang === 'fa' ? item.nameFa : item.nameEn}
                            </td>
                            <td className="py-2.5 px-3 font-mono-numbers text-[#D5DAE2]" dir="ltr">
                              {item.measuredFps} / {item.targetFps} FPS
                            </td>
                            <td className="py-2.5 px-3 text-[#9DA5B4]">
                              {issues.length > 0 ? issues.join(' · ') : '—'}
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`font-semibold uppercase text-[11px] ${
                                    item.status === 'pass'
                                      ? 'text-[#85AFA1]'
                                      : item.status === 'warn'
                                      ? 'text-[#C9AD7D]'
                                      : 'text-[#CF7A83]'
                                  }`}
                                >
                                  {item.status}
                                </span>
                                {item.category && !isDisabled && item.status !== 'pass' && (
                                  <StudioButton
                                    variant="danger"
                                    size="xs"
                                    onClick={() => {
                                      disableCategory(item.category!);
                                      handleRunQaAudit();
                                    }}
                                  >
                                    {t('qaDisableModuleBtn')}
                                  </StudioButton>
                                )}
                                {isDisabled && (
                                  <span className="text-[10px] text-[#8E97A6]">{t('qaModuleDisabledTag')}</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </StudioCard>
            </>
          )}
        </div>
      ) : (
        <>
          <StatStrip
            items={[
              { label: t('statScenes'), value: project.scenes.length, tone: 'default' },
              { label: t('statTotalShots'), value: totalShots, tone: 'blue' },
              { label: t('reportsLayersCol'), value: totalLayersAll, tone: 'green' },
              { label: t('statKeyframes'), value: totalKeyframesAll, tone: 'purple' },
            ]}
          />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 flex flex-col gap-6">
              <StudioCard
                title={
                  <>
                    <Film className="w-4 h-4 text-[#89A2CE]" />
                    <span>{t('reportsSceneBreakdown')}</span>
                  </>
                }
                actions={
                  <span className="text-[11px] font-mono-numbers text-[#8E97A6]" dir="ltr">
                    {project.settings?.resolution || '1080p'} · {project.fps} FPS
                  </span>
                }
                noPadding
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead>
                      <tr className="border-b border-[#353C46] bg-[#23272F] text-[11px] text-[#8E97A6]">
                        <th className="py-2.5 px-4 font-medium text-start">{t('reportsSceneCol')}</th>
                        <th className="py-2.5 px-3 font-medium text-start">{t('reportsShotsCol')}</th>
                        <th className="py-2.5 px-3 font-medium text-start">{t('reportsLayersCol')}</th>
                        <th className="py-2.5 px-3 font-medium text-start">{t('reportsKeyframesCol')}</th>
                        <th className="py-2.5 px-3 font-medium text-start">{t('reportsDurationCol')}</th>
                        <th className="py-2.5 px-4 font-medium text-start">{t('reportsStatusCol')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#353C46]">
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
                              isCurrent ? 'bg-[#4B6B9B]/15' : 'hover:bg-[#303640]'
                            }`}
                          >
                            <td className="py-2.5 px-4 font-medium text-[#E4E8EE] max-w-[200px] truncate">
                              {sc.name}
                            </td>
                            <td className="py-2.5 px-3 font-mono-numbers text-[#D5DAE2]" dir="ltr">
                              {sc.shots.length}
                            </td>
                            <td className="py-2.5 px-3 font-mono-numbers text-[#D5DAE2]" dir="ltr">
                              {sc.layers.length}
                            </td>
                            <td className="py-2.5 px-3 font-mono-numbers text-[#D5DAE2]" dir="ltr">
                              {kfs}
                            </td>
                            <td className="py-2.5 px-3 font-mono-numbers text-[#8E97A6]" dir="ltr">
                              {frames}f ({secs}s)
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`text-[11px] font-medium ${
                                  isReady ? 'text-[#85AFA1]' : 'text-[#C9AD7D]'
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
              </StudioCard>

              <StudioCard
                title={
                  <>
                    <Layers className="w-4 h-4 text-[#89A2CE]" />
                    <span>{t('reportsLayerMixTitle')}</span>
                  </>
                }
                actions={
                  <span className="text-[11px] text-[#8E97A6] truncate max-w-[200px]">
                    {activeScene.name}
                  </span>
                }
              >
                {layerMixEntries.length === 0 ? (
                  <p className="text-xs text-[#8E97A6]">{t('none')}</p>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {layerMixEntries.map(([type, count]) => {
                      const pct = Math.round((count / Math.max(1, activeScene.layers.length)) * 100);
                      return (
                        <div key={type} className="flex flex-col gap-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono text-[#E4E8EE] uppercase">{type}</span>
                            <span className="font-mono-numbers text-[#8E97A6]" dir="ltr">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-[#23272F] rounded-full overflow-hidden" dir="ltr">
                            <div
                              style={{ width: `${pct}%` }}
                              className="h-full bg-[#89A2CE] rounded-full"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </StudioCard>
            </div>

            <div className="flex flex-col gap-6">
              <StudioCard
                title={
                  <>
                    <Clock className="w-4 h-4 text-[#89A2CE]" />
                    <span>{t('reportsReadinessAudit')}</span>
                  </>
                }
              >
                <div className="divide-y divide-[#353C46] text-xs">
                  <div className="py-2.5 flex items-start gap-2">
                    {activeScene.shots.length > 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-[#85AFA1] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#C9AD7D] shrink-0 mt-0.5" />
                    )}
                    <span className="text-[#D5DAE2] leading-relaxed">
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
                        <CheckCircle2 className="w-4 h-4 text-[#85AFA1] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[#C9AD7D] shrink-0 mt-0.5" />
                      )}
                      <span className="text-[#D5DAE2] leading-relaxed">
                        {timelineInSync
                          ? t('reportsTimelineSyncOk')
                          : t('reportsTimelineSyncWarn', {
                              tl: project.totalFrames,
                              sh: activeSceneShotFrames,
                            })}
                      </span>
                    </div>
                    {!timelineInSync && activeSceneShotFrames > 0 && (
                      <StudioButton
                        variant="primary"
                        size="xs"
                        onClick={() => onSyncTimelineToShots()}
                        className="self-start"
                      >
                        {t('reportsSyncNow')}
                      </StudioButton>
                    )}
                  </div>

                  <div className="py-2.5 flex items-start gap-2">
                    {activeScene.audioTracks.length > 0 ? (
                      <CheckCircle2 className="w-4 h-4 text-[#85AFA1] shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-[#8E97A6] shrink-0 mt-0.5" />
                    )}
                    <span className="text-[#D5DAE2] leading-relaxed">
                      {activeScene.audioTracks.length > 0
                        ? t('reportsHasAudioOk', { count: activeScene.audioTracks.length })
                        : t('reportsHasAudioWarn')}
                    </span>
                  </div>

                  <div className="py-2.5 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#89A2CE] shrink-0 mt-0.5" />
                    <span className="text-[#D5DAE2] leading-relaxed">
                      {t('reportsKeyframeDensity', { avg: avgKeyframesPerLayer })}
                    </span>
                  </div>
                </div>

                <div className="pt-3 mt-1 border-t border-[#353C46] flex items-center justify-between text-xs">
                  <span className="text-[#8E97A6]">{t('reportsOutputTarget')}</span>
                  <span className="font-mono-numbers text-[#89A2CE] font-semibold" dir="ltr">
                    {project.settings?.resolution || '1080p'} · {project.fps} FPS
                  </span>
                </div>
              </StudioCard>

              <StudioCard
                title={
                  <>
                    <Server className="w-4 h-4 text-[#85AFA1]" />
                    <span>{t('serverHealthTitle')}</span>
                  </>
                }
                actions={
                  <StudioButton variant="secondary" size="xs" onClick={checkHealth} disabled={isChecking}>
                    <RefreshCw className={`w-3 h-3 ${isChecking ? 'animate-spin' : ''}`} />
                    <span>{t('checkHealthBtn')}</span>
                  </StudioButton>
                }
              >
                <div className="divide-y divide-[#353C46] text-xs">
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-[#8E97A6]">API</span>
                    <span className={healthError ? 'text-[#CF7A83] font-medium' : 'text-[#85AFA1] font-medium'}>
                      {healthError ? t('healthUnavailable') : health?.status === 'ok' ? t('healthConnected') : '—'}
                    </span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-[#8E97A6]">{t('storageModeLabel')}</span>
                    <span className="font-mono text-[#D5DAE2]">{health?.database || '—'}</span>
                  </div>
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-[#8E97A6]">{t('aiProviderLabel')}</span>
                    <span className="font-mono text-[#D5DAE2]">
                      {health?.ai?.configured
                        ? `${health.ai.provider}:${health.ai.model}`
                        : health?.ai?.provider || 'rule-based'}
                    </span>
                  </div>
                </div>
              </StudioCard>
            </div>
          </div>
        </>
      )}
    </PageShell>
  );
};
