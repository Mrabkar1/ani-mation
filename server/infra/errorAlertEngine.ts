import crypto from 'node:crypto';
import {
  checkAllServiceDatabasesHealth,
  getServiceDb,
  listDbConnections,
  writeAuditLog,
} from './dbManager.ts';
import { redactSensitiveText, validateExternalUrl } from './security.ts';

export type ErrorSeverity = 'critical' | 'high' | 'medium' | 'low' | 'warning' | 'info';
export type AlertResolutionStatus = 'open' | 'acknowledged' | 'assigned' | 'resolved' | 'closed';
export type ComponentHealthState = 'healthy' | 'degraded' | 'unavailable';

export interface StatusHistoryEntry {
  at: string;
  actor: string;
  action: string;
  fromStatus: AlertResolutionStatus | null;
  toStatus: AlertResolutionStatus;
  note?: string;
}

export interface ErrorEventRecord {
  id: string;
  errorCode: string;
  fingerprint: string;
  severity: ErrorSeverity;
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
  status: AlertResolutionStatus;
  assignee: string;
  adminNotes: string;
  statusHistory: StatusHistoryEntry[];
  occurrenceCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  metadata: Record<string, unknown>;
}

export interface AlertRuleRecord {
  key: string;
  name: string;
  conditionType: string;
  severity: ErrorSeverity;
  thresholdValue: number;
  cooldownSec: number;
  enabled: boolean;
  triggeredCount: number;
  lastTriggeredAt: string | null;
}

export interface NotificationChannelConfig {
  severity: ErrorSeverity;
  inApp: boolean;
  sse: boolean;
  email: boolean;
  telegram: boolean;
  updatedAt: string;
}

export interface NotificationDeliveryRecord {
  id: string;
  errorId: string;
  errorCode: string;
  channel: 'in_app' | 'sse' | 'email' | 'telegram';
  status: 'sent' | 'failed' | 'not_configured' | 'skipped_cooldown';
  detail: string;
  createdAt: string;
}

export interface SystemHealthModuleStatus {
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
  status: ComponentHealthState;
  metricLabel: string;
  detailEn: string;
  detailFa: string;
}

export interface SystemHealthSnapshot {
  overallStatus: ComponentHealthState;
  checkedAt: string;
  uptimeSeconds: number;
  modules: SystemHealthModuleStatus[];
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
  integrationsConfig: {
    emailConfigured: boolean;
    telegramConfigured: boolean;
  };
}

export interface CaptureErrorInput {
  conditionType: string;
  severity?: ErrorSeverity;
  module: string;
  endpoint?: string;
  method?: string;
  httpStatus?: number | null;
  correlationId?: string;
  requestId?: string;
  userActor?: string;
  messageEn: string;
  messageFa?: string;
  probableCause?: string;
  recommendedAction?: string;
  stackTrace?: string;
  metadata?: Record<string, unknown>;
}

type EventBroadcaster = (type: string, payload: unknown) => void;
let eventBroadcaster: EventBroadcaster | null = null;

export interface TelemetryProviderSnapshot {
  uptimeSeconds: number;
  totalRequests: number;
  totalErrors5xx: number;
  activeSseClients: number;
  cpuPercent: number;
  rssMb: number;
  heapUsedMb: number;
  topRoutes: Array<{
    route: string;
    count: number;
    errors4xx: number;
    errors5xx: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
  }>;
}

let telemetryProvider: (() => TelemetryProviderSnapshot) | null = null;
let lastFrontendHeartbeatAt = Date.now();
let lastOverallHealthState: ComponentHealthState = 'healthy';
const authFailureBuckets = new Map<string, number[]>();

export function registerErrorEngineHooks(hooks: {
  broadcaster?: EventBroadcaster;
  telemetry?: () => TelemetryProviderSnapshot;
}) {
  if (hooks.broadcaster) eventBroadcaster = hooks.broadcaster;
  if (hooks.telemetry) telemetryProvider = hooks.telemetry;
}

export function touchFrontendHeartbeat() {
  lastFrontendHeartbeatAt = Date.now();
}

export function sanitizeLogText(raw: unknown, maxLen = 400): string {
  const s = String(raw ?? '')
    .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return redactSensitiveData(s).slice(0, maxLen);
}

export function redactSensitiveData(raw: unknown): string {
  const text = String(raw ?? '');
  if (!text) return '';
  return redactSensitiveText(text)
    .replace(/kx_live_[0-9A-Za-z\-_]{8,}/g, '[REDACTED_KX_KEY]')
    .replace(/whsec_[0-9A-Za-z\-_]{8,}/g, '[REDACTED_WEBHOOK_SECRET]')
    .replace(/bot\d{6,}:[0-9A-Za-z\-_]{20,}/g, '[REDACTED_TELEGRAM_TOKEN]')
    .replace(
      /(password|passcode|secret|api_?key|authorization|token)\s*[:=]\s*["']?[^\s"',;}]+["']?/gi,
      '$1=[REDACTED]'
    );
}

function defaultProbableCause(conditionType: string, httpStatus: number | null | undefined, module: string): {
  cause: string;
  action: string;
  messageFa: string;
} {
  if (conditionType.startsWith('db.')) {
    return {
      cause: `Database connectivity or SQLite WAL lock failure detected in module "${module}".`,
      action: 'Inspect disk space, database connection settings, and run Database Health Check / Migration.',
      messageFa: 'خطا در ارتباط یا وضعیت پایگاه داده سرویس شناسایی شد.',
    };
  }
  if (conditionType === 'auth.suspicious_activity' || httpStatus === 401 || httpStatus === 403) {
    return {
      cause: 'Repeated unauthorized login attempts, invalid token, or insufficient RBAC privileges.',
      action: 'Review Security Audit Trail, verify credentials/RBAC role, and block abusive IP if needed.',
      messageFa: 'درخواست غیرمجاز یا تلاش مشکوک برای احراز هویت ثبت شد.',
    };
  }
  if (conditionType.startsWith('mcp.')) {
    return {
      cause: 'MCP server timed out, failed SSRF/allowlist validation, or returned a JSON-RPC error.',
      action: 'Probe the MCP server in Control Center and inspect timeout or ACL rules.',
      messageFa: 'ارتباط یا اجرای ابزار در سرور MCP با خطا مواجه شد.',
    };
  }
  if (conditionType.startsWith('ai.')) {
    return {
      cause: 'AI model API request failed, exceeded timeout budget, or provider credentials are unavailable.',
      action: 'Verify GEMINI_API_KEY / provider status in AI Models tab and retry.',
      messageFa: 'پردازش سرویس هوش مصنوعی با خطا یا وقفه زمانی مواجه شد.',
    };
  }
  if (conditionType.startsWith('job.') || conditionType.startsWith('export.')) {
    return {
      cause: 'Background processing pipeline (FFmpeg transcode, Reverse Engineering, or LangGraph DAG) failed.',
      action: 'Inspect job checkpoint logs, codec availability, and media bounds.',
      messageFa: 'اجرای پردازش پس‌زمینه یا خروجی رسانه با خطا متوقف شد.',
    };
  }
  if (conditionType === 'api.high_latency') {
    return {
      cause: 'Endpoint response latency exceeded the configured SLA threshold.',
      action: 'Review top slow routes, CPU/RAM load, and upstream service probes.',
      messageFa: 'زمان پاسخ‌گویی سرویس بیش از آستانه مجاز افزایش یافته است.',
    };
  }
  if (conditionType === 'system.high_resource') {
    return {
      cause: 'Node.js process CPU or RAM usage crossed the configured health threshold.',
      action: 'Inspect active FFmpeg/Reverse-Engineering jobs and SSE stream count.',
      messageFa: 'مصرف منابع پردازنده یا حافظه سرور به محدوده هشدار رسیده است.',
    };
  }
  if (httpStatus === 429) {
    return {
      cause: 'Client exceeded sliding-window API rate limit.',
      action: 'Back off retry cadence or verify automated client loops.',
      messageFa: 'تعداد درخواست‌ها بیش از حد مجاز بوده است؛ لطفاً چند لحظه بعد تلاش کنید.',
    };
  }
  if (httpStatus === 404) {
    return {
      cause: 'Requested API route or resource identifier does not exist.',
      action: 'Verify request path, UUID format, or whether the resource was deleted.',
      messageFa: 'مسیر یا منبع درخواستی یافت نشد.',
    };
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return {
      cause: 'Request payload failed schema validation or contains malformed JSON.',
      action: 'Correct the highlighted input fields and resubmit.',
      messageFa: 'اطلاعات ارسالی نامعتبر یا ناقص است.',
    };
  }
  return {
    cause: `Unhandled runtime failure or unexpected 5xx response inside module "${module}".`,
    action: 'Inspect Error Details with Correlation ID and verify recent changes or upstream dependencies.',
    messageFa: 'خطای داخلی در سرور رخ داد. تیم فنی می‌تواند با شناسه خطا آن را پیگیری کند.',
  };
}

export function seedErrorAlertDefaults(): void {
  const db = getServiceDb('audit_security');
  const now = new Date().toISOString();

  const rules: Array<[string, string, string, ErrorSeverity, number, number]> = [
    ['rule-db-disconnect', 'Database Connection Failure', 'db.connection_failed', 'critical', 1, 60],
    ['rule-http-5xx', 'Server 5xx Exception', 'api.server_error', 'high', 1, 120],
    ['rule-latency', 'High API Latency (>1500ms)', 'api.high_latency', 'warning', 1500, 180],
    ['rule-auth-burst', 'Suspicious Auth / RBAC Failures', 'auth.suspicious_activity', 'high', 3, 300],
    ['rule-mcp-fail', 'MCP Server / Tool Failure', 'mcp.disconnected', 'high', 1, 120],
    ['rule-ai-fail', 'AI Agent / Model Error', 'ai.provider_error', 'high', 1, 120],
    ['rule-job-fail', 'Background Job Failure', 'job.failed', 'high', 1, 120],
    ['rule-resource', 'Elevated CPU / RAM Usage', 'system.high_resource', 'warning', 85, 300],
    ['rule-error-spike', 'Repeated Error Spike', 'system.error_spike', 'critical', 5, 180],
  ];

  const insertRule = db.prepare(`
    INSERT OR IGNORE INTO alert_rules (
      key, name, condition_type, severity, threshold_value, cooldown_sec, enabled, triggered_count
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 0)
  `);
  for (const r of rules) {
    insertRule.run(r[0], r[1], r[2], r[3], r[4], r[5]);
  }

  const channels: Array<[ErrorSeverity, number, number, number, number]> = [
    ['critical', 1, 1, 1, 1],
    ['high', 1, 1, 1, 1],
    ['medium', 1, 1, 0, 0],
    ['low', 1, 0, 0, 0],
    ['warning', 1, 1, 0, 0],
    ['info', 1, 0, 0, 0],
  ];
  const insertChannel = db.prepare(`
    INSERT OR IGNORE INTO notification_channels (
      severity, in_app, sse, email, telegram, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const ch of channels) {
    insertChannel.run(ch[0], ch[1], ch[2], ch[3], ch[4], now);
  }
}

function generateErrorCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `ERR-${datePart}-${randPart}`;
}

function mapErrorRow(row: any, includeSensitive: boolean): ErrorEventRecord {
  let statusHistory: StatusHistoryEntry[] = [];
  let metadata: Record<string, unknown> = {};
  try {
    statusHistory = JSON.parse(row.status_history_json || '[]');
  } catch {
    statusHistory = [];
  }
  try {
    metadata = JSON.parse(row.metadata_json || '{}');
  } catch {
    metadata = {};
  }

  return {
    id: row.id,
    errorCode: row.error_code,
    fingerprint: row.fingerprint,
    severity: row.severity,
    module: row.module,
    endpoint: row.endpoint,
    method: row.method,
    httpStatus: row.http_status ?? null,
    correlationId: row.correlation_id,
    requestId: row.request_id,
    ...(includeSensitive ? { userActor: row.user_actor, stackTrace: row.stack_trace_masked } : {}),
    messageFa: row.message_fa,
    messageEn: row.message_en,
    probableCause: row.probable_cause,
    recommendedAction: row.recommended_action,
    status: row.status,
    assignee: row.assignee || '',
    adminNotes: includeSensitive ? row.admin_notes || '' : '',
    statusHistory,
    occurrenceCount: row.occurrence_count,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    resolvedAt: row.resolved_at ?? null,
    resolvedBy: row.resolved_by ?? null,
    metadata,
  };
}

function getChannelConfigForSeverity(severity: ErrorSeverity): NotificationChannelConfig {
  const db = getServiceDb('audit_security');
  const row = db
    .prepare('SELECT * FROM notification_channels WHERE severity = ?')
    .get(severity) as any;
  if (!row) {
    return {
      severity,
      inApp: true,
      sse: severity === 'critical' || severity === 'high' || severity === 'warning',
      email: severity === 'critical' || severity === 'high',
      telegram: severity === 'critical' || severity === 'high',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    severity: row.severity,
    inApp: Boolean(row.in_app),
    sse: Boolean(row.sse),
    email: Boolean(row.email),
    telegram: Boolean(row.telegram),
    updatedAt: row.updated_at,
  };
}

function recordDelivery(
  errorId: string,
  errorCode: string,
  channel: NotificationDeliveryRecord['channel'],
  status: NotificationDeliveryRecord['status'],
  detail: string
) {
  try {
    const db = getServiceDb('audit_security');
    db.prepare(`
      INSERT INTO notification_deliveries (id, error_id, error_code, channel, status, detail, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      crypto.randomUUID(),
      errorId,
      errorCode,
      channel,
      status,
      sanitizeLogText(detail, 240),
      new Date().toISOString()
    );
  } catch {
    // non-fatal delivery log
  }
}

async function dispatchNotifications(record: ErrorEventRecord, isGroupedSkip: boolean) {
  const policy = getChannelConfigForSeverity(record.severity);

  if (policy.inApp) {
    recordDelivery(
      record.id,
      record.errorCode,
      'in_app',
      isGroupedSkip ? 'skipped_cooldown' : 'sent',
      isGroupedSkip ? `Grouped into existing active alert (x${record.occurrenceCount})` : 'Queued in Notification Center'
    );
  }

  if (policy.sse && eventBroadcaster) {
    // Broadcast sanitized summary only (never raw stack trace or internal actor PII)
    eventBroadcaster('alert.created', {
      id: record.id,
      errorCode: record.errorCode,
      severity: record.severity,
      module: record.module,
      endpoint: record.endpoint,
      messageEn: record.messageEn,
      messageFa: record.messageFa,
      occurrenceCount: record.occurrenceCount,
      status: record.status,
      lastSeenAt: record.lastSeenAt,
    });
    recordDelivery(record.id, record.errorCode, 'sse', 'sent', 'Broadcast to SSE stream subscribers');
  }

  if (isGroupedSkip) {
    return;
  }

  if (policy.telegram) {
    const token = (process.env.ALERT_TELEGRAM_BOT_TOKEN || '').trim();
    const chatId = (process.env.ALERT_TELEGRAM_CHAT_ID || '').trim();
    if (!token || !chatId) {
      recordDelivery(
        record.id,
        record.errorCode,
        'telegram',
        'not_configured',
        'Set ALERT_TELEGRAM_BOT_TOKEN and ALERT_TELEGRAM_CHAT_ID on server env'
      );
    } else {
      try {
        const text = `[Kinetix ${record.severity.toUpperCase()}] ${record.errorCode}\nModule: ${record.module}\nEndpoint: ${record.endpoint || '-'}\n${record.messageEn}`;
        const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 3500) }),
          signal: AbortSignal.timeout(4000),
        });
        recordDelivery(
          record.id,
          record.errorCode,
          'telegram',
          res.ok ? 'sent' : 'failed',
          `Telegram API HTTP ${res.status}`
        );
      } catch (err: any) {
        recordDelivery(
          record.id,
          record.errorCode,
          'telegram',
          'failed',
          sanitizeLogText(err?.message || 'Telegram request failed', 180)
        );
      }
    }
  }

  if (policy.email) {
    const relayUrl = (process.env.ALERT_EMAIL_WEBHOOK_URL || '').trim();
    const recipient = (process.env.ALERT_EMAIL_TO || '').trim();
    if (!relayUrl || !recipient) {
      recordDelivery(
        record.id,
        record.errorCode,
        'email',
        'not_configured',
        'Set ALERT_EMAIL_WEBHOOK_URL and ALERT_EMAIL_TO on server env'
      );
    } else {
      const check = validateExternalUrl(relayUrl, { blockPrivateAlways: true });
      if (!check.ok) {
        recordDelivery(record.id, record.errorCode, 'email', 'failed', `Blocked relay URL: ${check.error}`);
      } else {
        try {
          const res = await fetch(check.normalized, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: recipient,
              subject: `[Kinetix Alert][${record.severity.toUpperCase()}] ${record.errorCode} (${record.module})`,
              errorCode: record.errorCode,
              severity: record.severity,
              module: record.module,
              endpoint: record.endpoint,
              messageEn: record.messageEn,
              messageFa: record.messageFa,
              probableCause: record.probableCause,
              recommendedAction: record.recommendedAction,
              timestamp: record.lastSeenAt,
            }),
            signal: AbortSignal.timeout(4000),
          });
          recordDelivery(
            record.id,
            record.errorCode,
            'email',
            res.ok ? 'sent' : 'failed',
            `Email relay HTTP ${res.status}`
          );
        } catch (err: any) {
          recordDelivery(
            record.id,
            record.errorCode,
            'email',
            'failed',
            sanitizeLogText(err?.message || 'Email dispatch error', 180)
          );
        }
      }
    }
  }
}

export function captureSystemError(input: CaptureErrorInput): ErrorEventRecord | null {
  try {
    const db = getServiceDb('audit_security');
    seedErrorAlertDefaults();

    const now = new Date().toISOString();
    const safeModule = sanitizeLogText(input.module || 'core', 64) || 'core';
    const safeEndpoint = sanitizeLogText(input.endpoint || '', 160);
    const safeMethod = sanitizeLogText(input.method || '', 16).toUpperCase();
    const httpStatus = typeof input.httpStatus === 'number' ? input.httpStatus : null;
    const defaults = defaultProbableCause(input.conditionType, httpStatus, safeModule);

    let severity: ErrorSeverity = input.severity || 'medium';
    if (input.conditionType === 'auth.suspicious_activity') {
      const actorKey = `${sanitizeLogText(input.userActor || 'anonymous', 48)}|${safeEndpoint}`;
      const nowMs = Date.now();
      const recent = (authFailureBuckets.get(actorKey) || []).filter((ts) => nowMs - ts < 300_000);
      recent.push(nowMs);
      authFailureBuckets.set(actorKey, recent);
      const ruleRow = db
        .prepare("SELECT threshold_value, enabled FROM alert_rules WHERE condition_type = 'auth.suspicious_activity'")
        .get() as any;
      const threshold = Number(ruleRow?.threshold_value || 3);
      if (ruleRow?.enabled !== 0 && recent.length >= threshold) {
        severity = 'high';
      } else {
        severity = input.severity || 'warning';
      }
    }

    const fingerprintRaw = `${safeModule}|${input.conditionType}|${httpStatus ?? 'none'}|${safeEndpoint}`;
    const fingerprint = crypto.createHash('sha256').update(fingerprintRaw).digest('hex').slice(0, 20);

    const rule = db
      .prepare('SELECT key, cooldown_sec, enabled, threshold_value FROM alert_rules WHERE condition_type = ?')
      .get(input.conditionType) as any;

    if (rule) {
      db.prepare('UPDATE alert_rules SET triggered_count = triggered_count + 1, last_triggered_at = ? WHERE key = ?').run(
        now,
        rule.key
      );
    }

    const cooldownSec = Number(rule?.cooldown_sec || 120);
    const activeExisting = db
      .prepare(
        "SELECT * FROM error_events WHERE fingerprint = ? AND status IN ('open', 'acknowledged', 'assigned') ORDER BY last_seen_at DESC LIMIT 1"
      )
      .get(fingerprint) as any;

    const safeMessageEn = sanitizeLogText(input.messageEn, 320);
    const safeMessageFa = sanitizeLogText(input.messageFa || defaults.messageFa, 320);
    const safeCause = sanitizeLogText(input.probableCause || defaults.cause, 320);
    const safeAction = sanitizeLogText(input.recommendedAction || defaults.action, 320);
    const safeStack = redactSensitiveData(String(input.stackTrace || '')).slice(0, 4000);
    const safeCorr = sanitizeLogText(input.correlationId || input.requestId || crypto.randomUUID(), 64);
    const safeReqId = sanitizeLogText(input.requestId || safeCorr, 64);
    const safeActor = sanitizeLogText(input.userActor || 'anonymous', 64);

    if (activeExisting) {
      const nextCount = Number(activeExisting.occurrence_count || 1) + 1;
      const lastMs = Date.parse(activeExisting.last_seen_at || '') || 0;
      const withinCooldown = Date.now() - lastMs < cooldownSec * 1000;

      const spikeRule = db
        .prepare("SELECT threshold_value, enabled FROM alert_rules WHERE condition_type = 'system.error_spike'")
        .get() as any;
      const spikeThreshold = Number(spikeRule?.threshold_value || 5);
      let effectiveSeverity: ErrorSeverity = activeExisting.severity;
      let escalated = false;

      if (spikeRule?.enabled !== 0 && nextCount >= spikeThreshold && ['low', 'warning', 'medium'].includes(effectiveSeverity)) {
        effectiveSeverity = 'high';
        escalated = true;
      }

      let history: StatusHistoryEntry[] = [];
      try {
        history = JSON.parse(activeExisting.status_history_json || '[]');
      } catch {
        history = [];
      }
      if (escalated) {
        history.push({
          at: now,
          actor: 'alert-engine',
          action: 'auto_escalated',
          fromStatus: activeExisting.status,
          toStatus: activeExisting.status,
          note: `Occurrence spike (${nextCount} events) escalated severity to ${effectiveSeverity}.`,
        });
      }

      db.prepare(`
        UPDATE error_events SET
          occurrence_count = ?,
          severity = ?,
          correlation_id = ?,
          request_id = ?,
          last_seen_at = ?,
          status_history_json = ?
        WHERE id = ?
      `).run(
        nextCount,
        effectiveSeverity,
        safeCorr,
        safeReqId,
        now,
        JSON.stringify(history.slice(-30)),
        activeExisting.id
      );

      const updatedRow = db.prepare('SELECT * FROM error_events WHERE id = ?').get(activeExisting.id);
      const mapped = mapErrorRow(updatedRow, false);
      void dispatchNotifications(mapped, withinCooldown && !escalated);
      return mapped;
    }

    const id = `err-${crypto.randomUUID().slice(0, 12)}`;
    const errorCode = generateErrorCode();
    const initialHistory: StatusHistoryEntry[] = [
      {
        at: now,
        actor: safeActor,
        action: 'created',
        fromStatus: null,
        toStatus: 'open',
        note: `Captured by ${safeModule} (${input.conditionType})`,
      },
    ];
    const safeMeta = redactSensitiveData(JSON.stringify(input.metadata || {})).slice(0, 2000);

    db.prepare(`
      INSERT INTO error_events (
        id, error_code, fingerprint, severity, module, endpoint, method, http_status,
        correlation_id, request_id, user_actor, message_fa, message_en, probable_cause,
        recommended_action, stack_trace_masked, status, assignee, admin_notes,
        status_history_json, occurrence_count, first_seen_at, last_seen_at, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', '', ?, 1, ?, ?, ?)
    `).run(
      id,
      errorCode,
      fingerprint,
      severity,
      safeModule,
      safeEndpoint,
      safeMethod,
      httpStatus,
      safeCorr,
      safeReqId,
      safeActor,
      safeMessageFa,
      safeMessageEn,
      safeCause,
      safeAction,
      safeStack,
      JSON.stringify(initialHistory),
      now,
      now,
      safeMeta
    );

    const inserted = db.prepare('SELECT * FROM error_events WHERE id = ?').get(id);
    const mapped = mapErrorRow(inserted, false);
    void dispatchNotifications(mapped, false);
    return mapped;
  } catch (err: any) {
    console.error('[Kinetix ErrorEngine] Capture failed:', sanitizeLogText(err?.message));
    return null;
  }
}

export function autoResolveRecoveredAlerts(conditionPrefixOrModules: string[], note: string): number {
  try {
    const db = getServiceDb('audit_security');
    const now = new Date().toISOString();
    const openRows = db
      .prepare("SELECT * FROM error_events WHERE status IN ('open', 'acknowledged')")
      .all() as any[];

    let resolvedCount = 0;
    for (const row of openRows) {
      if (!conditionPrefixOrModules.includes(row.module)) continue;
      if (row.severity !== 'critical' && row.severity !== 'high' && row.severity !== 'warning') continue;
      let history: StatusHistoryEntry[] = [];
      try {
        history = JSON.parse(row.status_history_json || '[]');
      } catch {
        history = [];
      }
      history.push({
        at: now,
        actor: 'auto-recovery',
        action: 'auto_resolved',
        fromStatus: row.status,
        toStatus: 'resolved',
        note: sanitizeLogText(note, 200),
      });
      db.prepare(`
        UPDATE error_events
        SET status = 'resolved', resolved_at = ?, resolved_by = 'auto-recovery', status_history_json = ?
        WHERE id = ?
      `).run(now, JSON.stringify(history.slice(-30)), row.id);
      resolvedCount += 1;
      if (eventBroadcaster) {
        eventBroadcaster('alert.updated', {
          id: row.id,
          errorCode: row.error_code,
          status: 'resolved',
          resolvedBy: 'auto-recovery',
        });
      }
    }
    return resolvedCount;
  } catch {
    return 0;
  }
}

export function updateAlertStatus(params: {
  id: string;
  status: AlertResolutionStatus;
  assignee?: string;
  adminNotes?: string;
  actor: string;
  role: string;
}): { ok: true; alert: ErrorEventRecord } | { ok: false; error: string; status: number } {
  const allowedStatuses: AlertResolutionStatus[] = ['open', 'acknowledged', 'assigned', 'resolved', 'closed'];
  if (!allowedStatuses.includes(params.status)) {
    return { ok: false, error: 'Invalid status transition target.', status: 400 };
  }
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT * FROM error_events WHERE id = ? OR error_code = ?').get(params.id, params.id) as any;
  if (!existing) {
    return { ok: false, error: 'Alert or error record not found.', status: 404 };
  }

  const now = new Date().toISOString();
  let history: StatusHistoryEntry[] = [];
  try {
    history = JSON.parse(existing.status_history_json || '[]');
  } catch {
    history = [];
  }

  const nextAssignee =
    typeof params.assignee === 'string' ? sanitizeLogText(params.assignee, 64) : existing.assignee || '';
  const nextNotes =
    typeof params.adminNotes === 'string' ? redactSensitiveData(params.adminNotes).slice(0, 1200) : existing.admin_notes || '';

  history.push({
    at: now,
    actor: sanitizeLogText(params.actor, 64),
    action: 'status_updated',
    fromStatus: existing.status,
    toStatus: params.status,
    note: nextNotes ? sanitizeLogText(nextNotes, 140) : undefined,
  });

  const isTerminal = params.status === 'resolved' || params.status === 'closed';
  db.prepare(`
    UPDATE error_events SET
      status = ?,
      assignee = ?,
      admin_notes = ?,
      status_history_json = ?,
      resolved_at = ?,
      resolved_by = ?
    WHERE id = ?
  `).run(
    params.status,
    nextAssignee,
    nextNotes,
    JSON.stringify(history.slice(-30)),
    isTerminal ? existing.resolved_at || now : null,
    isTerminal ? sanitizeLogText(params.actor, 64) : null,
    existing.id
  );

  writeAuditLog(
    params.actor,
    params.role,
    'alert.status_update',
    existing.error_code,
    'success',
    `${existing.status} -> ${params.status}`
  );

  const updated = db.prepare('SELECT * FROM error_events WHERE id = ?').get(existing.id);
  const mapped = mapErrorRow(updated, true);

  if (eventBroadcaster) {
    eventBroadcaster('alert.updated', {
      id: mapped.id,
      errorCode: mapped.errorCode,
      status: mapped.status,
      assignee: mapped.assignee,
      severity: mapped.severity,
    });
  }

  return { ok: true, alert: mapped };
}

export function getAlertDetail(id: string, includeSensitive: boolean): ErrorEventRecord | null {
  const db = getServiceDb('audit_security');
  const row = db.prepare('SELECT * FROM error_events WHERE id = ? OR error_code = ?').get(id, id);
  if (!row) return null;
  return mapErrorRow(row, includeSensitive);
}

export function listNotificationChannels(): NotificationChannelConfig[] {
  seedErrorAlertDefaults();
  const db = getServiceDb('audit_security');
  const rows = db.prepare('SELECT * FROM notification_channels').all() as any[];
  const order = new Map<string, number>([
    ['critical', 0],
    ['high', 1],
    ['medium', 2],
    ['warning', 3],
    ['low', 4],
    ['info', 5],
  ]);
  return rows
    .map((r) => ({
      severity: r.severity as ErrorSeverity,
      inApp: Boolean(r.in_app),
      sse: Boolean(r.sse),
      email: Boolean(r.email),
      telegram: Boolean(r.telegram),
      updatedAt: r.updated_at,
    }))
    .sort((a, b) => (order.get(a.severity) ?? 9) - (order.get(b.severity) ?? 9));
}

export function updateNotificationChannels(
  channels: Array<{ severity: ErrorSeverity; inApp: boolean; sse: boolean; email: boolean; telegram: boolean }>,
  actor: string,
  role: string
): NotificationChannelConfig[] {
  seedErrorAlertDefaults();
  const db = getServiceDb('audit_security');
  const now = new Date().toISOString();
  const validSeverities = new Set<ErrorSeverity>(['critical', 'high', 'medium', 'low', 'warning', 'info']);
  const stmt = db.prepare(`
    UPDATE notification_channels
    SET in_app = ?, sse = ?, email = ?, telegram = ?, updated_at = ?
    WHERE severity = ?
  `);

  for (const ch of channels) {
    if (!validSeverities.has(ch.severity)) continue;
    stmt.run(ch.inApp ? 1 : 0, ch.sse ? 1 : 0, ch.email ? 1 : 0, ch.telegram ? 1 : 0, now, ch.severity);
  }
  writeAuditLog(actor, role, 'alerts.channels_updated', 'notification_channels', 'success', `${channels.length} rules`);
  return listNotificationChannels();
}

export function updateAlertRule(params: {
  key: string;
  enabled: boolean;
  thresholdValue?: number;
  cooldownSec?: number;
  actor: string;
  role: string;
}): boolean {
  const db = getServiceDb('audit_security');
  const row = db.prepare('SELECT key, threshold_value, cooldown_sec FROM alert_rules WHERE key = ?').get(params.key) as any;
  if (!row) return false;
  const threshold =
    typeof params.thresholdValue === 'number' && Number.isFinite(params.thresholdValue)
      ? Math.max(1, params.thresholdValue)
      : row.threshold_value;
  const cooldown =
    typeof params.cooldownSec === 'number' && Number.isFinite(params.cooldownSec)
      ? Math.max(10, Math.min(3600, Math.round(params.cooldownSec)))
      : row.cooldown_sec;
  db.prepare('UPDATE alert_rules SET enabled = ?, threshold_value = ?, cooldown_sec = ? WHERE key = ?').run(
    params.enabled ? 1 : 0,
    threshold,
    cooldown,
    params.key
  );
  writeAuditLog(params.actor, params.role, 'alerts.rule_updated', params.key, 'success', `enabled=${params.enabled}`);
  return true;
}

export function getAlertsOverview(
  filters: {
    severity?: string;
    status?: string;
    module?: string;
    window?: string;
    search?: string;
    limit?: number;
  },
  includeSensitive: boolean
) {
  seedErrorAlertDefaults();
  const db = getServiceDb('audit_security');

  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters.severity && filters.severity !== 'all') {
    whereClauses.push('severity = ?');
    params.push(filters.severity);
  }
  if (filters.status && filters.status !== 'all') {
    if (filters.status === 'active') {
      whereClauses.push("status IN ('open', 'acknowledged', 'assigned')");
    } else {
      whereClauses.push('status = ?');
      params.push(filters.status);
    }
  }
  if (filters.module && filters.module !== 'all') {
    whereClauses.push('module = ?');
    params.push(filters.module);
  }
  const windowHours =
    filters.window === '1h' ? 1 : filters.window === '24h' ? 24 : filters.window === '7d' ? 168 : filters.window === '30d' ? 720 : 0;
  if (windowHours > 0) {
    whereClauses.push('last_seen_at >= ?');
    params.push(new Date(Date.now() - windowHours * 3600_000).toISOString());
  }
  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim().slice(0, 80)}%`;
    whereClauses.push('(error_code LIKE ? OR id LIKE ? OR message_en LIKE ? OR message_fa LIKE ? OR endpoint LIKE ? OR module LIKE ?)');
    params.push(q, q, q, q, q, q);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const limit = Math.max(10, Math.min(200, Number(filters.limit || 80)));
  const rows = db
    .prepare(`SELECT * FROM error_events ${whereSql} ORDER BY last_seen_at DESC LIMIT ?`)
    .all(...params, limit) as any[];

  const alerts = rows.map((r) => mapErrorRow(r, includeSensitive));

  // Global summary KPIs
  const summaryRow = db
    .prepare(`
      SELECT
        COUNT(*) AS totalEvents,
        SUM(CASE WHEN status IN ('open', 'acknowledged', 'assigned') THEN 1 ELSE 0 END) AS activeAlerts,
        SUM(CASE WHEN status IN ('open', 'acknowledged', 'assigned') AND severity = 'critical' THEN 1 ELSE 0 END) AS criticalOpen,
        SUM(CASE WHEN status IN ('open', 'acknowledged', 'assigned') AND severity = 'high' THEN 1 ELSE 0 END) AS highOpen,
        SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolvedCount,
        COALESCE(SUM(occurrence_count), 0) AS totalOccurrences
      FROM error_events
    `)
    .get() as any;

  // Hourly trend buckets over last 12 hours
  const twelveHoursAgo = new Date(Date.now() - 12 * 3600_000).toISOString();
  const trendRows = db
    .prepare('SELECT last_seen_at, severity, occurrence_count FROM error_events WHERE last_seen_at >= ?')
    .all(twelveHoursAgo) as any[];

  const bucketMap = new Map<string, { label: string; count: number; criticalHigh: number }>();
  const nowHour = Math.floor(Date.now() / 3600_000) * 3600_000;
  for (let i = 11; i >= 0; i -= 1) {
    const ts = new Date(nowHour - i * 3600_000);
    const key = ts.toISOString().slice(0, 13);
    bucketMap.set(key, { label: `${ts.getUTCHours().toString().padStart(2, '0')}:00`, count: 0, criticalHigh: 0 });
  }
  for (const r of trendRows) {
    const key = String(r.last_seen_at || '').slice(0, 13);
    const b = bucketMap.get(key);
    if (b) {
      b.count += Number(r.occurrence_count || 1);
      if (r.severity === 'critical' || r.severity === 'high') {
        b.criticalHigh += Number(r.occurrence_count || 1);
      }
    }
  }

  const topRecurring = db
    .prepare(
      'SELECT id, error_code, severity, module, endpoint, message_en, message_fa, occurrence_count, status, last_seen_at FROM error_events ORDER BY occurrence_count DESC, last_seen_at DESC LIMIT 8'
    )
    .all() as any[];

  const moduleBreakdown = db
    .prepare(
      "SELECT module, COUNT(*) AS alertCount, SUM(CASE WHEN status IN ('open','acknowledged','assigned') THEN 1 ELSE 0 END) AS openCount FROM error_events GROUP BY module ORDER BY alertCount DESC LIMIT 12"
    )
    .all() as any[];

  const rules = (db.prepare('SELECT * FROM alert_rules ORDER BY key ASC').all() as any[]).map((r) => ({
    key: r.key,
    name: r.name,
    conditionType: r.condition_type,
    severity: r.severity as ErrorSeverity,
    thresholdValue: Number(r.threshold_value),
    cooldownSec: Number(r.cooldown_sec),
    enabled: Boolean(r.enabled),
    triggeredCount: Number(r.triggered_count || 0),
    lastTriggeredAt: r.last_triggered_at ?? null,
  }));

  const deliveries = (
    db.prepare('SELECT * FROM notification_deliveries ORDER BY created_at DESC LIMIT 40').all() as any[]
  ).map((d) => ({
    id: d.id,
    errorId: d.error_id,
    errorCode: d.error_code,
    channel: d.channel,
    status: d.status,
    detail: d.detail,
    createdAt: d.created_at,
  }));

  return {
    summary: {
      totalEvents: Number(summaryRow?.totalEvents || 0),
      activeAlerts: Number(summaryRow?.activeAlerts || 0),
      criticalOpen: Number(summaryRow?.criticalOpen || 0),
      highOpen: Number(summaryRow?.highOpen || 0),
      resolvedCount: Number(summaryRow?.resolvedCount || 0),
      totalOccurrences: Number(summaryRow?.totalOccurrences || 0),
    },
    alerts,
    trend: [...bucketMap.values()],
    topRecurring: topRecurring.map((r) => ({
      id: r.id,
      errorCode: r.error_code,
      severity: r.severity,
      module: r.module,
      endpoint: r.endpoint,
      messageEn: r.message_en,
      messageFa: r.message_fa,
      occurrenceCount: Number(r.occurrence_count || 1),
      status: r.status,
      lastSeenAt: r.last_seen_at,
    })),
    moduleBreakdown: moduleBreakdown.map((m) => ({
      module: m.module,
      alertCount: Number(m.alertCount || 0),
      openCount: Number(m.openCount || 0),
    })),
    rules,
    channels: listNotificationChannels(),
    deliveries,
    integrationsConfig: {
      emailConfigured: Boolean((process.env.ALERT_EMAIL_WEBHOOK_URL || '').trim() && (process.env.ALERT_EMAIL_TO || '').trim()),
      telegramConfigured: Boolean((process.env.ALERT_TELEGRAM_BOT_TOKEN || '').trim() && (process.env.ALERT_TELEGRAM_CHAT_ID || '').trim()),
    },
  };
}

export function purgeExpiredErrorEvents(retentionDays?: number, actor = 'system', role = 'admin'): {
  deletedCount: number;
  retentionDays: number;
} {
  const days = Math.max(1, Math.min(365, Number(retentionDays || process.env.ALERT_RETENTION_DAYS || 30) || 30));
  const cutoffIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const db = getServiceDb('audit_security');

  const delRes = db
    .prepare("DELETE FROM error_events WHERE status IN ('resolved', 'closed') AND last_seen_at < ?")
    .run(cutoffIso);
  db.prepare('DELETE FROM notification_deliveries WHERE created_at < ?').run(cutoffIso);

  // Also keep bounded max table size of 5000 error rows
  db.prepare(
    'DELETE FROM error_events WHERE id NOT IN (SELECT id FROM error_events ORDER BY last_seen_at DESC LIMIT 5000)'
  ).run();

  const deletedCount = Number(delRes.changes || 0);
  writeAuditLog(actor, role, 'alerts.retention_purge', `retention_days=${days}`, 'success', `deleted=${deletedCount}`);
  return { deletedCount, retentionDays: days };
}

export function evaluateSystemHealthSnapshot(options?: {
  upstreamProbes?: {
    fastapi?: { configured: boolean; reachable: boolean; status: string };
    django?: { configured: boolean; reachable: boolean; status: string };
  };
}): SystemHealthSnapshot {
  seedErrorAlertDefaults();
  const dbHealth = checkAllServiceDatabasesHealth();
  const externalDbs = listDbConnections().filter((d) => !d.isBuiltin && d.enabled);
  const failedExtDbs = externalDbs.filter((d) => d.lastStatus === 'unreachable' || d.lastStatus === 'auth_failed');

  if (dbHealth.overallStatus === 'healthy' && failedExtDbs.length === 0) {
    autoResolveRecoveredAlerts(['database'], 'All core service databases responded to health probe.');
  } else if (dbHealth.overallStatus !== 'healthy') {
    captureSystemError({
      conditionType: 'db.connection_failed',
      severity: 'critical',
      module: 'database',
      endpoint: 'sqlite://service-dbs',
      messageEn: 'One or more service databases failed health check.',
      messageFa: 'یک یا چند پایگاه داده سرویس در بررسی سلامت پاسخ ندادند.',
    });
  }

  const telemetry: TelemetryProviderSnapshot = telemetryProvider
    ? telemetryProvider()
    : {
        uptimeSeconds: 0,
        totalRequests: 0,
        totalErrors5xx: 0,
        activeSseClients: 0,
        cpuPercent: 0,
        rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        heapUsedMb: Math.round(process.memoryUsage().heapUsed / (1024 * 1024)),
        topRoutes: [],
      };

  const avgLatencies = telemetry.topRoutes.map((r) => r.avgLatencyMs).filter((v) => v > 0);
  const avgLatencyMs =
    avgLatencies.length > 0 ? Math.round(avgLatencies.reduce((a, b) => a + b, 0) / avgLatencies.length) : 0;
  const errorRatePercent =
    telemetry.totalRequests > 0
      ? Number(((telemetry.totalErrors5xx / telemetry.totalRequests) * 100).toFixed(2))
      : 0;

  // Check MCP servers & AI models & background jobs cleanly
  let mcpServers: any[] = [];
  let aiModels: any[] = [];
  let failedJobsCount = 0;
  let runningJobsCount = 0;
  try {
    const aiDb = getServiceDb('ai_workflows');
    mcpServers = aiDb.prepare('SELECT id, name, enabled, last_status FROM mcp_servers WHERE enabled = 1').all() as any[];
    aiModels = aiDb.prepare('SELECT id, name, enabled, is_default, last_status FROM ai_models WHERE enabled = 1').all() as any[];
    const reFail = aiDb
      .prepare("SELECT COUNT(*) as cnt FROM reverse_eng_jobs WHERE status = 'failed' AND updated_at >= ?")
      .get(new Date(Date.now() - 3600_000).toISOString()) as any;
    const wfFail = aiDb
      .prepare("SELECT COUNT(*) as cnt FROM workflow_runs WHERE status = 'failed' AND updated_at >= ?")
      .get(new Date(Date.now() - 3600_000).toISOString()) as any;
    const reRun = aiDb
      .prepare("SELECT COUNT(*) as cnt FROM reverse_eng_jobs WHERE status IN ('analyzing', 'ingested')")
      .get() as any;
    failedJobsCount = Number(reFail?.cnt || 0) + Number(wfFail?.cnt || 0);
    runningJobsCount = Number(reRun?.cnt || 0);
  } catch {
    // fallback if tables uninitialized
  }

  const downMcps = mcpServers.filter((m) => m.last_status === 'unreachable' || m.last_status === 'error');
  const mcpStatus: ComponentHealthState =
    mcpServers.length === 0
      ? 'degraded'
      : downMcps.length === mcpServers.length
      ? 'unavailable'
      : downMcps.length > 0
      ? 'degraded'
      : 'healthy';
  if (mcpStatus === 'healthy') {
    autoResolveRecoveredAlerts(['mcp'], 'Enabled MCP servers recovered to healthy state.');
  }

  const upstreamFastapi = options?.upstreamProbes?.fastapi;
  const upstreamDjango = options?.upstreamProbes?.django;
  const upstreamDown =
    (upstreamFastapi?.configured && !upstreamFastapi.reachable) ||
    (upstreamDjango?.configured && !upstreamDjango.reachable);
  const failedModels = aiModels.filter((m) => m.last_status === 'error' || m.last_status === 'unreachable');
  const extServiceStatus: ComponentHealthState = upstreamDown
    ? 'degraded'
    : failedModels.length > 0 && failedModels.length === aiModels.length
    ? 'unavailable'
    : failedModels.length > 0
    ? 'degraded'
    : 'healthy';

  const cpuStatus: ComponentHealthState =
    telemetry.cpuPercent > 95 ? 'unavailable' : telemetry.cpuPercent > 80 ? 'degraded' : 'healthy';
  const ramStatus: ComponentHealthState =
    telemetry.rssMb > 2048 ? 'unavailable' : telemetry.rssMb > 1200 ? 'degraded' : 'healthy';
  const responseStatus: ComponentHealthState =
    avgLatencyMs > 3000 ? 'unavailable' : avgLatencyMs > 1200 ? 'degraded' : 'healthy';
  const errorRateStatus: ComponentHealthState =
    errorRatePercent > 15 ? 'unavailable' : errorRatePercent > 4 ? 'degraded' : 'healthy';
  const apiAvailStatus: ComponentHealthState =
    errorRatePercent > 40 ? 'unavailable' : errorRatePercent > 8 ? 'degraded' : 'healthy';
  const jobsStatus: ComponentHealthState =
    failedJobsCount >= 5 ? 'unavailable' : failedJobsCount > 0 ? 'degraded' : 'healthy';
  const feHeartbeatAgeSec = Math.round((Date.now() - lastFrontendHeartbeatAt) / 1000);
  const frontendStatus: ComponentHealthState = feHeartbeatAgeSec > 300 ? 'degraded' : 'healthy';

  const auditDb = getServiceDb('audit_security');
  const openStats = auditDb
    .prepare(
      "SELECT COUNT(*) AS openAlerts, SUM(CASE WHEN severity = 'critical' THEN 1 ELSE 0 END) AS critOpen FROM error_events WHERE status IN ('open','acknowledged','assigned')"
    )
    .get() as any;
  const openAlertsCount = Number(openStats?.openAlerts || 0);
  const criticalOpenCount = Number(openStats?.critOpen || 0);

  const backendStatus: ComponentHealthState =
    dbHealth.overallStatus === 'unavailable' || criticalOpenCount > 3
      ? 'unavailable'
      : criticalOpenCount > 0 || dbHealth.overallStatus === 'degraded'
      ? 'degraded'
      : 'healthy';

  const modules: SystemHealthModuleStatus[] = [
    {
      key: 'backend',
      status: backendStatus,
      metricLabel: `${telemetry.uptimeSeconds}s uptime`,
      detailEn: `Express API + Worker Control Plane (${criticalOpenCount} critical open alerts)`,
      detailFa: `هسته بک‌اند فعال (${criticalOpenCount} هشدار بحرانی باز)`,
    },
    {
      key: 'frontend',
      status: frontendStatus,
      metricLabel: feHeartbeatAgeSec < 60 ? 'Active' : `${feHeartbeatAgeSec}s idle`,
      detailEn: `Browser telemetry heartbeat ${feHeartbeatAgeSec}s ago`,
      detailFa: `آخرین وضعیت رابط کاربری (${feHeartbeatAgeSec} ثانیه پیش)`,
    },
    {
      key: 'database',
      status: failedExtDbs.length > 0 && dbHealth.overallStatus === 'healthy' ? 'degraded' : dbHealth.overallStatus,
      metricLabel: `${dbHealth.databases.filter((d) => d.status === 'healthy').length}/${dbHealth.databases.length} WAL DBs`,
      detailEn: `SQLite WAL isolated DBs (${Math.max(...dbHealth.databases.map((d) => d.latencyMs), 0)}ms probe)`,
      detailFa: 'دیتابیس‌های مجزای SQLite WAL متصل و سالم هستند',
    },
    {
      key: 'apiAvailability',
      status: apiAvailStatus,
      metricLabel: `${Math.max(0, 100 - errorRatePercent).toFixed(1)}%`,
      detailEn: `${telemetry.totalRequests} handled requests`,
      detailFa: `${telemetry.totalRequests} درخواست پردازش‌شده`,
    },
    {
      key: 'responseTime',
      status: responseStatus,
      metricLabel: `${avgLatencyMs} ms`,
      detailEn: 'Mean API route response time',
      detailFa: 'میانگین زمان پاسخ‌گویی اندپوینت‌ها',
    },
    {
      key: 'errorRate',
      status: errorRateStatus,
      metricLabel: `${errorRatePercent}% (${telemetry.totalErrors5xx} 5xx)`,
      detailEn: '5xx responses over handled HTTP traffic',
      detailFa: 'نرخ خطای سرور در کل ترافیک API',
    },
    {
      key: 'cpuUsage',
      status: cpuStatus,
      metricLabel: `${telemetry.cpuPercent}%`,
      detailEn: 'Node.js event-loop CPU utilization',
      detailFa: 'میزان مصرف پردازنده فرآیند سرور',
    },
    {
      key: 'ramUsage',
      status: ramStatus,
      metricLabel: `${telemetry.rssMb} MB RSS`,
      detailEn: `Heap ${telemetry.heapUsedMb} MB used`,
      detailFa: `حافظه Heap مصرفی: ${telemetry.heapUsedMb} مگابایت`,
    },
    {
      key: 'backgroundJobs',
      status: jobsStatus,
      metricLabel: `${runningJobsCount} active · ${failedJobsCount} failed (1h)`,
      detailEn: 'FFmpeg transcode, Reverse Engineering & LangGraph jobs',
      detailFa: 'وضعیت پردازش‌های پس‌زمینه و صف وظایف',
    },
    {
      key: 'mcpConnections',
      status: mcpStatus,
      metricLabel: `${mcpServers.length - downMcps.length}/${mcpServers.length} online`,
      detailEn: 'Native & external MCP JSON-RPC servers',
      detailFa: 'اتصالات سرورهای MCP داخلی و خارجی',
    },
    {
      key: 'externalServices',
      status: extServiceStatus,
      metricLabel: `${aiModels.length} AI models`,
      detailEn: upstreamDown
        ? 'Configured external upstream service unreachable'
        : 'AI providers & external service connectors',
      detailFa: upstreamDown ? 'عدم دسترسی به یکی از سرویس‌های خارجی' : 'وضعیت سرویس‌های خارجی و مدل‌های AI',
    },
  ];

  const hasUnavailable = modules.some((m) => m.status === 'unavailable');
  const hasDegraded = modules.some((m) => m.status === 'degraded');
  const overallStatus: ComponentHealthState = hasUnavailable
    ? 'unavailable'
    : hasDegraded
    ? 'degraded'
    : 'healthy';

  if (overallStatus !== lastOverallHealthState) {
    lastOverallHealthState = overallStatus;
    if (eventBroadcaster) {
      eventBroadcaster('health.changed', {
        overallStatus,
        checkedAt: new Date().toISOString(),
        openAlertsCount,
      });
    }
  }

  return {
    overallStatus,
    checkedAt: new Date().toISOString(),
    uptimeSeconds: telemetry.uptimeSeconds,
    modules,
    metrics: {
      cpuPercent: telemetry.cpuPercent,
      rssMb: telemetry.rssMb,
      heapUsedMb: telemetry.heapUsedMb,
      totalRequests: telemetry.totalRequests,
      totalErrors5xx: telemetry.totalErrors5xx,
      errorRatePercent,
      avgLatencyMs,
      activeSseClients: telemetry.activeSseClients,
      openAlertsCount,
      criticalOpenCount,
    },
    integrationsConfig: {
      emailConfigured: Boolean((process.env.ALERT_EMAIL_WEBHOOK_URL || '').trim() && (process.env.ALERT_EMAIL_TO || '').trim()),
      telegramConfigured: Boolean((process.env.ALERT_TELEGRAM_BOT_TOKEN || '').trim() && (process.env.ALERT_TELEGRAM_CHAT_ID || '').trim()),
    },
  };
}
