import {
  BlendMode,
  InterpolationType,
  Keyframe,
  Layer,
  LayerEffect,
  LayerType,
  Project,
  SceneAtmosphere,
  Shot,
} from '../types/animation';
import { evaluatePropertyAtFrame } from './animationEngine';
import { applyPresetToLayer, mergeTracks } from './motionPresets';
import { composeIntelligentMotion, MotionIntent, TimingFeel } from '../motion/intelligentComposer';

export interface AiCommand {
  type: string;
  payload: any;
}

export interface AiApplyResult {
  project: Project;
  applied: number;
  appliedTools: string[];
  nextSelectedLayerId?: string | null;
  undoCount?: number;
  redoCount?: number;
  skipped: { type: string; reason: string }[];
}

const PROPS = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'] as const;
const INTERPS: InterpolationType[] = ['linear', 'easeIn', 'easeOut', 'easeInOut', 'bounce', 'elastic', 'bezier', 'hold'];
const SHOT_TYPES: Shot['shotType'][] = ['Wide', 'Medium', 'Close-Up', 'Extreme Close-Up', 'Over-the-Shoulder', 'Crane'];
const EFFECT_TYPES: LayerEffect['type'][] = ['blur', 'dropShadow', 'glow', 'glitch', 'colorAdjust'];
const BLEND_MODES: BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'add', 'soft-light'];
const LIGHTING_MODES: SceneAtmosphere['lighting'][] = [
  'neon-cyberpunk',
  'noir-contrast',
  'golden-hour',
  'foggy-night',
  'daylight-highkey',
];

const num = (v: any): v is number => typeof v === 'number' && Number.isFinite(v);
const interp = (v: any, d: InterpolationType = 'easeInOut'): InterpolationType => (INTERPS.includes(v) ? v : d);
const frameOf = (v: any, d: number) => (num(v) ? Math.max(0, Math.round(v)) : d);
let seq = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

interface Ctx {
  fallbackLayerId: string | null;
  currentFrame: number;
  defaults: Partial<Layer>;
  reJob?: any;
}

/**
 * Pure transactional applier for all AI Co-Pilot & Studio Hub commands.
 * Updates the active scene, layers, keyframes, effects, timing, camera, rig, or timeline cleanly.
 */
export function applyAiCommands(project: Project, commands: AiCommand[], ctx: Ctx): AiApplyResult {
  const skipped: AiApplyResult['skipped'] = [];
  const appliedTools: string[] = [];
  let applied = 0;
  let undoCount = 0;
  let redoCount = 0;

  let workingProject: Project = JSON.parse(JSON.stringify(project));
  let selectedLayerOverride: string | null | undefined = undefined;
  let activeFallbackLayerId = ctx.fallbackLayerId;

  const sceneIdx = workingProject.scenes.findIndex((s) => s.id === workingProject.activeSceneId);
  if (sceneIdx < 0) {
    return {
      project,
      applied: 0,
      appliedTools: [],
      skipped: (commands || []).map((c) => ({ type: String(c?.type), reason: 'no active scene' })),
    };
  }

  let scene = workingProject.scenes[sceneIdx];
  const skip = (type: string, reason: string) => skipped.push({ type, reason });

  const resolveLayerByIdOrName = (ref: any): Layer | undefined => {
    const id = (typeof ref === 'string' && ref.trim()) || activeFallbackLayerId;
    if (!id) return undefined;
    return (
      scene.layers.find((l) => l.id === id) ||
      scene.layers.find((l) => l.name.toLowerCase() === id.toLowerCase())
    );
  };

  const withLayer = (type: string, layerRef: any, fn: (l: Layer) => Layer | null) => {
    const layer = resolveLayerByIdOrName(layerRef);
    if (!layer) return skip(type, layerRef ? `layer "${layerRef}" not found` : 'no layer selected');
    if (layer.locked && type !== 'UPDATE_LAYER_STYLE' && type !== 'SELECT_LAYER') {
      return skip(type, `layer "${layer.name}" is locked`);
    }
    const next = fn(layer);
    if (!next) return;
    scene = { ...scene, layers: scene.layers.map((l) => (l.id === layer.id ? next : l)) };
    applied++;
    appliedTools.push(type);
  };

  for (const cmd of commands || []) {
    const p = cmd?.payload || {};
    const cmdType = String(cmd?.type || '');

    switch (cmdType) {
      case 'SELECT_LAYER': {
        const layer = resolveLayerByIdOrName(p.layerId || p.layerName);
        if (!layer) {
          skip(cmdType, 'target layer not found');
          break;
        }
        selectedLayerOverride = layer.id;
        activeFallbackLayerId = layer.id;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'ADD_KEYFRAME':
        if (!PROPS.includes(p.property) || !num(p.value)) {
          skip(cmdType, 'missing property or value');
          break;
        }
        withLayer(cmdType, p.layerId, (l) => {
          const kf: Keyframe = {
            id: uid('ai-kf'),
            frame: frameOf(p.frame, ctx.currentFrame),
            value: p.value,
            interpolation: interp(p.interpolation, 'bezier'),
            bezierHandles: p.bezierHandles,
          };
          const existing = (l.keyframes[p.property] || []).filter((k) => k.frame !== kf.frame);
          return {
            ...l,
            keyframes: {
              ...l.keyframes,
              [p.property]: [...existing, kf].sort((a, b) => a.frame - b.frame),
            },
          };
        });
        break;

      case 'MOVE_KEYFRAME':
        if (!PROPS.includes(p.property) || !num(p.fromFrame) || !num(p.toFrame)) {
          skip(cmdType, 'missing property, fromFrame, or toFrame');
          break;
        }
        withLayer(cmdType, p.layerId, (l) => {
          const track = l.keyframes[p.property] || [];
          const targetIdx = track.findIndex((k) => k.frame === Math.round(p.fromFrame));
          if (targetIdx < 0) {
            skip(cmdType, `keyframe at frame ${p.fromFrame} not found`);
            return null;
          }
          const moved: Keyframe = {
            ...track[targetIdx],
            frame: Math.max(0, Math.round(p.toFrame)),
            value: num(p.value) ? p.value : track[targetIdx].value,
            interpolation: p.interpolation ? interp(p.interpolation, track[targetIdx].interpolation) : track[targetIdx].interpolation,
          };
          const filtered = track.filter((_, i) => i !== targetIdx && _.frame !== moved.frame);
          return {
            ...l,
            keyframes: {
              ...l.keyframes,
              [p.property]: [...filtered, moved].sort((a, b) => a.frame - b.frame),
            },
          };
        });
        break;

      case 'UPDATE_KEYFRAME_EASING':
        withLayer(cmdType, p.layerId, (l) => {
          const nextEasing = interp(p.interpolation, 'bezier');
          const targetProp = PROPS.includes(p.property) ? p.property : null;
          const nextKfs: Layer['keyframes'] = { ...l.keyframes };
          let touched = 0;

          for (const prop of Object.keys(nextKfs)) {
            if (targetProp && prop !== targetProp) continue;
            const list = nextKfs[prop];
            if (!list || list.length === 0) continue;
            nextKfs[prop] = list.map((k) => {
              if (num(p.frame) && k.frame !== Math.round(p.frame)) return k;
              touched++;
              return {
                ...k,
                interpolation: nextEasing,
                bezierHandles:
                  nextEasing === 'bezier'
                    ? p.bezierHandles || k.bezierHandles || { outX: 0.22, outY: 1, inX: 0.36, inY: 1 }
                    : k.bezierHandles,
              };
            });
          }

          if (touched === 0) {
            skip(cmdType, 'no keyframes found to update');
            return null;
          }
          return { ...l, keyframes: nextKfs };
        });
        break;

      case 'DELETE_KEYFRAME':
        if (!PROPS.includes(p.property) || !num(p.frame)) {
          skip(cmdType, 'missing property or frame');
          break;
        }
        withLayer(cmdType, p.layerId, (l) => {
          const existing = l.keyframes[p.property] || [];
          const next = existing.filter((k) => k.frame !== Math.round(p.frame));
          if (next.length === existing.length) {
            skip(cmdType, `no keyframe at F${p.frame}`);
            return null;
          }
          return {
            ...l,
            keyframes: { ...l.keyframes, [p.property]: next },
          };
        });
        break;

      case 'CLEANUP_REDUNDANT_KEYFRAMES':
        withLayer(cmdType, p.layerId, (l) => {
          const tol = num(p.tolerance) ? Math.max(0.001, p.tolerance) : 0.05;
          const nextKfs: Layer['keyframes'] = {};
          let removed = 0;

          for (const [prop, rawList] of Object.entries(l.keyframes || {})) {
            const list = (rawList || []).slice().sort((a, b) => a.frame - b.frame);
            if (list.length <= 2) {
              nextKfs[prop] = list;
              continue;
            }
            const kept: Keyframe[] = [list[0]];
            for (let i = 1; i < list.length - 1; i++) {
              const prev = kept[kept.length - 1];
              const curr = list[i];
              const next = list[i + 1];
              if (
                Math.abs(curr.value - prev.value) <= tol &&
                Math.abs(curr.value - next.value) <= tol
              ) {
                removed++;
                continue;
              }
              kept.push(curr);
            }
            kept.push(list[list.length - 1]);
            nextKfs[prop] = kept;
          }

          if (removed === 0) {
            skip(cmdType, 'no redundant keyframes found');
            return null;
          }
          return { ...l, keyframes: nextKfs };
        });
        break;

      case 'MOVE_LAYER':
        withLayer(cmdType, p.layerId, (l) => {
          const start = frameOf(p.startFrame, ctx.currentFrame);
          const end = start + Math.max(1, Math.round(num(p.durationFrames) ? p.durationFrames : 24));
          const x0 = evaluatePropertyAtFrame(l.keyframes.x, start, l.transform.x);
          const y0 = evaluatePropertyAtFrame(l.keyframes.y, start, l.transform.y);
          const i = interp(p.interpolation, 'easeInOut');
          return mergeTracks(
            l,
            {
              x: [
                { frame: start, value: x0, interpolation: i },
                { frame: end, value: x0 + (num(p.deltaX) ? p.deltaX : 0), interpolation: i },
              ],
              y: [
                { frame: start, value: y0, interpolation: i },
                { frame: end, value: y0 + (num(p.deltaY) ? p.deltaY : 0), interpolation: i },
              ],
            },
            'ai-move'
          );
        });
        break;

      case 'SET_TRANSFORM': {
        const props = PROPS.filter((k) => num(p[k]));
        if (!props.length) {
          skip(cmdType, 'no transform values');
          break;
        }
        const frame = frameOf(p.frame, ctx.currentFrame);
        withLayer(cmdType, p.layerId, (l) => {
          const updatedKfs = mergeTracks(
            l,
            Object.fromEntries(
              props.map((k) => [k, [{ frame, value: p[k], interpolation: interp(p.interpolation) }]])
            ),
            'ai-set'
          );
          const hasExistingAny = Object.values(l.keyframes || {}).some((arr) => (arr || []).length > 0);
          if (!hasExistingAny && frame === 0) {
            const basePatch = Object.fromEntries(props.map((k) => [k, p[k]]));
            return { ...updatedKfs, transform: { ...updatedKfs.transform, ...basePatch } };
          }
          return updatedKfs;
        });
        break;
      }

      case 'SCALE_TIMING': {
        const speedMultiplier = num(p.speedMultiplier) ? Math.max(0.2, Math.min(4.0, p.speedMultiplier)) : 1;
        const shiftFrames = num(p.shiftFrames) ? Math.round(p.shiftFrames) : 0;
        const durationScale = 1 / speedMultiplier;

        const targetLayers = p.layerId
          ? [resolveLayerByIdOrName(p.layerId)].filter((l): l is Layer => Boolean(l && !l.locked))
          : scene.layers.filter((l) => !l.locked && Object.keys(l.keyframes || {}).length > 0);

        if (targetLayers.length === 0) {
          skip(cmdType, 'no unlocked animated layers found');
          break;
        }

        let maxFrameSeen = workingProject.totalFrames;
        const targetIds = new Set(targetLayers.map((l) => l.id));

        scene = {
          ...scene,
          layers: scene.layers.map((l) => {
            if (!targetIds.has(l.id)) return l;
            const nextKfs: Layer['keyframes'] = {};
            for (const [prop, list] of Object.entries(l.keyframes || {})) {
              if (!list || list.length === 0) continue;
              const sorted = [...list].sort((a, b) => a.frame - b.frame);
              const anchorFrame = sorted[0].frame;
              const mapped = sorted.map((k) => {
                const scaled = Math.max(
                  0,
                  Math.round(anchorFrame + (k.frame - anchorFrame) * durationScale + shiftFrames)
                );
                maxFrameSeen = Math.max(maxFrameSeen, scaled);
                return { ...k, frame: scaled };
              });
              // deduplicate same frame keeping latest
              const dedup = new Map<number, Keyframe>();
              mapped.forEach((k) => dedup.set(k.frame, k));
              nextKfs[prop] = Array.from(dedup.values()).sort((a, b) => a.frame - b.frame);
            }
            return { ...l, keyframes: nextKfs };
          }),
        };

        if (maxFrameSeen > workingProject.totalFrames) {
          const capped = Math.min(3600, maxFrameSeen + 6);
          workingProject.totalFrames = capped;
          workingProject.workArea = { ...workingProject.workArea, end: capped };
        }
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'SYNC_LAYER_TIMING': {
        const src = resolveLayerByIdOrName(p.sourceLayerId);
        const dst = resolveLayerByIdOrName(p.targetLayerId || p.layerId);
        if (!src || !dst) {
          skip(cmdType, 'source or target layer not found');
          break;
        }
        if (dst.locked) {
          skip(cmdType, `layer "${dst.name}" is locked`);
          break;
        }

        const collectRange = (l: Layer) => {
          const frames = Object.values(l.keyframes || {})
            .flat()
            .filter((k): k is Keyframe => Boolean(k))
            .map((k) => k.frame);
          if (frames.length === 0) return { min: 0, max: Math.min(36, workingProject.totalFrames) };
          return { min: Math.min(...frames), max: Math.max(...frames) };
        };

        const srcRange = collectRange(src);
        const dstRange = collectRange(dst);
        const offset = num(p.offsetFrames) ? Math.round(p.offsetFrames) : 0;
        const desiredStart = Math.max(0, srcRange.min + offset);
        const desiredSpan = Math.max(12, srcRange.max - srcRange.min);
        const currentSpan = Math.max(1, dstRange.max - dstRange.min);
        const hasDstKeys = Object.values(dst.keyframes || {}).some((arr) => (arr || []).length > 0);

        if (!hasDstKeys) {
          const composed = composeIntelligentMotion({
            layer: dst,
            scene,
            fps: workingProject.fps,
            totalFrames: workingProject.totalFrames,
            startFrame: desiredStart,
            role: 'auto',
            intent: 'natural-entrance',
            timingFeel: 'editorial',
          });
          const subResult = applyAiCommands(
            { ...workingProject, scenes: workingProject.scenes.map((s, idx) => (idx === sceneIdx ? scene : s)) },
            composed.commands,
            ctx
          );
          if (subResult.applied > 0) {
            scene = subResult.project.scenes[sceneIdx];
            applied++;
            appliedTools.push(cmdType);
          } else {
            skip(cmdType, 'could not compose sync motion');
          }
          break;
        }

        const nextKfs: Layer['keyframes'] = {};
        for (const [prop, list] of Object.entries(dst.keyframes || {})) {
          if (!list || list.length === 0) continue;
          const dedup = new Map<number, Keyframe>();
          for (const k of list) {
            const norm = (k.frame - dstRange.min) / currentSpan;
            const mappedFrame = Math.max(0, Math.round(desiredStart + norm * desiredSpan));
            dedup.set(mappedFrame, { ...k, frame: mappedFrame });
          }
          nextKfs[prop] = Array.from(dedup.values()).sort((a, b) => a.frame - b.frame);
        }
        scene = {
          ...scene,
          layers: scene.layers.map((l) => (l.id === dst.id ? { ...l, keyframes: nextKfs } : l)),
        };
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'LOOP_ANIMATION': {
        const endFrame = Math.max(12, num(p.endFrame) ? Math.round(p.endFrame) : workingProject.workArea.end);
        const targets = p.layerId
          ? [resolveLayerByIdOrName(p.layerId)].filter((l): l is Layer => Boolean(l && !l.locked))
          : scene.layers.filter((l) => !l.locked && Object.keys(l.keyframes || {}).length > 0);

        if (targets.length === 0) {
          workingProject.loop = true;
          applied++;
          appliedTools.push(cmdType);
          break;
        }

        const targetIds = new Set(targets.map((l) => l.id));
        scene = {
          ...scene,
          layers: scene.layers.map((l) => {
            if (!targetIds.has(l.id)) return l;
            const nextKfs: Layer['keyframes'] = { ...l.keyframes };
            for (const [prop, rawList] of Object.entries(nextKfs)) {
              const list = (rawList || []).slice().sort((a, b) => a.frame - b.frame);
              if (list.length === 0) continue;
              const startKf = list[0];
              const withoutEnd = list.filter((k) => k.frame < endFrame);
              withoutEnd.push({
                id: uid('ai-loop'),
                frame: endFrame,
                value: startKf.value,
                interpolation: startKf.interpolation === 'linear' ? 'easeInOut' : startKf.interpolation,
              });
              nextKfs[prop] = withoutEnd.sort((a, b) => a.frame - b.frame);
            }
            return { ...l, keyframes: nextKfs };
          }),
        };
        workingProject.loop = true;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'COMPOSE_NATURAL_MOTION':
        withLayer(cmdType, p.layerId, (l) => {
          const intent: MotionIntent = ['natural-entrance', 'cinematic-reveal', 'organic-float', 'impact-settle'].includes(
            p.intent
          )
            ? p.intent
            : 'natural-entrance';
          const timingFeel: TimingFeel = ['editorial', 'weighty-cinema', 'crisp-micro'].includes(p.timingFeel)
            ? p.timingFeel
            : 'editorial';
          const composed = composeIntelligentMotion({
            layer: l,
            scene,
            fps: workingProject.fps,
            totalFrames: workingProject.totalFrames,
            startFrame: frameOf(p.startFrame, ctx.currentFrame),
            role: 'auto',
            intent,
            timingFeel,
          });
          let nextLayer = l;
          for (const sub of composed.commands) {
            if (sub.type === 'ADD_KEYFRAME') {
              const sp = sub.payload;
              nextLayer = mergeTracks(
                nextLayer,
                {
                  [String(sp.property)]: [
                    {
                      frame: sp.frame,
                      value: sp.value,
                      interpolation: sp.interpolation,
                      bezierHandles: sp.bezierHandles,
                    },
                  ],
                },
                'ai-natural'
              );
            }
          }
          return nextLayer;
        });
        break;

      case 'CREATE_LAYER': {
        const allowedTypes: LayerType[] = ['shape', 'text', 'null', 'adjustment'];
        const kind: LayerType = allowedTypes.includes(p.type) ? p.type : p.properties?.text ? 'text' : 'shape';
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
          colorTag: '#89A2CE',
          fill: typeof pr.fill === 'string' ? pr.fill : ctx.defaults.fill || '#89A2CE',
          stroke: typeof pr.stroke === 'string' ? pr.stroke : ctx.defaults.stroke || '#D5DAE2',
          strokeWidth: num(pr.strokeWidth) ? pr.strokeWidth : ctx.defaults.strokeWidth ?? 2,
          shapeSubtype:
            kind === 'shape'
              ? ['rect', 'circle', 'polygon', 'star'].includes(pr.shapeSubtype)
                ? pr.shapeSubtype
                : 'rect'
              : undefined,
          width: num(pr.width) ? pr.width : 140,
          height: num(pr.height) ? pr.height : 140,
          text: kind === 'text' ? String(pr.text || p.name || 'TEXT').slice(0, 200) : undefined,
          fontSize: num(pr.fontSize) ? pr.fontSize : 48,
          transform: {
            x: num(pr.x) ? pr.x : workingProject.width / 2,
            y: num(pr.y) ? pr.y : workingProject.height / 2,
            scaleX: 1,
            scaleY: 1,
            rotation: 0,
            anchorX: 0.5,
            anchorY: 0.5,
            opacity: 1,
          },
          effects: [],
          keyframes: {},
        };
        scene = { ...scene, layers: [layer, ...scene.layers] };
        selectedLayerOverride = layer.id;
        activeFallbackLayerId = layer.id;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'UPDATE_LAYER_STYLE':
        withLayer(cmdType, p.layerId, (l) => ({
          ...l,
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 80) : l.name,
          fill: typeof p.fill === 'string' ? p.fill : l.fill,
          stroke: typeof p.stroke === 'string' ? p.stroke : l.stroke,
          strokeWidth: num(p.strokeWidth) ? Math.max(0, Math.min(40, p.strokeWidth)) : l.strokeWidth,
          opacity: num(p.opacity) ? Math.max(0, Math.min(1, p.opacity)) : l.opacity,
          blendMode: BLEND_MODES.includes(p.blendMode) ? p.blendMode : l.blendMode,
          text: typeof p.text === 'string' ? p.text.slice(0, 200) : l.text,
          fontSize: num(p.fontSize) ? Math.max(8, Math.min(240, p.fontSize)) : l.fontSize,
          visible: typeof p.visible === 'boolean' ? p.visible : l.visible,
          locked: typeof p.locked === 'boolean' ? p.locked : l.locked,
          solo: typeof p.solo === 'boolean' ? p.solo : l.solo,
          parentId: p.parentId === null || typeof p.parentId === 'string' ? p.parentId : l.parentId,
        }));
        break;

      case 'DUPLICATE_LAYER': {
        const target = resolveLayerByIdOrName(p.layerId);
        if (!target) {
          skip(cmdType, 'layer not found');
          break;
        }
        const dup: Layer = {
          ...JSON.parse(JSON.stringify(target)),
          id: uid('layer-dup'),
          name: `${target.name} Copy`,
          transform: {
            ...target.transform,
            x: target.transform.x + 28,
            y: target.transform.y + 28,
          },
        };
        scene = { ...scene, layers: [dup, ...scene.layers] };
        selectedLayerOverride = dup.id;
        activeFallbackLayerId = dup.id;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'DELETE_LAYER': {
        const target = resolveLayerByIdOrName(p.layerId);
        if (!target) {
          skip(cmdType, 'layer not found');
          break;
        }
        if (target.locked) {
          skip(cmdType, `layer "${target.name}" is locked`);
          break;
        }
        if (scene.layers.length <= 1) {
          skip(cmdType, 'cannot delete the last remaining layer');
          break;
        }
        const remaining = scene.layers.filter((l) => l.id !== target.id);
        scene = { ...scene, layers: remaining };
        if (activeFallbackLayerId === target.id) {
          selectedLayerOverride = remaining[0]?.id || null;
          activeFallbackLayerId = selectedLayerOverride;
        }
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'REORDER_LAYER': {
        const target = resolveLayerByIdOrName(p.layerId);
        if (!target) {
          skip(cmdType, 'layer not found');
          break;
        }
        const idx = scene.layers.findIndex((l) => l.id === target.id);
        const dir = p.direction;
        const arr = [...scene.layers];
        const [moved] = arr.splice(idx, 1);
        let newIdx = idx;
        if (dir === 'top') newIdx = 0;
        else if (dir === 'bottom') newIdx = arr.length;
        else if (dir === 'up') newIdx = Math.max(0, idx - 1);
        else if (dir === 'down') newIdx = Math.min(arr.length, idx + 1);
        arr.splice(newIdx, 0, moved);
        scene = { ...scene, layers: arr };
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'ADD_EFFECT':
      case 'UPDATE_EFFECT': {
        const effType: LayerEffect['type'] = EFFECT_TYPES.includes(p.effectType) ? p.effectType : 'glow';
        const intensity = num(p.intensity) ? Math.max(0, Math.min(2, p.intensity)) : 0.7;
        withLayer(cmdType, p.layerId, (l) => {
          const idx = (l.effects || []).findIndex((e) => e.type === effType);
          if (idx >= 0) {
            const nextEffects = l.effects.map((e, i) =>
              i === idx
                ? {
                    ...e,
                    intensity,
                    enabled: typeof p.enabled === 'boolean' ? p.enabled : true,
                  }
                : e
            );
            return { ...l, effects: nextEffects };
          }
          const created: LayerEffect = {
            id: uid('eff-ai'),
            name: String(p.name || effType).slice(0, 60),
            type: effType,
            enabled: true,
            intensity,
          };
          return { ...l, effects: [...(l.effects || []), created] };
        });
        break;
      }

      case 'REMOVE_EFFECT': {
        const effType: LayerEffect['type'] = EFFECT_TYPES.includes(p.effectType) ? p.effectType : 'glow';
        withLayer(cmdType, p.layerId, (l) => {
          const next = (l.effects || []).filter((e) => e.type !== effType);
          if (next.length === (l.effects || []).length) {
            skip(cmdType, `effect "${effType}" not found`);
            return null;
          }
          return { ...l, effects: next };
        });
        break;
      }

      case 'UPDATE_SCENE_ATMOSPHERE': {
        const cur = scene.atmosphere || {
          lighting: 'neon-cyberpunk',
          ambientColor: '#89A2CE',
          fogDensity: 0.25,
          vignette: 0.35,
        };
        scene = {
          ...scene,
          atmosphere: {
            lighting: LIGHTING_MODES.includes(p.lighting) ? p.lighting : cur.lighting,
            ambientColor: typeof p.ambientColor === 'string' ? p.ambientColor : cur.ambientColor,
            fogDensity: num(p.fogDensity) ? Math.max(0, Math.min(1, p.fogDensity)) : cur.fogDensity,
            vignette: num(p.vignette) ? Math.max(0, Math.min(1, p.vignette)) : cur.vignette,
          },
        };
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'UPDATE_SCENE_LENS': {
        const cur = scene.lens || { focalLength: 35, aperture: 2.8, depthOfField: true };
        const focals = [18, 24, 35, 50, 85, 135] as const;
        const focal = focals.includes(p.focalLength) ? p.focalLength : cur.focalLength;
        const modes = ['portrait', 'landscape', 'architecture', 'street', 'product', 'night', 'macro', 'cinematic-action'] as const;
        const framings = ['rule-of-thirds', 'center', 'golden-ratio', 'dutch-angle', 'lead-room'] as const;
        scene = {
          ...scene,
          lens: {
            ...cur,
            focalLength: focal,
            aperture: num(p.aperture) ? Math.max(1.2, Math.min(16, p.aperture)) : cur.aperture,
            depthOfField: typeof p.depthOfField === 'boolean' ? p.depthOfField : cur.depthOfField,
            ...(modes.includes(p.mode) ? { mode: p.mode } : {}),
            ...(framings.includes(p.framingRule) ? { framingRule: p.framingRule } : {}),
            ...(typeof p.focusTargetLayerId === 'string' ? { focusTargetLayerId: p.focusTargetLayerId } : {}),
            ...(num(p.perspectiveCorrection) ? { perspectiveCorrection: p.perspectiveCorrection } : {}),
          },
        };
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'UPDATE_RIG_POSE': {
        withLayer(cmdType, p.layerId, (l) => {
          if (!l.rig) {
            skip(cmdType, `layer "${l.name}" has no character rig`);
            return null;
          }
          let nextBones = l.rig.bones;
          if (Array.isArray(p.bones) && p.bones.length > 0) {
            const updates = new Map<string, number>();
            for (const b of p.bones) {
              if (b && typeof b.boneId === 'string' && num(b.angle)) {
                updates.set(b.boneId, b.angle);
              }
            }
            nextBones = nextBones.map((b) =>
              updates.has(b.id) ? { ...b, currentAngle: updates.get(b.id)! } : b
            );
          }
          return {
            ...l,
            rig: {
              ...l.rig,
              activePose: typeof p.poseName === 'string' ? p.poseName.slice(0, 40) : l.rig.activePose,
              bones: nextBones,
            },
          };
        });
        break;
      }

      case 'SET_CAMERA': {
        workingProject.camera = {
          zoom: num(p.zoom) ? Math.max(0.25, Math.min(3.5, p.zoom)) : workingProject.camera.zoom,
          panX: num(p.panX) ? Math.max(-1000, Math.min(1000, p.panX)) : workingProject.camera.panX,
          panY: num(p.panY) ? Math.max(-1000, Math.min(1000, p.panY)) : workingProject.camera.panY,
          roll: num(p.roll) ? Math.max(-45, Math.min(45, p.roll)) : workingProject.camera.roll,
        };
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'SET_TIMELINE': {
        if (num(p.fps)) {
          const validFps = [24, 30, 48, 60, 90, 120].reduce((best, cur) =>
            Math.abs(cur - p.fps) < Math.abs(best - p.fps) ? cur : best
          ) as Project['settings']['fps'];
          workingProject.fps = validFps;
          workingProject.settings = { ...workingProject.settings, fps: validFps };
        }
        if (num(p.totalFrames)) {
          const tf = Math.max(12, Math.min(3600, Math.round(p.totalFrames)));
          workingProject.totalFrames = tf;
          workingProject.workArea = { ...workingProject.workArea, end: Math.min(tf, workingProject.workArea.end) };
        }
        if (num(p.workAreaStart) || num(p.workAreaEnd)) {
          const start = num(p.workAreaStart) ? Math.max(0, Math.round(p.workAreaStart)) : workingProject.workArea.start;
          const end = num(p.workAreaEnd)
            ? Math.max(start + 1, Math.min(workingProject.totalFrames, Math.round(p.workAreaEnd)))
            : workingProject.workArea.end;
          workingProject.workArea = { start, end };
        }
        if (num(p.currentFrame)) {
          workingProject.currentFrame = Math.max(0, Math.min(workingProject.totalFrames, Math.round(p.currentFrame)));
        }
        if (typeof p.loop === 'boolean') workingProject.loop = p.loop;
        if (typeof p.snapping === 'boolean') workingProject.snapping = p.snapping;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'APPLY_PRESET':
        withLayer(cmdType, p.layerId, (l) => {
          const next = applyPresetToLayer(l, p.presetName, frameOf(p.startFrame, ctx.currentFrame));
          if (!next) skip(cmdType, `unknown preset "${p.presetName}"`);
          return next;
        });
        break;

      case 'ADD_STORYBOARD_SHOT': {
        if (!p.title || !p.action) {
          skip(cmdType, 'missing title or action');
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
        appliedTools.push(cmdType);
        break;
      }

      case 'UNDO_LAST':
        undoCount += Math.max(1, Math.min(5, num(p.steps) ? Math.round(p.steps) : 1));
        applied++;
        appliedTools.push(cmdType);
        break;

      case 'REDO_LAST':
        redoCount += Math.max(1, Math.min(5, num(p.steps) ? Math.round(p.steps) : 1));
        applied++;
        appliedTools.push(cmdType);
        break;

      case 'RE_ISOLATE_CHARACTER': {
        const chars: any[] = ctx.reJob?.result?.characters || [];
        const reLayers: any[] = ctx.reJob?.result?.editableScene?.layers || [];
        const idx = num(p.characterIndex) ? Math.max(0, Math.round(p.characterIndex) - 1) : 0;
        const ch = (p.characterId && chars.find((c) => c.id === p.characterId)) || chars[idx];
        if (!ch) {
          skip(cmdType, 'no analyzed character found in Reverse Engineering workspace');
          break;
        }
        const tpl = reLayers.find((l) => l.id === `re-layer-${ch.id}`);
        const newId = uid(`re-char-${ch.id}`);
        const charLayer: Layer = tpl
          ? { ...JSON.parse(JSON.stringify(tpl)), id: newId, name: `${ch.name} (Isolated)` }
          : {
              id: newId,
              name: `${ch.name} (Isolated)`,
              type: 'character',
              visible: true,
              locked: false,
              solo: false,
              opacity: 1,
              blendMode: 'normal',
              parentId: null,
              colorTag: '#89A2CE',
              imageSrc: ch.cutoutUrl || undefined,
              width: 160,
              height: 220,
              transform: { x: 480, y: 270, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
              effects: [],
              keyframes: {},
            };
        scene = { ...scene, layers: [charLayer, ...scene.layers] };
        selectedLayerOverride = newId;
        activeFallbackLayerId = newId;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'RE_REMOVE_BACKGROUND': {
        let removedCount = 0;
        const nextLayers = scene.layers.map((l) => {
          const isBg =
            (p.layerId && l.id === p.layerId) ||
            l.id === 'layer-bg-city' ||
            l.id === 'layer-ground-grid' ||
            /background|backdrop|bg|env|sky/i.test(l.name);
          if (isBg && l.visible) {
            removedCount++;
            return { ...l, visible: false };
          }
          return l;
        });
        if (removedCount === 0) {
          skip(cmdType, 'no visible background layer found to hide');
          break;
        }
        scene = { ...scene, layers: nextLayers };
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      case 'RE_APPLY_EXTRACTED_MOTION': {
        const chars: any[] = ctx.reJob?.result?.characters || [];
        const reLayers: any[] = ctx.reJob?.result?.editableScene?.layers || [];
        const idx = num(p.characterIndex) ? Math.max(0, Math.round(p.characterIndex) - 1) : 0;
        const ch = (p.characterId && chars.find((c) => c.id === p.characterId)) || chars[idx];
        const tpl = ch ? reLayers.find((l) => l.id === `re-layer-${ch.id}`) : undefined;
        if (!ch || !tpl) {
          skip(cmdType, 'no reconstructed character motion found');
          break;
        }
        const speed = num(p.speedMultiplier) ? Math.max(0.25, Math.min(3, p.speedMultiplier)) : 1;
        withLayer(cmdType, p.targetLayerId || p.layerId, (l) => {
          const scaledKfs: Layer['keyframes'] = {};
          for (const prop of Object.keys(tpl.keyframes || {})) {
            const list = (tpl.keyframes[prop] || []).map((k: any, kIdx: number) => ({
              ...k,
              id: uid(`kf-retarg-${prop}-${kIdx}`),
              frame: Math.max(0, Math.round(k.frame / speed)),
              isEstimated: true,
              confidence: ch.confidence,
            }));
            if (p.loopMotion && list.length >= 2) {
              const lastFrame = Math.max(list[list.length - 1].frame + 6, workingProject.totalFrames);
              list.push({ ...list[0], id: uid(`kf-loop-${prop}`), frame: lastFrame });
            }
            if (list.length > 0) scaledKfs[prop] = list;
          }
          return {
            ...l,
            keyframes: { ...l.keyframes, ...scaledKfs },
            rig: l.rig && tpl.rig ? { ...l.rig, activePose: tpl.rig.activePose, bones: l.rig.bones } : l.rig,
          };
        });
        break;
      }

      case 'RE_ANALYZE_LIMB_MOTION': {
        const chars: any[] = ctx.reJob?.result?.characters || [];
        const idx = num(p.characterIndex) ? Math.max(0, Math.round(p.characterIndex) - 1) : 0;
        const ch = (p.characterId && chars.find((c) => c.id === p.characterId)) || chars[idx];
        const tp = ch?.tracking?.[0];
        if (!ch || !tp?.pose) {
          skip(cmdType, 'no extracted pose data available');
          break;
        }
        withLayer(cmdType, p.targetLayerId || p.layerId, (l) => {
          if (!l.rig) return l;
          const group = String(p.limbGroup || 'arms');
          const nextBones = l.rig.bones.map((b) => {
            const bn = b.name.toLowerCase();
            if ((group === 'arms' || group === 'full_body') && bn.includes('arm')) {
              return { ...b, currentAngle: bn.includes('left') ? tp.pose.leftArmAngle : tp.pose.rightArmAngle };
            }
            if ((group === 'legs' || group === 'full_body') && bn.includes('leg')) {
              return { ...b, currentAngle: bn.includes('left') ? tp.pose.leftLegAngle : tp.pose.rightLegAngle };
            }
            if ((group === 'head' || group === 'full_body') && bn.includes('head')) {
              return { ...b, currentAngle: tp.pose.headAngle };
            }
            return b;
          });
          return {
            ...l,
            rig: { ...l.rig, activePose: `Extracted (${group})`, bones: nextBones },
          };
        });
        break;
      }

      case 'RE_CREATE_REFERENCE_ANIMATION': {
        const chars: any[] = ctx.reJob?.result?.characters || [];
        const reLayers: any[] = ctx.reJob?.result?.editableScene?.layers || [];
        const idx = num(p.characterIndex) ? Math.max(0, Math.round(p.characterIndex) - 1) : 0;
        const ch = (p.characterId && chars.find((c) => c.id === p.characterId)) || chars[idx];
        const tpl = ch ? reLayers.find((l) => l.id === `re-layer-${ch.id}`) : undefined;
        if (!ch || !tpl) {
          skip(cmdType, 'no extracted reference character pattern available');
          break;
        }
        const speed = num(p.speedMultiplier) ? Math.max(0.25, Math.min(3, p.speedMultiplier)) : 1;
        const newId = uid('re-new-hero');
        const nextKfs: Layer['keyframes'] = {};
        for (const prop of Object.keys(tpl.keyframes || {})) {
          const list = (tpl.keyframes[prop] || []).map((k: any, kIdx: number) => ({
            ...k,
            id: uid(`kf-new-${prop}-${kIdx}`),
            frame: Math.max(0, Math.round(k.frame / speed)),
            isEstimated: true,
          }));
          if (list.length > 0) nextKfs[prop] = list;
        }
        const newCharLayer: Layer = {
          ...JSON.parse(JSON.stringify(tpl)),
          id: newId,
          name: String(p.newCharacterName || `${ch.name} New`),
          imageSrc: undefined, // fresh studio character rig inheriting extracted motion pattern
          keyframes: nextKfs,
        };
        if (p.loopMotion) workingProject.loop = true;
        scene = { ...scene, layers: [newCharLayer, ...scene.layers] };
        selectedLayerOverride = newId;
        activeFallbackLayerId = newId;
        applied++;
        appliedTools.push(cmdType);
        break;
      }

      default:
        skip(cmdType, 'unknown command');
    }
  }

  const scenes = workingProject.scenes.map((s, i) => (i === sceneIdx ? scene : s));
  return {
    project: applied ? { ...workingProject, scenes } : project,
    applied,
    appliedTools: Array.from(new Set(appliedTools)),
    nextSelectedLayerId: selectedLayerOverride,
    undoCount: undoCount || undefined,
    redoCount: redoCount || undefined,
    skipped,
  };
}

/** One-line human summary of skipped commands for the panels. */
export function describeSkipped(skipped: AiApplyResult['skipped']): string {
  if (!skipped.length) return '';
  const reasons = Array.from(new Set(skipped.map((s) => `${s.type}: ${s.reason}`)));
  return `${skipped.length} command(s) not applied (${reasons.slice(0, 3).join('; ')}${reasons.length > 3 ? '; …' : ''})`;
}
