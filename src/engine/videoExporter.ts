import { Layer, Scene } from '../types/animation';
import { getGlobalLayerTransform, evaluateLayerVelocity } from './animationEngine';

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

function drawLayerGraphic(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  frame: number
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

    case 'character': {
      const cw = 160;
      const ch = 256;
      const ax = (layer.transform.anchorX ?? 0.5) * cw;
      const ay = (layer.transform.anchorY ?? 0.8) * ch;
      ctx.save();
      ctx.translate(-ax, -ay);

      // Head (top: 8, left: 56..104, w: 48, h: 56)
      drawRoundedRect(ctx, 56, 8, 48, 56, 14);
      ctx.fillStyle = '#27272a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#8b5cf6';
      ctx.stroke();

      // Visor
      drawRoundedRect(ctx, 62, 22, 36, 14, 3);
      ctx.fillStyle = '#22d3ee';
      ctx.fill();

      // Animated Mouth Viseme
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

      // Torso (top: 64, left: 40..120, w: 80, h: 96)
      drawRoundedRect(ctx, 40, 64, 80, 96, 12);
      ctx.fillStyle = '#18181b';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#3f3f46';
      ctx.stroke();

      // Power Core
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

      // Cybernetic strap
      drawRoundedRect(ctx, 48, 148, 64, 4, 2);
      ctx.fillStyle = 'rgba(236, 72, 153, 0.65)';
      ctx.fill();

      // Legs (top: 160, h: 80)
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
        ctx.save();
        ctx.translate(-vw / 2, -vh / 2);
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
          ctx.fillStyle = shape.fill;
          ctx.fill(new Path2D(shape.d));
          ctx.restore();
        });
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
  options?: { motionBlurEnabled?: boolean }
) {
  ctx.save();
  ctx.fillStyle = '#0d0e14';
  ctx.fillRect(0, 0, outWidth, outHeight);

  // Uniform fit scale with letterbox/pillarbox preservation if aspect ratios differ
  const scale = Math.min(outWidth / stageWidth, outHeight / stageHeight);
  const offsetX = (outWidth - stageWidth * scale) / 2;
  const offsetY = (outHeight - stageHeight * scale) / 2;

  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);

  // Clip to stage bounds
  ctx.beginPath();
  ctx.rect(0, 0, stageWidth, stageHeight);
  ctx.clip();

  // Render layers in order (layers in project are top-to-bottom or stack order matching CanvasViewport)
  // Note: CanvasViewport iterates layers.map(...) so later items paint on top if positioned identically,
  // or DOM order matches array order.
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

    // Apply glow / blur effects + optional velocity-proportional motion blur
    const filters: string[] = [];
    for (const eff of layer.effects || []) {
      if (!eff.enabled) continue;
      if (eff.type === 'glow') {
        ctx.shadowColor = layer.fill || '#8b5cf6';
        ctx.shadowBlur = eff.intensity * 18;
      } else if (eff.type === 'blur') {
        filters.push(`blur(${Math.round(eff.intensity * 10)}px)`);
      }
    }
    if (options?.motionBlurEnabled) {
      const vel = evaluateLayerVelocity(layer, scene.layers, frame);
      if (vel.speed > 1.2) {
        const blurPx = Math.min(5.5, Number((vel.speed * 0.14).toFixed(2)));
        filters.push(`blur(${blurPx}px)`);
      }
    }
    if (filters.length > 0) {
      ctx.filter = filters.join(' ');
    }

    ctx.translate(t.x, t.y);
    ctx.rotate((t.rotation * Math.PI) / 180);
    ctx.scale(t.scaleX, t.scaleY);

    drawLayerGraphic(ctx, layer, frame);
    ctx.restore();
  }

  // Atmospheric volumetric tint
  if (scene.atmosphere && scene.atmosphere.fogDensity > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = scene.atmosphere.fogDensity * 0.18;
    ctx.fillStyle = scene.atmosphere.ambientColor || '#8b5cf6';
    ctx.fillRect(0, 0, stageWidth, stageHeight);
    ctx.restore();
  }

  // Vignette overlay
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
  frame: number
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  drawSceneFrameToCanvas(ctx, scene, frame, outWidth, outHeight, stageWidth, stageHeight);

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

  // Draw initial frame before starting recorder so frame 0 is never black
  drawSceneFrameToCanvas(ctx, scene, startFrame, outWidth, outHeight, stageWidth, stageHeight, options);

  return new Promise((resolve, reject) => {
    recorder.onerror = () => reject(new Error('Video recording failed.'));
    recorder.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const blob = new Blob(chunks, { type: mimeType });
      resolve({ blob, mimeType, totalFrames: totalRange });
    };

    recorder.start(100);
    const startTime = performance.now();
    let lastDrawn = startFrame;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const frameOffset = Math.floor(elapsed / frameDurationMs);
      const current = Math.min(endFrame, startFrame + frameOffset);

      if (current !== lastDrawn) {
        drawSceneFrameToCanvas(ctx, scene, current, outWidth, outHeight, stageWidth, stageHeight, options);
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
