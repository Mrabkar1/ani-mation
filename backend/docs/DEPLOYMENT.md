# Deployment
**Windows PC (current)**: `backend\scripts\windows\setup.ps1` → watchdog entries
`ani-mation` (5110, `bun run dev` = server.ts) and `ani-mation-api` (6110, waitress).
Secrets: `backend\.env` (DJANGO_SECRET_KEY, ADMIN_PASSWORD generated; set GEMINI_API_KEY or another provider to
enable the AI tools, then restart 6110). The frontend `.env` no longer needs the AI key.

**Production**: `docker compose up -d` in `backend/` (PostgreSQL + Redis + gunicorn), set `POSTGRES_PASSWORD`,
`DJANGO_SECRET_KEY`, `ADMIN_PASSWORD`, AI key; behind HTTPS set `DJANGO_SECURE_COOKIES=1 DJANGO_SSL_REDIRECT=1
DJANGO_HSTS_SECONDS=31536000 DJANGO_BEHIND_PROXY_TLS=1`. UI: `npm run build && NODE_ENV=production PORT=5110
DJANGO_API_URL=http://127.0.0.1:6110 npx tsx server.ts`.
Privacy note: prompts/dialogue go to the configured provider; `AI_PROVIDER=ollama` keeps them on-premises.
Saved projects can contain imported media (data URLs) — size limit `PROJECT_MAX_BYTES` (8 MB default).
