import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import tls from 'node:tls';
import { DatabaseSync, backup } from 'node:sqlite';
import {
  decryptSecret,
  encryptSecret,
  maskSecret,
  resolveConfinedFile,
  validateDbHost,
} from './security.ts';

export type DbEngineType = 'sqlite' | 'postgresql' | 'mysql' | 'redis';
export type ServiceDbKey = 'studio_core' | 'ai_workflows' | 'audit_security';

export interface DbConnectionRecord {
  id: string;
  name: string;
  serviceDomain: string;
  engine: DbEngineType;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  hasPassword: boolean;
  passwordMasked: string;
  poolSize: number;
  timeoutMs: number;
  sslEnabled: boolean;
  leastPrivilegeRole: 'read_only' | 'read_write' | 'service_owner';
  enabled: boolean;
  isBuiltin: boolean;
  lastStatus: 'unknown' | 'connected' | 'unreachable' | 'auth_failed' | 'disabled';
  lastLatencyMs: number | null;
  lastError: string | null;
  lastCheckedAt: string | null;
}

export interface BackupArtifact {
  fileName: string;
  serviceDb: ServiceDbKey;
  sizeBytes: number;
  createdAt: string;
}

const DATA_DIR = path.resolve(process.env.KINETIX_DATA_DIR || path.join(process.cwd(), '.kinetix_data'));
const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const DB_PATHS: Record<ServiceDbKey, string> = {
  studio_core: path.join(DATA_DIR, 'studio_core.db'),
  ai_workflows: path.join(DATA_DIR, 'ai_workflows.db'),
  audit_security: path.join(DATA_DIR, 'audit_security.db'),
};

const dbs: Partial<Record<ServiceDbKey, DatabaseSync>> = {};

export function getServiceDb(key: ServiceDbKey): DatabaseSync {
  let db = dbs[key];
  if (!db) {
    db = new DatabaseSync(DB_PATHS[key]);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    dbs[key] = db;
  }
  return db;
}

interface MigrationDef {
  version: string;
  description: string;
  sql: string;
}

const MIGRATIONS: Record<ServiceDbKey, MigrationDef[]> = {
  studio_core: [
    {
      version: '0001_initial_projects',
      description: 'Create transactional projects and snapshots tables',
      sql: `
        CREATE TABLE IF NOT EXISTS projects (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          data_json TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1,
          size_bytes INTEGER NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at DESC);
      `,
    },
    {
      version: '0002_project_owners',
      description: 'Create project ownership mapping table for client isolation',
      sql: `
        CREATE TABLE IF NOT EXISTS project_owners (
          project_id TEXT PRIMARY KEY,
          owner_key TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `,
    },
  ],
  ai_workflows: [
    {
      version: '0001_models_mcp_agents',
      description: 'Create encrypted model configs, MCP server registry, and agent policies',
      sql: `
        CREATE TABLE IF NOT EXISTS ai_models (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          provider TEXT NOT NULL,
          model_id TEXT NOT NULL,
          base_url TEXT,
          encrypted_api_key TEXT,
          temperature REAL NOT NULL DEFAULT 0.2,
          max_tokens INTEGER NOT NULL DEFAULT 4096,
          timeout_ms INTEGER NOT NULL DEFAULT 45000,
          monthly_budget_usd REAL NOT NULL DEFAULT 50.0,
          requests_count INTEGER NOT NULL DEFAULT 0,
          estimated_tokens INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1,
          is_default INTEGER NOT NULL DEFAULT 0,
          last_status TEXT NOT NULL DEFAULT 'unknown',
          last_checked_at TEXT,
          last_error TEXT
        );
        CREATE TABLE IF NOT EXISTS mcp_servers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          transport TEXT NOT NULL,
          endpoint_url TEXT NOT NULL,
          protocol_version TEXT NOT NULL DEFAULT '2025-03-26',
          encrypted_token TEXT,
          timeout_ms INTEGER NOT NULL DEFAULT 10000,
          max_retries INTEGER NOT NULL DEFAULT 2,
          rate_limit_rpm INTEGER NOT NULL DEFAULT 60,
          allowed_tools_json TEXT NOT NULL DEFAULT '["*"]',
          tools_json TEXT NOT NULL DEFAULT '[]',
          resources_json TEXT NOT NULL DEFAULT '[]',
          prompts_json TEXT NOT NULL DEFAULT '[]',
          enabled INTEGER NOT NULL DEFAULT 1,
          is_internal INTEGER NOT NULL DEFAULT 0,
          last_status TEXT NOT NULL DEFAULT 'unknown',
          last_latency_ms INTEGER,
          last_error TEXT,
          last_checked_at TEXT
        );
        CREATE TABLE IF NOT EXISTS mcp_logs (
          id TEXT PRIMARY KEY,
          server_id TEXT NOT NULL,
          agent_id TEXT,
          method TEXT NOT NULL,
          tool_name TEXT,
          status TEXT NOT NULL,
          latency_ms INTEGER NOT NULL,
          request_preview TEXT,
          response_preview TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS ai_agents (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          role_description TEXT NOT NULL,
          model_config_id TEXT NOT NULL,
          allowed_mcp_ids_json TEXT NOT NULL DEFAULT '[]',
          allowed_tools_json TEXT NOT NULL DEFAULT '[]',
          require_human_approval INTEGER NOT NULL DEFAULT 1,
          max_steps INTEGER NOT NULL DEFAULT 6,
          enabled INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
      `,
    },
    {
      version: '0002_langgraph_workflows',
      description: 'Create LangGraph workflows, runs, and step checkpoints tables',
      sql: `
        CREATE TABLE IF NOT EXISTS workflow_definitions (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          nodes_json TEXT NOT NULL,
          edges_json TEXT NOT NULL,
          hitl_node_id TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS workflow_runs (
          id TEXT PRIMARY KEY,
          workflow_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          status TEXT NOT NULL,
          input_json TEXT NOT NULL,
          state_json TEXT NOT NULL,
          current_node TEXT,
          error_text TEXT,
          started_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS workflow_checkpoints (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          step_index INTEGER NOT NULL,
          node_id TEXT NOT NULL,
          branch_tag TEXT,
          status TEXT NOT NULL,
          state_snapshot_json TEXT NOT NULL,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_wf_checkpoints_run ON workflow_checkpoints(run_id, step_index);
      `,
    },
    {
      version: '0003_multimodal_quality',
      description: 'Create multimodal results cache, plugin registry, and quality evaluation history',
      sql: `
        CREATE TABLE IF NOT EXISTS multimodal_results (
          id TEXT PRIMARY KEY,
          modalities_json TEXT NOT NULL,
          provider_id TEXT NOT NULL,
          input_summary TEXT NOT NULL,
          extracted_features_json TEXT NOT NULL,
          cross_modal_links_json TEXT NOT NULL,
          validation_ok INTEGER NOT NULL DEFAULT 1,
          confidence REAL NOT NULL DEFAULT 0.0,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          reusable_key TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_mm_reusable ON multimodal_results(reusable_key);
        CREATE TABLE IF NOT EXISTS quality_evaluations (
          id TEXT PRIMARY KEY,
          domain TEXT NOT NULL,
          target_id TEXT NOT NULL,
          score REAL NOT NULL,
          passed INTEGER NOT NULL,
          metrics_json TEXT NOT NULL,
          findings_json TEXT NOT NULL,
          applied_fixes_json TEXT NOT NULL,
          iteration INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL
        );
      `,
    },
    {
      version: '0004_copilot_memory',
      description: 'Create Animation Co-Pilot conversation history and user preference memory tables',
      sql: `
        CREATE TABLE IF NOT EXISTS copilot_conversations (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          role TEXT NOT NULL,
          message TEXT NOT NULL,
          intent TEXT,
          risk_level TEXT,
          plan_json TEXT NOT NULL DEFAULT '[]',
          applied_status TEXT NOT NULL DEFAULT 'pending',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_copilot_conv_session ON copilot_conversations(session_id, created_at);
        CREATE TABLE IF NOT EXISTS copilot_preferences (
          session_id TEXT NOT NULL,
          pref_key TEXT NOT NULL,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (session_id, pref_key)
        );
      `,
    },
    {
      version: '0005_reverse_engineering',
      description: 'Create AI Animation Reverse Engineering jobs and checkpoint state table',
      sql: `
        CREATE TABLE IF NOT EXISTS reverse_eng_jobs (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          file_name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          file_size_bytes INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'ingested',
          stage TEXT NOT NULL DEFAULT 'ingest',
          progress_pct INTEGER NOT NULL DEFAULT 0,
          pause_requested INTEGER NOT NULL DEFAULT 0,
          rights_confirmed INTEGER NOT NULL DEFAULT 0,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          result_json TEXT,
          error_text TEXT,
          retention_expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_re_jobs_session ON reverse_eng_jobs(session_id, created_at DESC);
      `,
    },
    {
      version: '0006_smart_lens_learning',
      description: 'Create Smart Lens interaction history and continuous learned preference profile tables',
      sql: `
        CREATE TABLE IF NOT EXISTS lens_interactions (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          scene_type TEXT NOT NULL,
          lighting_condition TEXT NOT NULL,
          recommended_mode TEXT NOT NULL,
          chosen_mode TEXT NOT NULL,
          focal_length INTEGER NOT NULL,
          aperture REAL NOT NULL,
          depth_of_field INTEGER NOT NULL DEFAULT 1,
          framing_rule TEXT NOT NULL,
          accepted INTEGER NOT NULL DEFAULT 1,
          feedback_note TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_lens_inter_session ON lens_interactions(session_id, created_at DESC);
        CREATE TABLE IF NOT EXISTS lens_learned_profiles (
          session_id TEXT NOT NULL,
          scene_type TEXT NOT NULL,
          preferred_mode TEXT NOT NULL,
          preferred_focal_length INTEGER NOT NULL,
          preferred_aperture REAL NOT NULL,
          preferred_framing_rule TEXT NOT NULL,
          dof_preferred INTEGER NOT NULL DEFAULT 1,
          interaction_count INTEGER NOT NULL DEFAULT 0,
          acceptance_count INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL,
          PRIMARY KEY (session_id, scene_type)
        );
      `,
    },
    {
      version: '0007_rag_and_memory',
      description: 'Create RAG vector chunk store and platform agent memory table',
      sql: `
        CREATE TABLE IF NOT EXISTS rag_chunks (
          id TEXT PRIMARY KEY,
          doc_id TEXT NOT NULL,
          title TEXT NOT NULL,
          source TEXT NOT NULL,
          chunk_index INTEGER NOT NULL,
          content TEXT NOT NULL,
          terms_json TEXT NOT NULL,
          norm REAL NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_rag_doc ON rag_chunks(doc_id, chunk_index);
      `,
    },
  ],
  audit_security: [
    {
      version: '0001_connections_audit_auth',
      description: 'Create multi-DB connection registry, RBAC credentials, and immutable audit log',
      sql: `
        CREATE TABLE IF NOT EXISTS db_connections (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          service_domain TEXT NOT NULL,
          engine TEXT NOT NULL,
          host TEXT NOT NULL,
          port INTEGER NOT NULL,
          database_name TEXT NOT NULL,
          username TEXT NOT NULL,
          encrypted_password TEXT,
          pool_size INTEGER NOT NULL DEFAULT 10,
          timeout_ms INTEGER NOT NULL DEFAULT 5000,
          ssl_enabled INTEGER NOT NULL DEFAULT 0,
          least_privilege_role TEXT NOT NULL DEFAULT 'read_write',
          enabled INTEGER NOT NULL DEFAULT 1,
          is_builtin INTEGER NOT NULL DEFAULT 0,
          last_status TEXT NOT NULL DEFAULT 'unknown',
          last_latency_ms INTEGER,
          last_error TEXT,
          last_checked_at TEXT
        );
        CREATE TABLE IF NOT EXISTS auth_accounts (
          username TEXT PRIMARY KEY,
          role TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_logs (
          id TEXT PRIMARY KEY,
          actor TEXT NOT NULL,
          role TEXT NOT NULL,
          action TEXT NOT NULL,
          target TEXT NOT NULL,
          outcome TEXT NOT NULL,
          detail TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
      `,
    },
    {
      version: '0002_ai_gateway_governance',
      description: 'Create AI Execution Gateway policies, workflow leases, approval queue, and audit ledger',
      sql: `
        CREATE TABLE IF NOT EXISTS gateway_agent_policies (
          agent_id TEXT PRIMARY KEY,
          can_read INTEGER NOT NULL DEFAULT 1,
          can_write INTEGER NOT NULL DEFAULT 0,
          can_update INTEGER NOT NULL DEFAULT 0,
          can_delete INTEGER NOT NULL DEFAULT 0,
          can_execute INTEGER NOT NULL DEFAULT 1,
          allowed_databases_json TEXT NOT NULL DEFAULT '["studio_core","ai_workflows"]',
          allowed_tables_json TEXT NOT NULL DEFAULT '["projects","workflow_definitions","workflow_runs","ai_models"]',
          allowed_apis_json TEXT NOT NULL DEFAULT '["/api/v1/multimodal/analyze","/api/v1/db-intel/analyze","/api/v1/quality/evaluate"]',
          allowed_tools_json TEXT NOT NULL DEFAULT '["*"]',
          max_rpm INTEGER NOT NULL DEFAULT 60,
          max_timeout_ms INTEGER NOT NULL DEFAULT 15000,
          max_chain_depth INTEGER NOT NULL DEFAULT 5,
          violation_count INTEGER NOT NULL DEFAULT 0,
          suspended INTEGER NOT NULL DEFAULT 0,
          updated_by TEXT NOT NULL DEFAULT 'system',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS gateway_workflow_leases (
          id TEXT PRIMARY KEY,
          workflow_run_id TEXT NOT NULL,
          agent_id TEXT NOT NULL,
          scoped_permissions_json TEXT NOT NULL,
          expires_at TEXT NOT NULL,
          revoked INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS gateway_approval_queue (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL,
          requested_by TEXT NOT NULL,
          tier TEXT NOT NULL,
          operation_type TEXT NOT NULL,
          tool_or_resource TEXT NOT NULL,
          database_target TEXT,
          table_target TEXT,
          sanitized_payload_json TEXT NOT NULL,
          rollback_snapshot_json TEXT,
          status TEXT NOT NULL DEFAULT 'pending_approval',
          reviewed_by TEXT,
          review_note TEXT,
          created_at TEXT NOT NULL,
          reviewed_at TEXT
        );
        CREATE TABLE IF NOT EXISTS gateway_audit_ledger (
          id TEXT PRIMARY KEY,
          agent_id TEXT NOT NULL,
          requested_by TEXT NOT NULL,
          tool_or_resource TEXT NOT NULL,
          operation_type TEXT NOT NULL,
          tier TEXT NOT NULL,
          database_target TEXT,
          table_target TEXT,
          sanitized_request TEXT,
          sanitized_response TEXT,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          resource_cost_units REAL NOT NULL DEFAULT 0.0,
          approval_status TEXT NOT NULL,
          outcome TEXT NOT NULL,
          rollback_available INTEGER NOT NULL DEFAULT 0,
          rollback_info_json TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_gw_ledger_created ON gateway_audit_ledger(created_at DESC);
      `,
    },
    {
      version: '0003_product_platform_infra',
      description: 'Create organizations, feature flags, scoped API keys, and webhook subscriptions',
      sql: `
        CREATE TABLE IF NOT EXISTS platform_organizations (
          id TEXT PRIMARY KEY,
          slug TEXT UNIQUE NOT NULL,
          name TEXT NOT NULL,
          plan_tier TEXT NOT NULL DEFAULT 'enterprise',
          max_agents INTEGER NOT NULL DEFAULT 25,
          max_monthly_tokens INTEGER NOT NULL DEFAULT 2000000,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS platform_feature_flags (
          key TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          enabled INTEGER NOT NULL DEFAULT 1,
          rollout_percent INTEGER NOT NULL DEFAULT 100,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS platform_api_keys (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          name TEXT NOT NULL,
          key_prefix TEXT NOT NULL,
          key_hash TEXT UNIQUE NOT NULL,
          role TEXT NOT NULL DEFAULT 'operator',
          scopes_json TEXT NOT NULL DEFAULT '[]',
          revoked INTEGER NOT NULL DEFAULT 0,
          last_used_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS platform_webhooks (
          id TEXT PRIMARY KEY,
          org_id TEXT NOT NULL,
          url TEXT NOT NULL,
          events_json TEXT NOT NULL DEFAULT '["*"]',
          secret_hash TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          last_status TEXT NOT NULL DEFAULT 'registered',
          deliveries_count INTEGER NOT NULL DEFAULT 0,
          last_delivered_at TEXT,
          created_at TEXT NOT NULL
        );
      `,
    },
    {
      version: '0004_error_alert_management',
      description: 'Create persistent enterprise error events, alert rules, notification channels, and delivery logs',
      sql: `
        CREATE TABLE IF NOT EXISTS error_events (
          id TEXT PRIMARY KEY,
          error_code TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          severity TEXT NOT NULL,
          module TEXT NOT NULL,
          endpoint TEXT NOT NULL DEFAULT '',
          method TEXT NOT NULL DEFAULT '',
          http_status INTEGER,
          correlation_id TEXT NOT NULL DEFAULT '',
          request_id TEXT NOT NULL DEFAULT '',
          user_actor TEXT NOT NULL DEFAULT 'anonymous',
          message_fa TEXT NOT NULL,
          message_en TEXT NOT NULL,
          probable_cause TEXT NOT NULL,
          recommended_action TEXT NOT NULL,
          stack_trace_masked TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open',
          assignee TEXT NOT NULL DEFAULT '',
          admin_notes TEXT NOT NULL DEFAULT '',
          status_history_json TEXT NOT NULL DEFAULT '[]',
          occurrence_count INTEGER NOT NULL DEFAULT 1,
          first_seen_at TEXT NOT NULL,
          last_seen_at TEXT NOT NULL,
          resolved_at TEXT,
          resolved_by TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}'
        );
        CREATE INDEX IF NOT EXISTS idx_err_fingerprint ON error_events(fingerprint, status, last_seen_at DESC);
        CREATE INDEX IF NOT EXISTS idx_err_severity_time ON error_events(severity, last_seen_at DESC);
        CREATE INDEX IF NOT EXISTS idx_err_status_time ON error_events(status, last_seen_at DESC);
        CREATE INDEX IF NOT EXISTS idx_err_code ON error_events(error_code);

        CREATE TABLE IF NOT EXISTS alert_rules (
          key TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          condition_type TEXT NOT NULL,
          severity TEXT NOT NULL,
          threshold_value REAL NOT NULL DEFAULT 1,
          cooldown_sec INTEGER NOT NULL DEFAULT 120,
          enabled INTEGER NOT NULL DEFAULT 1,
          triggered_count INTEGER NOT NULL DEFAULT 0,
          last_triggered_at TEXT
        );

        CREATE TABLE IF NOT EXISTS notification_channels (
          severity TEXT PRIMARY KEY,
          in_app INTEGER NOT NULL DEFAULT 1,
          sse INTEGER NOT NULL DEFAULT 1,
          email INTEGER NOT NULL DEFAULT 0,
          telegram INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notification_deliveries (
          id TEXT PRIMARY KEY,
          error_id TEXT NOT NULL,
          error_code TEXT NOT NULL,
          channel TEXT NOT NULL,
          status TEXT NOT NULL,
          detail TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notif_deliv_time ON notification_deliveries(created_at DESC);
      `,
    },
    {
      version: '0005_system_graph_outbox',
      description: 'Create graph edge contracts, transactional outbox events, correlation trace spans, and graph governance history',
      sql: `
        CREATE TABLE IF NOT EXISTS graph_edge_policies (
          edge_id TEXT PRIMARY KEY,
          source_node TEXT NOT NULL,
          target_node TEXT NOT NULL,
          connection_type TEXT NOT NULL,
          data_contract TEXT NOT NULL,
          contract_version TEXT NOT NULL DEFAULT '1.0.0',
          authentication TEXT NOT NULL DEFAULT 'internal_trusted',
          authorization TEXT NOT NULL DEFAULT 'operator',
          dependency_level TEXT NOT NULL DEFAULT 'high',
          enabled INTEGER NOT NULL DEFAULT 1,
          timeout_ms INTEGER NOT NULL DEFAULT 5000,
          max_retries INTEGER NOT NULL DEFAULT 1,
          request_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          last_latency_ms INTEGER,
          last_status TEXT NOT NULL DEFAULT 'online',
          last_error TEXT,
          last_checked_at TEXT,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS outbox_events (
          id TEXT PRIMARY KEY,
          event_type TEXT NOT NULL,
          aggregate_type TEXT NOT NULL,
          aggregate_id TEXT NOT NULL,
          correlation_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          attempts INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          created_at TEXT NOT NULL,
          published_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_outbox_status_time ON outbox_events(status, created_at ASC);
        CREATE INDEX IF NOT EXISTS idx_outbox_corr ON outbox_events(correlation_id);

        CREATE TABLE IF NOT EXISTS trace_spans (
          id TEXT PRIMARY KEY,
          correlation_id TEXT NOT NULL,
          edge_id TEXT NOT NULL,
          source_node TEXT NOT NULL,
          target_node TEXT NOT NULL,
          operation TEXT NOT NULL,
          status TEXT NOT NULL,
          latency_ms INTEGER NOT NULL DEFAULT 0,
          detail_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_trace_corr_time ON trace_spans(correlation_id, created_at ASC);

        CREATE TABLE IF NOT EXISTS graph_change_history (
          id TEXT PRIMARY KEY,
          edge_id TEXT NOT NULL,
          actor TEXT NOT NULL,
          actor_role TEXT NOT NULL,
          action TEXT NOT NULL,
          previous_json TEXT NOT NULL,
          next_json TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_graph_hist_time ON graph_change_history(created_at DESC);
      `,
    },
    {
      version: '0006_dynamic_registry',
      description: 'Create persistent Dynamic System Registry components, version snapshots, and edge runtime observation tracking',
      sql: `
        CREATE TABLE IF NOT EXISTS system_registry_components (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          name_fa TEXT NOT NULL DEFAULT '',
          component_type TEXT NOT NULL,
          layer INTEGER NOT NULL DEFAULT 3,
          version TEXT NOT NULL DEFAULT '1.0.0',
          description TEXT NOT NULL DEFAULT '',
          health_status TEXT NOT NULL DEFAULT 'online',
          operational_status TEXT NOT NULL DEFAULT 'active',
          source_mode TEXT NOT NULL DEFAULT 'discovered_internal',
          protocol TEXT NOT NULL DEFAULT 'REST',
          module_path TEXT NOT NULL DEFAULT '',
          endpoint_url TEXT NOT NULL DEFAULT '',
          api_endpoints_json TEXT NOT NULL DEFAULT '[]',
          mcp_tools_json TEXT NOT NULL DEFAULT '[]',
          agents_json TEXT NOT NULL DEFAULT '[]',
          permissions_json TEXT NOT NULL DEFAULT '[]',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          registered_by TEXT NOT NULL DEFAULT 'system-discovery',
          last_heartbeat TEXT NOT NULL,
          last_activity TEXT,
          error_count INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reg_comp_type ON system_registry_components(component_type, operational_status);

        CREATE TABLE IF NOT EXISTS system_registry_versions (
          id TEXT PRIMARY KEY,
          version_num INTEGER NOT NULL,
          snapshot_hash TEXT NOT NULL,
          actor TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT '',
          components_count INTEGER NOT NULL DEFAULT 0,
          edges_count INTEGER NOT NULL DEFAULT 0,
          summary_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reg_ver_num ON system_registry_versions(version_num DESC);

        ALTER TABLE graph_edge_policies ADD COLUMN edge_origin TEXT NOT NULL DEFAULT 'declared_contract';
        ALTER TABLE graph_edge_policies ADD COLUMN last_success_at TEXT;
      `,
    },
  ],
};

export function runDatabaseMigrations(targetKey?: ServiceDbKey): {
  results: { database: ServiceDbKey; applied: string[]; totalApplied: number }[];
} {
  const keys: ServiceDbKey[] = targetKey
    ? [targetKey]
    : ['studio_core', 'ai_workflows', 'audit_security'];
  const results: { database: ServiceDbKey; applied: string[]; totalApplied: number }[] = [];

  for (const key of keys) {
    const db = getServiceDb(key);
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
    const existingRows = db.prepare('SELECT version FROM schema_migrations').all() as {
      version: string;
    }[];
    const existingSet = new Set(existingRows.map((r) => r.version));
    const newlyApplied: string[] = [];

    for (const mig of MIGRATIONS[key]) {
      if (existingSet.has(mig.version)) continue;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.exec(mig.sql);
        db.prepare(
          'INSERT INTO schema_migrations (version, description, applied_at) VALUES (?, ?, ?)'
        ).run(mig.version, mig.description, new Date().toISOString());
        db.exec('COMMIT');
        newlyApplied.push(mig.version);
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }

    const total = (
      db.prepare('SELECT COUNT(*) as cnt FROM schema_migrations').get() as { cnt: number }
    ).cnt;
    results.push({ database: key, applied: newlyApplied, totalApplied: total });
  }

  return { results };
}

function seedBuiltinDbConnections() {
  const db = getServiceDb('audit_security');
  const defaults: Array<{
    id: string;
    name: string;
    serviceDomain: string;
    engine: DbEngineType;
    host: string;
    port: number;
    databaseName: string;
    username: string;
    leastPrivilegeRole: 'read_only' | 'read_write' | 'service_owner';
  }> = [
    {
      id: 'db-studio-core',
      name: 'Studio Core Projects DB',
      serviceDomain: 'studio_core (Projects & Assets)',
      engine: 'sqlite',
      host: 'local-file',
      port: 0,
      databaseName: 'studio_core.db',
      username: 'studio_svc',
      leastPrivilegeRole: 'service_owner',
    },
    {
      id: 'db-ai-workflows',
      name: 'AI & LangGraph Checkpoints DB',
      serviceDomain: 'ai_workflows (LangGraph, Agents, MCP)',
      engine: 'sqlite',
      host: 'local-file',
      port: 0,
      databaseName: 'ai_workflows.db',
      username: 'ai_engine_svc',
      leastPrivilegeRole: 'service_owner',
    },
    {
      id: 'db-audit-security',
      name: 'Security & Audit Governance DB',
      serviceDomain: 'audit_security (RBAC, Vault Metadata, Logs)',
      engine: 'sqlite',
      host: 'local-file',
      port: 0,
      databaseName: 'audit_security.db',
      username: 'security_svc',
      leastPrivilegeRole: 'service_owner',
    },
  ];

  const insert = db.prepare(`
    INSERT OR IGNORE INTO db_connections (
      id, name, service_domain, engine, host, port, database_name, username,
      encrypted_password, pool_size, timeout_ms, ssl_enabled, least_privilege_role,
      enabled, is_builtin, last_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', 8, 5000, 0, ?, 1, 1, 'connected')
  `);
  for (const item of defaults) {
    insert.run(
      item.id,
      item.name,
      item.serviceDomain,
      item.engine,
      item.host,
      item.port,
      item.databaseName,
      item.username,
      item.leastPrivilegeRole
    );
  }
}

export function initializeDatabases(): void {
  runDatabaseMigrations();
  seedBuiltinDbConnections();
}

export function writeAuditLog(
  actor: string,
  role: string,
  action: string,
  target: string,
  outcome: 'success' | 'denied' | 'error',
  detail = ''
) {
  try {
    const db = getServiceDb('audit_security');
    db.prepare(
      'INSERT INTO audit_logs (id, actor, role, action, target, outcome, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      crypto.randomUUID(),
      actor.slice(0, 64),
      role.slice(0, 32),
      action.slice(0, 80),
      target.slice(0, 120),
      outcome,
      detail.slice(0, 400),
      new Date().toISOString()
    );
  } catch {
    // audit write never crashes caller
  }
}

export function listAuditLogs(limit = 80) {
  const db = getServiceDb('audit_security');
  return db
    .prepare(
      'SELECT id, actor, role, action, target, outcome, detail, created_at as createdAt FROM audit_logs ORDER BY created_at DESC LIMIT ?'
    )
    .all(Math.max(1, Math.min(200, limit)));
}

function mapDbRow(row: any): DbConnectionRecord {
  const enc = String(row.encrypted_password || '');
  return {
    id: row.id,
    name: row.name,
    serviceDomain: row.service_domain,
    engine: row.engine,
    host: row.host,
    port: row.port,
    databaseName: row.database_name,
    username: row.username,
    hasPassword: Boolean(enc),
    passwordMasked: maskSecret(enc, true),
    poolSize: row.pool_size,
    timeoutMs: row.timeout_ms,
    sslEnabled: Boolean(row.ssl_enabled),
    leastPrivilegeRole: row.least_privilege_role,
    enabled: Boolean(row.enabled),
    isBuiltin: Boolean(row.is_builtin),
    lastStatus: row.last_status,
    lastLatencyMs: row.last_latency_ms ?? null,
    lastError: row.last_error ?? null,
    lastCheckedAt: row.last_checked_at ?? null,
  };
}

export function listDbConnections(): DbConnectionRecord[] {
  const db = getServiceDb('audit_security');
  const rows = db.prepare('SELECT * FROM db_connections ORDER BY is_builtin DESC, name ASC').all();
  return rows.map(mapDbRow);
}

export function upsertDbConnection(input: {
  id?: string;
  name: string;
  serviceDomain: string;
  engine: DbEngineType;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  password?: string;
  poolSize?: number;
  timeoutMs?: number;
  sslEnabled?: boolean;
  leastPrivilegeRole?: 'read_only' | 'read_write' | 'service_owner';
  enabled?: boolean;
}): { ok: true; record: DbConnectionRecord } | { ok: false; error: string } {
  const db = getServiceDb('audit_security');
  const hostCheck =
    input.engine === 'sqlite'
      ? { ok: true as const, host: input.host || 'local-file' }
      : validateDbHost(input.host);
  if (!hostCheck.ok) return { ok: false, error: hostCheck.error };

  const id = input.id && /^[a-zA-Z0-9_-]{2,64}$/.test(input.id) ? input.id : `db-${crypto.randomUUID().slice(0, 8)}`;
  const existing = db.prepare('SELECT * FROM db_connections WHERE id = ?').get(id) as any;

  let encPassword = existing?.encrypted_password || '';
  if (typeof input.password === 'string' && input.password.trim().length > 0) {
    encPassword = encryptSecret(input.password.trim());
  }

  const defaultPort =
    input.engine === 'postgresql'
      ? 5432
      : input.engine === 'mysql'
      ? 3306
      : input.engine === 'redis'
      ? 6379
      : 0;

  const port = Math.max(0, Math.min(65535, Math.round(Number(input.port ?? defaultPort) || defaultPort)));
  const poolSize = Math.max(1, Math.min(100, Math.round(Number(input.poolSize || 10))));
  const timeoutMs = Math.max(500, Math.min(30000, Math.round(Number(input.timeoutMs || 4000))));

  db.prepare(`
    INSERT INTO db_connections (
      id, name, service_domain, engine, host, port, database_name, username,
      encrypted_password, pool_size, timeout_ms, ssl_enabled, least_privilege_role,
      enabled, is_builtin, last_status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unknown')
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      service_domain = excluded.service_domain,
      engine = excluded.engine,
      host = excluded.host,
      port = excluded.port,
      database_name = excluded.database_name,
      username = excluded.username,
      encrypted_password = excluded.encrypted_password,
      pool_size = excluded.pool_size,
      timeout_ms = excluded.timeout_ms,
      ssl_enabled = excluded.ssl_enabled,
      least_privilege_role = excluded.least_privilege_role,
      enabled = excluded.enabled
  `).run(
    id,
    input.name.trim().slice(0, 80),
    input.serviceDomain.trim().slice(0, 80),
    input.engine,
    hostCheck.host,
    port,
    input.databaseName.trim().slice(0, 80),
    input.username.trim().slice(0, 64),
    encPassword,
    poolSize,
    timeoutMs,
    input.sslEnabled ? 1 : 0,
    input.leastPrivilegeRole || 'read_write',
    input.enabled === false ? 0 : 1,
    existing?.is_builtin ? 1 : 0
  );

  const row = db.prepare('SELECT * FROM db_connections WHERE id = ?').get(id);
  return { ok: true, record: mapDbRow(row) };
}

export function deleteDbConnection(id: string): { ok: true } | { ok: false; error: string } {
  const db = getServiceDb('audit_security');
  const existing = db.prepare('SELECT is_builtin FROM db_connections WHERE id = ?').get(id) as any;
  if (!existing) return { ok: false, error: 'Database connection not found' };
  if (existing.is_builtin) return { ok: false, error: 'Cannot delete built-in service database' };
  db.prepare('DELETE FROM db_connections WHERE id = ?').run(id);
  return { ok: true };
}

async function probeTcpOrProtocol(
  engine: DbEngineType,
  host: string,
  port: number,
  timeoutMs: number,
  sslEnabled: boolean,
  password: string
): Promise<{ status: DbConnectionRecord['lastStatus']; latencyMs: number; error: string | null }> {
  const started = Date.now();
  return new Promise((resolve) => {
    let settled = false;
    const done = (
      status: DbConnectionRecord['lastStatus'],
      error: string | null
    ) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ status, latencyMs: Date.now() - started, error });
    };

    const onConnect = () => {
      if (engine === 'redis') {
        if (password) {
          socket.write(`*2\r\n$4\r\nAUTH\r\n$${Buffer.byteLength(password)}\r\n${password}\r\n`);
        }
        socket.write('*1\r\n$4\r\nPING\r\n');
      } else if (engine === 'postgresql') {
        // Standard PostgreSQL SSLRequest probe packet (8 bytes: length=8, code=80877103)
        const buf = Buffer.alloc(8);
        buf.writeInt32BE(8, 0);
        buf.writeInt32BE(80877103, 4);
        socket.write(buf);
      } else {
        // MySQL sends initial greeting packet immediately upon connect
      }
    };

    const socket: net.Socket = sslEnabled
      ? tls.connect({ host, port, rejectUnauthorized: true, servername: host }, onConnect)
      : net.createConnection({ host, port }, onConnect);

    socket.setTimeout(Math.max(500, Math.min(12000, timeoutMs)));

    socket.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      if (engine === 'redis') {
        if (text.includes('+PONG')) {
          done('connected', null);
        } else if (text.includes('-NOAUTH') || text.includes('-WRONGPASS') || text.includes('-ERR')) {
          done('auth_failed', text.trim().slice(0, 140));
        } else {
          done('connected', null);
        }
      } else if (engine === 'postgresql') {
        // 'S' (SSL supported) or 'N' (SSL not supported) indicates live PG server
        if (chunk.length >= 1 && (chunk[0] === 0x53 || chunk[0] === 0x4e)) {
          done('connected', null);
        } else {
          done('connected', null);
        }
      } else {
        // MySQL server greeting packet
        if (chunk.length >= 5) done('connected', null);
      }
    });

    socket.on('timeout', () => done('unreachable', `Connection timed out after ${timeoutMs}ms`));
    socket.on('error', (err: any) => {
      const code = err?.code || 'ERR';
      done('unreachable', `${code}: ${err?.message || 'Unable to reach host'}`);
    });
  });
}

export async function testDbConnection(
  id: string
): Promise<{ ok: true; record: DbConnectionRecord } | { ok: false; error: string }> {
  const db = getServiceDb('audit_security');
  const row = db.prepare('SELECT * FROM db_connections WHERE id = ?').get(id) as any;
  if (!row) return { ok: false, error: 'Database connection not found' };

  const checkedAt = new Date().toISOString();
  if (!row.enabled) {
    db.prepare(
      'UPDATE db_connections SET last_status = ?, last_latency_ms = NULL, last_error = ?, last_checked_at = ? WHERE id = ?'
    ).run('disabled', 'Connection disabled by administrator', checkedAt, id);
    return { ok: true, record: mapDbRow(db.prepare('SELECT * FROM db_connections WHERE id = ?').get(id)) };
  }

  let status: DbConnectionRecord['lastStatus'] = 'unknown';
  let latencyMs = 0;
  let error: string | null = null;

  if (row.engine === 'sqlite') {
    const start = Date.now();
    try {
      const svcKey: ServiceDbKey | null =
        row.database_name === 'studio_core.db'
          ? 'studio_core'
          : row.database_name === 'ai_workflows.db'
          ? 'ai_workflows'
          : row.database_name === 'audit_security.db'
          ? 'audit_security'
          : null;

      if (svcKey) {
        const targetDb = getServiceDb(svcKey);
        targetDb.prepare('SELECT 1 AS ok').get();
      } else {
        const confined = resolveConfinedFile(DATA_DIR, path.basename(row.database_name));
        if (!confined) throw new Error('SQLite filename must match ^[a-zA-Z0-9_-]+.db$ inside data dir');
        const ext = new DatabaseSync(confined);
        ext.prepare('SELECT 1 AS ok').get();
        ext.close();
      }
      status = 'connected';
      latencyMs = Date.now() - start;
    } catch (err: any) {
      status = 'unreachable';
      latencyMs = Date.now() - start;
      error = err?.message || 'SQLite probe failed';
    }
  } else {
    let plainPwd = '';
    if (row.encrypted_password) {
      const dec = decryptSecret(row.encrypted_password);
      if (dec.ok) plainPwd = dec.value;
    }
    const res = await probeTcpOrProtocol(
      row.engine,
      row.host,
      row.port,
      row.timeout_ms,
      Boolean(row.ssl_enabled),
      plainPwd
    );
    status = res.status;
    latencyMs = res.latencyMs;
    error = res.error;
  }

  db.prepare(
    'UPDATE db_connections SET last_status = ?, last_latency_ms = ?, last_error = ?, last_checked_at = ? WHERE id = ?'
  ).run(status, latencyMs, error, checkedAt, id);

  return {
    ok: true,
    record: mapDbRow(db.prepare('SELECT * FROM db_connections WHERE id = ?').get(id)),
  };
}

export async function createDatabaseBackup(serviceDb: ServiceDbKey): Promise<BackupArtifact> {
  const db = getServiceDb(serviceDb);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const fileName = `${serviceDb}_${stamp}.db`;
  const destPath = resolveConfinedFile(BACKUP_DIR, fileName);
  if (!destPath) throw new Error('Invalid backup filename');
  await backup(db, destPath);
  const stat = fs.statSync(destPath);
  return {
    fileName,
    serviceDb,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

export function listDatabaseBackups(): BackupArtifact[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => /^[a-zA-Z0-9_-]{1,64}\.db$/.test(f));
  return files
    .map((fileName) => {
      const full = path.join(BACKUP_DIR, fileName);
      const st = fs.statSync(full);
      const serviceDb: ServiceDbKey = fileName.startsWith('ai_workflows')
        ? 'ai_workflows'
        : fileName.startsWith('audit_security')
        ? 'audit_security'
        : 'studio_core';
      return {
        fileName,
        serviceDb,
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function restoreDatabaseBackup(fileName: string): { ok: true; serviceDb: ServiceDbKey } | { ok: false; error: string } {
  const srcPath = resolveConfinedFile(BACKUP_DIR, fileName);
  if (!srcPath || !fs.existsSync(srcPath)) {
    return { ok: false, error: 'Backup file not found' };
  }
  const serviceDb: ServiceDbKey = fileName.startsWith('ai_workflows')
    ? 'ai_workflows'
    : fileName.startsWith('audit_security')
    ? 'audit_security'
    : 'studio_core';

  // Verify integrity of backup before swapping
  const verifyDb = new DatabaseSync(srcPath);
  try {
    const check = verifyDb.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (check.integrity_check !== 'ok') {
      return { ok: false, error: 'Backup failed SQLite integrity_check' };
    }
  } finally {
    verifyDb.close();
  }

  // Close active handle, restore file, reopen & run migrations
  const existing = dbs[serviceDb];
  if (existing) {
    existing.close();
    delete dbs[serviceDb];
  }
  fs.copyFileSync(srcPath, DB_PATHS[serviceDb]);
  getServiceDb(serviceDb);
  runDatabaseMigrations(serviceDb);
  return { ok: true, serviceDb };
}

// ---- Transactional Studio Core Project Persistence ----
export function createStudioProject(name: string, data: any, sizeBytes: number, ownerKey?: string) {
  const db = getServiceDb('studio_core');
  const id = crypto.randomUUID();
  const updatedAt = new Date().toISOString();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'INSERT INTO projects (id, name, data_json, version, size_bytes, updated_at) VALUES (?, ?, ?, 1, ?, ?)'
    ).run(id, name, JSON.stringify(data), sizeBytes, updatedAt);
    if (ownerKey && ownerKey.trim().length >= 8) {
      db.prepare('INSERT OR REPLACE INTO project_owners (project_id, owner_key, created_at) VALUES (?, ?, ?)').run(
        id,
        ownerKey.trim().slice(0, 128),
        updatedAt
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { id, name, version: 1, sizeBytes, updatedAt };
}

export function getStudioProject(id: string, ownerKey?: string) {
  const db = getServiceDb('studio_core');
  const row = db
    .prepare('SELECT id, name, data_json, version, size_bytes, updated_at FROM projects WHERE id = ?')
    .get(id) as any;
  if (!row) return null;
  const ownerRow = db.prepare('SELECT owner_key FROM project_owners WHERE project_id = ?').get(id) as { owner_key: string } | undefined;
  if (ownerRow?.owner_key && ownerRow.owner_key !== (ownerKey || '').trim()) {
    return { forbidden: true as const };
  }
  return {
    forbidden: false as const,
    id: row.id,
    name: row.name,
    version: row.version,
    sizeBytes: row.size_bytes,
    updatedAt: row.updated_at,
    data: JSON.parse(row.data_json),
  };
}

export function listStudioProjectsSummary() {
  const db = getServiceDb('studio_core');
  return db
    .prepare('SELECT id, name, version, size_bytes as sizeBytes, updated_at as updatedAt FROM projects ORDER BY updated_at DESC LIMIT 50')
    .all();
}

export function updateStudioProject(
  id: string,
  name: string,
  data: any,
  sizeBytes: number,
  expectedVersion?: number,
  ownerKey?: string
):
  | { status: 'not_found' }
  | { status: 'forbidden' }
  | { status: 'conflict'; currentVersion: number }
  | { status: 'ok'; project: { id: string; name: string; version: number; sizeBytes: number; updatedAt: string } } {
  const db = getServiceDb('studio_core');
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db.prepare('SELECT version FROM projects WHERE id = ?').get(id) as any;
    if (!existing) {
      db.exec('ROLLBACK');
      return { status: 'not_found' };
    }
    const ownerRow = db.prepare('SELECT owner_key FROM project_owners WHERE project_id = ?').get(id) as { owner_key: string } | undefined;
    if (ownerRow?.owner_key && ownerRow.owner_key !== (ownerKey || '').trim()) {
      db.exec('ROLLBACK');
      return { status: 'forbidden' };
    }
    if (expectedVersion !== undefined && expectedVersion !== existing.version) {
      db.exec('ROLLBACK');
      return { status: 'conflict', currentVersion: existing.version };
    }
    const nextVersion = existing.version + 1;
    const updatedAt = new Date().toISOString();
    db.prepare(
      'UPDATE projects SET name = ?, data_json = ?, version = ?, size_bytes = ?, updated_at = ? WHERE id = ?'
    ).run(name, JSON.stringify(data), nextVersion, sizeBytes, updatedAt, id);
    db.exec('COMMIT');
    return {
      status: 'ok',
      project: { id, name, version: nextVersion, sizeBytes, updatedAt },
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function checkAllServiceDatabasesHealth(): {
  overallStatus: 'healthy' | 'degraded' | 'unavailable';
  databases: Array<{
    key: ServiceDbKey;
    status: 'healthy' | 'unavailable';
    latencyMs: number;
    error: string | null;
  }>;
} {
  const keys: ServiceDbKey[] = ['studio_core', 'ai_workflows', 'audit_security'];
  const databases: Array<{
    key: ServiceDbKey;
    status: 'healthy' | 'unavailable';
    latencyMs: number;
    error: string | null;
  }> = [];
  let unavailableCount = 0;

  for (const key of keys) {
    const started = Date.now();
    try {
      const db = getServiceDb(key);
      db.prepare('SELECT 1 AS ok').get();
      databases.push({
        key,
        status: 'healthy',
        latencyMs: Date.now() - started,
        error: null,
      });
    } catch (err: any) {
      unavailableCount += 1;
      databases.push({
        key,
        status: 'unavailable',
        latencyMs: Date.now() - started,
        error: String(err?.message || 'Database probe failed').slice(0, 200),
      });
    }
  }

  const overallStatus =
    unavailableCount === 0
      ? 'healthy'
      : unavailableCount >= keys.length
      ? 'unavailable'
      : 'degraded';

  return { overallStatus, databases };
}

