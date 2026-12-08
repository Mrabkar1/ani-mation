import { InterpolationType, Keyframe, Layer } from '../types/animation';
import { evaluatePropertyAtFrame } from './animationEngine';

/** Preset ids shown in MotionPresetsPanel (and accepted by the AI agent). */
export const MOTION_PRESETS = ['bounceIn', 'elasticScale', 'glitch', 'cameraShake', 'smoothFade'] as const;
export type MotionPresetName = (typeof MOTION_PRESETS)[number];

type Track = {
  frame: number;
  value: number;
  interpolation: InterpolationType;
  bezierHandles?: Keyframe['bezierHandles'];
}[];

let seq = 0;
const kid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function base(layer: Layer, prop: 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity', frame: number) {
  const fallback = prop === 'opacity' ? layer.transform.opacity ?? 1 : (layer.transform as any)[prop];
  return evaluatePropertyAtFrame(layer.keyframes[prop], frame, fallback);
}

/** Keyframe tracks for a preset, relative to the layer's animated values at `startFrame`. */
export function presetTracks(name: string, layer: Layer, start: number): Record<string, Track> | null {
  const sx = base(layer, 'scaleX', start);
  const sy = base(layer, 'scaleY', start);
  switch (name) {
    case 'bounceIn': {
      const steps: [number, number, InterpolationType][] = [
        [0, 0.2, 'easeOut'], [12, 1.25, 'easeInOut'], [20, 0.9, 'easeInOut'], [28, 1.0, 'easeOut'],
      ];
      return {
        scaleX: steps.map(([f, v, i]) => ({ frame: start + f, value: v * sx, interpolation: i })),
        scaleY: steps.map(([f, v, i]) => ({ frame: start + f, value: v * sy, interpolation: i })),
      };
    }
    case 'elasticScale': {
      const steps = [[0, 1], [4, 1.3], [8, 0.85], [12, 1.12], [16, 0.95], [20, 1.03], [26, 1]];
      return {
        scaleX: steps.map(([f, v]) => ({ frame: start + f, value: v * sx, interpolation: 'easeInOut' as const })),
        scaleY: steps.map(([f, v]) => ({ frame: start + f, value: v * sy, interpolation: 'easeInOut' as const })),
      };
    }
    case 'glitch': {
      const r = base(layer, 'rotation', start);
      return {
        rotation: [[0, 0], [4, -12], [8, 14], [14, 0]].map(([f, v]) => ({ frame: start + f, value: r + v, interpolation: 'hold' as const })),
      };
    }
    case 'cameraShake': {
      // Decaying multi-axis shake of the layer (there is no animated camera in the viewport).
      const x = base(layer, 'x', start);
      const y = base(layer, 'y', start);
      const pattern = [[0, 0], [-14, 9], [12, -11], [-10, 7], [9, -6], [-6, 5], [4, -3], [-2, 2], [0, 0]];
      return {
        x: pattern.map(([dx], i) => ({ frame: start + i * 3, value: x + dx, interpolation: 'linear' as const })),
        y: pattern.map(([, dy], i) => ({ frame: start + i * 3, value: y + dy, interpolation: 'linear' as const })),
      };
    }
    case 'smoothFade': {
      const y = base(layer, 'y', start);
      const o = base(layer, 'opacity', start) || 1;
      return {
        opacity: [{ frame: start, value: 0, interpolation: 'easeInOut' }, { frame: start + 30, value: o, interpolation: 'easeInOut' }],
        y: [{ frame: start, value: y + 30, interpolation: 'easeInOut' }, { frame: start + 30, value: y, interpolation: 'easeInOut' }],
      };
    }
    default:
      return null;
  }
}

/** Merge tracks into a layer: existing keys inside each new track's frame range are replaced, others kept. */
export function mergeTracks(layer: Layer, tracks: Record<string, Track>, idPrefix = 'kf'): Layer {
  const keyframes = { ...layer.keyframes };
  for (const [prop, track] of Object.entries(tracks)) {
    if (!track.length) continue;
    const lo = Math.min(...track.map((k) => k.frame));
    const hi = Math.max(...track.map((k) => k.frame));
    const kept = (keyframes[prop] || []).filter((k) => k.frame < lo || k.frame > hi);
    const added: Keyframe[] = track.map((k) => ({ id: kid(idPrefix), ...k }));
    keyframes[prop] = [...kept, ...added].sort((a, b) => a.frame - b.frame);
  }
  return { ...layer, keyframes };
}

export function applyPresetToLayer(layer: Layer, name: string, start: number): Layer | null {
  const tracks = presetTracks(name, layer, start);
  return tracks ? mergeTracks(layer, tracks, `preset-${name}`) : null;
}
