/**
 * Kinetix Animation Studio UI server (port 5110): Vite (dev) or dist/ (production) + a same-origin proxy to the
 * Django API (backend/, port 6110).
 *
 * The AI routes (/api/ai/agent, /lip-sync, /background, /decoupage) and project save/load (/api/projects) live in
 * Django (LangChain structured output, validation, rate limits, logs). Removed from this file on purpose: the
 * in-process Gemini client and the "heuristic" fallbacks that answered every AI request with canned,
 * prompt-independent shots / backgrounds / commands when no key was set or the model failed.
 *
 * Live reload: the Vite HMR websocket shares this HTTP server/port (no separate 24678 listener), so several
 * dev servers can run side by side without clashing. DISABLE_HMR=true turns it off.
 */
import express, { Request, Response } from 'express';
import http from 'node:http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { mountStudioApi } from './server/studioApi.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

function resolveServerPort(): number {
  for (let i = 0; i < process.argv.length; i++) {
    const arg = process.argv[i];
    if (arg === '--port' && process.argv[i + 1]) {
      const parsed = parseInt(process.argv[i + 1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = parseInt(arg.slice(7), 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  if (Number.isFinite(envPort) && envPort > 0 && (process.env.NODE_ENV === 'production' || envPort !== 8080)) {
    return envPort;
  }
  return 3000;
}

const PORT = resolveServerPort();
const httpServer = http.createServer(app);
app.disable('x-powered-by');

mountStudioApi(app);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[Kinetix] HTTP server error on port ${PORT}:`, err.message);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Kinetix Animation Studio server running on port ${PORT}`);
  });
}

startServer();
