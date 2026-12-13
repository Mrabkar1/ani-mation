import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { getServiceDb, writeAuditLog } from './dbManager.ts';
import { executeThroughGateway } from './aiGateway.ts';
import { emitInfraEvent } from './aiOrchestrator.ts';
import { withTimeout } from './observability.ts';

const MODEL = process.env.AI_MODEL || 'gemini-4-hydrogen';
const AI_TIMEOUT_MS = Math.max(5000, Number(process.env.AI_TIMEOUT_MS) || 35_000);
const VALID_FOCALS = [18, 24, 35, 50, 85, 135] as const;
const VALID_MODES = [
  'portrait',
  'landscape',
  'architecture',
  'street',
  'product',
  'night',
  'macro',
  'cinematic-action',
] as const;
const VALID_FRAMING = ['rule-of-thirds', 'center', 'golden-ratio', 'dutch-angle', 'lead-room'] as const;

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

function sanitizeSessionId(raw?: string): string {
  return (raw || 'studio-default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'studio-default';
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function nearestFocal(v: unknown): 18 | 24 | 35 | 50 | 85 | 135 {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 35;
  return VALID_FOCALS.reduce((best, cur) => (Math.abs(cur - n) < Math.abs(best - n) ? cur : best), 35);
}

export function getLearnedLensProfiles(sessionId: string) {
  const cleanSession = sanitizeSessionId(sessionId);
  const db = getServiceDb('ai_workflows');
  const profiles = db
    .prepare(
      `SELECT scene_type, preferred_mode, preferred_focal_length, preferred_aperture,
              preferred_framing_rule, dof_preferred, interaction_count, acceptance_count, updated_at
       FROM lens_learned_profiles WHERE session_id = ? ORDER BY updated_at DESC`
    )
    .all(cleanSession) as any[];

  const recentInteractions = db
    .prepare(
      `SELECT id, scene_type, lighting_condition, recommended_mode, chosen_mode,
              focal_length, aperture, depth_of_field, framing_rule, accepted, feedback_note, created_at
       FROM lens_interactions WHERE session_id = ? ORDER BY created_at DESC LIMIT 12`
    )
    .all(cleanSession) as any[];

  return {
    profiles: profiles.map((p) => ({
      sceneType: p.scene_type,
      preferredMode: p.preferred_mode,
      preferredFocalLength: p.preferred_focal_length,
      preferredAperture: p.preferred_aperture,
      preferredFramingRule: p.preferred_framing_rule,
      dofPreferred: Boolean(p.dof_preferred),
      interactionCount: p.interaction_count,
      acceptanceCount: p.acceptance_count,
      updatedAt: p.updated_at,
    })),
    recentInteractions: recentInteractions.map((i) => ({
      id: i.id,
      sceneType: i.scene_type,
      lightingCondition: i.lighting_condition,
      recommendedMode: i.recommended_mode,
      chosenMode: i.chosen_mode,
      focalLength: i.focal_length,
      aperture: i.aperture,
      depthOfField: Boolean(i.depth_of_field),
      framingRule: i.framing_rule,
      accepted: Boolean(i.accepted),
      feedbackNote: i.feedback_note || undefined,
      createdAt: i.created_at,
    })),
  };
}

export function resetLearnedLensProfile(sessionId: string) {
  const cleanSession = sanitizeSessionId(sessionId);
  const db = getServiceDb('ai_workflows');
  db.prepare('DELETE FROM lens_learned_profiles WHERE session_id = ?').run(cleanSession);
  db.prepare('DELETE FROM lens_interactions WHERE session_id = ?').run(cleanSession);
  writeAuditLog(cleanSession, 'studio_user', 'lens.reset_learning', cleanSession, 'success', 'Cleared learned lens history');
  return { ok: true as const };
}

export async function recordLensLearningFeedback(params: {
  sessionId: string;
  sceneType: string;
  lightingCondition?: string;
  recommendedMode: string;
  chosenMode: string;
  focalLength: number;
  aperture: number;
  depthOfField: boolean;
  framingRule: string;
  accepted: boolean;
  feedbackNote?: string;
}) {
  const cleanSession = sanitizeSessionId(params.sessionId);
  const cleanSceneType = String(params.sceneType || 'General Scene').slice(0, 80);
  const chosenMode = VALID_MODES.includes(params.chosenMode as any) ? params.chosenMode : 'portrait';
  const recMode = VALID_MODES.includes(params.recommendedMode as any) ? params.recommendedMode : chosenMode;
  const focal = nearestFocal(params.focalLength);
  const aperture = Number(clamp(Number(params.aperture) || 2.8, 1.2, 22).toFixed(1));
  const framing = VALID_FRAMING.includes(params.framingRule as any) ? params.framingRule : 'rule-of-thirds';

  const gwRes = await executeThroughGateway({
    agentId: 'agent-studio-director',
    requestedBy: `lens:${cleanSession}`,
    operationType: 'write',
    tier: 'tier1_read',
    toolOrResource: 'lens:record_feedback',
    databaseTarget: 'ai_workflows',
    tableTarget: 'lens_interactions',
    payload: { sceneType: cleanSceneType, chosenMode, focal, aperture, accepted: params.accepted },
    executor: async () => {
      const db = getServiceDb('ai_workflows');
      const now = new Date().toISOString();
      const id = crypto.randomUUID();

      db.prepare(`
        INSERT INTO lens_interactions (
          id, session_id, scene_type, lighting_condition, recommended_mode, chosen_mode,
          focal_length, aperture, depth_of_field, framing_rule, accepted, feedback_note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        cleanSession,
        cleanSceneType,
        String(params.lightingCondition || '').slice(0, 120),
        recMode,
        chosenMode,
        focal,
        aperture,
        params.depthOfField ? 1 : 0,
        framing,
        params.accepted ? 1 : 0,
        params.feedbackNote ? String(params.feedbackNote).slice(0, 300) : null,
        now
      );

      const existing = db
        .prepare('SELECT * FROM lens_learned_profiles WHERE session_id = ? AND scene_type = ?')
        .get(cleanSession, cleanSceneType) as any;

      if (!existing) {
        db.prepare(`
          INSERT INTO lens_learned_profiles (
            session_id, scene_type, preferred_mode, preferred_focal_length, preferred_aperture,
            preferred_framing_rule, dof_preferred, interaction_count, acceptance_count, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).run(
          cleanSession,
          cleanSceneType,
          chosenMode,
          focal,
          aperture,
          framing,
          params.depthOfField ? 1 : 0,
          params.accepted ? 1 : 0,
          now
        );
      } else {
        // Exponential moving adaptation toward the user's chosen/tweaked optics
        const blendedFocal = nearestFocal(existing.preferred_focal_length * 0.45 + focal * 0.55);
        const blendedAperture = Number((existing.preferred_aperture * 0.45 + aperture * 0.55).toFixed(1));
        db.prepare(`
          UPDATE lens_learned_profiles
          SET preferred_mode = ?,
              preferred_focal_length = ?,
              preferred_aperture = ?,
              preferred_framing_rule = ?,
              dof_preferred = ?,
              interaction_count = interaction_count + 1,
              acceptance_count = acceptance_count + ?,
              updated_at = ?
          WHERE session_id = ? AND scene_type = ?
        `).run(
          chosenMode,
          blendedFocal,
          blendedAperture,
          framing,
          params.depthOfField ? 1 : 0,
          params.accepted ? 1 : 0,
          now,
          cleanSession,
          cleanSceneType
        );
      }

      emitInfraEvent('lens_learning_updated', {
        sessionId: cleanSession,
        sceneType: cleanSceneType,
        chosenMode,
        focal,
        aperture,
      });
      writeAuditLog(cleanSession, 'studio_user', 'lens.feedback', cleanSceneType, 'success', `${chosenMode} ${focal}mm f/${aperture}`);
      return { ok: true as const, ...getLearnedLensProfiles(cleanSession) };
    },
  });

  if (!gwRes.ok) {
    return { ok: false as const, status: gwRes.status, code: gwRes.code, error: gwRes.error };
  }
  return gwRes.data;
}

export async function analyzeSceneForSmartLens(params: {
  sessionId: string;
  language: 'en' | 'fa';
  userGoalHint?: string;
  sceneContext: Record<string, any>;
  imageBase64?: string;
  imageMimeType?: string;
}) {
  const cleanSession = sanitizeSessionId(params.sessionId);
  const ai = getGeminiClient();
  if (!ai) {
    return {
      ok: false as const,
      status: 503,
      code: 'ai_unconfigured',
      error:
        params.language === 'fa'
          ? 'کلید سرویس هوش مصنوعی (GEMINI_API_KEY) پیکربندی نشده است.'
          : 'AI service key (GEMINI_API_KEY) is not configured on the server.',
    };
  }

  const gwRes = await executeThroughGateway({
    agentId: 'agent-studio-director',
    requestedBy: `lens:${cleanSession}`,
    operationType: 'execute',
    tier: 'tier1_read',
    toolOrResource: 'lens:analyze_scene',
    databaseTarget: 'ai_workflows',
    tableTarget: 'lens_learned_profiles',
    payload: {
      language: params.language,
      hasImage: Boolean(params.imageBase64),
      sceneName: params.sceneContext?.sceneName || 'Scene',
    },
    executor: async () => {
      const memory = getLearnedLensProfiles(cleanSession);
      const totalPrior = memory.profiles.reduce((acc, p) => acc + p.interactionCount, 0);

      const parts: any[] = [];
      if (params.imageBase64 && params.imageMimeType) {
        const cleanMime = ['image/png', 'image/jpeg', 'image/webp'].includes(params.imageMimeType)
          ? params.imageMimeType
          : 'image/jpeg';
        parts.push({
          inlineData: {
            mimeType: cleanMime,
            data: params.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''),
          },
        });
      }

      parts.push({
        text: JSON.stringify({
          language: params.language,
          userGoalHint: params.userGoalHint || '',
          liveSceneState: params.sceneContext,
          learnedUserPreferences: memory.profiles,
          recentUserAdjustments: memory.recentInteractions.slice(0, 6),
        }),
      });

      const systemInstruction = `You are Kinetix Smart Lens AI — an intelligent, context-aware optical and cinematography assistant.
Analyze the scene deeply (visual image if supplied AND/OR the live scene layers, character positions/rigs, lighting mood, camera, and shots).
Go beyond simple object detection: explain WHAT is happening in the scene, the photographic/cinematic story goal, spatial depth, and WHY each optical setting fits that exact moment.

STRICT REQUIREMENTS:
1. Language: Write ALL descriptive strings (environment, lightingCondition, compositionSummary, sceneStoryIntent, userGoalHypothesis, mode titles/reasons, optical reasons, perspectiveNote, camera setting reasons, predictive suggestions, learningApplied.summary) in ${
        params.language === 'fa' ? 'natural, concise Persian (Farsi)' : 'clear, concise English'
      }.
2. Keep modeId strictly one of: ${VALID_MODES.join(', ')}.
3. Keep focalLength strictly one of: 18, 24, 35, 50, 85, 135.
4. Keep framingRule strictly one of: ${VALID_FRAMING.join(', ')}.
5. Adaptive UI: In adaptiveUiConfig.essentialControls, include ONLY the 3 to 5 controls genuinely necessary for THIS scene (choose IDs from: "focalLength", "aperture", "depthOfField", "framingRule", "focusTarget", "shutterSpeed", "iso", "exposureBias", "perspectiveCorrection"). Put irrelevant ones in hiddenControls so the interface stays uncluttered.
6. Predictive Assistance: Provide 3 proactive, non-generic predictiveSuggestions tailored to THIS exact scene with actionable actionPatch deltas (e.g. shifting cameraPanX/cameraPanY, changing focalLength, adjusting aperture or perspectiveCorrection).
7. Continuous Learning: If learnedUserPreferences or recentUserAdjustments exist, weave them gracefully into your choices and explain clearly in learningApplied.summary; otherwise set personalized: false.
8. For detectedSubjects, map layerId to the matching layer ID from liveSceneState.layers when applicable.`;

      try {
        const res = await withTimeout(
          ai.models.generateContent({
            model: MODEL,
            contents: { parts },
            config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                sceneUnderstanding: {
                  type: Type.OBJECT,
                  properties: {
                    sceneType: { type: Type.STRING },
                    environment: { type: Type.STRING },
                    lightingCondition: { type: Type.STRING },
                    compositionSummary: { type: Type.STRING },
                    sceneStoryIntent: { type: Type.STRING },
                    userGoalHypothesis: { type: Type.STRING },
                    confidence: { type: Type.NUMBER },
                    detectedSubjects: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          role: { type: Type.STRING },
                          prominence: { type: Type.STRING },
                          distancePlane: { type: Type.STRING },
                          actionOrState: { type: Type.STRING },
                          layerId: { type: Type.STRING },
                        },
                        required: ['name', 'role', 'prominence', 'distancePlane', 'actionOrState'],
                      },
                    },
                  },
                  required: [
                    'sceneType',
                    'environment',
                    'lightingCondition',
                    'compositionSummary',
                    'sceneStoryIntent',
                    'userGoalHypothesis',
                    'confidence',
                    'detectedSubjects',
                  ],
                },
                recommendedMode: {
                  type: Type.OBJECT,
                  properties: {
                    modeId: { type: Type.STRING },
                    title: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    secondaryModes: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          modeId: { type: Type.STRING },
                          title: { type: Type.STRING },
                          whyRelevant: { type: Type.STRING },
                        },
                        required: ['modeId', 'title', 'whyRelevant'],
                      },
                    },
                  },
                  required: ['modeId', 'title', 'reason', 'secondaryModes'],
                },
                opticalRecommendations: {
                  type: Type.OBJECT,
                  properties: {
                    focalLength: { type: Type.INTEGER },
                    focalReason: { type: Type.STRING },
                    aperture: { type: Type.NUMBER },
                    apertureReason: { type: Type.STRING },
                    depthOfField: { type: Type.BOOLEAN },
                    dofReason: { type: Type.STRING },
                    framingRule: { type: Type.STRING },
                    framingReason: { type: Type.STRING },
                    focusTargetName: { type: Type.STRING },
                    focusTargetLayerId: { type: Type.STRING },
                    perspectiveNote: { type: Type.STRING },
                    cameraSettings: {
                      type: Type.OBJECT,
                      properties: {
                        shutterSpeed: { type: Type.STRING },
                        shutterReason: { type: Type.STRING },
                        iso: { type: Type.INTEGER },
                        isoReason: { type: Type.STRING },
                        exposureBias: { type: Type.NUMBER },
                        whiteBalanceK: { type: Type.INTEGER },
                        perspectiveCorrection: { type: Type.NUMBER },
                      },
                      required: [
                        'shutterSpeed',
                        'shutterReason',
                        'iso',
                        'isoReason',
                        'exposureBias',
                        'whiteBalanceK',
                        'perspectiveCorrection',
                      ],
                    },
                  },
                  required: [
                    'focalLength',
                    'focalReason',
                    'aperture',
                    'apertureReason',
                    'depthOfField',
                    'dofReason',
                    'framingRule',
                    'framingReason',
                    'focusTargetName',
                    'perspectiveNote',
                    'cameraSettings',
                  ],
                },
                adaptiveUiConfig: {
                  type: Type.OBJECT,
                  properties: {
                    essentialControls: { type: Type.ARRAY, items: { type: Type.STRING } },
                    hiddenControls: { type: Type.ARRAY, items: { type: Type.STRING } },
                    suggestedOverlay: { type: Type.STRING },
                    surfacePriorityNote: { type: Type.STRING },
                  },
                  required: ['essentialControls', 'hiddenControls', 'suggestedOverlay', 'surfacePriorityNote'],
                },
                predictiveSuggestions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      category: { type: Type.STRING },
                      title: { type: Type.STRING },
                      rationale: { type: Type.STRING },
                      impactLabel: { type: Type.STRING },
                      actionPatch: {
                        type: Type.OBJECT,
                        properties: {
                          focalLength: { type: Type.INTEGER },
                          aperture: { type: Type.NUMBER },
                          depthOfField: { type: Type.BOOLEAN },
                          mode: { type: Type.STRING },
                          framingRule: { type: Type.STRING },
                          cameraPanX: { type: Type.NUMBER },
                          cameraPanY: { type: Type.NUMBER },
                          cameraZoom: { type: Type.NUMBER },
                          cameraRoll: { type: Type.NUMBER },
                          exposureBias: { type: Type.NUMBER },
                          perspectiveCorrection: { type: Type.NUMBER },
                        },
                      },
                    },
                    required: ['id', 'category', 'title', 'rationale', 'impactLabel', 'actionPatch'],
                  },
                },
                learningApplied: {
                  type: Type.OBJECT,
                  properties: {
                    personalized: { type: Type.BOOLEAN },
                    summary: { type: Type.STRING },
                  },
                  required: ['personalized', 'summary'],
                },
              },
              required: [
                'sceneUnderstanding',
                'recommendedMode',
                'opticalRecommendations',
                'adaptiveUiConfig',
                'predictiveSuggestions',
                'learningApplied',
              ],
            },
          },
        }), AI_TIMEOUT_MS, 'Smart Lens analysis');

        const parsed = JSON.parse((res.text ?? '{}').trim());
        const recModeId = VALID_MODES.includes(parsed.recommendedMode?.modeId)
          ? parsed.recommendedMode.modeId
          : 'portrait';
        const framingRule = VALID_FRAMING.includes(parsed.opticalRecommendations?.framingRule)
          ? parsed.opticalRecommendations.framingRule
          : 'rule-of-thirds';
        const suggestedOverlay = VALID_FRAMING.includes(parsed.adaptiveUiConfig?.suggestedOverlay)
          ? parsed.adaptiveUiConfig.suggestedOverlay
          : framingRule;

        const analysis = {
          analysisId: crypto.randomUUID(),
          sceneUnderstanding: {
            sceneType: String(parsed.sceneUnderstanding?.sceneType || 'Portrait'),
            environment: String(parsed.sceneUnderstanding?.environment || ''),
            lightingCondition: String(parsed.sceneUnderstanding?.lightingCondition || ''),
            compositionSummary: String(parsed.sceneUnderstanding?.compositionSummary || ''),
            sceneStoryIntent: String(parsed.sceneUnderstanding?.sceneStoryIntent || ''),
            userGoalHypothesis: String(parsed.sceneUnderstanding?.userGoalHypothesis || ''),
            confidence: Number(clamp(Number(parsed.sceneUnderstanding?.confidence) || 0.85, 0.1, 1).toFixed(2)),
            detectedSubjects: Array.isArray(parsed.sceneUnderstanding?.detectedSubjects)
              ? parsed.sceneUnderstanding.detectedSubjects.slice(0, 8)
              : [],
          },
          recommendedMode: {
            modeId: recModeId,
            title: String(parsed.recommendedMode?.title || recModeId),
            reason: String(parsed.recommendedMode?.reason || ''),
            secondaryModes: Array.isArray(parsed.recommendedMode?.secondaryModes)
              ? parsed.recommendedMode.secondaryModes
                  .filter((m: any) => VALID_MODES.includes(m?.modeId) && m.modeId !== recModeId)
                  .slice(0, 3)
              : [],
          },
          opticalRecommendations: {
            focalLength: nearestFocal(parsed.opticalRecommendations?.focalLength),
            focalReason: String(parsed.opticalRecommendations?.focalReason || ''),
            aperture: Number(clamp(Number(parsed.opticalRecommendations?.aperture) || 2.8, 1.2, 16).toFixed(1)),
            apertureReason: String(parsed.opticalRecommendations?.apertureReason || ''),
            depthOfField: Boolean(parsed.opticalRecommendations?.depthOfField ?? true),
            dofReason: String(parsed.opticalRecommendations?.dofReason || ''),
            framingRule,
            framingReason: String(parsed.opticalRecommendations?.framingReason || ''),
            focusTargetName: String(parsed.opticalRecommendations?.focusTargetName || ''),
            focusTargetLayerId: parsed.opticalRecommendations?.focusTargetLayerId || null,
            perspectiveNote: String(parsed.opticalRecommendations?.perspectiveNote || ''),
            cameraSettings: {
              shutterSpeed: String(parsed.opticalRecommendations?.cameraSettings?.shutterSpeed || '1/125s'),
              shutterReason: String(parsed.opticalRecommendations?.cameraSettings?.shutterReason || ''),
              iso: Math.round(clamp(Number(parsed.opticalRecommendations?.cameraSettings?.iso) || 200, 50, 12800)),
              isoReason: String(parsed.opticalRecommendations?.cameraSettings?.isoReason || ''),
              exposureBias: Number(clamp(Number(parsed.opticalRecommendations?.cameraSettings?.exposureBias) || 0, -2, 2).toFixed(1)),
              whiteBalanceK: Math.round(clamp(Number(parsed.opticalRecommendations?.cameraSettings?.whiteBalanceK) || 5200, 2400, 9000)),
              perspectiveCorrection: Number(clamp(Number(parsed.opticalRecommendations?.cameraSettings?.perspectiveCorrection) || 0, -25, 25).toFixed(1)),
            },
          },
          adaptiveUiConfig: {
            essentialControls: Array.isArray(parsed.adaptiveUiConfig?.essentialControls)
              ? parsed.adaptiveUiConfig.essentialControls.slice(0, 6)
              : ['focalLength', 'aperture', 'depthOfField', 'framingRule'],
            hiddenControls: Array.isArray(parsed.adaptiveUiConfig?.hiddenControls)
              ? parsed.adaptiveUiConfig.hiddenControls
              : [],
            suggestedOverlay,
            surfacePriorityNote: String(parsed.adaptiveUiConfig?.surfacePriorityNote || ''),
          },
          predictiveSuggestions: Array.isArray(parsed.predictiveSuggestions)
            ? parsed.predictiveSuggestions.slice(0, 4).map((s: any, idx: number) => ({
                id: String(s?.id || `pred-${idx + 1}`),
                category: ['angle', 'composition', 'lens', 'lighting'].includes(s?.category) ? s.category : 'lens',
                title: String(s?.title || ''),
                rationale: String(s?.rationale || ''),
                impactLabel: String(s?.impactLabel || ''),
                actionPatch: {
                  ...(s?.actionPatch?.focalLength ? { focalLength: nearestFocal(s.actionPatch.focalLength) } : {}),
                  ...(typeof s?.actionPatch?.aperture === 'number'
                    ? { aperture: Number(clamp(s.actionPatch.aperture, 1.2, 16).toFixed(1)) }
                    : {}),
                  ...(typeof s?.actionPatch?.depthOfField === 'boolean'
                    ? { depthOfField: s.actionPatch.depthOfField }
                    : {}),
                  ...(VALID_MODES.includes(s?.actionPatch?.mode) ? { mode: s.actionPatch.mode } : {}),
                  ...(VALID_FRAMING.includes(s?.actionPatch?.framingRule)
                    ? { framingRule: s.actionPatch.framingRule }
                    : {}),
                  ...(typeof s?.actionPatch?.cameraPanX === 'number'
                    ? { cameraPanX: clamp(s.actionPatch.cameraPanX, -320, 320) }
                    : {}),
                  ...(typeof s?.actionPatch?.cameraPanY === 'number'
                    ? { cameraPanY: clamp(s.actionPatch.cameraPanY, -220, 220) }
                    : {}),
                  ...(typeof s?.actionPatch?.cameraZoom === 'number'
                    ? { cameraZoom: Number(clamp(s.actionPatch.cameraZoom, 0.5, 2.2).toFixed(2)) }
                    : {}),
                  ...(typeof s?.actionPatch?.cameraRoll === 'number'
                    ? { cameraRoll: Number(clamp(s.actionPatch.cameraRoll, -18, 18).toFixed(1)) }
                    : {}),
                  ...(typeof s?.actionPatch?.exposureBias === 'number'
                    ? { exposureBias: Number(clamp(s.actionPatch.exposureBias, -2, 2).toFixed(1)) }
                    : {}),
                  ...(typeof s?.actionPatch?.perspectiveCorrection === 'number'
                    ? { perspectiveCorrection: Number(clamp(s.actionPatch.perspectiveCorrection, -25, 25).toFixed(1)) }
                    : {}),
                },
              }))
            : [],
          learningApplied: {
            personalized: totalPrior > 0 && Boolean(parsed.learningApplied?.personalized),
            summary: String(parsed.learningApplied?.summary || ''),
            priorInteractions: totalPrior,
          },
        };

        emitInfraEvent('lens_scene_analyzed', {
          sessionId: cleanSession,
          sceneType: analysis.sceneUnderstanding.sceneType,
          mode: analysis.recommendedMode.modeId,
          focalLength: analysis.opticalRecommendations.focalLength,
        });
        writeAuditLog(
          cleanSession,
          'studio_user',
          'lens.analyze',
          analysis.sceneUnderstanding.sceneType,
          'success',
          `${analysis.recommendedMode.modeId} · ${analysis.opticalRecommendations.focalLength}mm f/${analysis.opticalRecommendations.aperture}`
        );

        return { ok: true as const, analysis, learned: memory };
      } catch (err: any) {
        return {
          ok: false as const,
          status: 502,
          code: 'ai_error',
          error: err?.message || 'Smart Lens scene analysis failed.',
        };
      }
    },
  });

  if (!gwRes.ok) {
    return { ok: false as const, status: gwRes.status, code: gwRes.code, error: gwRes.error };
  }
  return gwRes.data;
}
