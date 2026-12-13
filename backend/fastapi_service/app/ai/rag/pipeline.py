"""RAG Knowledge Index, TF-IDF/Vector Cosine Embedding Engine & Semantic Search."""
from __future__ import annotations

import math
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Any

from ...core.observability import MetricsRegistry
from ...models.domain import RagDocumentChunk
from ...repositories.base import PlatformRepository

_TOKEN_RE = re.compile(r"[a-zA-Z0-9\u0600-\u06FF_]{2,}")


def tokenize(text: str) -> list[str]:
    return [tok.lower() for tok in _TOKEN_RE.findall(text or "")]


def compute_tf_vector(text: str) -> tuple[dict[str, float], float]:
    tokens = tokenize(text)
    if not tokens:
        return {}, 0.0
    counts = Counter(tokens)
    total = float(len(tokens))
    tf = {term: round(cnt / total, 6) for term, cnt in counts.items()}
    norm = math.sqrt(sum(v * v for v in tf.values()))
    return tf, norm


def cosine_similarity(vec_a: dict[str, float], norm_a: float, vec_b: dict[str, float], norm_b: float) -> float:
    if norm_a <= 0.0 or norm_b <= 0.0:
        return 0.0
    dot = sum(val * vec_b.get(term, 0.0) for term, val in vec_a.items())
    return round(dot / (norm_a * norm_b), 4)


def chunk_text(text: str, *, chunk_size: int = 420, overlap: int = 60) -> list[str]:
    cleaned = re.sub(r"\s+", " ", (text or "").strip())
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]
    chunks: list[str] = []
    start = 0
    while start < len(cleaned):
        end = min(len(cleaned), start + chunk_size)
        chunks.append(cleaned[start:end].strip())
        if end >= len(cleaned):
            break
        start = max(start + 1, end - overlap)
    return chunks


class RagService:
    def __init__(self, repo: PlatformRepository, metrics: MetricsRegistry) -> None:
        self.repo = repo
        self.metrics = metrics
        self._seed_docs()

    def _seed_docs(self) -> None:
        if self.repo.list_rag_chunks():
            return
        self.ingest(
            title="Kinetix Modular Python & MCP Architecture",
            source="system-architecture",
            content=(
                "Kinetix Studio combines a React 19 animation canvas with a Modular Monolith backend: "
                "FastAPI v1 endpoints, LangChain provider abstraction for Gemini, OpenAI, Anthropic, and Ollama, "
                "LangGraph stateful checkpoints with Human-in-the-Loop gates, and a native MCP JSON-RPC 2.0 server "
                "exposing Tools, Resources, and Prompts guarded by RBAC Agent ACL boundaries."
            ),
        )
        self.ingest(
            title="Keyframe Easing & Motion Physics Guide",
            source="motion-reference",
            content=(
                "Kinetix timeline and Graph Editor support linear, easeIn, easeOut, easeInOut, bounce, elastic, "
                "bezier, and hold interpolation modes, plus spring kinematics (stiffness, damping, mass) and batch "
                "multi-keyframe easing updates with atomic undo/redo history."
            ),
        )

    def ingest(self, *, title: str, content: str, source: str = "studio-docs") -> dict[str, Any]:
        doc_id = f"doc-{uuid.uuid4().hex[:10]}"
        pieces = chunk_text(content)
        now = datetime.now(timezone.utc).isoformat()
        records: list[RagDocumentChunk] = []
        for idx, piece in enumerate(pieces):
            vec, norm = compute_tf_vector(f"{title} {piece}")
            records.append(
                RagDocumentChunk(
                    id=f"{doc_id}:{idx}",
                    doc_id=doc_id,
                    title=title.strip()[:160],
                    source=source.strip()[:120],
                    chunk_index=idx,
                    content=piece,
                    terms_freq=vec,
                    norm=norm,
                    created_at=now,
                )
            )
        self.repo.save_rag_chunks(records)
        return {"doc_id": doc_id, "title": title, "chunks_indexed": len(records)}

    def search(self, query: str, *, top_k: int = 5) -> list[dict[str, Any]]:
        self.metrics.rag_queries_total += 1
        q_vec, q_norm = compute_tf_vector(query)
        chunks = self.repo.list_rag_chunks()
        scored: list[tuple[float, RagDocumentChunk]] = []
        for ch in chunks:
            score = cosine_similarity(q_vec, q_norm, ch.terms_freq, ch.norm)
            if score > 0.0:
                scored.append((score, ch))
        scored.sort(key=lambda item: item[0], reverse=True)
        return [
            {
                "chunk_id": ch.id,
                "doc_id": ch.doc_id,
                "title": ch.title,
                "source": ch.source,
                "score": score,
                "content": ch.content,
            }
            for score, ch in scored[: max(1, min(20, top_k))]
        ]
