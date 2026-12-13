import crypto from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { redactSensitiveText, validateExternalUrl } from './security.ts';

export interface RouteMetricEntry {
  route: string;
  count: number;
  errors4xx: number;
  errors5xx: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  lastStatus: number;
  lastSeenAt: string;
}

interface InternalMetricBucket {
  count: number;
  errors4xx: number;
  errors5xx: number;
  latencies: number[];
  lastStatus: number;
  lastSeenAt: string;
}

const MAX_TRACKED_ROUTES = 120;
const MAX_SAMPLES_PER_ROUTE = 80;
const routeMetrics = new Map<string, InternalMetricBucket>();
const startedAt = Date.now();
let lastCpuUsage = process.cpuUsage();
let lastCpuTimestamp = Date.now();
let activeSseClients = 0;

/**
 * Bounded fixed-window rate limiter with automatic stale-entry eviction
 * so long-running processes never accumulate unbounded IP/agent buckets.
 */
export class BoundedRateLimiter {
  private readonly buckets = new Map<string, { windowStart: number; count: number }>();
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private ops = 0;

  constructor(windowMs = 60_000, maxKeys = 5000) {
    this.windowMs = Math.max(1000, windowMs);
    this.maxKeys = Math.max(100, maxKeys);
  }

  check(key: string, limit: number): { allowed: boolean; remaining: number; resetMs: number } {
    const now = Date.now();
    this.ops += 1;
    if (this.ops % 100 === 0 || this.buckets.size >= this.maxKeys) {
      this.prune(now);
    }

    const safeLimit = Math.max(1, limit);
    const entry = this.buckets.get(key);
    if (!entry || now - entry.windowStart >= this.windowMs) {
      if (!entry && this.buckets.size >= this.maxKeys) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) this.buckets.delete(oldestKey);
      }
      this.buckets.set(key, { windowStart: now, count: 1 });
      return { allowed: true, remaining: Math.max(0, safeLimit - 1), resetMs: this.windowMs };
    }
    if (entry.count >= safeLimit) {
      return {
        allowed: false,
        remaining: 0,
        resetMs: Math.max(0, this.windowMs - (now - entry.windowStart)),
      };
    }
    entry.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, safeLimit - entry.count),
      resetMs: Math.max(0, this.windowMs - (now - entry.windowStart)),
    };
  }

  prune(now = Date.now()) {
    for (const [k, v] of this.buckets.entries()) {
      if (now - v.windowStart >= this.windowMs) {
        this.buckets.delete(k);
      }
    }
    while (this.buckets.size > this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  size() {
    return this.buckets.size;
  }
}

export function incrementSseClients(delta: 1 | -1): number {
  activeSseClients = Math.max(0, activeSseClients + delta);
  return activeSseClients;
}

export function getActiveSseClients(): number {
  return activeSseClients;
}

function normalizeRouteLabel(method: string, pathStr: string): string {
  const cleanPath = (pathStr || '/')
    .split('?')[0]
    .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, ':uuid')
    .replace(/\/(job|shot|layer|mcp|db|wf|run|ticket)-[a-zA-Z0-9_-]+/g, '/:id')
    .slice(0, 100);
  return `${method.toUpperCase()} ${cleanPath}`;
}

export function recordRouteMetric(method: string, pathStr: string, status: number, latencyMs: number) {
  const key = normalizeRouteLabel(method, pathStr);
  let bucket = routeMetrics.get(key);
  if (!bucket) {
    if (routeMetrics.size >= MAX_TRACKED_ROUTES) {
      const firstKey = routeMetrics.keys().next().value;
      if (firstKey) routeMetrics.delete(firstKey);
    }
    bucket = {
      count: 0,
      errors4xx: 0,
      errors5xx: 0,
      latencies: [],
      lastStatus: status,
      lastSeenAt: new Date().toISOString(),
    };
    routeMetrics.set(key, bucket);
  }

  bucket.count += 1;
  if (status >= 400 && status < 500) bucket.errors4xx += 1;
  if (status >= 500) bucket.errors5xx += 1;
  bucket.lastStatus = status;
  bucket.lastSeenAt = new Date().toISOString();
  bucket.latencies.push(Math.max(0, Math.round(latencyMs)));
  if (bucket.latencies.length > MAX_SAMPLES_PER_ROUTE) {
    bucket.latencies.shift();
  }
}

export function apiTelemetryMiddleware(req: Request, res: Response, next: NextFunction) {
  const reqId = String(req.headers['x-request-id'] || crypto.randomUUID()).slice(0, 64);
  res.setHeader('X-Request-ID', reqId);
  (req as any).requestId = reqId;

  const startNs = process.hrtime.bigint();
  res.on('finish', () => {
    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const fullPath = `${req.baseUrl || ''}${req.path || ''}` || req.originalUrl || '/';
    recordRouteMetric(req.method, fullPath, res.statusCode, elapsedMs);
  });
  next();
}

export function getTelemetrySummary() {
  const mem = process.memoryUsage();
  const now = Date.now();
  const elapsedWallMs = Math.max(1, now - lastCpuTimestamp);
  const deltaCpu = process.cpuUsage(lastCpuUsage);
  lastCpuUsage = process.cpuUsage();
  lastCpuTimestamp = now;
  const cpuPercent = Number((((deltaCpu.user + deltaCpu.system) / 1000 / elapsedWallMs) * 100).toFixed(1));

  let totalRequests = 0;
  let totalErrors5xx = 0;
  const routes: RouteMetricEntry[] = [];

  for (const [route, b] of routeMetrics.entries()) {
    totalRequests += b.count;
    totalErrors5xx += b.errors5xx;
    const sorted = [...b.latencies].sort((a, z) => a - z);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const p95Idx = sorted.length > 0 ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
    routes.push({
      route,
      count: b.count,
      errors4xx: b.errors4xx,
      errors5xx: b.errors5xx,
      avgLatencyMs: sorted.length > 0 ? Math.round(sum / sorted.length) : 0,
      p95LatencyMs: sorted[p95Idx] || 0,
      lastStatus: b.lastStatus,
      lastSeenAt: b.lastSeenAt,
    });
  }

  routes.sort((a, b) => b.count - a.count);

  return {
    uptimeSeconds: Math.round((now - startedAt) / 1000),
    totalRequests,
    totalErrors5xx,
    activeSseClients,
    cpuPercent,
    rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
    heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    heapTotalMb: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
    nodeVersion: process.version,
    environment: process.env.NODE_ENV || 'development',
    topRoutes: routes.slice(0, 15),
  };
}

/**
 * Express 4 safe async route wrapper so rejected promises always enter Express error middleware.
 */
export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown> | unknown
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Enforces an explicit upper bound on async operations such as external LLM or upstream HTTP calls.
 */
export async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label = 'operation'): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, Math.max(200, timeoutMs));
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function sanitizeInternalError(err: unknown, requestId?: string): {
  success: false;
  error: string;
  code: string;
  request_id: string;
} {
  const rid = requestId || crypto.randomUUID();
  const raw = err instanceof Error ? err.message : String(err || 'Unexpected error');
  console.error(`[Kinetix] [${rid}] Internal error:`, redactSensitiveText(raw));
  return {
    success: false,
    error: 'Internal server error. Please try again or inspect server logs with request_id.',
    code: 'internal_error',
    request_id: rid,
  };
}

export async function probeUpstreamService(
  rawBaseUrl: string | undefined,
  healthPath = '/api/v1/health',
  timeoutMs = 2000
): Promise<{ configured: boolean; reachable: boolean; status: string; latencyMs: number | null }> {
  const base = (rawBaseUrl || '').trim();
  if (!base) {
    return { configured: false, reachable: false, status: 'embedded-control-plane', latencyMs: null };
  }
  const urlCheck = validateExternalUrl(`${base.replace(/\/+$/, '')}${healthPath}`);
  if (!urlCheck.ok) {
    return { configured: true, reachable: false, status: 'blocked_url', latencyMs: null };
  }
  const started = Date.now();
  try {
    const res = await fetch(urlCheck.normalized, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      configured: true,
      reachable: res.ok,
      status: res.ok ? 'proxied' : `degraded_${res.status}`,
      latencyMs: Date.now() - started,
    };
  } catch {
    return {
      configured: true,
      reachable: false,
      status: 'unreachable',
      latencyMs: Date.now() - started,
    };
  }
}
