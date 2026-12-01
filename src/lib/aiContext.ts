import { Project, Scene } from '../types/animation';

/** What the agent needs to target real layers (sent as `projectContext`; ids/names/types only, no artwork). */
export interface AiProjectContext {
  fps: number;
  totalFrames: number;
  width: number;
  height: number;
  layers: { id: string; name: string; type: string }[];
}

export function buildAiContext(project: Project, scene: Scene): AiProjectContext {
  return {
    fps: project.fps,
    totalFrames: project.totalFrames,
    width: project.width,
    height: project.height,
    layers: scene.layers.slice(0, 200).map((l) => ({ id: l.id, name: l.name.slice(0, 200), type: l.type })),
  };
}
