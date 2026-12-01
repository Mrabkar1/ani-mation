import { describe, expect, test } from 'bun:test';
import { INITIAL_PROJECT } from '../src/data/initialProject';
import { applyAiCommands, describeSkipped } from '../src/engine/aiCommands';
import { applyPresetToLayer, MOTION_PRESETS, presetTracks } from '../src/engine/motionPresets';
import { Project } from '../src/types/animation';

const project: Project = JSON.parse(JSON.stringify(INITIAL_PROJECT));
const scene = () => project.scenes.find((s) => s.id === project.activeSceneId)!;
const layer = scene().layers.find((l) => !l.locked)!;
const ctx = { fallbackLayerId: layer.id, currentFrame: 10, defaults: { fill: '#123456' } };
const active = (p: Project) => p.scenes.find((s) => s.id === p.activeSceneId)!;

describe('applyAiCommands', () => {
  test('ADD_KEYFRAME targets the fallback layer and replaces a key on the same frame', () => {
    const r = applyAiCommands(project, [
      { type: 'ADD_KEYFRAME', payload: { property: 'x', frame: 5, value: 100 } },
      { type: 'ADD_KEYFRAME', payload: { property: 'x', frame: 5, value: 200 } },
    ], ctx);
    expect(r.applied).toBe(2);
    const keys = active(r.project).layers.find((l) => l.id === layer.id)!.keyframes.x!.filter((k) => k.frame === 5);
    expect(keys.map((k) => k.value)).toEqual([200]);
  });

  test('MOVE_LAYER adds start/end keys relative to the animated position', () => {
    const r = applyAiCommands(project, [{ type: 'MOVE_LAYER', payload: { deltaX: 50, startFrame: 300, durationFrames: 10 } }], ctx);
    const l = active(r.project).layers.find((x) => x.id === layer.id)!;
    const xs = l.keyframes.x!.filter((k) => k.frame >= 300);
    expect(xs.map((k) => k.frame)).toEqual([300, 310]);
    expect(xs[1].value - xs[0].value).toBe(50);
  });

  test('SET_TRANSFORM, CREATE_LAYER, APPLY_PRESET, ADD_STORYBOARD_SHOT are applied (no silent drops)', () => {
    const before = active(project);
    const r = applyAiCommands(project, [
      { type: 'SET_TRANSFORM', payload: { frame: 20, rotation: 15, opacity: 0.5 } },
      { type: 'CREATE_LAYER', payload: { name: 'Sun', type: 'shape', properties: { x: 1, y: 2, shapeSubtype: 'circle' } } },
      { type: 'APPLY_PRESET', payload: { presetName: 'smoothFade', startFrame: 0 } },
      { type: 'ADD_STORYBOARD_SHOT', payload: { title: 'Hop', action: 'Hero hops', duration: 24 } },
    ], ctx);
    expect(r.applied).toBe(4);
    expect(r.skipped).toEqual([]);
    const s = active(r.project);
    expect(s.layers.length).toBe(before.layers.length + 1);
    expect(s.layers[0].name).toBe('Sun');
    expect(s.layers[0].fill).toBe('#123456');
    expect(s.shots.length).toBe(before.shots.length + 1);
    expect(s.shots[s.shots.length - 1].shotNumber).toBe(before.shots.length + 1);
  });

  test('unsupported or invalid commands are reported, project untouched', () => {
    const r = applyAiCommands(project, [
      { type: 'SET_CAMERA_KEYFRAME', payload: { frame: 0, zoom: 2 } },
      { type: 'ADD_KEYFRAME', payload: { layerId: 'nope', property: 'x', frame: 0, value: 1 } },
      { type: 'ADD_KEYFRAME', payload: { property: 'colour', value: 1 } },
      { type: 'APPLY_PRESET', payload: { presetName: 'staggerPop' } },
      { type: 'DELETE_EVERYTHING', payload: {} },
    ], ctx);
    expect(r.applied).toBe(0);
    expect(r.project).toBe(project);
    expect(r.skipped.length).toBe(5);
    expect(describeSkipped(r.skipped)).toContain('5 command(s) not applied');
  });

  test('locked layers are not modified', () => {
    const locked: Project = JSON.parse(JSON.stringify(project));
    active(locked).layers[0].locked = true;
    const id = active(locked).layers[0].id;
    const r = applyAiCommands(locked, [{ type: 'ADD_KEYFRAME', payload: { layerId: id, property: 'x', frame: 0, value: 1 } }], ctx);
    expect(r.applied).toBe(0);
    expect(r.skipped[0].reason).toContain('locked');
  });
});

describe('motion presets', () => {
  test('every preset in the panel produces keyframes', () => {
    for (const name of MOTION_PRESETS) {
      const tracks = presetTracks(name, layer, 0);
      expect(tracks).not.toBeNull();
      expect(Object.values(tracks!).every((t) => t.length >= 2)).toBe(true);
    }
    expect(presetTracks('unknown', layer, 0)).toBeNull();
  });

  test('presets keep keyframes outside their frame range', () => {
    const withKey = { ...layer, keyframes: { ...layer.keyframes, scaleX: [{ id: 'k', frame: 500, value: 3, interpolation: 'linear' as const }] } };
    const out = applyPresetToLayer(withKey, 'bounceIn', 0)!;
    expect(out.keyframes.scaleX!.some((k) => k.id === 'k')).toBe(true);
    expect(out.keyframes.scaleX!.length).toBe(5);
  });
});
