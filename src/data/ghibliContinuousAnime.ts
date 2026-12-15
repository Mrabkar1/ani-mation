import { AudioTrack, InterpolationType, Keyframe, Layer, Scene, Shot } from '../types/animation';

type VectorPathShape = NonNullable<Layer['vectorShapes']>[number];

/**
 * Authoritative Character Identity Palette locked identically across frontal,
 * close-pass-by, and 180-degree rear-following anime views.
 */
export const GHIBLI_IDENTITY_PALETTE = {
  ink: '#261A17',
  skin: '#F7D3B8',
  skinShadow: '#E5B496',
  blush: '#EE9B8C',
  hairBase: '#4B3027',
  hairHighlight: '#6E4A3E',
  eyeIris: '#3B2822',
  eyeWhite: '#FFFDF9',
  scarfBase: '#C84B3E',
  scarfShadow: '#9B3228',
  jacketBase: '#557D63',
  jacketShadow: '#3E604B',
  collarCream: '#F4EBDA',
  buttonGold: '#D4A857',
  shortsNavy: '#2C3A52',
  shortsShadow: '#1E283B',
  sockWhite: '#F6F2EA',
  sneakerRed: '#8E4B39',
  sneakerSole: '#EFE6D5',
} as const;

export const MASTER_CINEMATIC_ANIME_PROMPT = `MASTER CINEMATIC ANIMATION PROMPT
Reference-Based Character Animation | Japanese Anime | Continuous Camera Transition

PROJECT OBJECTIVE:
Create a professional, continuous Japanese 2D anime animation (Studio Ghibli-inspired hand-drawn painterly aesthetic) in a single uninterrupted shot (zero jump cuts, 288 frames at 24fps):
1. Initial Frontal Shot (Long Shot -> Medium Long -> Medium): Character runs straight toward a nearly stationary eye-level camera along a sunlit countryside dirt/gravel road with natural linear perspective scale growth and rhythmic stride.
2. Direct Eye Contact, Warm Smile & Thumbs-Up Gesture: At medium shot without slowing down or breaking stride, the character looks directly into the camera lens, smiles warmly, and raises their hand into a clear vertical thumbs-up gesture, then lowers their arm cleanly.
3. Foreground Pass-By: Character surges into foreground close-up, shifts slightly laterally past the lens edge, and exits frame.
4. Continuous 180-Degree Camera Transition: Immediately following pass-by, the camera executes a smooth horizontal 180-degree pan/rotation revealing the reverse countryside road perspective with stable horizon and matching environment details.
5. Rear-Following Tracking Shot: Camera settles behind the exact same character (consistent chestnut bob hair back, terracotta flowing scarf tails, sage field jacket with cream collar, navy shorts, russet sneakers) continuing to run steadily down the road into the distance.`;

const makeWave = (count: number, stepBias = 0.24): number[] =>
  Array.from({ length: count }, (_, i) => {
    const breeze = Math.abs(Math.sin((i + 1) * stepBias)) * 0.45;
    const stridePulse = i % 6 === 0 ? 0.42 : 0.14;
    return Number(Math.min(0.95, Math.max(0.08, breeze + stridePulse)).toFixed(2));
  });

function oscillateKeyframes(
  prefix: string,
  startFrame: number,
  endFrame: number,
  step: number,
  lowVal: number,
  highVal: number,
  interpolation: InterpolationType = 'easeInOut'
): Keyframe[] {
  const out: Keyframe[] = [];
  let toggle = false;
  for (let f = startFrame; f <= endFrame; f += step) {
    out.push({
      id: `${prefix}-${f}`,
      frame: f,
      value: toggle ? highVal : lowVal,
      interpolation,
    });
    toggle = !toggle;
  }
  if (out.length === 0 || out[out.length - 1].frame !== endFrame) {
    out.push({
      id: `${prefix}-${endFrame}`,
      frame: endFrame,
      value: toggle ? highVal : lowVal,
      interpolation,
    });
  }
  return out;
}

const SKY_PANORAMA_SHAPES: VectorPathShape[] = [
  // Golden late-afternoon sun halo + core (frontal view around x=690, visible in 0..960)
  { d: 'M620,108 C620,69 651,38 690,38 C729,38 760,69 760,108 C760,147 729,178 690,178 C651,178 620,147 620,108 Z', fill: '#FFF6D6', opacity: 0.35 },
  { d: 'M654,108 C654,88 670,72 690,72 C710,72 726,88 726,108 C726,128 710,144 690,144 C670,144 654,128 654,108 Z', fill: '#FFF9E2', opacity: 0.85 },

  // Hand-drawn cumulus clouds across entire 2880px panorama (continuous during 180-deg turn)
  { d: 'M90,140 C95,112 135,98 168,112 C188,82 248,80 274,108 C312,96 355,114 362,140 Z', fill: '#FFFDF7', opacity: 0.92 },
  { d: 'M105,140 L348,140 C340,128 310,124 275,130 C244,120 194,120 172,131 C142,126 116,130 105,140 Z', fill: '#D8E5EE', opacity: 0.72 },

  { d: 'M510,158 C515,136 544,124 574,132 C594,108 640,108 662,130 C692,124 720,138 726,158 Z', fill: '#FFFDF7', opacity: 0.88 },

  // Mid-pan transition clouds (x=900..1680) visible cleanly during camera rotation
  { d: 'M980,124 C990,88 1048,74 1094,96 C1132,58 1212,60 1246,98 C1292,86 1344,106 1352,124 Z', fill: '#FFFDF7', opacity: 0.94 },
  { d: 'M1000,124 L1336,124 C1316,110 1272,108 1240,115 C1198,104 1142,104 1100,114 C1060,110 1020,114 1000,124 Z', fill: '#D4E2EC', opacity: 0.7 },
  { d: 'M1480,148 C1488,120 1532,108 1568,122 C1596,90 1662,92 1690,120 C1728,112 1766,128 1774,148 Z', fill: '#FFFDF7', opacity: 0.9 },

  // Reverse view clouds (x=1800..2680) revealed in final rear-following shot
  { d: 'M1890,128 C1900,92 1954,78 1998,98 C2032,62 2110,64 2142,100 C2188,88 2236,108 2244,128 Z', fill: '#FFFDF7', opacity: 0.94 },
  { d: 'M1910,128 L2226,128 C2204,114 2166,112 2136,118 C2094,108 2038,108 1998,118 C1958,114 1928,118 1910,128 Z', fill: '#D4E2EC', opacity: 0.72 },
  { d: 'M2430,146 C2438,118 2476,106 2512,118 C2542,92 2602,94 2628,118 C2664,110 2698,126 2704,146 Z', fill: '#FFFDF7', opacity: 0.9 },

  // Distant atmospheric mountain ridge spanning all 360/180 degrees continuously
  { d: 'M0,238 L0,186 C140,162 280,192 430,174 C570,156 710,194 870,170 C1020,148 1180,188 1340,168 C1510,148 1670,192 1830,172 C1990,154 2150,190 2320,168 C2480,148 2650,186 2880,166 L2880,238 Z', fill: '#86ADA1', opacity: 0.78 },
  { d: 'M0,242 L0,204 C160,186 320,210 490,194 C660,178 820,210 1000,192 C1180,174 1360,208 1540,190 C1720,174 1910,208 2090,192 C2270,176 2470,206 2660,190 C2760,182 2830,188 2880,194 L2880,242 Z', fill: '#648F7C', opacity: 0.86 },
];

const FRONT_ROAD_SHAPES: VectorPathShape[] = [
  // Rolling sunlit foothills & cedar clusters along the frontal horizon (y=224)
  { d: 'M0,224 C95,198 200,212 315,204 C390,198 442,216 480,224 C535,214 605,196 710,206 C810,214 895,196 960,210 L960,236 L0,236 Z', fill: '#5B875B', opacity: 0.96 },
  { d: 'M36,216 C52,188 86,184 108,204 C128,186 164,192 174,218 Z', fill: '#47724B', opacity: 0.95 },
  { d: 'M780,214 C798,182 838,178 862,202 C886,184 926,188 940,216 Z', fill: '#47724B', opacity: 0.95 },

  // Lush spring meadow ground plane
  { d: 'M0,224 L960,224 L960,540 L0,540 Z', fill: '#79A457', opacity: 1 },
  // Sunlit clover swaths
  { d: 'M0,256 L470,224 L475,224 L200,540 L0,540 Z', fill: '#88B364', opacity: 0.65 },
  { d: 'M485,224 L960,264 L960,540 L765,540 Z', fill: '#68934A', opacity: 0.55 },

  // Linear perspective countryside road converging strictly to vanishing point (480, 224)
  { d: 'M474,224 L486,224 L824,540 L136,540 Z', fill: '#B0956E', opacity: 1 },
  { d: 'M477,224 L483,224 L746,540 L214,540 Z', fill: '#DEC7A1', opacity: 1 },
  { d: 'M479,224 L481,224 L548,540 L412,540 Z', fill: '#EAD8B9', opacity: 0.82 },

  // Road shoulder grass edges (warm sunlit highlights)
  { d: 'M473,224 L476,224 L180,540 L102,540 Z', fill: '#618C45', opacity: 0.72 },
  { d: 'M484,224 L487,224 L858,540 L780,540 Z', fill: '#57803E', opacity: 0.72 },

  // Receding wooden pasture fence on left side of road
  { d: 'M430,225 L433,225 L433,240 L430,240 Z', fill: '#6E5038', opacity: 0.9 },
  { d: 'M378,242 L383,242 L383,266 L378,266 Z', fill: '#6E5038', opacity: 0.92 },
  { d: 'M302,268 L309,268 L309,308 L302,308 Z', fill: '#6E5038', opacity: 0.95 },
  { d: 'M188,312 L198,312 L198,378 L188,378 Z', fill: '#634630', opacity: 0.96 },
  { d: 'M46,384 L62,384 L62,494 L46,494 Z', fill: '#593D29', opacity: 0.98 },
  { d: 'M432,229 L46,410 L46,416 L432,231 Z', fill: '#826146', opacity: 0.9 },
  { d: 'M432,235 L46,454 L46,462 L432,237 Z', fill: '#75563D', opacity: 0.9 },

  // Utility poles receding cleanly on right side + sagging overhead line
  { d: 'M532,196 L535,196 L535,232 L532,232 Z', fill: '#5C4B42', opacity: 0.78 },
  { d: 'M620,164 L625,164 L625,262 L620,262 Z', fill: '#53433B', opacity: 0.88 },
  { d: 'M782,92 L792,92 L792,356 L782,356 Z', fill: '#4A3A32', opacity: 0.96 },
  { d: 'M760,112 L814,112 L814,117 L760,117 Z', fill: '#4A3A32', opacity: 0.96 },
  { d: 'M608,176 L638,176 L638,180 L608,180 Z', fill: '#53433B', opacity: 0.88 },
  { d: 'M534,198 Q576,208 622,178 Q696,174 786,114 Q876,92 960,64', fill: 'none', stroke: '#3B322D', strokeWidth: 1.5, opacity: 0.72 },

  // Wildflowers & pebble texture accents near foreground road verge
  { d: 'M82,478 C85,472 91,472 94,478 C91,484 85,484 82,478 Z', fill: '#FFFDF5', opacity: 0.92 },
  { d: 'M126,440 C128,435 134,435 136,440 C134,445 128,445 126,440 Z', fill: '#FCE588', opacity: 0.9 },
  { d: 'M858,472 C862,466 868,466 872,472 C868,478 862,478 858,472 Z', fill: '#FFFDF5', opacity: 0.92 },
  { d: 'M796,422 C799,417 805,417 808,422 C805,427 799,427 796,422 Z', fill: '#FCE588', opacity: 0.9 },
];

const REAR_ROAD_SHAPES: VectorPathShape[] = [
  // Opposite countryside horizon (matching same road environment rotated 180 degrees)
  { d: 'M0,214 C90,196 188,214 295,204 C385,196 445,214 480,224 C535,212 620,194 725,208 C820,218 900,200 960,214 L960,236 L0,236 Z', fill: '#568158', opacity: 0.96 },
  // Distant farmhouse silhouette & red barn roof along horizon right
  { d: 'M628,200 L666,200 L666,222 L628,222 Z', fill: '#E8DFCF', opacity: 0.92 },
  { d: 'M622,201 L647,184 L672,201 Z', fill: '#B55748', opacity: 0.94 },
  { d: 'M210,216 C228,184 266,182 288,204 C312,188 346,192 356,216 Z', fill: '#47724B', opacity: 0.94 },

  // Lush meadow matching frontal view palette
  { d: 'M0,224 L960,224 L960,540 L0,540 Z', fill: '#79A457', opacity: 1 },
  { d: 'M486,224 L960,256 L960,540 L760,540 Z', fill: '#88B364', opacity: 0.62 },
  { d: 'M0,264 L474,224 L196,540 L0,540 Z', fill: '#68934A', opacity: 0.52 },

  // Linear perspective countryside road continuation converging to (480, 224)
  { d: 'M474,224 L486,224 L824,540 L136,540 Z', fill: '#B0956E', opacity: 1 },
  { d: 'M477,224 L483,224 L746,540 L214,540 Z', fill: '#DEC7A1', opacity: 1 },
  { d: 'M479,224 L481,224 L548,540 L412,540 Z', fill: '#EAD8B9', opacity: 0.82 },

  // Wooden pasture fence now on the RIGHT side (physically consistent after 180-deg turn!)
  { d: 'M527,225 L530,225 L530,240 L527,240 Z', fill: '#6E5038', opacity: 0.9 },
  { d: 'M577,242 L582,242 L582,266 L577,266 Z', fill: '#6E5038', opacity: 0.92 },
  { d: 'M651,268 L658,268 L658,308 L651,308 Z', fill: '#6E5038', opacity: 0.95 },
  { d: 'M762,312 L772,312 L772,378 L762,378 Z', fill: '#634630', opacity: 0.96 },
  { d: 'M898,384 L914,384 L914,494 L898,494 Z', fill: '#593D29', opacity: 0.98 },
  { d: 'M528,229 L914,410 L914,416 L528,231 Z', fill: '#826146', opacity: 0.9 },
  { d: 'M528,235 L914,454 L914,462 L528,237 Z', fill: '#75563D', opacity: 0.9 },

  // Utility poles now on the LEFT side (physically mirrored after 180-deg turn!)
  { d: 'M425,196 L428,196 L428,232 L425,232 Z', fill: '#5C4B42', opacity: 0.78 },
  { d: 'M335,164 L340,164 L340,262 L335,262 Z', fill: '#53433B', opacity: 0.88 },
  { d: 'M168,92 L178,92 L178,356 L168,356 Z', fill: '#4A3A32', opacity: 0.96 },
  { d: 'M146,112 L200,112 L200,117 L146,117 Z', fill: '#4A3A32', opacity: 0.96 },
  { d: 'M322,176 L352,176 L352,180 L322,180 Z', fill: '#53433B', opacity: 0.88 },
  { d: 'M426,198 Q384,208 338,178 Q264,174 174,114 Q84,92 0,64', fill: 'none', stroke: '#3B322D', strokeWidth: 1.5, opacity: 0.72 },

  // Wildflowers along reverse foreground verge
  { d: 'M118,468 C122,462 128,462 132,468 C128,474 122,474 118,468 Z', fill: '#FFFDF5', opacity: 0.92 },
  { d: 'M822,448 C825,442 831,442 834,448 C831,454 825,454 822,448 Z', fill: '#FCE588', opacity: 0.9 },
];

export function buildGhibliContinuousAnimeScene(): Scene {
  const stamp = Date.now();
  const P = GHIBLI_IDENTITY_PALETTE;

  const frontRootId = `ghibli-runner-front-${stamp}`;
  const frontBobId = `ghibli-front-body-bob-${stamp}`;
  const frontTorsoId = `ghibli-front-torso-head-${stamp}`;
  const rearRootId = `ghibli-runner-rear-${stamp}`;
  const rearBobId = `ghibli-rear-body-bob-${stamp}`;

  const layers: Layer[] = [
    // 1. Wide 2880x540 Painted Ghibli Sky Panorama (rotates smoothly during 180-deg turn)
    {
      id: `bg-ghibli-sky-${stamp}`,
      name: 'Ghibli Panoramic Sky & Distant Alps',
      type: 'vector',
      visible: true,
      locked: true,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      colorTag: '#6FA9D2',
      width: 2880,
      height: 540,
      gradientStops: ['#6CA7D1', '#EAF3E1'],
      vectorShapes: SKY_PANORAMA_SHAPES,
      transform: { x: 1440, y: 270, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {
        x: [
          { id: 'gsky-x0', frame: 0, value: 1440, interpolation: 'linear' },
          { id: 'gsky-x1', frame: 146, value: 1440, interpolation: 'easeInOut' },
          { id: 'gsky-x2', frame: 190, value: 0, interpolation: 'easeOut' },
          { id: 'gsky-x3', frame: 288, value: -36, interpolation: 'linear' },
        ],
      },
    },

    // 2. Frontal Countryside Road & Linear Perspective (0..184f, sweeps left on 180-deg pan)
    {
      id: `bg-ghibli-road-front-${stamp}`,
      name: 'Countryside Road (Frontal Perspective)',
      type: 'vector',
      visible: true,
      locked: true,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      colorTag: '#79A457',
      width: 960,
      height: 540,
      vectorShapes: FRONT_ROAD_SHAPES,
      transform: { x: 480, y: 270, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {
        x: [
          { id: 'gfr-x0', frame: 0, value: 480, interpolation: 'linear' },
          { id: 'gfr-x1', frame: 146, value: 480, interpolation: 'easeInOut' },
          { id: 'gfr-x2', frame: 184, value: -500, interpolation: 'easeIn' },
        ],
        opacity: [
          { id: 'gfr-o0', frame: 0, value: 1, interpolation: 'linear' },
          { id: 'gfr-o1', frame: 176, value: 1, interpolation: 'easeOut' },
          { id: 'gfr-o2', frame: 185, value: 0, interpolation: 'linear' },
        ],
      },
    },

    // 3. Reverse Countryside Road & Linear Perspective (148..288f, sweeps in from right on 180-deg pan)
    {
      id: `bg-ghibli-road-rear-${stamp}`,
      name: 'Countryside Road (180° Reverse Perspective)',
      type: 'vector',
      visible: true,
      locked: true,
      solo: false,
      opacity: 0,
      blendMode: 'normal',
      parentId: null,
      colorTag: '#DEC7A1',
      width: 960,
      height: 540,
      vectorShapes: REAR_ROAD_SHAPES,
      transform: { x: 1460, y: 270, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 0 },
      effects: [],
      keyframes: {
        x: [
          { id: 'grr-x0', frame: 0, value: 1460, interpolation: 'hold' },
          { id: 'grr-x1', frame: 148, value: 1460, interpolation: 'easeInOut' },
          { id: 'grr-x2', frame: 190, value: 480, interpolation: 'easeOut' },
          { id: 'grr-x3', frame: 288, value: 480, interpolation: 'linear' },
        ],
        opacity: [
          { id: 'grr-o0', frame: 0, value: 0, interpolation: 'hold' },
          { id: 'grr-o1', frame: 148, value: 0, interpolation: 'easeIn' },
          { id: 'grr-o2', frame: 154, value: 1, interpolation: 'linear' },
          { id: 'grr-o3', frame: 288, value: 1, interpolation: 'linear' },
        ],
      },
    },

    // 4. Approaching Runner Root (Natural Perspective Scale + Close Foreground Pass-By)
    {
      id: frontRootId,
      name: 'Hana (Approaching & Pass-By)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      colorTag: P.scarfBase,
      expandedInTimeline: true,
      width: 160,
      height: 260,
      // Subtle soft ground shadow directly under runner
      vectorShapes: [
        { d: 'M52,232 C52,226 108,226 108,232 C108,238 52,238 52,232 Z', fill: '#3A4A35', opacity: 0.28 },
      ],
      transform: { x: 480, y: 242, scaleX: 0.14, scaleY: 0.14, rotation: 0, anchorX: 0.5, anchorY: 0.85, opacity: 1 },
      effects: [],
      keyframes: {
        x: [
          { id: 'gf-x0', frame: 0, value: 480, interpolation: 'linear' },
          { id: 'gf-x1', frame: 48, value: 478, interpolation: 'easeInOut' },
          { id: 'gf-x2', frame: 76, value: 472, interpolation: 'easeInOut' },
          { id: 'gf-x3', frame: 112, value: 454, interpolation: 'easeInOut' },
          { id: 'gf-x4', frame: 136, value: 340, interpolation: 'easeIn' },
          { id: 'gf-x5', frame: 150, value: 108, interpolation: 'easeIn' },
          { id: 'gf-x6', frame: 155, value: -180, interpolation: 'linear' },
        ],
        y: [
          { id: 'gf-y0', frame: 0, value: 242, interpolation: 'easeIn' },
          { id: 'gf-y1', frame: 48, value: 278, interpolation: 'easeInOut' },
          { id: 'gf-y2', frame: 76, value: 318, interpolation: 'easeInOut' },
          { id: 'gf-y3', frame: 112, value: 356, interpolation: 'easeInOut' },
          { id: 'gf-y4', frame: 136, value: 404, interpolation: 'easeIn' },
          { id: 'gf-y5', frame: 150, value: 446, interpolation: 'easeIn' },
          { id: 'gf-y6', frame: 155, value: 462, interpolation: 'linear' },
        ],
        scaleX: [
          { id: 'gf-sx0', frame: 0, value: 0.14, interpolation: 'easeIn' },
          { id: 'gf-sx1', frame: 48, value: 0.36, interpolation: 'easeInOut' },
          { id: 'gf-sx2', frame: 76, value: 0.64, interpolation: 'easeInOut' },
          { id: 'gf-sx3', frame: 112, value: 1.02, interpolation: 'easeInOut' },
          { id: 'gf-sx4', frame: 136, value: 1.66, interpolation: 'easeIn' },
          { id: 'gf-sx5', frame: 150, value: 2.46, interpolation: 'easeIn' },
          { id: 'gf-sx6', frame: 155, value: 2.68, interpolation: 'linear' },
        ],
        scaleY: [
          { id: 'gf-sy0', frame: 0, value: 0.14, interpolation: 'easeIn' },
          { id: 'gf-sy1', frame: 48, value: 0.36, interpolation: 'easeInOut' },
          { id: 'gf-sy2', frame: 76, value: 0.64, interpolation: 'easeInOut' },
          { id: 'gf-sy3', frame: 112, value: 1.02, interpolation: 'easeInOut' },
          { id: 'gf-sy4', frame: 136, value: 1.66, interpolation: 'easeIn' },
          { id: 'gf-sy5', frame: 150, value: 2.46, interpolation: 'easeIn' },
          { id: 'gf-sy6', frame: 155, value: 2.68, interpolation: 'linear' },
        ],
        opacity: [
          { id: 'gf-o0', frame: 0, value: 1, interpolation: 'linear' },
          { id: 'gf-o1', frame: 150, value: 1, interpolation: 'easeOut' },
          { id: 'gf-o2', frame: 155, value: 0, interpolation: 'linear' },
        ],
      },
    },

    // 4b. Body Rhythmic Bounce Sub-Rig (keeps running cadence active across 0..155f)
    {
      id: frontBobId,
      name: 'Frontal Stride Cadence',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontRootId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [{ d: 'M80,130 L80,130 Z', fill: 'none', opacity: 0 }],
      transform: { x: 0, y: -91, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {
        y: oscillateKeyframes('gfb-y', 0, 156, 6, -94, -87),
        rotation: oscillateKeyframes('gfb-r', 0, 156, 12, -2.5, 2.5),
      },
    },

    // 4c. Frontal Flowing Scarf Tail (secondary wind & motion reaction)
    {
      id: `ghibli-front-scarf-${stamp}`,
      name: 'Terracotta Scarf Tail (Front)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.scarfBase,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M88,82 C110,74 134,82 146,102 C136,112 118,108 106,100 C98,96 92,94 86,92 Z', fill: P.scarfShadow, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M90,84 C114,68 142,74 152,92 C138,100 120,96 106,92 Z', fill: P.scarfBase, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
      ],
      transform: { x: 10, y: -42, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.56, anchorY: 0.34, opacity: 1 },
      effects: [],
      keyframes: {
        rotation: oscillateKeyframes('gfs-r', 0, 156, 8, -10, 12),
      },
    },

    // 4d. Frontal Left & Right Running Legs (unbroken alternating stride across thumbs-up!)
    {
      id: `ghibli-front-leg-l-${stamp}`,
      name: 'Left Leg Stride (Front)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.shortsNavy,
      width: 160,
      height: 260,
      vectorShapes: [
        // Thigh + knee
        { d: 'M59,154 L76,154 L74,190 L61,190 Z', fill: P.skin, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        // White sock
        { d: 'M61,190 L74,190 L74,212 L61,212 Z', fill: P.sockWhite, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        // Russet sneaker
        { d: 'M57,212 C57,208 76,208 77,216 C78,224 55,226 55,219 Z', fill: P.sneakerRed, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M56,219 L76,219 C76,223 56,223 56,219 Z', fill: P.sneakerSole, opacity: 1 },
      ],
      transform: { x: -12, y: 24, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.42, anchorY: 0.59, opacity: 1 },
      effects: [],
      keyframes: {
        y: oscillateKeyframes('gfll-y', 0, 156, 6, 14, 28),
        scaleY: oscillateKeyframes('gfll-sy', 0, 156, 6, 0.78, 1.05),
        rotation: oscillateKeyframes('gfll-r', 0, 156, 6, -12, 10),
      },
    },
    {
      id: `ghibli-front-leg-r-${stamp}`,
      name: 'Right Leg Stride (Front)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.shortsNavy,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M84,154 L101,154 L99,190 L86,190 Z', fill: P.skinShadow, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M86,190 L99,190 L99,212 L86,212 Z', fill: P.sockWhite, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M83,216 C84,208 103,208 103,212 L105,219 C105,226 82,224 83,216 Z', fill: P.sneakerRed, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M84,219 L104,219 C104,223 84,223 84,219 Z', fill: P.sneakerSole, opacity: 1 },
      ],
      transform: { x: 12, y: 24, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.58, anchorY: 0.59, opacity: 1 },
      effects: [],
      keyframes: {
        y: oscillateKeyframes('gflr-y', 0, 156, 6, 28, 14),
        scaleY: oscillateKeyframes('gflr-sy', 0, 156, 6, 1.05, 0.78),
        rotation: oscillateKeyframes('gflr-r', 0, 156, 6, 10, -12),
      },
    },

    // 4e. Frontal Left Pumping Arm (never stops swinging)
    {
      id: `ghibli-front-arm-l-${stamp}`,
      name: 'Left Arm Swing (Front)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M42,96 C32,110 30,128 38,140 L52,138 C48,126 50,112 56,102 Z', fill: P.jacketShadow, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M37,138 C34,146 39,154 46,153 C53,152 55,144 51,138 Z', fill: P.skin, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
      ],
      transform: { x: -24, y: -26, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.35, anchorY: 0.38, opacity: 1 },
      effects: [],
      keyframes: {
        rotation: oscillateKeyframes('gfal-r', 0, 156, 6, -24, 24),
        y: oscillateKeyframes('gfal-y', 0, 156, 6, -30, -22),
      },
    },

    // 4f. Frontal Torso, Ghibli Jacket, Navy Culottes, Scarf Collar & Chestnut Hair
    {
      id: frontTorsoId,
      name: 'Torso, Jacket & Hair (Front)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [
        // Back hair volume framing neck
        { d: 'M48,54 C46,84 54,96 64,96 L96,96 C106,96 114,84 112,54 Z', fill: '#3A231C', stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Navy pleated culottes / shorts
        { d: 'M55,136 L105,136 L109,166 L83,166 L80,154 L77,166 L51,166 Z', fill: P.shortsNavy, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Sage green field jacket body
        { d: 'M54,90 C54,84 106,84 106,90 L108,139 L52,139 Z', fill: P.jacketBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M54,126 L106,126 L108,139 L52,139 Z', fill: P.jacketShadow, opacity: 0.55 },
        // Brass jacket buttons
        { d: 'M78,108 C78,106 82,106 82,108 C82,110 78,110 78,108 Z', fill: P.buttonGold, opacity: 1 },
        { d: 'M78,122 C78,120 82,120 82,122 C82,124 78,124 78,122 Z', fill: P.buttonGold, opacity: 1 },
        // Cream collar
        { d: 'M62,86 L80,104 L98,86 Z', fill: P.collarCream, stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
        // Terracotta scarf wrapped around neck
        { d: 'M61,81 C68,75 92,75 99,81 C102,91 92,98 80,98 C68,98 58,91 61,81 Z', fill: P.scarfBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Neck & sunlit peach face silhouette
        { d: 'M73,68 L87,68 L87,82 L73,82 Z', fill: P.skinShadow, opacity: 1 },
        { d: 'M57,46 C57,26 103,26 103,46 C103,64 92,76 80,76 C68,76 57,64 57,46 Z', fill: P.skin, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Ghibli chestnut bob hair & soft bangs
        { d: 'M50,56 C48,26 66,18 80,18 C94,18 112,26 110,56 C104,48 98,38 92,38 C86,44 74,44 68,38 C62,38 56,48 50,56 Z', fill: P.hairBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Soft sunlit hair sheen highlight
        { d: 'M64,29 C74,23 86,23 96,29 C90,33 70,33 64,29 Z', fill: P.hairHighlight, opacity: 0.85 },
      ],
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {},
    },

    // 4g. Facial Expression A: Focused Direct Approach Eyes (0..78f & 124..155f)
    {
      id: `ghibli-front-face-neutral-${stamp}`,
      name: 'Face · Direct Focused Stride',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontTorsoId,
      colorTag: P.eyeIris,
      width: 160,
      height: 260,
      vectorShapes: [
        // Brows
        { d: 'M64,45 Q69,43 74,45', fill: 'none', stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
        { d: 'M86,45 Q91,43 96,45', fill: 'none', stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
        // Expressive Ghibli eyes looking forward
        { d: 'M64,53 C64,48 73,48 73,53 C73,58 64,58 64,53 Z', fill: P.eyeWhite, stroke: P.ink, strokeWidth: 1.4, opacity: 1 },
        { d: 'M87,53 C87,48 96,48 96,53 C96,58 87,58 87,53 Z', fill: P.eyeWhite, stroke: P.ink, strokeWidth: 1.4, opacity: 1 },
        { d: 'M66,53 C66,50 71,50 71,53 C71,57 66,57 66,53 Z', fill: P.eyeIris, opacity: 1 },
        { d: 'M89,53 C89,50 94,50 94,53 C94,57 89,57 89,53 Z', fill: P.eyeIris, opacity: 1 },
        { d: 'M67,51 C67,50 69,50 69,51 C69,52 67,52 67,51 Z', fill: '#FFFFFF', opacity: 1 },
        { d: 'M90,51 C90,50 92,50 92,51 C92,52 90,52 90,51 Z', fill: '#FFFFFF', opacity: 1 },
        // Nose dot & determined running mouth
        { d: 'M79,59 L81,60', fill: 'none', stroke: P.skinShadow, strokeWidth: 1.5, opacity: 1 },
        { d: 'M75,65 Q80,67 85,65', fill: 'none', stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
      ],
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {
        opacity: [
          { id: 'gfn-o0', frame: 0, value: 1, interpolation: 'linear' },
          { id: 'gfn-o1', frame: 74, value: 1, interpolation: 'easeOut' },
          { id: 'gfn-o2', frame: 80, value: 0, interpolation: 'linear' },
          { id: 'gfn-o3', frame: 122, value: 0, interpolation: 'easeIn' },
          { id: 'gfn-o4', frame: 128, value: 1, interpolation: 'linear' },
        ],
      },
    },

    // 4h. Facial Expression B: Direct Eye Contact + Warm Genuine Smile (76..126f)
    {
      id: `ghibli-front-face-smile-${stamp}`,
      name: 'Face · Eye Contact & Warm Smile',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 0,
      blendMode: 'normal',
      parentId: frontTorsoId,
      colorTag: P.blush,
      width: 160,
      height: 260,
      vectorShapes: [
        // Warm rosy Ghibli cheek blush
        { d: 'M60,59 C60,57 66,57 66,59 C66,61 60,61 60,59 Z', fill: P.blush, opacity: 0.72 },
        { d: 'M94,59 C94,57 100,57 100,59 C100,61 94,61 94,59 Z', fill: P.blush, opacity: 0.72 },
        // Raised cheerful brows
        { d: 'M64,44 Q69,41 74,44', fill: 'none', stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
        { d: 'M86,44 Q91,41 96,44', fill: 'none', stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
        // Bright joyful direct-gaze eyes
        { d: 'M64,53 C64,47 73,47 73,53 C73,57 64,57 64,53 Z', fill: P.eyeWhite, stroke: P.ink, strokeWidth: 1.5, opacity: 1 },
        { d: 'M87,53 C87,47 96,47 96,53 C96,57 87,57 87,53 Z', fill: P.eyeWhite, stroke: P.ink, strokeWidth: 1.5, opacity: 1 },
        { d: 'M66,53 C66,49 71,49 71,53 C71,56 66,56 66,53 Z', fill: P.eyeIris, opacity: 1 },
        { d: 'M89,53 C89,49 94,49 94,53 C94,56 89,56 89,53 Z', fill: P.eyeIris, opacity: 1 },
        { d: 'M67,51 C67,50 69,50 69,51 C69,52 67,52 67,51 Z', fill: '#FFFFFF', opacity: 1 },
        { d: 'M90,51 C90,50 92,50 92,51 C92,52 90,52 90,51 Z', fill: '#FFFFFF', opacity: 1 },
        // Warm wide anime smile
        { d: 'M72,64 Q80,71 88,64 Q80,67 72,64 Z', fill: '#D96B64', stroke: P.ink, strokeWidth: 1.5, opacity: 1 },
      ],
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 0 },
      effects: [],
      keyframes: {
        opacity: [
          { id: 'gfm-o0', frame: 0, value: 0, interpolation: 'hold' },
          { id: 'gfm-o1', frame: 74, value: 0, interpolation: 'easeInOut' },
          { id: 'gfm-o2', frame: 80, value: 1, interpolation: 'linear' },
          { id: 'gfm-o3', frame: 122, value: 1, interpolation: 'easeOut' },
          { id: 'gfm-o4', frame: 128, value: 0, interpolation: 'linear' },
        ],
      },
    },

    // 4i. Right Running Arm (active during approach 0..78f and final close pass-by 122..155f)
    {
      id: `ghibli-front-arm-r-run-${stamp}`,
      name: 'Right Arm Swing (Front)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M104,102 C110,112 112,126 108,138 L122,140 C130,128 128,110 118,96 Z', fill: P.jacketBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M109,138 C105,144 107,152 114,153 C121,154 126,146 123,138 Z', fill: P.skin, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
      ],
      transform: { x: 24, y: -26, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.65, anchorY: 0.38, opacity: 1 },
      effects: [],
      keyframes: {
        rotation: oscillateKeyframes('gfar-r', 0, 156, 6, 24, -24),
        y: oscillateKeyframes('gfar-y', 0, 156, 6, -22, -30),
        opacity: [
          { id: 'gfar-o0', frame: 0, value: 1, interpolation: 'linear' },
          { id: 'gfar-o1', frame: 75, value: 1, interpolation: 'easeOut' },
          { id: 'gfar-o2', frame: 80, value: 0, interpolation: 'hold' },
          { id: 'gfar-o3', frame: 120, value: 0, interpolation: 'easeIn' },
          { id: 'gfar-o4', frame: 125, value: 1, interpolation: 'linear' },
        ],
      },
    },

    // 4j. Raised Forearm & Vertical Thumbs-Up Gesture (76..124f without breaking stride!)
    {
      id: `ghibli-front-arm-r-thumbsup-${stamp}`,
      name: 'Right Arm · Clear Thumbs-Up Gesture',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 0,
      blendMode: 'normal',
      parentId: frontBobId,
      colorTag: P.buttonGold,
      width: 160,
      height: 260,
      vectorShapes: [
        // Upper arm & elbow angled outward clearly away from torso
        { d: 'M104,98 C118,96 130,86 136,70 L124,66 C118,78 110,84 102,88 Z', fill: P.jacketBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Cream sleeve cuff
        { d: 'M122,68 L138,73 L140,66 L124,62 Z', fill: P.collarCream, stroke: P.ink, strokeWidth: 1.5, opacity: 1 },
        // Curled fist palm + 4 curled fingers (unmistakably facing lens)
        { d: 'M122,52 C122,46 142,46 142,56 C142,64 122,64 122,56 Z', fill: P.skin, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M134,50 L141,50 M134,54 L141,54 M134,58 L140,58', fill: 'none', stroke: P.ink, strokeWidth: 1.2, opacity: 0.9 },
        // Clear vertical thumb pointing straight upward!
        { d: 'M126,50 L126,31 C126,26 134,26 134,31 L134,50 Z', fill: P.skin, stroke: P.ink, strokeWidth: 1.9, opacity: 1 },
      ],
      transform: { x: 24, y: -26, scaleX: 1, scaleY: 1, rotation: 24, anchorX: 0.65, anchorY: 0.38, opacity: 0 },
      effects: [],
      keyframes: {
        rotation: [
          { id: 'gftu-r0', frame: 76, value: 28, interpolation: 'easeOut' },
          { id: 'gftu-r1', frame: 88, value: -6, interpolation: 'easeInOut' },
          { id: 'gftu-r2', frame: 112, value: -8, interpolation: 'easeIn' },
          { id: 'gftu-r3', frame: 124, value: 26, interpolation: 'linear' },
        ],
        opacity: [
          { id: 'gftu-o0', frame: 0, value: 0, interpolation: 'hold' },
          { id: 'gftu-o1', frame: 76, value: 0, interpolation: 'easeIn' },
          { id: 'gftu-o2', frame: 81, value: 1, interpolation: 'linear' },
          { id: 'gftu-o3', frame: 119, value: 1, interpolation: 'easeOut' },
          { id: 'gftu-o4', frame: 124, value: 0, interpolation: 'linear' },
        ],
      },
    },

    // 5. Rear-View Runner Root (tracks away down opposite road 168..288f with exact identity lock)
    {
      id: rearRootId,
      name: 'Hana (Rear-Following Tracking)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 0,
      blendMode: 'normal',
      parentId: null,
      colorTag: P.scarfBase,
      expandedInTimeline: true,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M52,232 C52,226 108,226 108,232 C108,238 52,238 52,232 Z', fill: '#3A4A35', opacity: 0.28 },
      ],
      transform: { x: 260, y: 412, scaleX: 1.85, scaleY: 1.85, rotation: 0, anchorX: 0.5, anchorY: 0.85, opacity: 0 },
      effects: [],
      keyframes: {
        x: [
          { id: 'gr-x0', frame: 0, value: 260, interpolation: 'hold' },
          { id: 'gr-x1', frame: 168, value: 270, interpolation: 'easeOut' },
          { id: 'gr-x2', frame: 184, value: 432, interpolation: 'easeInOut' },
          { id: 'gr-x3', frame: 214, value: 468, interpolation: 'easeInOut' },
          { id: 'gr-x4', frame: 288, value: 480, interpolation: 'easeOut' },
        ],
        y: [
          { id: 'gr-y0', frame: 0, value: 414, interpolation: 'hold' },
          { id: 'gr-y1', frame: 168, value: 412, interpolation: 'easeOut' },
          { id: 'gr-y2', frame: 184, value: 374, interpolation: 'easeInOut' },
          { id: 'gr-y3', frame: 214, value: 316, interpolation: 'easeInOut' },
          { id: 'gr-y4', frame: 288, value: 246, interpolation: 'easeOut' },
        ],
        scaleX: [
          { id: 'gr-sx0', frame: 0, value: 1.85, interpolation: 'hold' },
          { id: 'gr-sx1', frame: 168, value: 1.82, interpolation: 'easeOut' },
          { id: 'gr-sx2', frame: 184, value: 1.38, interpolation: 'easeInOut' },
          { id: 'gr-sx3', frame: 214, value: 0.86, interpolation: 'easeInOut' },
          { id: 'gr-sx4', frame: 288, value: 0.28, interpolation: 'easeOut' },
        ],
        scaleY: [
          { id: 'gr-sy0', frame: 0, value: 1.85, interpolation: 'hold' },
          { id: 'gr-sy1', frame: 168, value: 1.82, interpolation: 'easeOut' },
          { id: 'gr-sy2', frame: 184, value: 1.38, interpolation: 'easeInOut' },
          { id: 'gr-sy3', frame: 214, value: 0.86, interpolation: 'easeInOut' },
          { id: 'gr-sy4', frame: 288, value: 0.28, interpolation: 'easeOut' },
        ],
        opacity: [
          { id: 'gr-o0', frame: 0, value: 0, interpolation: 'hold' },
          { id: 'gr-o1', frame: 166, value: 0, interpolation: 'easeIn' },
          { id: 'gr-o2', frame: 176, value: 1, interpolation: 'linear' },
          { id: 'gr-o3', frame: 288, value: 1, interpolation: 'linear' },
        ],
      },
    },

    // 5b. Rear Body Bounce Sub-Rig
    {
      id: rearBobId,
      name: 'Rear Stride Cadence',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearRootId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [{ d: 'M80,130 L80,130 Z', fill: 'none', opacity: 0 }],
      transform: { x: 0, y: -91, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {
        y: oscillateKeyframes('grb-y', 168, 288, 6, -94, -87),
        rotation: oscillateKeyframes('grb-r', 168, 288, 12, -2.5, 2.5),
      },
    },

    // 5c. Rear Left & Right Legs + Sneaker Soles Kicking Back
    {
      id: `ghibli-rear-leg-l-${stamp}`,
      name: 'Left Leg Heel Kick (Rear)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearBobId,
      colorTag: P.shortsNavy,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M60,154 L76,154 L74,190 L62,190 Z', fill: P.skin, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M62,190 L74,190 L74,210 L62,210 Z', fill: P.sockWhite, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M59,208 L76,208 L76,222 L59,222 Z', fill: P.sneakerRed, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M60,217 L75,217 L75,222 L60,222 Z', fill: P.sneakerSole, opacity: 1 },
      ],
      transform: { x: -12, y: 24, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.42, anchorY: 0.59, opacity: 1 },
      effects: [],
      keyframes: {
        y: oscillateKeyframes('grll-y', 168, 288, 6, 12, 26),
        scaleY: oscillateKeyframes('grll-sy', 168, 288, 6, 0.72, 1.04),
      },
    },
    {
      id: `ghibli-rear-leg-r-${stamp}`,
      name: 'Right Leg Heel Kick (Rear)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearBobId,
      colorTag: P.shortsNavy,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M84,154 L100,154 L98,190 L86,190 Z', fill: P.skinShadow, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M86,190 L98,190 L98,210 L86,210 Z', fill: P.sockWhite, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M84,208 L101,208 L101,222 L84,222 Z', fill: P.sneakerRed, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M85,217 L100,217 L100,222 L85,222 Z', fill: P.sneakerSole, opacity: 1 },
      ],
      transform: { x: 12, y: 24, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.58, anchorY: 0.59, opacity: 1 },
      effects: [],
      keyframes: {
        y: oscillateKeyframes('grlr-y', 168, 288, 6, 26, 12),
        scaleY: oscillateKeyframes('grlr-sy', 168, 288, 6, 1.04, 0.72),
      },
    },

    // 5d. Rear Left & Right Elbows Pumping
    {
      id: `ghibli-rear-arm-l-${stamp}`,
      name: 'Left Elbow Swing (Rear)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearBobId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M42,96 C32,110 30,126 38,136 L52,134 C48,124 50,110 56,100 Z', fill: P.jacketBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
      ],
      transform: { x: -24, y: -26, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.35, anchorY: 0.38, opacity: 1 },
      effects: [],
      keyframes: {
        rotation: oscillateKeyframes('gral-r', 168, 288, 6, -20, 20),
      },
    },
    {
      id: `ghibli-rear-arm-r-${stamp}`,
      name: 'Right Elbow Swing (Rear)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearBobId,
      colorTag: P.jacketBase,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M104,100 C110,110 112,124 108,134 L122,136 C130,126 128,110 118,96 Z', fill: P.jacketShadow, stroke: P.ink, strokeWidth: 2, opacity: 1 },
      ],
      transform: { x: 24, y: -26, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.65, anchorY: 0.38, opacity: 1 },
      effects: [],
      keyframes: {
        rotation: oscillateKeyframes('grar-r', 168, 288, 6, 20, -20),
      },
    },

    // 5e. Rear Torso, Cream Collar, Jacket Back Seam & Full Chestnut Bob Hair Back
    {
      id: `ghibli-rear-torso-head-${stamp}`,
      name: 'Torso, Jacket Back & Hair (Rear)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearBobId,
      colorTag: P.hairBase,
      width: 160,
      height: 260,
      vectorShapes: [
        // Navy shorts back
        { d: 'M55,136 L105,136 L109,166 L82,166 L80,156 L78,166 L51,166 Z', fill: P.shortsNavy, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        // Sage jacket back + seam line
        { d: 'M54,90 C54,84 106,84 106,90 L108,139 L52,139 Z', fill: P.jacketBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M80,92 L80,136', fill: 'none', stroke: P.jacketShadow, strokeWidth: 1.6, opacity: 0.85 },
        // Cream collar back
        { d: 'M61,84 L99,84 L96,95 L64,95 Z', fill: P.collarCream, stroke: P.ink, strokeWidth: 1.6, opacity: 1 },
        // Terracotta neck scarf wrap
        { d: 'M62,76 L98,76 C100,85 92,90 80,90 C68,90 60,85 62,76 Z', fill: P.scarfBase, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        // Full chestnut bob hair back silhouette (exact color match!)
        { d: 'M51,54 C51,22 65,17 80,17 C95,17 109,22 109,54 C111,72 103,80 80,80 C57,80 49,72 51,54 Z', fill: P.hairBase, stroke: P.ink, strokeWidth: 2, opacity: 1 },
        { d: 'M60,34 C72,26 88,26 100,34 C90,39 70,39 60,34 Z', fill: P.hairHighlight, opacity: 0.8 },
      ],
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 1 },
      effects: [],
      keyframes: {},
    },

    // 5f. Rear Flowing Terracotta Scarf Ribbons Streaming Backward
    {
      id: `ghibli-rear-scarf-${stamp}`,
      name: 'Terracotta Scarf Tails (Rear)',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: rearBobId,
      colorTag: P.scarfBase,
      width: 160,
      height: 260,
      vectorShapes: [
        { d: 'M84,82 C98,94 108,118 98,136 C86,126 80,104 76,88 Z', fill: P.scarfShadow, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
        { d: 'M78,80 C66,98 58,124 70,142 C82,130 84,106 86,86 Z', fill: P.scarfBase, stroke: P.ink, strokeWidth: 1.8, opacity: 1 },
      ],
      transform: { x: 0, y: -42, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.34, opacity: 1 },
      effects: [],
      keyframes: {
        rotation: oscillateKeyframes('grs-r', 168, 288, 7, -14, 14),
      },
    },

    // 6. Sunlit Spring Breeze Petals & Atmospheric Motes
    {
      id: `fg-ghibli-breeze-${stamp}`,
      name: 'Sunlit Wind Petals & Breeze',
      type: 'vector',
      visible: true,
      locked: false,
      solo: false,
      opacity: 0.78,
      blendMode: 'normal',
      parentId: null,
      colorTag: '#FFF7E0',
      width: 960,
      height: 540,
      vectorShapes: [
        { d: 'M140,180 C148,176 154,182 146,188 C138,188 136,182 140,180 Z', fill: '#FFFDF5', opacity: 0.85 },
        { d: 'M320,120 C328,116 334,122 326,128 C318,128 316,122 320,120 Z', fill: '#FCE588', opacity: 0.72 },
        { d: 'M670,210 C678,206 684,212 676,218 C668,218 666,212 670,210 Z', fill: '#FFFDF5', opacity: 0.82 },
        { d: 'M810,165 C818,161 824,167 816,173 C808,173 806,167 810,165 Z', fill: '#FCE588', opacity: 0.75 },
        { d: 'M210,320 Q280,310 350,318', fill: 'none', stroke: '#FFFDF5', strokeWidth: 1.4, opacity: 0.38 },
        { d: 'M610,285 Q690,275 760,284', fill: 'none', stroke: '#FFFDF5', strokeWidth: 1.4, opacity: 0.34 },
      ],
      transform: { x: 480, y: 270, scaleX: 1, scaleY: 1, rotation: 0, anchorX: 0.5, anchorY: 0.5, opacity: 0.78 },
      effects: [],
      keyframes: {
        x: [
          { id: 'gbz-x0', frame: 0, value: 520, interpolation: 'linear' },
          { id: 'gbz-x1', frame: 146, value: 470, interpolation: 'easeInOut' },
          { id: 'gbz-x2', frame: 190, value: 360, interpolation: 'easeOut' },
          { id: 'gbz-x3', frame: 288, value: 490, interpolation: 'linear' },
        ],
        y: [
          { id: 'gbz-y0', frame: 0, value: 266, interpolation: 'easeInOut' },
          { id: 'gbz-y1', frame: 144, value: 278, interpolation: 'easeInOut' },
          { id: 'gbz-y2', frame: 288, value: 264, interpolation: 'easeInOut' },
        ],
      },
    },
  ];

  const shots: Shot[] = [
    {
      id: `shot-ghibli-oneshot-${stamp}`,
      shotNumber: 1,
      title: 'Continuous 1-Shot Run, Thumbs-Up & 180° Pan',
      shotType: 'Wide',
      duration: 288,
      action:
        'Uninterrupted 2D anime single shot: Hana runs from the distant vanishing point straight toward the eye-level camera, smiles and holds a crisp thumbs-up at medium shot without slowing down, surges laterally past the lens foreground, and triggers a smooth 180-degree horizontal camera pan into a steady rear-following track down the reverse countryside road.',
      dialogue: '',
      cameraMove: 'Eye-Level Hold -> Lateral Pass-By -> Smooth 180° Pan -> Rear Follow',
      thumbnailColor: '#557D63',
      characters: ['Hana (Ghibli Runner)'],
      cameraSetup: {
        angleName: 'Continuous 180° Transition Master',
        focalLength: 35,
        aperture: 2.8,
        movementType: 'pan',
        framingRule: 'center',
        cameraCoords: { x: 480, y: 270, z: -260 },
        targetCoords: { x: 480, y: 260, z: 0 },
        fov: 54,
      },
      decoupageNotes: {
        visualIntent:
          'Preserve strict character identity (chestnut bob hair, sage jacket with cream collar, terracotta scarf, navy shorts, russet sneakers) across an unbroken 12-second anime shot with zero jump cuts.',
        lightingScheme: 'Golden afternoon Studio Ghibli natural sunlight with soft atmospheric mist',
        soundCue: 'Rhythmic gravel footsteps, spring meadow breeze, fluttering scarf fabric',
        characterBlocking:
          'Approach (0-76f) -> Direct Eye Contact, Smile & Vertical Thumbs-Up at full speed (76-124f) -> Close Foreground Pass-By (124-155f) -> 180° Continuous Camera Rotation (146-190f) -> Rear-Following Run Receding (176-288f).',
        transition: 'cut',
      },
    },
  ];

  const audioTracks: AudioTrack[] = [
    {
      id: `ghibli-audio-${stamp}`,
      name: 'Ghibli_Countryside_Run_Wind_Stride.wav',
      volume: 0.82,
      muted: false,
      solo: false,
      durationFrames: 288,
      offsetFrame: 0,
      waveforms: makeWave(288, 0.22),
    },
  ];

  return {
    id: `scene-ghibli-continuous-${stamp}`,
    name: 'Ghibli 2D Anime · Continuous 180° Run',
    shots,
    layers,
    audioTracks,
    directorStyle: 'Studio Ghibli (Painterly Anime)',
    atmosphere: {
      lighting: 'golden-hour',
      ambientColor: '#E8F2DF',
      fogDensity: 0.14,
      vignette: 0.16,
    },
    lens: {
      focalLength: 35,
      aperture: 2.8,
      depthOfField: false,
    },
  };
}
