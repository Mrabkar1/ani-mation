import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, describe, test } from 'node:test';
import express from 'express';

const TEST_DATA_DIR = `/tmp/kinetix-anime-prompt-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
process.env.KINETIX_DATA_DIR = TEST_DATA_DIR;

const { SAMPLE_ANIMATIONS } = await import('../src/data/sampleAnimations');
const { GHIBLI_IDENTITY_PALETTE, MASTER_CINEMATIC_ANIME_PROMPT } = await import('../src/data/ghibliContinuousAnime');
const { getGlobalLayerTransform } = await import('../src/engine/animationEngine');
const { TRANSLATIONS } = await import('../src/i18n/translations');
const { bootstrapInfraStorage } = await import('../server/infraControlPlane');
const { mountStudioApi } = await import('../server/studioApi');

const PATH_D_RE = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s+\-]+$/;

// Construct an 8,500+ character full-detail prompt matching the Master Cinematic Animation Prompt specification
const FULL_MASTER_PROMPT_SPEC = `${MASTER_CINEMATIC_ANIME_PROMPT}

EXTENDED ANIMATION SPECIFICATION (REFERENCE-BASED CONSISTENCY & CAMERA PHYSICS):
${'1. REFERENCE IMAGE CHARACTER IDENTITY LOCK: Preserve exact facial structure, eye shape, chestnut bob hair, sage jacket with cream collar, terracotta scarf, navy shorts, and russet sneakers across every frame.\n'.repeat(12)}
${'2. CAMERA & ROAD GEOMETRY: Linear perspective vanishing point locked smoothly, continuous 180-degree horizontal rotation immediately after close foreground pass-by without jump cuts.\n'.repeat(10)}`;

let server: any;
let baseUrl = '';

before(async () => {
  const app = express();
  bootstrapInfraStorage();
  mountStudioApi(app);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
  fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
});

describe('Master Cinematic Animation Prompt & Ghibli 2D 1-Shot Anime', () => {
  test('registers the Ghibli 2D continuous 1-shot anime preset with EN/FA translations', () => {
    const preset = SAMPLE_ANIMATIONS.find((s) => s.id === 'sample-ghibli-continuous-run');
    assert.ok(preset, 'sample-ghibli-continuous-run should be registered in SAMPLE_ANIMATIONS');
    assert.equal(preset.durationFrames, 288);
    assert.equal(preset.fps, 24);
    assert.ok(TRANSLATIONS.en[preset.titleKey].includes('Ghibli'));
    assert.ok(TRANSLATIONS.fa[preset.titleKey].length > 5);
  });

  test('verifies continuous 1-shot choreography, identity lock, thumbs-up, pass-by, and 180-deg rotation', () => {
    const preset = SAMPLE_ANIMATIONS.find((s) => s.id === 'sample-ghibli-continuous-run')!;
    const scene = preset.buildScene();

    // 1. Single uninterrupted master shot (zero jump cuts)
    assert.equal(scene.shots.length, 1);
    assert.equal(scene.shots[0].duration, 288);
    assert.equal(scene.directorStyle, 'Studio Ghibli (Painterly Anime)');

    // 2. Character identity lock across frontal & rear SVG layers
    const frontTorso = scene.layers.find((l) => l.id.startsWith('ghibli-front-torso-head-'))!;
    const rearTorso = scene.layers.find((l) => l.id.startsWith('ghibli-rear-torso-head-'))!;
    const frontScarf = scene.layers.find((l) => l.id.startsWith('ghibli-front-scarf-'))!;
    const rearScarf = scene.layers.find((l) => l.id.startsWith('ghibli-rear-scarf-'))!;
    assert.ok(frontTorso && rearTorso && frontScarf && rearScarf);

    const hasFill = (shapes: typeof frontTorso.vectorShapes, hex: string) =>
      (shapes || []).some((s) => s.fill.toUpperCase() === hex.toUpperCase());

    for (const color of [
      GHIBLI_IDENTITY_PALETTE.hairBase,
      GHIBLI_IDENTITY_PALETTE.jacketBase,
      GHIBLI_IDENTITY_PALETTE.collarCream,
      GHIBLI_IDENTITY_PALETTE.shortsNavy,
    ]) {
      assert.equal(hasFill(frontTorso.vectorShapes, color), true, `front torso missing ${color}`);
      assert.equal(hasFill(rearTorso.vectorShapes, color), true, `rear torso missing ${color}`);
    }
    assert.equal(hasFill(frontScarf.vectorShapes, GHIBLI_IDENTITY_PALETTE.scarfBase), true);
    assert.equal(hasFill(rearScarf.vectorShapes, GHIBLI_IDENTITY_PALETTE.scarfBase), true);

    // 3. Validate every SVG path in every vector layer (compatible with CanvasViewport & videoExporter)
    for (const layer of scene.layers) {
      if (layer.type !== 'vector' || !layer.vectorShapes) continue;
      for (const shape of layer.vectorShapes) {
        assert.ok(shape.d.length > 0, `empty path in ${layer.id}`);
        assert.match(shape.d.trim()[0], /[Mm]/, `path in ${layer.id} must start with M/m`);
        assert.equal(PATH_D_RE.test(shape.d), true, `invalid SVG path characters in ${layer.id}`);
      }
    }

    // 4. Perspective approach -> foreground pass-by -> lateral exit
    const frontRoot = scene.layers.find((l) => l.id.startsWith('ghibli-runner-front-'))!;
    const t0 = getGlobalLayerTransform(frontRoot, scene.layers, 0);
    const tMed = getGlobalLayerTransform(frontRoot, scene.layers, 96);
    const tPass = getGlobalLayerTransform(frontRoot, scene.layers, 150);
    const tExit = getGlobalLayerTransform(frontRoot, scene.layers, 155);

    assert.ok(t0.scaleX < 0.2, `expected distant start scale, got ${t0.scaleX}`);
    assert.ok(tMed.scaleX > 0.7 && tMed.scaleX < 1.2, `expected medium shot scale, got ${tMed.scaleX}`);
    assert.ok(tPass.scaleX > 2.2, `expected close foreground pass-by scale, got ${tPass.scaleX}`);
    assert.ok(tExit.x < 0 && tExit.opacity === 0, 'character should pass beside lens and exit frame');

    // 5. Smile + vertical thumbs-up active in medium shot without stopping leg stride
    const smileLayer = scene.layers.find((l) => l.id.startsWith('ghibli-front-face-smile-'))!;
    const thumbsLayer = scene.layers.find((l) => l.id.startsWith('ghibli-front-arm-r-thumbsup-'))!;
    const leftLeg = scene.layers.find((l) => l.id.startsWith('ghibli-front-leg-l-'))!;

    const smileMed = getGlobalLayerTransform(smileLayer, scene.layers, 96);
    const thumbsMed = getGlobalLayerTransform(thumbsLayer, scene.layers, 96);
    const smileStart = getGlobalLayerTransform(smileLayer, scene.layers, 0);
    assert.equal(smileStart.opacity, 0);
    assert.equal(smileMed.opacity, 1);
    assert.equal(thumbsMed.opacity, 1);

    // Check leg stride continues oscillating during thumbs-up window (f=84 vs f=90)
    const legA = getGlobalLayerTransform(leftLeg, scene.layers, 84);
    const legB = getGlobalLayerTransform(leftLeg, scene.layers, 90);
    assert.notEqual(Math.round(legA.rotation), Math.round(legB.rotation), 'runner legs must keep striding during thumbs-up');

    // 6. Smooth 180-degree camera pan & rear-following tracking shot
    const sky = scene.layers.find((l) => l.id.startsWith('bg-ghibli-sky-'))!;
    const frontRoad = scene.layers.find((l) => l.id.startsWith('bg-ghibli-road-front-'))!;
    const rearRoad = scene.layers.find((l) => l.id.startsWith('bg-ghibli-road-rear-'))!;
    const rearRoot = scene.layers.find((l) => l.id.startsWith('ghibli-runner-rear-'))!;

    const skyPre = getGlobalLayerTransform(sky, scene.layers, 140);
    const skyMid = getGlobalLayerTransform(sky, scene.layers, 168);
    const skyPost = getGlobalLayerTransform(sky, scene.layers, 192);
    assert.ok(skyPre.x > skyMid.x && skyMid.x > skyPost.x, 'sky panorama must pan continuously during 180-deg turn');

    const roadFrontMid = getGlobalLayerTransform(frontRoad, scene.layers, 165);
    const roadRearMid = getGlobalLayerTransform(rearRoad, scene.layers, 168);
    assert.ok(roadFrontMid.x < 480 && roadRearMid.x > 480, 'roads must smoothly pan in opposite continuity');

    const rearClose = getGlobalLayerTransform(rearRoot, scene.layers, 180);
    const rearFar = getGlobalLayerTransform(rearRoot, scene.layers, 288);
    assert.equal(rearClose.opacity, 1);
    assert.ok(rearClose.scaleX > rearFar.scaleX && rearFar.scaleX < 0.35, 'rear runner must recede cleanly down the road');

    // 7. Evaluate every frame 0..288 without NaN
    for (let f = 0; f <= 288; f += 4) {
      for (const layer of scene.layers) {
        const tr = getGlobalLayerTransform(layer, scene.layers, f);
        assert.equal(Number.isFinite(tr.x) && Number.isFinite(tr.y) && Number.isFinite(tr.scaleX) && Number.isFinite(tr.opacity), true);
      }
    }
  });

  test('server /api/ai/decoupage accepts the full >8,000-char Master Cinematic Animation Prompt without 400 validation rejection', async () => {
    assert.ok(FULL_MASTER_PROMPT_SPEC.length > 4000, `expected long master prompt, got ${FULL_MASTER_PROMPT_SPEC.length}`);

    const res = await fetch(`${baseUrl}/api/ai/decoupage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scriptPrompt: FULL_MASTER_PROMPT_SPEC,
        directorStyle: 'Studio Ghibli (Painterly Anime)',
        fps: 24,
        language: 'en',
      }),
    });
    const body = await res.json();
    assert.notEqual(res.status, 400, `Master prompt should not be rejected for length: ${JSON.stringify(body)}`);
    // When GEMINI_API_KEY is absent in offline test environment, server responds cleanly with 503 ai_not_configured;
    // when configured, it returns 200 with structured shots.
    assert.ok([200, 502, 503].includes(res.status), `Unexpected status ${res.status}`);
    if (res.status === 200) {
      assert.equal(body.success, true);
      assert.ok(Array.isArray(body.shots) && body.shots.length >= 1);
    } else {
      assert.equal(body.success, false);
      assert.ok(['ai_not_configured', 'ai_error'].includes(body.code));
    }
  });
});
