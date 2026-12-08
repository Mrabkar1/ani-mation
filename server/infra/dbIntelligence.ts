import { getServiceDb, listDbConnections, ServiceDbKey } from './dbManager.ts';
import { executeThroughGateway, getAgentGatewayPolicy, validateSafeReadOnlySql } from './aiGateway.ts';

export interface SchemaColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  pk: boolean;
  sensitiveRedacted: boolean;
}

export interface SchemaTableInfo {
  name: string;
  rowCount: number;
  columns: SchemaColumnInfo[];
  indexes: { name: string; unique: boolean }[];
  foreignKeys: { table: string; from: string; to: string }[];
}

export interface DbQualityFinding {
  severity: 'info' | 'warn' | 'critical';
  table: string;
  category: 'missing_index' | 'duplicate_values' | 'null_anomaly' | 'payload_bloat' | 'pool_pressure';
  summary: string;
  recommendation: string;
}

const SENSITIVE_COL_RE = /(password|secret|token|api_key|encrypted)/i;

function assertSafeIdent(ident: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(ident)) {
    throw new Error(`Unsafe SQL identifier rejected: ${ident}`);
  }
  return ident;
}

export async function inspectServiceSchema(
  serviceDb: ServiceDbKey,
  agentId: string,
  requestedBy: string
) {
  return executeThroughGateway({
    agentId,
    requestedBy,
    operationType: 'read',
    tier: 'tier1_read',
    toolOrResource: 'db-intel.inspect_schema',
    databaseTarget: serviceDb,
    payload: { serviceDb },
    executor: async () => {
      const db = getServiceDb(serviceDb);
      const policy = getAgentGatewayPolicy(agentId);
      const tableRows = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC")
        .all() as { name: string }[];

      const tables: SchemaTableInfo[] = [];
      for (const t of tableRows) {
        if (!policy.allowedTables.includes('*') && !policy.allowedTables.includes(t.name) && agentId !== 'direct-operator') {
          continue;
        }
        const safeTbl = assertSafeIdent(t.name);
        const colsRaw = db.prepare(`PRAGMA table_info("${safeTbl}")`).all() as any[];
        const idxRaw = db.prepare(`PRAGMA index_list("${safeTbl}")`).all() as any[];
        const fkRaw = db.prepare(`PRAGMA foreign_key_list("${safeTbl}")`).all() as any[];
        const cntRow = db.prepare(`SELECT COUNT(*) as cnt FROM "${safeTbl}"`).get() as { cnt: number };

        tables.push({
          name: safeTbl,
          rowCount: Number(cntRow?.cnt || 0),
          columns: colsRaw.map((c) => ({
            name: c.name,
            type: c.type || 'TEXT',
            notNull: Boolean(c.notnull),
            pk: Boolean(c.pk),
            sensitiveRedacted: SENSITIVE_COL_RE.test(String(c.name)),
          })),
          indexes: idxRaw.map((ix) => ({ name: ix.name, unique: Boolean(ix.unique) })),
          foreignKeys: fkRaw.map((fk) => ({ table: fk.table, from: fk.from, to: fk.to })),
        });
      }

      return { serviceDb, tableCount: tables.length, tables };
    },
  });
}

export async function analyzeDatabaseQuality(
  serviceDb: ServiceDbKey,
  agentId: string,
  requestedBy: string
) {
  return executeThroughGateway({
    agentId,
    requestedBy,
    operationType: 'read',
    tier: 'tier1_read',
    toolOrResource: 'db-intel.analyze_quality',
    databaseTarget: serviceDb,
    payload: { serviceDb },
    executor: async () => {
      const db = getServiceDb(serviceDb);
      const schemaRes = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all() as { name: string }[];
      const findings: DbQualityFinding[] = [];
      let totalRows = 0;

      for (const { name } of schemaRes) {
        const tbl = assertSafeIdent(name);
        const cnt = (db.prepare(`SELECT COUNT(*) as c FROM "${tbl}"`).get() as { c: number }).c;
        totalRows += cnt;
        const idxs = db.prepare(`PRAGMA index_list("${tbl}")`).all() as any[];
        const cols = db.prepare(`PRAGMA table_info("${tbl}")`).all() as any[];

        if (cnt > 25 && idxs.length <= 1) {
          findings.push({
            severity: 'warn',
            table: tbl,
            category: 'missing_index',
            summary: `Table "${tbl}" has ${cnt} rows with only ${idxs.length} secondary index.`,
            recommendation: `CREATE INDEX IF NOT EXISTS idx_${tbl}_updated ON ${tbl}(created_at DESC);`,
          });
        }

        if (tbl === 'projects') {
          const dup = db
            .prepare('SELECT name, COUNT(*) as c FROM projects GROUP BY name HAVING c > 1')
            .all() as { name: string; c: number }[];
          for (const d of dup) {
            findings.push({
              severity: 'warn',
              table: tbl,
              category: 'duplicate_values',
              summary: `Duplicate project name "${d.name}" (${d.c} records).`,
              recommendation: 'Deduplicate archived revisions or enforce naming uniqueness per workspace.',
            });
          }
          const large = db
            .prepare('SELECT COUNT(*) as c FROM projects WHERE size_bytes > 1048576')
            .get() as { c: number };
          if (large.c > 0) {
            findings.push({
              severity: 'info',
              table: tbl,
              category: 'payload_bloat',
              summary: `${large.c} project blob(s) exceed 1 MB.`,
              recommendation: 'Offload static binary assets from project JSON into Asset Library storage.',
            });
          }
        }

        for (const col of cols) {
          if (!col.pk && !col.notnull && !SENSITIVE_COL_RE.test(col.name) && cnt > 0) {
            const safeCol = assertSafeIdent(col.name);
            const nulls = (
              db.prepare(`SELECT COUNT(*) as c FROM "${tbl}" WHERE "${safeCol}" IS NULL`).get() as { c: number }
            ).c;
            if (nulls > cnt * 0.6 && nulls >= 5) {
              findings.push({
                severity: 'info',
                table: tbl,
                category: 'null_anomaly',
                summary: `Column "${tbl}.${safeCol}" is NULL in ${nulls}/${cnt} rows.`,
                recommendation: 'Consider normalizing optional attributes or adding a default constraint.',
              });
            }
          }
        }
      }

      const conns = listDbConnections();
      const degraded = conns.filter((c) => c.enabled && c.lastStatus !== 'connected');
      for (const d of degraded) {
        findings.push({
          severity: 'critical',
          table: 'db_connections',
          category: 'pool_pressure',
          summary: `Connection "${d.name}" (${d.engine}) is "${d.lastStatus}"`,
          recommendation: d.lastError || 'Verify host reachability, TLS config, and credentials.',
        });
      }

      const healthScore = Math.max(
        40,
        100 - findings.reduce((acc, f) => acc + (f.severity === 'critical' ? 25 : f.severity === 'warn' ? 10 : 3), 0)
      );

      return {
        serviceDb,
        totalRows,
        tablesScanned: schemaRes.length,
        healthScore,
        externalDataSharingBlocked: true,
        findings,
      };
    },
  });
}

export async function executeSafeAnalyticalQuery(params: {
  serviceDb: ServiceDbKey;
  sql: string;
  agentId: string;
  requestedBy: string;
}) {
  const policy = getAgentGatewayPolicy(params.agentId);
  const effectiveAllow = params.agentId === 'direct-operator' ? ['*'] : policy.allowedTables;
  const check = validateSafeReadOnlySql(params.sql, effectiveAllow);

  if (!check.ok) {
    return executeThroughGateway({
      agentId: params.agentId,
      requestedBy: params.requestedBy,
      operationType: 'read',
      tier: 'tier1_read',
      toolOrResource: 'db-intel.query_rejected',
      databaseTarget: params.serviceDb,
      payload: { sql: params.sql, rejectedReason: check.error },
      executor: async () => {
        throw new Error(check.error);
      },
    });
  }

  return executeThroughGateway({
    agentId: params.agentId,
    requestedBy: params.requestedBy,
    operationType: 'read',
    tier: 'tier1_read',
    toolOrResource: 'db-intel.analytical_select',
    databaseTarget: params.serviceDb,
    tableTarget: check.tableReferenced,
    payload: { sql: check.normalizedSql },
    executor: async () => {
      const db = getServiceDb(params.serviceDb);
      const boundedSql = /\bLIMIT\b/i.test(check.normalizedSql)
        ? check.normalizedSql
        : `${check.normalizedSql} LIMIT 100`;

      const plan = db.prepare(`EXPLAIN QUERY PLAN ${boundedSql}`).all() as any[];
      const rawRows = db.prepare(boundedSql).all() as Record<string, unknown>[];

      // Strip any sensitive credential/hash columns defensively
      const rows = rawRows.map((row) => {
        const clean: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) {
          clean[k] = SENSITIVE_COL_RE.test(k) ? '[REDACTED_BY_DB_INTEL]' : v;
        }
        return clean;
      });

      const usesFullScan = plan.some((p) => String(p.detail || '').includes('SCAN'));
      return {
        serviceDb: params.serviceDb,
        table: check.tableReferenced,
        rowCount: rows.length,
        queryPlan: plan.map((p) => p.detail),
        optimizationHint: usesFullScan
          ? `Query performs a table scan on "${check.tableReferenced}"; consider indexing filter columns.`
          : 'Query uses an index cleanly.',
        rows,
      };
    },
  });
}
