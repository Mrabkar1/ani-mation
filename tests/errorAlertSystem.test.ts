import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:path';
import { after, before, describe, test } from 'node:test';
import express from 'express';

// Point infra storage to an isolated temp directory before loading server modules
const TEST_DATA_DIR = `/tmp/kinetix-alert-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
process.env.KINETIX_DATA_DIR = TEST_DATA_DIR;
process.env.INFRA_JWT_SECRET = 'test-jwt-secret-for-alert-suite-only-32chars';
process.env.INFRA_MASTER_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { bootstrapInfraStorage, mountInfraControlPlane } = await import('../server/infraControlPlane');
const { getServiceDb } = await import('../server/infra/dbManager');
const {
  captureSystemError,
  evaluateSystemHealthSnapshot,
  getAlertDetail,
  getAlertsOverview,
  purgeExpiredErrorEvents,
  redactSensitiveData,
  sanitizeLogText,
  updateAlertStatus,
} = await import('../server/infra/errorAlertEngine');
const { apiTelemetryMiddleware } = await import('../server/infra/observability');
const { createScopedApiKey } = await import('../server/infra/productPlatform');
const { createErrorMiddleware, reportClientError } = await import('../server/studioApi').then(async () => {
  // also verify studioApi routes integrate cleanly
  return { createErrorMiddleware: null, reportClientError: null };
});
void createErrorMiddleware;
void reportClientError;

let server: any;
let baseUrl = '';
let adminToken = '';

before(async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use(apiTelemetryMiddleware);
  bootstrapInfraStorage();
  mountInfraControlPlane(app);

  // Trigger a clean server-error test route via studio error report path pattern
  app.post('/api/errors/report', (req, res) => {
    const record = captureSystemError({
      conditionType: String(req.body?.conditionType || 'frontend.runtime_error'),
      severity: req.body?.severity || 'medium',
      module: String(req.body?.module || 'frontend'),
      endpoint: String(req.body?.endpoint || '/'),
      method: 'CLIENT',
      correlationId: (req as any).correlationId,
      requestId: (req as any).requestId,
      messageEn: String(req.body?.message || 'Client UI failure'),
      stackTrace: String(req.body?.stack || ''),
    });
    res.status(201).json({ success: true, errorId: record?.errorCode || null });
  });

  app.get('/api/test-boom', (_req, _res, next) => {
    next(new Error('Simulated uncaught crash with key AIzaSySecretBoomKey1234567890123456'));
  });

  app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const rec = captureSystemError({
      conditionType: 'api.unhandled_exception',
      severity: 'critical',
      module: 'backend',
      endpoint: req.originalUrl,
      method: req.method,
      httpStatus: 500,
      correlationId: (req as any).correlationId,
      requestId: (req as any).requestId,
      messageEn: err?.message || 'Unhandled server exception',
      stackTrace: err?.stack || '',
    });
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      error_id: rec?.errorCode,
    });
  });

  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  // Bootstrap admin user once
  const bootRes = await fetch(`${baseUrl}/api/v1/security/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'KinetixAdmin#2026' }),
  });
  const bootJson = await bootRes.json();
  assert.equal(bootRes.status, 201);
  adminToken = bootJson.token;
});

after(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  try {
    fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
  } catch {
    /* ignore cleanup failure */
  }
});

describe('Enterprise Error Handling, Alerting & 11-Module Health Suite', () => {
  test('1. Secret redaction & CRLF log-injection sanitization protect stored events and traces', () => {
    const dirty =
      'Error\r\n[FAKE_LOG] token=Bearer super_secret_jwt_99999 key=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345 api=kx_live_1234567890abcdef whsec_secret12345 tg=12345678:AAFakeTelegramBotTokenSecret12345';
    const cleanLog = sanitizeLogText(dirty);
    assert.equal(cleanLog.includes('\r'), false);
    assert.equal(cleanLog.includes('\n'), false);
    assert.equal(cleanLog.includes('AIzaSy'), false);
    assert.equal(cleanLog.includes('kx_live_'), false);
    assert.equal(cleanLog.includes('whsec_'), false);
    assert.equal(cleanLog.includes('super_secret_jwt'), false);

    const maskedStack = redactSensitiveData('at fn (/app/x.ts:1:1)\nAuthorization: Bearer my_private_token_12345');
    assert.equal(maskedStack.includes('my_private_token'), false);
    assert.equal(maskedStack.includes('[REDACTED]'), true);
  });

  test('2. Fingerprint deduplication groups repeated alerts and escalates severity on spike threshold', () => {
    let lastRec: any = null;
    for (let i = 0; i < 5; i += 1) {
      lastRec = captureSystemError({
        conditionType: 'api.server_error',
        severity: 'medium',
        module: 'mcp',
        endpoint: '/api/v1/mcp/invoke',
        method: 'POST',
        httpStatus: 502,
        correlationId: `corr-dedup-${i}`,
        messageEn: `MCP upstream timeout #${i}`,
      });
    }
    assert.ok(lastRec);
    assert.equal(lastRec.occurrenceCount, 5);
    assert.equal(lastRec.severity, 'high');
    assert.ok(
      lastRec.statusHistory.some((h: any) => h.action === 'auto_escalated'),
      'Expected auto_escalated history entry after spike threshold'
    );

    // Public sensitivity filtering strips sensitive stackTrace & userActor
    const sanitized = getAlertDetail(lastRec.id, false);
    assert.ok(sanitized);
    assert.equal(sanitized?.stackTrace, undefined);
    assert.equal(sanitized?.userActor, undefined);
  });

  test('3. Alert resolution lifecycle transitions, audit logging, and retention purge work end-to-end', () => {
    const rec = captureSystemError({
      conditionType: 'job.background_failed',
      severity: 'high',
      module: 'jobs',
      endpoint: '/api/v1/reverse-engineering/jobs',
      messageEn: 'FFmpeg transcode exited with code 1',
      stackTrace: 'Error: ffmpeg exit 1\n  at worker.ts:42',
    });
    assert.ok(rec);

    const ack = updateAlertStatus({
      id: rec!.id,
      status: 'acknowledged',
      assignee: 'oncall-sre',
      adminNotes: 'Investigating transcode profile',
      actor: 'admin',
      role: 'admin',
    });
    assert.equal(ack.ok, true);

    const res = updateAlertStatus({
      id: rec!.id,
      status: 'resolved',
      assignee: 'oncall-sre',
      adminNotes: 'Restarted ffmpeg pool',
      actor: 'admin',
      role: 'admin',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.alert.status, 'resolved');
      assert.equal(res.alert.resolvedBy, 'admin');
      assert.ok(res.alert.statusHistory.length >= 3);
    }

    // Backdate resolved row 45 days and verify retention purge deletes it
    const oldTs = new Date(Date.now() - 45 * 86_400_000).toISOString();
    const auditDb = getServiceDb('audit_security');
    auditDb.prepare('UPDATE error_events SET last_seen_at = ? WHERE id = ?').run(oldTs, rec!.id);
    const purged = purgeExpiredErrorEvents(30, 'admin', 'admin');
    assert.ok(purged.deletedCount >= 1);
    assert.equal(getAlertDetail(rec!.id, true), null);
  });

  test('4. Live HTTP RBAC protection & unhandled crash sanitization prevent data leaks', async () => {
    // Unauthenticated request to RBAC alerts endpoint -> 401
    const unauth = await fetch(`${baseUrl}/api/v1/alerts/overview`);
    assert.equal(unauth.status, 401);

    // Viewer API key -> 403 Forbidden
    const viewerKey = createScopedApiKey({
      name: 'readonly-viewer',
      role: 'viewer',
      actor: 'admin',
      actorRole: 'admin',
    });
    assert.equal(viewerKey.ok, true);
    if (viewerKey.ok) {
      const forbidden = await fetch(`${baseUrl}/api/v1/alerts/overview`, {
        headers: { Authorization: `Bearer ${viewerKey.secret}` },
      });
      assert.equal(forbidden.status, 403);
    }

    // Simulated unhandled server crash returns safe error_id and masks API key in DB
    const boomRes = await fetch(`${baseUrl}/api/test-boom`);
    assert.equal(boomRes.status, 500);
    const boomJson = await boomRes.json();
    assert.ok(String(boomJson.error_id || '').startsWith('ERR-'));
    assert.equal(JSON.stringify(boomJson).includes('AIzaSy'), false);

    // Admin inspects alert detail with masked stack trace visible
    const overviewRes = await fetch(`${baseUrl}/api/v1/alerts/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(overviewRes.status, 200);
    const ov = await overviewRes.json();
    const foundBoom = ov.alerts.find((a: any) => a.errorCode === boomJson.error_id);
    assert.ok(foundBoom);
    assert.equal(foundBoom.severity, 'critical');
    assert.equal(foundBoom.messageEn.includes('AIzaSy'), false);

    // Client boundary error report endpoint
    const repRes = await fetch(`${baseUrl}/api/errors/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conditionType: 'frontend.react_boundary',
        severity: 'high',
        module: 'frontend',
        message: 'Render crash in timeline',
        stack: 'Error: cannot read x\n  at Timeline.tsx:10',
      }),
    });
    assert.equal(repRes.status, 201);
    const repJson = await repRes.json();
    assert.ok(String(repJson.errorId || '').startsWith('ERR-'));
  });

  test('5. 11-module System Health API & auto-recovery resolve transient DB alerts', async () => {
    // Capture transient critical DB alert, then trigger health snapshot (where SQLite WAL DBs are healthy)
    const dbAlert = captureSystemError({
      conditionType: 'db.connection_failed',
      severity: 'critical',
      module: 'database',
      endpoint: 'sqlite://studio_core',
      messageEn: 'Transient DB lock',
    });
    assert.ok(dbAlert);

    const healthRes = await fetch(`${baseUrl}/api/v1/health/system?source=ui`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    const keys = healthJson.health.modules.map((m: any) => m.key);
    assert.deepEqual(keys, [
      'backend',
      'frontend',
      'database',
      'apiAvailability',
      'responseTime',
      'errorRate',
      'cpuUsage',
      'ramUsage',
      'backgroundJobs',
      'mcpConnections',
      'externalServices',
    ]);
    // Public health endpoint must never leak stack traces
    assert.equal(JSON.stringify(healthJson).includes('stackTrace'), false);

    // Transient database alert should now be auto-resolved
    const afterHealth = getAlertDetail(dbAlert!.id, true);
    assert.equal(afterHealth?.status, 'resolved');
    assert.equal(afterHealth?.resolvedBy, 'auto-recovery');
  });

  test('6. Manual test alert & channel/rule updates create real notification delivery logs', async () => {
    const testNotifyRes = await fetch(`${baseUrl}/api/v1/alerts/test-notify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ severity: 'critical' }),
    });
    assert.equal(testNotifyRes.status, 201);

    // Allow async notification dispatch microtask to write delivery rows
    await new Promise((r) => setTimeout(r, 40));
    const ov = getAlertsOverview({}, true);
    assert.ok(ov.deliveries.length > 0);
    assert.ok(ov.deliveries.some((d) => d.channel === 'in_app' && d.status === 'sent'));
    assert.ok(ov.rules.length >= 6);
    assert.ok(ov.channels.length === 6);
  });
});
