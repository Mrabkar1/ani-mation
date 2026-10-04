import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '10mb' }));

// Initialize Google Gen AI if key is present
const apiKey = process.env.GEMINI_API_KEY;
let aiClient: GoogleGenAI | null = null;
if (apiKey) {
  aiClient = new GoogleGenAI({ apiKey });
}

// AI Agent Endpoint - Interprets user instructions and generates animation commands
app.post('/api/ai/agent', async (req, res) => {
  const { prompt, projectContext, activeLayerId, currentFrame } = req.body;

  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  const systemInstruction = `You are the Kinetix Animation AI Studio Assistant and Production Engine.
The user will give you instructions to manipulate animations, create keyframes, adjust character rigs, generate storyboard beats, or create motion design graphics.
You MUST output a valid JSON response strictly in this format:
{
  "summary": "Brief 1-line description of actions taken",
  "explanation": "Detailed explanation of animation principles used (e.g., easing, anticipation, squash & stretch)",
  "commands": [
    {
      "type": "ADD_KEYFRAME" | "MOVE_LAYER" | "SET_TRANSFORM" | "CREATE_LAYER" | "APPLY_PRESET" | "ADD_STORYBOARD_SHOT" | "SET_CAMERA_KEYFRAME",
      "payload": { ... }
    }
  ]
}

Available command types & payloads:
1. ADD_KEYFRAME: { layerId: string, property: "x"|"y"|"scaleX"|"scaleY"|"rotation"|"opacity", frame: number, value: number, interpolation: "linear"|"easeIn"|"easeOut"|"easeInOut"|"bezier"|"hold" }
2. MOVE_LAYER: { layerId: string, deltaX: number, deltaY: number, startFrame: number, durationFrames: number, interpolation: string }
3. SET_TRANSFORM: { layerId: string, frame: number, x?: number, y?: number, rotation?: number, scaleX?: number, scaleY?: number, opacity?: number, interpolation?: string }
4. CREATE_LAYER: { name: string, type: "shape"|"text"|"vector"|"character"|"null"|"camera", properties: { x: number, y: number, width?: number, height?: number, fill?: string, text?: string } }
5. APPLY_PRESET: { layerId: string, presetName: "bounceIn"|"glitch"|"staggerPop"|"elasticScale"|"smoothFade"|"cameraShake", startFrame: number }
6. ADD_STORYBOARD_SHOT: { title: string, shotType: "Wide"|"Medium"|"Close-Up"|"Extreme Close-Up"|"Over-the-Shoulder", duration: number, action: string, cameraMove: string }
7. SET_CAMERA_KEYFRAME: { frame: number, zoom: number, panX: number, panY: number, roll: number }

Return ONLY pure valid JSON, no markdown codeblocks if possible, or standard \`\`\`json format.`;

  try {
    if (aiClient) {
      const response = await aiClient.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `${systemInstruction}\n\nProject Context:\n${JSON.stringify(
                  { projectContext, activeLayerId, currentFrame },
                  null,
                  2
                )}\n\nUser Request: "${prompt}"`,
              },
            ],
          },
        ],
      });

      const rawText = response.text || '';
      const cleanJson = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
      const parsed = JSON.parse(cleanJson);
      return res.json(parsed);
    }
  } catch (err: any) {
    console.warn('Gemini API call failed or unavailable, falling back to heuristic engine:', err?.message);
  }

  // Resilient fallback rule-based generation when offline or no API key
  const fallback = generateHeuristicCommands(prompt, activeLayerId || 'layer-1', currentFrame || 0);
  return res.json(fallback);
});

// Helper for offline / fallback generation
function generateHeuristicCommands(prompt: string, activeLayerId: string, currentFrame: number) {
  const p = prompt.toLowerCase();

  if (p.includes('move') || p.includes('حرکت') || p.includes('right') || p.includes('راست')) {
    return {
      summary: 'Moved active layer 240px right with smooth Ease-Out deceleration',
      explanation: 'Applied cubic bezier deceleration to mimic natural momentum and weight transfer.',
      commands: [
        {
          type: 'ADD_KEYFRAME',
          payload: { layerId: activeLayerId, property: 'x', frame: currentFrame, value: 400, interpolation: 'linear' }
        },
        {
          type: 'ADD_KEYFRAME',
          payload: { layerId: activeLayerId, property: 'x', frame: currentFrame + 24, value: 640, interpolation: 'easeOut' }
        },
        {
          type: 'ADD_KEYFRAME',
          payload: { layerId: activeLayerId, property: 'rotation', frame: currentFrame + 24, value: 12, interpolation: 'easeOut' }
        }
      ]
    };
  }

  if (p.includes('bounce') || p.includes('پرش') || p.includes('jump')) {
    return {
      summary: 'Applied Dynamic Elastic Bounce animation',
      explanation: 'Simulated spring physics with squash & stretch deformation on peak and landing.',
      commands: [
        {
          type: 'APPLY_PRESET',
          payload: { layerId: activeLayerId, presetName: 'bounceIn', startFrame: currentFrame }
        }
      ]
    };
  }

  if (p.includes('storyboard') || p.includes('استوری') || p.includes('scene') || p.includes('shot')) {
    return {
      summary: 'Generated cinematic 3-shot storyboard progression',
      explanation: 'Established spatial geography with an extreme wide shot, transitioned to medium action, culminating in dynamic close-up.',
      commands: [
        {
          type: 'ADD_STORYBOARD_SHOT',
          payload: { title: 'Establishing Environment', shotType: 'Wide', duration: 48, action: 'Hero surveys the neon cityscape from rooftop ledge', cameraMove: 'Slow Crane Down' }
        },
        {
          type: 'ADD_STORYBOARD_SHOT',
          payload: { title: 'Anticipation & Crouch', shotType: 'Medium', duration: 36, action: 'Character activates magnetic grapples, bracing for descent', cameraMove: 'Whip Pan Right' }
        },
        {
          type: 'ADD_STORYBOARD_SHOT',
          payload: { title: 'Focus on Visor HUD', shotType: 'Close-Up', duration: 24, action: 'Target lock engaged with holographic UI reflections', cameraMove: 'Push-In Zoom' }
        }
      ]
    };
  }

  if (p.includes('camera') || p.includes('دوربین') || p.includes('shake') || p.includes('pan')) {
    return {
      summary: 'Generated cinematic camera tracking keyframes',
      explanation: 'Combined 1.35x push-in zoom with high-frequency micro shake for dramatic tension.',
      commands: [
        {
          type: 'SET_CAMERA_KEYFRAME',
          payload: { frame: currentFrame, zoom: 1.0, panX: 0, panY: 0, roll: 0 }
        },
        {
          type: 'SET_CAMERA_KEYFRAME',
          payload: { frame: currentFrame + 30, zoom: 1.45, panX: -80, panY: -30, roll: 2.5 }
        },
        {
          type: 'APPLY_PRESET',
          payload: { layerId: activeLayerId, presetName: 'cameraShake', startFrame: currentFrame }
        }
      ]
    };
  }

  // Default smart animation command generator
  return {
    summary: 'Generated kinetic motion transformation with multi-axis easing',
    explanation: 'Created staggered position, scale anticipation, and rotation keyframes respecting 12 principles of animation.',
    commands: [
      {
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayerId, property: 'scaleX', frame: currentFrame, value: 1.0, interpolation: 'easeInOut' }
      },
      {
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayerId, property: 'scaleX', frame: currentFrame + 12, value: 1.25, interpolation: 'easeOut' }
      },
      {
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayerId, property: 'rotation', frame: currentFrame + 24, value: -15, interpolation: 'bezier' }
      },
      {
        type: 'ADD_KEYFRAME',
        payload: { layerId: activeLayerId, property: 'opacity', frame: currentFrame + 30, value: 0.95, interpolation: 'linear' }
      }
    ]
  };
}

// AI Lip Sync Generator - Converts dialogue text into timed phonemes (Rest, A, E, O, M)
app.post('/api/ai/lip-sync', async (req, res) => {
  const { text, fps = 24, startFrame = 0 } = req.body;
  if (!text) return res.status(400).json({ error: 'Text dialogue is required' });

  try {
    if (aiClient) {
      const response = await aiClient.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are an animation lip sync phoneme generator.
Phonemes allowed: "Rest", "A", "E", "O", "M".
Dialogue text: "${text}".
Framerate: ${fps} fps. Start Frame: ${startFrame}.
Analyze the syllables and output valid JSON:
{
  "dialogue": "${text}",
  "totalDurationFrames": number,
  "phonemeKeyframes": [
    { "frame": number, "phoneme": "Rest"|"A"|"E"|"O"|"M" }
  ]
}`,
              },
            ],
          },
        ],
      });
      const rawText = response.text || '';
      const cleanJson = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
      return res.json(JSON.parse(cleanJson));
    }
  } catch (err: any) {
    console.warn('Gemini lip sync fallback:', err?.message);
  }

  // Heuristic rule-based lip-sync decomposition
  const words = text.split(/\s+/);
  const keyframes: { frame: number; phoneme: string }[] = [];
  let currentF = startFrame;

  keyframes.push({ frame: currentF, phoneme: 'Rest' });
  currentF += 2;

  words.forEach((w: string) => {
    const chars = w.toLowerCase().split('');
    chars.forEach((c: string) => {
      let ph = 'Rest';
      if ('aeiou'.includes(c)) {
        if ('ao'.includes(c)) ph = 'O';
        else if (c === 'a') ph = 'A';
        else ph = 'E';
      } else if ('bmp'.includes(c)) {
        ph = 'M';
      } else {
        ph = 'E';
      }
      keyframes.push({ frame: currentF, phoneme: ph });
      currentF += 3;
    });
    keyframes.push({ frame: currentF, phoneme: 'Rest' });
    currentF += 4;
  });

  return res.json({
    dialogue: text,
    totalDurationFrames: currentF - startFrame,
    phonemeKeyframes: keyframes,
  });
});

// AI Background & Environment Synthesizer
app.post('/api/ai/background', async (req, res) => {
  const { prompt } = req.body;
  const p = (prompt || 'cyberpunk neon city').toLowerCase();

  try {
    if (aiClient) {
      const response = await aiClient.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are an SVG animation vector background generator.
Generate a high quality visual environment layer for an animation canvas.
Prompt: "${prompt}"
Return valid JSON:
{
  "layerName": string,
  "theme": string,
  "primaryColor": string,
  "secondaryColor": string,
  "svgElements": string (pure SVG markup suitable to be placed in an svg viewBox="0 0 960 540")
}`,
              },
            ],
          },
        ],
      });
      const rawText = response.text || '';
      const cleanJson = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
      return res.json(JSON.parse(cleanJson));
    }
  } catch (err: any) {
    console.warn('Gemini background fallback:', err?.message);
  }

  // Fallback high quality procedural SVG background
  return res.json({
    layerName: 'AI Environment: ' + prompt,
    theme: p,
    primaryColor: '#8b5cf6',
    secondaryColor: '#06b6d4',
    svgElements: `<defs>
      <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0f0c1b"/>
        <stop offset="60%" stop-color="#2a0845"/>
        <stop offset="100%" stop-color="#64147d"/>
      </linearGradient>
      <radialGradient id="sunGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#ff007f" stop-opacity="0.9"/>
        <stop offset="100%" stop-color="#7928ca" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="960" height="540" fill="url(#skyGrad)"/>
    <circle cx="480" cy="220" r="140" fill="url(#sunGlow)"/>
    <path d="M0,320 L120,290 L240,340 L380,270 L520,330 L660,260 L800,310 L960,280 L960,540 L0,540 Z" fill="#140727" opacity="0.8"/>
    <path d="M0,380 L180,360 L360,400 L540,350 L720,390 L960,360 L960,540 L0,540 Z" fill="#0d041a"/>`,
  });
});

// AI Decoupage & Automatic Camera Placement Engine
app.post('/api/ai/decoupage', async (req, res) => {
  const { scriptPrompt, directorStyle = 'Cinematic Standard', fps = 24 } = req.body;

  if (!scriptPrompt) {
    return res.status(400).json({ error: 'scriptPrompt is required' });
  }

  const systemPrompt = `You are an elite cinematic animation director and master of decoupage and camera blocking.
Your task is to take a screenplay beat or animation scene prompt and break it down into an expert Shot-List (Decoupage) with precise camera positioning, focal lengths, movement types, and staging rules.
Script Premise: "${scriptPrompt}"
Director Style: "${directorStyle}"

You MUST output ONLY a valid JSON object strictly matching this schema:
{
  "sceneTitle": string,
  "visualTheme": string,
  "directorVision": string,
  "atmosphere": {
    "lighting": "neon-cyberpunk" | "noir-contrast" | "golden-hour" | "foggy-night" | "daylight-highkey",
    "ambientColor": string,
    "fogDensity": number,
    "vignette": number
  },
  "shots": [
    {
      "shotNumber": number,
      "title": string,
      "shotType": "Wide" | "Medium" | "Close-Up" | "Extreme Close-Up" | "Over-the-Shoulder" | "Crane",
      "duration": number (frames),
      "action": string,
      "dialogue": string,
      "cameraMove": string,
      "thumbnailColor": string,
      "characters": string[],
      "cameraSetup": {
        "angleName": string,
        "focalLength": number (18, 24, 35, 50, 85, or 135),
        "aperture": number (e.g. 1.8, 2.8, 4.0),
        "movementType": "static" | "pan" | "tilt" | "dolly-in" | "dolly-out" | "crane-up" | "crane-down" | "tracking" | "whip-pan" | "handheld",
        "framingRule": "rule-of-thirds" | "center" | "golden-ratio" | "dutch-angle" | "lead-room",
        "cameraCoords": { "x": number, "y": number, "z": number },
        "targetCoords": { "x": number, "y": number, "z": number },
        "fov": number
      },
      "decoupageNotes": {
        "visualIntent": string,
        "transition": "cut" | "whip-pan" | "dissolve" | "match-cut" | "fade-to-black",
        "lightingScheme": string,
        "soundCue": string,
        "characterBlocking": string
      }
    }
  ]
}`;

  try {
    if (aiClient) {
      const response = await aiClient.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          {
            role: 'user',
            parts: [{ text: systemPrompt }],
          },
        ],
      });
      const rawText = response.text || '';
      const cleanJson = rawText.replace(/```json/g, '').replace(/```/g, '').trim();
      return res.json(JSON.parse(cleanJson));
    }
  } catch (err: any) {
    console.warn('Gemini decoupage fallback:', err?.message);
  }

  // Fallback cinematic decoupage generator
  return res.json({
    sceneTitle: `Decoupage: ${scriptPrompt.slice(0, 30)}...`,
    visualTheme: directorStyle,
    directorVision: 'Dynamic spatial staging with rhythmically escalating shot sizes and intentional camera acceleration.',
    atmosphere: {
      lighting: 'neon-cyberpunk',
      ambientColor: '#8b5cf6',
      fogDensity: 0.4,
      vignette: 0.35,
    },
    shots: [
      {
        shotNumber: 1,
        title: 'Master Establishing Geography',
        shotType: 'Wide',
        duration: 48,
        action: 'Hero surveys the perimeter as atmospheric smog curls around neon structures.',
        dialogue: '',
        cameraMove: 'Slow Crane Down (-15° tilt)',
        thumbnailColor: '#1e1b4b',
        characters: ['Hero Runner'],
        cameraSetup: {
          angleName: 'High Angle Overhead Crane',
          focalLength: 24,
          aperture: 4.0,
          movementType: 'crane-down',
          framingRule: 'golden-ratio',
          cameraCoords: { x: 480, y: 120, z: -350 },
          targetCoords: { x: 480, y: 320, z: 0 },
          fov: 65,
        },
        decoupageNotes: {
          visualIntent: 'Establish environment scale and isolation of the character.',
          transition: 'cut',
          lightingScheme: 'Volumetric backlighting with cyan horizon rim',
          soundCue: 'Distant siren drone + low-end synth bass pad',
          characterBlocking: 'Subject stationary on rooftop apex looking screen-right',
        },
      },
      {
        shotNumber: 2,
        title: 'Anticipation & Footing Acceleration',
        shotType: 'Medium',
        duration: 36,
        action: 'Hero drops into sprint, magnetic boots sparking against chrome gantry.',
        dialogue: 'Systems locked. Engaging propulsion.',
        cameraMove: 'Lateral Dolly Tracking (Right to Left)',
        thumbnailColor: '#3b0764',
        characters: ['Hero Runner'],
        cameraSetup: {
          angleName: 'Profile Tracking Level',
          focalLength: 35,
          aperture: 2.8,
          movementType: 'tracking',
          framingRule: 'lead-room',
          cameraCoords: { x: 300, y: 320, z: -180 },
          targetCoords: { x: 480, y: 320, z: 0 },
          fov: 48,
        },
        decoupageNotes: {
          visualIntent: 'Inject kinetic momentum and forward vector velocity.',
          transition: 'whip-pan',
          lightingScheme: 'Strobe rim-light matching footsteps',
          soundCue: 'Rapid boot impacts + servo whir',
          characterBlocking: 'Diagonal sprint traverse across frame left to right',
        },
      },
      {
        shotNumber: 3,
        title: 'Visor Target Acquisition',
        shotType: 'Close-Up',
        duration: 24,
        action: 'Target reticle snaps onto aerial drone sensor array. Visor illuminates with HUD reflections.',
        dialogue: '',
        cameraMove: 'Push-In Zoom (Snap Dolly)',
        thumbnailColor: '#0c2e3b',
        characters: ['Hero Runner'],
        cameraSetup: {
          angleName: 'Low Angle Heroic Tight',
          focalLength: 85,
          aperture: 1.8,
          movementType: 'dolly-in',
          framingRule: 'rule-of-thirds',
          cameraCoords: { x: 460, y: 300, z: -100 },
          targetCoords: { x: 480, y: 280, z: 0 },
          fov: 28,
        },
        decoupageNotes: {
          visualIntent: 'Intimate focal lock revealing micro-expressions and tactical focus.',
          transition: 'cut',
          lightingScheme: 'Internal cyan HUD visor glow bouncing onto cheekbones',
          soundCue: 'High-frequency digital targeting chirp',
          characterBlocking: 'Head turns sharp 45° to match drone flight vector',
        },
      },
      {
        shotNumber: 4,
        title: 'Kinetic Cable Grapple Deploy',
        shotType: 'Extreme Close-Up',
        duration: 36,
        action: 'Hero wrist launcher triggers; pressurized cable pierces rain mist towards target.',
        dialogue: '',
        cameraMove: 'Dutch Angle Whip Pan (+25° roll)',
        thumbnailColor: '#172554',
        characters: ['Hero Runner'],
        cameraSetup: {
          angleName: 'Canted Dutch Angle Impact',
          focalLength: 50,
          aperture: 2.0,
          movementType: 'whip-pan',
          framingRule: 'dutch-angle',
          cameraCoords: { x: 520, y: 340, z: -120 },
          targetCoords: { x: 480, y: 320, z: 0 },
          fov: 42,
        },
        decoupageNotes: {
          visualIntent: 'Visceral climax of the action beat with disorienting dynamic angle.',
          transition: 'match-cut',
          lightingScheme: 'Muzzle spark flare illuminating droplets',
          soundCue: 'Compressed air pop + metallic cable hiss',
          characterBlocking: 'Arm thrust forward in foreshortened perspective',
        },
      },
    ],
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, () => {
    console.log(`Kinetix Animation Studio server running on port ${PORT}`);
  });
}

startServer();
