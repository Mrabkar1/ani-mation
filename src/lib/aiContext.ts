import { Layer, Project, Scene, ToolType, WorkspacePreset } from '../types/animation';

export interface LayerContextSummary {
  id: string;
  name: string;
  type: string;
  visible: boolean;
  locked: boolean;
  solo: boolean;
  opacity: number;
  blendMode: string;
  parentId: string | null;
  fill?: string;
  text?: string;
  transform: {
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    rotation: number;
    opacity: number;
  };
  effects: {
    id: string;
    name: string;
    type: string;
    enabled: boolean;
    intensity: number;
  }[];
  keyframeTracks: Record<
    string,
    {
      count: number;
      minFrame: number;
      maxFrame: number;
      interpolations: string[];
      samples: { frame: number; value: number; interpolation: string }[];
    }
  >;
  rigSummary?: {
    activePose: string;
    currentPhoneme: string;
    boneNames: string[];
  };
}

export interface EditorDiagnosticIssue {
  id: string;
  severity: 'info' | 'optimization' | 'warning';
  category: 'easing' | 'keyframes' | 'timing' | 'loop' | 'layers' | 'atmosphere';
  layerId?: string;
  layerName?: string;
  titleEn: string;
  titleFa: string;
  detailEn: string;
  detailFa: string;
  suggestedPromptEn: string;
  suggestedPromptFa: string;
}

export interface AiProjectContext {
  projectId: string;
  projectName: string;
  fps: number;
  totalFrames: number;
  currentFrame: number;
  isPlaying: boolean;
  loop: boolean;
  snapping: boolean;
  workArea: { start: number; end: number };
  width: number;
  height: number;
  activeWorkspace: WorkspacePreset | string;
  activeTool: ToolType | string;
  activeSceneId: string;
  activeSceneName: string;
  activeLayerId: string | null;
  camera: { zoom: number; panX: number; panY: number; roll: number };
  atmosphere?: Scene['atmosphere'];
  lens?: Scene['lens'];
  layers: LayerContextSummary[];
  audioTracks: {
    id: string;
    name: string;
    volume: number;
    muted: boolean;
    durationFrames: number;
    offsetFrame: number;
  }[];
  shots: {
    id: string;
    shotNumber: number;
    title: string;
    shotType: string;
    duration: number;
    cameraMove: string;
  }[];
  recentCommands: string[];
  diagnostics: EditorDiagnosticIssue[];
  reverseEngineering?: {
    jobId: string;
    fileName: string;
    status: string;
    overallConfidence?: number;
    characters: {
      id: string;
      name: string;
      role: string;
      confidence: number;
      primaryAction: string;
      cycleType: string;
    }[];
    layers: {
      id: string;
      name: string;
      category: string;
      depthPlane: string;
      confidence: number;
    }[];
  } | null;
}

function summarizeLayer(layer: Layer): LayerContextSummary {
  const keyframeTracks: LayerContextSummary['keyframeTracks'] = {};
  for (const [prop, rawKfs] of Object.entries(layer.keyframes || {})) {
    const kfs = (rawKfs || []).slice().sort((a, b) => a.frame - b.frame);
    if (kfs.length === 0) continue;
    keyframeTracks[prop] = {
      count: kfs.length,
      minFrame: kfs[0].frame,
      maxFrame: kfs[kfs.length - 1].frame,
      interpolations: Array.from(new Set(kfs.map((k) => k.interpolation))),
      samples: kfs.slice(0, 12).map((k) => ({
        frame: k.frame,
        value: Number(k.value.toFixed(2)),
        interpolation: k.interpolation,
      })),
    };
  }

  return {
    id: layer.id,
    name: layer.name.slice(0, 200),
    type: layer.type,
    visible: layer.visible,
    locked: layer.locked,
    solo: layer.solo,
    opacity: Number((layer.opacity ?? 1).toFixed(2)),
    blendMode: layer.blendMode,
    parentId: layer.parentId,
    fill: layer.fill,
    text: layer.text ? layer.text.slice(0, 120) : undefined,
    transform: {
      x: Number(layer.transform.x.toFixed(2)),
      y: Number(layer.transform.y.toFixed(2)),
      scaleX: Number(layer.transform.scaleX.toFixed(2)),
      scaleY: Number(layer.transform.scaleY.toFixed(2)),
      rotation: Number(layer.transform.rotation.toFixed(2)),
      opacity: Number((layer.transform.opacity ?? 1).toFixed(2)),
    },
    effects: (layer.effects || []).map((e) => ({
      id: e.id,
      name: e.name,
      type: e.type,
      enabled: e.enabled,
      intensity: Number(e.intensity.toFixed(2)),
    })),
    keyframeTracks,
    rigSummary: layer.rig
      ? {
          activePose: layer.rig.activePose,
          currentPhoneme: layer.rig.currentPhoneme,
          boneNames: layer.rig.bones.map((b) => `${b.id}:${b.name}`).slice(0, 20),
        }
      : undefined,
  };
}

/**
 * Pure mathematical analyzer inspecting real keyframes, interpolations, timing alignment, and effects.
 */
export function analyzeEditorProject(project: Project, scene: Scene): EditorDiagnosticIssue[] {
  const issues: EditorDiagnosticIssue[] = [];

  let linearKeyCount = 0;
  let redundantCount = 0;
  let nonLoopCount = 0;
  const layerSpans: { layer: Layer; maxFrame: number; minFrame: number }[] = [];

  for (const layer of scene.layers) {
    if (layer.locked && Object.keys(layer.keyframes || {}).length === 0) continue;

    let minF = Infinity;
    let maxF = -Infinity;
    let layerLinear = 0;
    let layerRedundant = 0;
    let layerBrokenLoop = false;

    for (const [prop, rawList] of Object.entries(layer.keyframes || {})) {
      const list = (rawList || []).slice().sort((a, b) => a.frame - b.frame);
      if (list.length === 0) continue;
      minF = Math.min(minF, list[0].frame);
      maxF = Math.max(maxF, list[list.length - 1].frame);

      for (let i = 0; i < list.length; i++) {
        if (list[i].interpolation === 'linear' && prop !== 'opacity' && list.length >= 2) {
          layerLinear++;
        }
        if (
          i > 0 &&
          i < list.length - 1 &&
          Math.abs(list[i].value - list[i - 1].value) < 0.001 &&
          Math.abs(list[i].value - list[i + 1].value) < 0.001
        ) {
          layerRedundant++;
        }
      }

      if (list.length >= 2) {
        const firstVal = list[0].value;
        const lastVal = list[list.length - 1].value;
        if (Math.abs(firstVal - lastVal) > 0.05 && prop !== 'opacity') {
          layerBrokenLoop = true;
        }
      }
    }

    if (maxF >= 0) {
      layerSpans.push({ layer, minFrame: minF, maxFrame: maxF });
    }

    if (layerLinear > 0) {
      linearKeyCount += layerLinear;
      issues.push({
        id: `diag-linear-${layer.id}`,
        severity: 'optimization',
        category: 'easing',
        layerId: layer.id,
        layerName: layer.name,
        titleEn: `Robotic linear easing on "${layer.name}"`,
        titleFa: `حرکت خطی و رباتیک روی لایه «${layer.name}»`,
        detailEn: `${layerLinear} keyframe(s) use linear interpolation. Upgrading to smooth cubic-bezier easing eliminates abrupt velocity changes.`,
        detailFa: `${layerLinear} کی‌فریم از نوع Linear هستند. تبدیل آن‌ها به منحنی Bezier یا EaseInOut حرکت را کاملاً نرم و طبیعی می‌کند.`,
        suggestedPromptEn: `Smooth all keyframes on layer "${layer.name}" with natural cubic-bezier easing.`,
        suggestedPromptFa: `حرکت لایه "${layer.name}" را با منحنی Bezier نرم‌تر و طبیعی‌تر کن.`,
      });
    }

    if (layerRedundant > 0) {
      redundantCount += layerRedundant;
      issues.push({
        id: `diag-redundant-${layer.id}`,
        severity: 'optimization',
        category: 'keyframes',
        layerId: layer.id,
        layerName: layer.name,
        titleEn: `Redundant flat keyframes on "${layer.name}"`,
        titleFa: `کی‌فریم‌های اضافی و تکراری در «${layer.name}»`,
        detailEn: `Found ${layerRedundant} redundant intermediate keyframe(s) holding identical values.`,
        detailFa: `${layerRedundant} کی‌فریم اضافی با مقدار تکراری شناسایی شد که قابل پاک‌سازی هستند.`,
        suggestedPromptEn: `Clean up redundant keyframes on layer "${layer.name}".`,
        suggestedPromptFa: `کی‌فریم‌های اضافی لایه "${layer.name}" را اصلاح و پاک‌سازی کن.`,
      });
    }

    if (project.loop && layerBrokenLoop) {
      nonLoopCount++;
    }
  }

  if (linearKeyCount === 0 && redundantCount === 0 && scene.layers.length > 0) {
    const unanimatedVisible = scene.layers.find(
      (l) => l.visible && !l.locked && Object.keys(l.keyframes || {}).length === 0
    );
    if (unanimatedVisible) {
      issues.push({
        id: `diag-static-${unanimatedVisible.id}`,
        severity: 'info',
        category: 'layers',
        layerId: unanimatedVisible.id,
        layerName: unanimatedVisible.name,
        titleEn: `"${unanimatedVisible.name}" has no animated keyframes`,
        titleFa: `لایه «${unanimatedVisible.name}» هنوز انیمیشن ندارد`,
        detailEn: `This visible layer is static across all ${project.totalFrames} frames. You can compose a natural entrance or ambient motion.`,
        detailFa: `این لایه در تمام ${project.totalFrames} فریم ثابت است. می‌توانید برای آن ورود طبیعی یا حرکت ملایم بسازید.`,
        suggestedPromptEn: `Create a natural entrance animation for "${unanimatedVisible.name}".`,
        suggestedPromptFa: `برای لایه "${unanimatedVisible.name}" یک انیمیشن ورود نرم و طبیعی ایجاد کن.`,
      });
    }
  }

  if (nonLoopCount > 0) {
    issues.push({
      id: 'diag-loop-continuity',
      severity: 'warning',
      category: 'loop',
      titleEn: `Loop continuity mismatch on ${nonLoopCount} layer(s)`,
      titleFa: `عدم پیوستگی Loop در ${nonLoopCount} لایه`,
      detailEn: `Playback Loop is enabled, but end frames do not smoothly return to start values at F${project.workArea.end}.`,
      detailFa: `حالت Loop فعال است اما مقدار انتهای انیمیشن برخی لایه‌ها به مقدار اولیه بازنمی‌گردد و پرش ایجاد می‌شود.`,
      suggestedPromptEn: `Make the active layer animation loop seamlessly at the end of the timeline.`,
      suggestedPromptFa: `انیمیشن لایه فعال را طوری تنظیم کن که بدون پرش به‌صورت نرم Loop شود.`,
    });
  }

  if (layerSpans.length >= 2) {
    const ends = layerSpans.map((s) => s.maxFrame);
    const spread = Math.max(...ends) - Math.min(...ends);
    if (spread > Math.max(24, Math.round(project.totalFrames * 0.45))) {
      issues.push({
        id: 'diag-timing-spread',
        severity: 'info',
        category: 'timing',
        titleEn: `Layer animation durations vary by ${spread} frames`,
        titleFa: `اختلاف زمان‌بندی ${spread} فریمی بین لایه‌ها`,
        detailEn: `Coordinating secondary layers to overlap or finish together improves scene pacing.`,
        detailFa: `بازه زمانی پایان حرکت لایه‌ها ناهماهنگ است؛ هم‌گام‌سازی آن‌ها ریتم صحنه را حرفه‌ای‌تر می‌کند.`,
        suggestedPromptEn: `Synchronize active layer timing with the primary scene rhythm.`,
        suggestedPromptFa: `زمان‌بندی لایه فعال را با ریتم اصلی و سایر لایه‌های صحنه هماهنگ کن.`,
      });
    }
  }

  if (!scene.atmosphere || (scene.atmosphere.fogDensity === 0 && scene.atmosphere.vignette < 0.15)) {
    issues.push({
      id: 'diag-atmosphere',
      severity: 'info',
      category: 'atmosphere',
      titleEn: 'Scene lighting and atmospheric depth are flat',
      titleFa: 'عمق نوری و اتمسفر صحنه تخت است',
      detailEn: `Adding subtle vignette and ambient contrast enhances visual focal hierarchy.`,
      detailFa: `افزودن نور محیطی کنترل‌شده و وینیت ملایم تمرکز بصری صحنه را بهتر می‌کند.`,
      suggestedPromptEn: 'Enhance scene lighting and color balance with subtle cinematic atmosphere.',
      suggestedPromptFa: 'نور و رنگ صحنه را با عمق سینمایی و کنتراست متعادل اصلاح کن.',
    });
  }

  return issues.slice(0, 8);
}

export function buildAiContext(
  project: Project,
  scene: Scene,
  extras?: {
    activeLayerId?: string | null;
    activeTool?: ToolType | string;
    activeWorkspace?: WorkspacePreset | string;
    recentCommands?: string[];
    reverseEngineering?: AiProjectContext['reverseEngineering'];
  }
): AiProjectContext {
  return {
    projectId: project.id,
    projectName: project.name.slice(0, 120),
    fps: project.fps,
    totalFrames: project.totalFrames,
    currentFrame: project.currentFrame,
    isPlaying: project.isPlaying,
    loop: project.loop,
    snapping: project.snapping,
    workArea: project.workArea,
    width: project.width,
    height: project.height,
    activeWorkspace: extras?.activeWorkspace || 'animation',
    activeTool: extras?.activeTool || 'select',
    activeSceneId: scene.id,
    activeSceneName: scene.name.slice(0, 120),
    activeLayerId: extras?.activeLayerId ?? null,
    camera: project.camera,
    atmosphere: scene.atmosphere,
    lens: scene.lens,
    layers: scene.layers.slice(0, 150).map(summarizeLayer),
    audioTracks: (scene.audioTracks || []).slice(0, 20).map((a) => ({
      id: a.id,
      name: a.name,
      volume: Number(a.volume.toFixed(2)),
      muted: a.muted,
      durationFrames: a.durationFrames,
      offsetFrame: a.offsetFrame,
    })),
    shots: (scene.shots || []).slice(0, 40).map((s) => ({
      id: s.id,
      shotNumber: s.shotNumber,
      title: s.title,
      shotType: s.shotType,
      duration: s.duration,
      cameraMove: s.cameraMove,
    })),
    recentCommands: (extras?.recentCommands || []).slice(0, 8),
    diagnostics: analyzeEditorProject(project, scene),
    reverseEngineering: extras?.reverseEngineering ?? null,
  };
}
