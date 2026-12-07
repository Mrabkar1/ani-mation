# Kinetix Studio — Target Infrastructure & Migration Architecture

## 1. Current State Assessment
- **UI & BFF Runtime (`server.ts`, `server/studioApi.ts`, `src/`)**: Express + Vite React 19 SPA on port 3000 providing animation authoring, keyframe/rig timeline, WebM/PNG rendering, and motion governance. Previously used an in-memory `Map` for project persistence without separated databases, secret encryption vault, MCP hub, or workflow checkpointing.
- **Core Backend (`backend/`)**: Django 5 + DRF + `drf-spectacular` + `langchain-core` with user/admin security, audit logging, and `/api/*` AI + project routes.
- **Identified Gaps**:
  - Single storage pool instead of Database-per-Service separation.
  - No centralized MCP Server registry, ACLs, or tool/resource discovery.
  - No multi-step stateful LangGraph workflow runner with checkpoints and Human-in-the-Loop approvals.
  - No encrypted secret vault for provider keys, DB credentials, or MCP tokens.
  - No unified Technical Control Center for live connection probing, migration, backup/restore, or technical acceptance testing.

## 2. Target Separation of Responsibilities

| Layer | Responsibility | Protocols |
|---|---|---|
| **Django (`backend/`)** | User management, RBAC, Admin Console, Audit & Security Logs, Contract Registry | HTTP/REST, Session/Token |
| **FastAPI (`backend/fastapi_service/`)** | High-throughput AI APIs (`/api/v1/*`), Pydantic v2 validation, OpenAPI/Swagger, SSE/WebSocket streaming, Background tasks | REST, WebSocket, SSE |
| **LangChain (`ai_engine/`)** | Provider-agnostic LLM routing (Gemini, OpenAI, Anthropic, Ollama), prompt/context management, tool binding | HTTPS / Local HTTP |
| **LangGraph (`ai_engine/`)** | Multi-step stateful & parallel DAG workflows, SQLite checkpoints, Human-in-the-Loop gates, error recovery | Async State Graph |
| **MCP Hub (`mcp/`)** | Central JSON-RPC 2.0 client/host + Internal Studio MCP Server, tool/resource/prompt discovery, per-agent ACL | JSON-RPC 2.0 (HTTP/SSE/Internal) |
| **Multi-DB Layer (`db/`)** | Database-per-Service isolation (`studio_core`, `ai_workflows`, `audit_security`), migrations, backup/restore, external PG/MySQL/Redis probes | SQLite, TCP/TLS, RESP |

## 3. Data & Security Boundaries
- **Encryption at Rest**: All sensitive credentials (DB passwords, AI API keys, MCP bearer tokens) are encrypted using AES-256-GCM (`INFRA_MASTER_KEY` or ephemeral runtime key) and never returned in plaintext to API responses or logs.
- **RBAC & Auth**: First-run Admin setup / `INFRA_ADMIN_PASSCODE` verification issues HMAC-SHA256 `Authorization: Bearer` tokens stored strictly in client memory. Mutating infrastructure endpoints require `operator` or `admin` role.
- **SSRF & Injection Protection**: All database queries use parameterized prepared statements; backup paths are confined via `path.resolve` prefix checks; external HTTP/TCP probes validate hosts and unconditionally block cloud metadata (`169.254.169.254`).

## 4. Phased Migration Plan
1. **Phase 1 — Multi-DB & Vault Core**: Provision separated SQLite service databases (`studio_core.db`, `ai_workflows.db`, `audit_security.db`), schema migration tracker, backup/restore engine, and AES-256-GCM Vault.
2. **Phase 2 — MCP Hub & AI Workflow Engine**: Implement Internal Studio MCP Server (`internal://kinetix-studio-mcp`), external JSON-RPC 2.0 connector, multi-provider AI router, and checkpointed Workflow Graph runner with HITL pause/resume.
3. **Phase 3 — FastAPI Service & Django Alignment**: Add standalone FastAPI microservice (`backend/fastapi_service/`), align Django `config/urls.py` route parity, and mount unified `/api/v1/*` Control Plane in Express (`server/infra/`).
4. **Phase 4 — Technical Control Center UI & Acceptance Suite**: Build 10-module console in React + automated Section 8 live acceptance test suite.
