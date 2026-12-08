import crypto from 'node:crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { getServiceDb } from './dbManager.ts';
import { executeThroughGateway } from './aiGateway.ts';

export type ModalityKind = 'text' | 'image' | 'video' | 'audio' | 'motion' | 'structured';

export interface MultimodalPluginDescriptor {
  id: string;
  name: string;
  supportedModalities: ModalityKind[];
  providerType: 'gemini-cloud' | 'local-analyzer';
  available: boolean;
  description: string;
}

export interface MultimodalInputBundle {
  text?: string;
  imageBase64?: string;
  imageMimeType?: string;
  videoMetadata?: { width: number; height: number; fps: number; durationSec: number; frameCount: number };
  audioSamples?: number[];
  audioTranscriptHint?: string;
  motionKeyframes?: { frame: number; property: string; value: number; interpolation?: string }[];
  structuredData?: Record<string, unknown> | unknown[];
  reusableKey?: string;
}

export interface MultimodalPlugin {
  descriptor: MultimodalPluginDescriptor;
  analyze: (bundle: MultimodalInputBundle) => Promise<{
    modalityFindings: Record<string, unknown>;
    confidence: number;
    providerUsed: string;
  }>;
}

const pluginRegistry = new Map<string, MultimodalPlugin>();

export function registerMultimodalPlugin(plugin: MultimodalPlugin) {
  pluginRegistry.set(plugin.descriptor.id, plugin);
}

export function listMultimodalPlugins(): MultimodalPluginDescriptor[] {
  return [...pluginRegistry.values()].map((p) => ({
    ...p.descriptor,
    available:
      p.descriptor.id === 'plugin-gemini-multimodal'
        ? Boolean((process.env.GEMINI_API_KEY || '').trim())
        : true,
  }));
}

// Plugin 1: Deterministic Signal, Motion, Video-Spec & Structured Data Intelligence
registerMultimodalPlugin({
  descriptor: {
    id: 'plugin-local-multimodal',
    name: 'Local Motion, Audio, Video & Structured Intelligence',
    supportedModalities: ['motion', 'audio', 'video', 'structured', 'text'],
    providerType: 'local-analyzer',
    available: true,
    description: 'Zero-latency waveform, motion physics continuity, video spec, and structured schema analyzer.',
  },
  async analyze(bundle) {
    const findings: Record<string, unknown> = {};

    if (bundle.motionKeyframes && bundle.motionKeyframes.length > 0) {
      const kfs = [...bundle.motionKeyframes].sort((a, b) => a.frame - b.frame);
      const linearRatio = kfs.filter((k) => !k.interpolation || k.interpolation === 'linear').length / kfs.length;
      const maxDelta = kfs.reduce((m, k, idx) => (idx === 0 ? 0 : Math.max(m, Math.abs(k.value - kfs[idx - 1].value))), 0);
      findings.motion = {
        keyframeCount: kfs.length,
        frameSpan: (kfs[kfs.length - 1]?.frame ?? 0) - (kfs[0]?.frame ?? 0),
        linearRatio: Number(linearRatio.toFixed(2)),
        peakStepDelta: Number(maxDelta.toFixed(2)),
        naturalnessAssessment: linearRatio > 0.6 ? 'mechanical_linear_detected' : 'organic_eased_motion',
      };
    }

    if (bundle.audioSamples && bundle.audioSamples.length > 0) {
      const n = bundle.audioSamples.length;
      const rms = Math.sqrt(bundle.audioSamples.reduce((s, v) => s + v * v, 0) / n);
      const peak = Math.max(...bundle.audioSamples.map((v) => Math.abs(v)));
      findings.audio = {
        sampleCount: n,
        rmsEnergy: Number(rms.toFixed(3)),
        peakAmplitude: Number(peak.toFixed(3)),
        dynamicHeadroom: peak > 0.96 ? 'clipping_risk' : 'healthy',
        transcriptHintLength: (bundle.audioTranscriptHint || '').length,
      };
    }

    if (bundle.videoMetadata) {
      const vm = bundle.videoMetadata;
      const pixels = vm.width * vm.height;
      findings.video = {
        resolution: `${vm.width}x${vm.height}`,
        fps: vm.fps,
        durationSec: vm.durationSec,
        pixelThroughputPerSec: pixels * vm.fps,
        tier: pixels >= 3840 * 2160 ? '4K-UHD' : pixels >= 1920 * 1080 ? '1080p-FHD' : 'HD/SD',
      };
    }

    if (bundle.structuredData !== undefined) {
      const arr = Array.isArray(bundle.structuredData) ? bundle.structuredData : null;
      const keys = arr
        ? Object.keys((arr[0] as object) || {})
        : Object.keys((bundle.structuredData as object) || {});
      findings.structured = {
        shape: arr ? 'array' : 'object',
        recordCount: arr ? arr.length : 1,
        fields: keys.slice(0, 25),
      };
    }

    if (bundle.text && bundle.text.trim()) {
      const words = bundle.text.trim().split(/\s+/);
      findings.textLocalStats = {
        charCount: bundle.text.length,
        wordCount: words.length,
        hasPersian: /[\u0600-\u06FF]/.test(bundle.text),
      };
    }

    return {
      modalityFindings: findings,
      confidence: Object.keys(findings).length > 0 ? 0.94 : 0.4,
      providerUsed: 'local-deterministic-analyzer',
    };
  },
});

// Plugin 2: Real Server-Side Gemini Multimodal Intelligence (@google/genai)
registerMultimodalPlugin({
  descriptor: {
    id: 'plugin-gemini-multimodal',
    name: 'Gemini Multimodal Intelligence',
    supportedModalities: ['text', 'image', 'audio', 'video', 'motion', 'structured'],
    providerType: 'gemini-cloud',
    available: Boolean((process.env.GEMINI_API_KEY || '').trim()),
    description: 'Server-side Gemini multimodal fusion for text, visual assets, and cross-modal scene critique.',
  },
  async analyze(bundle) {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured in server environment; Gemini multimodal plugin skipped.');
    }
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const parts: any[] = [];
    if (bundle.imageBase64 && bundle.imageMimeType) {
      parts.push({
        inlineData: {
          mimeType: bundle.imageMimeType,
          data: bundle.imageBase64.replace(/^data:[^;]+;base64,/, ''),
        },
      });
    }
    parts.push({
      text: `Analyze this multimodal animation production bundle and extract structured insights.\nText: ${
        bundle.text || '(none)'
      }\nVideoMeta: ${JSON.stringify(bundle.videoMetadata || null)}\nMotionCount: ${
        bundle.motionKeyframes?.length || 0
      }\nStructuredKeys: ${JSON.stringify(
        bundle.structuredData ? Object.keys(Array.isArray(bundle.structuredData) ? bundle.structuredData[0] || {} : bundle.structuredData) : []
      )}`,
    });

    const res = await ai.models.generateContent({
      model: process.env.AI_MODEL || 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            detectedTone: { type: Type.STRING },
            recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidence: { type: Type.NUMBER },
          },
          required: ['summary', 'detectedTone', 'recommendations', 'confidence'],
        },
      },
    });
    const parsed = JSON.parse((res.text ?? '{}').trim());
    return {
      modalityFindings: { geminiSynthesis: parsed },
      confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.85))),
      providerUsed: process.env.AI_MODEL || 'gemini-4-hydrogen',
    };
  },
});

export function listMultimodalHistory(limit = 30) {
  const db = getServiceDb('ai_workflows');
  return db
    .prepare(
      `SELECT id, modalities_json as modalitiesJson, provider_id as providerId, input_summary as inputSummary,
       extracted_features_json as extractedFeaturesJson, cross_modal_links_json as crossModalLinksJson,
       validation_ok as validationOk, confidence, latency_ms as latencyMs, reusable_key as reusableKey,
       created_at as createdAt FROM multimodal_results ORDER BY created_at DESC LIMIT ?`
    )
    .all(Math.max(1, Math.min(100, limit)))
    .map((r: any) => ({
      id: r.id,
      modalities: JSON.parse(r.modalitiesJson || '[]'),
      providerId: r.providerId,
      inputSummary: r.inputSummary,
      extractedFeatures: JSON.parse(r.extractedFeaturesJson || '{}'),
      crossModalLinks: JSON.parse(r.crossModalLinksJson || '[]'),
      validationOk: Boolean(r.validationOk),
      confidence: r.confidence,
      latencyMs: r.latencyMs,
      reusableKey: r.reusableKey,
      createdAt: r.createdAt,
    }));
}

export async function runMultimodalPipeline(params: {
  bundle: MultimodalInputBundle;
  preferredPluginId?: string;
  agentId: string;
  requestedBy: string;
}) {
  return executeThroughGateway({
    agentId: params.agentId,
    requestedBy: params.requestedBy,
    operationType: 'execute',
    tier: 'tier1_read',
    toolOrResource: 'multimodal.analyze_pipeline',
    databaseTarget: 'ai_workflows',
    tableTarget: 'multimodal_results',
    payload: {
      hasText: Boolean(params.bundle.text),
      hasImage: Boolean(params.bundle.imageBase64),
      hasVideo: Boolean(params.bundle.videoMetadata),
      hasAudio: Boolean(params.bundle.audioSamples?.length),
      hasMotion: Boolean(params.bundle.motionKeyframes?.length),
      hasStructured: params.bundle.structuredData !== undefined,
      preferredPluginId: params.preferredPluginId,
    },
    executor: async () => {
      const t0 = Date.now();
      const db = getServiceDb('ai_workflows');

      // Check reusable cache first if key supplied
      if (params.bundle.reusableKey) {
        const cached = db
          .prepare('SELECT * FROM multimodal_results WHERE reusable_key = ? ORDER BY created_at DESC LIMIT 1')
          .get(params.bundle.reusableKey) as any;
        if (cached) {
          return {
            cacheHit: true,
            id: cached.id,
            modalities: JSON.parse(cached.modalities_json),
            providerId: cached.provider_id,
            extractedFeatures: JSON.parse(cached.extracted_features_json),
            crossModalLinks: JSON.parse(cached.cross_modal_links_json),
            confidence: cached.confidence,
            latencyMs: Date.now() - t0,
          };
        }
      }

      const activeModalities: ModalityKind[] = [];
      if (params.bundle.text) activeModalities.push('text');
      if (params.bundle.imageBase64) activeModalities.push('image');
      if (params.bundle.videoMetadata) activeModalities.push('video');
      if (params.bundle.audioSamples?.length) activeModalities.push('audio');
      if (params.bundle.motionKeyframes?.length) activeModalities.push('motion');
      if (params.bundle.structuredData !== undefined) activeModalities.push('structured');

      if (activeModalities.length === 0) {
        throw new Error('Provide at least one modality input (text, image, video, audio, motion, or structured data).');
      }

      // Parallel plugin stage execution
      const localPlugin = pluginRegistry.get('plugin-local-multimodal')!;
      const geminiPlugin = pluginRegistry.get('plugin-gemini-multimodal');
      const useGemini =
        params.preferredPluginId === 'plugin-gemini-multimodal' ||
        (geminiPlugin && Boolean((process.env.GEMINI_API_KEY || '').trim()));

      const tasks: Promise<{ modalityFindings: Record<string, unknown>; confidence: number; providerUsed: string }>[] = [
        localPlugin.analyze(params.bundle),
      ];
      let geminiSkippedReason: string | null = null;
      if (useGemini && geminiPlugin) {
        tasks.push(
          geminiPlugin.analyze(params.bundle).catch((err) => {
            geminiSkippedReason = String(err?.message || 'Gemini multimodal unavailable');
            return { modalityFindings: {}, confidence: 0, providerUsed: 'skipped' };
          })
        );
      }

      const outputs = await Promise.all(tasks);
      const mergedFeatures: Record<string, unknown> = {};
      let maxConf = 0;
      const providersUsed: string[] = [];
      for (const out of outputs) {
        Object.assign(mergedFeatures, out.modalityFindings);
        if (out.confidence > maxConf) maxConf = out.confidence;
        if (out.providerUsed !== 'skipped') providersUsed.push(out.providerUsed);
      }

      // Cross-modal semantic links
      const crossModalLinks: { from: ModalityKind; to: ModalityKind; relation: string }[] = [];
      if (activeModalities.includes('audio') && activeModalities.includes('motion')) {
        crossModalLinks.push({ from: 'audio', to: 'motion', relation: 'energy_to_velocity_sync' });
      }
      if (activeModalities.includes('motion') && activeModalities.includes('video')) {
        crossModalLinks.push({ from: 'motion', to: 'video', relation: 'keyframe_to_fps_cadence_match' });
      }
      if (activeModalities.includes('text') && activeModalities.includes('structured')) {
        crossModalLinks.push({ from: 'text', to: 'structured', relation: 'intent_to_schema_mapping' });
      }

      const id = crypto.randomUUID();
      const latencyMs = Date.now() - t0;
      const summary = `${activeModalities.join('+')} (${providersUsed.join(', ')})`;
      if (geminiSkippedReason) mergedFeatures.geminiNotice = geminiSkippedReason;

      db.prepare(`
        INSERT INTO multimodal_results (
          id, modalities_json, provider_id, input_summary, extracted_features_json,
          cross_modal_links_json, validation_ok, confidence, latency_ms, reusable_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
      `).run(
        id,
        JSON.stringify(activeModalities),
        providersUsed.join(' + '),
        summary,
        JSON.stringify(mergedFeatures),
        JSON.stringify(crossModalLinks),
        maxConf,
        latencyMs,
        params.bundle.reusableKey || null,
        new Date().toISOString()
      );

      return {
        cacheHit: false,
        id,
        modalities: activeModalities,
        providerId: providersUsed.join(' + '),
        extractedFeatures: mergedFeatures,
        crossModalLinks,
        confidence: maxConf,
        latencyMs,
      };
    },
  });
}
