import crypto from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  createDatabaseBackup,
  deleteDbConnection,
  getServiceDb,
  initializeDatabases,
  listAuditLogs,
  listDatabaseBackups,
  listDbConnections,
  restoreDatabaseBackup,
  runDatabaseMigrations,
  ServiceDbKey,
  testDbConnection,
  upsertDbConnection,
  writeAuditLog,
} from './infra/dbManager.ts';
import {
  deleteMcpServer,
  invokeMcpTool,
  listMcpLogs,
  listMcpServers,
  probeAndSyncMcpServer,
  seedInternalMcpServer,
  upsertMcpServer,
} from './infra/mcpHub.ts';
import {
  listAiAgents,
  listAiModels,
  listWorkflowDefinitions,
  listWorkflowRuns,
  resolveWorkflowApproval,
  seedAiModelsAgentsAndWorkflows,
  startWorkflowRun,
  subscribeInfraEvents,
  testAiModelConnection,
  upsertAiAgent,
  upsertAiModel,
} from './infra/aiOrchestrator.ts';
import { runTechnicalAcceptanceSuite } from './infra/acceptanceSuite.ts';
import {
  AuthPrincipal,
  hashPassword,
  hasRoleAtLeast,
  InfraRole,
  signInfraToken,
  timingSafeEqualsText,
  verifyInfraToken,
  verifyPassword,
} from './infra/security.ts';

declare global {
  namespace Express {
    interface Request {
      infraPrincipal?: AuthPrincipal | null;
    }
  }
}

const API_CATALOG = [
  { method: 'GET', path: '/api/v1/security/status', version: 'v1', minRole: 'public', summary: 'Auth bootstrap & RBAC policy status' },
  { method: 'POST', path: '/api/v1/security/bootstrap', version: 'v1', minRole: 'public', summary: 'First-run Admin credential claim (scrypt)' },
  { method: 'POST', path: '/api/v1/security/login', version: 'v1', minRole: 'public', summary: 'Issue signed Bearer session token' },
  { method: 'GET', path: '/api/v1/overview', version: 'v1', minRole: 'public', summary: 'Aggregated DB, MCP, AI, Workflow & Telemetry inventory' },
  { method: 'GET', path: '/api/v1/events/stream', version: 'v1', minRole: 'public', summary: 'Real-time SSE telemetry stream' },
  { method: 'GET', path: '/api/v1/openapi.json', version: 'v1', minRole: 'public', summary: 'OpenAPI 3.1 machine-readable specification' },
  { method: 'POST', path: '/api/v1/databases', version: 'v1', minRole: 'operator', summary: 'Register or update DB connection (encrypted credentials)' },
  { method: 'POST', path: '/api/v1/databases/:id/test', version: 'v1', minRole: 'operator', summary: 'Live TCP/TLS/RESP/SQLite connectivity test' },
  { method: 'POST', path: '/api/v1/databases/migrate', version: 'v1', minRole: 'operator', summary: 'Run idempotent schema migrations' },
  { method: 'POST', path: '/api/v1/databases/backup', version: 'v1', minRole: 'operator', summary: 'Create verified SQLite hot backup' },
  { method: 'POST', path: '/api/v1/databases/restore', version: 'v1', minRole: 'admin', summary: 'Integrity-checked database restore' },
  { method: 'POST', path: '/api/v1/mcp/servers', version: 'v1', minRole: 'operator', summary: 'Register MCP server (SSRF validated, encrypted token)' },
  { method: 'POST', path: '/api/v1/mcp/servers/:id/probe', version: 'v1', minRole: 'operator', summary: 'JSON-RPC initialize & discover tools/resources' },
  { method: 'POST', path: '/api/v1/mcp/invoke', version: 'v1', minRole: 'operator', summary: 'Execute MCP tool with Agent ACL & rate limit check' },
  { method: 'POST', path: '/api/v1/models', version: 'v1', minRole: 'operator', summary: 'Configure AI provider & model parameters' },
  { method: 'POST', path: '/api/v1/models/:id/test', version: 'v1', minRole: 'operator', summary: 'Live AI provider connectivity check' },
  { method: 'POST', path: '/api/v1/agents', version: 'v1', minRole: 'operator', summary: 'Configure Agent permissions & model binding' },
  { method: 'POST', path: '/api/v1/workflows/run', version: 'v1', minRole: 'operator', summary: 'Execute LangGraph workflow with checkpoints & HITL gate' },
  { method: 'POST', path: '/api/v1/workflows/runs/:id/resolve', version: 'v1', minRole: 'operator', summary: 'Approve or reject paused HITL checkpoint' },
  { method: 'POST', path: '/api/v1/qa/run', version: 'v1', minRole: 'operator', summary: 'Run Section 8 technical acceptance suite' },
];

// Per-route simple rate limiter
const v1RateBuckets = new Map<string, { start: number; count: number }>();
function checkV1Rate(ip: string, limitPerMin = 180): boolean {
  const now = Date.now();
  const entry = v1RateBuckets.get(ip);
  if (!entry || now - entry.start >= 60_000) {
    v1RateBuckets.set(ip, { start: now, count: 1 });
    return true;
  }
  if (entry.count >= limitPerMin) return false;
  entry.count += 1;
  return true;
}

const serverStartedAt = Date.now();
let totalV1Requests = 0;

function extractBearer(req: Request): AuthPrincipal | null {
  const hdr = req.headers.authorization || '';
  if (!hdr.startsWith('Bearer ')) return null;
  return verifyInfraToken(hdr.slice(7).trim());
}

function getAdminAccountExists(): boolean {
  const db = getServiceDb('audit_security');
  const row = db.prepare("SELECT COUNT(*) as cnt FROM auth_accounts WHERE role = 'admin'").get() as { cnt: number };
  return row.cnt > 0;
}

function requireRole(minRole: InfraRole) {
  return (req: Request, res: Response, next: NextFunction) => {
    const p = req.infraPrincipal;
    if (!p) {
      writeAuditLog('anonymous', 'none', req.method + ' ' + req.path, req.path, 'denied', 'Missing or invalid Bearer token');
      return res.status(401).json({
        success: false,
        error: 'Authentication required. Sign in or claim admin access in Security Center.',
        code: 'unauthorized',
      });
    }
    if (!hasRoleAtLeast(p.role, minRole)) {
      writeAuditLog(p.sub, p.role, req.method + ' ' + req.path, req.path, 'denied', `Requires ${minRole}`);
      return res.status(403).json({
        success: false,
        error: `Requires role "${minRole}" or higher.`,
        code: 'forbidden',
      });
    }
    return next();
  };
}

export function bootstrapInfraStorage() {
  initializeDatabases();
  seedInternalMcpServer();
  seedAiModelsAgentsAndWorkflows();
}

export function mountInfraControlPlane(app: Express) {
  bootstrapInfraStorage();

  const v1 = express.Router();
  v1.use(express.json({ limit: '1mb' }));

  v1.use((req: Request, res: Response, next: NextFunction) => {
    totalV1Requests += 1;
    const ip = req.ip || 'local';
    if (!checkV1Rate(ip, 240)) {
      return res.status(429).json({
        success: false,
        error: 'API v1 rate limit exceeded',
        code: 'rate_limited',
      });
    }
    req.infraPrincipal = extractBearer(req);
    next();
  });

  // ---- Security & RBAC ----
  v1.get('/security/status', (req: Request, res: Response) => {
    const envPasscodeSet = Boolean((process.env.INFRA_ADMIN_PASSCODE || '').trim());
    const adminClaimed = getAdminAccountExists();
    const needsBootstrap = !envPasscodeSet && !adminClaimed;
    return res.json({
      success: true,
      authenticated: Boolean(req.infraPrincipal),
      principal: req.infraPrincipal || null,
      needsBootstrap,
      envPasscodeSet,
      encryptionMode: process.env.INFRA_MASTER_KEY ? 'env:INFRA_MASTER_KEY' : 'ephemeral-aes-256-gcm',
      environment: process.env.NODE_ENV || 'development',
      rbacPolicies: [
        { role: 'admin', permissions: ['databases:*', 'backup:restore', 'mcp:*', 'models:*', 'agents:*', 'workflows:*', 'security:*'] },
        { role: 'operator', permissions: ['databases:test,migrate,backup', 'mcp:probe,invoke', 'models:test', 'workflows:run,approve', 'qa:run'] },
        { role: 'viewer', permissions: ['overview:read', 'logs:read', 'telemetry:stream'] },
      ],
    });
  });

  v1.post('/security/bootstrap', (req: Request, res: Response) => {
    const envPasscode = (process.env.INFRA_ADMIN_PASSCODE || '').trim();
    if (envPasscode || getAdminAccountExists()) {
      return res.status(409).json({
        success: false,
        error: 'Admin credential is already configured.',
        code: 'already_bootstrapped',
      });
    }
    const username = String(req.body?.username || 'admin').trim().slice(0, 48) || 'admin';
    const password = String(req.body?.password || '');
    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 8 characters.',
        code: 'validation_error',
      });
    }
    const db = getServiceDb('audit_security');
    db.prepare('INSERT INTO auth_accounts (username, role, password_hash, created_at) VALUES (?, ?, ?, ?)').run(
      username,
      'admin',
      hashPassword(password),
      new Date().toISOString()
    );
    const token = signInfraToken(username, 'admin');
    writeAuditLog(username, 'admin', 'security.bootstrap_claim', 'auth_accounts', 'success', 'Initial admin claimed');
    return res.status(201).json({ success: true, token, role: 'admin', username });
  });

  v1.post('/security/login', (req: Request, res: Response) => {
    const username = String(req.body?.username || 'admin').trim();
    const password = String(req.body?.password || '');
    const envPasscode = (process.env.INFRA_ADMIN_PASSCODE || '').trim();

    if (envPasscode && timingSafeEqualsText(password, envPasscode)) {
      const token = signInfraToken(username || 'admin', 'admin');
      writeAuditLog(username || 'admin', 'admin', 'security.login', 'env_passcode', 'success', 'Authenticated via env passcode');
      return res.json({ success: true, token, role: 'admin', username: username || 'admin' });
    }

    const db = getServiceDb('audit_security');
    const row = db.prepare('SELECT username, role, password_hash FROM auth_accounts WHERE username = ?').get(username) as any;
    if (!row || !verifyPassword(password, row.password_hash)) {
      writeAuditLog(username || 'unknown', 'none', 'security.login', 'auth_accounts', 'denied', 'Invalid credentials');
      return res.status(401).json({ success: false, error: 'Invalid credentials.', code: 'unauthorized' });
    }

    const role = (row.role as InfraRole) || 'operator';
    const token = signInfraToken(row.username, role);
    writeAuditLog(row.username, role, 'security.login', 'auth_accounts', 'success', 'Authenticated');
    return res.json({ success: true, token, role, username: row.username });
  });

  // ---- Aggregated Sanitized Overview ----
  v1.get('/overview', (_req: Request, res: Response) => {
    const mem = process.memoryUsage();
    return res.json({
      success: true,
      databases: listDbConnections(),
      backups: listDatabaseBackups(),
      mcpServers: listMcpServers(),
      mcpLogs: listMcpLogs(40),
      models: listAiModels(),
      agents: listAiAgents(),
      workflows: listWorkflowDefinitions(),
      workflowRuns: listWorkflowRuns(20),
      auditLogs: listAuditLogs(50),
      apiCatalog: API_CATALOG,
      servicesTopology: [
        { id: 'django', name: 'Django Core (Identity & Audit)', protocol: 'REST / Session', status: 'aligned', role: 'Users, RBAC, Admin, Audit' },
        { id: 'fastapi', name: 'FastAPI AI Gateway', protocol: 'REST / SSE / WebSocket', status: process.env.FASTAPI_URL ? 'proxied' : 'embedded-control-plane', role: 'Pydantic, OpenAPI, AI APIs' },
        { id: 'databases', name: 'Separated SQLite Service DBs', protocol: 'SQLite WAL / TCP / TLS', status: 'connected', role: 'studio_core, ai_workflows, audit_security' },
        { id: 'langchain', name: 'LangChain Provider Factory', protocol: 'HTTPS / Local HTTP', status: 'ready', role: 'Gemini, OpenAI, Anthropic, Ollama' },
        { id: 'langgraph', name: 'LangGraph State & Checkpoint Engine', protocol: 'Async DAG + Checkpoints', status: 'ready', role: 'Multi-step, Parallel, HITL Gates' },
        { id: 'mcp', name: 'MCP Server Hub', protocol: 'JSON-RPC 2.0', status: 'connected', role: 'Internal Studio MCP + External Tools' },
      ],
      performance: {
        uptimeSeconds: Math.round((Date.now() - serverStartedAt) / 1000),
        totalV1Requests,
        rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        nodeVersion: process.version,
        environment: process.env.NODE_ENV || 'development',
      },
    });
  });

  // ---- OpenAPI 3.1 Spec ----
  v1.get('/openapi.json', (_req: Request, res: Response) => {
    const pathsObj: Record<string, any> = {};
    for (const ep of API_CATALOG) {
      const openApiPath = ep.path.replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
      pathsObj[openApiPath] = pathsObj[openApiPath] || {};
      pathsObj[openApiPath][ep.method.toLowerCase()] = {
        summary: ep.summary,
        security: ep.minRole === 'public' ? [] : [{ bearerAuth: [] }],
        responses: { '200': { description: 'OK' } },
      };
    }
    return res.json({
      openapi: '3.1.0',
      info: { title: 'Kinetix Technical Control Plane API', version: '1.0.0' },
      paths: pathsObj,
    });
  });

  // ---- Real-Time SSE Stream ----
  v1.get('/events/stream', (req: Request, res: Response) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
    const unsub = subscribeInfraEvents((evt) => {
      res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
    });
    const timer = setInterval(() => {
      res.write(`event: heartbeat\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
    }, 8000);
    req.on('close', () => {
      clearInterval(timer);
      unsub();
    });
  });

  // ---- Database Manager Routes ----
  v1.post('/databases', requireRole('operator'), (req: Request, res: Response) => {
    const out = upsertDbConnection(req.body || {});
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.upsert', out.record.id, 'success', out.record.engine);
    return res.json({ success: true, database: out.record });
  });

  v1.delete('/databases/:id', requireRole('operator'), (req: Request, res: Response) => {
    const out = deleteDbConnection(req.params.id);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.delete', req.params.id, 'success');
    return res.json({ success: true });
  });

  v1.post('/databases/:id/test', requireRole('operator'), async (req: Request, res: Response) => {
    const out = await testDbConnection(req.params.id);
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.test', req.params.id, 'success', out.record.lastStatus);
    return res.json({ success: true, database: out.record });
  });

  v1.post('/databases/migrate', requireRole('operator'), (req: Request, res: Response) => {
    const key = req.body?.serviceDb as ServiceDbKey | undefined;
    const out = runDatabaseMigrations(key);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.migrate', key || 'all', 'success');
    return res.json({ success: true, ...out });
  });

  v1.post('/databases/backup', requireRole('operator'), async (req: Request, res: Response) => {
    const key = (req.body?.serviceDb || 'studio_core') as ServiceDbKey;
    if (!['studio_core', 'ai_workflows', 'audit_security'].includes(key)) {
      return res.status(400).json({ success: false, error: 'Invalid serviceDb key', code: 'validation_error' });
    }
    const artifact = await createDatabaseBackup(key);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.backup', artifact.fileName, 'success');
    return res.status(201).json({ success: true, backup: artifact });
  });

  v1.post('/databases/restore', requireRole('admin'), (req: Request, res: Response) => {
    const fileName = String(req.body?.fileName || '');
    const out = restoreDatabaseBackup(fileName);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.restore', fileName, 'success');
    return res.json({ success: true, restoredDb: out.serviceDb });
  });

  // ---- MCP Manager Routes ----
  v1.post('/mcp/servers', requireRole('operator'), (req: Request, res: Response) => {
    const out = upsertMcpServer(req.body || {});
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'mcp.upsert', out.record.id, 'success');
    return res.json({ success: true, server: out.record });
  });

  v1.delete('/mcp/servers/:id', requireRole('operator'), (req: Request, res: Response) => {
    const out = deleteMcpServer(req.params.id);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'mcp.delete', req.params.id, 'success');
    return res.json({ success: true });
  });

  v1.post('/mcp/servers/:id/probe', requireRole('operator'), async (req: Request, res: Response) => {
    const out = await probeAndSyncMcpServer(req.params.id);
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'mcp.probe', req.params.id, 'success', out.record.lastStatus);
    return res.json({ success: true, server: out.record });
  });

  v1.post('/mcp/invoke', requireRole('operator'), async (req: Request, res: Response) => {
    const out = await invokeMcpTool({
      serverId: String(req.body?.serverId || ''),
      toolName: String(req.body?.toolName || ''),
      argumentsObj: req.body?.arguments || {},
      agentId: req.body?.agentId ? String(req.body.agentId) : undefined,
    });
    if (!out.ok) {
      const codeStatus = out.code === 'forbidden' ? 403 : out.code === 'rate_limited' ? 429 : 400;
      return res.status(codeStatus).json({ success: false, error: out.error, code: out.code });
    }
    return res.json({ success: true, result: out.result, latencyMs: out.latencyMs });
  });

  // ---- AI Model, Agent & LangGraph Workflow Routes ----
  v1.post('/models', requireRole('operator'), (req: Request, res: Response) => {
    const out = upsertAiModel(req.body || {});
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'ai_model.upsert', out.record.id, 'success', out.record.provider);
    return res.json({ success: true, model: out.record });
  });

  v1.post('/models/:id/test', requireRole('operator'), async (req: Request, res: Response) => {
    const out = await testAiModelConnection(req.params.id);
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'ai_model.test', req.params.id, 'success', out.record.lastStatus);
    return res.json({ success: true, model: out.record });
  });

  v1.post('/agents', requireRole('operator'), (req: Request, res: Response) => {
    const agent = upsertAiAgent(req.body || {});
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'ai_agent.upsert', agent.id, 'success');
    return res.json({ success: true, agent });
  });

  v1.post('/workflows/run', requireRole('operator'), async (req: Request, res: Response) => {
    try {
      const run = await startWorkflowRun({
        workflowId: String(req.body?.workflowId || 'wf-studio-audit'),
        agentId: String(req.body?.agentId || 'agent-studio-director'),
        inputObj: req.body?.input || {},
        bypassHitl: Boolean(req.body?.bypassHitl),
      });
      writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'workflow.run', run?.id || '', 'success', run?.status || '');
      return res.status(201).json({ success: true, run });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Workflow start failed', code: 'workflow_error' });
    }
  });

  v1.post('/workflows/runs/:id/resolve', requireRole('operator'), async (req: Request, res: Response) => {
    try {
      const run = await resolveWorkflowApproval({
        runId: req.params.id,
        approved: Boolean(req.body?.approved),
        actor: req.infraPrincipal!.sub,
        note: String(req.body?.note || ''),
      });
      return res.json({ success: true, run });
    } catch (err: any) {
      return res.status(400).json({ success: false, error: err?.message || 'Approval failed', code: 'workflow_error' });
    }
  });

  // ---- Section 8 Technical Acceptance Test Runner ----
  v1.post('/qa/run', requireRole('operator'), async (req: Request, res: Response) => {
    const report = await runTechnicalAcceptanceSuite(req.infraPrincipal!.sub);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'qa.run_acceptance', 'all_modules', 'success', `${report.passedCount}/${report.totalCount}`);
    return res.json({ success: true, report });
  });

  // Ensure unexpected errors are scrubbed cleanly
  v1.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Internal infrastructure error',
      code: 'internal_error',
    });
  });

  app.use('/api/v1', v1);
}
