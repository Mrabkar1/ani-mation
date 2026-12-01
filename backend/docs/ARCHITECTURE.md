# Architecture
```
browser ──► server.ts :5110  (Express + Vite dev / dist; HMR websocket on the same port)
              │  /api/*, /django-admin/*  streamed by server/djangoProxy.ts (X-Forwarded-For overwritten)
              ▼
            Django + DRF :6110 (waitress on Windows, gunicorn in Docker)
              ├─ apps.studio  AI views → LangChain chat model (structured output) → Pydantic → post-validation
              │               GenerationLog (kind, status, latency, counts, IP; no prompt text)
              │               StudioProject (UUID, JSON data, version, size)
              └─ apps.core    envelope errors, request id, trusted-proxy IP, admin IP allow-list + lockout, AuditLog
```
Frontend: `src/lib/api.ts` (fetch + envelope errors), `src/lib/projectStore.ts` (save/load),
`src/engine/aiCommands.ts` (pure command applier: reports applied/skipped), `src/engine/motionPresets.ts`.
