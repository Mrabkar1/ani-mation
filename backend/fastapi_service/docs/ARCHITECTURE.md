# Kinetix Modular Enterprise Architecture

## Layered Modular Monolith (`/backend/fastapi_service`)

```
app/
  config/          -> Centralized env-based Settings
  core/            -> DI Container, scrypt + HS256 JWT + API Key RBAC, SSRF guard, Prometheus Metrics
  models/          -> Typed domain entities (Organization, ApiKey, FeatureFlag, Webhook, RagChunk, Memory)
  schemas/         -> Pydantic v2 / validated request-response contracts
  repositories/    -> Repository interfaces + SQLite WAL adapter (PostgreSQL/Alembic schema parity)
  services/        -> Business logic (PlatformService, WebhookService with HMAC-SHA256 signing)
  modules/         -> Studio motion interpolation & physics validation
  integrations/    -> SSRF-guarded External MCP Registry
  ai/
    langchain/     -> Provider-agnostic LLM factory (Gemini, OpenAI, Anthropic, Ollama)
    langgraph/     -> Stateful workflow engine with checkpointing & HITL gates
    agents/        -> Agent policy registry & MCP tool ACLs
    rag/           -> Chunking, TF-IDF cosine vector indexing & semantic search
    memory/        -> Session-scoped conversation history store
  events/          -> Async internal event bus
  workers/         -> Async retry background task queue
mcp_server/        -> Native MCP JSON-RPC 2.0 Server (Tools, Resources, Prompts, dynamic registration)
migrations/        -> PostgreSQL / Alembic SQL migration baseline
tests/             -> Zero-dependency unittest / pytest suite
```

## Live Control Plane Sync (`/server/infra` + `/src/components/pages/InfrastructureControlPage.tsx`)

The Express + SQLite control plane shares identical contracts (`v1` REST APIs, native `/api/v1/mcp/rpc`, RAG vector search & conversation memory, Feature Flags, scoped API keys, HMAC webhooks, and Prometheus `/api/v1/metrics`) so both runtimes operate seamlessly in development and production deployments.
