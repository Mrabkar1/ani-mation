import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import { getServiceDb, writeAuditLog } from './dbManager.ts';
import { emitInfraEvent } from './aiOrchestrator.ts';
import { executeThroughGateway } from './aiGateway.ts';
import { withTimeout } from './observability.ts';

const execFileAsync = promisify(execFile);

const MODEL = process.env.AI_MODEL || 'gemini-4-hydrogen';
const RE_AI_TIMEOUT_MS = Math.max(15_000, Number(process.env.AI_TIMEOUT_MS) || 60_000);
const RE_WORKSPACE_DIR = path.resolve(process.cwd(), '.kinetix_data', 're_workspace');
fs.mkdirSync(RE_WORKSPACE_DIR, { recursive: true });

const ALLOWED_EXTS = new Set(['.mp4', '.mov', '.webm']);
const ALLOWED_MIME_HINTS = new Set([
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'application/octet-stream',
]);
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB per private upload
const RETENTION_HOURS = 12;

export interface ReSampledFrame {
  index: number;
  frameNumber: number;
  timestampSec: number;
  fileName: string;
  url: string;
  isSceneCut: boolean;
}

export interface ReVideoMetadata {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  totalFrames: number;
  codecName: string;
  hasAudio: boolean;
  sceneCutFrames: number[];
  sampledFrames: ReSampledFrame[];
}

export interface ReCharacterTrackingPoint {
  frameIndex: number;
  frameNumber: number;
  visible: boolean;
  occluded: boolean;
  bbox: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
  rotationDeg: number;
  scale: number;
  pose: {
    headAngle: number;
    torsoTilt: number;
    leftArmAngle: number;
    rightArmAngle: number;
    leftLegAngle: number;
    rightLegAngle: number;
  };
  expression: string;
}

export interface ReExtractedCharacter {
  id: string;
  name: string;
  role: string;
  confidence: number;
  cutoutFileName: string | null;
  cutoutUrl: string | null;
  maskSvgPath: string;
  bestFrameIndex: number;
  visualTraits: {
    clothing: string;
    hair: string;
    palette: string[];
    distinctiveFeatures: string;
  };
  bodyParts: {
    head: string;
    torso: string;
    leftArm: string;
    rightArm: string;
    leftLeg: string;
    rightLeg: string;
  };
  motionPattern: {
    primaryAction: string;
    cycleType: 'walk' | 'run' | 'idle' | 'jump' | 'gesture' | 'flight' | 'custom';
    cyclePeriodFrames: number;
    startFrame: number;
    endFrame: number;
    avgVelocityPxPerSec: number;
    dominantDirection: string;
  };
  overlapWarnings: string[];
  tracking: ReCharacterTrackingPoint[];
}

export interface ReDecomposedLayer {
  id: string;
  name: string;
  category: 'character' | 'moving_object' | 'background' | 'environment' | 'graphic_element' | 'effect';
  depthPlane: 'background' | 'midground' | 'foreground';
  confidence: number;
  cutoutFileName: string | null;
  cutoutUrl: string | null;
  maskSvgPath: string;
  bestFrameIndex: number;
  bbox: [number, number, number, number]; // 0..1000
  visualDescription: string;
  occlusionNote: string;
  trajectory: {
    frameNumber: number;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
    opacity: number;
    isEstimated: true;
    confidence: number;
  }[];
}

export interface ReAnalysisResult {
  overview: {
    visualStyle: string;
    animationType: string;
    sceneSummary: string;
    overallConfidence: number;
    limitations: string[];
  };
  characters: ReExtractedCharacter[];
  layers: ReDecomposedLayer[];
  estimatedTimeline: {
    fps: number;
    totalFrames: number;
    canvasWidth: number;
    canvasHeight: number;
    isEstimatedNotice: string;
  };
  editableScene: {
    name: string;
    backgroundColor: string;
    layers: any[];
  };
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function numOr(v: unknown, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

function sanitizeSessionId(raw?: string): string {
  return (raw || 'studio-default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'studio-default';
}

function sanitizeJobId(raw: string): string | null {
  const clean = (raw || '').trim();
  if (!/^[0-9a-fA-F-]{36}$/.test(clean)) return null;
  return clean;
}

function resolveJobDir(jobId: string): string {
  const cleanId = sanitizeJobId(jobId);
  if (!cleanId) throw new Error('Invalid job ID');
  const resolved = path.resolve(RE_WORKSPACE_DIR, cleanId);
  if (!resolved.startsWith(RE_WORKSPACE_DIR + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return resolved;
}

export function resolveJobMediaFile(jobId: string, sessionId: string, fileName: string): { ok: true; filePath: string } | { ok: false; status: number; error: string } {
  const own = assertJobOwnership(jobId, sessionId);
  if (!own.ok) return own;
  if (!/^[a-zA-Z0-9._-]+$/.test(fileName)) {
    return { ok: false, status: 400, error: 'Invalid media filename.' };
  }
  const jobDir = resolveJobDir(jobId);
  const candidate = path.resolve(jobDir, fileName);
  if (!candidate.startsWith(jobDir + path.sep) || !fs.existsSync(candidate)) {
    return { ok: false, status: 404, error: 'Media file not found.' };
  }
  return { ok: true, filePath: candidate };
}

export function cleanupExpiredReJobs() {
  try {
    const db = getServiceDb('ai_workflows');
    const now = new Date().toISOString();
    const expired = db
      .prepare("SELECT id FROM reverse_eng_jobs WHERE retention_expires_at < ? AND status != 'cleaned'")
      .all(now) as { id: string }[];
    for (const row of expired) {
      const dir = resolveJobDir(row.id);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      db.prepare("UPDATE reverse_eng_jobs SET status = 'cleaned', updated_at = ? WHERE id = ?").run(now, row.id);
    }
  } catch {
    /* non-fatal scheduled cleanup */
  }
}

export function assertJobOwnership(jobId: string, sessionId: string): { ok: true; row: any } | { ok: false; status: number; error: string } {
  const cleanId = sanitizeJobId(jobId);
  if (!cleanId) return { ok: false, status: 404, error: 'Reverse engineering job not found.' };
  const cleanSession = sanitizeSessionId(sessionId);
  const db = getServiceDb('ai_workflows');
  const row = db.prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(cleanId) as any;
  if (!row) return { ok: false, status: 404, error: 'Reverse engineering job not found.' };
  if (row.session_id !== cleanSession) {
    return { ok: false, status: 403, error: 'Access denied: job belongs to a different private workspace.' };
  }
  return { ok: true, row };
}

function serializeJob(row: any) {
  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSizeBytes: row.file_size_bytes,
    status: row.status,
    stage: row.stage,
    progressPct: row.progress_pct,
    pauseRequested: Boolean(row.pause_requested),
    rightsConfirmed: Boolean(row.rights_confirmed),
    metadata: JSON.parse(row.metadata_json || '{}'),
    result: row.result_json ? JSON.parse(row.result_json) : null,
    error: row.error_text || null,
    retentionExpiresAt: row.retention_expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listReverseEngineeringJobs(sessionId: string) {
  cleanupExpiredReJobs();
  const db = getServiceDb('ai_workflows');
  const rows = db
    .prepare("SELECT * FROM reverse_eng_jobs WHERE session_id = ? AND status != 'cleaned' ORDER BY created_at DESC LIMIT 20")
    .all(sanitizeSessionId(sessionId)) as any[];
  return rows.map(serializeJob);
}

export function getReverseEngineeringJob(jobId: string, sessionId: string) {
  const check = assertJobOwnership(jobId, sessionId);
  if (!check.ok) return check;
  return { ok: true as const, job: serializeJob(check.row) };
}

function parseFrameRate(raw: string | undefined): number {
  if (!raw || typeof raw !== 'string') return 24;
  if (raw.includes('/')) {
    const [a, b] = raw.split('/').map(Number);
    if (Number.isFinite(a) && Number.isFinite(b) && b > 0) {
      return Math.round(clamp(a / b, 1, 120));
    }
  }
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(clamp(n, 1, 120)) : 24;
}

function validateVideoMagic(buf: Buffer, ext: string): boolean {
  if (buf.length < 16) return false;
  if (ext === '.mp4' || ext === '.mov') {
    // ISO Base Media File Format: "ftyp" at offset 4, or "moov"/"mdat"/"wide"/"free"
    const tag = buf.subarray(4, 8).toString('ascii');
    return ['ftyp', 'moov', 'mdat', 'free', 'wide', 'skip'].includes(tag);
  }
  if (ext === '.webm') {
    // EBML header: 0x1A 0x45 0xDF 0xA3
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  return false;
}

async function probeAndExtractFrames(
  jobId: string,
  jobDir: string,
  videoPath: string
): Promise<ReVideoMetadata> {
  const { stdout: probeRaw } = await execFileAsync('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    videoPath,
  ]);
  const probe = JSON.parse(probeRaw || '{}');
  const streams: any[] = Array.isArray(probe.streams) ? probe.streams : [];
  const vStream = streams.find((s) => s.codec_type === 'video');
  if (!vStream) {
    throw new Error('No video stream found in uploaded animation file.');
  }
  const aStream = streams.find((s) => s.codec_type === 'audio');

  const width = clamp(Math.round(numOr(vStream.width, 960)), 64, 4096);
  const height = clamp(Math.round(numOr(vStream.height, 540)), 64, 4096);
  const fps = parseFrameRate(vStream.avg_frame_rate || vStream.r_frame_rate);
  const rawDuration = parseFloat(vStream.duration || probe.format?.duration || '0');
  const nbFrames = parseInt(vStream.nb_frames || '0', 10);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0
    ? Number(rawDuration.toFixed(2))
    : Number(((nbFrames > 0 ? nbFrames : 48) / fps).toFixed(2));
  const totalFrames = Math.max(2, nbFrames > 0 ? nbFrames : Math.round(durationSec * fps));

  // Scene change detection via FFmpeg filter
  const sceneCutFrames: number[] = [0];
  try {
    const { stderr: sceneLog } = await execFileAsync('ffmpeg', [
      '-i',
      videoPath,
      '-vf',
      "select='gt(scene,0.25)',showinfo",
      '-f',
      'null',
      '-',
    ]);
    for (const line of (sceneLog || '').split('\n')) {
      const m = line.match(/pts_time:([0-9.]+)/);
      if (m) {
        const t = parseFloat(m[1]);
        const f = Math.round(t * fps);
        if (f > 2 && !sceneCutFrames.includes(f)) sceneCutFrames.push(f);
      }
    }
  } catch {
    /* scene filter may emit nothing on uniform clips */
  }

  // Extract up to 10 evenly spaced high-quality JPEG frames
  const targetSampleCount = Math.min(10, Math.max(2, Math.min(totalFrames, 10)));
  const sampledFrames: ReSampledFrame[] = [];
  const scaleExpr = width > 960 ? 'scale=960:-2' : 'scale=iw:ih';

  for (let i = 0; i < targetSampleCount; i++) {
    const ratio = targetSampleCount === 1 ? 0 : i / (targetSampleCount - 1);
    const frameNumber = Math.min(totalFrames - 1, Math.round(ratio * (totalFrames - 1)));
    const timestampSec = Number((frameNumber / fps).toFixed(3));
    const fileName = `frame_${String(i).padStart(3, '0')}.jpg`;
    const outPath = path.join(jobDir, fileName);

    await execFileAsync('ffmpeg', [
      '-y',
      '-ss',
      String(timestampSec),
      '-i',
      videoPath,
      '-frames:v',
      '1',
      '-vf',
      scaleExpr,
      '-q:v',
      '3',
      outPath,
    ]);

    if (fs.existsSync(outPath)) {
      const isSceneCut = sceneCutFrames.some((cf) => Math.abs(cf - frameNumber) <= Math.max(2, Math.round(fps * 0.15)));
      sampledFrames.push({
        index: i,
        frameNumber,
        timestampSec,
        fileName,
        url: `/api/v1/reverse-engineering/jobs/${jobId}/media/${fileName}`,
        isSceneCut,
      });
    }
  }

  if (sampledFrames.length === 0) {
    throw new Error('Could not extract video frames via FFmpeg.');
  }

  return {
    width,
    height,
    fps,
    durationSec,
    totalFrames,
    codecName: String(vStream.codec_name || 'unknown'),
    hasAudio: Boolean(aStream),
    sceneCutFrames,
    sampledFrames,
  };
}

export async function ingestReverseEngineeringVideo(params: {
  sessionId: string;
  fileName: string;
  mimeType: string;
  buffer: Buffer;
  rightsConfirmed: boolean;
}) {
  cleanupExpiredReJobs();
  const cleanSession = sanitizeSessionId(params.sessionId);
  if (!params.rightsConfirmed) {
    return {
      ok: false as const,
      status: 400,
      code: 'rights_required',
      error: 'Please confirm that you hold usage rights for the uploaded animation file.',
    };
  }

  if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
    return { ok: false as const, status: 400, code: 'validation_error', error: 'Empty video file.' };
  }
  if (params.buffer.length > MAX_VIDEO_BYTES) {
    return { ok: false as const, status: 413, code: 'payload_too_large', error: 'Video exceeds 50 MB upload limit.' };
  }

  const safeBaseName = path.basename(params.fileName || 'animation.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');
  const ext = path.extname(safeBaseName).toLowerCase();
  if (!ALLOWED_EXTS.has(ext)) {
    return { ok: false as const, status: 400, code: 'unsupported_format', error: 'Only MP4, MOV, and WebM animation videos are supported.' };
  }
  if (params.mimeType && !ALLOWED_MIME_HINTS.has(params.mimeType.split(';')[0].trim().toLowerCase())) {
    return { ok: false as const, status: 400, code: 'unsupported_mime', error: `Unsupported MIME type "${params.mimeType}".` };
  }
  if (!validateVideoMagic(params.buffer, ext)) {
    return { ok: false as const, status: 400, code: 'invalid_video_header', error: 'File signature does not match a valid MP4, MOV, or WebM container.' };
  }

  const jobId = crypto.randomUUID();
  const jobDir = resolveJobDir(jobId);
  fs.mkdirSync(jobDir, { recursive: true });
  const inputPath = path.join(jobDir, `source${ext}`);
  fs.writeFileSync(inputPath, params.buffer);

  try {
    const metadata = await probeAndExtractFrames(jobId, jobDir, inputPath);
    const now = new Date();
    const expires = new Date(now.getTime() + RETENTION_HOURS * 3600_000).toISOString();

    const db = getServiceDb('ai_workflows');
    db.prepare(`
      INSERT INTO reverse_eng_jobs (
        id, session_id, file_name, mime_type, file_size_bytes,
        status, stage, progress_pct, pause_requested, rights_confirmed,
        metadata_json, retention_expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'ingested', 'frame_extraction', 25, 0, 1, ?, ?, ?, ?)
    `).run(
      jobId,
      cleanSession,
      safeBaseName,
      params.mimeType || 'video/mp4',
      params.buffer.length,
      JSON.stringify(metadata),
      expires,
      now.toISOString(),
      now.toISOString()
    );

    writeAuditLog(cleanSession, 'studio_user', 're.ingest_video', jobId, 'success', `${safeBaseName} (${metadata.width}x${metadata.height} @ ${metadata.fps}fps)`);
    const row = db.prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(jobId);
    return { ok: true as const, job: serializeJob(row) };
  } catch (err: any) {
    fs.rmSync(jobDir, { recursive: true, force: true });
    return {
      ok: false as const,
      status: 400,
      code: 'video_decode_error',
      error: err?.message || 'Could not inspect or decode the uploaded video file.',
    };
  }
}

function buildMaskSvgPathFromBbox(bbox: [number, number, number, number]): string {
  const [ymin, xmin, ymax, xmax] = bbox;
  const w = Math.max(20, xmax - xmin);
  const h = Math.max(20, ymax - ymin);
  const cx = xmin + w / 2;
  const cy = ymin + h / 2;
  const rx = w * 0.46;
  const ry = h * 0.48;
  // Smooth organic oval silhouette contour in 0..1000 space
  return `M ${cx.toFixed(1)} ${(cy - ry).toFixed(1)} C ${(cx + rx * 0.85).toFixed(1)} ${(cy - ry).toFixed(1)}, ${(cx + rx).toFixed(1)} ${(cy - ry * 0.4).toFixed(1)}, ${(cx + rx).toFixed(1)} ${cy.toFixed(1)} C ${(cx + rx).toFixed(1)} ${(cy + ry * 0.65).toFixed(1)}, ${(cx + rx * 0.7).toFixed(1)} ${(cy + ry).toFixed(1)}, ${cx.toFixed(1)} ${(cy + ry).toFixed(1)} C ${(cx - rx * 0.7).toFixed(1)} ${(cy + ry).toFixed(1)}, ${(cx - rx).toFixed(1)} ${(cy + ry * 0.65).toFixed(1)}, ${(cx - rx).toFixed(1)} ${cy.toFixed(1)} C ${(cx - rx).toFixed(1)} ${(cy - ry * 0.4).toFixed(1)}, ${(cx - rx * 0.85).toFixed(1)} ${(cy - ry).toFixed(1)}, ${cx.toFixed(1)} ${(cy - ry).toFixed(1)} Z`;
}

async function cropFrameCutout(
  jobId: string,
  jobDir: string,
  frameFileName: string,
  bbox: [number, number, number, number],
  outputName: string
): Promise<{ fileName: string; url: string } | null> {
  const srcPath = path.join(jobDir, frameFileName);
  const outPath = path.join(jobDir, outputName);
  if (!fs.existsSync(srcPath)) return null;

  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_streams',
      srcPath,
    ]);
    const info = JSON.parse(stdout || '{}');
    const st = info.streams?.[0];
    const iw = Math.max(16, Number(st?.width || 960));
    const ih = Math.max(16, Number(st?.height || 540));

    const [ymin, xmin, ymax, xmax] = bbox;
    const pxX = Math.max(0, Math.min(iw - 16, Math.round((xmin / 1000) * iw)));
    const pxY = Math.max(0, Math.min(ih - 16, Math.round((ymin / 1000) * ih)));
    const pxW = Math.max(16, Math.min(iw - pxX, Math.round(((xmax - xmin) / 1000) * iw)));
    const pxH = Math.max(16, Math.min(ih - pxY, Math.round(((ymax - ymin) / 1000) * ih)));

    await execFileAsync('ffmpeg', [
      '-y',
      '-i',
      srcPath,
      '-vf',
      `crop=${pxW}:${pxH}:${pxX}:${pxY}`,
      outPath,
    ]);

    if (fs.existsSync(outPath)) {
      return {
        fileName: outputName,
        url: `/api/v1/reverse-engineering/jobs/${jobId}/media/${outputName}`,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function buildStageCoordinates(bbox: [number, number, number, number], canvasW: number, canvasH: number) {
  const [ymin, xmin, ymax, xmax] = bbox;
  const x = Number((((xmin + xmax) / 2000) * canvasW).toFixed(1));
  const y = Number((((ymin + ymax) / 2000) * canvasH).toFixed(1));
  const w = Math.max(32, Math.round(((xmax - xmin) / 1000) * canvasW));
  const h = Math.max(32, Math.round(((ymax - ymin) / 1000) * canvasH));
  return { x, y, w, h };
}

function pruneAndSmoothKeyframes(points: { frame: number; value: number; confidence: number }[], tolerance = 1.5) {
  const sorted = points.slice().sort((a, b) => a.frame - b.frame);
  if (sorted.length <= 2) {
    return sorted.map((p, i) => ({
      id: `kf-re-${i}-${p.frame}`,
      frame: p.frame,
      value: Number(p.value.toFixed(2)),
      interpolation: 'bezier' as const,
      isEstimated: true,
      confidence: p.confidence,
    }));
  }
  const kept: typeof sorted = [sorted[0]];
  for (let i = 1; i < sorted.length - 1; i++) {
    const prev = kept[kept.length - 1];
    const curr = sorted[i];
    const next = sorted[i + 1];
    const span = Math.max(1, next.frame - prev.frame);
    const interpVal = prev.value + ((next.value - prev.value) * (curr.frame - prev.frame)) / span;
    if (Math.abs(curr.value - interpVal) > tolerance || curr.confidence >= 0.75) {
      kept.push(curr);
    }
  }
  kept.push(sorted[sorted.length - 1]);
  return kept.map((p, i) => ({
    id: `kf-re-${i}-${p.frame}`,
    frame: p.frame,
    value: Number(p.value.toFixed(2)),
    interpolation: 'bezier' as const,
    isEstimated: true,
    confidence: p.confidence,
  }));
}

function buildEditableSceneFromAnalysis(
  fileName: string,
  meta: ReVideoMetadata,
  characters: ReExtractedCharacter[],
  layers: ReDecomposedLayer[]
) {
  const stageW = 960;
  const stageH = Math.round((meta.height / Math.max(1, meta.width)) * 960);
  const editorLayers: any[] = [];

  // Background / environment layers first (painted back-to-front in render order; Kinetix lists top layers first)
  const sortedLayers = [...layers].sort((a, b) => {
    const rank = { foreground: 0, midground: 1, background: 2 };
    return rank[a.depthPlane] - rank[b.depthPlane];
  });

  for (const ch of characters) {
    const firstValid = ch.tracking.find((t) => t.visible) || ch.tracking[0];
    const baseBox = firstValid?.bbox || [200, 350, 800, 650];
    const { x, y, w, h } = buildStageCoordinates(baseBox, stageW, stageH);

    const xPts = ch.tracking.filter((t) => t.visible).map((t) => {
      const c = buildStageCoordinates(t.bbox, stageW, stageH);
      return { frame: t.frameNumber, value: c.x, confidence: ch.confidence };
    });
    const yPts = ch.tracking.filter((t) => t.visible).map((t) => {
      const c = buildStageCoordinates(t.bbox, stageW, stageH);
      return { frame: t.frameNumber, value: c.y, confidence: ch.confidence };
    });
    const rotPts = ch.tracking.filter((t) => t.visible).map((t) => ({
      frame: t.frameNumber,
      value: t.rotationDeg,
      confidence: ch.confidence,
    }));
    const scalePts = ch.tracking.filter((t) => t.visible).map((t) => ({
      frame: t.frameNumber,
      value: t.scale,
      confidence: ch.confidence,
    }));

    const pose0 = firstValid?.pose || {
      headAngle: 0,
      torsoTilt: 0,
      leftArmAngle: -25,
      rightArmAngle: 25,
      leftLegAngle: 10,
      rightLegAngle: -10,
    };

    editorLayers.push({
      id: `re-layer-${ch.id}`,
      name: `${ch.name} [Extracted]`,
      type: 'character',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      colorTag: '#89A2CE',
      fill: ch.visualTraits.palette[0] || '#89A2CE',
      width: w,
      height: h,
      imageSrc: ch.cutoutUrl || undefined,
      transform: {
        x,
        y,
        scaleX: firstValid?.scale ?? 1,
        scaleY: firstValid?.scale ?? 1,
        rotation: firstValid?.rotationDeg ?? 0,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: 1,
      },
      rig: {
        activePose: ch.motionPattern.primaryAction || 'Extracted Pose',
        currentPhoneme: 'Rest',
        bones: [
          { id: 'bone-torso', name: 'Torso', parentId: null, length: 60, restAngle: 0, currentAngle: pose0.torsoTilt, color: '#89A2CE' },
          { id: 'bone-head', name: 'Head', parentId: 'bone-torso', length: 34, restAngle: 0, currentAngle: pose0.headAngle, color: '#B194BF' },
          { id: 'bone-arm-l', name: 'Left Arm', parentId: 'bone-torso', length: 48, restAngle: -30, currentAngle: pose0.leftArmAngle, color: '#85AFA1' },
          { id: 'bone-arm-r', name: 'Right Arm', parentId: 'bone-torso', length: 48, restAngle: 30, currentAngle: pose0.rightArmAngle, color: '#85AFA1' },
          { id: 'bone-leg-l', name: 'Left Leg', parentId: 'bone-torso', length: 56, restAngle: 12, currentAngle: pose0.leftLegAngle, color: '#C9AD7D' },
          { id: 'bone-leg-r', name: 'Right Leg', parentId: 'bone-torso', length: 56, restAngle: -12, currentAngle: pose0.rightLegAngle, color: '#C9AD7D' },
        ],
        joints: [],
      },
      effects: [],
      keyframes: {
        x: pruneAndSmoothKeyframes(xPts, 2.5),
        y: pruneAndSmoothKeyframes(yPts, 2.5),
        rotation: pruneAndSmoothKeyframes(rotPts, 1.5),
        scaleX: pruneAndSmoothKeyframes(scalePts, 0.04),
        scaleY: pruneAndSmoothKeyframes(scalePts, 0.04),
      },
    });
  }

  for (const ly of sortedLayers) {
    if (ly.category === 'character') continue; // characters handled with rig above
    const { x, y, w, h } = buildStageCoordinates(ly.bbox, stageW, stageH);
    const xPts = ly.trajectory.map((pt) => ({ frame: pt.frameNumber, value: pt.x, confidence: ly.confidence }));
    const yPts = ly.trajectory.map((pt) => ({ frame: pt.frameNumber, value: pt.y, confidence: ly.confidence }));
    const opPts = ly.trajectory.map((pt) => ({ frame: pt.frameNumber, value: pt.opacity, confidence: ly.confidence }));

    editorLayers.push({
      id: `re-layer-${ly.id}`,
      name: `${ly.name} [${ly.category}]`,
      type: ly.cutoutUrl ? 'raster' : 'shape',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: ly.category === 'effect' ? 'screen' : 'normal',
      parentId: null,
      colorTag: ly.category === 'background' ? '#3B6D5F' : '#C9AD7D',
      fill: '#292E36',
      width: w,
      height: h,
      imageSrc: ly.cutoutUrl || undefined,
      transform: {
        x,
        y,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: 1,
      },
      effects: ly.category === 'effect' ? [{ id: `eff-${ly.id}`, name: 'Extracted Glow', type: 'glow', enabled: true, intensity: 0.6 }] : [],
      keyframes: {
        x: xPts.length >= 2 ? pruneAndSmoothKeyframes(xPts, 2) : undefined,
        y: yPts.length >= 2 ? pruneAndSmoothKeyframes(yPts, 2) : undefined,
        opacity: opPts.length >= 2 ? pruneAndSmoothKeyframes(opPts, 0.05) : undefined,
      },
    });
  }

  return {
    name: `RE: ${fileName.replace(/\.[^.]+$/, '')}`,
    backgroundColor: '#141518',
    layers: editorLayers,
  };
}

function updateJobRow(jobId: string, fields: Record<string, string | number | null>) {
  const db = getServiceDb('ai_workflows');
  const keys = Object.keys(fields);
  const sets = keys.map((k) => `${k} = ?`).join(', ');
  const values = keys.map((k) => fields[k]);
  db.prepare(`UPDATE reverse_eng_jobs SET ${sets}, updated_at = ? WHERE id = ?`).run(
    ...values,
    new Date().toISOString(),
    jobId
  );
}

function checkPaused(jobId: string): boolean {
  const db = getServiceDb('ai_workflows');
  const row = db.prepare('SELECT pause_requested FROM reverse_eng_jobs WHERE id = ?').get(jobId) as { pause_requested: number } | undefined;
  return Boolean(row?.pause_requested);
}

export async function runReverseEngineeringAnalysis(params: {
  jobId: string;
  sessionId: string;
  language: 'en' | 'fa';
}) {
  const check = assertJobOwnership(params.jobId, params.sessionId);
  if (!check.ok) return check;
  const row = check.row;
  if (row.status === 'cleaned') {
    return { ok: false as const, status: 410, code: 'job_cleaned', error: 'Temporary source media has already been purged.' };
  }

  const jobDir = resolveJobDir(params.jobId);
  const meta: ReVideoMetadata = JSON.parse(row.metadata_json || '{}');
  const language = params.language === 'fa' ? 'fa' : 'en';

  const gwRes = await executeThroughGateway({
    agentId: 'agent-studio-director',
    requestedBy: `re:${sanitizeSessionId(params.sessionId)}`,
    operationType: 'execute',
    tier: 'tier1_read',
    toolOrResource: 're:analyze_animation',
    databaseTarget: 'ai_workflows',
    tableTarget: 'reverse_eng_jobs',
    payload: { jobId: params.jobId, framesCount: meta.sampledFrames?.length || 0 },
    executor: async () => {
      const ai = getGeminiClient();
      if (!ai) {
        return {
          ok: false as const,
          status: 503,
          code: 'ai_not_configured',
          error: 'Reverse Engineering AI vision service is not configured on the server (missing GEMINI_API_KEY).',
        };
      }

      updateJobRow(params.jobId, { status: 'running', stage: 'vision_decomposition', progress_pct: 40, pause_requested: 0, error_text: null });
      emitInfraEvent('re_progress', { jobId: params.jobId, stage: 'vision_decomposition', progressPct: 40 });

      if (checkPaused(params.jobId)) {
        updateJobRow(params.jobId, { status: 'paused', stage: 'vision_decomposition' });
        return { ok: true as const, paused: true, job: serializeJob(getServiceDb('ai_workflows').prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(params.jobId)) };
      }

      const frameParts: any[] = [];
      for (const sf of meta.sampledFrames) {
        const fp = path.join(jobDir, sf.fileName);
        if (fs.existsSync(fp)) {
          frameParts.push({
            text: `Sample Frame Index ${sf.index} (video frameNumber=${sf.frameNumber}, t=${sf.timestampSec}s, sceneCut=${sf.isSceneCut}):`,
          });
          frameParts.push({
            inlineData: {
              mimeType: 'image/jpeg',
              data: fs.readFileSync(fp).toString('base64'),
            },
          });
        }
      }

      const langDirective =
        language === 'fa'
          ? '\nWrite sceneSummary, visualStyle, character descriptions, bodyParts, visualTraits, primaryAction, overlapWarnings, layer visualDescription, occlusionNote, and limitations in natural fluent Persian (فارسی). Keep technical enums (cycleType, category, depthPlane, id) strictly in English.'
          : '\nWrite all descriptive text clearly in English.';

      const instruction = `You are Kinetix AI Animation Reverse Engineering Engine.
Inspect the chronological video frames of an animation (${meta.width}x${meta.height}, ${meta.fps} fps, ${meta.totalFrames} total frames, ${meta.durationSec}s).
Your mission is to perform accurate, honest visual decomposition and motion reconstruction WITHOUT fabricating certainty where frames are blurred, occluded, or overlapping.

Rules:
1. Identify every distinct character across the frames with persistent IDs ("char-1", "char-2", ...). Track them frame-by-frame across ALL provided sample frame indices (0..${meta.sampledFrames.length - 1}).
2. For each character, specify visual traits (clothing, hair, hex palette), body parts (head, torso, leftArm, rightArm, leftLeg, rightLeg), normalized bounding box [ymin, xmin, ymax, xmax] in 0..1000 space per sampled frame, rotation/scale estimates, pose limb angles in degrees (-180..180), facial expression, bestFrameIndex (clearest un-occluded frame), repeating motion pattern (cycleType, cyclePeriodFrames), and overlap/occlusion/motion-blur warnings.
3. Decompose non-character layers as well: background, environment elements, moving objects, graphic elements, effects — each with depthPlane (background/midground/foreground), normalized bbox [ymin, xmin, ymax, xmax] in 0..1000 space, bestFrameIndex, confidence, occlusionNote, and motion samples.
4. Provide an honest overallConfidence (0..1) and list concrete extraction limitations in "limitations".
${langDirective}`;

      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: MODEL,
            contents: [...frameParts, { text: 'Analyze these animation frames and output complete reverse engineering structured JSON.' }],
            config: {
            systemInstruction: instruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                visualStyle: { type: Type.STRING },
                animationType: { type: Type.STRING },
                sceneSummary: { type: Type.STRING },
                overallConfidence: { type: Type.NUMBER },
                limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
                characters: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      name: { type: Type.STRING },
                      role: { type: Type.STRING },
                      confidence: { type: Type.NUMBER },
                      bestFrameIndex: { type: Type.INTEGER },
                      clothing: { type: Type.STRING },
                      hair: { type: Type.STRING },
                      palette: { type: Type.ARRAY, items: { type: Type.STRING } },
                      distinctiveFeatures: { type: Type.STRING },
                      headDesc: { type: Type.STRING },
                      torsoDesc: { type: Type.STRING },
                      leftArmDesc: { type: Type.STRING },
                      rightArmDesc: { type: Type.STRING },
                      leftLegDesc: { type: Type.STRING },
                      rightLegDesc: { type: Type.STRING },
                      primaryAction: { type: Type.STRING },
                      cycleType: { type: Type.STRING },
                      cyclePeriodFrames: { type: Type.INTEGER },
                      startFrame: { type: Type.INTEGER },
                      endFrame: { type: Type.INTEGER },
                      avgVelocityPxPerSec: { type: Type.NUMBER },
                      dominantDirection: { type: Type.STRING },
                      overlapWarnings: { type: Type.ARRAY, items: { type: Type.STRING } },
                      tracking: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            frameIndex: { type: Type.INTEGER },
                            visible: { type: Type.BOOLEAN },
                            occluded: { type: Type.BOOLEAN },
                            ymin: { type: Type.NUMBER },
                            xmin: { type: Type.NUMBER },
                            ymax: { type: Type.NUMBER },
                            xmax: { type: Type.NUMBER },
                            rotationDeg: { type: Type.NUMBER },
                            scale: { type: Type.NUMBER },
                            headAngle: { type: Type.NUMBER },
                            torsoTilt: { type: Type.NUMBER },
                            leftArmAngle: { type: Type.NUMBER },
                            rightArmAngle: { type: Type.NUMBER },
                            leftLegAngle: { type: Type.NUMBER },
                            rightLegAngle: { type: Type.NUMBER },
                            expression: { type: Type.STRING },
                          },
                          required: ['frameIndex', 'visible', 'ymin', 'xmin', 'ymax', 'xmax'],
                        },
                      },
                    },
                    required: ['id', 'name', 'confidence', 'tracking'],
                  },
                },
                layers: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      name: { type: Type.STRING },
                      category: { type: Type.STRING },
                      depthPlane: { type: Type.STRING },
                      confidence: { type: Type.NUMBER },
                      bestFrameIndex: { type: Type.INTEGER },
                      ymin: { type: Type.NUMBER },
                      xmin: { type: Type.NUMBER },
                      ymax: { type: Type.NUMBER },
                      xmax: { type: Type.NUMBER },
                      visualDescription: { type: Type.STRING },
                      occlusionNote: { type: Type.STRING },
                      trajectory: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            frameIndex: { type: Type.INTEGER },
                            ymin: { type: Type.NUMBER },
                            xmin: { type: Type.NUMBER },
                            ymax: { type: Type.NUMBER },
                            xmax: { type: Type.NUMBER },
                            rotationDeg: { type: Type.NUMBER },
                            opacity: { type: Type.NUMBER },
                          },
                          required: ['frameIndex', 'ymin', 'xmin', 'ymax', 'xmax'],
                        },
                      },
                    },
                    required: ['id', 'name', 'category', 'depthPlane', 'confidence'],
                  },
                },
              },
              required: ['visualStyle', 'animationType', 'sceneSummary', 'overallConfidence', 'characters', 'layers'],
            },
          },
        }), RE_AI_TIMEOUT_MS, 'Reverse engineering vision analysis');

        if (checkPaused(params.jobId)) {
          updateJobRow(params.jobId, { status: 'paused', stage: 'cutout_masks', progress_pct: 65 });
          return { ok: true as const, paused: true, job: serializeJob(getServiceDb('ai_workflows').prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(params.jobId)) };
        }

        updateJobRow(params.jobId, { stage: 'cutout_masks', progress_pct: 72 });
        emitInfraEvent('re_progress', { jobId: params.jobId, stage: 'cutout_masks', progressPct: 72 });

        const raw = JSON.parse((response.text ?? '{}').trim());
        const stageW = 960;
        const stageH = Math.round((meta.height / Math.max(1, meta.width)) * 960);

        const rawChars: any[] = Array.isArray(raw.characters) ? raw.characters : [];
        const characters: ReExtractedCharacter[] = [];

        for (let ci = 0; ci < rawChars.length; ci++) {
          const rc = rawChars[ci];
          const chId = String(rc.id || `char-${ci + 1}`).replace(/[^a-zA-Z0-9_-]/g, '');
          const trackingRaw: any[] = Array.isArray(rc.tracking) ? rc.tracking : [];
          const tracking: ReCharacterTrackingPoint[] = trackingRaw.map((tp) => {
            const idx = clamp(Math.round(numOr(tp.frameIndex, 0)), 0, meta.sampledFrames.length - 1);
            const sf = meta.sampledFrames[idx];
            const ymin = clamp(numOr(tp.ymin, 150), 0, 980);
            const xmin = clamp(numOr(tp.xmin, 300), 0, 980);
            const ymax = clamp(numOr(tp.ymax, 850), ymin + 20, 1000);
            const xmax = clamp(numOr(tp.xmax, 700), xmin + 20, 1000);
            return {
              frameIndex: idx,
              frameNumber: sf.frameNumber,
              visible: tp.visible !== false,
              occluded: Boolean(tp.occluded),
              bbox: [ymin, xmin, ymax, xmax],
              rotationDeg: clamp(numOr(tp.rotationDeg, 0), -180, 180),
              scale: clamp(numOr(tp.scale, 1), 0.1, 4),
              pose: {
                headAngle: clamp(numOr(tp.headAngle, 0), -90, 90),
                torsoTilt: clamp(numOr(tp.torsoTilt, 0), -90, 90),
                leftArmAngle: clamp(numOr(tp.leftArmAngle, -25), -180, 180),
                rightArmAngle: clamp(numOr(tp.rightArmAngle, 25), -180, 180),
                leftLegAngle: clamp(numOr(tp.leftLegAngle, 10), -180, 180),
                rightLegAngle: clamp(numOr(tp.rightLegAngle, -10), -180, 180),
              },
              expression: String(tp.expression || 'Neutral'),
            };
          });

          const bestIdx = clamp(Math.round(numOr(rc.bestFrameIndex, 0)), 0, meta.sampledFrames.length - 1);
          const bestTrack = tracking.find((t) => t.frameIndex === bestIdx) || tracking[0];
          const bestBbox: [number, number, number, number] = bestTrack?.bbox || [150, 300, 850, 700];
          const bestFrame = meta.sampledFrames[bestIdx];

          const cutout = await cropFrameCutout(
            params.jobId,
            jobDir,
            bestFrame.fileName,
            bestBbox,
            `cutout_${chId}.png`
          );

          characters.push({
            id: chId,
            name: String(rc.name || `Character ${ci + 1}`),
            role: String(rc.role || 'Subject'),
            confidence: Number(clamp(numOr(rc.confidence, 0.8), 0, 1).toFixed(2)),
            cutoutFileName: cutout?.fileName || null,
            cutoutUrl: cutout?.url || null,
            maskSvgPath: buildMaskSvgPathFromBbox(bestBbox),
            bestFrameIndex: bestIdx,
            visualTraits: {
              clothing: String(rc.clothing || ''),
              hair: String(rc.hair || ''),
              palette: Array.isArray(rc.palette) ? rc.palette.slice(0, 5).map(String) : ['#89A2CE'],
              distinctiveFeatures: String(rc.distinctiveFeatures || ''),
            },
            bodyParts: {
              head: String(rc.headDesc || 'Detected'),
              torso: String(rc.torsoDesc || 'Detected'),
              leftArm: String(rc.leftArmDesc || 'Detected'),
              rightArm: String(rc.rightArmDesc || 'Detected'),
              leftLeg: String(rc.leftLegDesc || 'Detected'),
              rightLeg: String(rc.rightLegDesc || 'Detected'),
            },
            motionPattern: {
              primaryAction: String(rc.primaryAction || 'Motion'),
              cycleType: ['walk', 'run', 'idle', 'jump', 'gesture', 'flight', 'custom'].includes(rc.cycleType) ? rc.cycleType : 'custom',
              cyclePeriodFrames: Math.max(4, Math.round(numOr(rc.cyclePeriodFrames, meta.fps))),
              startFrame: clamp(Math.round(numOr(rc.startFrame, 0)), 0, meta.totalFrames),
              endFrame: clamp(Math.round(numOr(rc.endFrame, meta.totalFrames)), 1, meta.totalFrames),
              avgVelocityPxPerSec: Number(clamp(numOr(rc.avgVelocityPxPerSec, 60), 0, 5000).toFixed(1)),
              dominantDirection: String(rc.dominantDirection || 'Horizontal'),
            },
            overlapWarnings: Array.isArray(rc.overlapWarnings) ? rc.overlapWarnings.slice(0, 6).map(String) : [],
            tracking,
          });
        }

        const rawLayers: any[] = Array.isArray(raw.layers) ? raw.layers : [];
        const layers: ReDecomposedLayer[] = [];

        for (let li = 0; li < rawLayers.length; li++) {
          const rl = rawLayers[li];
          const lyId = String(rl.id || `layer-${li + 1}`).replace(/[^a-zA-Z0-9_-]/g, '');
          const cat = ['character', 'moving_object', 'background', 'environment', 'graphic_element', 'effect'].includes(rl.category)
            ? rl.category
            : 'moving_object';
          const depth = ['background', 'midground', 'foreground'].includes(rl.depthPlane) ? rl.depthPlane : 'midground';
          const bbox: [number, number, number, number] = [
            clamp(numOr(rl.ymin, cat === 'background' ? 0 : 200), 0, 980),
            clamp(numOr(rl.xmin, cat === 'background' ? 0 : 200), 0, 980),
            clamp(numOr(rl.ymax, cat === 'background' ? 1000 : 800), 20, 1000),
            clamp(numOr(rl.xmax, cat === 'background' ? 1000 : 800), 20, 1000),
          ];
          const bestIdx = clamp(Math.round(numOr(rl.bestFrameIndex, 0)), 0, meta.sampledFrames.length - 1);
          const bestFrame = meta.sampledFrames[bestIdx];
          const cutout = await cropFrameCutout(
            params.jobId,
            jobDir,
            bestFrame.fileName,
            bbox,
            `layer_${lyId}.png`
          );

          const conf = Number(clamp(numOr(rl.confidence, 0.78), 0, 1).toFixed(2));
          const rawTraj: any[] = Array.isArray(rl.trajectory) ? rl.trajectory : [];
          const trajectory = rawTraj.map((pt) => {
            const idx = clamp(Math.round(numOr(pt.frameIndex, 0)), 0, meta.sampledFrames.length - 1);
            const sf = meta.sampledFrames[idx];
            const tb: [number, number, number, number] = [
              clamp(numOr(pt.ymin, bbox[0]), 0, 980),
              clamp(numOr(pt.xmin, bbox[1]), 0, 980),
              clamp(numOr(pt.ymax, bbox[2]), 20, 1000),
              clamp(numOr(pt.xmax, bbox[3]), 20, 1000),
            ];
            const c = buildStageCoordinates(tb, stageW, stageH);
            return {
              frameNumber: sf.frameNumber,
              x: c.x,
              y: c.y,
              scaleX: 1,
              scaleY: 1,
              rotation: clamp(numOr(pt.rotationDeg, 0), -180, 180),
              opacity: Number(clamp(numOr(pt.opacity, 1), 0, 1).toFixed(2)),
              isEstimated: true as const,
              confidence: conf,
            };
          });

          layers.push({
            id: lyId,
            name: String(rl.name || `Layer ${li + 1}`),
            category: cat,
            depthPlane: depth,
            confidence: conf,
            cutoutFileName: cutout?.fileName || null,
            cutoutUrl: cutout?.url || null,
            maskSvgPath: buildMaskSvgPathFromBbox(bbox),
            bestFrameIndex: bestIdx,
            bbox,
            visualDescription: String(rl.visualDescription || ''),
            occlusionNote: String(rl.occlusionNote || ''),
            trajectory,
          });
        }

        updateJobRow(params.jobId, { stage: 'reconstruction', progress_pct: 90 });
        emitInfraEvent('re_progress', { jobId: params.jobId, stage: 'reconstruction', progressPct: 90 });

        const editableScene = buildEditableSceneFromAnalysis(row.file_name, meta, characters, layers);

        const result: ReAnalysisResult = {
          overview: {
            visualStyle: String(raw.visualStyle || '2D Animation'),
            animationType: String(raw.animationType || '2D'),
            sceneSummary: String(raw.sceneSummary || ''),
            overallConfidence: Number(clamp(numOr(raw.overallConfidence, 0.8), 0, 1).toFixed(2)),
            limitations: Array.isArray(raw.limitations) ? raw.limitations.slice(0, 8).map(String) : [],
          },
          characters,
          layers,
          estimatedTimeline: {
            fps: meta.fps,
            totalFrames: meta.totalFrames,
            canvasWidth: stageW,
            canvasHeight: stageH,
            isEstimatedNotice:
              language === 'fa'
                ? 'تمامی کی‌فریم‌ها و مسیرهای حرکتی بر اساس تحلیل بینایی فریم‌ها تخمین زده شده‌اند و پیش از خروجی نهایی در Timeline قابل بازبینی و ویرایش هستند.'
                : 'All reconstructed keyframes and motion paths are estimated from frame analysis and can be validated and refined directly in the Timeline.',
          },
          editableScene,
        };

        updateJobRow(params.jobId, {
          status: 'completed',
          stage: 'done',
          progress_pct: 100,
          result_json: JSON.stringify(result),
        });

        emitInfraEvent('re_progress', { jobId: params.jobId, stage: 'done', progressPct: 100 });
        writeAuditLog(params.sessionId, 'studio_user', 're.analyze_complete', params.jobId, 'success', `${characters.length} chars, ${layers.length} layers`);

        const updatedRow = getServiceDb('ai_workflows').prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(params.jobId);
        return { ok: true as const, job: serializeJob(updatedRow) };
      } catch (err: any) {
        updateJobRow(params.jobId, { status: 'failed', error_text: err?.message || 'Reverse engineering vision failed.' });
        return {
          ok: false as const,
          status: 502,
          code: 'ai_error',
          error: err?.message || 'Animation reverse engineering analysis failed.',
        };
      }
    },
  });

  if (!gwRes.ok) {
    return { ok: false as const, status: gwRes.status, code: gwRes.code, error: gwRes.error };
  }
  return gwRes.data;
}

export function setReverseEngineeringPause(jobId: string, sessionId: string, pause: boolean) {
  const check = assertJobOwnership(jobId, sessionId);
  if (!check.ok) return check;
  updateJobRow(jobId, {
    pause_requested: pause ? 1 : 0,
    status: pause ? 'paused' : check.row.status,
  });
  const row = getServiceDb('ai_workflows').prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(jobId);
  return { ok: true as const, job: serializeJob(row) };
}

export async function refineCharacterMaskCutout(params: {
  jobId: string;
  sessionId: string;
  characterId: string;
  bbox: [number, number, number, number];
  frameIndex?: number;
}) {
  const check = assertJobOwnership(params.jobId, params.sessionId);
  if (!check.ok) return check;
  const row = check.row;
  const meta: ReVideoMetadata = JSON.parse(row.metadata_json || '{}');
  const result: ReAnalysisResult | null = row.result_json ? JSON.parse(row.result_json) : null;
  if (!result) return { ok: false as const, status: 400, code: 'not_analyzed', error: 'Job has not been analyzed yet.' };

  const charIdx = result.characters.findIndex((c) => c.id === params.characterId);
  if (charIdx < 0) return { ok: false as const, status: 404, code: 'not_found', error: 'Character not found.' };

  const ch = result.characters[charIdx];
  const frameIdx = clamp(Math.round(params.frameIndex ?? ch.bestFrameIndex), 0, meta.sampledFrames.length - 1);
  const sf = meta.sampledFrames[frameIdx];
  const bbox: [number, number, number, number] = [
    clamp(params.bbox[0], 0, 980),
    clamp(params.bbox[1], 0, 980),
    clamp(params.bbox[2], params.bbox[0] + 20, 1000),
    clamp(params.bbox[3], params.bbox[1] + 20, 1000),
  ];

  const jobDir = resolveJobDir(params.jobId);
  const outName = `cutout_${ch.id}_v${Date.now().toString(36)}.png`;
  const cutout = await cropFrameCutout(params.jobId, jobDir, sf.fileName, bbox, outName);

  ch.bestFrameIndex = frameIdx;
  ch.maskSvgPath = buildMaskSvgPathFromBbox(bbox);
  if (cutout) {
    ch.cutoutFileName = cutout.fileName;
    ch.cutoutUrl = cutout.url;
  }
  if (ch.tracking[0]) ch.tracking[0].bbox = bbox;
  result.editableScene = buildEditableSceneFromAnalysis(row.file_name, meta, result.characters, result.layers);

  updateJobRow(params.jobId, { result_json: JSON.stringify(result) });
  const updated = getServiceDb('ai_workflows').prepare('SELECT * FROM reverse_eng_jobs WHERE id = ?').get(params.jobId);
  return { ok: true as const, job: serializeJob(updated) };
}

export async function generateReferenceBasedAnimation(params: {
  jobId: string;
  sessionId: string;
  sourceCharacterId: string;
  newCharacterName: string;
  replacementMode: 'studio-rig' | 'restyle-ai' | 'extracted-cutout';
  characterColor?: string;
  secondaryColor?: string;
  backgroundStyle?: string;
  backgroundColor?: string;
  speedMultiplier?: number;
  loopMotion?: boolean;
  trimStartRatio?: number;
  trimEndRatio?: number;
  language?: 'en' | 'fa';
}) {
  const check = assertJobOwnership(params.jobId, params.sessionId);
  if (!check.ok) return check;
  const row = check.row;
  const meta: ReVideoMetadata = JSON.parse(row.metadata_json || '{}');
  const result: ReAnalysisResult | null = row.result_json ? JSON.parse(row.result_json) : null;
  if (!result) return { ok: false as const, status: 400, code: 'not_analyzed', error: 'Analyze the video before generating reference animation.' };

  const gwRes = await executeThroughGateway({
    agentId: 'agent-studio-director',
    requestedBy: `re:${sanitizeSessionId(params.sessionId)}`,
    operationType: 'execute',
    tier: 'tier1_read',
    toolOrResource: 're:reanimate',
    databaseTarget: 'ai_workflows',
    tableTarget: 'reverse_eng_jobs',
    payload: { jobId: params.jobId, sourceCharacterId: params.sourceCharacterId, mode: params.replacementMode },
    executor: async () => {
      const sourceChar =
        result.characters.find((c) => c.id === params.sourceCharacterId) || result.characters[0];
      if (!sourceChar) {
        return { ok: false as const, status: 400, code: 'no_character', error: 'No extracted character found in this job.' };
      }

      const speed = clamp(numOr(params.speedMultiplier, 1), 0.25, 3.0);
      const startRatio = clamp(numOr(params.trimStartRatio, 0), 0, 0.9);
      const endRatio = clamp(numOr(params.trimEndRatio, 1), startRatio + 0.1, 1);
      const stageW = result.estimatedTimeline.canvasWidth;
      const stageH = result.estimatedTimeline.canvasHeight;

      const minF = Math.round(meta.totalFrames * startRatio);
      const maxF = Math.round(meta.totalFrames * endRatio);
      const filteredTracking = sourceChar.tracking.filter(
        (t) => t.visible && t.frameNumber >= minF && t.frameNumber <= maxF
      );
      const basePoints = filteredTracking.length > 0 ? filteredTracking : sourceChar.tracking;

      const xPts = basePoints.map((t) => {
        const c = buildStageCoordinates(t.bbox, stageW, stageH);
        return { frame: Math.max(0, Math.round((t.frameNumber - minF) / speed)), value: c.x, confidence: sourceChar.confidence };
      });
      const yPts = basePoints.map((t) => {
        const c = buildStageCoordinates(t.bbox, stageW, stageH);
        return { frame: Math.max(0, Math.round((t.frameNumber - minF) / speed)), value: c.y, confidence: sourceChar.confidence };
      });
      const rotPts = basePoints.map((t) => ({
        frame: Math.max(0, Math.round((t.frameNumber - minF) / speed)),
        value: t.rotationDeg,
        confidence: sourceChar.confidence,
      }));
      const scalePts = basePoints.map((t) => ({
        frame: Math.max(0, Math.round((t.frameNumber - minF) / speed)),
        value: t.scale,
        confidence: sourceChar.confidence,
      }));

      if (params.loopMotion && xPts.length >= 2) {
        const endLoopF = Math.max(xPts[xPts.length - 1].frame + 6, Math.round((maxF - minF) / speed));
        xPts.push({ frame: endLoopF, value: xPts[0].value, confidence: sourceChar.confidence });
        yPts.push({ frame: endLoopF, value: yPts[0].value, confidence: sourceChar.confidence });
        rotPts.push({ frame: endLoopF, value: rotPts[0].value, confidence: sourceChar.confidence });
      }

      const newTotalFrames = Math.max(24, Math.round((maxF - minF) / speed) + (params.loopMotion ? 6 : 0));
      const newLayers: any[] = [];

      const charColor = params.characterColor || '#89A2CE';
      const firstPt = basePoints[0];
      const pose0 = firstPt?.pose || {
        headAngle: 0,
        torsoTilt: 0,
        leftArmAngle: -25,
        rightArmAngle: 25,
        leftLegAngle: 10,
        rightLegAngle: -10,
      };

      let customVectorShapes: { d: string; fill: string; opacity: number }[] | undefined;
      if (params.replacementMode === 'restyle-ai') {
        const ai = getGeminiClient();
        if (ai) {
          try {
            const bgRes = await withTimeout(
              ai.models.generateContent({
                model: MODEL,
                contents: JSON.stringify({
                  characterName: params.newCharacterName,
                  style: params.backgroundStyle || 'Clean flat studio scene',
                  primaryColor: charColor,
                  secondaryColor: params.secondaryColor || '#4B6B9B',
                }),
                config: {
                  systemInstruction:
                    'Generate a stylized vector backdrop SVG composition in 960x540 space using 4-10 clean SVG <path d> elements (M/L/C/Z only) matching the requested style and colors.',
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      skyTop: { type: Type.STRING },
                      skyBottom: { type: Type.STRING },
                      shapes: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            d: { type: Type.STRING },
                            fill: { type: Type.STRING },
                            opacity: { type: Type.NUMBER },
                          },
                          required: ['d', 'fill', 'opacity'],
                        },
                      },
                    },
                    required: ['skyTop', 'skyBottom', 'shapes'],
                  },
                },
              }),
              RE_AI_TIMEOUT_MS,
              'Reverse engineering backdrop synthesis'
            );
            const parsedBg = JSON.parse((bgRes.text ?? '{}').trim());
            if (Array.isArray(parsedBg.shapes) && parsedBg.shapes.length > 0) {
              customVectorShapes = parsedBg.shapes.slice(0, 16);
              newLayers.push({
                id: `re-new-bg-${Date.now().toString(36)}`,
                name: params.backgroundStyle || 'Re-styled Reference Backdrop',
                type: 'vector',
                visible: true,
                locked: true,
                solo: false,
                opacity: 1,
                blendMode: 'normal',
                parentId: null,
                colorTag: '#3B6D5F',
                width: stageW,
                height: stageH,
                gradientStops: [parsedBg.skyTop || '#202329', parsedBg.skyBottom || '#292E36'],
                vectorShapes: customVectorShapes,
                transform: { x: stageW / 2, y: stageH / 2, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
                effects: [],
                keyframes: {},
              });
            }
          } catch {
            /* fall back to styled solid backdrop below */
          }
        }
      }

      if (!customVectorShapes) {
        newLayers.push({
          id: `re-new-bg-${Date.now().toString(36)}`,
          name: params.backgroundStyle || 'New Studio Backdrop',
          type: 'shape',
          shapeSubtype: 'rect',
          visible: true,
          locked: true,
          solo: false,
          opacity: 1,
          blendMode: 'normal',
          parentId: null,
          colorTag: '#3B6D5F',
          fill: params.backgroundColor || '#1C212B',
          width: stageW,
          height: stageH,
          transform: { x: stageW / 2, y: stageH / 2, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
          effects: [],
          keyframes: {},
        });
      }

      // Build the target re-animated Character layer inheriting the exact extracted motion pattern
      newLayers.unshift({
        id: `re-new-char-${Date.now().toString(36)}`,
        name: params.newCharacterName || `${sourceChar.name} (Re-Animated)`,
        type: 'character',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        blendMode: 'normal',
        parentId: null,
        colorTag: charColor,
        fill: charColor,
        width: 160,
        height: 256,
        imageSrc: params.replacementMode === 'extracted-cutout' ? sourceChar.cutoutUrl || undefined : undefined,
        transform: {
          x: xPts[0]?.value ?? stageW / 2,
          y: yPts[0]?.value ?? stageH / 2,
          scaleX: scalePts[0]?.value ?? 1,
          scaleY: scalePts[0]?.value ?? 1,
          rotation: rotPts[0]?.value ?? 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 1,
        },
        rig: {
          activePose: `Inherited: ${sourceChar.motionPattern.primaryAction}`,
          currentPhoneme: 'Rest',
          bones: [
            { id: 'bone-torso', name: 'Torso', parentId: null, length: 60, restAngle: 0, currentAngle: pose0.torsoTilt, color: charColor },
            { id: 'bone-head', name: 'Head', parentId: 'bone-torso', length: 34, restAngle: 0, currentAngle: pose0.headAngle, color: params.secondaryColor || '#B194BF' },
            { id: 'bone-arm-l', name: 'Left Arm', parentId: 'bone-torso', length: 48, restAngle: -30, currentAngle: pose0.leftArmAngle, color: '#85AFA1' },
            { id: 'bone-arm-r', name: 'Right Arm', parentId: 'bone-torso', length: 48, restAngle: 30, currentAngle: pose0.rightArmAngle, color: '#85AFA1' },
            { id: 'bone-leg-l', name: 'Left Leg', parentId: 'bone-torso', length: 56, restAngle: 12, currentAngle: pose0.leftLegAngle, color: '#C9AD7D' },
            { id: 'bone-leg-r', name: 'Right Leg', parentId: 'bone-torso', length: 56, restAngle: -12, currentAngle: pose0.rightLegAngle, color: '#C9AD7D' },
          ],
          joints: [],
        },
        effects: [],
        keyframes: {
          x: pruneAndSmoothKeyframes(xPts, 2),
          y: pruneAndSmoothKeyframes(yPts, 2),
          rotation: pruneAndSmoothKeyframes(rotPts, 1.5),
          scaleX: pruneAndSmoothKeyframes(scalePts, 0.04),
          scaleY: pruneAndSmoothKeyframes(scalePts, 0.04),
        },
      });

      writeAuditLog(params.sessionId, 'studio_user', 're.reanimate', params.jobId, 'success', `${sourceChar.name} -> ${params.newCharacterName} @ ${speed}x`);
      return {
        ok: true as const,
        reanimatedScene: {
          name: `New: ${params.newCharacterName || sourceChar.name}`,
          fps: meta.fps,
          totalFrames: newTotalFrames,
          loop: Boolean(params.loopMotion),
          sourceCharacterName: sourceChar.name,
          inheritedPattern: sourceChar.motionPattern,
          speedMultiplier: speed,
          layers: newLayers,
        },
      };
    },
  });

  if (!gwRes.ok) {
    return { ok: false as const, status: gwRes.status, code: gwRes.code, error: gwRes.error };
  }
  return gwRes.data;
}

export function purgeReverseEngineeringJob(jobId: string, sessionId: string) {
  const check = assertJobOwnership(jobId, sessionId);
  if (!check.ok) return check;
  const jobDir = resolveJobDir(jobId);
  if (fs.existsSync(jobDir)) {
    fs.rmSync(jobDir, { recursive: true, force: true });
  }
  const db = getServiceDb('ai_workflows');
  db.prepare("UPDATE reverse_eng_jobs SET status = 'cleaned', updated_at = ? WHERE id = ?").run(
    new Date().toISOString(),
    jobId
  );
  writeAuditLog(sessionId, 'studio_user', 're.purge_media', jobId, 'success', 'Temporary source video and frames deleted');
  return { ok: true as const };
}
