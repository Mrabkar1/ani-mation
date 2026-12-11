/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  Asset,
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
import { ApiError, errorMessage } from './lib/api';
import { buildAiContext } from './lib/aiContext';
import { forgetSavedRef, loadSavedProject, saveProject } from './lib/projectStore';
import { audioEngine } from './engine/audioEngine';
import { useI18n } from './i18n/LanguageContext';

// Components
import { TopNavigation } from './components/layout/TopNavigation';
import { StudioSidebar } from './components/layout/StudioSidebar';
import { LeftToolPanel } from './components/layout/LeftToolPanel';
import { CanvasViewport } from './components/viewport/CanvasViewport';
import { TimelinePanel } from './components/timeline/TimelinePanel';
import { GraphEditor } from './components/graph/GraphEditor';
import { LayersPanel } from './components/layers/LayersPanel';
import { CharacterRigPanel } from './components/character/CharacterRigPanel';
import { MotionPresetsPanel } from './components/motion/MotionPresetsPanel';
import { StoryboardWorkspace } from './components/storyboard/StoryboardWorkspace';
import { AiAssistantPanel } from './components/ai/AiAssistantPanel';
import { SceneDirectorConsole } from './components/director/SceneDirectorConsole';
import { AiDecoupageDirectorWorkspace } from './components/director/AiDecoupageDirectorWorkspace';
import { SmartLensWorkspace } from './components/lens/SmartLensWorkspace';

// Dedicated Multi-Page Views
import { StudioOverviewPage } from './components/pages/StudioOverviewPage';
import { StudioReportsPage } from './components/pages/StudioReportsPage';
import { AiProductionPage } from './components/pages/AiProductionPage';
import { AssetsLibraryPage } from './components/pages/AssetsLibraryPage';
import { RenderExportPage } from './components/pages/RenderExportPage';
import { StudioSettingsPage } from './components/pages/StudioSettingsPage';
import { InfrastructureControlPage } from './components/pages/InfrastructureControlPage';
import { ReverseEngineeringPage } from './components/pages/ReverseEngineeringPage';

// Global Quick Overlay & Motion Stage
import { CommandPalette } from './components/modals/CommandPalette';
import { PageStageTransition } from './motion/motionPrimitives';

export default function App() {
  const [project, setProject] = useState<Project>(INITIAL_PROJECT);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspacePreset>('overview');
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>('layer-hero');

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
        setSaveStatus({ state: 'error', text: t('saveFailed', { msg: errorMessage(err) }) });
      }
    } finally {
      saveInFlightRef.current = false;
    }
  }, [t]);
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
        if (!cancelled) setSaveStatus({ state: 'error', text: t('couldNotLoad', { msg: errorMessage(err) }) });
      });
    return () => {
      cancelled = true;
    };
  }, [t]);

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

  // Playback loop using requestAnimationFrame accumulator (supports 24fps through 120fps accurately)
  useEffect(() => {
    if (!project.isPlaying) return;
    let rafId = 0;
    let lastTime = performance.now();
    let accumulator = 0;
    const frameInterval = 1000 / Math.max(1, project.fps);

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
          return { ...prev, currentFrame: nextFrame };
        });
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [project.isPlaying, project.fps, project.loop, project.workArea]);

  // Execute an action wrapped in the Command Pattern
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

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't capture when typing in text inputs or textareas
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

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
      if (k === 'u') setActiveTool('shape');
      if (k === 't') setActiveTool('text');
      if (k === 'm') setActiveTool('mask');
      if (k === 'k') setActiveTool('bone');
      if (k === 'h') setActiveTool('hand');
      if (k === 'z') setActiveTool('zoom');
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [project.currentFrame, project.totalFrames]);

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
  };

  const updateKeyframeInterpolation = (
    layerId: string,
    property: string,
    keyframeId: string,
    interpolation: InterpolationType
  ) => {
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
  };

  const toggleLayerVisibility = (layerId: string) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => (l.id === layerId ? { ...l, visible: !l.visible } : l)),
        };
      }),
    }));
  };

  const toggleLayerLock = (layerId: string) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => (l.id === layerId ? { ...l, locked: !l.locked } : l)),
        };
      }),
    }));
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
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => (l.id === layerId ? { ...l, solo: !l.solo } : l)),
        };
      }),
    }));
  };

  const updateLayer = (layerId: string, updates: Partial<Layer>) => {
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
  };

  const deleteLayer = (layerId: string) => {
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
  };

  const duplicateLayer = (layerId: string) => {
    const target = activeScene.layers.find((l) => l.id === layerId);
    if (!target) return;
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
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return { ...s, layers: [dup, ...s.layers] };
      }),
    }));
    setSelectedLayerId(dup.id);
  };

  const reorderLayer = (layerId: string, direction: 'up' | 'down') => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        const idx = s.layers.findIndex((l) => l.id === layerId);
        if (idx === -1) return s;
        const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (targetIdx < 0 || targetIdx >= s.layers.length) return s;
        const newLayers = [...s.layers];
        const [moved] = newLayers.splice(idx, 1);
        newLayers.splice(targetIdx, 0, moved);
        return { ...s, layers: newLayers };
      }),
    }));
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

    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return { ...s, layers: [newL, ...s.layers] };
      }),
    }));
    setSelectedLayerId(newL.id);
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

  const updateBoneAngle = (boneId: string, angle: number) => {
    if (!selectedLayerId) return;
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => {
        if (s.id !== prev.activeSceneId) return s;
        return {
          ...s,
          layers: s.layers.map((l) => {
            if (l.id !== selectedLayerId || !l.rig) return l;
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

  // Add asset from library to scene
  const addAssetToScene = (asset: Asset) => {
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
      },
      () => {}
    );
  };

  const duplicateScene = (sceneId: string) => {
    const target = project.scenes.find((s) => s.id === sceneId);
    if (!target) return;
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
      () => {}
    );
  };

  const deleteScene = (sceneId: string) => {
    if (project.scenes.length <= 1) return;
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
      () => {}
    );
  };

  const updateScene = (sceneId: string, updates: Partial<Scene>) => {
    setProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...updates } : s)),
    }));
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
    const newScene = preset.buildScene();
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
          totalFrames: preset.durationFrames,
          workArea: { start: 0, end: preset.durationFrames },
          currentFrame: 0,
          isPlaying: targetWorkspace !== 'render',
          scenes: [...prev.scenes, newScene],
          activeSceneId: newScene.id,
        }));
        setSelectedLayerId(firstEditable?.id || null);
        setIsGraphEditorOpen(false);
        setActiveWorkspace(targetWorkspace);
      },
      () => {}
    );
  };

  const handleImportAllSamples = () => {
    const builtScenes = SAMPLE_ANIMATIONS.map((s) => s.buildScene());
    const firstScene = builtScenes[0];
    if (!firstScene) return;
    const firstEditable =
      firstScene.layers.find((l) => l.type === 'character') ||
      firstScene.layers.find((l) => !l.locked) ||
      firstScene.layers[0];

    executeCommand(
      'Import All Test Animations',
      () => {
        setProject((prev) => ({
          ...prev,
          totalFrames: 120,
          workArea: { start: 0, end: 120 },
          currentFrame: 0,
          isPlaying: false,
          scenes: [...prev.scenes, ...builtScenes],
          activeSceneId: firstScene.id,
        }));
        setSelectedLayerId(firstEditable?.id || null);
      },
      () => {}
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
      />

      {/* Main Multi-Page Shell: Categorized Sidebar + Active Page Viewport */}
      <div className="flex flex-1 overflow-hidden relative">
        <StudioSidebar
          activePage={activeWorkspace}
          onSelectPage={(page) => {
            setActiveWorkspace(page);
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
        />

        {/* Active Dedicated Page */}
        <main className="flex-1 flex overflow-hidden min-w-0">
          <PageStageTransition pageKey={isProductionStagePage ? 'production-stage' : activeWorkspace}>
            {activeWorkspace === 'overview' && (
            <StudioOverviewPage
              project={project}
              activeScene={activeScene}
              onSelectScene={selectScene}
              onAddScene={addScene}
              onDuplicateScene={duplicateScene}
              onDeleteScene={deleteScene}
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
                  selectedLayerId={selectedLayerId}
                  onSelectLayer={setSelectedLayerId}
                  currentFrame={project.currentFrame}
                  totalFrames={project.totalFrames}
                  canvasWidth={project.width}
                  canvasHeight={project.height}
                  activeTool={activeTool}
                  camera={project.camera}
                  onUpdateLayerTransform={updateLayerTransform}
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
                    loop={project.loop}
                    snapping={project.snapping}
                    workArea={project.workArea}
                    audioTracks={activeScene.audioTracks}
                    onSetCurrentFrame={(f) => setProject((prev) => ({ ...prev, currentFrame: f }))}
                    onTogglePlay={() => setProject((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))}
                    onStop={() =>
                      setProject((prev) => ({ ...prev, isPlaying: false, currentFrame: prev.workArea.start }))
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
                    onAddKeyframe={addKeyframe}
                    onDeleteKeyframe={deleteKeyframe}
                    onUpdateKeyframeInterpolation={updateKeyframeInterpolation}
                    onToggleLayerVisibility={toggleLayerVisibility}
                    onToggleLayerLock={toggleLayerLock}
                    onToggleLayerExpanded={toggleLayerExpanded}
                    onOpenGraphEditor={() => setIsGraphEditorOpen((prev) => !prev)}
                    isGraphEditorOpen={isGraphEditorOpen}
                  />
                )}
              </div>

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
          )}
          </PageStageTransition>
        </main>

        {/* AI Animation Editing Co-Pilot Drawer */}
        {isAiPanelOpen && (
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
        )}
      </div>

      {/* Scene Director & Prompt Engineering Console */}
      {isDirectorConsoleOpen && (
        <SceneDirectorConsole
          project={project}
          activeScene={activeScene}
          onSelectScene={selectScene}
          onAddScene={addScene}
          onDuplicateScene={duplicateScene}
          onDeleteScene={deleteScene}
          onUpdateScene={updateScene}
          onClose={() => setIsDirectorConsoleOpen(false)}
        />
      )}

      {/* Quick Command Palette (Cmd+K) */}
      {isCommandPaletteOpen && (
        <CommandPalette
          onClose={() => setIsCommandPaletteOpen(false)}
          onSelectTool={setActiveTool}
          onSelectWorkspace={setActiveWorkspace}
          onTogglePlay={() => setProject((p) => ({ ...p, isPlaying: !p.isPlaying }))}
          onToggleOnionSkin={() => setOnionSkinEnabled((p) => !p)}
          onOpenRenderModal={() => setActiveWorkspace('render')}
          onToggleAiPanel={() => setIsAiPanelOpen((p) => !p)}
        />
      )}
    </div>
  );
}
