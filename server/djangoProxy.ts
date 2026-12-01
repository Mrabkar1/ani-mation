/**
 * Same-origin proxy from this Node/Vite server (5110) to the Django backend (6110).
 * The browser keeps calling /api/ai/... and /api/projects exactly as before, so no CORS or UI URL changes.
 *
 *   DJANGO_API_URL   (default http://127.0.0.1:6110)  -> /api, /django-admin
 *
 * No third-party dependency: plain node:http streaming.
 */
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { Express, NextFunction, Request, Response } from 'express';

const DJANGO = new URL(process.env.DJANGO_API_URL || 'http://127.0.0.1:6110');
const PROXIED = [/^\/api(\/|$)/, /^\/django-admin(\/|$)/];
const HOP_BY_HOP = ['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer'];

function clientIp(req: IncomingMessage): string {
  return (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
}

function forwardHeaders(req: IncomingMessage, target: URL): http.OutgoingHttpHeaders {
  const headers: http.OutgoingHttpHeaders = { ...req.headers };
  for (const h of HOP_BY_HOP) delete headers[h];
  // This server is the edge: overwrite (never append) client-supplied forwarding headers.
  headers['x-forwarded-for'] = clientIp(req);
  headers['x-forwarded-proto'] = (req.socket as any).encrypted ? 'https' : 'http';
  headers['x-forwarded-host'] = req.headers.host || '';
  headers.host = target.host;
  return headers;
}

function proxyHttp(req: IncomingMessage, res: ServerResponse) {
  const upstream = http.request(
    {
      protocol: DJANGO.protocol,
      hostname: DJANGO.hostname,
      port: DJANGO.port,
      method: req.method,
      path: req.url,
      headers: forwardHeaders(req, DJANGO),
      timeout: 90_000, // model calls can take a while
    },
    (up) => {
      const headers = { ...up.headers };
      for (const h of HOP_BY_HOP) delete headers[h];
      res.writeHead(up.statusCode || 502, headers);
      up.pipe(res);
    }
  );
  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', (err) => {
    console.error('[Kinetix] Django backend unreachable:', err.message);
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          success: false,
          code: 'backend_unavailable',
          error: 'The studio API server is not reachable. Please try again in a moment.',
        })
      );
    } else {
      res.destroy();
    }
  });
  req.pipe(upstream);
}

/** Mount before any body parser so request bodies stream through untouched. */
export function mountDjangoProxy(app: Express) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const p = req.path;
    if (PROXIED.some((re) => re.test(p))) return proxyHttp(req, res);
    return next();
  });
}
