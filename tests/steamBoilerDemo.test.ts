import { describe, expect, it } from 'bun:test';
import { SAMPLE_ANIMATIONS } from '../src/data/sampleAnimations';
import { getGlobalLayerTransform } from '../src/engine/animationEngine';
import {
  cutSceneFrameRange,
  downsampleWaveform,
  evaluateActiveShotAndTransition,
  reorderScenesList,
  splitShotsAtFrame,
} from '../src/engine/timelineEditor';
import { TRANSLATIONS } from '../src/i18n/translations';

describe('Steam Boiler Cartoon – Demo & Timeline Editing Engine', () => {
  it('registers Steam Boiler Cartoon – Demo with exact 03:00 (4320f @ 24fps) and Animation Test Project category', () => {
    const preset = SAMPLE_ANIMATIONS.find((s) => s.id === 'sample-steam-boiler-demo');
    expect(preset).toBeDefined();
    expect(preset!.durationFrames).toBe(4320);
    expect(preset!.fps).toBe(24);
    expect(preset!.durationFrames / preset!.fps).toBe(180);
    expect(TRANSLATIONS.en[preset!.titleKey]).toBe('Steam Boiler Cartoon – Demo');
    expect(TRANSLATIONS.en[preset!.categoryKey]).toBe('Animation Test Project');

    const scenes = preset!.buildScenes!();
    expect(scenes.length).toBe(3);

    const master = scenes[0];
    expect(master.shots.length).toBe(6);
    const totalShotFrames = master.shots.reduce((sum, s) => sum + s.duration, 0);
    expect(totalShotFrames).toBe(4320);
    expect(master.audioTracks.length).toBe(2);
    expect(master.audioTracks[0].durationFrames).toBe(4320);
    expect(master.audioTracks[0].waveforms.length).toBe(4320);

    const stoker = master.layers.find((l) => l.type === 'character');
    expect(stoker?.rig?.lipSyncTrack?.length).toBeGreaterThan(50);
  });

  it('evaluates all 4320 frames cleanly without NaN and quickly', () => {
    const preset = SAMPLE_ANIMATIONS.find((s) => s.id === 'sample-steam-boiler-demo')!;
    const master = preset.buildScene();
    const t0 = performance.now();
    for (let f = 0; f <= 4320; f += 12) {
      for (const layer of master.layers) {
        const tr = getGlobalLayerTransform(layer, master.layers, f);
        expect(Number.isFinite(tr.x)).toBe(true);
        expect(Number.isFinite(tr.y)).toBe(true);
        expect(Number.isFinite(tr.rotation)).toBe(true);
        expect(Number.isFinite(tr.opacity)).toBe(true);
      }
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(250);
  });

  it('supports reordering scenes, splitting shots, ripple-cutting work area, transitions, and waveform downsampling', () => {
    const preset = SAMPLE_ANIMATIONS.find((s) => s.id === 'sample-steam-boiler-demo')!;
    const scenes = preset.buildScenes!();

    // Reorder scenes
    const reordered = reorderScenesList(scenes, scenes[0].id, 'down');
    expect(reordered[0].id).toBe(scenes[1].id);
    expect(reordered[1].id).toBe(scenes[0].id);

    // Split shot #1 (0..720) at frame 360
    const master = scenes[0];
    const split = splitShotsAtFrame(master.shots, 360);
    expect(split.length).toBe(7);
    expect(split[0].duration).toBe(360);
    expect(split[1].duration).toBe(360);
    expect(split[1].shotNumber).toBe(2);

    // Ripple-cut frames 720..1440 (720 frames / 30s)
    const cut = cutSceneFrameRange(master, 4320, 720, 1440);
    expect(cut.cutFrames).toBe(720);
    expect(cut.totalFrames).toBe(3600);
    expect(cut.scene.audioTracks[0].durationFrames).toBe(3600);
    expect(cut.scene.audioTracks[0].waveforms.length).toBe(3600);

    // Transition evaluation near shot 2 start (frame 722)
    const trState = evaluateActiveShotAndTransition(master.shots, 722, 12);
    expect(trState.shotIndex).toBe(1);
    expect(trState.transitionType).toBe('dissolve');
    expect(trState.transitionOpacity).toBeGreaterThan(0.5);

    // Downsampled audio waveform fits compact DOM budget
    const bars = downsampleWaveform(master.audioTracks[0].waveforms, 4320, 220);
    expect(bars.length).toBe(220);
  });

  it('registers copyright-free CC BY 3.0 Caminandes 3: Llamigos sample with real video/audio files and full editing support', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const preset = SAMPLE_ANIMATIONS.find((s) => s.id === 'sample-caminandes3-open');
    expect(preset).toBeDefined();
    expect(preset!.durationFrames).toBe(3600);
    expect(preset!.fps).toBe(24);
    expect(preset!.licenseLabel).toContain('CC BY 3.0');
    expect(TRANSLATIONS.en[preset!.titleKey]).toContain('Caminandes 3');
    expect(TRANSLATIONS.fa[preset!.titleKey]).toContain('CC BY 3.0');

    const scenes = preset!.buildScenes!();
    expect(scenes.length).toBe(3);

    const master = scenes[0];
    expect(master.shots.length).toBe(5);
    expect(master.shots.reduce((sum, s) => sum + s.duration, 0)).toBe(3600);

    const videoLayer = master.layers.find((l) => l.type === 'video');
    expect(videoLayer?.videoSrc).toBe('/samples/caminandes3_llamigos.mp4');
    const mp4Path = path.resolve(process.cwd(), 'public', 'samples', 'caminandes3_llamigos.mp4');
    expect(fs.existsSync(mp4Path)).toBe(true);
    expect(fs.statSync(mp4Path).size).toBeGreaterThan(1_000_000);

    const audioTrack = master.audioTracks[0];
    expect(audioTrack.audioSrc).toBe('/samples/caminandes3_llamigos.mp3');
    expect(audioTrack.waveforms.length).toBe(3600);
    const mp3Path = path.resolve(process.cwd(), 'public', 'samples', 'caminandes3_llamigos.mp3');
    expect(fs.existsSync(mp3Path)).toBe(true);
    expect(fs.statSync(mp3Path).size).toBeGreaterThan(100_000);

    const cut = cutSceneFrameRange(master, 3600, 732, 1358);
    expect(cut.cutFrames).toBe(626);
    expect(cut.totalFrames).toBe(2974);
    expect(cut.scene.audioTracks[0].waveforms.length).toBe(2974);
  });
});
