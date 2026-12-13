import { Keyframe, Layer, LayerTransform, InterpolationType } from '../types/animation';

/**
 * Standard cubic bezier solver for animation curves
 */
function solveCubicBezier(t: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  // Approximate solution for standard CSS/AfterEffects easing
  // De Casteljau's algorithm
  const cx = 3 * p1x;
  const bx = 3 * (p2x - p1x) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * p1y;
  const by = 3 * (p2y - p1y) - cy;
  const ay = 1 - cy - by;

  function sampleCurveX(s: number) {
    return ((ax * s + bx) * s + cx) * s;
  }
  function sampleCurveY(s: number) {
    return ((ay * s + by) * s + cy) * s;
  }
  function solveCurveX(x: number) {
    let t0 = 0;
    let t1 = 1;
    let t2 = x;
    for (let i = 0; i < 8; i++) {
      const x2 = sampleCurveX(t2) - x;
      if (Math.abs(x2) < 1e-4) return t2;
      const d2 = (3 * ax * t2 + 2 * bx) * t2 + cx;
      if (Math.abs(d2) < 1e-4) break;
      t2 = t2 - x2 / d2;
    }
    // Bisection fallback
    while (t0 < t1) {
      const x2 = sampleCurveX(t2);
      if (Math.abs(x2 - x) < 1e-4) return t2;
      if (x > x2) t0 = t2;
      else t1 = t2;
      t2 = (t1 - t0) * 0.5 + t0;
    }
    return t2;
  }

  return sampleCurveY(solveCurveX(t));
}

/**
 * Interpolates between two values given an easing type
 */
export function interpolateValue(
  fromVal: number,
  toVal: number,
  progress: number, // 0 to 1
  easing: InterpolationType,
  k1?: Keyframe,
  k2?: Keyframe
): number {
  if (progress <= 0) return fromVal;
  if (progress >= 1) return toVal;

  let easedProgress = progress;

  switch (easing) {
    case 'linear':
      easedProgress = progress;
      break;
    case 'easeIn':
      // Quad ease in
      easedProgress = progress * progress * progress;
      break;
    case 'easeOut':
      // Cubic ease out
      easedProgress = 1 - Math.pow(1 - progress, 3);
      break;
    case 'easeInOut':
      // Smooth ease in out
      easedProgress =
        progress < 0.5
          ? 4 * progress * progress * progress
          : 1 - Math.pow(-2 * progress + 2, 3) / 2;
      break;
    case 'bounce': {
      const n1 = 7.5625;
      const d1 = 2.75;
      let p = progress;
      if (p < 1 / d1) {
        easedProgress = n1 * p * p;
      } else if (p < 2 / d1) {
        easedProgress = n1 * (p -= 1.5 / d1) * p + 0.75;
      } else if (p < 2.5 / d1) {
        easedProgress = n1 * (p -= 2.25 / d1) * p + 0.9375;
      } else {
        easedProgress = n1 * (p -= 2.625 / d1) * p + 0.984375;
      }
      break;
    }
    case 'elastic': {
      const c4 = (2 * Math.PI) / 3;
      easedProgress = progress === 0
        ? 0
        : progress === 1
        ? 1
        : -Math.pow(2, 10 * progress - 10) * Math.sin((progress * 10 - 10.75) * c4);
      break;
    }
    case 'hold':
      return fromVal;
    case 'bezier':
      if (k1?.bezierHandles && k2?.bezierHandles) {
        easedProgress = solveCubicBezier(
          progress,
          k1.bezierHandles.outX,
          k1.bezierHandles.outY,
          k2.bezierHandles.inX,
          k2.bezierHandles.inY
        );
      } else {
        // Default smooth bezier (After Effects Easy Ease)
        easedProgress = solveCubicBezier(progress, 0.33, 0, 0.67, 1);
      }
      break;
  }

  return fromVal + (toVal - fromVal) * easedProgress;
}

/**
 * Evaluates an animated property's value at a specific frame
 */
export function evaluatePropertyAtFrame(
  keyframes: Keyframe[] | undefined,
  currentFrame: number,
  defaultValue: number
): number {
  if (!keyframes || keyframes.length === 0) {
    return defaultValue;
  }

  // Sort keyframes by frame ascending
  const sorted = [...keyframes].sort((a, b) => a.frame - b.frame);

  // Before first keyframe
  if (currentFrame <= sorted[0].frame) {
    return sorted[0].value;
  }

  // After last keyframe
  if (currentFrame >= sorted[sorted.length - 1].frame) {
    return sorted[sorted.length - 1].value;
  }

  // Find surrounding keyframe pair
  for (let i = 0; i < sorted.length - 1; i++) {
    const k1 = sorted[i];
    const k2 = sorted[i + 1];

    if (currentFrame >= k1.frame && currentFrame <= k2.frame) {
      if (k1.frame === k2.frame) return k1.value;

      const progress = (currentFrame - k1.frame) / (k2.frame - k1.frame);
      return interpolateValue(k1.value, k2.value, progress, k1.interpolation, k1, k2);
    }
  }

  return defaultValue;
}

/**
 * Calculates current interpolated transform for a layer at a given frame
 */
export function getInterpolatedLayerTransform(
  layer: Layer,
  currentFrame: number
): LayerTransform {
  const t = layer.transform;
  const kf = layer.keyframes;

  const x = evaluatePropertyAtFrame(kf.x, currentFrame, t.x);
  const y = evaluatePropertyAtFrame(kf.y, currentFrame, t.y);
  const scaleX = evaluatePropertyAtFrame(kf.scaleX, currentFrame, t.scaleX);
  const scaleY = evaluatePropertyAtFrame(kf.scaleY, currentFrame, t.scaleY);
  const rotation = evaluatePropertyAtFrame(kf.rotation, currentFrame, t.rotation);
  const opacity = evaluatePropertyAtFrame(kf.opacity, currentFrame, t.opacity ?? 1);

  return {
    x,
    y,
    scaleX,
    scaleY,
    rotation,
    anchorX: t.anchorX ?? 0.5,
    anchorY: t.anchorY ?? 0.5,
    opacity,
  };
}

/**
 * Resolves global hierarchical transform taking parent layers into account
 */
export function getGlobalLayerTransform(
  layer: Layer,
  allLayers: Layer[],
  currentFrame: number
): LayerTransform {
  let currentTransform = getInterpolatedLayerTransform(layer, currentFrame);

  if (!layer.parentId) {
    return currentTransform;
  }

  // Find parent
  const parent = allLayers.find((l) => l.id === layer.parentId);
  if (!parent) return currentTransform;

  const parentTransform = getGlobalLayerTransform(parent, allLayers, currentFrame);

  // Combine parent & child rotation and translation
  const rad = (parentTransform.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const localX = currentTransform.x * parentTransform.scaleX;
  const localY = currentTransform.y * parentTransform.scaleY;

  const rotatedX = localX * cos - localY * sin;
  const rotatedY = localX * sin + localY * cos;

  return {
    x: parentTransform.x + rotatedX,
    y: parentTransform.y + rotatedY,
    scaleX: parentTransform.scaleX * currentTransform.scaleX,
    scaleY: parentTransform.scaleY * currentTransform.scaleY,
    rotation: parentTransform.rotation + currentTransform.rotation,
    anchorX: currentTransform.anchorX,
    anchorY: currentTransform.anchorY,
    opacity: parentTransform.opacity * currentTransform.opacity,
  };
}

/**
 * Evaluates instantaneous sub-frame velocity (px/frame) for velocity-proportional motion blur
 */
export function evaluateLayerVelocity(
  layer: Layer,
  allLayers: Layer[],
  currentFrame: number
): { vx: number; vy: number; speed: number } {
  const delta = 0.35;
  const fPrev = Math.max(0, currentFrame - delta);
  const fNext = currentFrame + delta;
  const span = Math.max(0.05, fNext - fPrev);

  const tPrev = getGlobalLayerTransform(layer, allLayers, fPrev);
  const tNext = getGlobalLayerTransform(layer, allLayers, fNext);

  const vx = (tNext.x - tPrev.x) / span;
  const vy = (tNext.y - tPrev.y) / span;
  const speed = Math.hypot(vx, vy);

  return {
    vx: Number.isFinite(vx) ? vx : 0,
    vy: Number.isFinite(vy) ? vy : 0,
    speed: Number.isFinite(speed) ? speed : 0,
  };
}

/**
 * Computes motion path points across a frame range for a layer
 */
export function computeMotionPathPoints(
  layer: Layer,
  allLayers: Layer[],
  startFrame: number,
  endFrame: number,
  step = 1
): { frame: number; x: number; y: number; isKeyframe: boolean }[] {
  const points: { frame: number; x: number; y: number; isKeyframe: boolean }[] = [];
  const keyframeFrames = new Set<number>();

  if (layer.keyframes.x) layer.keyframes.x.forEach((k) => keyframeFrames.add(k.frame));
  if (layer.keyframes.y) layer.keyframes.y.forEach((k) => keyframeFrames.add(k.frame));

  for (let f = startFrame; f <= endFrame; f += step) {
    const t = getGlobalLayerTransform(layer, allLayers, f);
    points.push({
      frame: f,
      x: t.x,
      y: t.y,
      isKeyframe: keyframeFrames.has(f),
    });
  }

  return points;
}

/**
 * Solves character rig bone positions using forward kinematics (FK)
 */
export function solveCharacterRigBones(
  layer: Layer,
  currentFrame: number
): { boneId: string; startX: number; startY: number; endX: number; endY: number; angle: number }[] {
  if (!layer.rig || !layer.rig.bones || layer.rig.bones.length === 0) {
    return [];
  }

  const results: {
    boneId: string;
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    angle: number;
  }[] = [];

  const baseT = getInterpolatedLayerTransform(layer, currentFrame);
  const boneMap = new Map(layer.rig.bones.map((b) => [b.id, b]));

  // Cache computed positions to solve parents first
  const computed = new Map<
    string,
    { startX: number; startY: number; endX: number; endY: number; globalAngle: number }
  >();

  function resolveBone(boneId: string): {
    startX: number;
    startY: number;
    endX: number;
    endY: number;
    globalAngle: number;
  } {
    if (computed.has(boneId)) return computed.get(boneId)!;

    const bone = boneMap.get(boneId)!;
    let startX = baseT.x;
    let startY = baseT.y;
    let parentAngle = baseT.rotation;

    if (bone.parentId && boneMap.has(bone.parentId)) {
      const parentData = resolveBone(bone.parentId);
      startX = parentData.endX;
      startY = parentData.endY;
      parentAngle = parentData.globalAngle;
    }

    const globalAngle = parentAngle + bone.currentAngle;
    const rad = (globalAngle * Math.PI) / 180;
    const endX = startX + Math.cos(rad) * bone.length * baseT.scaleX;
    const endY = startY + Math.sin(rad) * bone.length * baseT.scaleY;

    const data = { startX, startY, endX, endY, globalAngle };
    computed.set(boneId, data);
    return data;
  }

  for (const bone of layer.rig.bones) {
    const solved = resolveBone(bone.id);
    results.push({
      boneId: bone.id,
      startX: solved.startX,
      startY: solved.startY,
      endX: solved.endX,
      endY: solved.endY,
      angle: solved.globalAngle,
    });
  }

  return results;
}
