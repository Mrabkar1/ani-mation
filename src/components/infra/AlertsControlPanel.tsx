import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Info,
  Lock,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';
import { localizeErrorText } from '../../lib/api';

export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low' | 'warning' | 'info';
export type AlertStatus = 'open' | 'acknowledged' | 'assigned' | 'resolved' | 'closed';

interface StatusHistoryEntry {
  at: string;
  actor: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  note?: string;
}

interface AlertEventRecord {
  id: string;
  errorCode: string;
  severity: AlertSeverity;
  module: string;
  endpoint: string;
  method: string;
  httpStatus: number | null;
  correlationId: string;
  requestId: string;
  userActor?: string;
  messageFa: string;
  messageEn: string;
  probableCause: string;
  recommendedAction: string;
  stackTrace?: string;
  status: AlertStatus;
  assignee: string;
  adminNotes: string;
  statusHistory: StatusHistoryEntry[];
  occurrenceCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

interface AlertRuleRow {
  key: string;
  name: string;
  conditionType: string;
  severity: AlertSeverity;
  thresholdValue: number;
  cooldownSec: number;
  enabled: boolean;
  triggeredCount: number;
  lastTriggeredAt: string | null;
}

interface ChannelRow {
  severity: AlertSeverity;
  inApp: boolean;
  sse: boolean;
  email: boolean;
  telegram: boolean;
  updatedAt: string;
}

interface DeliveryRow {
  id: string;
  errorId: string;
  errorCode: string;
  channel: string;
  status: string;
  detail: string;
  createdAt: string;
}

interface AlertsOverviewPayload {
  summary: {
    totalEvents: number;
    activeAlerts: number;
    criticalOpen: number;
    highOpen: number;
    resolvedCount: number;
    totalOccurrences: number;
  };
  alerts: AlertEventRecord[];
  trend: { label: string; count: number; criticalHigh: number }[];
  topRecurring: Array<{
    id: string;
    errorCode: string;
    severity: AlertSeverity;
    module: string;
    endpoint: string;
    messageEn: string;
    messageFa: string;
    occurrenceCount: number;
    status: AlertStatus;
  }>;
  moduleBreakdown: Array<{ module: string; alertCount: number; openCount: number }>;
  rules: AlertRuleRow[];
  channels: ChannelRow[];
  deliveries: DeliveryRow[];
  integrationsConfig: {
    emailConfigured: boolean;
    telegramConfigured: boolean;
  };
}

interface AlertsControlPanelProps {
  authToken: string | null;
  authPrincipal: { username: string; role: string } | null;
  refreshSignal?: number;
}

export const AlertsControlPanel: React.FC<AlertsControlPanelProps> = ({
  authToken,
  authPrincipal,
  refreshSignal = 0,
}) => {
  const { t, lang } = useI18n();
  const isAdmin = authPrincipal?.role === 'admin';

  const [data, setData] = useState<AlertsOverviewPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [severityFilter, setSeverityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [windowFilter, setWindowFilter] = useState('24h');
  const [searchQuery, setSearchQuery] = useState('');

  // Inspector selection & lifecycle controls
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<AlertEventRecord | null>(null);
  const [assigneeInput, setAssigneeInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [statusInput, setStatusInput] = useState<AlertStatus>('acknowledged');

  // Notification channels draft
  const [channelsDraft, setChannelsDraft] = useState<ChannelRow[]>([]);
  const [savingChannels, setSavingChannels] = useState(false);

  const loadOverview = useCallback(async () => {
    if (!authToken) {
      setData(null);
      return;
    }
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        severity: severityFilter,
        status: statusFilter,
        window: windowFilter,
        search: searchQuery.trim(),
        limit: '80',
      });
      const res = await fetch(`/api/v1/alerts/overview?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: json?.error ? localizeErrorText(json.error, res.status, json?.code, lang) : t('errHttpForbidden'),
        });
        return;
      }
      setData(json as AlertsOverviewPayload);
      setChannelsDraft(Array.isArray(json.channels) ? json.channels : []);
    } catch {
      setFeedback({ kind: 'err', text: t('errHttpNetwork') });
    } finally {
      setLoading(false);
    }
  }, [authToken, lang, searchQuery, severityFilter, statusFilter, t, windowFilter]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview, refreshSignal]);

  const loadDetail = useCallback(
    async (alert: AlertEventRecord) => {
      setSelectedId(alert.id);
      setSelectedDetail(alert);
      setAssigneeInput(alert.assignee || '');
      setNotesInput(alert.adminNotes || '');
      setStatusInput(alert.status === 'open' ? 'acknowledged' : alert.status);
      if (!authToken) return;
      try {
        const res = await fetch(`/api/v1/alerts/${encodeURIComponent(alert.id)}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          const json = await res.json();
          if (json?.alert) {
            setSelectedDetail(json.alert);
            setAssigneeInput(json.alert.assignee || '');
            setNotesInput(json.alert.adminNotes || '');
          }
        }
      } catch {
        /* fallback to overview item */
      }
    },
    [authToken]
  );

  const updateStatus = async (nextStatus: AlertStatus) => {
    if (!authToken || !selectedDetail) return;
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/alerts/${encodeURIComponent(selectedDetail.id)}/status`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          assignee: assigneeInput.trim(),
          adminNotes: notesInput,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: json?.error ? localizeErrorText(json.error, res.status, json?.code, lang) : t('errHttpServer'),
        });
        return;
      }
      if (json?.alert) setSelectedDetail(json.alert);
      const statusFaMap: Record<AlertStatus, string> = {
        open: 'باز',
        acknowledged: 'تأیید مشاهده‌شده',
        assigned: 'تخصیص‌یافته',
        resolved: 'برطرف‌شده',
        closed: 'بسته‌شده',
      };
      setFeedback({
        kind: 'ok',
        text:
          lang === 'fa'
            ? `وضعیت هشدار ${selectedDetail.errorCode} به «${statusFaMap[nextStatus] || nextStatus}» تغییر یافت.`
            : `${selectedDetail.errorCode} updated to ${nextStatus}.`,
      });
      await loadOverview();
    } catch {
      setFeedback({ kind: 'err', text: t('errHttpNetwork') });
    }
  };

  const triggerTestAlert = async () => {
    if (!authToken) return;
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/alerts/test-notify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ severity: 'high' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: json?.error ? localizeErrorText(json.error, res.status, json?.code, lang) : t('errHttpServer'),
        });
        return;
      }
      setFeedback({
        kind: 'ok',
        text:
          lang === 'fa'
            ? `هشدار آزمایشی ${json?.alert?.errorCode || ''} با موفقیت ارسال شد.`.trim()
            : `${json?.alert?.errorCode || 'Test Alert'} dispatched cleanly.`,
      });
      await loadOverview();
    } catch {
      setFeedback({ kind: 'err', text: t('errHttpNetwork') });
    }
  };

  const purgeResolved = async () => {
    if (!authToken || !isAdmin) return;
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/alerts/purge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ retentionDays: 30 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: json?.error ? localizeErrorText(json.error, res.status, json?.code, lang) : t('errHttpForbidden'),
        });
        return;
      }
      setFeedback({
        kind: 'ok',
        text:
          lang === 'fa'
            ? `${json?.deletedCount ?? 0} رکورد برطرف‌شده قدیمی‌تر از ${json?.retentionDays ?? 30} روز پاک‌سازی شد.`
            : `Purged ${json?.deletedCount ?? 0} resolved records older than ${json?.retentionDays ?? 30}d.`,
      });
      await loadOverview();
    } catch {
      setFeedback({ kind: 'err', text: t('errHttpNetwork') });
    }
  };

  const saveChannels = async () => {
    if (!authToken || !isAdmin) return;
    setSavingChannels(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/alerts/channels', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ channels: channelsDraft }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          kind: 'err',
          text: json?.error ? localizeErrorText(json.error, res.status, json?.code, lang) : t('errHttpForbidden'),
        });
        return;
      }
      setFeedback({ kind: 'ok', text: t('applySettingsFeedback') });
      await loadOverview();
    } catch {
      setFeedback({ kind: 'err', text: t('errHttpNetwork') });
    } finally {
      setSavingChannels(false);
    }
  };

  const toggleRule = async (rule: AlertRuleRow) => {
    if (!authToken || !isAdmin) return;
    try {
      const res = await fetch('/api/v1/alerts/rules', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          key: rule.key,
          enabled: !rule.enabled,
          thresholdValue: rule.thresholdValue,
          cooldownSec: rule.cooldownSec,
        }),
      });
      if (res.ok) await loadOverview();
    } catch {
      /* handled on next refresh */
    }
  };

  const severityBadge = (sev: AlertSeverity) => {
    switch (sev) {
      case 'critical':
        return { Icon: XCircle, cls: 'text-red-300 border-red-400/40 bg-red-500/15' };
      case 'high':
        return { Icon: ShieldAlert, cls: 'text-[#CF7A83] border-[#CF7A83]/40 bg-[#CF7A83]/15' };
      case 'medium':
      case 'warning':
        return { Icon: AlertTriangle, cls: 'text-[#C9AD7D] border-[#C9AD7D]/40 bg-[#C9AD7D]/15' };
      default:
        return { Icon: Info, cls: 'text-[#89A2CE] border-[#89A2CE]/40 bg-[#4B6B9B]/15' };
    }
  };

  const statusTone = (st: AlertStatus) => {
    if (st === 'resolved' || st === 'closed') {
      return 'text-[#85AFA1] border-[#85AFA1]/35 bg-[#3B6D5F]/20';
    }
    if (st === 'acknowledged' || st === 'assigned') {
      return 'text-[#C9AD7D] border-[#C9AD7D]/40 bg-[#C9AD7D]/15';
    }
    return 'text-[#CF7A83] border-[#CF7A83]/40 bg-[#CF7A83]/15';
  };

  if (!authToken) {
    return (
      <div className="max-w-2xl bg-[#292E36] border border-[#353C46] rounded-lg p-6 space-y-3 text-xs">
        <div className="flex items-center gap-2.5 text-[#C9AD7D] font-semibold text-sm">
          <Lock className="w-4 h-4 shrink-0" />
          <span>{t('alertsRbacLockedTitle')}</span>
        </div>
        <p className="text-[#9099A6] leading-relaxed">{t('alertsRbacLockedDesc')}</p>
      </div>
    );
  }

  const maxTrendVal = Math.max(1, ...(data?.trend || []).map((b) => b.count));

  return (
    <div className="space-y-6 max-w-6xl text-xs">
      {/* Header + Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#D5DAE2] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#CF7A83]" />
            <span>{t('infraTabAlerts')}</span>
          </h2>
          <p className="text-xs text-[#9099A6] mt-0.5">
            {lang === 'fa'
              ? 'ثبت متمرکز خطاها، گروه‌بندی هوشمند رخدادها، ردیابی وضعیت و مدیریت کانال‌های هشدار'
              : 'Centralized error capture, fingerprint deduplication, resolution workflows, and alert routing.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void triggerTestAlert()}
            className="px-3 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{t('alertsTestNotifyBtn')}</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => void purgeResolved()}
              className="px-3 py-1.5 rounded bg-[#292E36] border border-[#353C46] hover:bg-[#323842] text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('alertsPurgeBtn')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadOverview()}
            className="px-2.5 py-1.5 rounded bg-[#292E36] border border-[#353C46] hover:bg-[#323842] text-[#D5DAE2] flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3 py-2 rounded border flex items-center justify-between ${
            feedback.kind === 'err'
              ? 'border-[#CF7A83]/45 bg-[#CF7A83]/10 text-[#CF7A83]'
              : 'border-[#85AFA1]/45 bg-[#3B6D5F]/15 text-[#85AFA1]'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-[11px] opacity-80 hover:opacity-100">
            {t('done')}
          </button>
        </div>
      )}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-3.5">
          <div className="text-[#9099A6]">{t('alertsActiveCount')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#C9AD7D] mt-1">
            {data?.summary.activeAlerts ?? 0}
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-3.5">
          <div className="text-[#9099A6]">{t('alertsCriticalCount')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-red-300 mt-1">
            {data?.summary.criticalOpen ?? 0}
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-3.5">
          <div className="text-[#9099A6]">{t('alertsHighCount')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#CF7A83] mt-1">
            {data?.summary.highOpen ?? 0}
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-3.5">
          <div className="text-[#9099A6]">{t('alertsResolvedCount')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#85AFA1] mt-1">
            {data?.summary.resolvedCount ?? 0}
          </div>
        </div>
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-3.5">
          <div className="text-[#9099A6]">{t('alertsTotalOcc')}</div>
          <div className="text-lg font-bold font-mono tabular-nums text-[#89A2CE] mt-1">
            {data?.summary.totalOccurrences ?? 0}
          </div>
        </div>
      </div>

      {/* 12h Trend + Top Recurring */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3">
          <div className="font-semibold text-[#D5DAE2]">{t('alertsTrendTitle')}</div>
          <div className="h-28 flex items-end gap-1.5 pt-2">
            {(data?.trend || []).map((bucket) => {
              const heightPct = Math.round((bucket.count / maxTrendVal) * 100);
              return (
                <div key={bucket.label} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <div className="w-full h-20 flex items-end bg-[#202329] rounded-sm overflow-hidden">
                    <div
                      className={`w-full transition-all ${bucket.criticalHigh > 0 ? 'bg-[#CF7A83]' : 'bg-[#4B6B9B]'}`}
                      style={{ height: `${Math.max(bucket.count > 0 ? 12 : 2, heightPct)}%` }}
                      title={`${bucket.label}: ${bucket.count}`}
                    />
                  </div>
                  <span className="text-[9px] font-mono tabular-nums text-[#9099A6] truncate w-full text-center">
                    {bucket.label.slice(0, 2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-2.5">
          <div className="font-semibold text-[#D5DAE2]">{t('alertsTopRecurringTitle')}</div>
          {(data?.topRecurring || []).length === 0 ? (
            <div className="text-[#9099A6] py-6 text-center">{t('notifEmpty')}</div>
          ) : (
            <div className="divide-y divide-[#353C46] max-h-28 overflow-y-auto">
              {(data?.topRecurring || []).slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    const full = data?.alerts.find((a) => a.id === item.id);
                    if (full) void loadDetail(full);
                  }}
                  className="w-full py-1.5 flex items-center justify-between gap-2 text-start hover:bg-[#23272F] px-1 rounded"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-mono text-[#89A2CE] me-2">{item.errorCode}</span>
                    <span className="text-[#D5DAE2]">
                      {lang === 'fa' ? item.messageFa || item.messageEn : item.messageEn}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums text-[#C9AD7D] shrink-0">
                    ×{item.occurrenceCount}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-3 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#9099A6] absolute top-2 start-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('alertsSearchPlaceholder')}
            className="w-full bg-[#202329] border border-[#353C46] rounded ps-8 pe-3 py-1.5 text-xs text-[#D5DAE2] outline-none focus:border-[#4B6B9B]"
          />
        </div>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2]"
        >
          <option value="all">{lang === 'fa' ? 'شدت: همه' : 'Severity: All'}</option>
          <option value="critical">{lang === 'fa' ? 'بحرانی (Critical)' : 'Critical'}</option>
          <option value="high">{lang === 'fa' ? 'بالا (High)' : 'High'}</option>
          <option value="medium">{lang === 'fa' ? 'متوسط (Medium)' : 'Medium'}</option>
          <option value="warning">{lang === 'fa' ? 'هشدار (Warning)' : 'Warning'}</option>
          <option value="low">{lang === 'fa' ? 'کم (Low)' : 'Low'}</option>
          <option value="info">{lang === 'fa' ? 'اطلاعات (Info)' : 'Info'}</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2]"
        >
          <option value="all">{lang === 'fa' ? 'وضعیت: همه' : 'Status: All'}</option>
          <option value="active">{lang === 'fa' ? 'فعال (باز / تأیید / ارجاع)' : 'Active (Open / Ack / Assigned)'}</option>
          <option value="open">{lang === 'fa' ? 'باز' : 'Open'}</option>
          <option value="acknowledged">{lang === 'fa' ? 'تأیید مشاهده‌شده' : 'Acknowledged'}</option>
          <option value="assigned">{lang === 'fa' ? 'تخصیص‌یافته' : 'Assigned'}</option>
          <option value="resolved">{lang === 'fa' ? 'برطرف‌شده' : 'Resolved'}</option>
          <option value="closed">{lang === 'fa' ? 'بسته‌شده' : 'Closed'}</option>
        </select>
        <select
          value={windowFilter}
          onChange={(e) => setWindowFilter(e.target.value)}
          className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2]"
        >
          <option value="1h">{lang === 'fa' ? '۱ ساعت گذشته' : 'Last 1h'}</option>
          <option value="24h">{lang === 'fa' ? '۲۴ ساعت گذشته' : 'Last 24h'}</option>
          <option value="7d">{lang === 'fa' ? '۷ روز گذشته' : 'Last 7d'}</option>
          <option value="30d">{lang === 'fa' ? '۳۰ روز گذشته' : 'Last 30d'}</option>
          <option value="all">{lang === 'fa' ? 'همه زمان‌ها' : 'All Time'}</option>
        </select>
      </div>

      {/* Main Split: Alerts Table + Selected Error Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-7 bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="bg-[#23272F] border-b border-[#353C46] text-[11px] text-[#9099A6]">
                  <th className="py-2.5 px-3 text-start font-medium">{lang === 'fa' ? 'شناسه' : 'ID'}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{lang === 'fa' ? 'شدت' : 'Severity'}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{lang === 'fa' ? 'ماژول / مسیر' : 'Module / Endpoint'}</th>
                  <th className="py-2.5 px-3 text-end font-medium">{lang === 'fa' ? 'تکرار' : 'Hits'}</th>
                  <th className="py-2.5 px-3 text-start font-medium">{lang === 'fa' ? 'وضعیت' : 'Status'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#353C46]">
                {(data?.alerts || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#9099A6]">
                      {t('notifEmpty')}
                    </td>
                  </tr>
                ) : (
                  (data?.alerts || []).map((row) => {
                    const sevMeta = severityBadge(row.severity);
                    const SevIcon = sevMeta.Icon;
                    const active = selectedId === row.id;
                    return (
                      <tr
                        key={row.id}
                        onClick={() => void loadDetail(row)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-[#4B6B9B]/20' : 'hover:bg-[#23272F]'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#89A2CE] whitespace-nowrap">
                          {row.errorCode}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-mono uppercase ${sevMeta.cls}`}>
                            <SevIcon className="w-3 h-3 shrink-0" />
                            <span>{row.severity}</span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 min-w-[180px] max-w-[260px]">
                          <div className="font-medium text-[#D5DAE2] truncate">
                            {row.module} {row.endpoint ? `· ${row.endpoint}` : ''}
                          </div>
                          <div className="text-[11px] text-[#9099A6] truncate">
                            {lang === 'fa' ? row.messageFa || row.messageEn : row.messageEn}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-end font-mono tabular-nums text-[#D5DAE2]">
                          {row.occurrenceCount}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(row.status)}`}>
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Alert Detail & Lifecycle Panel */}
        <div className="xl:col-span-5 bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-4">
          {!selectedDetail ? (
            <div className="py-12 text-center text-[#9099A6]">
              {lang === 'fa'
                ? 'روی یکی از ردیف‌های جدول کلیک کنید تا جزئیات کامل، علت احتمالی و مدیریت وضعیت باز شود.'
                : 'Select an error event from the table to inspect telemetry, probable cause, masked trace, and resolution controls.'}
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-[#353C46] pb-3">
                <div>
                  <div className="font-mono font-bold text-sm text-[#89A2CE]">
                    {selectedDetail.errorCode}
                  </div>
                  <div className="text-[11px] text-[#9099A6] font-mono mt-0.5">
                    Corr: {selectedDetail.correlationId} · Actor: {selectedDetail.userActor || 'anonymous'}
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-mono ${statusTone(selectedDetail.status)}`}>
                  {selectedDetail.status}
                </span>
              </div>

              <div className="space-y-2">
                <p className="text-[#D5DAE2] leading-relaxed">
                  {lang === 'fa' ? selectedDetail.messageFa || selectedDetail.messageEn : selectedDetail.messageEn}
                </p>
                <div className="bg-[#23272F] border border-[#353C46] rounded p-2.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#C9AD7D]">{t('alertsProbableCause')}</div>
                  <div className="text-[11px] text-[#D5DAE2]">{selectedDetail.probableCause}</div>
                </div>
                <div className="bg-[#23272F] border border-[#353C46] rounded p-2.5 space-y-1">
                  <div className="text-[11px] font-semibold text-[#85AFA1]">{t('alertsRecommendedAction')}</div>
                  <div className="text-[11px] text-[#D5DAE2]">{selectedDetail.recommendedAction}</div>
                </div>
              </div>

              {selectedDetail.stackTrace && (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-[#9099A6]">{t('alertsStackTitle')}</div>
                  <pre className="bg-[#202329] border border-[#353C46] rounded p-2.5 text-[10px] font-mono text-[#CF7A83] max-h-36 overflow-auto whitespace-pre-wrap break-all">
                    {selectedDetail.stackTrace}
                  </pre>
                </div>
              )}

              {/* Lifecycle Controls */}
              <div className="space-y-2.5 pt-2 border-t border-[#353C46]">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void updateStatus('acknowledged')}
                    className="px-2.5 py-1 rounded bg-[#C9AD7D]/20 border border-[#C9AD7D]/45 text-[#C9AD7D] text-[11px] font-medium"
                  >
                    {t('alertsAckBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateStatus('resolved')}
                    className="px-2.5 py-1 rounded bg-[#3B6D5F]/30 border border-[#85AFA1]/45 text-[#85AFA1] text-[11px] font-medium flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{t('alertsResolveBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void updateStatus('closed')}
                    className="px-2.5 py-1 rounded bg-[#23272F] border border-[#353C46] text-[#D5DAE2] text-[11px] font-medium"
                  >
                    {t('alertsCloseBtn')}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={assigneeInput}
                    onChange={(e) => setAssigneeInput(e.target.value)}
                    placeholder={t('alertsAssignBtn')}
                    className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2] outline-none"
                  />
                  <select
                    value={statusInput}
                    onChange={(e) => setStatusInput(e.target.value as AlertStatus)}
                    className="bg-[#202329] border border-[#353C46] rounded px-2.5 py-1.5 text-xs text-[#D5DAE2]"
                  >
                    <option value="open">open</option>
                    <option value="acknowledged">acknowledged</option>
                    <option value="assigned">assigned</option>
                    <option value="resolved">resolved</option>
                    <option value="closed">closed</option>
                  </select>
                </div>

                <textarea
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  rows={2}
                  placeholder="Admin investigation notes..."
                  className="w-full bg-[#202329] border border-[#353C46] rounded p-2 text-xs text-[#D5DAE2] outline-none"
                />

                <button
                  type="button"
                  onClick={() => void updateStatus(statusInput)}
                  className="w-full py-1.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-semibold"
                >
                  {t('alertsSaveMetaBtn')}
                </button>
              </div>

              {/* Status History */}
              <div className="space-y-1.5 pt-2 border-t border-[#353C46]">
                <div className="text-[11px] font-semibold text-[#9099A6]">{t('alertsHistoryTitle')}</div>
                <div className="space-y-1 max-h-28 overflow-y-auto">
                  {(selectedDetail.statusHistory || []).map((h, i) => (
                    <div key={i} className="text-[11px] flex items-center justify-between gap-2 text-[#9099A6]">
                      <span className="truncate">
                        <span className="font-mono text-[#89A2CE]">{h.actor}</span> · {h.action} ({h.toStatus})
                      </span>
                      <span className="font-mono text-[10px] shrink-0">{h.at.slice(11, 19)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Notification Channels Matrix & Alert Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="font-semibold text-[#D5DAE2] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#89A2CE]" />
              <span>{t('alertsChannelsTitle')}</span>
            </div>
            {isAdmin && (
              <button
                type="button"
                disabled={savingChannels}
                onClick={() => void saveChannels()}
                className="px-3 py-1 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white text-[11px] font-semibold"
              >
                {t('infraSaveBtn')}
              </button>
            )}
          </div>
          <div className="text-[11px] text-[#9099A6] flex flex-wrap gap-3">
            <span>
              Email Relay: {data?.integrationsConfig.emailConfigured ? 'Configured (Env)' : 'Env Unset'}
            </span>
            <span>·</span>
            <span>
              Telegram Bot: {data?.integrationsConfig.telegramConfigured ? 'Configured (Env)' : 'Env Unset'}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-[#353C46] text-[11px] text-[#9099A6]">
                  <th className="py-1.5 text-start">Severity</th>
                  <th className="py-1.5 text-center">In-App</th>
                  <th className="py-1.5 text-center">SSE</th>
                  <th className="py-1.5 text-center">Email</th>
                  <th className="py-1.5 text-center">Telegram</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#353C46]">
                {channelsDraft.map((ch, idx) => (
                  <tr key={ch.severity}>
                    <td className="py-1.5 font-mono uppercase text-[11px] text-[#D5DAE2]">{ch.severity}</td>
                    {(['inApp', 'sse', 'email', 'telegram'] as const).map((field) => (
                      <td key={field} className="py-1.5 text-center">
                        <input
                          type="checkbox"
                          disabled={!isAdmin}
                          checked={ch[field]}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setChannelsDraft((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, [field]: checked } : row))
                            );
                          }}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[#292E36] border border-[#353C46] rounded-lg p-4 space-y-3">
          <div className="font-semibold text-[#D5DAE2]">{t('alertsRulesTitle')}</div>
          <div className="divide-y divide-[#353C46] max-h-60 overflow-y-auto">
            {(data?.rules || []).map((rule) => (
              <div key={rule.key} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-medium text-[#D5DAE2] truncate">{rule.name}</div>
                  <div className="text-[11px] text-[#9099A6] font-mono tabular-nums">
                    {rule.conditionType} · thr={rule.thresholdValue} · cd={rule.cooldownSec}s · hits={rule.triggeredCount}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => void toggleRule(rule)}
                  className={`px-2.5 py-1 rounded border text-[10px] font-mono shrink-0 ${
                    rule.enabled
                      ? 'text-[#85AFA1] border-[#85AFA1]/35 bg-[#3B6D5F]/20'
                      : 'text-[#9099A6] border-[#353C46] bg-[#23272F]'
                  }`}
                >
                  {rule.enabled ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Deliveries */}
      <div className="bg-[#292E36] border border-[#353C46] rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 bg-[#23272F] border-b border-[#353C46] font-semibold text-[#D5DAE2]">
          {t('alertsDeliveriesTitle')} ({data?.deliveries.length ?? 0})
        </div>
        <div className="divide-y divide-[#353C46] max-h-48 overflow-y-auto">
          {(data?.deliveries || []).slice(0, 15).map((del) => (
            <div key={del.id} className="px-4 py-2 flex items-center justify-between gap-2 text-[11px]">
              <div className="min-w-0 truncate">
                <span className="font-mono text-[#89A2CE] me-2">{del.errorCode}</span>
                <span className="font-mono uppercase text-[#D5DAE2] me-2">[{del.channel}]</span>
                <span className="text-[#9099A6]">{del.detail}</span>
              </div>
              <span className="font-mono text-[#9099A6] shrink-0">
                {del.status} · {del.createdAt.slice(11, 19)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
