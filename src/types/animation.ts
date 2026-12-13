export type ToolType =
  | 'select'
  | 'move'
  | 'rotate'
  | 'scale'
  | 'transform'
  | 'anchor'
  | 'pen'
  | 'brush'
  | 'pencil'
  | 'eraser'
  | 'shape'
  | 'text'
  | 'gradient'
  | 'fill'
  | 'stroke'
  | 'mask'
  | 'crop'
  | 'camera'
  | 'bone'
  | 'puppet'
  | 'hand'
  | 'zoom';

export type ShapeSubtype = 'rect' | 'circle' | 'polygon' | 'star';

export type ViewMode =
  | 'design'
  | 'animation'
  | 'camera'
  | 'wireframe'
  | 'outline'
  | 'render';

export type WorkspacePreset =
  | 'overview'
  | 'reports'
  | 'decoupage'
  | 'storyboard'
  | 'animation'
  | 'character'
  | 'motion'
  | 'graph'
  | 'lens'
  | 'ai-studio'
  | 'reverse-engineering'
  | 'assets'
  | 'render'
  | 'infra'
  | 'settings';

export type InterpolationType =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'bounce'
  | 'elastic'
  | 'bezier'
  | 'hold';

export type LayerType =
  | 'vector'
  | 'raster'
  | 'shape'
  | 'text'
  | 'character'
  | 'camera'
  | 'light'
  | 'audio'
  | 'video'
  | 'null'
  | 'adjustment';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'soft-light';

export interface BezierHandles {
  inX: number; // 0 to 1 relative to keyframe distance
  inY: number;
  outX: number;
  outY: number;
}

export interface Keyframe {
  id: string;
  frame: number;
  value: number;
  interpolation: InterpolationType;
  bezierHandles?: BezierHandles;
  isEstimated?: boolean;
  confidence?: number;
}

export interface LayerTransform {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // degrees
  anchorX: number;  // 0-1 or pixel offset
  anchorY: number;
  opacity: number;  // 0-1
}

export interface Bone {
  id: string;
  name: string;
  parentId: string | null;
  length: number;
  restAngle: number;
  currentAngle: number;
  color: string;
}

export interface Joint {
  id: string;
  name: string;
  x: number;
  y: number;
}

export interface CharacterRig {
  bones: Bone[];
  joints: Joint[];
  activePose: string;
  currentPhoneme: 'Rest' | 'A' | 'E' | 'O' | 'M';
  // Viseme track from the AI lip-sync tool (stored with the project)
  lipSyncTrack?: { frame: number; phoneme: 'Rest' | 'A' | 'E' | 'O' | 'M' }[];
}

export interface LayerEffect {
  id: string;
  name: string;
  type: 'blur' | 'dropShadow' | 'glow' | 'glitch' | 'colorAdjust';
  enabled: boolean;
  intensity: number;
}

export interface Layer {
  id: string;
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  solo: boolean;
  opacity: number;
  blendMode: BlendMode;
  parentId: string | null;
  colorTag: string;
  expandedInTimeline?: boolean;

  // Base transform at current static state
  transform: LayerTransform;

  // Visual appearance properties
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  shapeSubtype?: ShapeSubtype;
  width?: number;
  height?: number;
  borderRadius?: number;
  text?: string;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  svgPath?: string;
  imageSrc?: string;
  videoSrc?: string;
  startFrame?: number;
  // Generated vector artwork (AI background & freehand pen/brush strokes): validated path data, drawn in a viewBox of width x height
  vectorShapes?: { d: string; fill: string; opacity: number; stroke?: string; strokeWidth?: number }[];
  gradientStops?: [string, string];

  // Character specific
  rig?: CharacterRig;

  // Effects stack
  effects: LayerEffect[];

  // Animated Keyframes per property
  keyframes: {
    x?: Keyframe[];
    y?: Keyframe[];
    scaleX?: Keyframe[];
    scaleY?: Keyframe[];
    rotation?: Keyframe[];
    opacity?: Keyframe[];
    [key: string]: Keyframe[] | undefined;
  };
}

export interface AudioTrack {
  id: string;
  name: string;
  volume: number; // 0-1
  muted: boolean;
  solo: boolean;
  waveforms: number[]; // pre-computed normalized peaks 0-1 for waveform rendering
  durationFrames: number;
  offsetFrame: number;
  audioSrc?: string;
}

export interface CameraSetup {
  angleName: string;
  focalLength: number; // 18, 24, 35, 50, 85, 135
  aperture: number;
  movementType: 'static' | 'pan' | 'tilt' | 'dolly-in' | 'dolly-out' | 'crane-up' | 'crane-down' | 'tracking' | 'whip-pan' | 'handheld';
  framingRule: 'rule-of-thirds' | 'center' | 'golden-ratio' | 'dutch-angle' | 'lead-room';
  cameraCoords: { x: number; y: number; z: number };
  targetCoords: { x: number; y: number; z: number };
  fov: number; // field of view in degrees (e.g. 60, 45, 25)
}

export interface DecoupageNotes {
  visualIntent: string;
  transition: 'cut' | 'whip-pan' | 'dissolve' | 'match-cut' | 'fade-to-black';
  lightingScheme: string;
  soundCue: string;
  characterBlocking: string;
}

export interface Shot {
  id: string;
  shotNumber: number;
  title: string;
  shotType: 'Wide' | 'Medium' | 'Close-Up' | 'Extreme Close-Up' | 'Over-the-Shoulder' | 'Crane';
  duration: number; // in frames
  action: string;
  dialogue?: string;
  cameraMove: string;
  thumbnailColor: string;
  thumbnailGraphic?: string;
  characters: string[];
  cameraSetup?: CameraSetup;
  decoupageNotes?: DecoupageNotes;
}

export interface SceneAtmosphere {
  lighting: 'neon-cyberpunk' | 'noir-contrast' | 'golden-hour' | 'foggy-night' | 'daylight-highkey';
  ambientColor: string;
  fogDensity: number; // 0-1
  vignette: number;   // 0-1
}

export type SmartLensModeId =
  | 'portrait'
  | 'landscape'
  | 'architecture'
  | 'street'
  | 'product'
  | 'night'
  | 'macro'
  | 'cinematic-action';

export interface SceneLens {
  focalLength: 18 | 24 | 35 | 50 | 85 | 135;
  aperture: number;
  depthOfField: boolean;
  mode?: SmartLensModeId;
  framingRule?: CameraSetup['framingRule'];
  focusTargetLayerId?: string | null;
  shutterSpeed?: string;
  iso?: number;
  exposureBias?: number;
  perspectiveCorrection?: number;
}

export interface SmartLensAnalysisResult {
  analysisId: string;
  sceneUnderstanding: {
    sceneType: string;
    environment: string;
    lightingCondition: string;
    compositionSummary: string;
    sceneStoryIntent: string;
    userGoalHypothesis: string;
    confidence: number;
    detectedSubjects: {
      name: string;
      role: string;
      prominence: 'primary' | 'secondary' | 'background';
      distancePlane: 'foreground' | 'midground' | 'background';
      actionOrState: string;
      layerId?: string;
    }[];
  };
  recommendedMode: {
    modeId: SmartLensModeId;
    title: string;
    reason: string;
    secondaryModes: {
      modeId: SmartLensModeId;
      title: string;
      whyRelevant: string;
    }[];
  };
  opticalRecommendations: {
    focalLength: 18 | 24 | 35 | 50 | 85 | 135;
    focalReason: string;
    aperture: number;
    apertureReason: string;
    depthOfField: boolean;
    dofReason: string;
    framingRule: CameraSetup['framingRule'];
    framingReason: string;
    focusTargetName: string;
    focusTargetLayerId?: string | null;
    perspectiveNote: string;
    cameraSettings: {
      shutterSpeed: string;
      shutterReason: string;
      iso: number;
      isoReason: string;
      exposureBias: number;
      whiteBalanceK: number;
      perspectiveCorrection: number;
    };
  };
  adaptiveUiConfig: {
    essentialControls: string[];
    hiddenControls: string[];
    suggestedOverlay: 'rule-of-thirds' | 'golden-ratio' | 'center' | 'lead-room' | 'dutch-angle';
    surfacePriorityNote: string;
  };
  predictiveSuggestions: {
    id: string;
    category: 'angle' | 'composition' | 'lens' | 'lighting';
    title: string;
    rationale: string;
    impactLabel: string;
    actionPatch: {
      focalLength?: 18 | 24 | 35 | 50 | 85 | 135;
      aperture?: number;
      depthOfField?: boolean;
      mode?: SmartLensModeId;
      framingRule?: CameraSetup['framingRule'];
      cameraPanX?: number;
      cameraPanY?: number;
      cameraZoom?: number;
      cameraRoll?: number;
      exposureBias?: number;
      perspectiveCorrection?: number;
    };
  }[];
  learningApplied: {
    personalized: boolean;
    summary: string;
    priorInteractions: number;
  };
}

export interface SmartLensLearnedProfile {
  sceneType: string;
  preferredMode: SmartLensModeId;
  preferredFocalLength: number;
  preferredAperture: number;
  preferredFramingRule: CameraSetup['framingRule'];
  dofPreferred: boolean;
  interactionCount: number;
  acceptanceCount: number;
  updatedAt: string;
}

export interface Scene {
  id: string;
  name: string;
  shots: Shot[];
  layers: Layer[];
  audioTracks: AudioTrack[];
  atmosphere?: SceneAtmosphere;
  lens?: SceneLens;
  directorialNotes?: string;
  directorStyle?: string;
}

export interface Asset {
  id: string;
  name: string;
  type: 'character' | 'background' | 'prop' | 'image' | 'video' | 'audio' | 'preset' | '3d';
  category: string;
  thumbnail: string;
  dataUrl?: string;
  tags: string[];
  dimensions?: { width: number; height: number };
}

export interface CameraData {
  zoom: number;
  panX: number;
  panY: number;
  roll: number;
}

export type ResolutionPresetId =
  | '360p'
  | '480p'
  | '720p'
  | '1080p'
  | '1440p'
  | '4K'
  | 'Square'
  | 'Story';

export type FrameRatePreset = 24 | 30 | 48 | 60 | 90 | 120;

export interface RenderSettings {
  resolution: ResolutionPresetId;
  width: number;
  height: number;
  fps: FrameRatePreset;
  format: 'mp4' | 'webm' | 'gif' | 'png-seq' | 'json';
  quality: number; // 1-100
  transparent: boolean;
  frameRange: [number, number];
}

export interface Project {
  id: string;
  name: string;
  fps: number;
  totalFrames: number;
  width: number;
  height: number;
  currentFrame: number;
  isPlaying: boolean;
  playbackSpeed?: number;
  loop: boolean;
  snapping: boolean;
  workArea: {
    start: number;
    end: number;
  };
  activeSceneId: string;
  scenes: Scene[];
  assets: Asset[];
  camera: CameraData;
  settings: RenderSettings;
  lastSaved: string;
}

export interface Command {
  id: string;
  name: string;
  timestamp: number;
  execute: () => void;
  undo: () => void;
}
