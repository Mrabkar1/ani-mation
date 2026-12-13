import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'bun:test';
import { INITIAL_PROJECT } from '../src/data/initialProject';
import { applyAiCommands } from '../src/engine/aiCommands';
import { interpolateValue } from '../src/engine/animationEngine';
import { Project } from '../src/types/animation';
import {
  BoundedRateLimiter,
  getTelemetrySummary,
  recordRouteMetric,
  sanitizeInternalError,
  withTimeout,
} from '../server/infra/observability';

const project: Project = JSON.parse(JSON.stringify(INITIAL_PROJECT));
const activeScene = project.scenes.find((s) => s.id === project.activeSceneId)!;
const activeLayer = activeScene.layers.find((l) => !l.locked)!;
const ctx = { fallbackLayerId: activeLayer.id, currentFrame: 12, defaults: { fill: '#123456' } };

describe('Bounce & Elastic Interpolation & AI Command Sync', () => {
  test('interpolateValue accurately evaluates bounce, elastic, and hold curves', () => {
    // Bounce reaches endpoints and rebounds internally
    expect(interpolateValue(0, 100, 0, 'bounce')).toBe(0);
    expect(interpolateValue(0, 100, 1, 'bounce')).toBe(100);
    const b1 = interpolateValue(0, 100, 0.45, 'bounce');
    const b2 = interpolateValue(0, 100, 0.55, 'bounce');
    expect(b1).toBeGreaterThan(70);
    expect(b2).toBeLessThan(100);

    // Elastic reaches endpoints and oscillates around target
    expect(interpolateValue(0, 100, 0, 'elastic')).toBe(0);
    expect(interpolateValue(0, 100, 1, 'elastic')).toBe(100);
    const eMid = interpolateValue(0, 100, 0.72, 'elastic');
    expect(Number.isFinite(eMid)).toBe(true);

    // Hold holds exact starting value until progress reaches 1
    expect(interpolateValue(42, 180, 0.5, 'hold')).toBe(42);
    expect(interpolateValue(42, 180, 0.99, 'hold')).toBe(42);
    expect(interpolateValue(42, 180, 1, 'hold')).toBe(180);
  });

  test('applyAiCommands accepts bounce and elastic on ADD_KEYFRAME and UPDATE_KEYFRAME_EASING', () => {
    const res = applyAiCommands(
      project,
      [
        {
          type: 'ADD_KEYFRAME',
          payload: { property: 'y', frame: 24, value: 360, interpolation: 'bounce' },
        },
        {
          type: 'ADD_KEYFRAME',
          payload: { property: 'scaleX', frame: 36, value: 1.4, interpolation: 'elastic' },
        },
      ],
      ctx
    );
    expect(res.applied).toBe(2);
    const updatedLayer = res.project.scenes
      .find((s) => s.id === res.project.activeSceneId)!
      .layers.find((l) => l.id === activeLayer.id)!;
    expect(updatedLayer.keyframes.y?.find((k) => k.frame === 24)?.interpolation).toBe('bounce');
    expect(updatedLayer.keyframes.scaleX?.find((k) => k.frame === 36)?.interpolation).toBe('elastic');

    const batchRes = applyAiCommands(
      res.project,
      [
        {
          type: 'UPDATE_KEYFRAME_EASING',
          payload: { layerId: activeLayer.id, property: 'y', frame: 24, interpolation: 'elastic' },
        },
      ],
      ctx
    );
    expect(batchRes.applied).toBe(1);
    const afterUpdate = batchRes.project.scenes
      .find((s) => s.id === batchRes.project.activeSceneId)!
      .layers.find((l) => l.id === activeLayer.id)!;
    expect(afterUpdate.keyframes.y?.find((k) => k.frame === 24)?.interpolation).toBe('elastic');
  });

  test('interpolation types and default model stay synchronized across Node, FastAPI, Django, and Frontend', () => {
    const root = path.resolve(import.meta.dir, '..');
    const studioApi = fs.readFileSync(path.join(root, 'server', 'studioApi.ts'), 'utf8');
    const copilot = fs.readFileSync(path.join(root, 'server', 'infra', 'copilotOrchestrator.ts'), 'utf8');
    const schemasPy = fs.readFileSync(path.join(root, 'backend', 'apps', 'studio', 'schemas.py'), 'utf8');
    const fastapiAppPy = fs.readFileSync(path.join(root, 'backend', 'fastapi_service', 'app', 'main.py'), 'utf8');
    const motionModulePy = fs.readFileSync(
      path.join(root, 'backend', 'fastapi_service', 'app', 'modules', 'motion_module.py'),
      'utf8'
    );
    const providersPy = fs.readFileSync(path.join(root, 'backend', 'apps', 'studio', 'providers.py'), 'utf8');

    for (const content of [studioApi, copilot, schemasPy, motionModulePy]) {
      expect(content).toContain('bounce');
      expect(content).toContain('elastic');
    }
    expect(providersPy).toContain('gemini-4-hydrogen');
    expect(fastapiAppPy).toContain('/workflows/runs/{run_id}/resolve');
    expect(fastapiAppPy).toContain('hmac.compare_digest');
  });
});

describe('Backend Observability & Resilience Helpers', () => {
  test('BoundedRateLimiter enforces limits and caps memory growth', () => {
    const limiter = new BoundedRateLimiter(60_000, 100);
    expect(limiter.check('ip:1', 2).allowed).toBe(true);
    expect(limiter.check('ip:1', 2).allowed).toBe(true);
    expect(limiter.check('ip:1', 2).allowed).toBe(false);

    for (let i = 0; i < 250; i++) {
      limiter.check(`flood:${i}`, 5);
    }
    expect(limiter.size()).toBeLessThanOrEqual(100);
  });

  test('withTimeout resolves fast promises and rejects stalled promises', async () => {
    const okVal = await withTimeout(Promise.resolve('done'), 500, 'fast-op');
    expect(okVal).toBe('done');

    let caught = '';
    try {
      await withTimeout(new Promise((resolve) => setTimeout(resolve, 1000)), 220, 'stalled-op');
    } catch (err: any) {
      caught = err?.message || '';
    }
    expect(caught).toContain('stalled-op timed out');
  });

  test('sanitizeInternalError hides internal stack/secrets and returns standardized envelope', () => {
    const origError = console.error;
    console.error = () => {};
    try {
      const env = sanitizeInternalError(new Error('SQLITE_CONSTRAINT secret=AIzaSyTest123456'), 'req-test-1');
      expect(env.success).toBe(false);
      expect(env.code).toBe('internal_error');
      expect(env.request_id).toBe('req-test-1');
      expect(env.error).not.toContain('SQLITE_CONSTRAINT');
      expect(env.error).not.toContain('AIzaSy');
    } finally {
      console.error = origError;
    }
  });

  test('recordRouteMetric feeds bounded telemetry summary', () => {
    recordRouteMetric('GET', '/api/v1/overview', 200, 14);
    recordRouteMetric('POST', '/api/ai/agent', 502, 120);
    const summary = getTelemetrySummary();
    expect(summary.totalRequests).toBeGreaterThanOrEqual(2);
    expect(summary.totalErrors5xx).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(summary.topRoutes)).toBe(true);
  });
});
