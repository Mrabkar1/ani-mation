import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Globe,
  HardDrive,
  HeartPulse,
  Laptop,
  Plug,
  RefreshCw,
  Server,
  ShieldAlert,
  Timer,
  Workflow,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

export type HealthState = 'healthy' | 'degraded' | 'unavailable';

export interface SystemHealthModule {
  key:
    | 'backend'
    | 'frontend'
    | 'database'
    | 'apiAvailability'
    | 'responseTime'
    | 'errorRate'
    | 'cpuUsage'
    | 'ramUsage'
    | 'backgroundJobs'
    | 'mcpConnections'
    | 'externalServices';
  status: HealthState;
  metricLabel: string;
  detailEn: string;
  detailFa: string;
}

export interface SystemHealthPayload {
  overallStatus: HealthState;
  checkedAt: string;
  uptimeSeconds: number;
  modules: SystemHealthModule[];
  metrics: {
    cpuPercent: number;
    rssMb: number;
    heapUsedMb: number;
    totalRequests: number;
    totalErrors5xx: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    activeSseClients: number;
    openAlertsCount: number;
    criticalOpenCount: number;
  };
}

interface SystemHealthPanelProps {
  refreshSignal?: number;
}

export const SystemHealthPanel: React.FC<SystemHealthPanelProps> = ({ refreshSignal = 0 }) => {
  const { t, lang } = useI18n();
  const [health, setHealth] = useState<SystemHealthPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);

  const fetchHealth = useCallback(async () => {
    setLoading(true);
    setErrorText(null);
    try {
      const res = await fetch('/api/v1/health/system?source=ui', {
        headers: { 'x-studio-client': 'web-ui' },
      });
      if (!res.ok) {
        setErrorText(t('errHttpServer'));
        return;
      }
      const data = await res.json();
      if (data?.health) setHealth(data.health);
    } catch {
      setErrorText(t('errHttpNetwork'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void fetchHealth();
  }, [fetchHealth, refreshSignal]);

  const moduleTitle = (key: SystemHealthModule['key']): string => {
    const map: Record<SystemHealthModule['key'], string> = {
      backend: t('healthModBackend'),
      frontend: t('healthModFrontend'),
      database: t('healthModDatabase'),
      apiAvailability: t('healthModApiAvailability'),
      responseTime: t('healthModResponseTime'),
      errorRate: t('healthModErrorRate'),
      cpuUsage: t('healthModCpuUsage'),
      ramUsage: t('healthModRamUsage'),
      backgroundJobs: t('healthModBackgroundJobs'),
      mcpConnections: t('healthModMcpConnections'),
      externalServices: t('healthModExternalServices'),
    };
    return map[key] || key;
  };

  const moduleIcon = (key: SystemHealthModule['key']) => {
    switch (key) {
      case 'backend':
        return Server;
      case 'frontend':
        return Laptop;
      case 'database':
        return Database;
      case 'apiAvailability':
        return Activity;
      case 'responseTime':
        return Timer;
      case 'errorRate':
        return ShieldAlert;
      case 'cpuUsage':
        return Cpu;
      case 'ramUsage':
        return HardDrive;
      case 'backgroundJobs':
        return Workflow;
      case 'mcpConnections':
        return Plug;
      case 'externalServices':
        return Globe;
    }
  };

  const stateMeta = (state: HealthState) => {
    if (state === 'healthy') {
      return {
        label: t('healthStatusHealthy'),
        Icon: CheckCircle2,
        cls: 'text-[#85AFA1] border-[#85AFA1]/35 bg-[#3B6D5F]/20',
      };
    }
    if (state === 'degraded') {
      return {
        label: t('healthStatusDegraded'),
        Icon: AlertTriangle,
        cls: 'text-[#C9AD7D] border-[#C9AD7D]/40 bg-[#C9AD7D]/15',
      };
    }
    return {
      label: t('healthStatusUnavailable'),
      Icon: XCircle,
      cls: 'text-[#CF7A83] border-[#CF7A83]/40 bg-[#CF7A83]/15',
    };
  };

  const overall = stateMeta(health?.overallStatus || 'healthy');
  const OverallIcon = overall.Icon;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#D5DAE2] flex items-center gap-2">
            <HeartPulse className="w-4 h-4 text-[#89A2CE]" />
            <span>{t('healthOverallTitle')}</span>
          </h2>
          <p className="text-xs text-[#9099A6] mt-0.5">
            {health?.checkedAt
              ? `${lang === 'fa' ? 'آخرین پایش زنده' : 'Last live probe'}: ${new Date(health.checkedAt).toLocaleTimeString()}`
              : t('checkHealthBtn')}
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {health && (
            <div className={`px-3 py-1.5 rounded border text-xs font-semibold flex items-center gap-1.5 ${overall.cls}`}>
              <OverallIcon className="w-3.5 h-3.5 shrink-0" />
              <span>{overall.label}</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => void fetchHealth()}
            disabled={loading}
            className="px-3 py-1.5 rounded bg-[#292E36] border border-[#353C46] hover:bg-[#323842] text-xs text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('checkHealthBtn')}</span>
          </button>
        </div>
      </div>

      {errorText && (
        <div className="p-3 rounded-lg border border-[#CF7A83]/40 bg-[#CF7A83]/10 text-xs text-[#CF7A83] flex items-center justify-between gap-2">
          <span>{errorText}</span>
          <button
            type="button"
            onClick={() => void fetchHealth()}
            className="px-2.5 py-1 rounded bg-[#4B6B9B] text-white text-[11px] font-semibold"
          >
            {t('errRetryBtn')}
          </button>
        </div>
      )}

      {/* 4 Core Live Telemetry Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
          <div className="text-[#9099A6]">{t('healthModCpuUsage')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#D5DAE2] mt-1">
            {health?.metrics.cpuPercent ?? 0}%
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
          <div className="text-[#9099A6]">{t('healthModRamUsage')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#89A2CE] mt-1">
            {health?.metrics.rssMb ?? 0} MB
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
          <div className="text-[#9099A6]">{t('healthModResponseTime')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#85AFA1] mt-1">
            {health?.metrics.avgLatencyMs ?? 0} ms
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4">
          <div className="text-[#9099A6]">{t('healthModErrorRate')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#C9AD7D] mt-1">
            {health?.metrics.errorRatePercent ?? 0}%
          </div>
        </div>
      </div>

      {/* 11-Module Detailed Health Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {(health?.modules || []).map((mod) => {
          const Icon = moduleIcon(mod.key);
          const meta = stateMeta(mod.status);
          const StatusIcon = meta.Icon;
          return (
            <div key={mod.key} className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-[#D5DAE2] min-w-0">
                  <Icon className="w-4 h-4 text-[#89A2CE] shrink-0" />
                  <span className="truncate">{moduleTitle(mod.key)}</span>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-medium flex items-center gap-1 shrink-0 ${meta.cls}`}>
                  <StatusIcon className="w-3 h-3 shrink-0" />
                  <span>{meta.label}</span>
                </span>
              </div>
              <div className="font-mono tabular-nums text-xs font-semibold text-[#D5DAE2]">
                {mod.metricLabel}
              </div>
              <div className="text-[11px] text-[#9099A6] leading-relaxed">
                {lang === 'fa' ? mod.detailFa : mod.detailEn}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
