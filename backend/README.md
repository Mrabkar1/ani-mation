# Kinetix Animation Studio — backend

The studio (React 19 + Vite, served by `../server.ts` on **5110**) is an in-browser animation editor: timeline,
keyframes, rigs, viewport, presets and import all run client-side and stay that way. What genuinely needs a
server is (1) the **AI tools** (the model key must not reach the browser) and (2) **saving projects** (the old
Save button only changed a label). That is what this Django + DRF service (**6110**) does.

| | |
|---|---|
| `POST /api/ai/agent` | natural language → validated studio commands (keyframes, moves, transforms, layers, presets, shots) |
| `POST /api/ai/lip-sync` | dialogue → viseme keys (model; without one a labelled rule-based method) |
| `POST /api/ai/background` | prompt → vector background (validated path data + colours, no raw SVG markup) |
| `POST /api/ai/decoupage` | scene premise → shot list with camera setups |
| `POST /api/projects`, `GET/PUT /api/projects/<uuid>` | save / load a project (optimistic version check, size limit) |
| `GET /api/ai/status`, `GET /api/health` | configuration / liveness (no secrets) |
| `/api/docs`, `/api/redoc`, `/api/openapi.json` | Swagger / ReDoc / OpenAPI 3 (assets served locally) |
| `/django-admin/` | AI generation log, saved projects, security audit (LAN-only, lockout after 5 failures) |

No FastAPI (no streaming or realtime need), so port 7110 is unused. No user accounts: a saved project's random
UUID is its access key (kept in the browser's localStorage; there is no listing endpoint).

## What changed vs. the AI Studio version
* Every old Node AI route fell back to canned, prompt-independent output (a fixed 4-shot cyberpunk shot list,
  a fixed synthwave SVG, keyword-matched commands) when no key was set or Gemini failed. Removed: now
  `503 ai_not_configured` / `502 ai_error`, and the UI shows the message.
* User text was spliced into the instruction prompt; now it is sent as separate JSON data. Output is
  schema-validated (LangChain structured output + Pydantic) and post-validated (layer ids, ranges, hex colours,
  path syntax); unusable items are dropped and counted.
* Lip-sync rule-based fallback fixed ('a' always became O, timing ignored fps, Persian letters all became E).

## Run locally
```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env   # set DJANGO_SECRET_KEY, ADMIN_PASSWORD, GEMINI_API_KEY (or another provider)
python manage.py migrate && python manage.py ensure_admin
python manage.py runserver 127.0.0.1:6110      # UI: (cd .. && PORT=5110 npx tsx server.ts)
pytest                                         # no network / key needed
```
Windows: `scripts\windows\setup.ps1` (venv, random secrets in `.env`, migrate, admin) then `run-django.cmd`.
Docs: [ARCHITECTURE](docs/ARCHITECTURE.md) · [API](docs/API.md) · [AI](docs/AI.md) · [DEPLOYMENT](docs/DEPLOYMENT.md)
