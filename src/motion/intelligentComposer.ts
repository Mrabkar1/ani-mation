import { Layer, Scene } from '../types/animation';

export type SemanticRole =
  | 'auto'
  | 'hero'
  | 'typography'
  | 'parallax-backdrop'
  | 'kinetic-accent'
  | 'camera-rig';

export type MotionIntent =
  | 'natural-entrance'
  | 'cinematic-reveal'
  | 'organic-float'
  | 'impact-settle';

export type TimingFeel = 'editorial' | 'weighty-cinema' | 'crisp-micro';

export interface ComposedMotionResult {
  commands: any[];
  detectedRole: Exclude<SemanticRole, 'auto'>;
  durationFrames: number;
  summaryEn: string;
  summaryFa: string;
  rationaleEn: string;
  rationaleFa: string;
}

export function detectLayerRole(layer: Layer): Exclude<SemanticRole, 'auto'> {
  const lowerName = (layer.name || '').toLowerCase();
  if (layer.type === 'character' || lowerName.includes('hero') || lowerName.includes('char')) {
    return 'hero';
  }
  if (layer.type === 'text' || lowerName.includes('title') || lowerName.includes('caption')) {
    return 'typography';
  }
  if (
    layer.type === 'vector' ||
    lowerName.includes('bg') ||
    lowerName.includes('city') ||
    lowerName.includes('grid') ||
    lowerName.includes('sky') ||
    lowerName.includes('mountain')
  ) {
    return 'parallax-backdrop';
  }
  if (layer.type === 'camera' || lowerName.includes('cam')) {
    return 'camera-rig';
  }
  return 'kinetic-accent';
}

function getTimingProfile(feel: TimingFeel, fps: number) {
  const safeFps = Math.max(12, fps || 24);
  if (feel === 'weighty-cinema') {
    return {
      totalSec: 1.5,
      anticipationRatio: 0.16,
      peakRatio: 0.56,
      settleRatio: 1.0,
      easeOutHandles: { outX: 0.19, outY: 0.92, inX: 0.25, inY: 1 },
      anticipateHandles: { outX: 0.45, outY: 0, inX: 0.85, inY: 0.2 },
      settleHandles: { outX: 0.3, outY: 0, inX: 0.2, inY: 1 },
      frames: Math.max(18, Math.round(safeFps * 1.5)),
    };
  }
  if (feel === 'crisp-micro') {
    return {
      totalSec: 0.7,
      anticipationRatio: 0.1,
      peakRatio: 0.62,
      settleRatio: 1.0,
      easeOutHandles: { outX: 0.16, outY: 1, inX: 0.3, inY: 1 },
      anticipateHandles: { outX: 0.4, outY: 0, inX: 0.75, inY: 0.3 },
      settleHandles: { outX: 0.22, outY: 0, inX: 0.25, inY: 1 },
      frames: Math.max(12, Math.round(safeFps * 0.7)),
    };
  }
  // editorial default
  return {
    totalSec: 1.1,
    anticipationRatio: 0.14,
    peakRatio: 0.6,
    settleRatio: 1.0,
    easeOutHandles: { outX: 0.22, outY: 1, inX: 0.36, inY: 1 },
    anticipateHandles: { outX: 0.42, outY: 0, inX: 0.8, inY: 0.25 },
    settleHandles: { outX: 0.28, outY: 0, inX: 0.22, inY: 1 },
    frames: Math.max(16, Math.round(safeFps * 1.1)),
  };
}

/**
 * Generates context-aware, non-robotic keyframe choreography matching scene atmosphere,
 * lens focal length, semantic layer role, and organic anticipation/overshoot timing.
 */
export function composeIntelligentMotion(params: {
  layer: Layer;
  scene: Scene;
  fps: number;
  totalFrames: number;
  startFrame: number;
  role: SemanticRole;
  intent: MotionIntent;
  timingFeel: TimingFeel;
  intensity?: number;
}): ComposedMotionResult {
  const {
    layer,
    scene,
    fps,
    totalFrames,
    startFrame,
    role,
    intent,
    timingFeel,
    intensity = 1,
  } = params;

  const detectedRole = role === 'auto' ? detectLayerRole(layer) : role;
  const amp = Math.max(0.35, Math.min(1.6, intensity));
  const timing = getTimingProfile(timingFeel, fps);

  // Calibrate subtle displacement & rhythm from Scene Look & Lens
  const focal = scene.lens?.focalLength ?? 35;
  const lensParallaxFactor = focal >= 85 ? 0.55 : focal >= 50 ? 0.8 : 1.15;
  const lightingMood = scene.atmosphere?.lighting ?? 'neon-cyberpunk';
  const moodDamping =
    lightingMood === 'noir-contrast' || lightingMood === 'foggy-night' ? 0.85 : 1.0;

  const maxSpan = Math.max(12, Math.min(timing.frames, Math.max(12, totalFrames - startFrame)));
  const f0 = Math.max(0, startFrame);
  const fAnt = f0 + Math.max(2, Math.round(maxSpan * timing.anticipationRatio));
  const fPeak = f0 + Math.max(4, Math.round(maxSpan * timing.peakRatio));
  const fSettle = f0 + maxSpan;

  const baseT = layer.transform;
  const commands: any[] = [];

  const pushKey = (
    property: 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity',
    frame: number,
    value: number,
    bezierHandles = timing.easeOutHandles
  ) => {
    commands.push({
      type: 'ADD_KEYFRAME',
      payload: {
        layerId: layer.id,
        property,
        frame,
        value: Number(value.toFixed(3)),
        interpolation: 'bezier',
        bezierHandles,
      },
    });
  };

  if (detectedRole === 'parallax-backdrop') {
    // Smooth wide atmospheric drift without jarring overshoot
    const driftX = Math.round(32 * amp * lensParallaxFactor * moodDamping);
    const driftY = Math.round(10 * amp * lensParallaxFactor);
    const endF = Math.min(totalFrames, f0 + Math.max(maxSpan, Math.round(fps * 2.4)));

    pushKey('x', f0, baseT.x + driftX * 0.4, timing.easeOutHandles);
    pushKey('x', endF, baseT.x - driftX, timing.settleHandles);
    pushKey('y', f0, baseT.y, timing.easeOutHandles);
    pushKey('y', endF, baseT.y + driftY, timing.settleHandles);
    pushKey('opacity', f0, Math.min(1, (baseT.opacity ?? 1) * 0.82), timing.easeOutHandles);
    pushKey('opacity', fPeak, baseT.opacity ?? 1, timing.settleHandles);
  } else if (detectedRole === 'typography') {
    // Editorial optical settle: minimal anticipation, crisp opacity glide + slight scale breathing
    const dropY = Math.round(18 * amp * moodDamping);
    pushKey('opacity', f0, 0, timing.easeOutHandles);
    pushKey('opacity', Math.round(f0 + maxSpan * 0.55), baseT.opacity ?? 1, timing.settleHandles);
    pushKey('y', f0, baseT.y + dropY, timing.easeOutHandles);
    pushKey('y', fPeak, baseT.y - Math.round(2.5 * amp), timing.easeOutHandles);
    pushKey('y', fSettle, baseT.y, timing.settleHandles);
    pushKey('scaleX', f0, baseT.scaleX * 0.96, timing.easeOutHandles);
    pushKey('scaleX', fSettle, baseT.scaleX, timing.settleHandles);
    pushKey('scaleY', f0, baseT.scaleY * 0.96, timing.easeOutHandles);
    pushKey('scaleY', fSettle, baseT.scaleY, timing.settleHandles);
  } else if (detectedRole === 'camera-rig') {
    const pushScale = Number((1 + 0.14 * amp * lensParallaxFactor).toFixed(3));
    pushKey('scaleX', f0, baseT.scaleX, timing.easeOutHandles);
    pushKey('scaleY', f0, baseT.scaleY, timing.easeOutHandles);
    pushKey('scaleX', fSettle, baseT.scaleX * pushScale, timing.settleHandles);
    pushKey('scaleY', fSettle, baseT.scaleY * pushScale, timing.settleHandles);
    pushKey('rotation', f0, baseT.rotation, timing.easeOutHandles);
    pushKey('rotation', fSettle, baseT.rotation + 1.4 * amp, timing.settleHandles);
  } else if (intent === 'organic-float') {
    // Non-robotic multi-axis breath with asymmetric prime spacing
    const fMid = f0 + Math.round(maxSpan * 0.43);
    const fThreeQuarter = f0 + Math.round(maxSpan * 0.77);
    const lift = Math.round(16 * amp * moodDamping);
    pushKey('y', f0, baseT.y, timing.easeOutHandles);
    pushKey('y', fMid, baseT.y - lift, timing.settleHandles);
    pushKey('y', fThreeQuarter, baseT.y + Math.round(lift * 0.35), timing.easeOutHandles);
    pushKey('y', fSettle, baseT.y, timing.settleHandles);
    pushKey('rotation', f0, baseT.rotation, timing.easeOutHandles);
    pushKey('rotation', fMid, baseT.rotation - 2.6 * amp, timing.settleHandles);
    pushKey('rotation', fSettle, baseT.rotation, timing.settleHandles);
  } else {
    // Hero or Kinetic-Accent: true anticipation -> impulse -> follow-through -> cushion settle
    const travelX = Math.round((intent === 'impact-settle' ? 54 : 38) * amp * moodDamping);
    const hopY = Math.round((detectedRole === 'hero' ? 28 : 18) * amp);
    const recoilTilt = (detectedRole === 'hero' ? -6 : -4) * amp;

    // Anticipation wind-up
    pushKey('x', f0, baseT.x - travelX, timing.anticipateHandles);
    pushKey('x', fAnt, baseT.x - travelX - Math.round(8 * amp), timing.easeOutHandles);
    // Impulse overshoot past target
    pushKey('x', fPeak, baseT.x + Math.round(6 * amp), timing.easeOutHandles);
    // Cushioned settle
    pushKey('x', fSettle, baseT.x, timing.settleHandles);

    // Arc Y + volume-preserving squash & stretch
    pushKey('y', f0, baseT.y, timing.anticipateHandles);
    pushKey('y', fAnt, baseT.y + Math.round(hopY * 0.25), timing.easeOutHandles);
    pushKey('y', fPeak, baseT.y - hopY, timing.easeOutHandles);
    pushKey('y', fSettle, baseT.y, timing.settleHandles);

    pushKey('scaleX', f0, baseT.scaleX, timing.anticipateHandles);
    pushKey('scaleX', fAnt, baseT.scaleX * 1.07, timing.easeOutHandles);
    pushKey('scaleX', fPeak, baseT.scaleX * 0.94, timing.easeOutHandles);
    pushKey('scaleX', fSettle, baseT.scaleX, timing.settleHandles);

    pushKey('scaleY', f0, baseT.scaleY, timing.anticipateHandles);
    pushKey('scaleY', fAnt, baseT.scaleY * 0.93, timing.easeOutHandles);
    pushKey('scaleY', fPeak, baseT.scaleY * 1.07, timing.easeOutHandles);
    pushKey('scaleY', fSettle, baseT.scaleY, timing.settleHandles);

    pushKey('rotation', f0, baseT.rotation, timing.anticipateHandles);
    pushKey('rotation', fAnt, baseT.rotation + recoilTilt, timing.easeOutHandles);
    pushKey('rotation', fPeak, baseT.rotation + Math.abs(recoilTilt) * 0.5, timing.easeOutHandles);
    pushKey('rotation', fSettle, baseT.rotation, timing.settleHandles);

    pushKey('opacity', f0, 0.05, timing.easeOutHandles);
    pushKey('opacity', fAnt, 1, timing.settleHandles);
  }

  return {
    commands,
    detectedRole,
    durationFrames: maxSpan,
    summaryEn: `Intelligent ${detectedRole} choreography (${intent}, ${timingFeel})`,
    summaryFa: `طراحی حرکت هوشمند برای نقش «${detectedRole}» (${intent})`,
    rationaleEn: `Calibrated for ${focal}mm lens and ${lightingMood} mood with asymmetric cubic-bezier anticipation and follow-through.`,
    rationaleFa: `کالیبره‌شده با لنز ${focal}mm و نورپردازی ${lightingMood} همراه با پیش‌حرکت، اوج نرم و نشست طبیعی غیررباتیک.`,
  };
}
