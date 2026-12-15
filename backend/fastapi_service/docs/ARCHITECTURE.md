# Kinetix Modular Enterprise Architecture

## Layered Modular Monolith (`/backend/fastapi_service`)

```
app/
  config/          -> Centralized env-based Settings
  core/            -> DI Container, scrypt + HS256 JWT + API Key RBAC, SSRF guard, Prometheus Metrics, SystemArchitectureService (Dynamic Registry & Graph Audit)
  models/          -> Typed domain entities (Organization, ApiKey, FeatureFlag, Webhook, RagChunk, Memory)
  schemas/         -> Pydantic v2 / validated request-response contracts
  repositories/    -> Repository interfaces + SQLite WAL adapter (PostgreSQL/Alembic schema parity)
  services/        -> Business logic (PlatformService, WebhookService with HMAC-SHA256 signing)
  modules/         -> Studio motion interpolation & physics validation
  integrations/    -> SSRF-guarded External MCP Registry & Async JSON-RPC 2.0 Client (`ExternalMcpRegistry`)
  ai/
    langchain/     -> Provider-agnostic LLM factory (Gemini, OpenAI, Anthropic, Ollama) + LangChain Tool Descriptors
    langgraph/     -> Multi-stage Supervisor + Planner + Validation + Loop Guard (`max_steps`) + HITL State Engine
    agents/        -> Agent policy registry & MCP tool ACLs
    rag/           -> Chunking, TF-IDF cosine vector indexing & semantic search
    memory/        -> Session-scoped conversation history store
  events/          -> Async internal EventBus + Transactional Outbox (`pending` -> `published` / `dead_letter`)
  workers/         -> Async retry background task queue
mcp_server/        -> Native MCP JSON-RPC 2.0 Server (Tools, Resources, Prompts, dynamic registration)
migrations/        -> PostgreSQL / Alembic SQL migration baseline
tests/             -> Zero-dependency unittest / pytest suite
```

## Live Control Plane & System Integration / Observability Center (`/server/infra` + `/src/components/infra/SystemArchitectureGraphPanel.tsx`)

1. **Dynamic System Registry & Service Discovery (`/server/infra/systemGraph.ts`)**:
   - SQLite tables `system_registry_components` & `system_registry_versions` auto-discover Databases, AI Models, LangGraph Workflows, AI Agents, RAG Index, Internal & External MCP Servers, Workers, and REST/SSE endpoints.
   - Controlled registration (`POST /api/v1/registry/components`) validates IDs, RBAC, and SSRF safety; heartbeats and safe deregistration trigger Outbox events and SSE broadcasts (`registry.updated`, `outbox.event`).

2. **Intelligent Communication Layer & Governance Edges (`graph_edge_policies`)**:
   - Every inter-service, MCP, AI, and repository boundary routes through `dispatchThroughCommLayer`, enforcing edge enable/disable toggles, idempotency deduplication, timeouts, error rate tracking, `observed_runtime` vs `declared_contract` classification, and shared `correlationId` trace spans (`trace_spans`).

3. **Observability, Blast-Radius Impact & Automated Dependency Audit**:
   - `analyzeNodeImpact` computes direct and transitive blast radius before disconnecting a component.
   - `runArchitectureAudit` runs a 10-check topology verification (circular dependencies, broken edges, duplicate integrations, orphan nodes, dead APIs, unused services, contract semver validity, unauthorized DB/MCP paths, high-fanout bottlenecks, and SPOFs).
