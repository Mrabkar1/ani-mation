import { AudioTrack, Keyframe, Scene, Shot } from '../types/animation';

export interface ActiveShotState {
  shot: Shot | null;
  shotIndex: number;
  shotStartFrame: number;
  shotEndFrame: number;
  framesRemainingInShot: number;
  framesElapsedInShot: number;
  transitionType: 'cut' | 'whip-pan' | 'dissolve' | 'match-cut' | 'fade-to-black';
  transitionOpacity: number; // 0..1 intensity of boundary transition effect
}

/**
 * Reorders a scene up or down in the scenes array without mutating input.
 */
export function reorderScenesList(
  scenes: Scene[],
  sceneId: string,
  direction: 'up' | 'down'
): Scene[] {
  const idx = scenes.findIndex((s) => s.id === sceneId);
  if (idx === -1) return scenes;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= scenes.length) return scenes;
  const copy = [...scenes];
  const [moved] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, moved);
  return copy;
}

/**
 * Splits whichever shot covers `frame` (strictly inside its bounds) into two shots.
 */
export function splitShotsAtFrame(shots: Shot[], frame: number): Shot[] {
  if (!shots || shots.length === 0) return shots;
  let cursor = 0;
  const next: Shot[] = [];
  let didSplit = false;

  for (const sh of shots) {
    const dur = Math.max(1, sh.duration);
    const start = cursor;
    const end = cursor + dur;
    cursor = end;

    if (!didSplit && frame > start + 1 && frame < end - 1) {
      didSplit = true;
      const firstDur = frame - start;
      const secondDur = end - frame;
      const stamp = Date.now();
      next.push({
        ...sh,
        duration: firstDur,
        title: sh.title.includes('(Part') ? sh.title : `${sh.title} (Part A)`,
      });
      next.push({
        ...JSON.parse(JSON.stringify(sh)),
        id: `${sh.id}-split-${stamp}`,
        title: `${sh.title.replace(/\s*\(Part [AB]\)$/i, '')} (Part B)`,
        duration: secondDur,
      });
    } else {
      next.push(sh);
    }
  }

  return next.map((sh, idx) => ({ ...sh, shotNumber: idx + 1 }));
}

function trimKeyframesRange(
  keyframes: Keyframe[] | undefined,
  startFrame: number,
  endFrame: number
): Keyframe[] | undefined {
  if (!keyframes) return undefined;
  const cutLen = endFrame - startFrame;
  const updated: Keyframe[] = [];
  for (const kf of keyframes) {
    if (kf.frame < startFrame) {
      updated.push(kf);
    } else if (kf.frame >= endFrame) {
      updated.push({ ...kf, frame: kf.frame - cutLen });
    }
  }
  return updated.sort((a, b) => a.frame - b.frame);
}

/**
 * Ripple-deletes frames inside [startFrame, endFrame) from a scene's layers, keyframes, shots, and audio tracks.
 */
export function cutSceneFrameRange(
  scene: Scene,
  totalFrames: number,
  rawStart: number,
  rawEnd: number
): { scene: Scene; totalFrames: number; cutFrames: number } {
  const startFrame = Math.max(0, Math.min(totalFrames - 1, Math.round(rawStart)));
  const endFrame = Math.max(startFrame + 1, Math.min(totalFrames, Math.round(rawEnd)));
  const cutLen = endFrame - startFrame;
  if (cutLen <= 0 || totalFrames - cutLen < 24) {
    return { scene, totalFrames, cutFrames: 0 };
  }

  const nextLayers = scene.layers.map((layer) => {
    const nextKfs: Record<string, Keyframe[] | undefined> = {};
    for (const [prop, list] of Object.entries(layer.keyframes)) {
      nextKfs[prop] = trimKeyframesRange(list, startFrame, endFrame);
    }
    const nextLipSync = layer.rig?.lipSyncTrack
      ? layer.rig.lipSyncTrack
          .filter((k) => k.frame < startFrame || k.frame >= endFrame)
          .map((k) => (k.frame >= endFrame ? { ...k, frame: k.frame - cutLen } : k))
      : undefined;

    return {
      ...layer,
      keyframes: nextKfs,
      rig: layer.rig
        ? {
            ...layer.rig,
            ...(nextLipSync ? { lipSyncTrack: nextLipSync } : {}),
          }
        : undefined,
    };
  });

  // Trim or remove overlapping shots
  let cursor = 0;
  const nextShots: Shot[] = [];
  for (const sh of scene.shots) {
    const shStart = cursor;
    const shEnd = cursor + Math.max(1, sh.duration);
    cursor = shEnd;

    const overlapStart = Math.max(shStart, startFrame);
    const overlapEnd = Math.min(shEnd, endFrame);
    const overlap = Math.max(0, overlapEnd - overlapStart);
    const remainingDur = shEnd - shStart - overlap;
    if (remainingDur >= 4) {
      nextShots.push({ ...sh, duration: remainingDur });
    }
  }
  const safeShots =
    nextShots.length > 0
      ? nextShots.map((sh, i) => ({ ...sh, shotNumber: i + 1 }))
      : scene.shots.slice(0, 1).map((sh) => ({
          ...sh,
          shotNumber: 1,
          duration: Math.max(24, totalFrames - cutLen),
        }));

  // Trim audio tracks to match removed range
  const nextAudioTracks: AudioTrack[] = scene.audioTracks.map((tr) => {
    const nextLen = Math.max(24, tr.durationFrames - cutLen);
    const nextWaves =
      tr.waveforms.length > cutLen
        ? [
            ...tr.waveforms.slice(0, startFrame),
            ...tr.waveforms.slice(Math.min(tr.waveforms.length, endFrame)),
          ]
        : tr.waveforms.slice(0, nextLen);
    return {
      ...tr,
      durationFrames: nextLen,
      waveforms: nextWaves,
    };
  });

  const nextTotalFrames = Math.max(24, totalFrames - cutLen);
  return {
    scene: {
      ...scene,
      layers: nextLayers,
      shots: safeShots,
      audioTracks: nextAudioTracks,
    },
    totalFrames: nextTotalFrames,
    cutFrames: cutLen,
  };
}

/**
 * Resolves the active shot and boundary transition strength at `frame`.
 */
export function evaluateActiveShotAndTransition(
  shots: Shot[] | undefined,
  frame: number,
  transitionWindow = 10
): ActiveShotState {
  if (!shots || shots.length === 0) {
    return {
      shot: null,
      shotIndex: -1,
      shotStartFrame: 0,
      shotEndFrame: 0,
      framesRemainingInShot: 0,
      framesElapsedInShot: 0,
      transitionType: 'cut',
      transitionOpacity: 0,
    };
  }

  let cursor = 0;
  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i];
    const start = cursor;
    const end = cursor + Math.max(1, sh.duration);
    cursor = end;
    if (frame <= end || i === shots.length - 1) {
      const elapsed = Math.max(0, frame - start);
      const remaining = Math.max(0, end - frame);
      const tType = sh.decoupageNotes?.transition || 'cut';

      let transitionOpacity = 0;
      if (tType !== 'cut' && sh.duration >= transitionWindow * 2) {
        if (i > 0 && elapsed < transitionWindow) {
          transitionOpacity = 1 - elapsed / transitionWindow;
        } else if (i < shots.length - 1 && remaining < transitionWindow) {
          transitionOpacity = 1 - remaining / transitionWindow;
        }
      }

      return {
        shot: sh,
        shotIndex: i,
        shotStartFrame: start,
        shotEndFrame: end,
        framesRemainingInShot: remaining,
        framesElapsedInShot: elapsed,
        transitionType: tType,
        transitionOpacity: Math.max(0, Math.min(1, Number(transitionOpacity.toFixed(3)))),
      };
    }
  }

  return {
    shot: shots[0],
    shotIndex: 0,
    shotStartFrame: 0,
    shotEndFrame: shots[0].duration,
    framesRemainingInShot: shots[0].duration,
    framesElapsedInShot: 0,
    transitionType: 'cut',
    transitionOpacity: 0,
  };
}

/**
 * Downsamples waveform peak arrays so multi-minute timelines stay lightweight in DOM/SVG.
 */
export function downsampleWaveform(
  peaks: number[],
  totalFrames: number,
  maxBars = 220
): { frame: number; peak: number }[] {
  const usableCount = Math.min(peaks.length, Math.max(1, totalFrames));
  if (usableCount === 0) return [];
  if (usableCount <= maxBars) {
    return peaks.slice(0, usableCount).map((peak, frame) => ({ frame, peak }));
  }

  const bucketSize = usableCount / maxBars;
  const result: { frame: number; peak: number }[] = [];
  for (let i = 0; i < maxBars; i++) {
    const start = Math.floor(i * bucketSize);
    const end = Math.min(usableCount, Math.ceil((i + 1) * bucketSize));
    let maxPeak = 0;
    for (let j = start; j < end; j++) {
      if (peaks[j] > maxPeak) maxPeak = peaks[j];
    }
    result.push({ frame: start, peak: maxPeak });
  }
  return result;
}
