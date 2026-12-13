import crypto from 'node:crypto';
import { getServiceDb } from './dbManager.ts';

export interface RagDocumentSummary {
  docId: string;
  title: string;
  source: string;
  chunkCount: number;
  createdAt: string;
  preview: string;
}

export interface RagSearchHit {
  chunkId: string;
  docId: string;
  title: string;
  source: string;
  score: number;
  content: string;
}

export interface MemoryTurnRecord {
  id: string;
  sessionId: string;
  role: string;
  message: string;
  intent: string | null;
  riskLevel: string | null;
  createdAt: string;
}

let ragQueriesTotal = 0;

export function getRagQueryCount(): number {
  return ragQueriesTotal;
}

export function tokenizeText(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .match(/[a-z0-9\u0600-\u06ff_]{2,}/g) || [];
}

export function computeTfVector(text: string): { terms: Record<string, number>; norm: number } {
  const tokens = tokenizeText(text);
  if (tokens.length === 0) return { terms: {}, norm: 0 };
  const counts: Record<string, number> = {};
  for (const tok of tokens) {
    counts[tok] = (counts[tok] || 0) + 1;
  }
  const total = tokens.length;
  const terms: Record<string, number> = {};
  let sq = 0;
  for (const [k, cnt] of Object.entries(counts)) {
    const tf = Number((cnt / total).toFixed(6));
    terms[k] = tf;
    sq += tf * tf;
  }
  return { terms, norm: Math.sqrt(sq) };
}

export function cosineSimilarity(
  vecA: Record<string, number>,
  normA: number,
  vecB: Record<string, number>,
  normB: number
): number {
  if (normA <= 0 || normB <= 0) return 0;
  let dot = 0;
  for (const [k, val] of Object.entries(vecA)) {
    if (vecB[k]) dot += val * vecB[k];
  }
  return Number((dot / (normA * normB)).toFixed(4));
}

export function chunkText(text: string, chunkSize = 420, overlap = 60): string[] {
  const cleaned = (text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= chunkSize) return [cleaned];
  const out: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    const end = Math.min(cleaned.length, start + chunkSize);
    out.push(cleaned.slice(start, end).trim());
    if (end >= cleaned.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return out;
}

export function seedRagKnowledgeBase() {
  const db = getServiceDb('ai_workflows');
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM rag_chunks').get() as { cnt: number };
  if (existing.cnt > 0) return;

  ingestRagDocument({
    title: 'Kinetix Modular Python & Native MCP Architecture',
    source: 'architecture-blueprint',
    content:
      'Kinetix runs a modular backend combining FastAPI v1 REST APIs, LangChain multi-provider routing (Gemini, OpenAI, Anthropic, Ollama), LangGraph stateful checkpoints with Human-in-the-Loop gates, and a native MCP JSON-RPC 2.0 server exposing Tools, Resources, and Prompts guarded by strict Agent ACL boundaries.',
  });
  ingestRagDocument({
    title: 'Timeline Keyframes, Bounce & Elastic Motion Physics',
    source: 'motion-engine-docs',
    content:
      'Kinetix timeline and Graph Editor support linear, easeIn, easeOut, easeInOut, bounce, elastic, bezier, and hold curves, batch multi-keyframe easing updates via Shift/Ctrl selection or right-click context menu, plus GPU-safe spring kinematics with configurable stiffness, damping, and mass.',
  });
  ingestRagDocument({
    title: 'Enterprise Security, RBAC, API Keys & Webhook Governance',
    source: 'security-guide',
    content:
      'Platform operations enforce role-based access control (viewer, operator, admin), scrypt password hashing, HMAC-SHA256 JWT tokens, SHA-256 hashed scoped API keys (kx_live_*), AES-256-GCM encrypted vault credentials, SSRF host blocking, and HMAC-signed event webhooks.',
  });
}

export function ingestRagDocument(input: {
  title: string;
  content: string;
  source?: string;
}): { ok: true; docId: string; chunksIndexed: number } | { ok: false; error: string } {
  const title = (input.title || '').trim().slice(0, 160);
  const content = (input.content || '').trim().slice(0, 40000);
  const source = (input.source || 'studio-docs').trim().slice(0, 120) || 'studio-docs';
  if (title.length < 2 || content.length < 8) {
    return { ok: false, error: 'Document title and content (min 8 chars) are required.' };
  }

  const db = getServiceDb('ai_workflows');
  const docId = `doc-${crypto.randomUUID().slice(0, 10)}`;
  const pieces = chunkText(content);
  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT INTO rag_chunks (id, doc_id, title, source, chunk_index, content, terms_json, norm, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    pieces.forEach((piece, idx) => {
      const { terms, norm } = computeTfVector(`${title} ${piece}`);
      insert.run(`${docId}:${idx}`, docId, title, source, idx, piece, JSON.stringify(terms), norm, now);
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { ok: true, docId, chunksIndexed: pieces.length };
}

export function listRagDocuments(): RagDocumentSummary[] {
  const db = getServiceDb('ai_workflows');
  const rows = db
    .prepare(
      `SELECT doc_id as docId, title, source, COUNT(*) as chunkCount, MIN(created_at) as createdAt, MIN(content) as preview
       FROM rag_chunks GROUP BY doc_id ORDER BY createdAt DESC LIMIT 50`
    )
    .all() as any[];
  return rows.map((r) => ({
    docId: r.docId,
    title: r.title,
    source: r.source,
    chunkCount: Number(r.chunkCount),
    createdAt: r.createdAt,
    preview: String(r.preview || '').slice(0, 160),
  }));
}

export function deleteRagDocument(docId: string): boolean {
  const db = getServiceDb('ai_workflows');
  const res = db.prepare('DELETE FROM rag_chunks WHERE doc_id = ?').run(docId);
  return Number(res.changes) > 0;
}

export function searchRagIndex(query: string, topK = 5): RagSearchHit[] {
  ragQueriesTotal += 1;
  const { terms: qTerms, norm: qNorm } = computeTfVector(query);
  if (qNorm <= 0) return [];

  const db = getServiceDb('ai_workflows');
  const rows = db.prepare('SELECT id, doc_id, title, source, content, terms_json, norm FROM rag_chunks').all() as any[];
  const scored: RagSearchHit[] = [];

  for (const r of rows) {
    const cTerms = JSON.parse(r.terms_json || '{}');
    const score = cosineSimilarity(qTerms, qNorm, cTerms, Number(r.norm || 0));
    if (score > 0) {
      scored.push({
        chunkId: r.id,
        docId: r.doc_id,
        title: r.title,
        source: r.source,
        score,
        content: r.content,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, Math.max(1, Math.min(20, topK)));
}

export function appendConversationMemory(input: {
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  message: string;
  intent?: string;
}): MemoryTurnRecord {
  const db = getServiceDb('ai_workflows');
  const id = crypto.randomUUID();
  const sessionId = (input.sessionId || 'studio-default').trim().slice(0, 80) || 'studio-default';
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO copilot_conversations (id, session_id, role, message, intent, risk_level, plan_json, applied_status, created_at)
    VALUES (?, ?, ?, ?, ?, 'low', '[]', 'stored', ?)
  `).run(id, sessionId, input.role, input.message.trim().slice(0, 4000), input.intent || null, createdAt);

  return {
    id,
    sessionId,
    role: input.role,
    message: input.message.trim().slice(0, 4000),
    intent: input.intent || null,
    riskLevel: 'low',
    createdAt,
  };
}

export function listMemoryTurns(sessionId = 'studio-default', limit = 30): MemoryTurnRecord[] {
  const db = getServiceDb('ai_workflows');
  const rows = db
    .prepare(
      `SELECT id, session_id as sessionId, role, message, intent, risk_level as riskLevel, created_at as createdAt
       FROM copilot_conversations WHERE session_id = ? ORDER BY created_at DESC LIMIT ?`
    )
    .all(sessionId, Math.max(1, Math.min(100, limit))) as unknown as MemoryTurnRecord[];
  return rows.reverse();
}

export function listMemorySessions(): { sessionId: string; turnsCount: number; lastActivity: string }[] {
  const db = getServiceDb('ai_workflows');
  return db
    .prepare(
      `SELECT session_id as sessionId, COUNT(*) as turnsCount, MAX(created_at) as lastActivity
       FROM copilot_conversations GROUP BY session_id ORDER BY lastActivity DESC LIMIT 30`
    )
    .all() as any[];
}

export function clearMemorySession(sessionId: string): number {
  const db = getServiceDb('ai_workflows');
  const res = db.prepare('DELETE FROM copilot_conversations WHERE session_id = ?').run(sessionId);
  return Number(res.changes || 0);
}
