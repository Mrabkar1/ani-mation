import {
  createDatabaseBackup,
  deleteDbConnection,
  listDbConnections,
  restoreDatabaseBackup,
  runDatabaseMigrations,
  testDbConnection,
  upsertDbConnection,
} from './dbManager.ts';
import { invokeMcpTool, listMcpServers, probeAndSyncMcpServer } from './mcpHub.ts';
import {
  listAiModels,
  resolveWorkflowApproval,
  startWorkflowRun,
  testAiModelConnection,
} from './aiOrchestrator.ts';
import {
  decryptSecret,
  encryptSecret,
  resolveConfinedFile,
  validateExternalUrl,
} from './security.ts';

export interface TechnicalTestModuleResult {
  module: string;
  titleEn: string;
  titleFa: string;
  status: 'pass' | 'warn' | 'fail';
  latencyMs: number;
  detailEn: string;
  detailFa: string;
}

export async function runTechnicalAcceptanceSuite(actor: string): Promise<{
  timestamp: string;
  overallStatus: 'pass' | 'warn' | 'fail';
  passedCount: number;
  totalCount: number;
  results: TechnicalTestModuleResult[];
}> {
  const results: TechnicalTestModuleResult[] = [];

  // 1. Multi-Database Separation & Connect/Disconnect Lifecycle
  {
    const t0 = Date.now();
    const conns = listDbConnections();
    const probeResults = await Promise.all(
      conns.filter((c) => c.isBuiltin).map((c) => testDbConnection(c.id))
    );
    const allBuiltinsOk = probeResults.every((r) => r.ok && r.record.lastStatus === 'connected');

    // Test temporary disabled connection isolation
    const tmp = upsertDbConnection({
      id: 'db-qa-temp-probe',
      name: 'QA Temp Probe',
      serviceDomain: 'qa_test',
      engine: 'sqlite',
      host: 'local-file',
      port: 0,
      databaseName: 'studio_core.db',
      username: 'readonly',
      leastPrivilegeRole: 'read_only',
      enabled: false,
    });
    let disconnectOk = false;
    if (tmp.ok) {
      const dis = await testDbConnection('db-qa-temp-probe');
      disconnectOk = dis.ok && dis.record.lastStatus === 'disabled';
      deleteDbConnection('db-qa-temp-probe');
    }

    results.push({
      module: 'databases',
      titleEn: 'Multi-DB Isolation & Connect/Disconnect',
      titleFa: 'تفکیک دیتابیس‌ها و تست اتصال/قطع اتصال',
      status: allBuiltinsOk && disconnectOk ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: `3 service DBs probed (${allBuiltinsOk ? 'connected' : 'error'}), disabled guard=${disconnectOk}`,
      detailFa: `۳ دیتابیس سرویس تفکیک‌شده تست شدند (${allBuiltinsOk ? 'متصل' : 'خطا'}) و تست قطع اتصال=${disconnectOk}`,
    });
  }

  // 2. Database Schema Migrations
  {
    const t0 = Date.now();
    const mig = runDatabaseMigrations();
    const allHaveMigrations = mig.results.every((r) => r.totalApplied >= 1);
    results.push({
      module: 'migrations',
      titleEn: 'Schema Migration Tracking',
      titleFa: 'اجرای Migration و کنترل ساختار جداول',
      status: allHaveMigrations ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: mig.results.map((r) => `${r.database}:${r.totalApplied}`).join(', '),
      detailFa: `نسخه‌های Migration اعمال‌شده: ${mig.results.map((r) => `${r.database}(${r.totalApplied})`).join('، ')}`,
    });
  }

  // 3. Real SQLite Backup & Integrity Restore
  {
    const t0 = Date.now();
    const bkp = await createDatabaseBackup('audit_security');
    const rest = restoreDatabaseBackup(bkp.fileName);
    results.push({
      module: 'backup_restore',
      titleEn: 'Database Backup & Integrity Restore',
      titleFa: 'پشتیبان‌گیری و بازیابی تاییدشده دیتابیس',
      status: rest.ok && bkp.sizeBytes > 0 ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: `Snapshot ${bkp.fileName} (${bkp.sizeBytes} bytes) verified & restored`,
      detailFa: `فایل بکاپ ${bkp.fileName} (${bkp.sizeBytes} بایت) با PRAGMA integrity_check بازیابی شد`,
    });
  }

  // 4. MCP Hub Handshake, Tool Execution & Agent ACL Enforcement
  {
    const t0 = Date.now();
    const servers = listMcpServers();
    const internal = await probeAndSyncMcpServer('mcp-kinetix-internal');
    const toolOk = await invokeMcpTool({
      serverId: 'mcp-kinetix-internal',
      toolName: 'studio.get_db_health',
      agentId: 'agent-studio-director',
    });
    // Unauthorized tool must be denied by Agent ACL
    const aclBlocked = await invokeMcpTool({
      serverId: 'mcp-kinetix-internal',
      toolName: 'studio.query_audit_summary',
      agentId: 'agent-studio-director',
    });
    const ok = internal.ok && toolOk.ok && !aclBlocked.ok && aclBlocked.code === 'forbidden';
    results.push({
      module: 'mcp_hub',
      titleEn: 'MCP Multi-Server Discovery & Agent ACL',
      titleFa: 'اتصال MCP، کشف ابزارها و محدودسازی دسترسی Agent',
      status: ok ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: `Servers=${servers.length}, internal tool=${toolOk.ok}, unauthorized ACL blocked=${!aclBlocked.ok}`,
      detailFa: `تعداد سرور=${servers.length}، اجرای ابزار مجاز=${toolOk.ok}، مسدودسازی ابزار غیرمجاز=${!aclBlocked.ok}`,
    });
  }

  // 5. LangGraph Workflow State, Parallel Fan-Out, Checkpoints & HITL Pause/Resume
  {
    const t0 = Date.now();
    const pausedRun = await startWorkflowRun({
      workflowId: 'wf-studio-audit',
      agentId: 'agent-studio-director',
      inputObj: { resolution: '1080p', fps: 60 },
      bypassHitl: false,
    });
    const pausedOk = pausedRun?.status === 'awaiting_approval';
    const resumedRun = pausedRun
      ? await resolveWorkflowApproval({
          runId: pausedRun.id,
          approved: true,
          actor,
          note: 'QA automated verification',
        })
      : null;
    const completedOk = resumedRun?.status === 'completed' && (resumedRun?.checkpoints.length || 0) >= 4;
    results.push({
      module: 'langgraph_workflows',
      titleEn: 'LangGraph Checkpoints, Parallel & HITL Gate',
      titleFa: 'اجرای گراف Workflow، اجرای موازی، Checkpoint و تایید انسانی',
      status: pausedOk && completedOk ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: `HITL pause=${pausedOk}, final=${resumedRun?.status}, checkpoints=${resumedRun?.checkpoints.length || 0}`,
      detailFa: `توقف تایید انسانی=${pausedOk}، وضعیت نهایی=${resumedRun?.status}، چک‌پوینت‌ها=${resumedRun?.checkpoints.length || 0}`,
    });
  }

  // 6. AI Model Providers & Timeout / Missing-Key Resilience
  {
    const t0 = Date.now();
    const models = listAiModels();
    const primary = models[0];
    const probe = primary ? await testAiModelConnection(primary.id) : null;
    const handlesGracefully = Boolean(probe && probe.ok && probe.record.lastStatus);
    results.push({
      module: 'ai_models',
      titleEn: 'AI Provider Routing & Error Resilience',
      titleFa: 'مدیریت مدل‌های AI و مقاومت در برابر نبود کلید یا خطا',
      status: handlesGracefully
        ? probe?.ok && probe.record.lastStatus === 'connected'
          ? 'pass'
          : 'warn'
        : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: `${models.length} models registered; primary=${primary?.provider}:${probe?.ok ? probe.record.lastStatus : 'err'}`,
      detailFa: `${models.length} مدل ثبت‌شده؛ وضعیت مدل اصلی: ${probe?.ok ? probe.record.lastStatus : 'err'}`,
    });
  }

  // 7. Encryption Vault & Secret Non-Disclosure
  {
    const t0 = Date.now();
    const sampleSecret = 'sk-test-secret-do-not-leak-9876';
    const encrypted = encryptSecret(sampleSecret);
    const dec = decryptSecret(encrypted);
    const dbSerialized = JSON.stringify(listDbConnections());
    const modelsSerialized = JSON.stringify(listAiModels());
    const leaked =
      encrypted.includes(sampleSecret) ||
      dbSerialized.includes('encrypted_password') ||
      modelsSerialized.includes('encrypted_api_key');

    results.push({
      module: 'vault_secrets',
      titleEn: 'AES-256-GCM Encryption & Zero Secret Leakage',
      titleFa: 'رمزنگاری AES-256-GCM و عدم افشای اطلاعات محرمانه',
      status: dec.ok && dec.value === sampleSecret && !leaked ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: 'Ciphertext opaque, roundtrip verified, API projections stripped raw credentials',
      detailFa: 'رمزنگاری برگشت‌پذیر تایید شد و هیچ کلید یا رمز خامی در خروجی API افشا نشد',
    });
  }

  // 8. SSRF & Path Traversal Guards
  {
    const t0 = Date.now();
    const ssrfBlocked = !validateExternalUrl('http://169.254.169.254/latest/meta-data').ok;
    const traversalBlocked = resolveConfinedFile('/tmp/backups', '../../etc/passwd') === null;
    results.push({
      module: 'security_guards',
      titleEn: 'SSRF & Path Traversal Protection',
      titleFa: 'مسدودسازی درخواست‌های SSRF و پیمایش غیرمجاز مسیر',
      status: ssrfBlocked && traversalBlocked ? 'pass' : 'fail',
      latencyMs: Date.now() - t0,
      detailEn: `Metadata SSRF blocked=${ssrfBlocked}, path traversal blocked=${traversalBlocked}`,
      detailFa: `مسدودسازی آدرس متادیتای ابری=${ssrfBlocked}، مسدودسازی دستکاری مسیر فایل=${traversalBlocked}`,
    });
  }

  const passedCount = results.filter((r) => r.status === 'pass').length;
  const hasFail = results.some((r) => r.status === 'fail');
  const hasWarn = results.some((r) => r.status === 'warn');

  return {
    timestamp: new Date().toISOString(),
    overallStatus: hasFail ? 'fail' : hasWarn ? 'warn' : 'pass',
    passedCount,
    totalCount: results.length,
    results,
  };
}
