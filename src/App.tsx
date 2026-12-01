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
} from './types/animation';
import { INITIAL_PROJECT, INITIAL_LAYERS, INITIAL_AUDIO_TRACKS } from './data/initialProject';
import { commandManager, ICommand } from './engine/commandManager';
import { AiApplyResult, applyAiCommands } from './engine/aiCommands';
import { applyPresetToLayer } from './engine/motionPresets';
import { ApiError, errorMessage } from './lib/api';
import { buildAiContext } from './lib/aiContext';
import { forgetSavedRef, loadSavedProject, saveProject } from './lib/projectStore';
import { audioEngine } from './engine/audioEngine';

// Components
import { TopNavigation } from './components/layout/TopNavigation';
import { LeftToolPanel } from './components/layout/LeftToolPanel';
import { CanvasViewport } from './components/viewport/CanvasViewport';
import { TimelinePanel } from './components/timeline/TimelinePanel';
import { GraphEditor } from './components/graph/GraphEditor';
import { LayersPanel } from './components/layers/LayersPanel';
import { CharacterRigPanel } from './components/character/CharacterRigPanel';
import { MotionPresetsPanel } from './components/motion/MotionPresetsPanel';
import { AssetsManager } from './components/assets/AssetsManager';
import { StoryboardWorkspace } from './components/storyboard/StoryboardWorkspace';
import { AiAssistantPanel } from './components/ai/AiAssistantPanel';
import { AiStudioHubModal } from './components/ai/AiStudioHubModal';
import { SceneDirectorConsole } from './components/director/SceneDirectorConsole';
import { AiDecoupageDirectorWorkspace } from './components/director/AiDecoupageDirectorWorkspace';

// Modals
import { RenderExportModal } from './components/modals/RenderExportModal';
import { KeyboardShortcutsModal } from './components/modals/KeyboardShortcutsModal';
import { CommandPalette } from './components/modals/CommandPalette';
import { ImportMediaModal } from './components/modals/ImportMediaModal';

export default function App() {
  const [project, setProject] = useState<Project>(INITIAL_PROJECT);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspacePreset>('decoupage');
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

  // Panels & Modals
  const [isGraphEditorOpen, setIsGraphEditorOpen] = useState<boolean>(false);
  const [isAiPanelOpen, setIsAiPanelOpen] = useState<boolean>(false);
  const [isAiHubModalOpen, setIsAiHubModalOpen] = useState<boolean>(false);
  const [isDirectorConsoleOpen, setIsDirectorConsoleOpen] = useState<boolean>(false);
  const [isRenderModalOpen, setIsRenderModalOpen] = useState<boolean>(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  // Persistence (Django /api/projects): status shown in the top bar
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
      ? 'Loading saved project…'
      : saveStatus.state === 'saving'
      ? 'Saving…'
      : saveStatus.state === 'error'
      ? saveStatus.text || 'Save failed'
      : isDirty
      ? 'Unsaved changes'
      : saveStatus.state === 'saved'
      ? `Saved ${saveStatus.at}`
      : 'Not saved yet';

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
        const keepMine = window.confirm(
          'This project was saved from another tab or device after you opened it.\n\n' +
            'OK: save your version as a new copy.\nCancel: keep editing without saving.'
        );
        if (keepMine) {
          forgetSavedRef();
          saveInFlightRef.current = false;
          return handleSave();
        }
        setSaveStatus({ state: 'error', text: 'Not saved (newer copy exists)' });
      } else {
        setSaveStatus({ state: 'error', text: `Save failed: ${errorMessage(err)}` });
      }
    } finally {
      saveInFlightRef.current = false;
    }
  }, []);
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
        if (!cancelled) setSaveStatus({ state: 'error', text: `Could not load saved project: ${errorMessage(err)}` });
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  // Playback loop
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;
    if (project.isPlaying) {
      interval = setInterval(() => {
        setProject((prev) => {
          let nextFrame = prev.currentFrame + 1;
          if (nextFrame > prev.workArea.end) {
            nextFrame = prev.loop ? prev.workArea.start : prev.workArea.end;
          }
          return { ...prev, currentFrame: nextFrame };
        });
      }, 1000 / project.fps);
    }
    return () => {
      if (interval) clearInterval(interval);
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
        setIsRenderModalOpen(true);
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
      () => {}
    );
  };

  // Storyboard handlers
  const addShot = () => {
    const newShot: Shot = {
      id: `shot-${Date.now()}`,
      shotNumber: activeScene.shots.length + 1,
      title: `Shot Beat ${activeScene.shots.length + 1}`,
      shotType: 'Medium',
      duration: 36,
      action: 'Action sequence starts here.',
      cameraMove: 'Static',
      thumbnailColor: '#1e1b4b',
      characters: ['Hero Runner'],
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
        return {
          ...s,
          shots: s.shots.filter((sh) => sh.id !== shotId),
        };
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

  // Add asset from library to scene
  const addAssetToScene = (asset: Asset) => {
    addLayer(asset.type === 'character' ? 'character' : 'shape');
  };

  // AI Generated Storyboard Import Callback
  const handleImportStoryboardShots = (newShots: Shot[]) => {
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
      () => {}
    );
  };

  // AI Generated Layer Callback
  const handleAddGeneratedLayer = (layer: Layer) => {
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
      () => {}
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
    const atFrame =
      [...phonemeKeyframes].reverse().find((k) => k.frame <= project.currentFrame) || phonemeKeyframes[0];
    executeCommand(
      `Apply AI Lip-Sync (${phonemeKeyframes.length} phonemes)`,
      () => updateRig({ lipSyncTrack: phonemeKeyframes, currentPhoneme: atFrame.phoneme }),
      () => {}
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

  // AI Decoupage Pipeline Execution
  const handleApplyDecoupageToScene = (
    sceneTitle: string,
    shots: Shot[],
    atmosphere: any,
    directorVision: string
  ) => {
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
          isPlaying: true, // auto play the sequence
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
      () => {}
    );
  };

  // AI Structured Command Execution (agent + hub tools). Returns what was applied / skipped for the panels.
  const executeAiCommands = (commands: any[], summary: string): AiApplyResult => {
    const ctx = {
      fallbackLayerId: selectedLayerId,
      currentFrame: project.currentFrame,
      defaults: { fill: fillColor, stroke: strokeColor, strokeWidth },
    };
    const result = applyAiCommands(project, commands, ctx);
    if (result.applied > 0) {
      executeCommand(
        summary,
        () => setProject((prev) => applyAiCommands(prev, commands, ctx).project),
        () => {}
      );
    }
    return result;
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-[#0c0d12] text-zinc-100 overflow-hidden font-sans">
      {/* Top Application Navigation */}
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
        isPlaying={project.isPlaying}
        onTogglePlay={() => setProject((p) => ({ ...p, isPlaying: !p.isPlaying }))}
        onOpenRenderModal={() => setIsRenderModalOpen(true)}
        onOpenImportModal={() => setIsImportModalOpen(true)}
        onOpenSettingsModal={() => setIsShortcutsModalOpen(true)}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onToggleAiPanel={() => setIsAiPanelOpen((prev) => !prev)}
        isAiPanelOpen={isAiPanelOpen}
        onOpenAiHubModal={() => setIsAiHubModalOpen(true)}
        onOpenDirectorConsole={() => setIsDirectorConsoleOpen(true)}
        activeSceneName={activeScene.name}
      />

      {/* Main Body Workspace */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* Left Creative Tool Palette */}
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

        {/* Center Workspace (AI Decoupage Studio OR Storyboard OR Canvas) */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {activeWorkspace === 'decoupage' ? (
            <AiDecoupageDirectorWorkspace
              project={project}
              activeScene={activeScene}
              fps={project.fps}
              onApplyDecoupageToScene={handleApplyDecoupageToScene}
            />
          ) : activeWorkspace === 'storyboard' ? (
            <StoryboardWorkspace
              shots={activeScene.shots}
              onAddShot={addShot}
              onUpdateShot={updateShot}
              onDeleteShot={deleteShot}
              onDuplicateShot={duplicateShot}
              fps={project.fps}
            />
          ) : (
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
          )}

          {/* Bottom Dock: Graph Editor OR Multi-Track Timeline */}
          {isGraphEditorOpen || activeWorkspace === 'graph' ? (
            <GraphEditor
              layer={activeLayer}
              currentFrame={project.currentFrame}
              totalFrames={project.totalFrames}
              onClose={() => setIsGraphEditorOpen(false)}
              onUpdateKeyframe={(prop, kfId, val, interp) =>
                updateKeyframeInterpolation(selectedLayerId || '', prop, kfId, interp)
              }
            />
          ) : (
            <TimelinePanel
              layers={activeScene.layers}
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
              onChangeFps={(fps) => setProject((prev) => ({ ...prev, fps }))}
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

        {/* Right Dock: Context-sensitive Workspace Panel */}
        {activeWorkspace === 'character' && (
          <CharacterRigPanel
            layer={activeLayer}
            onUpdateRig={updateRig}
            onUpdateBoneAngle={updateBoneAngle}
          />
        )}

        {activeWorkspace === 'motion' && (
          <MotionPresetsPanel
            selectedLayer={activeLayer}
            currentFrame={project.currentFrame}
            onApplyPreset={applyPreset}
          />
        )}

        {(activeWorkspace === 'animation' || activeWorkspace === 'graph' || activeWorkspace === 'render') && (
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

        {/* AI Assistant Drawer */}
        {isAiPanelOpen && (
          <AiAssistantPanel
            activeLayer={activeLayer}
            currentFrame={project.currentFrame}
            onExecuteCommands={executeAiCommands}
            projectContext={buildAiContext(project, activeScene)}
            onClose={() => setIsAiPanelOpen(false)}
          />
        )}
      </div>

      {/* AI Studio Hub Modal */}
      {isAiHubModalOpen && (
        <AiStudioHubModal
          project={project}
          activeLayer={activeLayer}
          currentFrame={project.currentFrame}
          onClose={() => setIsAiHubModalOpen(false)}
          onExecuteCommands={executeAiCommands}
          onImportStoryboardShots={handleImportStoryboardShots}
          onAddGeneratedLayer={handleAddGeneratedLayer}
          onApplyLipSyncKeyframes={handleApplyLipSyncKeyframes}
        />
      )}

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

      {/* Render & Export Modal */}
      {isRenderModalOpen && (
        <RenderExportModal
          project={project}
          onClose={() => setIsRenderModalOpen(false)}
        />
      )}

      {/* Keyboard Shortcuts Reference */}
      {isShortcutsModalOpen && (
        <KeyboardShortcutsModal onClose={() => setIsShortcutsModalOpen(false)} />
      )}

      {/* Quick Command Palette (Cmd+K) */}
      {isCommandPaletteOpen && (
        <CommandPalette
          onClose={() => setIsCommandPaletteOpen(false)}
          onSelectTool={setActiveTool}
          onSelectWorkspace={setActiveWorkspace}
          onTogglePlay={() => setProject((p) => ({ ...p, isPlaying: !p.isPlaying }))}
          onToggleOnionSkin={() => setOnionSkinEnabled((p) => !p)}
          onOpenRenderModal={() => setIsRenderModalOpen(true)}
          onToggleAiPanel={() => setIsAiPanelOpen((p) => !p)}
        />
      )}

      {/* Import Media Modal */}
      {isImportModalOpen && (
        <ImportMediaModal
          onClose={() => setIsImportModalOpen(false)}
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
    </div>
  );
}
