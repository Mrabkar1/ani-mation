import { Layer, Scene } from '../types/animation';
import { getGlobalLayerTransform, evaluateLayerVelocity } from './animationEngine';
import { evaluateActiveShotAndTransition } from './timelineEditor';

export async function preloadSceneVideos(scene: Scene): Promise<Map<string, HTMLVideoElement>> {
  const cache = new Map<string, HTMLVideoElement>();
  const urls = Array.from(
    new Set(
      (scene.layers || [])
        .map((l) => l.videoSrc)
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    )
  );
  if (urls.length === 0) return cache;
  await Promise.all(
    urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const vid = document.createElement('video');
          vid.muted = true;
          vid.playsInline = true;
          vid.preload = 'auto';
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = setTimeout(finish, 4000);
          vid.onloadeddata = () => {
            clearTimeout(timer);
            cache.set(url, vid);
            finish();
          };
          vid.onerror = () => {
            clearTimeout(timer);
            finish();
          };
          vid.src = url;
        })
    )
  );
  return cache;
}

export async function preloadSceneImages(scene: Scene): Promise<Map<string, HTMLImageElement>> {
  const cache = new Map<string, HTMLImageElement>();
  const urls = Array.from(
    new Set(
      (scene.layers || [])
        .map((l) => l.imageSrc)
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    )
  );
  if (urls.length === 0) return cache;

  await Promise.all(
    urls.map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          if (!url.startsWith('data:') && !url.startsWith('blob:')) {
            img.crossOrigin = 'anonymous';
          }
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const timer = setTimeout(finish, 4000);
          img.onload = () => {
            clearTimeout(timer);
            cache.set(url, img);
            finish();
          };
          img.onerror = () => {
            clearTimeout(timer);
            finish();
          };
          img.src = url;
        })
    )
  );
  return cache;
}

function getActivePhoneme(layer: Layer, frame: number): 'Rest' | 'A' | 'E' | 'O' | 'M' {
  let active = layer.rig?.currentPhoneme || 'Rest';
  if (layer.rig?.lipSyncTrack && layer.rig.lipSyncTrack.length > 0) {
    const sorted = [...layer.rig.lipSyncTrack].sort((a, b) => a.frame - b.frame);
    const match = [...sorted].reverse().find((k) => k.frame <= frame);
    if (match) active = match.phoneme;
  }
  return active;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawContainedImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxW: number,
  boxH: number,
  anchorX: number,
  anchorY: number,
  borderRadius = 0
) {
  const ax = anchorX * boxW;
  const ay = anchorY * boxH;
  ctx.save();
  ctx.translate(-ax, -ay);
  if (borderRadius > 0) {
    drawRoundedRect(ctx, 0, 0, boxW, boxH, borderRadius);
    ctx.clip();
  }
  const iw = img.naturalWidth || boxW;
  const ih = img.naturalHeight || boxH;
  const ratio = Math.min(boxW / iw, boxH / ih);
  const dw = iw * ratio;
  const dh = ih * ratio;
  const dx = (boxW - dw) / 2;
  const dy = (boxH - dh) / 2;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function drawLayerGraphic(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  frame: number,
  imageCache?: Map<string, HTMLImageElement>,
  videoCache?: Map<string, HTMLVideoElement>
) {
  switch (layer.type) {
    case 'text': {
      const fontSize = layer.fontSize || 36;
      const weight = layer.fontWeight || '700';
      const family = layer.fontFamily || 'sans-serif';
      ctx.font = `${weight} ${fontSize}px ${family}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = layer.text || 'ANIMATION';
      if (layer.strokeWidth && layer.stroke) {
        ctx.lineWidth = layer.strokeWidth;
        ctx.strokeStyle = layer.stroke;
        ctx.strokeText(text, 0, 0);
      }
      ctx.fillStyle = layer.fill || '#ffffff';
      ctx.fillText(text, 0, 0);
      break;
    }

    case 'shape': {
      const w = layer.width || 120;
      const h = layer.height || 120;
      const fill = layer.fill;
      const stroke = layer.stroke;
      const sw = layer.strokeWidth || 0;

      if (layer.shapeSubtype === 'circle') {
        ctx.beginPath();
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
        if (fill && fill !== 'transparent') {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (sw > 0 && stroke) {
          ctx.lineWidth = sw;
          ctx.strokeStyle = stroke;
          ctx.stroke();
        }
      } else if (layer.shapeSubtype === 'star') {
        const pts = [
          [50, 5], [63, 36], [96, 38], [70, 60], [79, 93],
          [50, 74], [21, 93], [30, 60], [4, 38], [37, 36],
        ];
        ctx.beginPath();
        pts.forEach(([px, py], i) => {
          const sx = ((px - 50) / 100) * w;
          const sy = ((py - 50) / 100) * h;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        if (fill && fill !== 'transparent') {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (sw > 0 && stroke) {
          ctx.lineWidth = sw;
          ctx.strokeStyle = stroke;
          ctx.stroke();
        }
      } else if (layer.shapeSubtype === 'polygon') {
        const pts = [
          [50, 5], [95, 90], [5, 90],
        ];
        ctx.beginPath();
        pts.forEach(([px, py], i) => {
          const sx = ((px - 50) / 100) * w;
          const sy = ((py - 50) / 100) * h;
          if (i === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        if (fill && fill !== 'transparent') {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (sw > 0 && stroke) {
          ctx.lineWidth = sw;
          ctx.strokeStyle = stroke;
          ctx.stroke();
        }
      } else {
        drawRoundedRect(ctx, -w / 2, -h / 2, w, h, layer.borderRadius || 6);
        if (fill && fill !== 'transparent') {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (sw > 0 && stroke) {
          ctx.lineWidth = sw;
          ctx.strokeStyle = stroke;
          ctx.stroke();
        }
      }
      break;
    }

    case 'raster': {
      const img = layer.imageSrc ? imageCache?.get(layer.imageSrc) : undefined;
      if (img && img.complete && img.naturalWidth > 0) {
        drawContainedImage(
          ctx,
          img,
          layer.width || 320,
          layer.height || 180,
          layer.transform.anchorX ?? 0.5,
          layer.transform.anchorY ?? 0.5,
          layer.borderRadius || 0
        );
      }
      break;
    }

    case 'character': {
      const cachedImg = layer.imageSrc ? imageCache?.get(layer.imageSrc) : undefined;
      if (cachedImg && cachedImg.complete && cachedImg.naturalWidth > 0) {
        drawContainedImage(
          ctx,
          cachedImg,
          layer.width || 160,
          layer.height || 220,
          layer.transform.anchorX ?? 0.5,
          layer.transform.anchorY ?? 0.5,
          layer.borderRadius || 10
        );
        break;
      }

      const cw = 160;
      const ch = 256;
      const ax = (layer.transform.anchorX ?? 0.5) * cw;
      const ay = (layer.transform.anchorY ?? 0.8) * ch;
      ctx.save();
      ctx.translate(-ax, -ay);

      drawRoundedRect(ctx, 56, 8, 48, 56, 14);
      ctx.fillStyle = '#27272a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#8b5cf6';
      ctx.stroke();

      drawRoundedRect(ctx, 62, 22, 36, 14, 3);
      ctx.fillStyle = '#22d3ee';
      ctx.fill();

      const phoneme = getActivePhoneme(layer, frame);
      ctx.fillStyle = phoneme === 'Rest' ? '#71717a' : '#67e8f9';
      if (phoneme === 'A') {
        drawRoundedRect(ctx, 70, 44, 20, 10, 5);
        ctx.fill();
      } else if (phoneme === 'O') {
        ctx.beginPath();
        ctx.arc(80, 48, 6, 0, Math.PI * 2);
        ctx.fill();
      } else if (phoneme === 'E') {
        drawRoundedRect(ctx, 68, 46, 24, 5, 2.5);
        ctx.fill();
      } else if (phoneme === 'M') {
        drawRoundedRect(ctx, 72, 47, 16, 2.5, 1);
        ctx.fill();
      } else {
        drawRoundedRect(ctx, 73, 47, 14, 2, 1);
        ctx.fill();
      }

      drawRoundedRect(ctx, 40, 64, 80, 96, 12);
      ctx.fillStyle = '#18181b';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#3f3f46';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(80, 92, 12, 0, Math.PI * 2);
      ctx.fillStyle = '#7c3aed';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#c4b5fd';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(80, 92, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      drawRoundedRect(ctx, 48, 148, 64, 4, 2);
      ctx.fillStyle = 'rgba(236, 72, 153, 0.65)';
      ctx.fill();

      drawRoundedRect(ctx, 32, 160, 24, 80, 12);
      ctx.fillStyle = '#27272a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#3f3f46';
      ctx.stroke();

      drawRoundedRect(ctx, 104, 160, 24, 80, 12);
      ctx.fillStyle = '#27272a';
      ctx.fill();
      ctx.stroke();

      ctx.restore();
      break;
    }

    case 'vector': {
      if (layer.id === 'layer-ground-grid') {
        ctx.save();
        ctx.translate(-480, -100);
        for (let i = 0; i < 19; i++) {
          ctx.beginPath();
          ctx.moveTo(480, 10);
          ctx.lineTo(i * 54, 200);
          ctx.strokeStyle = 'rgba(139, 92, 246, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        [20, 35, 55, 80, 115, 155, 195].forEach((y, idx) => {
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(960, y);
          ctx.strokeStyle = `rgba(99, 102, 241, ${0.15 + idx * 0.1})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        });
        ctx.restore();
      } else if (layer.id === 'layer-bg-city') {
        ctx.save();
        ctx.translate(-600, -130);
        const path = new Path2D(
          'M0,260 L0,180 L40,180 L40,120 L80,120 L80,210 L140,210 L140,80 L200,80 L200,240 L280,240 L280,140 L340,140 L340,50 L400,50 L400,220 L480,220 L480,110 L560,110 L560,240 L640,240 L640,90 L700,90 L700,40 L740,40 L740,200 L820,200 L820,130 L900,130 L900,250 L980,250 L980,70 L1060,70 L1060,190 L1120,190 L1120,100 L1200,100 L1200,260 Z'
        );
        ctx.fillStyle = '#181926';
        ctx.fill(path);
        ctx.restore();
      } else if (layer.vectorShapes && layer.vectorShapes.length > 0) {
        const vw = layer.width || 960;
        const vh = layer.height || 540;
        const ax = (layer.transform.anchorX ?? 0.5) * vw;
        const ay = (layer.transform.anchorY ?? 0.5) * vh;
        ctx.save();
        ctx.translate(-ax, -ay);
        if (layer.gradientStops) {
          const grad = ctx.createLinearGradient(0, 0, 0, vh);
          grad.addColorStop(0, layer.gradientStops[0]);
          grad.addColorStop(1, layer.gradientStops[1]);
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, vw, vh);
        }
        layer.vectorShapes.forEach((shape) => {
          ctx.save();
          ctx.globalAlpha *= shape.opacity ?? 1;
          const p2d = new Path2D(shape.d);
          if (shape.fill && shape.fill !== 'none' && shape.fill !== 'transparent') {
            ctx.fillStyle = shape.fill;
            ctx.fill(p2d);
          }
          if (shape.stroke && shape.stroke !== 'none' && (shape.strokeWidth ?? 0) > 0) {
            ctx.strokeStyle = shape.stroke;
            ctx.lineWidth = shape.strokeWidth || 2;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke(p2d);
          }
          ctx.restore();
        });
        ctx.restore();
      }
      break;
    }

    case 'video': {
      const vid = layer.videoSrc ? videoCache?.get(layer.videoSrc) : undefined;
      if (vid && vid.readyState >= 2) {
        const boxW = layer.width || 640;
        const boxH = layer.height || 360;
        const ax = (layer.transform.anchorX ?? 0.5) * boxW;
        const ay = (layer.transform.anchorY ?? 0.5) * boxH;
        ctx.save();
        ctx.translate(-ax, -ay);
        ctx.drawImage(vid, 0, 0, boxW, boxH);
        ctx.restore();
      }
      break;
    }

    default:
      break;
  }
}

export function drawSceneFrameToCanvas(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  frame: number,
  outWidth: number,
  outHeight: number,
  stageWidth = 960,
  stageHeight = 540,
  options?: {
    motionBlurEnabled?: boolean;
    imageCache?: Map<string, HTMLImageElement>;
    videoCache?: Map<string, HTMLVideoElement>;
    fps?: number;
  }
) {
  ctx.save();
  ctx.fillStyle = '#0d0e14';
  ctx.fillRect(0, 0, outWidth, outHeight);

  const scale = Math.min(outWidth / stageWidth, outHeight / stageHeight);
  const offsetX = (outWidth - stageWidth * scale) / 2;
  const offsetY = (outHeight - stageHeight * scale) / 2;

  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.rect(0, 0, stageWidth, stageHeight);
  ctx.clip();

  for (const layer of scene.layers) {
    if (!layer.visible) continue;
    const t = getGlobalLayerTransform(layer, scene.layers, frame);
    if (t.opacity <= 0.005) continue;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, t.opacity));
    if (layer.blendMode === 'screen' || layer.blendMode === 'add') {
      ctx.globalCompositeOperation = 'screen';
    } else if (layer.blendMode === 'multiply') {
      ctx.globalCompositeOperation = 'multiply';
    } else if (layer.blendMode === 'overlay') {
      ctx.globalCompositeOperation = 'overlay';
    }

    const filters: string[] = [];
    for (const eff of layer.effects || []) {
      if (!eff.enabled) continue;
      if (eff.type === 'glow') {
        ctx.shadowColor = layer.fill || '#8b5cf6';
        ctx.shadowBlur = eff.intensity * 18;
      } else if (eff.type === 'dropShadow') {
        ctx.shadowColor = 'rgba(0,0,0,0.65)';
        ctx.shadowOffsetY = Math.round(eff.intensity * 8);
        ctx.shadowBlur = Math.round(eff.intensity * 14);
      } else if (eff.type === 'blur') {
        filters.push(`blur(${Math.round(eff.intensity * 10)}px)`);
      } else if (eff.type === 'colorAdjust') {
        filters.push(
          `contrast(${(1 + (eff.intensity - 0.5) * 0.45).toFixed(2)}) saturate(${(1 + eff.intensity * 0.35).toFixed(2)})`
        );
      } else if (eff.type === 'glitch') {
        filters.push(`hue-rotate(${Math.round(eff.intensity * 35)}deg) contrast(1.15)`);
      }
    }

    if (options?.motionBlurEnabled) {
      const vel = evaluateLayerVelocity(layer, scene.layers, frame);
      if (vel.speed > 1.2) {
        const blurPx = Math.min(5.5, Number((vel.speed * 0.14).toFixed(2)));
        filters.push(`blur(${blurPx}px)`);
      }
    }

    if (scene.lens?.depthOfField && scene.lens.aperture < 5.6) {
      const isFocusLayer = scene.lens.focusTargetLayerId
        ? layer.id === scene.lens.focusTargetLayerId
        : layer.type === 'character';
      if (!isFocusLayer) {
        const isDistant = layer.type === 'vector' || layer.id.includes('bg') || layer.id.includes('grid');
        const blurFactor = isDistant ? 1 : 0.45;
        const dofBlur = Number(
          Math.min(7, Math.max(0.4, (5.6 - scene.lens.aperture) * 1.15 * blurFactor)).toFixed(2)
        );
        filters.push(`blur(${dofBlur}px)`);
      }
    }

    if (filters.length > 0) {
      ctx.filter = filters.join(' ');
    }

    ctx.translate(t.x, t.y);
    ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.scale(t.scaleX, t.scaleY);

    if (layer.type === 'video' && layer.videoSrc) {
      const vid = options?.videoCache?.get(layer.videoSrc);
      if (vid) {
        const targetSec = Math.max(0, (frame - (layer.startFrame || 0)) / Math.max(1, options?.fps || 24));
        if (Math.abs(vid.currentTime - targetSec) > 0.08) {
          try {
            vid.currentTime = targetSec;
          } catch {
            // ignore seek failure
          }
        }
      }
    }

    drawLayerGraphic(ctx, layer, frame, options?.imageCache, options?.videoCache);
    ctx.restore();
  }

  const shotState = evaluateActiveShotAndTransition(scene.shots, frame, 12);
  if (shotState.transitionOpacity > 0.01 && shotState.transitionType !== 'cut') {
    ctx.save();
    ctx.globalAlpha =
      shotState.transitionType === 'fade-to-black'
        ? shotState.transitionOpacity * 0.92
        : shotState.transitionOpacity * 0.55;
    ctx.fillStyle =
      shotState.transitionType === 'fade-to-black'
        ? '#000000'
        : shotState.transitionType === 'whip-pan'
        ? '#dce8fa'
        : '#121622';
    ctx.fillRect(0, 0, stageWidth, stageHeight);
    ctx.restore();
  }

  if (scene.atmosphere && scene.atmosphere.fogDensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = scene.atmosphere.fogDensity * 0.18;
    ctx.fillStyle = scene.atmosphere.ambientColor || '#8b5cf6';
    ctx.fillRect(0, 0, stageWidth, stageHeight);
    ctx.restore();
  }

  if (scene.atmosphere && scene.atmosphere.vignette > 0) {
    const vig = ctx.createRadialGradient(
      stageWidth / 2,
      stageHeight / 2,
      stageWidth * 0.25,
      stageWidth / 2,
      stageHeight / 2,
      stageWidth * 0.72
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, scene.atmosphere.vignette * 0.9)})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, stageWidth, stageHeight);
  }

  ctx.restore();
}

export async function exportSceneFrameToPng(
  scene: Scene,
  stageWidth: number,
  stageHeight: number,
  outWidth: number,
  outHeight: number,
  frame: number,
  fps = 24
): Promise<Blob> {
  const [imageCache, videoCache] = await Promise.all([
    preloadSceneImages(scene),
    preloadSceneVideos(scene),
  ]);

  if (videoCache.size > 0) {
    await Promise.all(
      (scene.layers || [])
        .filter((l) => l.visible && l.type === 'video' && l.videoSrc)
        .map(
          (l) =>
            new Promise<void>((resolve) => {
              const vid = l.videoSrc ? videoCache.get(l.videoSrc) : undefined;
              if (!vid) return resolve();
              const targetSec = Math.max(0, (frame - (l.startFrame || 0)) / Math.max(1, fps));
              if (Math.abs(vid.currentTime - targetSec) <= 0.04 && vid.readyState >= 2) {
                return resolve();
              }
              let done = false;
              const onSeeked = () => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                vid.removeEventListener('seeked', onSeeked);
                resolve();
              };
              const timer = setTimeout(onSeeked, 1200);
              vid.addEventListener('seeked', onSeeked);
              try {
                vid.currentTime = targetSec;
              } catch {
                clearTimeout(timer);
                onSeeked();
              }
            })
        )
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  drawSceneFrameToCanvas(ctx, scene, frame, outWidth, outHeight, stageWidth, stageHeight, {
    imageCache,
    videoCache,
    fps,
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode PNG frame'));
    }, 'image/png');
  });
}

export async function exportSceneToWebM(
  scene: Scene,
  stageWidth: number,
  stageHeight: number,
  outWidth: number,
  outHeight: number,
  fps: number,
  startFrame: number,
  endFrame: number,
  quality: number,
  onProgress?: (currentFrame: number, pct: number) => void,
  options?: { motionBlurEnabled?: boolean }
): Promise<{ blob: Blob; mimeType: string; totalFrames: number }> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('MediaRecorder is not supported in this browser.');
  }

  const [imageCache, videoCache] = await Promise.all([
    preloadSceneImages(scene),
    preloadSceneVideos(scene),
  ]);
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const safeFps = Math.max(1, Math.min(120, fps));
  const captureFps = Math.min(60, safeFps);
  const stream = canvas.captureStream(captureFps);

  const mimeCandidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const mimeType =
    mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const bitrate = Math.round((outWidth * outHeight * (quality / 100)) * 4.5);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.max(800_000, Math.min(25_000_000, bitrate)),
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const totalRange = Math.max(1, endFrame - startFrame);
  const frameDurationMs = 1000 / safeFps;
  const drawOpts = { ...options, imageCache, videoCache, fps: safeFps };

  const startVideoPlayback = () => {
    for (const layer of scene.layers || []) {
      if (!layer.visible || layer.type !== 'video' || !layer.videoSrc) continue;
      const vid = videoCache.get(layer.videoSrc);
      if (!vid) continue;
      const startSec = Math.max(0, (startFrame - (layer.startFrame || 0)) / safeFps);
      try {
        vid.currentTime = startSec;
        vid.playbackRate = 1;
        vid.play().catch(() => {});
      } catch {
        // ignore video play fallback
      }
    }
  };

  const stopVideoPlayback = () => {
    videoCache.forEach((vid) => {
      if (!vid.paused) vid.pause();
    });
  };

  drawSceneFrameToCanvas(ctx, scene, startFrame, outWidth, outHeight, stageWidth, stageHeight, drawOpts);

  return new Promise((resolve, reject) => {
    recorder.onerror = () => {
      stopVideoPlayback();
      reject(new Error('Video recording failed.'));
    };
    recorder.onstop = () => {
      stopVideoPlayback();
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: mimeType });
      resolve({ blob, mimeType, totalFrames: totalRange });
    };

    startVideoPlayback();
    recorder.start(100);
    const startTime = performance.now();
    let lastDrawn = startFrame;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const frameOffset = Math.floor(elapsed / frameDurationMs);
      const current = Math.min(endFrame, startFrame + frameOffset);

      if (current !== lastDrawn) {
        drawSceneFrameToCanvas(ctx, scene, current, outWidth, outHeight, stageWidth, stageHeight, drawOpts);
        lastDrawn = current;
      }

      const pct = Math.min(100, Math.round(((current - startFrame) / totalRange) * 100));
      onProgress?.(current, pct);

      if (current >= endFrame) {
        onProgress?.(endFrame, 100);
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, 80);
        return;
      }

      requestAnimationFrame(step);
    };

    requestAnimationFrame(step);
  });
}

export async function transcodeWebMOnServer(
  webmBlob: Blob,
  format: 'mp4' | 'gif',
  fps: number
): Promise<Blob> {
  const res = await fetch(
    `/api/export/transcode?format=${encodeURIComponent(format)}&fps=${encodeURIComponent(String(fps))}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'video/webm',
      },
      body: webmBlob,
    }
  );
  if (!res.ok) {
    let detail = `Transcode failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) detail = body.error;
    } catch {
      // ignore non-json
    }
    throw new Error(detail);
  }
  return res.blob();
}
