import { InterpolationType, Layer, Project, Shot } from '../types/animation';
import { evaluatePropertyAtFrame } from './animationEngine';
import { applyPresetToLayer, mergeTracks } from './motionPresets';

export interface AiCommand {
  type: string;
  payload: any;
}

export interface AiApplyResult {
  project: Project;
  applied: number;
  skipped: { type: string; reason: string }[];
}

const PROPS = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'] as const;
const INTERPS: InterpolationType[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bezier', 'hold'];
const SHOT_TYPES: Shot['shotType'][] = ['Wide', 'Medium', 'Close-Up', 'Extreme Close-Up', 'Over-the-Shoulder', 'Crane'];
const num = (v: any): v is number => typeof v === 'number' && Number.isFinite(v);
const interp = (v: any, d: InterpolationType = 'easeInOut'): InterpolationType => (INTERPS.includes(v) ? v : d);
const frameOf = (v: any, d: number) => (num(v) ? Math.max(0, Math.round(v)) : d);
let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

interface Ctx {
  fallbackLayerId: string | null;
  currentFrame: number;
  defaults: Partial<Layer>;
}

/**
 * Applies AI agent / hub commands to the active scene. Pure: returns the new project plus what was applied and
 * what was skipped (and why), so the UI can report it instead of silently dropping commands.
 */
export function applyAiCommands(project: Project, commands: AiCommand[], ctx: Ctx): AiApplyResult {
  const skipped: AiApplyResult['skipped'] = [];
  let applied = 0;
  const sceneIdx = project.scenes.findIndex((s) => s.id === project.activeSceneId);
  if (sceneIdx < 0) {
    return { project, applied: 0, skipped: commands.map((c) => ({ type: c?.type, reason: 'no active scene' })) };
  }
  let scene = project.scenes[sceneIdx];
  const skip = (type: string, reason: string) => skipped.push({ type, reason });

  const withLayer = (type: string, layerId: any, fn: (l: Layer) => Layer | null) => {
    const id = layerId || ctx.fallbackLayerId;
    const layer = scene.layers.find((l) => l.id === id);
    if (!layer) return skip(type, id ? `layer "${id}" not found` : 'no layer selected');
    if (layer.locked) return skip(type, `layer "${layer.name}" is locked`);
    const next = fn(layer);
    if (!next) return;
    scene = { ...scene, layers: scene.layers.map((l) => (l.id === layer.id ? next : l)) };
    applied++;
  };

  for (const cmd of commands || []) {
    const p = cmd?.payload || {};
    switch (cmd?.type) {
      case 'ADD_KEYFRAME':
        if (!PROPS.includes(p.property) || !num(p.value)) {
          skip(cmd.type, 'missing property or value');
          break;
        }
        withLayer(cmd.type, p.layerId, (l) =>
          mergeTracks(l, { [p.property]: [{ frame: frameOf(p.frame, ctx.currentFrame), value: p.value, interpolation: interp(p.interpolation, 'easeOut') }] }, 'ai-kf')
        );
        break;
      case 'MOVE_LAYER':
        withLayer(cmd.type, p.layerId, (l) => {
          const start = frameOf(p.startFrame, ctx.currentFrame);
          const end = start + Math.max(1, Math.round(num(p.durationFrames) ? p.durationFrames : 24));
          const x0 = evaluatePropertyAtFrame(l.keyframes.x, start, l.transform.x);
          const y0 = evaluatePropertyAtFrame(l.keyframes.y, start, l.transform.y);
          const i = interp(p.interpolation);
          return mergeTracks(l, {
            x: [{ frame: start, value: x0, interpolation: i }, { frame: end, value: x0 + (num(p.deltaX) ? p.deltaX : 0), interpolation: i }],
            y: [{ frame: start, value: y0, interpolation: i }, { frame: end, value: y0 + (num(p.deltaY) ? p.deltaY : 0), interpolation: i }],
          }, 'ai-move');
        });
        break;
      case 'SET_TRANSFORM': {
        const props = PROPS.filter((k) => num(p[k]));
        if (!props.length) {
          skip(cmd.type, 'no transform values');
          break;
        }
        const frame = frameOf(p.frame, ctx.currentFrame);
        withLayer(cmd.type, p.layerId, (l) =>
          mergeTracks(l, Object.fromEntries(props.map((k) => [k, [{ frame, value: p[k], interpolation: interp(p.interpolation) }]])), 'ai-set')
        );
        break;
      }
      case 'CREATE_LAYER': {
        const kind = p.type === 'text' ? 'text' : p.type === 'shape' ? 'shape' : null;
        if (!kind) {
          skip(cmd.type, `layer type "${p.type}" is not supported`);
          break;
        }
        const pr = p.properties || {};
        const layer: Layer = {
          id: uid('layer-ai'),
          name: String(p.name || `AI ${kind}`).slice(0, 80),
          type: kind,
          visible: true,
          locked: false,
          solo: false,
          opacity: 1,
          blendMode: 'normal',
          parentId: null,
          colorTag: '#8b5cf6',
          fill: typeof pr.fill === 'string' ? pr.fill : ctx.defaults.fill,
          stroke: ctx.defaults.stroke,
          strokeWidth: ctx.defaults.strokeWidth,
          shapeSubtype: kind === 'shape' ? (['rect', 'circle', 'polygon', 'star'].includes(pr.shapeSubtype) ? pr.shapeSubtype : 'rect') : undefined,
          width: num(pr.width) ? pr.width : 140,
          height: num(pr.height) ? pr.height : 140,
          text: kind === 'text' ? String(pr.text || '').slice(0, 200) : undefined,
          fontSize: 48,
          transform: {
            x: num(pr.x) ? pr.x : project.width / 2,
            y: num(pr.y) ? pr.y : project.height / 2,
            scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1,
          },
          effects: [],
          keyframes: {},
        };
        scene = { ...scene, layers: [layer, ...scene.layers] };
        applied++;
        break;
      }
      case 'APPLY_PRESET':
        withLayer(cmd.type, p.layerId, (l) => {
          const next = applyPresetToLayer(l, p.presetName, frameOf(p.startFrame, ctx.currentFrame));
          if (!next) skip(cmd.type, `unknown preset "${p.presetName}"`);
          return next;
        });
        break;
      case 'ADD_STORYBOARD_SHOT': {
        if (!p.title || !p.action) {
          skip(cmd.type, 'missing title or action');
          break;
        }
        const shot: Shot = {
          id: uid('shot-ai'),
          shotNumber: scene.shots.length + 1,
          title: String(p.title).slice(0, 120),
          shotType: SHOT_TYPES.includes(p.shotType) ? p.shotType : 'Medium',
          duration: Math.max(1, Math.round(num(p.duration) ? p.duration : 36)),
          action: String(p.action).slice(0, 600),
          cameraMove: String(p.cameraMove || 'Static').slice(0, 120),
          thumbnailColor: '#1e1b4b',
          characters: [],
        };
        scene = { ...scene, shots: [...scene.shots, shot] };
        applied++;
        break;
      }
      case 'SET_CAMERA_KEYFRAME':
        skip(cmd.type, 'the viewport has no animated camera yet');
        break;
      default:
        skip(String(cmd?.type), 'unknown command');
    }
  }

  const scenes = project.scenes.map((s, i) => (i === sceneIdx ? scene : s));
  return { project: applied ? { ...project, scenes } : project, applied, skipped };
}

/** One-line human summary of skipped commands for the panels. */
export function describeSkipped(skipped: AiApplyResult['skipped']): string {
  if (!skipped.length) return '';
  const reasons = Array.from(new Set(skipped.map((s) => `${s.type}: ${s.reason}`)));
  return `${skipped.length} command(s) not applied (${reasons.slice(0, 3).join('; ')}${reasons.length > 3 ? '; …' : ''})`;
}
