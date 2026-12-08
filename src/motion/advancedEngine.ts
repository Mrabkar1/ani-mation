/**
 * Kinetix Advanced Animation Engine
 * Unified multi-backend runtime supporting CSS Keyframes, JS WAAPI/rAF Springs,
 * SVG attribute interpolation, 2D Canvas data-driven bindings, and WebGL2 GPU Shaders,
 * plus concurrent channel conflict resolution and frame-drop diagnostics.
 */

export type AnimationBackend = 'css' | 'js-spring' | 'svg' | 'canvas-2d' | 'webgl2';

export interface PhysicsSpringSpec {
  stiffness: number; // e.g. 180
  damping: number; // e.g. 22
  mass: number; // e.g. 1.0
  initialVelocity?: number;
}

export interface DataBindingSpec {
  sourceMetric: 'audioRms' | 'frameProgress' | 'pointerDepth' | 'telemetryLoad';
  targetProperty: 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity';
  minInput: number;
  maxInput: number;
  minOutput: number;
  maxOutput: number;
  smoothingFactor: number; // 0..1
}

export interface EngineChannelEntry {
  id: string;
  targetId: string;
  property: string;
  backend: AnimationBackend;
  priority: number;
  startedAt: number;
  status: 'active' | 'blended' | 'superseded';
}

export interface HeavyAnimationDiagnostic {
  backend: AnimationBackend;
  targetId: string;
  avgFrameMs: number;
  estimatedFps: number;
  bottleneck: string | null;
  recommendation: string | null;
  gpuAccelerated: boolean;
}

/** Semi-implicit RK4-style spring solver returning normalized progression values (no robotic linear steps). */
export function sampleSpringTrajectory(
  spec: PhysicsSpringSpec,
  steps = 48,
  dt = 1 / 60
): { step: number; timeMs: number; value: number; velocity: number }[] {
  const k = Math.max(20, Math.min(800, spec.stiffness));
  const c = Math.max(4, Math.min(80, spec.damping));
  const m = Math.max(0.2, Math.min(10, spec.mass));
  let x = 0;
  let v = spec.initialVelocity ?? 0;
  const target = 1;
  const samples: { step: number; timeMs: number; value: number; velocity: number }[] = [];

  for (let i = 0; i < steps; i++) {
    const force = -k * (x - target) - c * v;
    const accel = force / m;
    v += accel * dt;
    x += v * dt;
    samples.push({
      step: i,
      timeMs: Number((i * dt * 1000).toFixed(1)),
      value: Number(x.toFixed(4)),
      velocity: Number(v.toFixed(4)),
    });
  }
  return samples;
}

/** Generate CSS @keyframes string using cubic-bezier deceleration curve (compositor-only properties). */
export function buildCssKeyframeCss(
  name: string,
  fromX: number,
  toX: number,
  fromScale = 0.94,
  toScale = 1
): string {
  const safeName = name.replace(/[^a-zA-Z0-9_-]/g, '');
  return `@keyframes ${safeName} {
  0% { opacity: 0; transform: translate3d(${fromX}px, 8px, 0) scale(${fromScale}); }
  65% { opacity: 1; transform: translate3d(${(toX * 0.98).toFixed(1)}px, -1px, 0) scale(${(toScale * 1.01).toFixed(3)}); }
  100% { opacity: 1; transform: translate3d(${toX}px, 0px, 0) scale(${toScale}); }
}`;
}

/** Data-driven value mapper with clamped range & exponential smoothing. */
export function evaluateDataDrivenValue(
  rawInput: number,
  prevOutput: number,
  spec: DataBindingSpec
): number {
  const span = Math.max(0.0001, spec.maxInput - spec.minInput);
  const t = Math.max(0, Math.min(1, (rawInput - spec.minInput) / span));
  // Smoothstep curve prevents jagged mechanical transitions
  const eased = t * t * (3 - 2 * t);
  const target = spec.minOutput + (spec.maxOutput - spec.minOutput) * eased;
  const alpha = Math.max(0.05, Math.min(1, spec.smoothingFactor));
  return Number((prevOutput + (target - prevOutput) * alpha).toFixed(4));
}

/** Coordinates concurrent multi-backend animations on shared layer/property channels without fighting. */
export class ConcurrentAnimationCoordinator {
  private channels = new Map<string, EngineChannelEntry>();

  acquireChannel(
    targetId: string,
    property: string,
    backend: AnimationBackend,
    priority = 1
  ): { granted: boolean; entry: EngineChannelEntry; supersededId?: string } {
    const key = `${targetId}::${property}`;
    const existing = this.channels.get(key);
    if (existing && existing.status === 'active' && existing.priority > priority) {
      return { granted: false, entry: existing };
    }
    const supersededId = existing?.id;
    const next: EngineChannelEntry = {
      id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      targetId,
      property,
      backend,
      priority,
      startedAt: Date.now(),
      status: 'active',
    };
    this.channels.set(key, next);
    return { granted: true, entry: next, supersededId };
  }

  releaseChannel(targetId: string, property: string) {
    this.channels.delete(`${targetId}::${property}`);
  }

  listActiveChannels(): EngineChannelEntry[] {
    return [...this.channels.values()];
  }
}

/** Real WebGL2 GPU shader renderer for smooth procedural backdrop/motion field verification. */
export function renderWebGL2MotionField(
  canvas: HTMLCanvasElement,
  timeSec: number,
  accentRgb: [number, number, number] = [0.36, 0.48, 0.98]
): { ok: boolean; renderer: 'webgl2' | 'canvas-2d-fallback' } {
  const gl = canvas.getContext('webgl2');
  if (!gl) {
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const w = canvas.width;
      const h = canvas.height;
      ctx.fillStyle = '#181a1f';
      ctx.fillRect(0, 0, w, h);
      const cx = w * (0.5 + 0.22 * Math.sin(timeSec * 0.9));
      const cy = h * (0.5 + 0.16 * Math.cos(timeSec * 0.7));
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(w, h) * 0.55);
      grad.addColorStop(0, `rgba(${Math.round(accentRgb[0] * 255)}, ${Math.round(accentRgb[1] * 255)}, ${Math.round(accentRgb[2] * 255)}, 0.35)`);
      grad.addColorStop(1, 'rgba(24, 26, 31, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }
    return { ok: true, renderer: 'canvas-2d-fallback' };
  }

  const vsSrc = `#version 300 es
  in vec2 a_pos;
  out vec2 v_uv;
  void main() {
    v_uv = a_pos * 0.5 + 0.5;
    gl_Position = vec4(a_pos, 0.0, 1.0);
  }`;

  const fsSrc = `#version 300 es
  precision mediump float;
  in vec2 v_uv;
  uniform float u_time;
  uniform vec3 u_accent;
  out vec4 outColor;
  void main() {
    vec2 p = v_uv - 0.5;
    float wave = 0.5 + 0.5 * sin(p.x * 5.0 + u_time * 1.1) * cos(p.y * 4.0 - u_time * 0.8);
    float radial = smoothstep(0.65, 0.05, length(p - vec2(0.18 * sin(u_time * 0.7), 0.12 * cos(u_time * 0.5))));
    vec3 base = vec3(0.094, 0.102, 0.122);
    vec3 col = mix(base, u_accent, clamp(radial * 0.35 + wave * 0.08, 0.0, 0.45));
    outColor = vec4(col, 1.0);
  }`;

  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
  };

  const vs = compile(gl.VERTEX_SHADER, vsSrc);
  const fs = compile(gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) return { ok: false, renderer: 'webgl2' };

  const prog = gl.createProgram();
  if (!prog) return { ok: false, renderer: 'webgl2' };
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  const loc = gl.getAttribLocation(prog, 'a_pos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  gl.uniform1f(gl.getUniformLocation(prog, 'u_time'), timeSec);
  gl.uniform3f(gl.getUniformLocation(prog, 'u_accent'), accentRgb[0], accentRgb[1], accentRgb[2]);

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  gl.deleteBuffer(buf);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  gl.deleteProgram(prog);
  return { ok: true, renderer: 'webgl2' };
}

/** Identifies heavy/frame-dropping animations and recommends GPU compositor fixes. */
export function diagnoseAnimationPerformance(
  backend: AnimationBackend,
  targetId: string,
  frameTimesMs: number[],
  usesLayoutGeometry = false
): HeavyAnimationDiagnostic {
  const avg = frameTimesMs.length
    ? frameTimesMs.reduce((a, b) => a + b, 0) / frameTimesMs.length
    : 16.6;
  const estFps = Math.min(120, Math.round(1000 / Math.max(4, avg)));
  let bottleneck: string | null = null;
  let recommendation: string | null = null;

  if (usesLayoutGeometry) {
    bottleneck = 'Layout geometry mutation (width/top/left) detected';
    recommendation = 'Switch to GPU-composited transform3d / opacity properties.';
  } else if (avg > 20) {
    bottleneck = `Frame budget exceeded (${avg.toFixed(1)}ms > 16.6ms target)`;
    recommendation =
      backend === 'canvas-2d'
        ? 'Offload dense filter/blur passes to WebGL2 shader or reduce particle step rate.'
        : 'Enable GPU layer promotion and clamp simultaneous springs.';
  }

  return {
    backend,
    targetId,
    avgFrameMs: Number(avg.toFixed(2)),
    estimatedFps: estFps,
    bottleneck,
    recommendation,
    gpuAccelerated: !usesLayoutGeometry && (backend === 'css' || backend === 'webgl2' || backend === 'js-spring'),
  };
}
