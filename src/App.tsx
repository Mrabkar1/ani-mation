/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import {
  Project,
  Layer,
  ToolType,
  ShapeSubtype,
  ViewMode,
  WorkspacePreset,
  LayerTransform,
  InterpolationType,
  CharacterRig,
  CameraData,
  Asset,
  AudioTrack,
  Shot,
  Scene,
  SceneLens,
  SmartLensAnalysisResult,
  ResolutionPresetId,
  FrameRatePreset,
} from './types/animation';
import { INITIAL_PROJECT, INITIAL_LAYERS, INITIAL_AUDIO_TRACKS } from './data/initialProject';
import { SAMPLE_ANIMATIONS } from './data/sampleAnimations';
import { RESOLUTION_DIMS_MAP } from './data/videoProfiles';
import { commandManager, ICommand } from './engine/commandManager';
import { AiApplyResult, applyAiCommands } from './engine/aiCommands';
import { applyPresetToLayer } from './engine/motionPresets';
import { getInterpolatedLayerTransform } from './engine/animationEngine';
import {
  cutSceneFrameRange,
  reorderScenesList,
  splitShotsAtFrame,
} from './engine/timelineEditor';
import { ApiError, errorMessage } from './lib/api';
import { buildAiContext } from './lib/aiContext';
import { forgetSavedRef, loadSavedProject, saveProject } from './lib/projectStore';
import { audioEngine } from './engine/audioEngine';
import { useI18n } from './i18n/LanguageContext';
import { useSystemStatus } from './context/SystemStatusContext';
import { GlobalFeedbackOverlay } from './components/common/GlobalFeedbackOverlay';

// Core Stage Components (immediately interactive on editor view)
import { TopNavigation } from './components/layout/TopNavigation';
import { SystemStatusBar } from './components/layout/SystemStatusBar';
import { StudioSidebar } from './components/layout/StudioSidebar';
import { LeftToolPanel } from './components/layout/LeftToolPanel';
import { CanvasViewport } from './components/viewport/CanvasViewport';
import { TimelinePanel } from './components/timeline/TimelinePanel';
import { GraphEditor } from './components/graph/GraphEditor';
import { LayersPanel } from './components/layers/LayersPanel';
import { CharacterRigPanel } from './components/character/CharacterRigPanel';
import { MotionPresetsPanel } from './components/motion/MotionPresetsPanel';
import { PageStageTransition } from './motion/motionPrimitives';

// Lazy-loaded Heavy Multi-Page Workspaces, Modals & AI Panels for chunk splitting
const StoryboardWorkspace = lazy(() =>
  import('./components/storyboard/StoryboardWorkspace').then((m) => ({ default: m.StoryboardWorkspace }))
);
const AiAssistantPanel = lazy(() =>
  import('./components/ai/AiAssistantPanel').then((m) => ({ default: m.AiAssistantPanel }))
);
const SceneDirectorConsole = lazy(() =>
  import('./components/director/SceneDirectorConsole').then((m) => ({ default: m.SceneDirectorConsole }))
);
const AiDecoupageDirectorWorkspace = lazy(() =>
  import('./components/director/AiDecoupageDirectorWorkspace').then((m) => ({
    default: m.AiDecoupageDirectorWorkspace,
  }))
);
const SmartLensWorkspace = lazy(() =>
  import('./components/lens/SmartLensWorkspace').then((m) => ({ default: m.SmartLensWorkspace }))
);
const StudioOverviewPage = lazy(() =>
  import('./components/pages/StudioOverviewPage').then((m) => ({ default: m.StudioOverviewPage }))
);
const StudioReportsPage = lazy(() =>
  import('./components/pages/StudioReportsPage').then((m) => ({ default: m.StudioReportsPage }))
);
const AiProductionPage = lazy(() =>
  import('./components/pages/AiProductionPage').then((m) => ({ default: m.AiProductionPage }))
);
const AssetsLibraryPage = lazy(() =>
  import('./components/pages/AssetsLibraryPage').then((m) => ({ default: m.AssetsLibraryPage }))
);
const RenderExportPage = lazy(() =>
  import('./components/pages/RenderExportPage').then((m) => ({ default: m.RenderExportPage }))
);
const StudioSettingsPage = lazy(() =>
  import('./components/pages/StudioSettingsPage').then((m) => ({ default: m.StudioSettingsPage }))
);
const InfrastructureControlPage = lazy(() =>
  import('./components/pages/InfrastructureControlPage').then((m) => ({
    default: m.InfrastructureControlPage,
  }))
);
const ReverseEngineeringPage = lazy(() =>
  import('./components/pages/ReverseEngineeringPage').then((m) => ({
    default: m.ReverseEngineeringPage,
  }))
);
const CommandPalette = lazy(() =>
  import('./components/modals/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const QuickStartGuideModal = lazy(() =>
  import('./components/modals/QuickStartGuideModal').then((m) => ({
    default: m.QuickStartGuideModal,
  }))
);

export default function App() {
  const [project, setProject] = useState<Project>(INITIAL_PROJECT);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspacePreset>('animation');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>('layer-hero');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Tool states
  const [activeTool, setActiveTool] = useState<ToolType>('select');
  const [activeShapeSubtype, setActiveShapeSubtype] = useState<ShapeSubtype>('rect');
  const [fillColor, setFillColor] = useState<string>('#8b5cf6');
  const [strokeColor, setStrokeColor] = useState<string>('#ffffff');
  const [strokeWidth, setStrokeWidth] = useState<number>(2);

  // Viewport states
  const [viewMode, setViewMode] = useState<ViewMode>('animation');
  const [onionSkinEnabled, setOnionSkinEnabled] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [showSafeAreas, setShowSafeAreas] = useState<boolean>(false);
  const [showMotionPath, setShowMotionPath] = useState<boolean>(true);

  // Panels & Overlays
  const [isGraphEditorOpen, setIsGraphEditorOpen] = useState<boolean>(false);
  const [isAiPanelOpen, setIsAiPanelOpen] = useState<boolean>(false);
  const [isDirectorConsoleOpen, setIsDirectorConsoleOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [isQuickGuideOpen, setIsQuickGuideOpen] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isMobileInspectorOpen, setIsMobileInspectorOpen] = useState<boolean>(false);
  const [reSessionId] = useState<string>(() => {
    try {
      const existing = window.sessionStorage.getItem('kinetix_re_session');
      if (existing) return existing;
      const fresh = `studio-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      window.sessionStorage.setItem('kinetix_re_session', fresh);
      return fresh;
    } catch {
      return 'studio-default';
    }
  });
  const [activeReJob, setActiveReJob] = useState<any | null>(null);
  const { t } = useI18n();
  const { pushToast, setRequestedInfraModule } = useSystemStatus();
  // Persistence (/api/projects): status shown in the top bar
  const [saveStatus, setSaveStatus] = useState<
    { state: 'idle' | 'loading' | 'saving' | 'saved' | 'error'; text?: string; at?: string }
  >({ state: 'idle' });
  const [isDirty, setIsDirty] = useState(false);
  const suppressDirtyRef = useRef(true); // the initial / loaded project is not a user change
  const projectRef = useRef(project);
  projectRef.current = project;
  const saveInFlightRef = useRef(false);
  const lastSavedText =
    saveStatus.state === 'loading'
      ? t('loadingProject')
      : saveStatus.state === 'saving'
      ? t('saving')
      : saveStatus.state === 'error'
      ? saveStatus.text || t('saveFailed', { msg: '' })
      : isDirty
      ? t('unsavedChanges')
      : saveStatus.state === 'saved'
      ? t('savedAt', { time: saveStatus.at || '' })
      : t('notSavedYet');

  // Edits (not playback / scrubbing) mark the project dirty.
  useEffect(() => {
    if (suppressDirtyRef.current) {
      suppressDirtyRef.current = false;
      return;
    }
    setIsDirty(true);
  }, [project.scenes, project.assets, project.name, project.settings, project.fps, project.totalFrames, project.width, project.height]);

  const handleSave = useCallback(async () => {
    if (saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setSaveStatus({ state: 'saving' });
    const snapshot = projectRef.current;
    try {
      const { updatedAt } = await saveProject(snapshot);
      if (projectRef.current === snapshot) setIsDirty(false);
      setSaveStatus({ state: 'saved', at: new Date(updatedAt).toLocaleTimeString() });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'version_conflict') {
        const keepMine = window.confirm(t('versionConflictConfirm'));
        if (keepMine) {
          forgetSavedRef();
          saveInFlightRef.current = false;
          return handleSave();
        }
        setSaveStatus({ state: 'error', text: t('newerCopyExists') });
      } else {
        const msg = t('saveFailed', { msg: errorMessage(err) });
        setSaveStatus({ state: 'error', text: msg });
        pushToast({
          level: 'error',
          message: msg,
          errorId: err instanceof ApiError ? err.errorId : undefined,
          onRetry: () => {
            void saveRef.current();
          },
        });
      }
    } finally {
      saveInFlightRef.current = false;
    }
  }, [pushToast, t]);
  const saveRef = useRef(handleSave);
  saveRef.current = handleSave;

  // Restore the last project saved from this browser.
  useEffect(() => {
    let cancelled = false;
    setSaveStatus({ state: 'loading' });
    loadSavedProject()
      .then((res) => {
        if (cancelled) return;
        if (res) {
          suppressDirtyRef.current = true;
          setProject(res.project);
          const firstScene = res.project.scenes.find((s) => s.id === res.project.activeSceneId) || res.project.scenes[0];
          setSelectedLayerId(firstScene?.layers[0]?.id || null);
          setSaveStatus({ state: 'saved', at: new Date(res.updatedAt).toLocaleTimeString() });
        } else {
          setSaveStatus({ state: 'idle' });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          const msg = t('couldNotLoad', { msg: errorMessage(err) });
          setSaveStatus({ state: 'error', text: msg });
          pushToast({
            level: 'warning',
            message: msg,
            errorId: err instanceof ApiError ? err.errorId : undefined,
            onRetry: () => {
              window.location.reload();
            },
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pushToast, t]);

  // Undo/Redo stack counter to force re-render on changes
  const [, setCommandCounter] = useState(0);

  useEffect(() => {
    return commandManager.subscribe(() => {
      setCommandCounter((c) => c + 1);
    });
  }, []);

  // Active scene helper
  const activeScene =
    project.scenes.find((s) => s.id === project.activeSceneId) || project.scenes[0];
  const activeLayer = activeScene.layers.find((l) => l.id === selectedLayerId) || null;

  // Playback loop using requestAnimationFrame accumulator (supports 24fps-120fps and playbackSpeed 0.25x-2x)
  useEffect(() => {
    if (!project.isPlaying) {
      audioEngine.pauseHtmlAudio();
      return;
    }
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const speed = Math.max(0.25, Math.min(2, project.playbackSpeed || 1));
    const frameInterval = 1000 / Math.max(1, project.fps * speed);

    const tick = (now: number) => {
      const delta = Math.min(100, now - lastTime);
      lastTime = now;
      accumulator += delta;

      if (accumulator >= frameInterval) {
        const steps = Math.floor(accumulator / frameInterval);
        accumulator -= steps * frameInterval;
        setProject((prev) => {
          let nextFrame = prev.currentFrame + steps;
          if (nextFrame > prev.workArea.end) {
            nextFrame = prev.loop ? prev.workArea.start : prev.workArea.end;
          }
          const curScene =
            prev.scenes.find((s) => s.id === prev.activeSceneId) || prev.scenes[0];
          if (curScene) {
            audioEngine.syncPlaybackFrame(nextFrame, prev.fps, curScene.audioTracks, speed);
          }
          return {
            ...prev,
            currentFrame: nextFrame,
            isPlaying: !prev.loop && nextFrame >= prev.workArea.end ? false : prev.isPlaying,
          };
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      audioEngine.pauseHtmlAudio();
    };
  }, [project.isPlaying, project.fps, project.playbackSpeed, project.loop, project.workArea]);

  // Execute an action wrapped in the Command Pattern
  const dragBeforeRef = useRef<Project | null>(null);
  const executeCommand = useCallback(
    (name: string, executeFn: () => void, undoFn: () => void) => {
      const cmd: ICommand = {
        id: `cmd-${Date.now()}-${Math.random()}`,
        name,
        timestamp: Date.now(),
        execute: executeFn,
        undo: undoFn,
      };
      commandManager.execute(cmd);
    },
    []
  );

  const beginTransformSession = useCallback(() => {
    if (!dragBeforeRef.current) {
      dragBeforeRef.current = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    }
  }, []);

  const commitTransformSession = useCallback(
    (label = 'Transform Layer') => {
      const beforeSnapshot = dragBeforeRef.current;
      dragBeforeRef.current = null;
      if (!beforeSnapshot) return;
      const afterSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
      executeCommand(
        label,
        () => setProject(afterSnapshot),
        () => setProject(beforeSnapshot)
      );
    },
    [executeCommand]
  );

  const toggleFullscreen = useCallback(() => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      } else {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      }
    } catch {
      // Ignore fullscreen denial inside restricted iframe previews
    }
  }, []);

  useEffect(() => {
    const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFs);
    return () => document.removeEventListener('fullscreenchange', syncFs);
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't capture when typing in text inputs or textareas
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'F11') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          commandManager.redo();
        } else {
          commandManager.undo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        saveRef.current();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === 'e') {
        e.preventDefault();
        setActiveWorkspace('render');
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setProject((prev) => ({ ...prev, isPlaying: !prev.isPlaying }));
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setProject((prev) => ({
          ...prev,
          currentFrame: Math.max(0, prev.currentFrame - 1),
        }));
        audioEngine.playScrubTick(project.currentFrame);
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setProject((prev) => ({
          ...prev,
          currentFrame: Math.min(prev.totalFrames, prev.currentFrame + 1),
        }));
        audioEngine.playScrubTick(project.currentFrame);
        return;
      }

      // Tool shortcuts
      const k = e.key.toLowerCase();
      if (k === 'v') setActiveTool('select');
      if (k === 'w') setActiveTool('move');
      if (k === 'r') setActiveTool('rotate');
      if (k === 's') setActiveTool('scale');
      if (k === 'y') setActiveTool('anchor');
      if (k === 'p') setActiveTool('pen');
      if (k === 'b') setActiveTool('brush');
      if (k === 'n') setActiveTool('pencil');
      if (k === 'e') setActiveTool('eraser');
      if (k === 'u') setActiveTool('shape');
      if (k === 't') setActiveTool('text');
      if (k === 'm') setActiveTool('mask');
      if (k === 'k') setActiveTool('bone');
      if (k === 'c') setActiveTool('camera');
      if (k === 'h') setActiveTool('hand');
      if (k === 'z') setActiveTool('zoom');
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [project.currentFrame, project.totalFrames, toggleFullscreen]);

  // Project state mutators
  const updateProjectName = (name: string) => {
    setProject((prev) => ({ ...prev, name }));
  };

  const updateLayerTransform = (layerId: string, transformUpdates: Partial<LayerTransform>) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => {
            if (l.id !== layerId) return l;
            return {
              ...l,
              transform: { ...l.transform, ...transformUpdates },
            };
          }),
        };
      }),
    }));
  };

  const addKeyframe = (layerId: string, property: string, frame: number, value: number) => {
    const kfId = `kf-${Date.now()}`;
    const newKf = { id: kfId, frame, value, interpolation: 'easeInOut' as InterpolationType };

    executeCommand(
      `Add Keyframe on ${property}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => {
                if (l.id !== layerId) return l;
                const existing = l.keyframes[property] || [];
                const filtered = existing.filter((k) => k.frame !== frame);
                return {
                  ...l,
                  keyframes: {
                    ...l.keyframes,
                    [property]: [...filtered, newKf].sort((a, b) => a.frame - b.frame),
                  },
                };
              }),
            };
          }),
        }));
      },
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => {
                if (l.id !== layerId) return l;
                return {
                  ...l,
                  keyframes: {
                    ...l.keyframes,
                    [property]: (l.keyframes[property] || []).filter((k) => k.id !== kfId),
                  },
                };
              }),
            };
          }),
        }));
      }
    );
  };

  const deleteKeyframe = (layerId: string, property: string, keyframeId: string) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Delete Keyframe (${property})`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => {
                if (l.id !== layerId) return l;
                return {
                  ...l,
                  keyframes: {
                    ...l.keyframes,
                    [property]: (l.keyframes[property] || []).filter((k) => k.id !== keyframeId),
                  },
                };
              }),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const updateKeyframeInterpolation = (
    layerId: string,
    property: string,
    keyframeId: string,
    interpolation: InterpolationType
  ) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Change Easing (${interpolation})`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => {
                if (l.id !== layerId) return l;
                return {
                  ...l,
                  keyframes: {
                    ...l.keyframes,
                    [property]: (l.keyframes[property] || []).map((k) =>
                      k.id === keyframeId ? { ...k, interpolation } : k
                    ),
                  },
                };
              }),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const batchUpdateKeyframeInterpolation = (
    items: { layerId: string; property: string; keyframeId: string }[],
    interpolation: InterpolationType
  ) => {
    if (!items.length) return;
    const byLayerProp = new Map<string, Set<string>>();
    for (const item of items) {
      const k = `${item.layerId}::${item.property}`;
      const set = byLayerProp.get(k) || new Set<string>();
      set.add(item.keyframeId);
      byLayerProp.set(k, set);
    }
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Batch Easing (${interpolation} · ${items.length} keyframes)`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => {
                let touched = false;
                const nextKeyframes = { ...l.keyframes };
                for (const prop of Object.keys(nextKeyframes)) {
                  const targetSet = byLayerProp.get(`${l.id}::${prop}`);
                  if (!targetSet || targetSet.size === 0) continue;
                  touched = true;
                  nextKeyframes[prop] = (nextKeyframes[prop] || []).map((kf) =>
                    targetSet.has(kf.id) ? { ...kf, interpolation } : kf
                  );
                }
                return touched ? { ...l, keyframes: nextKeyframes } : l;
              }),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const batchDeleteKeyframes = (
    items: { layerId: string; property: string; keyframeId: string }[]
  ) => {
    if (!items.length) return;
    const byLayerProp = new Map<string, Set<string>>();
    for (const item of items) {
      const k = `${item.layerId}::${item.property}`;
      const set = byLayerProp.get(k) || new Set<string>();
      set.add(item.keyframeId);
      byLayerProp.set(k, set);
    }
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Delete ${items.length} Keyframe(s)`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => {
                let touched = false;
                const nextKeyframes = { ...l.keyframes };
                for (const prop of Object.keys(nextKeyframes)) {
                  const targetSet = byLayerProp.get(`${l.id}::${prop}`);
                  if (!targetSet || targetSet.size === 0) continue;
                  touched = true;
                  nextKeyframes[prop] = (nextKeyframes[prop] || []).filter(
                    (kf) => !targetSet.has(kf.id)
                  );
                }
                return touched ? { ...l, keyframes: nextKeyframes } : l;
              }),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const toggleLayerVisibility = (layerId: string) => {
    const target = activeScene.layers.find((l) => l.id === layerId);
    if (!target) return;
    const nextVisible = !target.visible;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Toggle Layer Visibility: ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => (l.id === layerId ? { ...l, visible: nextVisible } : l)),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const toggleLayerLock = (layerId: string) => {
    const target = activeScene.layers.find((l) => l.id === layerId);
    if (!target) return;
    const nextLocked = !target.locked;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Toggle Layer Lock: ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => (l.id === layerId ? { ...l, locked: nextLocked } : l)),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const toggleLayerExpanded = (layerId: string) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) =>
            l.id === layerId ? { ...l, expandedInTimeline: !l.expandedInTimeline } : l
          ),
        };
      }),
    }));
  };

  const toggleLayerSolo = (layerId: string) => {
    const target = activeScene.layers.find((l) => l.id === layerId);
    if (!target) return;
    const nextSolo = !target.solo;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Toggle Layer Solo: ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => (l.id === layerId ? { ...l, solo: nextSolo } : l)),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const updateLayer = (layerId: string, updates: Partial<Layer>) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Update Layer Properties`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => (l.id === layerId ? { ...l, ...updates } : l)),
            };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const deleteLayer = (layerId: string) => {
    const target = activeScene.layers.find((l) => l.id === layerId);
    if (!target) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    executeCommand(
      `Delete Layer: ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.filter((l) => l.id !== layerId),
            };
          }),
        }));
        if (selectedLayerId === layerId) setSelectedLayerId(null);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const duplicateLayer = (layerId: string) => {
    const target = activeScene.layers.find((l) => l.id === layerId);
    if (!target) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const dup: Layer = {
      ...JSON.parse(JSON.stringify(target)),
      id: `layer-${Date.now()}`,
      name: `${target.name} Copy`,
      transform: {
        ...target.transform,
        x: target.transform.x + 30,
        y: target.transform.y + 30,
      },
    };
    executeCommand(
      `Duplicate Layer: ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return { ...s, layers: [dup, ...s.layers] };
          }),
        }));
        setSelectedLayerId(dup.id);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const reorderLayer = (layerId: string, direction: 'up' | 'down') => {
    const idx = activeScene.layers.findIndex((l) => l.id === layerId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= activeScene.layers.length) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Reorder Layer ${direction}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            const curIdx = s.layers.findIndex((l) => l.id === layerId);
            if (curIdx === -1) return s;
            const nextIdx = direction === 'up' ? curIdx - 1 : curIdx + 1;
            if (nextIdx < 0 || nextIdx >= s.layers.length) return s;
            const newLayers = [...s.layers];
            const [moved] = newLayers.splice(curIdx, 1);
            newLayers.splice(nextIdx, 0, moved);
            return { ...s, layers: newLayers };
          }),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const addCustomLayer = (newL: Layer, label?: string) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    executeCommand(
      label || `Add Layer: ${newL.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return { ...s, layers: [newL, ...s.layers] };
          }),
        }));
        setSelectedLayerId(newL.id);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const addLayer = (type: any) => {
    const newL: Layer = {
      id: `layer-${Date.now()}`,
      name: `New ${type.charAt(0).toUpperCase() + type.slice(1)} Layer`,
      type,
      visible: true,
      locked: false,
      solo: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      colorTag: '#8b5cf6',
      fill: fillColor,
      stroke: strokeColor,
      strokeWidth,
      shapeSubtype: activeShapeSubtype,
      width: 140,
      height: 140,
      text: type === 'text' ? 'ANIMATION TEXT' : undefined,
      fontSize: 48,
      transform: {
        x: project.width / 2,
        y: project.height / 2,
        scaleX: 1,
        scaleY: 1,
        rotation: 0,
        anchorX: 0.5,
        anchorY: 0.5,
        opacity: 1,
      },
      effects: [],
      keyframes: {},
    };

    addCustomLayer(newL, `Add ${type} Layer`);
  };

  const updateCameraTransform = (updates: Partial<CameraData>) => {
    setProject((prev) => ({
      ...prev,
      camera: { ...prev.camera, ...updates },
    }));
  };

  // Character Rig Handlers
  const updateRig = (rigUpdates: Partial<CharacterRig>) => {
    if (!selectedLayerId) return;
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => {
            if (l.id !== selectedLayerId || !l.rig) return l;
            return { ...l, rig: { ...l.rig, ...rigUpdates } };
          }),
        };
      }),
    }));
  };

  const updateLayerBoneAngle = (layerId: string, boneId: string, angle: number) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => {
            if (l.id !== layerId || !l.rig) return l;
            return {
              ...l,
              rig: {
                ...l.rig,
                bones: l.rig.bones.map((b) => (b.id === boneId ? { ...b, currentAngle: angle } : b)),
              },
            };
          }),
        };
      }),
    }));
  };

  const updateBoneAngle = (boneId: string, angle: number) => {
    if (!selectedLayerId) return;
    updateLayerBoneAngle(selectedLayerId, boneId, angle);
  };

  const emitParticleBurst = ({
    emissionRate,
    velocitySpread,
    color,
    startFrame,
  }: {
    emissionRate: number;
    velocitySpread: number;
    color: string;
    startFrame: number;
  }) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const count = Math.max(4, Math.min(12, Math.round(emissionRate / 25)));
    const originX = activeLayer ? activeLayer.transform.x : projectRef.current.width / 2;
    const originY = activeLayer ? activeLayer.transform.y : projectRef.current.height / 2;
    const spreadRad = (velocitySpread * Math.PI) / 180;
    const baseDir = -Math.PI / 2;
    const stamp = Date.now();
    const duration = 28;

    const particles: Layer[] = Array.from({ length: count }).map((_, idx) => {
      const ratio = count === 1 ? 0.5 : idx / (count - 1);
      const angle = baseDir - spreadRad / 2 + ratio * spreadRad;
      const dist = 90 + ((idx * 37) % 140);
      const size = 10 + ((idx * 7) % 14);
      const endX = Math.round(originX + Math.cos(angle) * dist);
      const endY = Math.round(originY + Math.sin(angle) * dist);
      return {
        id: `particle-${stamp}-${idx}`,
        name: `Particle #${idx + 1}`,
        type: 'shape',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        blendMode: 'screen',
        parentId: null,
        colorTag: color,
        fill: color,
        stroke: '#ffffff',
        strokeWidth: 1,
        shapeSubtype: idx % 3 === 0 ? 'star' : 'circle',
        width: size,
        height: size,
        transform: {
          x: originX,
          y: originY,
          scaleX: 0.4,
          scaleY: 0.4,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 0,
        },
        effects: [{ id: `eff-${stamp}-${idx}`, name: 'Particle Glow', type: 'glow', enabled: true, intensity: 0.7 }],
        keyframes: {
          x: [
            { id: `px1-${stamp}-${idx}`, frame: startFrame, value: originX, interpolation: 'easeOut' },
            { id: `px2-${stamp}-${idx}`, frame: startFrame + duration, value: endX, interpolation: 'easeOut' },
          ],
          y: [
            { id: `py1-${stamp}-${idx}`, frame: startFrame, value: originY, interpolation: 'easeOut' },
            { id: `py2-${stamp}-${idx}`, frame: startFrame + duration, value: endY, interpolation: 'easeOut' },
          ],
          scaleX: [
            { id: `psx1-${stamp}-${idx}`, frame: startFrame, value: 0.35, interpolation: 'easeOut' },
            { id: `psx2-${stamp}-${idx}`, frame: startFrame + 6, value: 1.25, interpolation: 'easeOut' },
            { id: `psx3-${stamp}-${idx}`, frame: startFrame + duration, value: 0.1, interpolation: 'easeIn' },
          ],
          scaleY: [
            { id: `psy1-${stamp}-${idx}`, frame: startFrame, value: 0.35, interpolation: 'easeOut' },
            { id: `psy2-${stamp}-${idx}`, frame: startFrame + 6, value: 1.25, interpolation: 'easeOut' },
            { id: `psy3-${stamp}-${idx}`, frame: startFrame + duration, value: 0.1, interpolation: 'easeIn' },
          ],
          opacity: [
            { id: `po1-${stamp}-${idx}`, frame: startFrame, value: 1, interpolation: 'linear' },
            { id: `po2-${stamp}-${idx}`, frame: startFrame + duration, value: 0, interpolation: 'easeOut' },
          ],
        },
      };
    });

    executeCommand(
      `Emit Particle Burst (${count} particles)`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId ? { ...s, layers: [...particles, ...s.layers] } : s
          ),
        }));
        if (particles[0]) setSelectedLayerId(particles[0].id);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  // Motion Preset Application
  const applyPreset = (layerId: string, presetName: string, startFrame: number) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Apply Preset ${presetName}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              layers: s.layers.map((l) => (l.id === layerId ? applyPresetToLayer(l, presetName, startFrame) || l : l)),
            };
          }),
        }));
      },
      () => {
        setProject(beforeSnapshot);
      }
    );
  };

  // Storyboard & Directing Shot handlers
  const addShot = () => {
    const idx = activeScene.shots.length;
    const newShot: Shot = {
      id: `shot-${Date.now()}`,
      shotNumber: idx + 1,
      title: `Shot Beat ${idx + 1}`,
      shotType: 'Medium',
      duration: 36,
      action: 'Action sequence starts here.',
      dialogue: '',
      cameraMove: 'Static',
      thumbnailColor: '#1e1b4b',
      characters: ['Hero Runner'],
      cameraSetup: {
        angleName: `Angle ${idx + 1}`,
        focalLength: 35,
        aperture: 2.8,
        movementType: 'static',
        framingRule: 'rule-of-thirds',
        cameraCoords: { x: 480 + ((idx % 3) - 1) * 140, y: 270, z: -200 },
        targetCoords: { x: 480, y: 270, z: 0 },
        fov: 54,
      },
      decoupageNotes: {
        visualIntent: '',
        transition: 'cut',
        lightingScheme: '',
        soundCue: '',
        characterBlocking: '',
      },
    };
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return { ...s, shots: [...s.shots, newShot] };
      }),
    }));
  };

  const updateShot = (shotId: string, updates: Partial<Shot>) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          shots: s.shots.map((sh) => (sh.id === shotId ? { ...sh, ...updates } : sh)),
        };
      }),
    }));
  };

  const deleteShot = (shotId: string) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        const remaining = s.shots
          .filter((sh) => sh.id !== shotId)
          .map((sh, i) => ({ ...sh, shotNumber: i + 1 }));
        return { ...s, shots: remaining };
      }),
    }));
  };

  const duplicateShot = (shotId: string) => {
    const target = activeScene.shots.find((s) => s.id === shotId);
    if (!target) return;
    const dup: Shot = {
      ...JSON.parse(JSON.stringify(target)),
      id: `shot-${Date.now()}`,
      shotNumber: activeScene.shots.length + 1,
      title: `${target.title} Copy`,
    };
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return { ...s, shots: [...s.shots, dup] };
      }),
    }));
  };

  const reorderShot = (shotId: string, direction: 'up' | 'down') => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        const idx = s.shots.findIndex((sh) => sh.id === shotId);
        if (idx === -1) return s;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= s.shots.length) return s;
        const nextShots = [...s.shots];
        const [moved] = nextShots.splice(idx, 1);
        nextShots.splice(targetIdx, 0, moved);
        return {
          ...s,
          shots: nextShots.map((sh, i) => ({ ...sh, shotNumber: i + 1 })),
        };
      }),
    }));
  };

  const syncTimelineToShots = (): number => {
    const total = Math.max(
      24,
      activeScene.shots.reduce((acc, s) => acc + Math.max(1, s.duration), 0)
    );
    setProject((prev) => ({
      ...prev,
      totalFrames: total,
      workArea: { start: 0, end: total },
      currentFrame: Math.min(prev.currentFrame, total),
    }));
    return total;
  };

  const bakeShotCameraMove = (shot: Shot, startFrame: number): string | null => {
    const targetLayer =
      activeLayer ||
      activeScene.layers.find((l) => l.visible && !l.locked) ||
      activeScene.layers[0];
    if (!targetLayer) return null;

    const endFrame = startFrame + Math.max(6, shot.duration);
    const midFrame = Math.round((startFrame + endFrame) / 2);
    const baseT = getInterpolatedLayerTransform(targetLayer, startFrame);
    const movement = shot.cameraSetup?.movementType || 'static';
    const stamp = Date.now();

    const makeKfs = (
      existing: { id: string; frame: number; value: number; interpolation: InterpolationType }[] | undefined,
      additions: { frame: number; value: number; interpolation: InterpolationType }[]
    ) => {
      const replaceFrames = new Set(additions.map((a) => a.frame));
      const kept = (existing || []).filter((k) => !replaceFrames.has(k.frame));
      const added = additions.map((a, i) => ({
        id: `kf-cam-${stamp}-${i}-${a.frame}`,
        frame: a.frame,
        value: Number(a.value.toFixed(2)),
        interpolation: a.interpolation,
      }));
      return [...kept, ...added].sort((a, b) => a.frame - b.frame);
    };

    const previousKeyframes = JSON.parse(JSON.stringify(targetLayer.keyframes));
    const nextKeyframes = { ...targetLayer.keyframes };

    switch (movement) {
      case 'dolly-in':
        nextKeyframes.scaleX = makeKfs(nextKeyframes.scaleX, [
          { frame: startFrame, value: baseT.scaleX, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.scaleX * 1.28, interpolation: 'easeOut' },
        ]);
        nextKeyframes.scaleY = makeKfs(nextKeyframes.scaleY, [
          { frame: startFrame, value: baseT.scaleY, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.scaleY * 1.28, interpolation: 'easeOut' },
        ]);
        break;
      case 'dolly-out':
        nextKeyframes.scaleX = makeKfs(nextKeyframes.scaleX, [
          { frame: startFrame, value: baseT.scaleX * 1.25, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.scaleX, interpolation: 'easeOut' },
        ]);
        nextKeyframes.scaleY = makeKfs(nextKeyframes.scaleY, [
          { frame: startFrame, value: baseT.scaleY * 1.25, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.scaleY, interpolation: 'easeOut' },
        ]);
        break;
      case 'pan':
      case 'tracking':
        nextKeyframes.x = makeKfs(nextKeyframes.x, [
          { frame: startFrame, value: baseT.x - 90, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.x + 90, interpolation: 'easeOut' },
        ]);
        break;
      case 'whip-pan':
        nextKeyframes.x = makeKfs(nextKeyframes.x, [
          { frame: startFrame, value: baseT.x, interpolation: 'easeIn' },
          { frame: Math.max(startFrame + 2, endFrame - 6), value: baseT.x + 220, interpolation: 'easeOut' },
          { frame: endFrame, value: baseT.x, interpolation: 'easeOut' },
        ]);
        break;
      case 'tilt':
      case 'crane-up':
        nextKeyframes.y = makeKfs(nextKeyframes.y, [
          { frame: startFrame, value: baseT.y + 45, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.y - 55, interpolation: 'easeOut' },
        ]);
        break;
      case 'crane-down':
        nextKeyframes.y = makeKfs(nextKeyframes.y, [
          { frame: startFrame, value: baseT.y - 55, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.y + 45, interpolation: 'easeOut' },
        ]);
        break;
      case 'handheld':
        nextKeyframes.x = makeKfs(nextKeyframes.x, [
          { frame: startFrame, value: baseT.x, interpolation: 'easeInOut' },
          { frame: midFrame, value: baseT.x + 12, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.x - 8, interpolation: 'easeInOut' },
        ]);
        nextKeyframes.rotation = makeKfs(nextKeyframes.rotation, [
          { frame: startFrame, value: baseT.rotation, interpolation: 'easeInOut' },
          { frame: midFrame, value: baseT.rotation - 2.5, interpolation: 'easeInOut' },
          { frame: endFrame, value: baseT.rotation + 2, interpolation: 'easeInOut' },
        ]);
        break;
      default:
        nextKeyframes.x = makeKfs(nextKeyframes.x, [
          { frame: startFrame, value: baseT.x, interpolation: 'hold' },
          { frame: endFrame, value: baseT.x, interpolation: 'hold' },
        ]);
        break;
    }

    executeCommand(
      `Bake Camera Move (${movement})`,
      () => updateLayer(targetLayer.id, { keyframes: nextKeyframes }),
      () => updateLayer(targetLayer.id, { keyframes: previousKeyframes })
    );

    return targetLayer.name;
  };

  // Add asset from library to scene (supports video, audio, image, character, prop)
  const addAssetToScene = (asset: Asset) => {
    if (asset.type === 'audio') {
      const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
      const track: AudioTrack = {
        id: `audio-${Date.now()}`,
        name: asset.name,
        volume: 0.85,
        muted: false,
        solo: false,
        durationFrames: projectRef.current.totalFrames,
        offsetFrame: 0,
        audioSrc: asset.dataUrl,
        waveforms: Array.from({ length: Math.max(120, projectRef.current.totalFrames) }, (_, i) =>
          Number((0.25 + Math.abs(Math.sin(i * 0.25)) * 0.65).toFixed(2))
        ),
      };
      executeCommand(
        `Add Audio Track: ${asset.name}`,
        () => {
          setProject((prev) => ({
            ...prev,
            scenes: prev.scenes.map((s) =>
              s.id === prev.activeSceneId
                ? { ...s, audioTracks: [...s.audioTracks, track] }
                : s
            ),
          }));
        },
        () => setProject(beforeSnapshot)
      );
      return;
    }

    if (asset.type === 'video' && asset.dataUrl) {
      const videoLayer: Layer = {
        id: `layer-vid-${Date.now()}`,
        name: asset.name,
        type: 'video',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        blendMode: 'normal',
        parentId: null,
        colorTag: '#06b6d4',
        videoSrc: asset.dataUrl,
        startFrame: 0,
        width: asset.dimensions?.width || 640,
        height: asset.dimensions?.height || 360,
        transform: {
          x: projectRef.current.width / 2,
          y: projectRef.current.height / 2,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 1,
        },
        effects: [],
        keyframes: {},
      };
      addCustomLayer(videoLayer, `Import Video Layer: ${asset.name}`);
      return;
    }

    if (asset.type === 'image' && asset.dataUrl) {
      const imgLayer: Layer = {
        id: `layer-img-${Date.now()}`,
        name: asset.name,
        type: 'raster',
        visible: true,
        locked: false,
        solo: false,
        opacity: 1,
        blendMode: 'normal',
        parentId: null,
        colorTag: '#85AFA1',
        imageSrc: asset.dataUrl,
        width: asset.dimensions?.width || 360,
        height: asset.dimensions?.height || 240,
        transform: {
          x: projectRef.current.width / 2,
          y: projectRef.current.height / 2,
          scaleX: 1,
          scaleY: 1,
          rotation: 0,
          anchorX: 0.5,
          anchorY: 0.5,
          opacity: 1,
        },
        effects: [],
        keyframes: {},
      };
      addCustomLayer(imgLayer, `Add Image Layer: ${asset.name}`);
      return;
    }

    addLayer(asset.type === 'character' ? 'character' : 'shape');
  };

  // AI Generated Storyboard Import Callback
  const handleImportStoryboardShots = (newShots: Shot[]) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Import ${newShots.length} AI Storyboard Shots`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return { ...s, shots: [...s.shots, ...newShots] };
          }),
        }));
        setActiveWorkspace('storyboard');
      },
      () => {
        setProject(beforeSnapshot);
      }
    );
  };

  // AI Generated Layer Callback
  const handleAddGeneratedLayer = (layer: Layer) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    executeCommand(
      `Add AI Layer: ${layer.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return { ...s, layers: [layer, ...s.layers] };
          }),
        }));
        setSelectedLayerId(layer.id);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  // AI Lip-Sync Phonemes Callback: stores the viseme track on the selected character's rig.
  const handleApplyLipSyncKeyframes = (
    phonemeKeyframes: { frame: number; phoneme: 'Rest' | 'A' | 'E' | 'O' | 'M' }[]
  ): string => {
    if (!activeLayer || !activeLayer.rig) {
      return 'Select a character layer with a rig first; the lip-sync track was not applied.';
    }
    if (phonemeKeyframes.length === 0) return 'No phonemes to apply.';
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const atFrame =
      [...phonemeKeyframes].reverse().find((k) => k.frame <= project.currentFrame) || phonemeKeyframes[0];
    executeCommand(
      `Apply AI Lip-Sync (${phonemeKeyframes.length} phonemes)`,
      () => updateRig({ lipSyncTrack: phonemeKeyframes, currentPhoneme: atFrame.phoneme }),
      () => setProject(beforeSnapshot)
    );
    return `Stored ${phonemeKeyframes.length} phoneme keys (frames ${phonemeKeyframes[0].frame}-${
      phonemeKeyframes[phonemeKeyframes.length - 1].frame
    }) on ${activeLayer.name}'s rig; current mouth shape set to ${atFrame.phoneme}.`;
  };

  // Scene Management Handlers
  const selectScene = (sceneId: string) => {
    setProject((prev) => ({ ...prev, activeSceneId: sceneId, currentFrame: 0 }));
  };

  const addScene = (name?: string) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const sceneId = `scene-${Date.now()}`;
    const newScene: Scene = {
      id: sceneId,
      name: name || `Scene ${project.scenes.length + 1}: New Sequence`,
      shots: [
        {
          id: `shot-${Date.now()}-1`,
          shotNumber: 1,
          title: 'Scene Opener',
          shotType: 'Wide',
          duration: 48,
          action: 'Establishing opening shot of the new scene.',
          cameraMove: 'Static',
          thumbnailColor: '#1e1b4b',
          characters: ['Hero Runner'],
        },
      ],
      layers: [...INITIAL_LAYERS],
      audioTracks: [...INITIAL_AUDIO_TRACKS],
      atmosphere: {
        lighting: 'neon-cyberpunk',
        ambientColor: '#8b5cf6',
        fogDensity: 0.35,
        vignette: 0.4,
      },
      lens: {
        focalLength: 35,
        aperture: 2.8,
        depthOfField: true,
      },
    };
    executeCommand(
      `Create Scene: ${newScene.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: [...prev.scenes, newScene],
          activeSceneId: sceneId,
        }));
        setSelectedLayerId(newScene.layers[0]?.id || null);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const duplicateScene = (sceneId: string) => {
    const target = project.scenes.find((s) => s.id === sceneId);
    if (!target) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const newId = `scene-${Date.now()}`;
    const dup: Scene = {
      ...JSON.parse(JSON.stringify(target)),
      id: newId,
      name: `${target.name} Copy`,
    };
    executeCommand(
      `Duplicate Scene: ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: [...prev.scenes, dup],
          activeSceneId: newId,
        }));
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const deleteScene = (sceneId: string) => {
    if (project.scenes.length <= 1) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    executeCommand(
      `Delete Scene`,
      () => {
        setProject((prev) => {
          const remaining = prev.scenes.filter((s) => s.id !== sceneId);
          return {
            ...prev,
            scenes: remaining,
            activeSceneId: remaining[0]?.id || '',
          };
        });
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const updateScene = (sceneId: string, updates: Partial<Scene>) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...updates } : s)),
    }));
  };

  const reorderScene = (sceneId: string, direction: 'up' | 'down') => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Reorder Scene (${direction})`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: reorderScenesList(prev.scenes, sceneId, direction),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleSplitShotAtFrame = (frame: number) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Split Shot at Frame ${frame}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId ? { ...s, shots: splitShotsAtFrame(s.shots, frame) } : s
          ),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleCutWorkAreaRange = () => {
    const cur = projectRef.current;
    const targetScene = cur.scenes.find((s) => s.id === cur.activeSceneId) || cur.scenes[0];
    if (!targetScene) return;
    const res = cutSceneFrameRange(
      targetScene,
      cur.totalFrames,
      cur.workArea.start,
      cur.workArea.end
    );
    if (res.cutFrames <= 0) return;

    const beforeSnapshot = JSON.parse(JSON.stringify(cur)) as Project;
    executeCommand(
      `Cut Timeline Section (${res.cutFrames}f)`,
      () => {
        setProject((prev) => ({
          ...prev,
          totalFrames: res.totalFrames,
          workArea: { start: 0, end: res.totalFrames },
          currentFrame: Math.min(prev.currentFrame, res.totalFrames),
          scenes: prev.scenes.map((s) => (s.id === targetScene.id ? res.scene : s)),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleUpdateAudioTrack = (trackId: string, updates: Partial<AudioTrack>) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Update Audio Track`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId
              ? {
                  ...s,
                  audioTracks: s.audioTracks.map((tr) =>
                    tr.id === trackId ? { ...tr, ...updates } : tr
                  ),
                }
              : s
          ),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleDeleteAudioTrack = (trackId: string) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Delete Audio Track`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId
              ? { ...s, audioTracks: s.audioTracks.filter((tr) => tr.id !== trackId) }
              : s
          ),
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleUpdateSceneLens = (nextLens: SceneLens, summary = 'Update Smart Lens') => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      summary,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId ? { ...s, lens: nextLens } : s
          ),
        }));
      },
      () => {
        setProject(beforeSnapshot);
      }
    );
  };

  const handleApplyPredictiveLensPatch = (
    patch: NonNullable<SmartLensAnalysisResult['predictiveSuggestions'][number]['actionPatch']>,
    summary: string
  ) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Smart Lens: ${summary}`,
      () => {
        setProject((prev) => {
          const nextCamera = {
            ...prev.camera,
            ...(typeof patch.cameraPanX === 'number' ? { panX: prev.camera.panX + patch.cameraPanX } : {}),
            ...(typeof patch.cameraPanY === 'number' ? { panY: prev.camera.panY + patch.cameraPanY } : {}),
            ...(typeof patch.cameraZoom === 'number' ? { zoom: prev.camera.zoom * patch.cameraZoom } : {}),
            ...(typeof patch.cameraRoll === 'number' ? { roll: prev.camera.roll + patch.cameraRoll } : {}),
          };
          return {
            ...prev,
            camera: nextCamera,
            scenes: prev.scenes.map((s) => {
              if (s.id !== prev.activeSceneId) return s;
              const curLens: SceneLens = s.lens || {
                focalLength: 35,
                aperture: 2.8,
                depthOfField: true,
              };
              const nextLens: SceneLens = {
                ...curLens,
                ...(patch.focalLength ? { focalLength: patch.focalLength } : {}),
                ...(typeof patch.aperture === 'number' ? { aperture: patch.aperture } : {}),
                ...(typeof patch.depthOfField === 'boolean' ? { depthOfField: patch.depthOfField } : {}),
                ...(patch.mode ? { mode: patch.mode } : {}),
                ...(patch.framingRule ? { framingRule: patch.framingRule } : {}),
                ...(typeof patch.exposureBias === 'number' ? { exposureBias: patch.exposureBias } : {}),
                ...(typeof patch.perspectiveCorrection === 'number'
                  ? { perspectiveCorrection: patch.perspectiveCorrection }
                  : {}),
              };
              return { ...s, lens: nextLens };
            }),
          };
        });
      },
      () => {
        setProject(beforeSnapshot);
      }
    );
  };

  const handleUpdateOutputProfile = (
    resolution: ResolutionPresetId,
    fps: FrameRatePreset
  ) => {
    const [width, height] = RESOLUTION_DIMS_MAP[resolution] || [1920, 1080];
    setProject((prev) => ({
      ...prev,
      fps,
      settings: {
        ...prev.settings,
        resolution,
        width,
        height,
        fps,
      },
    }));
  };

  const handleLoadSampleAnimation = (
    sampleId: string,
    targetWorkspace: 'animation' | 'decoupage' | 'render'
  ) => {
    const preset = SAMPLE_ANIMATIONS.find((item) => item.id === sampleId);
    if (!preset) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const prevWorkspace = activeWorkspace;
    const builtScenes = preset.buildScenes ? preset.buildScenes() : [preset.buildScene()];
    const newScene = builtScenes[0];
    if (!newScene) return;
    const firstEditable =
      newScene.layers.find((l) => l.type === 'character') ||
      newScene.layers.find((l) => !l.locked) ||
      newScene.layers[0];

    executeCommand(
      `Load Test Animation: ${newScene.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          fps: preset.fps,
          playbackSpeed: 1,
          totalFrames: preset.durationFrames,
          workArea: { start: 0, end: preset.durationFrames },
          currentFrame: 0,
          isPlaying: targetWorkspace !== 'render',
          scenes: [...prev.scenes, ...builtScenes],
          activeSceneId: newScene.id,
        }));
        setSelectedLayerId(firstEditable?.id || null);
        setIsGraphEditorOpen(false);
        setActiveWorkspace(targetWorkspace);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
        setActiveWorkspace(prevWorkspace);
      }
    );
  };

  const handleImportAllSamples = () => {
    const builtScenes = SAMPLE_ANIMATIONS.flatMap((s) =>
      s.buildScenes ? s.buildScenes() : [s.buildScene()]
    );
    const firstScene = builtScenes[0];
    if (!firstScene) return;
    const firstPresetFrames = SAMPLE_ANIMATIONS[0]?.durationFrames || 120;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const firstEditable =
      firstScene.layers.find((l) => l.type === 'character') ||
      firstScene.layers.find((l) => !l.locked) ||
      firstScene.layers[0];

    executeCommand(
      'Import All Test Animations',
      () => {
        setProject((prev) => ({
          ...prev,
          totalFrames: firstPresetFrames,
          workArea: { start: 0, end: firstPresetFrames },
          currentFrame: 0,
          isPlaying: false,
          scenes: [...prev.scenes, ...builtScenes],
          activeSceneId: firstScene.id,
        }));
        setSelectedLayerId(firstEditable?.id || null);
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  // AI Decoupage Pipeline Execution
  const handleApplyDecoupageToScene = (
    sceneTitle: string,
    shots: Shot[],
    atmosphere: any,
    directorVision: string
  ) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Apply AI Decoupage: ${sceneTitle}`,
      () => {
        let totalDuration = 0;
        shots.forEach((s) => {
          totalDuration += s.duration;
        });

        setProject((prev) => ({
          ...prev,
          workArea: { start: 0, end: Math.max(120, totalDuration) },
          totalFrames: Math.max(120, totalDuration),
          currentFrame: 0,
          isPlaying: true,
          scenes: prev.scenes.map((s) => {
            if (s.id !== prev.activeSceneId) return s;
            return {
              ...s,
              shots,
              atmosphere: { ...s.atmosphere, ...atmosphere },
              directorialNotes: directorVision,
            };
          }),
        }));
      },
      () => {
        setProject(beforeSnapshot);
      }
    );
  };

  // Reverse Engineering Studio -> Editor & Asset Library transactional bridges
  const handleSaveReCharacterAsset = (asset: Asset) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Save Extracted Character: ${asset.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          assets: [asset, ...prev.assets.filter((a) => a.id !== asset.id)],
        }));
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleSendReLayersToEditor = (layers: Layer[], options?: { openEditor?: boolean }) => {
    if (!layers.length) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const firstId = layers.find((l) => l.type === 'character')?.id || layers[0].id;
    executeCommand(
      `Import ${layers.length} Reverse-Engineered Layer(s)`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id === prev.activeSceneId ? { ...s, layers: [...layers, ...s.layers] } : s
          ),
        }));
        setSelectedLayerId(firstId);
        if (options?.openEditor) setActiveWorkspace('animation');
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  const handleApplyReMotionToSelectedLayer = (keyframes: Layer['keyframes'], rig?: CharacterRig) => {
    const target =
      activeLayer ||
      activeScene.layers.find((l) => l.type === 'character' && !l.locked) ||
      activeScene.layers.find((l) => !l.locked);
    if (!target) return;
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    executeCommand(
      `Apply Extracted Motion to ${target.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          scenes: prev.scenes.map((s) =>
            s.id !== prev.activeSceneId
              ? s
              : {
                  ...s,
                  layers: s.layers.map((l) =>
                    l.id === target.id
                      ? {
                          ...l,
                          keyframes: { ...l.keyframes, ...keyframes },
                          rig: l.rig && rig ? { ...l.rig, activePose: rig.activePose } : l.rig,
                        }
                      : l
                  ),
                }
          ),
        }));
        setSelectedLayerId(target.id);
      },
      () => setProject(beforeSnapshot)
    );
  };

  const handleCreateSceneFromReanimation = (payload: {
    name: string;
    fps: number;
    totalFrames: number;
    loop: boolean;
    layers: Layer[];
  }) => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const newSceneId = `scene-re-${Date.now().toString(36)}`;
    const validFps = [24, 30, 48, 60, 90, 120].reduce((best, cur) =>
      Math.abs(cur - payload.fps) < Math.abs(best - payload.fps) ? cur : best
    ) as FrameRatePreset;
    const newScene: Scene = {
      id: newSceneId,
      name: payload.name,
      shots: [
        {
          id: `shot-re-${Date.now().toString(36)}`,
          shotNumber: 1,
          title: 'Reference Motion Scene',
          shotType: 'Medium',
          duration: Math.max(24, payload.totalFrames),
          action: 'Generated from extracted reference motion pattern.',
          cameraMove: 'Static',
          thumbnailColor: '#202329',
          characters: [payload.layers[0]?.name || 'Hero'],
        },
      ],
      layers: payload.layers,
      audioTracks: [],
      atmosphere: {
        lighting: 'daylight-highkey',
        ambientColor: '#89A2CE',
        fogDensity: 0.12,
        vignette: 0.2,
      },
      lens: { focalLength: 35, aperture: 2.8, depthOfField: false },
    };
    const heroId = payload.layers.find((l) => l.type === 'character')?.id || payload.layers[0]?.id || null;
    executeCommand(
      `Create Re-Animated Scene: ${payload.name}`,
      () => {
        setProject((prev) => ({
          ...prev,
          fps: validFps,
          totalFrames: Math.max(24, payload.totalFrames),
          workArea: { start: 0, end: Math.max(24, payload.totalFrames) },
          currentFrame: 0,
          loop: payload.loop,
          isPlaying: true,
          settings: { ...prev.settings, fps: validFps },
          scenes: [...prev.scenes, newScene],
          activeSceneId: newSceneId,
        }));
        setSelectedLayerId(heroId);
        setActiveWorkspace('animation');
      },
      () => {
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
      }
    );
  };

  // Transactional AI Co-Pilot & Studio Hub Execution with real snapshot Undo/Redo + Rollback
  const executeAiCommands = (commands: any[], summary: string): AiApplyResult => {
    const beforeSnapshot = JSON.parse(JSON.stringify(projectRef.current)) as Project;
    const prevSelected = selectedLayerId;
    const ctx = {
      fallbackLayerId: selectedLayerId,
      currentFrame: projectRef.current.currentFrame,
      defaults: { fill: fillColor, stroke: strokeColor, strokeWidth },
      reJob: activeReJob,
    };

    const result = applyAiCommands(beforeSnapshot, commands, ctx);

    if (result.undoCount) {
      for (let i = 0; i < result.undoCount; i++) {
        commandManager.undo();
      }
    }
    if (result.redoCount) {
      for (let i = 0; i < result.redoCount; i++) {
        commandManager.redo();
      }
    }

    const nonUndoApplied = result.applied - (result.undoCount ? 1 : 0) - (result.redoCount ? 1 : 0);
    if (nonUndoApplied > 0) {
      const afterSnapshot = JSON.parse(JSON.stringify(result.project)) as Project;
      const nextSel = result.nextSelectedLayerId !== undefined ? result.nextSelectedLayerId : prevSelected;
      try {
        executeCommand(
          summary,
          () => {
            setProject(afterSnapshot);
            if (nextSel !== undefined) setSelectedLayerId(nextSel);
          },
          () => {
            setProject(beforeSnapshot);
            setSelectedLayerId(prevSelected);
          }
        );
      } catch (err) {
        // Atomic rollback on failure
        setProject(beforeSnapshot);
        setSelectedLayerId(prevSelected);
        throw err;
      }
    }
    return result;
  };

  const isProductionStagePage =
    activeWorkspace === 'animation' ||
    activeWorkspace === 'character' ||
    activeWorkspace === 'motion' ||
    activeWorkspace === 'graph';

  const showDrawingTools = activeWorkspace === 'animation' || activeWorkspace === 'character';
  const showGraphDock =
    activeWorkspace === 'motion' || activeWorkspace === 'graph' || isGraphEditorOpen;

  return (
    <div className="flex flex-col h-screen w-screen bg-[#202329] text-[#D5DAE2] overflow-hidden font-sans">
      {/* Clean 3-Zone Top Application Bar */}
      <TopNavigation
        projectName={project.name}
        onUpdateProjectName={updateProjectName}
        activeWorkspace={activeWorkspace}
        onSelectWorkspace={setActiveWorkspace}
        canUndo={commandManager.canUndo()}
        canRedo={commandManager.canRedo()}
        onUndo={() => commandManager.undo()}
        onRedo={() => commandManager.redo()}
        onSave={handleSave}
        lastSavedText={lastSavedText}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onToggleAiPanel={() => setIsAiPanelOpen((prev) => !prev)}
        isAiPanelOpen={isAiPanelOpen}
        activeSceneName={activeScene.name}
        onToggleMobileMenu={() => setIsMobileMenuOpen((prev) => !prev)}
        showInspectorToggle={isProductionStagePage}
        isInspectorOpen={isMobileInspectorOpen}
        onToggleInspector={() => setIsMobileInspectorOpen((prev) => !prev)}
        onOpenInfraModule={(mod) => {
          setRequestedInfraModule(mod);
          setActiveWorkspace('infra');
        }}
        onOpenDirectorConsole={() => setIsDirectorConsoleOpen(true)}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onOpenQuickGuide={() => setIsQuickGuideOpen(true)}
      />

      {/* Main Multi-Page Shell: Categorized Sidebar + Active Page Viewport */}
      <div className="flex flex-1 overflow-hidden relative">
        <StudioSidebar
          activePage={activeWorkspace}
          onSelectPage={(page) => {
            setActiveWorkspace(page);
            setIsMobileInspectorOpen(false);
            if (page === 'motion' || page === 'graph') {
              setIsGraphEditorOpen(true);
            } else if (page === 'animation' || page === 'character') {
              setIsGraphEditorOpen(false);
            }
          }}
          collapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
          scenes={project.scenes}
          activeScene={activeScene}
          onSelectScene={selectScene}
          totalAssets={project.assets.length}
          mobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          onOpenQuickGuide={() => setIsQuickGuideOpen(true)}
        />

        {/* Active Dedicated Page */}
        <main className="flex-1 flex overflow-hidden min-w-0">
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center bg-[#202329] text-xs text-[#9DA5B4]">
                {t('loadingWorkspace')}
              </div>
            }
          >
            <PageStageTransition pageKey={isProductionStagePage ? 'production-stage' : activeWorkspace}>
              {activeWorkspace === 'overview' && (
                <StudioOverviewPage
                  project={project}
                  activeScene={activeScene}
                  onSelectScene={selectScene}
                  onAddScene={addScene}
                  onDuplicateScene={duplicateScene}
                  onDeleteScene={deleteScene}
                  onReorderScene={reorderScene}
                  onNavigate={setActiveWorkspace}
                  onLoadSampleAnimation={handleLoadSampleAnimation}
                  onImportAllSamples={handleImportAllSamples}
                />
              )}

              {activeWorkspace === 'reports' && (
                <StudioReportsPage
                  project={project}
                  activeScene={activeScene}
                  onSelectScene={selectScene}
                  onSyncTimelineToShots={syncTimelineToShots}
                  onNavigate={setActiveWorkspace}
                />
              )}

              {activeWorkspace === 'decoupage' && (
                <AiDecoupageDirectorWorkspace
                  project={project}
                  activeScene={activeScene}
                  fps={project.fps}
                  currentFrame={project.currentFrame}
                  isPlaying={project.isPlaying}
                  selectedLayerName={activeLayer?.name || null}
                  onTogglePlay={() => setProject((p) => ({ ...p, isPlaying: !p.isPlaying }))}
                  onSeekFrame={(frame) =>
                    setProject((p) => ({
                      ...p,
                      currentFrame: Math.max(0, Math.min(p.totalFrames, frame)),
                    }))
                  }
                  onSelectScene={selectScene}
                  onAddScene={addScene}
                  onUpdateScene={updateScene}
                  onAddShot={addShot}
                  onUpdateShot={updateShot}
                  onDeleteShot={deleteShot}
                  onDuplicateShot={duplicateShot}
                  onReorderShot={reorderShot}
                  onSyncTimelineToShots={syncTimelineToShots}
                  onBakeShotCameraMove={bakeShotCameraMove}
                  onOpenDirectorConsole={() => setIsDirectorConsoleOpen(true)}
                  onOpenSmartLens={() => setActiveWorkspace('lens')}
                  onApplyDecoupageToScene={handleApplyDecoupageToScene}
                />
              )}

              {activeWorkspace === 'lens' && (
                <SmartLensWorkspace
                  sessionId={reSessionId}
                  activeScene={activeScene}
                  camera={project.camera}
                  currentFrame={project.currentFrame}
                  totalFrames={project.totalFrames}
                  canvasWidth={project.width}
                  canvasHeight={project.height}
                  isPlaying={project.isPlaying}
                  onTogglePlay={() => setProject((p) => ({ ...p, isPlaying: !p.isPlaying }))}
                  onUpdateSceneLens={handleUpdateSceneLens}
                  onApplyPredictivePatch={handleApplyPredictiveLensPatch}
                />
              )}

              {activeWorkspace === 'storyboard' && (
                <StoryboardWorkspace
                  shots={activeScene.shots}
                  onAddShot={addShot}
                  onUpdateShot={updateShot}
                  onDeleteShot={deleteShot}
                  onDuplicateShot={duplicateShot}
                  fps={project.fps}
                />
              )}

              {activeWorkspace === 'ai-studio' && (
                <AiProductionPage
                  project={project}
                  activeScene={activeScene}
                  activeLayer={activeLayer}
                  currentFrame={project.currentFrame}
                  onExecuteCommands={executeAiCommands}
                  onImportStoryboardShots={handleImportStoryboardShots}
                  onAddGeneratedLayer={handleAddGeneratedLayer}
                  onApplyLipSyncKeyframes={handleApplyLipSyncKeyframes}
                  onUpdateScene={updateScene}
                  onAddScene={addScene}
                />
              )}

              {activeWorkspace === 'reverse-engineering' && (
                <ReverseEngineeringPage
                  sessionId={reSessionId}
                  activeJob={activeReJob}
                  onJobChange={setActiveReJob}
                  activeScene={activeScene}
                  activeLayer={activeLayer}
                  onSaveCharacterAsset={handleSaveReCharacterAsset}
                  onSendLayersToEditor={handleSendReLayersToEditor}
                  onApplyMotionToSelectedLayer={handleApplyReMotionToSelectedLayer}
                  onCreateSceneFromReanimation={handleCreateSceneFromReanimation}
                />
              )}

              {activeWorkspace === 'assets' && (
                <AssetsLibraryPage
                  assets={project.assets}
                  audioTracks={activeScene.audioTracks}
                  onAddAssetToScene={(asset) => {
                    addAssetToScene(asset);
                    setActiveWorkspace('animation');
                  }}
                  onImportAsset={(asset) => {
                    setProject((p) => ({ ...p, assets: [asset, ...p.assets] }));
                    addAssetToScene(asset);
                  }}
                  onLoadProjectJson={(data) => {
                    if (data.scenes && data.name) {
                      setProject(data);
                    }
                  }}
                />
              )}

              {activeWorkspace === 'render' && (
                <RenderExportPage
                  project={project}
                  activeScene={activeScene}
                  onUpdateOutputProfile={handleUpdateOutputProfile}
                />
              )}

              {activeWorkspace === 'infra' && <InfrastructureControlPage />}

              {activeWorkspace === 'settings' && (
                <StudioSettingsPage
                  project={project}
                  onUpdateProjectSpecs={(updates) =>
                    setProject((prev) => ({
                      ...prev,
                      ...updates,
                      settings: updates.fps
                        ? { ...prev.settings, fps: updates.fps as FrameRatePreset }
                        : prev.settings,
                      workArea: updates.totalFrames
                        ? { start: prev.workArea.start, end: updates.totalFrames }
                        : prev.workArea,
                    }))
                  }
                  onNavigate={setActiveWorkspace}
                />
              )}

              {/* Focused Production Stage (Animation / Rigging / Motion & Curves) */}
              {isProductionStagePage && (
                <div className="flex flex-1 overflow-hidden min-w-0">
                  {showDrawingTools && (
                    <LeftToolPanel
                      activeTool={activeTool}
                      onSelectTool={setActiveTool}
                      activeShapeSubtype={activeShapeSubtype}
                      onSelectShapeSubtype={setActiveShapeSubtype}
                      fillColor={fillColor}
                      strokeColor={strokeColor}
                      strokeWidth={strokeWidth}
                      onChangeFillColor={setFillColor}
                      onChangeStrokeColor={setStrokeColor}
                      onChangeStrokeWidth={setStrokeWidth}
                    />
                  )}

                  <div className="flex-1 flex flex-col overflow-hidden min-w-0">
                    <CanvasViewport
                      layers={activeScene.layers}
                      shots={activeScene.shots}
                      fps={project.fps}
                      selectedLayerId={selectedLayerId}
                      onSelectLayer={setSelectedLayerId}
                      currentFrame={project.currentFrame}
                      totalFrames={project.totalFrames}
                      isPlaying={project.isPlaying}
                      playbackSpeed={project.playbackSpeed || 1}
                      canvasWidth={project.width}
                      canvasHeight={project.height}
                      activeTool={activeTool}
                      activeShapeSubtype={activeShapeSubtype}
                      fillColor={fillColor}
                      strokeColor={strokeColor}
                      strokeWidth={strokeWidth}
                      camera={project.camera}
                      onUpdateLayerTransform={updateLayerTransform}
                      onBeginTransform={beginTransformSession}
                      onCommitTransform={commitTransformSession}
                      onAddLayerFromTool={addCustomLayer}
                      onDeleteLayer={deleteLayer}
                      onUpdateLayer={updateLayer}
                      onUpdateCamera={updateCameraTransform}
                      onUpdateBoneAngle={updateLayerBoneAngle}
                      onionSkinEnabled={onionSkinEnabled}
                      onToggleOnionSkin={() => setOnionSkinEnabled((prev) => !prev)}
                      showGrid={showGrid}
                      onToggleGrid={() => setShowGrid((prev) => !prev)}
                      showGuides={showGuides}
                      onToggleGuides={() => setShowGuides((prev) => !prev)}
                      showSafeAreas={showSafeAreas}
                      onToggleSafeAreas={() => setShowSafeAreas((prev) => !prev)}
                      showMotionPath={showMotionPath}
                      onToggleMotionPath={() => setShowMotionPath((prev) => !prev)}
                      viewMode={viewMode}
                      onChangeViewMode={setViewMode}
                      atmosphere={activeScene.atmosphere}
                      lens={activeScene.lens}
                    />

                    {showGraphDock ? (
                      <GraphEditor
                        layer={activeLayer}
                        currentFrame={project.currentFrame}
                        totalFrames={project.totalFrames}
                        onClose={() => {
                          setIsGraphEditorOpen(false);
                          if (activeWorkspace === 'graph') setActiveWorkspace('animation');
                        }}
                        onUpdateKeyframe={(prop, kfId, val, interp) =>
                          updateKeyframeInterpolation(selectedLayerId || '', prop, kfId, interp)
                        }
                      />
                    ) : (
                      <TimelinePanel
                        layers={activeScene.layers}
                        shots={activeScene.shots}
                        selectedLayerId={selectedLayerId}
                        onSelectLayer={setSelectedLayerId}
                        currentFrame={project.currentFrame}
                        totalFrames={project.totalFrames}
                        fps={project.fps}
                        isPlaying={project.isPlaying}
                        playbackSpeed={project.playbackSpeed || 1}
                        loop={project.loop}
                        snapping={project.snapping}
                        workArea={project.workArea}
                        audioTracks={activeScene.audioTracks}
                        onSetCurrentFrame={(f) => setProject((prev) => ({ ...prev, currentFrame: f }))}
                        onTogglePlay={() => setProject((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))}
                        onStop={() =>
                          setProject((prev) => ({ ...prev, isPlaying: false, currentFrame: prev.workArea.start }))
                        }
                        onChangePlaybackSpeed={(speed) =>
                          setProject((prev) => ({ ...prev, playbackSpeed: speed }))
                        }
                        onToggleLoop={() => setProject((prev) => ({ ...prev, loop: !prev.loop }))}
                        onToggleSnapping={() => setProject((prev) => ({ ...prev, snapping: !prev.snapping }))}
                        onChangeFps={(fps) =>
                          setProject((prev) => ({
                            ...prev,
                            fps,
                            settings: { ...prev.settings, fps: fps as FrameRatePreset },
                          }))
                        }
                        onSetWorkAreaStart={(f) =>
                          setProject((prev) => ({
                            ...prev,
                            workArea: {
                              start: Math.max(0, Math.min(f, prev.workArea.end - 1)),
                              end: prev.workArea.end,
                            },
                          }))
                        }
                        onSetWorkAreaEnd={(f) =>
                          setProject((prev) => ({
                            ...prev,
                            workArea: {
                              start: prev.workArea.start,
                              end: Math.min(prev.totalFrames, Math.max(f, prev.workArea.start + 1)),
                            },
                          }))
                        }
                        onSplitShotAtFrame={handleSplitShotAtFrame}
                        onCutWorkAreaRange={handleCutWorkAreaRange}
                        onUpdateAudioTrack={handleUpdateAudioTrack}
                        onDeleteAudioTrack={handleDeleteAudioTrack}
                        onAddKeyframe={addKeyframe}
                        onDeleteKeyframe={deleteKeyframe}
                        onUpdateKeyframeInterpolation={updateKeyframeInterpolation}
                        onBatchUpdateKeyframeInterpolation={batchUpdateKeyframeInterpolation}
                        onBatchDeleteKeyframes={batchDeleteKeyframes}
                        onToggleLayerVisibility={toggleLayerVisibility}
                        onToggleLayerLock={toggleLayerLock}
                        onToggleLayerExpanded={toggleLayerExpanded}
                        onOpenGraphEditor={() => setIsGraphEditorOpen((prev) => !prev)}
                        isGraphEditorOpen={isGraphEditorOpen}
                      />
                    )}
                  </div>

                  {/* Responsive Right Inspector (Docked on lg+, slide-over drawer on mobile/tablet) */}
                  {isMobileInspectorOpen && (
                    <div
                      className="fixed inset-0 top-11 z-30 bg-black/55 lg:hidden"
                      onClick={() => setIsMobileInspectorOpen(false)}
                      aria-hidden="true"
                    />
                  )}
                  <div
                    className={`${
                      isMobileInspectorOpen
                        ? 'fixed inset-y-0 top-11 end-0 z-40 flex shadow-2xl'
                        : 'hidden lg:flex'
                    } lg:static lg:z-auto lg:shadow-none h-full shrink-0`}
                  >
                    {activeWorkspace === 'character' && (
                      <CharacterRigPanel
                        layer={activeLayer}
                        onUpdateRig={updateRig}
                        onUpdateBoneAngle={updateBoneAngle}
                      />
                    )}

                    {(activeWorkspace === 'motion' || activeWorkspace === 'graph') && (
                      <MotionPresetsPanel
                        selectedLayer={activeLayer}
                        currentFrame={project.currentFrame}
                        onApplyPreset={applyPreset}
                        onEmitParticles={emitParticleBurst}
                      />
                    )}

                    {activeWorkspace === 'animation' && (
                      <LayersPanel
                        layers={activeScene.layers}
                        selectedLayerId={selectedLayerId}
                        onSelectLayer={setSelectedLayerId}
                        onToggleVisibility={toggleLayerVisibility}
                        onToggleLock={toggleLayerLock}
                        onToggleSolo={toggleLayerSolo}
                        onUpdateLayer={updateLayer}
                        onDeleteLayer={deleteLayer}
                        onDuplicateLayer={duplicateLayer}
                        onReorderLayer={reorderLayer}
                        onAddLayer={addLayer}
                      />
                    )}
                  </div>
                </div>
              )}
            </PageStageTransition>
          </Suspense>
        </main>

        {/* AI Animation Editing Co-Pilot Drawer (Docked on xl+, overlay on smaller screens) */}
        {isAiPanelOpen && (
          <>
            <div
              className="fixed inset-0 top-11 z-30 bg-black/55 xl:hidden"
              onClick={() => setIsAiPanelOpen(false)}
              aria-hidden="true"
            />
            <div className="fixed inset-y-0 top-11 end-0 z-40 xl:static xl:z-auto flex h-full shrink-0 shadow-2xl xl:shadow-none max-w-[92vw]">
              <Suspense fallback={null}>
                <AiAssistantPanel
                  activeLayer={activeLayer}
                  currentFrame={project.currentFrame}
                  totalFrames={project.totalFrames}
                  activeTool={activeTool}
                  activeWorkspace={activeWorkspace}
                  canUndo={commandManager.canUndo()}
                  canRedo={commandManager.canRedo()}
                  undoHistory={commandManager.getUndoHistory()}
                  redoHistory={commandManager.getRedoHistory()}
                  onUndo={() => commandManager.undo()}
                  onRedo={() => commandManager.redo()}
                  onExecuteCommands={executeAiCommands}
                  projectContext={buildAiContext(project, activeScene, {
                    activeLayerId: selectedLayerId,
                    activeTool,
                    activeWorkspace,
                    recentCommands: commandManager.getUndoHistory().map((h) => h.name),
                    reverseEngineering: activeReJob
                      ? {
                          jobId: activeReJob.id,
                          fileName: activeReJob.fileName,
                          status: activeReJob.status,
                          overallConfidence: activeReJob.result?.overview?.overallConfidence,
                          characters: (activeReJob.result?.characters || []).map((c: any) => ({
                            id: c.id,
                            name: c.name,
                            role: c.role,
                            confidence: c.confidence,
                            primaryAction: c.motionPattern?.primaryAction || '',
                            cycleType: c.motionPattern?.cycleType || 'custom',
                          })),
                          layers: (activeReJob.result?.layers || []).map((l: any) => ({
                            id: l.id,
                            name: l.name,
                            category: l.category,
                            depthPlane: l.depthPlane,
                            confidence: l.confidence,
                          })),
                        }
                      : null,
                  })}
                  onClose={() => setIsAiPanelOpen(false)}
                />
              </Suspense>
            </div>
          </>
        )}
      </div>

      {/* Scene Director & Prompt Engineering Console */}
      {isDirectorConsoleOpen && (
        <Suspense fallback={null}>
          <SceneDirectorConsole
            project={project}
            activeScene={activeScene}
            onSelectScene={selectScene}
            onAddScene={addScene}
            onDuplicateScene={duplicateScene}
            onDeleteScene={deleteScene}
            onReorderScene={reorderScene}
            onUpdateScene={updateScene}
            onClose={() => setIsDirectorConsoleOpen(false)}
          />
        </Suspense>
      )}

      {/* Quick Command Palette (Cmd+K) */}
      {isCommandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            onClose={() => setIsCommandPaletteOpen(false)}
            onSelectTool={setActiveTool}
            onSelectWorkspace={setActiveWorkspace}
            onTogglePlay={() => setProject((p) => ({ ...p, isPlaying: !p.isPlaying }))}
            onToggleOnionSkin={() => setOnionSkinEnabled((p) => !p)}
            onOpenRenderModal={() => setActiveWorkspace('render')}
            onToggleAiPanel={() => setIsAiPanelOpen((p) => !p)}
          />
        </Suspense>
      )}

      {/* Interactive 3-Step Quick Start Guide Modal */}
      {isQuickGuideOpen && (
        <Suspense fallback={null}>
          <QuickStartGuideModal
            onClose={() => setIsQuickGuideOpen(false)}
            onLoadDemoScene={() => {
              const targetId = SAMPLE_ANIMATIONS[1]?.id || SAMPLE_ANIMATIONS[0]?.id;
              if (targetId) handleLoadSampleAnimation(targetId, 'animation');
            }}
            onOpenAiCopilot={() => {
              setActiveWorkspace('animation');
              setIsAiPanelOpen(true);
            }}
            onGoToRender={() => setActiveWorkspace('render')}
          />
        </Suspense>
      )}

      {/* Native System Application Bottom Status Bar */}
      <SystemStatusBar
        activeWorkspace={activeWorkspace}
        activeTool={activeTool}
        canvasWidth={project.width}
        canvasHeight={project.height}
        fps={project.fps}
        currentFrame={project.currentFrame}
        totalFrames={project.totalFrames}
        lastSavedText={lastSavedText}
        isFullscreen={isFullscreen}
        onToggleFullscreen={toggleFullscreen}
        onOpenInfraModule={(mod) => {
          setRequestedInfraModule(mod);
          setActiveWorkspace('infra');
        }}
      />

      <GlobalFeedbackOverlay
        onOpenAlertsCenter={() => {
          setRequestedInfraModule('alerts');
          setActiveWorkspace('infra');
        }}
      />
    </div>
  );
}
