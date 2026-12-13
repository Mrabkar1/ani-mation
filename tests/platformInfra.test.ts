import { beforeAll, describe, expect, test } from 'bun:test';
import { bootstrapInfraStorage } from '../server/infraControlPlane';
import {
  appendConversationMemory,
  chunkText,
  clearMemorySession,
  deleteRagDocument,
  ingestRagDocument,
  listMemoryTurns,
  searchRagIndex,
} from '../server/infra/ragMemoryEngine';
import {
  createScopedApiKey,
  deleteWebhookSubscription,
  listFeatureFlags,
  registerWebhookSubscription,
  renderPrometheusMetrics,
  revokeScopedApiKey,
  upsertFeatureFlag,
  verifyScopedApiKey,
} from '../server/infra/productPlatform';
import { handleNativeMcpJsonRpc } from '../server/infra/mcpHub';

beforeAll(() => {
  bootstrapInfraStorage();
});

describe('RAG Vector Index & Conversation Memory Engine', () => {
  test('chunkText splits long documents cleanly with overlap', () => {
    const longText = Array.from({ length: 40 }, (_, i) => `kinetix_segment_${i}_animation_curve`).join(' ');
    const chunks = chunkText(longText, 180, 30);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.length <= 180)).toBe(true);
  });

  test('ingests document, retrieves via semantic cosine search, and deletes cleanly', () => {
    const title = 'Quantum Keyframe Physics Spec';
    const ingest = ingestRagDocument({
      title,
      source: 'unit-test',
      content:
        'Elastic overshoot and damped spring harmonic trajectories keep character masks stable across 120fps motion synthesis.',
    });
    expect(ingest.ok).toBe(true);
    if (!ingest.ok) return;

    const hits = searchRagIndex('elastic spring harmonic trajectories', 5);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].docId).toBe(ingest.docId);
    expect(hits[0].score).toBeGreaterThan(0);

    const deleted = deleteRagDocument(ingest.docId);
    expect(deleted).toBe(true);
  });

  test('stores, lists, and clears multi-turn conversation memory sessions', () => {
    const sid = `test-session-${Date.now()}`;
    const turn = appendConversationMemory({
      sessionId: sid,
      role: 'user',
      message: 'Apply smooth bounce easing on frame 24.',
      intent: 'easing_update',
    });
    expect(turn.sessionId).toBe(sid);

    const turns = listMemoryTurns(sid, 10);
    expect(turns.length).toBe(1);
    expect(turns[0].message).toContain('bounce easing');

    const cleared = clearMemorySession(sid);
    expect(cleared).toBe(1);
    expect(listMemoryTurns(sid, 10).length).toBe(0);
  });
});

describe('Product Platform (Feature Flags, Scoped API Keys, SSRF Webhooks, Prometheus)', () => {
  test('creates and toggles runtime feature flags', () => {
    const key = 'test.platform_flag';
    const created = upsertFeatureFlag({
      key,
      enabled: true,
      rolloutPercent: 50,
      name: 'Test Flag',
      actor: 'unit-tester',
      role: 'admin',
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.flag.rolloutPercent).toBe(50);
    }
    const found = listFeatureFlags().find((f) => f.key === key);
    expect(found?.enabled).toBe(true);
  });

  test('issues SHA-256 hashed kx_live API key, authenticates principal, and revokes cleanly', () => {
    const res = createScopedApiKey({
      name: 'Test Runner Key',
      role: 'operator',
      actor: 'admin',
      actorRole: 'admin',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.secret.startsWith('kx_live_')).toBe(true);
    const principal = verifyScopedApiKey(res.secret);
    expect(principal?.role).toBe('operator');

    const revoked = revokeScopedApiKey(res.record.id, 'admin', 'admin');
    expect(revoked).toBe(true);
    expect(verifyScopedApiKey(res.secret)).toBeNull();
  });

  test('blocks internal/SSRF webhook targets and accepts HTTPS webhooks', () => {
    const blockedLoopback = registerWebhookSubscription({
      url: 'http://127.0.0.1:8080/hook',
      actor: 'admin',
      actorRole: 'admin',
    });
    expect(blockedLoopback.ok).toBe(false);

    const blockedMeta = registerWebhookSubscription({
      url: 'http://169.254.169.254/latest/meta-data/',
      actor: 'admin',
      actorRole: 'admin',
    });
    expect(blockedMeta.ok).toBe(false);

    const allowed = registerWebhookSubscription({
      url: 'https://hooks.example.com/kinetix-test',
      events: ['workflow.completed'],
      actor: 'admin',
      actorRole: 'admin',
    });
    expect(allowed.ok).toBe(true);
    if (allowed.ok) {
      expect(allowed.signingSecret.startsWith('whsec_')).toBe(true);
      expect(deleteWebhookSubscription(allowed.webhook.id, 'admin', 'admin')).toBe(true);
    }
  });

  test('renders Prometheus OpenMetrics text output', () => {
    const metrics = renderPrometheusMetrics();
    expect(metrics).toContain('# TYPE kinetix_uptime_seconds gauge');
    expect(metrics).toContain('kinetix_mcp_tool_calls_total');
    expect(metrics).toContain('kinetix_rag_queries_total');
    expect(metrics).toContain('kinetix_feature_flags_enabled');
  });
});

describe('Native MCP JSON-RPC 2.0 Server', () => {
  test('supports initialize, tools/list, resources/read, prompts/get, and tools/call', () => {
    const init = handleNativeMcpJsonRpc({ id: 1, method: 'initialize' });
    expect(init.result.protocolVersion).toBe('2025-03-26');

    const resRead = handleNativeMcpJsonRpc({
      id: 2,
      method: 'resources/read',
      params: { uri: 'kinetix://motion/interpolations' },
    });
    expect(resRead.result.contents[0].text).toContain('bounce');
    expect(resRead.result.contents[0].text).toContain('elastic');

    const promptGet = handleNativeMcpJsonRpc({
      id: 3,
      method: 'prompts/get',
      params: { name: 'motion_easing_refactor', arguments: { layerId: 'hero-layer' } },
    });
    expect(promptGet.result.messages[0].content.text).toContain('hero-layer');

    const toolCall = handleNativeMcpJsonRpc({
      id: 4,
      method: 'tools/call',
      params: { name: 'studio.rag_search', arguments: { query: 'LangGraph' } },
    });
    expect(toolCall.result.content[0].text).toContain('hits');

    const errRes = handleNativeMcpJsonRpc({ id: 5, method: 'unknown/method' });
    expect(errRes.error?.code).toBe(-32601);
  });
});
