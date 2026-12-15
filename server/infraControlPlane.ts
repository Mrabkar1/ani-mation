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
  getMcpPrompt,
  handleNativeMcpJsonRpc,
  invokeMcpTool,
  listMcpLogs,
  listMcpServers,
  probeAndSyncMcpServer,
  readMcpResource,
  seedInternalMcpServer,
  upsertMcpServer,
} from './infra/mcpHub.ts';
import {
  appendConversationMemory,
  clearMemorySession,
  deleteRagDocument,
  ingestRagDocument,
  listMemorySessions,
  listMemoryTurns,
  listRagDocuments,
  searchRagIndex,
  seedRagKnowledgeBase,
} from './infra/ragMemoryEngine.ts';
import {
  createScopedApiKey,
  deleteWebhookSubscription,
  dispatchTestWebhook,
  listFeatureFlags,
  listOrganizations,
  listPlatformPlugins,
  listScopedApiKeys,
  listWebhookSubscriptions,
  registerWebhookSubscription,
  renderPrometheusMetrics,
  revokeScopedApiKey,
  seedProductPlatformDefaults,
  upsertFeatureFlag,
  verifyScopedApiKey,
} from './infra/productPlatform.ts';
import {
  listAiAgents,
  listAiModels,
  listWorkflowDefinitions,
  listWorkflowRuns,
  emitInfraEvent,
  resolveWorkflowApproval,
  seedAiModelsAgentsAndWorkflows,
  startWorkflowRun,
  subscribeInfraEvents,
  testAiModelConnection,
  upsertAiAgent,
  upsertAiModel,
} from './infra/aiOrchestrator.ts';
import {
  captureSystemError,
  evaluateSystemHealthSnapshot,
  getAlertDetail,
  getAlertsOverview,
  purgeExpiredErrorEvents,
  registerErrorEngineHooks,
  seedErrorAlertDefaults,
  touchFrontendHeartbeat,
  updateAlertRule,
  updateAlertStatus,
  updateNotificationChannels,
} from './infra/errorAlertEngine.ts';
import { runTechnicalAcceptanceSuite } from './infra/acceptanceSuite.ts';
import {
  IMMUTABLE_GATEWAY_RULES,
  listAgentGatewayPolicies,
  listGatewayApprovalQueue,
  listGatewayAuditLedger,
  resolveGatewayApprovalTicket,
  seedGatewayPolicies,
  upsertAgentGatewayPolicy,
} from './infra/aiGateway.ts';
import {
  analyzeDatabaseQuality,
  executeSafeAnalyticalQuery,
  inspectServiceSchema,
} from './infra/dbIntelligence.ts';
import {
  listMultimodalHistory,
  listMultimodalPlugins,
  runMultimodalPipeline,
} from './infra/multimodalEngine.ts';
import {
  listQualityEvaluations,
  QualityDomain,
  runQualityEvaluationAndRefine,
} from './infra/qualityEngine.ts';
import {
  analyzeCopilotScene,
  EDITOR_TOOLS_REGISTRY,
  recordCopilotFeedback,
  runCopilotRequest,
} from './infra/copilotOrchestrator.ts';
import {
  generateReferenceBasedAnimation,
  getReverseEngineeringJob,
  ingestReverseEngineeringVideo,
  listReverseEngineeringJobs,
  purgeReverseEngineeringJob,
  refineCharacterMaskCutout,
  resolveJobMediaFile,
  runReverseEngineeringAnalysis,
  setReverseEngineeringPause,
} from './infra/reverseEngineeringEngine.ts';
import {
  analyzeSceneForSmartLens,
  getLearnedLensProfiles,
  recordLensLearningFeedback,
  resetLearnedLensProfile,
} from './infra/lensIntelligence.ts';
import {
  apiTelemetryMiddleware,
  asyncHandler,
  BoundedRateLimiter,
  getActiveSseClients,
  getTelemetrySummary,
  incrementSseClients,
  probeUpstreamService,
  sanitizeInternalError,
} from './infra/observability.ts';
import {
  AuthPrincipal,
  getSecurityRuntimeSummary,
  hashPassword,
  hasRoleAtLeast,
  InfraRole,
  signInfraToken,
  timingSafeEqualsText,
  verifyInfraToken,
  verifyPassword,
} from './infra/security.ts';
import {
  analyzeNodeImpact,
  deregisterRegistryComponent,
  EdgeDependencyLevel,
  enqueueOutboxEvent,
  executeCorrelatedE2ETrace,
  flushOutboxEvents,
  getSystemArchitectureSnapshot,
  initializeSystemGraphDefaults,
  listOutboxEvents,
  listRegistryComponents,
  listRegistryVersions,
  probeArchitectureEdge,
  recordComponentHeartbeat,
  registerRegistryComponent,
  runArchitectureAudit,
  runServiceDiscovery,
  subscribeOutboxEvents,
  toggleArchitectureEdge,
  updateArchitectureEdgeContract,
} from './infra/systemGraph.ts';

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
  { method: 'POST', path: '/api/v1/gateway/policies', version: 'v1', minRole: 'admin', summary: 'Update Agent Gateway permission matrix (Admin only)' },
  { method: 'POST', path: '/api/v1/gateway/approvals/:id/resolve', version: 'v1', minRole: 'admin', summary: 'Approve or reject Tier-3 Gateway sensitive operation' },
  { method: 'POST', path: '/api/v1/db-intel/schema', version: 'v1', minRole: 'operator', summary: 'Introspect tables, columns, indexes & foreign keys' },
  { method: 'POST', path: '/api/v1/db-intel/analyze', version: 'v1', minRole: 'operator', summary: 'Run Database Intelligence quality & index diagnostics' },
  { method: 'POST', path: '/api/v1/db-intel/query', version: 'v1', minRole: 'operator', summary: 'Execute parameterized read-only analytical SELECT query' },
  { method: 'POST', path: '/api/v1/multimodal/analyze', version: 'v1', minRole: 'operator', summary: 'Run plugin-based multimodal AI synthesis & cross-modal linking' },
  { method: 'POST', path: '/api/v1/quality/evaluate', version: 'v1', minRole: 'operator', summary: 'Evaluate & safely refine animation, multimodal or DB quality' },
  { method: 'POST', path: '/api/v1/qa/run', version: 'v1', minRole: 'operator', summary: 'Run 10-module technical acceptance suite' },
  { method: 'GET', path: '/api/v1/copilot/tools', version: 'v1', minRole: 'public', summary: 'Editor Tools Registry exposed to the Animation Co-Pilot' },
  { method: 'POST', path: '/api/v1/copilot/chat', version: 'v1', minRole: 'public', summary: 'Conversational Co-Pilot planning, clarification, and validated command generation' },
  { method: 'POST', path: '/api/v1/copilot/analyze', version: 'v1', minRole: 'public', summary: 'Real-time animation scene & keyframe diagnostic suggestions' },
  { method: 'POST', path: '/api/v1/copilot/feedback', version: 'v1', minRole: 'public', summary: 'Record Co-Pilot user acceptance, rejection, undo, and preference memory' },
  { method: 'GET', path: '/api/v1/reverse-engineering/jobs', version: 'v1', minRole: 'public', summary: 'List private animation reverse-engineering jobs for session' },
  { method: 'POST', path: '/api/v1/reverse-engineering/upload', version: 'v1', minRole: 'public', summary: 'Ingest MP4/MOV/WebM animation video, probe metadata, and extract frames via FFmpeg' },
  { method: 'POST', path: '/api/v1/reverse-engineering/jobs/:id/analyze', version: 'v1', minRole: 'public', summary: 'Run AI character extraction, layer decomposition, and motion/pose reconstruction' },
  { method: 'POST', path: '/api/v1/reverse-engineering/jobs/:id/pause', version: 'v1', minRole: 'public', summary: 'Pause or resume multi-stage reverse engineering job' },
  { method: 'POST', path: '/api/v1/reverse-engineering/jobs/:id/refine-mask', version: 'v1', minRole: 'public', summary: 'Manually adjust character bounding crop and segmentation mask' },
  { method: 'POST', path: '/api/v1/reverse-engineering/jobs/:id/reanimate', version: 'v1', minRole: 'public', summary: 'Generate new reference-based animation inheriting extracted motion patterns' },
  { method: 'DELETE', path: '/api/v1/reverse-engineering/jobs/:id', version: 'v1', minRole: 'public', summary: 'Purge temporary video and frame artifacts cleanly' },
  { method: 'POST', path: '/api/v1/lens/analyze', version: 'v1', minRole: 'public', summary: 'Context-aware AI scene understanding and adaptive lens recommendations' },
  { method: 'POST', path: '/api/v1/lens/feedback', version: 'v1', minRole: 'public', summary: 'Record user optical choices and update continuous learning profile' },
  { method: 'GET', path: '/api/v1/lens/profile', version: 'v1', minRole: 'public', summary: 'Fetch learned Smart Lens user preference profile and recent interactions' },
  { method: 'DELETE', path: '/api/v1/lens/profile', version: 'v1', minRole: 'public', summary: 'Reset Smart Lens learned preference profile' },
  { method: 'POST', path: '/api/v1/mcp/rpc', version: 'v1', minRole: 'operator', summary: 'Native MCP JSON-RPC 2.0 server endpoint (Tools, Resources, Prompts)' },
  { method: 'POST', path: '/api/v1/mcp/resources/read', version: 'v1', minRole: 'public', summary: 'Read MCP resource payload by URI' },
  { method: 'POST', path: '/api/v1/mcp/prompts/get', version: 'v1', minRole: 'public', summary: 'Render MCP server prompt template' },
  { method: 'GET', path: '/api/v1/rag/documents', version: 'v1', minRole: 'public', summary: 'List indexed RAG knowledge documents & chunk counts' },
  { method: 'POST', path: '/api/v1/rag/documents', version: 'v1', minRole: 'operator', summary: 'Chunk, vectorize & index knowledge document for RAG' },
  { method: 'POST', path: '/api/v1/rag/search', version: 'v1', minRole: 'public', summary: 'Semantic cosine vector search across RAG index' },
  { method: 'DELETE', path: '/api/v1/rag/documents/:docId', version: 'v1', minRole: 'operator', summary: 'Remove document chunks from RAG index' },
  { method: 'GET', path: '/api/v1/memory/sessions', version: 'v1', minRole: 'public', summary: 'List conversation memory sessions and active turn history' },
  { method: 'POST', path: '/api/v1/memory/turns', version: 'v1', minRole: 'public', summary: 'Append turn to session conversation memory' },
  { method: 'DELETE', path: '/api/v1/memory/sessions/:sessionId', version: 'v1', minRole: 'operator', summary: 'Clear conversation memory for a session' },
  { method: 'GET', path: '/api/v1/platform/overview', version: 'v1', minRole: 'public', summary: 'Organizations, Feature Flags, Scoped API Keys, Plugins & Webhooks' },
  { method: 'POST', path: '/api/v1/platform/feature-flags', version: 'v1', minRole: 'operator', summary: 'Toggle runtime feature flags & rollout percentage' },
  { method: 'POST', path: '/api/v1/platform/api-keys', version: 'v1', minRole: 'operator', summary: 'Generate SHA-256 hashed scoped API key' },
  { method: 'DELETE', path: '/api/v1/platform/api-keys/:id', version: 'v1', minRole: 'operator', summary: 'Revoke scoped API key' },
  { method: 'POST', path: '/api/v1/platform/webhooks', version: 'v1', minRole: 'operator', summary: 'Register SSRF-guarded HMAC-SHA256 webhook subscription' },
  { method: 'POST', path: '/api/v1/platform/webhooks/:id/test', version: 'v1', minRole: 'operator', summary: 'Dispatch signed test ping to webhook subscription' },
  { method: 'DELETE', path: '/api/v1/platform/webhooks/:id', version: 'v1', minRole: 'operator', summary: 'Delete webhook subscription' },
  { method: 'GET', path: '/api/v1/metrics', version: 'v1', minRole: 'public', summary: 'Prometheus / OpenMetrics text exposition endpoint' },
  { method: 'GET', path: '/api/v1/health/system', version: 'v1', minRole: 'public', summary: 'Comprehensive 11-module system health & auto-recovery snapshot' },
  { method: 'GET', path: '/api/v1/alerts/overview', version: 'v1', minRole: 'operator', summary: 'RBAC-protected error events, alert trends, rules & channel config' },
  { method: 'GET', path: '/api/v1/alerts/:id', version: 'v1', minRole: 'operator', summary: 'Inspect error details, status history & masked stack trace' },
  { method: 'POST', path: '/api/v1/alerts/:id/status', version: 'v1', minRole: 'operator', summary: 'Update alert resolution status, assignee & admin notes' },
  { method: 'POST', path: '/api/v1/alerts/channels', version: 'v1', minRole: 'admin', summary: 'Update notification routing policy matrix by severity' },
  { method: 'POST', path: '/api/v1/alerts/rules', version: 'v1', minRole: 'admin', summary: 'Update alert rule thresholds, cooldown & enabled state' },
  { method: 'POST', path: '/api/v1/alerts/test-notify', version: 'v1', minRole: 'operator', summary: 'Trigger controlled alert notification test' },
  { method: 'POST', path: '/api/v1/alerts/purge', version: 'v1', minRole: 'admin', summary: 'Purge resolved/expired alerts per retention policy' },
  { method: 'GET', path: '/api/v1/architecture/graph', version: 'v1', minRole: 'public', summary: 'Full live system node-edge dependency graph, contracts, traces & outbox' },
  { method: 'GET', path: '/api/v1/architecture/impact/:nodeId', version: 'v1', minRole: 'public', summary: 'Compute downstream/upstream blast radius impact for a node' },
  { method: 'GET', path: '/api/v1/architecture/audit', version: 'v1', minRole: 'public', summary: 'Run 10-point architectural integrity audit (cycles, orphans, SPOFs, contracts)' },
  { method: 'POST', path: '/api/v1/architecture/edges/:edgeId/toggle', version: 'v1', minRole: 'admin', summary: 'Enable or disable an integration edge (Admin governance)' },
  { method: 'POST', path: '/api/v1/architecture/edges/:edgeId/contract', version: 'v1', minRole: 'admin', summary: 'Update edge contract version, timeout, retries & dependency level' },
  { method: 'POST', path: '/api/v1/architecture/edges/:edgeId/probe', version: 'v1', minRole: 'operator', summary: 'Live connectivity probe through Intelligent Communication Layer' },
  { method: 'POST', path: '/api/v1/architecture/trace/simulate', version: 'v1', minRole: 'operator', summary: 'Execute correlated E2E request across Gateway -> Supervisor -> MCP -> Repository' },
  { method: 'GET', path: '/api/v1/architecture/outbox', version: 'v1', minRole: 'operator', summary: 'List transactional outbox domain events' },
  { method: 'POST', path: '/api/v1/architecture/outbox/flush', version: 'v1', minRole: 'operator', summary: 'Deliver pending transactional outbox events to subscribers' },
  { method: 'GET', path: '/api/v1/registry/components', version: 'v1', minRole: 'public', summary: 'List live Dynamic System Registry components & metadata' },
  { method: 'POST', path: '/api/v1/registry/components', version: 'v1', minRole: 'operator', summary: 'Register or update an authenticated service component' },
  { method: 'POST', path: '/api/v1/registry/components/:id/heartbeat', version: 'v1', minRole: 'operator', summary: 'Record component health heartbeat & activity' },
  { method: 'DELETE', path: '/api/v1/registry/components/:id', version: 'v1', minRole: 'admin', summary: 'Safely deregister custom component and update graph' },
  { method: 'POST', path: '/api/v1/registry/discover', version: 'v1', minRole: 'operator', summary: 'Run automatic discovery across APIs, Agents, MCP & DBs' },
  { method: 'GET', path: '/api/v1/registry/versions', version: 'v1', minRole: 'public', summary: 'List historical snapshots of System Registry versions' },
];

// Bounded per-IP rate limiter for API v1
const v1RateLimiter = new BoundedRateLimiter(60_000, 5000);
function checkV1Rate(ip: string, limitPerMin = 180): boolean {
  return v1RateLimiter.check(ip, limitPerMin).allowed;
}

const MAX_SSE_CLIENTS = 64;
const serverStartedAt = Date.now();
let totalV1Requests = 0;

function extractBearer(req: Request): AuthPrincipal | null {
  const apiKeyHdr = String(req.headers['x-api-key'] || '').trim();
  if (apiKeyHdr) {
    const keyPrincipal = verifyScopedApiKey(apiKeyHdr);
    if (keyPrincipal) return keyPrincipal;
  }
  const hdr = req.headers.authorization || '';
  if (!hdr.startsWith('Bearer ')) return null;
  const tok = hdr.slice(7).trim();
  if (tok.startsWith('kx_live_')) return verifyScopedApiKey(tok);
  return verifyInfraToken(tok);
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
  registerErrorEngineHooks({
    broadcaster: emitInfraEvent,
    telemetry: getTelemetrySummary,
  });
  seedErrorAlertDefaults();
  seedInternalMcpServer();
  seedAiModelsAgentsAndWorkflows();
  seedGatewayPolicies();
  seedRagKnowledgeBase();
  seedProductPlatformDefaults();
  initializeSystemGraphDefaults();
  subscribeOutboxEvents((evt) => {
    emitInfraEvent('outbox.event', evt);
    if (
      evt.eventType.startsWith('Registry') ||
      evt.eventType.startsWith('Component') ||
      evt.eventType === 'Integration Policy Changed' ||
      evt.eventType === 'Service Disconnected'
    ) {
      emitInfraEvent('registry.updated', evt);
    }
  });
  void runServiceDiscovery({
    actor: 'system-boot',
    reason: 'Initial runtime service discovery',
    probeUpstreams: false,
    apiCatalogPaths: API_CATALOG.map((ep) => ep.path),
  }).catch(() => {});
}

export function mountInfraControlPlane(app: Express) {
  bootstrapInfraStorage();

  const v1 = express.Router();
  v1.use(apiTelemetryMiddleware);
  v1.use(express.json({ limit: '1mb' }));

  v1.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    if (err && err.type === 'entity.parse.failed') {
      return res.status(400).json({ success: false, error: 'Malformed JSON payload.', code: 'parse_error' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ success: false, error: 'Payload too large.', code: 'payload_too_large' });
    }
    return next(err);
  });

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
    const secSummary = getSecurityRuntimeSummary();
    return res.json({
      success: true,
      authenticated: Boolean(req.infraPrincipal),
      principal: req.infraPrincipal || null,
      needsBootstrap,
      envPasscodeSet,
      vaultPersistent: secSummary.vaultPersistent,
      jwtPersistent: secSummary.jwtPersistent,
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
    enqueueOutboxEvent({
      eventType: 'User Created',
      aggregateType: 'auth_account',
      aggregateId: username,
      correlationId: (req as any).correlationId,
      payload: { username, role: 'admin' },
    });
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
  v1.get('/overview', asyncHandler(async (_req: Request, res: Response) => {
    const telemetry = getTelemetrySummary();
    const [fastapiProbe, djangoProbe] = await Promise.all([
      probeUpstreamService(process.env.FASTAPI_URL, '/api/v1/health', 1000),
      probeUpstreamService(process.env.DJANGO_URL, '/api/health', 1000),
    ]);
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
      gatewayImmutableRules: IMMUTABLE_GATEWAY_RULES,
      gatewayPolicies: listAgentGatewayPolicies(),
      gatewayApprovals: listGatewayApprovalQueue(40),
      gatewayLedger: listGatewayAuditLedger(60),
      multimodalPlugins: listMultimodalPlugins(),
      multimodalHistory: listMultimodalHistory(25),
      qualityEvaluations: listQualityEvaluations(25),
      ragDocuments: listRagDocuments(),
      memorySessions: listMemorySessions(),
      organizations: listOrganizations(),
      featureFlags: listFeatureFlags(),
      apiKeys: listScopedApiKeys(),
      webhooks: listWebhookSubscriptions(),
      platformPlugins: listPlatformPlugins(),
      apiCatalog: API_CATALOG,
      servicesTopology: [
        { id: 'django', name: 'Django Core (Identity & Audit)', protocol: 'REST / Session', status: djangoProbe.configured ? djangoProbe.status : 'aligned', role: 'Users, RBAC, Admin, Audit' },
        { id: 'fastapi', name: 'FastAPI Modular Monolith', protocol: 'REST / SSE / WebSocket / Metrics', status: fastapiProbe.configured ? fastapiProbe.status : 'embedded-control-plane', role: 'Clean Modules, RAG, LangGraph, MCP' },
        { id: 'gateway', name: 'AI Execution Gateway', protocol: 'Tiered Governance + ACL', status: 'enforced', role: 'Central Agent/MCP/DB Guard' },
        { id: 'databases', name: 'Separated SQLite Service DBs', protocol: 'SQLite WAL / PostgreSQL Ready', status: 'connected', role: 'studio_core, ai_workflows, audit_security' },
        { id: 'langchain', name: 'LangChain Provider Factory', protocol: 'HTTPS / Local HTTP', status: 'ready', role: 'Gemini, OpenAI, Anthropic, Ollama' },
        { id: 'langgraph', name: 'LangGraph State & Checkpoint Engine', protocol: 'Async DAG + Checkpoints', status: 'ready', role: 'Multi-step, Parallel, HITL Gates' },
        { id: 'mcp', name: 'Native MCP JSON-RPC 2.0 Server', protocol: 'JSON-RPC 2.0 / /api/v1/mcp/rpc', status: 'connected', role: 'Tools, Resources, Prompts & Agent ACLs' },
        { id: 'rag', name: 'RAG Vector Index & Memory', protocol: 'TF-IDF Cosine + SQLite', status: 'ready', role: 'Document Chunking & Semantic Search' },
      ],
      performance: {
        uptimeSeconds: Math.round((Date.now() - serverStartedAt) / 1000),
        totalV1Requests,
        totalRequests: telemetry.totalRequests,
        totalErrors5xx: telemetry.totalErrors5xx,
        activeSseClients: telemetry.activeSseClients,
        cpuPercent: telemetry.cpuPercent,
        rssMb: telemetry.rssMb,
        heapUsedMb: telemetry.heapUsedMb,
        nodeVersion: telemetry.nodeVersion,
        environment: telemetry.environment,
        topRoutes: telemetry.topRoutes,
      },
    });
  }));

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
    if (getActiveSseClients() >= MAX_SSE_CLIENTS) {
      return res.status(503).json({
        success: false,
        error: 'Too many active telemetry stream subscribers.',
        code: 'stream_capacity_reached',
      });
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    incrementSseClients(1);
    let closed = false;
    const safeWrite = (chunk: string) => {
      if (closed || res.writableEnded || res.destroyed) return;
      try {
        res.write(chunk);
      } catch {
        cleanup();
      }
    };
    safeWrite(`event: connected\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
    const unsub = subscribeInfraEvents((evt) => {
      safeWrite(`event: ${evt.type}\ndata: ${JSON.stringify(evt)}\n\n`);
    });
    const timer = setInterval(() => {
      safeWrite(`event: heartbeat\ndata: ${JSON.stringify({ ts: new Date().toISOString() })}\n\n`);
    }, 8000);
    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      unsub();
      incrementSseClients(-1);
    };
    req.on('close', cleanup);
    res.on('error', cleanup);
  });

  // ---- Database Manager Routes ----
  v1.post('/databases', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = upsertDbConnection(req.body || {});
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.upsert', out.record.id, 'success', out.record.engine);
    await runServiceDiscovery({ actor: req.infraPrincipal!.sub, reason: `database.upsert:${out.record.id}`, apiCatalogPaths: API_CATALOG.map((e) => e.path) });
    return res.json({ success: true, database: out.record });
  }));

  v1.delete('/databases/:id', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = deleteDbConnection(req.params.id);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.delete', req.params.id, 'success');
    await runServiceDiscovery({ actor: req.infraPrincipal!.sub, reason: `database.delete:${req.params.id}`, apiCatalogPaths: API_CATALOG.map((e) => e.path) });
    return res.json({ success: true });
  }));

  v1.post('/databases/:id/test', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = await testDbConnection(req.params.id);
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    if (out.record.lastStatus === 'unreachable' || out.record.lastStatus === 'auth_failed') {
      captureSystemError({
        conditionType: 'db.connection_failed',
        severity: 'critical',
        module: 'database',
        endpoint: `/api/v1/databases/${req.params.id}/test`,
        method: 'POST',
        correlationId: (req as any).correlationId,
        requestId: (req as any).requestId,
        userActor: req.infraPrincipal!.sub,
        messageEn: `Database "${out.record.name}" check failed: ${out.record.lastError || out.record.lastStatus}`,
      });
    }
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.test', req.params.id, 'success', out.record.lastStatus);
    return res.json({ success: true, database: out.record });
  }));

  v1.post('/databases/migrate', requireRole('operator'), (req: Request, res: Response) => {
    const key = req.body?.serviceDb as ServiceDbKey | undefined;
    const out = runDatabaseMigrations(key);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.migrate', key || 'all', 'success');
    return res.json({ success: true, ...out });
  });

  v1.post('/databases/backup', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const key = (req.body?.serviceDb || 'studio_core') as ServiceDbKey;
    if (!['studio_core', 'ai_workflows', 'audit_security'].includes(key)) {
      return res.status(400).json({ success: false, error: 'Invalid serviceDb key', code: 'validation_error' });
    }
    const artifact = await createDatabaseBackup(key);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.backup', artifact.fileName, 'success');
    return res.status(201).json({ success: true, backup: artifact });
  }));

  v1.post('/databases/restore', requireRole('admin'), (req: Request, res: Response) => {
    const fileName = String(req.body?.fileName || '');
    const out = restoreDatabaseBackup(fileName);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'database.restore', fileName, 'success');
    return res.json({ success: true, restoredDb: out.serviceDb });
  });

  // ---- MCP Manager Routes ----
  v1.post('/mcp/servers', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = upsertMcpServer(req.body || {});
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'mcp.upsert', out.record.id, 'success');
    await runServiceDiscovery({ actor: req.infraPrincipal!.sub, reason: `mcp.upsert:${out.record.id}`, apiCatalogPaths: API_CATALOG.map((e) => e.path) });
    return res.json({ success: true, server: out.record });
  }));

  v1.delete('/mcp/servers/:id', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = deleteMcpServer(req.params.id);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'mcp.delete', req.params.id, 'success');
    await runServiceDiscovery({ actor: req.infraPrincipal!.sub, reason: `mcp.delete:${req.params.id}`, apiCatalogPaths: API_CATALOG.map((e) => e.path) });
    return res.json({ success: true });
  }));

  v1.post('/mcp/servers/:id/probe', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = await probeAndSyncMcpServer(req.params.id);
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    if (out.record.lastStatus === 'unreachable' || out.record.lastStatus === 'rate_limited') {
      captureSystemError({
        conditionType: 'mcp.disconnected',
        severity: 'high',
        module: 'mcp',
        endpoint: `/api/v1/mcp/servers/${req.params.id}/probe`,
        method: 'POST',
        correlationId: (req as any).correlationId,
        requestId: (req as any).requestId,
        userActor: req.infraPrincipal!.sub,
        messageEn: `MCP server "${out.record.name}" unreachable: ${out.record.lastError || out.record.lastStatus}`,
      });
    }
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'mcp.probe', req.params.id, 'success', out.record.lastStatus);
    await runServiceDiscovery({ actor: req.infraPrincipal!.sub, reason: `mcp.probe:${req.params.id}`, apiCatalogPaths: API_CATALOG.map((e) => e.path) });
    return res.json({ success: true, server: out.record });
  }));

  v1.post('/mcp/invoke', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = await invokeMcpTool({
      serverId: String(req.body?.serverId || ''),
      toolName: String(req.body?.toolName || ''),
      argumentsObj: req.body?.arguments || {},
      agentId: req.body?.agentId ? String(req.body.agentId) : undefined,
      requestedBy: req.infraPrincipal!.sub,
      correlationId: (req as any).correlationId,
    });
    if (!out.ok) {
      captureSystemError({
        conditionType: 'mcp.disconnected',
        severity: out.code === 'forbidden' ? 'warning' : 'high',
        module: 'mcp',
        endpoint: '/api/v1/mcp/invoke',
        method: 'POST',
        correlationId: (req as any).correlationId,
        requestId: (req as any).requestId,
        userActor: req.infraPrincipal!.sub,
        messageEn: `MCP tool invoke failed (${req.body?.toolName || 'unknown'}): ${out.error}`,
      });
      const codeStatus = out.code === 'forbidden' ? 403 : out.code === 'rate_limited' ? 429 : 400;
      return res.status(codeStatus).json({ success: false, error: out.error, code: out.code });
    }
    return res.json({ success: true, result: out.result, latencyMs: out.latencyMs });
  }));

  // ---- AI Model, Agent & LangGraph Workflow Routes ----
  v1.post('/models', requireRole('operator'), (req: Request, res: Response) => {
    // Strip any client-supplied API keys; keys are managed strictly via server env vars
    const { apiKey: _ignoredKey, ...safeModelBody } = (req.body || {}) as Record<string, any>;
    const out = upsertAiModel(safeModelBody as any);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'ai_model.upsert', out.record.id, 'success', out.record.provider);
    return res.json({ success: true, model: out.record });
  });

  v1.post('/models/:id/test', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = await testAiModelConnection(req.params.id);
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    if (out.record.lastStatus === 'error' || out.record.lastStatus === 'unreachable') {
      captureSystemError({
        conditionType: 'ai.provider_error',
        severity: 'high',
        module: 'ai',
        endpoint: `/api/v1/models/${req.params.id}/test`,
        method: 'POST',
        correlationId: (req as any).correlationId,
        requestId: (req as any).requestId,
        userActor: req.infraPrincipal!.sub,
        messageEn: `AI Model "${out.record.name}" test failed: ${out.record.lastError || out.record.lastStatus}`,
      });
    }
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'ai_model.test', req.params.id, 'success', out.record.lastStatus);
    return res.json({ success: true, model: out.record });
  }));

  v1.post('/agents', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const agent = upsertAiAgent(req.body || {});
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'ai_agent.upsert', agent.id, 'success');
    await runServiceDiscovery({ actor: req.infraPrincipal!.sub, reason: `ai_agent.upsert:${agent.id}`, apiCatalogPaths: API_CATALOG.map((e) => e.path) });
    return res.json({ success: true, agent });
  }));

  v1.post('/workflows/run', requireRole('operator'), async (req: Request, res: Response) => {
    try {
      const run = await startWorkflowRun({
        workflowId: String(req.body?.workflowId || 'wf-studio-audit'),
        agentId: String(req.body?.agentId || 'agent-studio-director'),
        inputObj: req.body?.input || {},
        bypassHitl: Boolean(req.body?.bypassHitl),
        requestedBy: req.infraPrincipal!.sub,
        correlationId: (req as any).correlationId,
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

  // ---- AI Execution Gateway Governance Routes ----
  v1.get('/gateway/policies', requireRole('operator'), (_req: Request, res: Response) => {
    return res.json({
      success: true,
      immutableRules: IMMUTABLE_GATEWAY_RULES,
      policies: listAgentGatewayPolicies(),
      approvals: listGatewayApprovalQueue(40),
      ledger: listGatewayAuditLedger(60),
    });
  });

  v1.post('/gateway/policies', requireRole('admin'), (req: Request, res: Response) => {
    const agentId = String(req.body?.agentId || '').trim();
    if (!agentId) {
      return res.status(400).json({ success: false, error: 'agentId is required', code: 'validation_error' });
    }
    const out = upsertAgentGatewayPolicy(req.body, req.infraPrincipal!.sub, req.infraPrincipal!.role);
    if (!out.ok) return res.status(403).json({ success: false, error: out.error, code: 'forbidden' });
    return res.json({ success: true, policy: out.policy });
  });

  v1.post('/gateway/approvals/:id/resolve', requireRole('admin'), (req: Request, res: Response) => {
    const out = resolveGatewayApprovalTicket({
      ticketId: req.params.id,
      approved: Boolean(req.body?.approved),
      adminActor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
      note: String(req.body?.note || ''),
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    return res.json({ success: true, ticket: out.ticket });
  });

  // ---- Database Intelligence Routes ----
  v1.post('/db-intel/schema', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const serviceDb = (['studio_core', 'ai_workflows', 'audit_security'].includes(req.body?.serviceDb)
      ? req.body.serviceDb
      : 'studio_core') as ServiceDbKey;
    const out = await inspectServiceSchema(
      serviceDb,
      String(req.body?.agentId || 'direct-operator'),
      req.infraPrincipal!.sub
    );
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, code: out.code, approvalTicketId: out.approvalTicketId });
    return res.json({ success: true, schema: out.data });
  }));

  v1.post('/db-intel/analyze', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const serviceDb = (['studio_core', 'ai_workflows', 'audit_security'].includes(req.body?.serviceDb)
      ? req.body.serviceDb
      : 'studio_core') as ServiceDbKey;
    const out = await analyzeDatabaseQuality(
      serviceDb,
      String(req.body?.agentId || 'direct-operator'),
      req.infraPrincipal!.sub
    );
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, code: out.code, approvalTicketId: out.approvalTicketId });
    return res.json({ success: true, analysis: out.data });
  }));

  v1.post('/db-intel/query', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const serviceDb = (['studio_core', 'ai_workflows', 'audit_security'].includes(req.body?.serviceDb)
      ? req.body.serviceDb
      : 'studio_core') as ServiceDbKey;
    const out = await executeSafeAnalyticalQuery({
      serviceDb,
      sql: String(req.body?.sql || ''),
      agentId: String(req.body?.agentId || 'direct-operator'),
      requestedBy: req.infraPrincipal!.sub,
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, code: out.code, approvalTicketId: out.approvalTicketId });
    return res.json({ success: true, queryResult: out.data });
  }));

  // ---- Multimodal AI Pipeline Routes ----
  v1.post('/multimodal/analyze', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = await runMultimodalPipeline({
      bundle: req.body?.bundle || {},
      preferredPluginId: req.body?.preferredPluginId ? String(req.body.preferredPluginId) : undefined,
      agentId: String(req.body?.agentId || 'direct-operator'),
      requestedBy: req.infraPrincipal!.sub,
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, code: out.code, approvalTicketId: out.approvalTicketId });
    return res.json({ success: true, result: out.data });
  }));

  // ---- Quality Intelligence Engine Routes ----
  v1.post('/quality/evaluate', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const domain = (['animation', 'multimodal', 'database'].includes(req.body?.domain)
      ? req.body.domain
      : 'animation') as QualityDomain;
    const out = await runQualityEvaluationAndRefine({
      domain,
      targetId: req.body?.targetId ? String(req.body.targetId) : undefined,
      autoRefineSafe: Boolean(req.body?.autoRefineSafe),
      agentId: String(req.body?.agentId || 'direct-operator'),
      requestedBy: req.infraPrincipal!.sub,
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, code: out.code, approvalTicketId: out.approvalTicketId });
    return res.json({ success: true, evaluation: out.data });
  }));

  // ---- 10-Module Technical Acceptance Test Runner ----
  v1.post('/qa/run', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const report = await runTechnicalAcceptanceSuite(req.infraPrincipal!.sub);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'qa.run_acceptance', 'all_modules', 'success', `${report.passedCount}/${report.totalCount}`);
    return res.json({ success: true, report });
  }));

  // ---- AI Animation Editing Co-Pilot Routes ----
  v1.get('/copilot/tools', (_req: Request, res: Response) => {
    return res.json({
      success: true,
      tools: EDITOR_TOOLS_REGISTRY,
      totalTools: EDITOR_TOOLS_REGISTRY.length,
    });
  });

  v1.post('/copilot/chat', asyncHandler(async (req: Request, res: Response) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt) {
      return res.status(400).json({ success: false, error: 'prompt is required.', code: 'validation_error' });
    }
    if (prompt.length > 2500) {
      return res.status(400).json({ success: false, error: 'prompt exceeds 2500 characters.', code: 'validation_error' });
    }
    const sessionId = String(req.body?.sessionId || 'studio-default');
    const activeLayerId = typeof req.body?.activeLayerId === 'string' && req.body.activeLayerId.trim()
      ? req.body.activeLayerId.trim()
      : null;
    const currentFrame = typeof req.body?.currentFrame === 'number' ? req.body.currentFrame : 0;
    const language = req.body?.language === 'fa' ? 'fa' : 'en';

    const out = await runCopilotRequest({
      sessionId,
      prompt,
      activeLayerId,
      currentFrame,
      projectContext: req.body?.projectContext || {},
      language,
    });

    if (!out.ok) {
      return res.status(out.status || 500).json({
        success: false,
        error: out.error,
        code: out.code || 'copilot_error',
      });
    }
    return res.json({ success: true, ...out });
  }));

  v1.post('/copilot/analyze', asyncHandler(async (req: Request, res: Response) => {
    const sessionId = String(req.body?.sessionId || 'studio-default');
    const language = req.body?.language === 'fa' ? 'fa' : 'en';
    const out = await analyzeCopilotScene({
      sessionId,
      projectContext: req.body?.projectContext || {},
      language,
    });
    return res.json({ success: true, ...out });
  }));

  v1.post('/copilot/feedback', (req: Request, res: Response) => {
    const outcome = ['accepted', 'rejected', 'undone'].includes(req.body?.outcome)
      ? req.body.outcome
      : 'accepted';
    const out = recordCopilotFeedback({
      sessionId: String(req.body?.sessionId || 'studio-default'),
      outcome,
      intent: typeof req.body?.intent === 'string' ? req.body.intent : undefined,
      toolsUsed: Array.isArray(req.body?.toolsUsed) ? req.body.toolsUsed.map(String).slice(0, 20) : undefined,
      preferenceHint: req.body?.preferenceHint,
    });
    return res.json({ success: true, ...out });
  });

  // ---- AI Animation Reverse Engineering & Character Extraction Routes ----
  const getReSession = (req: Request) =>
    String(req.headers['x-studio-session'] || req.query?.session || req.body?.sessionId || 'studio-default');

  v1.get('/reverse-engineering/jobs', (req: Request, res: Response) => {
    const jobs = listReverseEngineeringJobs(getReSession(req));
    return res.json({ success: true, jobs });
  });

  v1.post(
    '/reverse-engineering/upload',
    express.raw({
      limit: '52mb',
      type: ['video/mp4', 'video/quicktime', 'video/webm', 'application/octet-stream'],
    }),
    asyncHandler(async (req: Request, res: Response) => {
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const rawName = String(req.headers['x-file-name'] || req.query?.fileName || 'animation.mp4');
      let fileName = rawName;
      try {
        fileName = decodeURIComponent(rawName);
      } catch {
        fileName = rawName;
      }
      const rightsConfirmed = String(req.headers['x-rights-confirmed'] || req.query?.rightsConfirmed || 'false') === 'true';
      const out = await ingestReverseEngineeringVideo({
        sessionId: getReSession(req),
        fileName,
        mimeType: String(req.headers['content-type'] || 'video/mp4'),
        buffer: buf,
        rightsConfirmed,
      });
      if (!out.ok) {
        return res.status(out.status).json({ success: false, error: out.error, code: out.code });
      }
      return res.status(201).json({ success: true, job: out.job });
    })
  );

  v1.get('/reverse-engineering/jobs/:id', (req: Request, res: Response) => {
    const out = getReverseEngineeringJob(req.params.id, getReSession(req));
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
    return res.json({ success: true, job: out.job });
  });

  v1.get('/reverse-engineering/jobs/:id/media/:fileName', (req: Request, res: Response) => {
    const out = resolveJobMediaFile(req.params.id, getReSession(req), req.params.fileName);
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
    return res.sendFile(out.filePath);
  });

  v1.post('/reverse-engineering/jobs/:id/analyze', asyncHandler(async (req: Request, res: Response) => {
    const language = req.body?.language === 'fa' ? 'fa' : 'en';
    const out = await runReverseEngineeringAnalysis({
      jobId: req.params.id,
      sessionId: getReSession(req),
      language,
    });
    if (!out.ok) {
      return res.status(out.status || 500).json({ success: false, error: out.error, code: (out as any).code || 'analyze_error' });
    }
    return res.json({ success: true, ...out });
  }));

  v1.post('/reverse-engineering/jobs/:id/pause', (req: Request, res: Response) => {
    const pause = req.body?.pause !== false;
    const out = setReverseEngineeringPause(req.params.id, getReSession(req), pause);
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
    return res.json({ success: true, job: out.job });
  });

  v1.post('/reverse-engineering/jobs/:id/refine-mask', asyncHandler(async (req: Request, res: Response) => {
    const bbox = Array.isArray(req.body?.bbox) && req.body.bbox.length === 4 ? req.body.bbox.map(Number) : null;
    if (!bbox || bbox.some((n: number) => !Number.isFinite(n))) {
      return res.status(400).json({ success: false, error: 'bbox [ymin, xmin, ymax, xmax] is required.', code: 'validation_error' });
    }
    const out = await refineCharacterMaskCutout({
      jobId: req.params.id,
      sessionId: getReSession(req),
      characterId: String(req.body?.characterId || ''),
      bbox: bbox as [number, number, number, number],
      frameIndex: typeof req.body?.frameIndex === 'number' ? req.body.frameIndex : undefined,
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
    return res.json({ success: true, job: out.job });
  }));

  v1.post('/reverse-engineering/jobs/:id/reanimate', asyncHandler(async (req: Request, res: Response) => {
    const out = await generateReferenceBasedAnimation({
      jobId: req.params.id,
      sessionId: getReSession(req),
      sourceCharacterId: String(req.body?.sourceCharacterId || 'char-1'),
      newCharacterName: String(req.body?.newCharacterName || 'Re-Animated Hero'),
      replacementMode: ['studio-rig', 'restyle-ai', 'extracted-cutout'].includes(req.body?.replacementMode)
        ? req.body.replacementMode
        : 'studio-rig',
      characterColor: typeof req.body?.characterColor === 'string' ? req.body.characterColor : undefined,
      secondaryColor: typeof req.body?.secondaryColor === 'string' ? req.body.secondaryColor : undefined,
      backgroundStyle: typeof req.body?.backgroundStyle === 'string' ? req.body.backgroundStyle : undefined,
      backgroundColor: typeof req.body?.backgroundColor === 'string' ? req.body.backgroundColor : undefined,
      speedMultiplier: typeof req.body?.speedMultiplier === 'number' ? req.body.speedMultiplier : 1,
      loopMotion: Boolean(req.body?.loopMotion),
      trimStartRatio: typeof req.body?.trimStartRatio === 'number' ? req.body.trimStartRatio : 0,
      trimEndRatio: typeof req.body?.trimEndRatio === 'number' ? req.body.trimEndRatio : 1,
      language: req.body?.language === 'fa' ? 'fa' : 'en',
    });
    if (!out.ok) {
      return res.status(out.status || 500).json({ success: false, error: out.error, code: (out as any).code || 'reanimate_error' });
    }
    return res.json({ success: true, ...out });
  }));

  v1.delete('/reverse-engineering/jobs/:id', (req: Request, res: Response) => {
    const out = purgeReverseEngineeringJob(req.params.id, getReSession(req));
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error });
    return res.json({ success: true });
  });

  // ---- AI Smart Lens Context-Aware Scene Intelligence & Learning Routes ----
  const getLensSession = (req: Request) =>
    String(req.headers['x-studio-session'] || req.query?.session || req.body?.sessionId || 'studio-default');

  v1.get('/lens/profile', (req: Request, res: Response) => {
    const data = getLearnedLensProfiles(getLensSession(req));
    return res.json({ success: true, ...data });
  });

  v1.delete('/lens/profile', (req: Request, res: Response) => {
    resetLearnedLensProfile(getLensSession(req));
    return res.json({ success: true });
  });

  v1.post('/lens/analyze', asyncHandler(async (req: Request, res: Response) => {
    const language = req.body?.language === 'fa' ? 'fa' : 'en';
    const imageBase64 = typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64 : undefined;
    if (imageBase64 && imageBase64.length > 8_000_000) {
      return res.status(400).json({ success: false, error: 'Reference image exceeds 6MB limit.', code: 'validation_error' });
    }
    const out = await analyzeSceneForSmartLens({
      sessionId: getLensSession(req),
      language,
      userGoalHint: typeof req.body?.userGoalHint === 'string' ? req.body.userGoalHint.slice(0, 400) : undefined,
      sceneContext: req.body?.sceneContext || {},
      imageBase64,
      imageMimeType: typeof req.body?.imageMimeType === 'string' ? req.body.imageMimeType : undefined,
    });
    if (!out.ok) {
      return res.status(out.status || 500).json({
        success: false,
        error: out.error,
        code: (out as any).code || 'lens_analyze_error',
      });
    }
    return res.json({ success: true, ...out });
  }));

  v1.post('/lens/feedback', asyncHandler(async (req: Request, res: Response) => {
    const out = await recordLensLearningFeedback({
      sessionId: getLensSession(req),
      sceneType: String(req.body?.sceneType || 'General Scene'),
      lightingCondition: typeof req.body?.lightingCondition === 'string' ? req.body.lightingCondition : undefined,
      recommendedMode: String(req.body?.recommendedMode || 'portrait'),
      chosenMode: String(req.body?.chosenMode || 'portrait'),
      focalLength: Number(req.body?.focalLength) || 35,
      aperture: Number(req.body?.aperture) || 2.8,
      depthOfField: req.body?.depthOfField !== false,
      framingRule: String(req.body?.framingRule || 'rule-of-thirds'),
      accepted: req.body?.accepted !== false,
      feedbackNote: typeof req.body?.feedbackNote === 'string' ? req.body.feedbackNote : undefined,
    });
    if (!out.ok) {
      return res.status(out.status || 500).json({
        success: false,
        error: out.error,
        code: (out as any).code || 'lens_feedback_error',
      });
    }
    return res.json({ success: true, ...out });
  }));

  // ---- Native MCP JSON-RPC 2.0, Resources & Prompts ----
  v1.post('/mcp/rpc', requireRole('operator'), (req: Request, res: Response) => {
    const out = handleNativeMcpJsonRpc(req.body || {});
    return res.json(out);
  });

  v1.post('/mcp/resources/read', asyncHandler(async (req: Request, res: Response) => {
    const serverId = String(req.body?.serverId || 'mcp-kinetix-internal');
    const uri = String(req.body?.uri || '');
    const out = await readMcpResource(serverId, uri);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'mcp_resource_error' });
    return res.json({ success: true, resource: out.data });
  }));

  v1.post('/mcp/prompts/get', asyncHandler(async (req: Request, res: Response) => {
    const serverId = String(req.body?.serverId || 'mcp-kinetix-internal');
    const name = String(req.body?.name || '');
    const out = await getMcpPrompt(serverId, name, req.body?.arguments || {});
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'mcp_prompt_error' });
    return res.json({ success: true, prompt: out.data });
  }));

  // ---- RAG Knowledge Base, Semantic Search & Conversation Memory ----
  v1.get('/rag/documents', (_req: Request, res: Response) => {
    return res.json({ success: true, documents: listRagDocuments() });
  });

  v1.post('/rag/documents', requireRole('operator'), (req: Request, res: Response) => {
    const out = ingestRagDocument({
      title: String(req.body?.title || ''),
      content: String(req.body?.content || ''),
      source: typeof req.body?.source === 'string' ? req.body.source : 'studio-docs',
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'rag.ingest', out.docId, 'success', `chunks=${out.chunksIndexed}`);
    return res.status(201).json({ success: true, ...out });
  });

  v1.post('/rag/search', (req: Request, res: Response) => {
    const query = String(req.body?.query || '').trim();
    if (!query) return res.status(400).json({ success: false, error: 'query is required', code: 'validation_error' });
    const hits = searchRagIndex(query, Number(req.body?.topK || 5));
    return res.json({ success: true, query, hits });
  });

  v1.delete('/rag/documents/:docId', requireRole('operator'), (req: Request, res: Response) => {
    const ok = deleteRagDocument(req.params.docId);
    if (!ok) return res.status(404).json({ success: false, error: 'Document not found', code: 'not_found' });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'rag.delete', req.params.docId, 'success');
    return res.json({ success: true });
  });

  v1.get('/memory/sessions', (req: Request, res: Response) => {
    const sessionId = String(req.query?.sessionId || 'studio-default');
    return res.json({
      success: true,
      sessions: listMemorySessions(),
      turns: listMemoryTurns(sessionId, 40),
    });
  });

  v1.post('/memory/turns', (req: Request, res: Response) => {
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ success: false, error: 'message is required', code: 'validation_error' });
    const role = ['user', 'assistant', 'system'].includes(req.body?.role) ? req.body.role : 'user';
    const turn = appendConversationMemory({
      sessionId: String(req.body?.sessionId || 'studio-default'),
      role,
      message,
      intent: typeof req.body?.intent === 'string' ? req.body.intent : undefined,
    });
    return res.status(201).json({ success: true, turn });
  });

  v1.delete('/memory/sessions/:sessionId', requireRole('operator'), (req: Request, res: Response) => {
    const deleted = clearMemorySession(req.params.sessionId);
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'memory.clear', req.params.sessionId, 'success', `deleted=${deleted}`);
    return res.json({ success: true, deleted });
  });

  // ---- Product-Level Platform (Orgs, Feature Flags, Scoped API Keys, Webhooks, Prometheus Metrics) ----
  v1.get('/platform/overview', (_req: Request, res: Response) => {
    return res.json({
      success: true,
      organizations: listOrganizations(),
      featureFlags: listFeatureFlags(),
      apiKeys: listScopedApiKeys(),
      webhooks: listWebhookSubscriptions(),
      plugins: listPlatformPlugins(),
    });
  });

  v1.post('/platform/feature-flags', requireRole('operator'), (req: Request, res: Response) => {
    const out = upsertFeatureFlag({
      key: String(req.body?.key || ''),
      enabled: Boolean(req.body?.enabled),
      rolloutPercent: req.body?.rolloutPercent !== undefined ? Number(req.body.rolloutPercent) : undefined,
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      actor: req.infraPrincipal!.sub,
      role: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    return res.json({ success: true, flag: out.flag });
  });

  v1.post('/platform/api-keys', requireRole('operator'), (req: Request, res: Response) => {
    const out = createScopedApiKey({
      name: String(req.body?.name || ''),
      role: (req.body?.role as InfraRole) || 'operator',
      orgId: typeof req.body?.orgId === 'string' ? req.body.orgId : 'org-default',
      actor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(403).json({ success: false, error: out.error, code: 'forbidden' });
    return res.status(201).json({ success: true, secret: out.secret, apiKey: out.record });
  });

  v1.delete('/platform/api-keys/:id', requireRole('operator'), (req: Request, res: Response) => {
    const ok = revokeScopedApiKey(req.params.id, req.infraPrincipal!.sub, req.infraPrincipal!.role);
    if (!ok) return res.status(404).json({ success: false, error: 'API key not found', code: 'not_found' });
    return res.json({ success: true });
  });

  v1.post('/platform/webhooks', requireRole('operator'), (req: Request, res: Response) => {
    const out = registerWebhookSubscription({
      url: String(req.body?.url || ''),
      events: Array.isArray(req.body?.events) ? req.body.events : ['workflow.completed', 'mcp.tool_called'],
      actor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    return res.status(201).json({ success: true, signingSecret: out.signingSecret, webhook: out.webhook });
  });

  v1.post('/platform/webhooks/:id/test', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const result = await dispatchTestWebhook(req.params.id, req.infraPrincipal!.sub);
    if (!result.ok) return res.status(400).json({ success: false, error: result.error, code: 'webhook_error' });
    return res.json({ success: true, delivery: result });
  }));

  v1.delete('/platform/webhooks/:id', requireRole('operator'), (req: Request, res: Response) => {
    const ok = deleteWebhookSubscription(req.params.id, req.infraPrincipal!.sub, req.infraPrincipal!.role);
    if (!ok) return res.status(404).json({ success: false, error: 'Webhook not found', code: 'not_found' });
    return res.json({ success: true });
  });

  v1.get('/metrics', (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return res.send(renderPrometheusMetrics());
  });

  // ---- System Health Monitoring (Public Sanitized Summary) ----
  v1.get('/health/system', asyncHandler(async (req: Request, res: Response) => {
    if (req.query?.source === 'ui' || req.headers['x-studio-client']) {
      touchFrontendHeartbeat();
    }
    const [fastapiProbe, djangoProbe] = await Promise.all([
      probeUpstreamService(process.env.FASTAPI_URL, '/api/v1/health', 900),
      probeUpstreamService(process.env.DJANGO_URL, '/api/health', 900),
    ]);
    const health = evaluateSystemHealthSnapshot({
      upstreamProbes: { fastapi: fastapiProbe, django: djangoProbe },
    });
    return res.json({ success: true, health });
  }));

  // ---- RBAC-Protected Error & Alert Management Panel ----
  v1.get('/alerts/overview', requireRole('operator'), (req: Request, res: Response) => {
    const overviewData = getAlertsOverview(
      {
        severity: typeof req.query?.severity === 'string' ? req.query.severity : 'all',
        status: typeof req.query?.status === 'string' ? req.query.status : 'all',
        module: typeof req.query?.module === 'string' ? req.query.module : 'all',
        window: typeof req.query?.window === 'string' ? req.query.window : 'all',
        search: typeof req.query?.search === 'string' ? req.query.search : '',
        limit: Number(req.query?.limit || 80),
      },
      true
    );
    return res.json({ success: true, ...overviewData });
  });

  v1.post('/alerts/channels', requireRole('admin'), (req: Request, res: Response) => {
    const channels = Array.isArray(req.body?.channels) ? req.body.channels : [];
    const updated = updateNotificationChannels(channels, req.infraPrincipal!.sub, req.infraPrincipal!.role);
    return res.json({ success: true, channels: updated });
  });

  v1.post('/alerts/rules', requireRole('admin'), (req: Request, res: Response) => {
    const key = String(req.body?.key || '').trim();
    if (!key) {
      return res.status(400).json({ success: false, error: 'Rule key is required.', code: 'validation_error' });
    }
    const ok = updateAlertRule({
      key,
      enabled: req.body?.enabled !== false,
      thresholdValue: typeof req.body?.thresholdValue === 'number' ? req.body.thresholdValue : undefined,
      cooldownSec: typeof req.body?.cooldownSec === 'number' ? req.body.cooldownSec : undefined,
      actor: req.infraPrincipal!.sub,
      role: req.infraPrincipal!.role,
    });
    if (!ok) return res.status(404).json({ success: false, error: 'Alert rule not found.', code: 'not_found' });
    return res.json({ success: true });
  });

  v1.post('/alerts/test-notify', requireRole('operator'), (req: Request, res: Response) => {
    const sev = ['critical', 'high', 'medium', 'low', 'warning', 'info'].includes(req.body?.severity)
      ? req.body.severity
      : 'warning';
    const record = captureSystemError({
      conditionType: 'alerts.manual_test',
      severity: sev,
      module: 'alerts',
      endpoint: '/api/v1/alerts/test-notify',
      method: 'POST',
      correlationId: (req as any).correlationId,
      requestId: (req as any).requestId,
      userActor: req.infraPrincipal!.sub,
      messageEn: `Operator ${req.infraPrincipal!.sub} triggered a controlled ${sev} alert notification test.`,
      messageFa: `هشدار آزمایشی با سطح ${sev} توسط اپراتور ارسال شد.`,
      probableCause: 'Manual alert pipeline verification triggered from Infrastructure Control Center.',
      recommendedAction: 'Mark Acknowledged or Resolved after verifying notification delivery.',
    });
    writeAuditLog(req.infraPrincipal!.sub, req.infraPrincipal!.role, 'alerts.test_notify', record?.errorCode || 'test', 'success');
    return res.status(201).json({ success: true, alert: record });
  });

  v1.post('/alerts/purge', requireRole('admin'), (req: Request, res: Response) => {
    const days = typeof req.body?.retentionDays === 'number' ? req.body.retentionDays : undefined;
    const result = purgeExpiredErrorEvents(days, req.infraPrincipal!.sub, req.infraPrincipal!.role);
    return res.json({ success: true, ...result });
  });

  v1.get('/alerts/:id', requireRole('operator'), (req: Request, res: Response) => {
    const record = getAlertDetail(req.params.id, true);
    if (!record) return res.status(404).json({ success: false, error: 'Alert record not found.', code: 'not_found' });
    return res.json({ success: true, alert: record });
  });

  v1.post('/alerts/:id/status', requireRole('operator'), (req: Request, res: Response) => {
    const out = updateAlertStatus({
      id: req.params.id,
      status: req.body?.status,
      assignee: typeof req.body?.assignee === 'string' ? req.body.assignee : undefined,
      adminNotes: typeof req.body?.adminNotes === 'string' ? req.body.adminNotes : undefined,
      actor: req.infraPrincipal!.sub,
      role: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(out.status).json({ success: false, error: out.error, code: 'alert_update_error' });
    return res.json({ success: true, alert: out.alert });
  });

  // ---- Graph-Based System Architecture, Governance & Correlated E2E Tracing ----
  const apiPaths = API_CATALOG.map((ep) => ep.path);

  v1.get('/architecture/graph', (_req: Request, res: Response) => {
    return res.json({ success: true, ...getSystemArchitectureSnapshot(apiPaths) });
  });

  v1.get('/architecture/impact/:nodeId', (req: Request, res: Response) => {
    return res.json({ success: true, impact: analyzeNodeImpact(req.params.nodeId) });
  });

  v1.get('/architecture/audit', (_req: Request, res: Response) => {
    return res.json({ success: true, audit: runArchitectureAudit(apiPaths) });
  });

  v1.post('/architecture/edges/:edgeId/toggle', requireRole('admin'), (req: Request, res: Response) => {
    const out = toggleArchitectureEdge({
      edgeId: req.params.edgeId,
      enabled: Boolean(req.body?.enabled),
      actor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
      reason: typeof req.body?.reason === 'string' ? req.body.reason : '',
    });
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    return res.json({ success: true, edge: out.edge });
  });

  v1.post('/architecture/edges/:edgeId/contract', requireRole('admin'), (req: Request, res: Response) => {
    const out = updateArchitectureEdgeContract({
      edgeId: req.params.edgeId,
      dataContract: typeof req.body?.dataContract === 'string' ? req.body.dataContract : undefined,
      contractVersion: typeof req.body?.contractVersion === 'string' ? req.body.contractVersion : undefined,
      timeoutMs: typeof req.body?.timeoutMs === 'number' ? req.body.timeoutMs : undefined,
      maxRetries: typeof req.body?.maxRetries === 'number' ? req.body.maxRetries : undefined,
      dependencyLevel: req.body?.dependencyLevel as EdgeDependencyLevel | undefined,
      actor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    return res.json({ success: true, edge: out.edge });
  });

  v1.post('/architecture/edges/:edgeId/probe', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const out = await probeArchitectureEdge(req.params.edgeId, req.infraPrincipal!.sub);
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'probe_error' });
    return res.json({ success: true, edge: out.edge, latencyMs: out.latencyMs });
  }));

  v1.post('/architecture/trace/simulate', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const trace = await executeCorrelatedE2ETrace({
      actor: req.infraPrincipal!.sub,
      prompt: typeof req.body?.prompt === 'string' ? req.body.prompt : undefined,
      correlationId: (req as any).correlationId,
    });
    return res.status(201).json({ success: true, trace });
  }));

  v1.get('/architecture/outbox', requireRole('operator'), (_req: Request, res: Response) => {
    return res.json({ success: true, events: listOutboxEvents(60) });
  });

  v1.post('/architecture/outbox/flush', requireRole('operator'), asyncHandler(async (_req: Request, res: Response) => {
    const summary = await flushOutboxEvents(50);
    return res.json({ success: true, ...summary, events: listOutboxEvents(40) });
  }));

  // ---- Dynamic System Registry & Automatic Service Discovery ----
  v1.get('/registry/components', (req: Request, res: Response) => {
    const includeDeregistered = req.query?.includeDeregistered === 'true';
    return res.json({ success: true, components: listRegistryComponents(includeDeregistered) });
  });

  v1.post('/registry/components', requireRole('operator'), (req: Request, res: Response) => {
    const out = registerRegistryComponent({
      id: String(req.body?.id || ''),
      name: String(req.body?.name || ''),
      nameFa: typeof req.body?.nameFa === 'string' ? req.body.nameFa : undefined,
      componentType: req.body?.componentType || 'external',
      layer: typeof req.body?.layer === 'number' ? req.body.layer : 3,
      version: typeof req.body?.version === 'string' ? req.body.version : '1.0.0',
      description: typeof req.body?.description === 'string' ? req.body.description : undefined,
      protocol: typeof req.body?.protocol === 'string' ? req.body.protocol : undefined,
      endpointUrl: typeof req.body?.endpointUrl === 'string' ? req.body.endpointUrl : undefined,
      apiEndpoints: Array.isArray(req.body?.apiEndpoints) ? req.body.apiEndpoints : [],
      permissions: Array.isArray(req.body?.permissions) ? req.body.permissions : [],
      dependencies: Array.isArray(req.body?.dependencies) ? req.body.dependencies : [],
      connectionType: req.body?.connectionType,
      actor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'validation_error' });
    return res.status(201).json({ success: true, component: out.component });
  });

  v1.post('/registry/components/:id/heartbeat', requireRole('operator'), (req: Request, res: Response) => {
    const out = recordComponentHeartbeat({
      id: req.params.id,
      healthStatus: req.body?.healthStatus,
      actor: req.infraPrincipal!.sub,
    });
    if (!out.ok) return res.status(404).json({ success: false, error: out.error, code: 'not_found' });
    return res.json({ success: true, component: out.component });
  });

  v1.delete('/registry/components/:id', requireRole('admin'), (req: Request, res: Response) => {
    const out = deregisterRegistryComponent({
      id: req.params.id,
      actor: req.infraPrincipal!.sub,
      actorRole: req.infraPrincipal!.role,
    });
    if (!out.ok) return res.status(400).json({ success: false, error: out.error, code: 'deregister_error' });
    return res.json({ success: true });
  });

  v1.post('/registry/discover', requireRole('operator'), asyncHandler(async (req: Request, res: Response) => {
    const discovery = await runServiceDiscovery({
      actor: req.infraPrincipal!.sub,
      reason: 'Manual discovery triggered from Control Center',
      probeUpstreams: req.body?.probeUpstreams !== false,
      apiCatalogPaths: apiPaths,
    });
    return res.json({ success: true, discovery, snapshot: getSystemArchitectureSnapshot(apiPaths) });
  }));

  v1.get('/registry/versions', (_req: Request, res: Response) => {
    return res.json({ success: true, versions: listRegistryVersions(30) });
  });

  // Ensure unexpected errors are scrubbed cleanly without leaking stack or internal paths
  v1.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    res.locals.errorCaptured = true;
    return res.status(500).json(
      sanitizeInternalError(err, (req as any).requestId, {
        module: 'infra_v1',
        endpoint: `${req.baseUrl || ''}${req.path || ''}`,
        method: req.method,
        correlationId: (req as any).correlationId,
        userActor: String(req.infraPrincipal?.sub || 'anonymous'),
      })
    );
  });

  app.use('/api/v1', v1);
}
