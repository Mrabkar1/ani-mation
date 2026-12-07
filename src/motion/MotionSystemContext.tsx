import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { MotionConfig } from 'motion/react';

export type MotionCategory =
  | 'pageTransitions'
  | 'microInteractions'
  | 'modalsAndOverlays'
  | 'canvasMotionBlur'
  | 'parallaxDepth'
  | 'aiComposer';

export type EasingPersonality = 'editorial' | 'snappy' | 'cinematic';
export type ReducedMotionMode = 'system' | 'always' | 'never';

export interface MotionSettingsConfig {
  enabled: boolean;
  speedMultiplier: number; // 0.5 .. 1.8
  intensity: number; // 0.25 .. 1.5
  personality: EasingPersonality;
  reducedMotionMode: ReducedMotionMode;
  motionBlurEnabled: boolean;
  parallaxEnabled: boolean;
  parallaxStrength: number; // 0 .. 1.5
  categories: Record<MotionCategory, boolean>;
}

export const DEFAULT_MOTION_CONFIG: MotionSettingsConfig = {
  enabled: true,
  speedMultiplier: 1.0,
  intensity: 1.0,
  personality: 'editorial',
  reducedMotionMode: 'system',
  motionBlurEnabled: true,
  parallaxEnabled: true,
  parallaxStrength: 0.75,
  categories: {
    pageTransitions: true,
    microInteractions: true,
    modalsAndOverlays: true,
    canvasMotionBlur: true,
    parallaxDepth: true,
    aiComposer: true,
  },
};

export const EASING_CUBIC_BEZIER: Record<
  EasingPersonality,
  [number, number, number, number]
> = {
  editorial: [0.22, 1, 0.36, 1],
  snappy: [0.16, 1, 0.3, 1],
  cinematic: [0.25, 0.85, 0.25, 1],
};

const STORAGE_KEY = 'kinetix.motionGovernance.v1';

function loadStoredConfig(): MotionSettingsConfig {
  if (typeof window === 'undefined') return DEFAULT_MOTION_CONFIG;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_MOTION_CONFIG;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_MOTION_CONFIG,
      ...parsed,
      speedMultiplier: Math.max(0.5, Math.min(1.8, Number(parsed?.speedMultiplier) || 1)),
      intensity: Math.max(0.25, Math.min(1.5, Number(parsed?.intensity) || 1)),
      parallaxStrength: Math.max(0, Math.min(1.5, Number(parsed?.parallaxStrength ?? 0.75))),
      categories: {
        ...DEFAULT_MOTION_CONFIG.categories,
        ...(parsed?.categories || {}),
      },
    };
  } catch {
    return DEFAULT_MOTION_CONFIG;
  }
}

export interface MotionTelemetrySnapshot {
  fps: number;
  avgFrameMs: number;
  droppedFrames: number;
  sampledFrames: number;
  status: 'optimal' | 'moderate' | 'degraded';
}

interface MotionContextValue {
  config: MotionSettingsConfig;
  systemPrefersReduced: boolean;
  effectiveReducedMotion: boolean;
  isMotionActive: boolean;
  isCategoryActive: (category: MotionCategory) => boolean;
  updateConfig: (patch: Partial<MotionSettingsConfig>) => void;
  toggleCategory: (category: MotionCategory, enabled?: boolean) => void;
  disableCategory: (category: MotionCategory) => void;
  resetToDefaults: () => void;
  getEaseCurve: () => [number, number, number, number];
  getDuration: (baseSeconds: number) => number;
}

const MotionSystemContext = createContext<MotionContextValue | null>(null);

export const StudioMotionProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [config, setConfig] = useState<MotionSettingsConfig>(loadStoredConfig);
  const [systemPrefersReduced, setSystemPrefersReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersReduced(e.matches);
    setSystemPrefersReduced(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    return undefined;
  }, []);

  const effectiveReducedMotion = useMemo(() => {
    if (!config.enabled) return true;
    if (config.reducedMotionMode === 'always') return true;
    if (config.reducedMotionMode === 'never') return false;
    return systemPrefersReduced;
  }, [config.enabled, config.reducedMotionMode, systemPrefersReduced]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota errors
    }
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.reducedMotion = effectiveReducedMotion
        ? 'always'
        : 'none';
    }
  }, [config, effectiveReducedMotion]);

  const updateConfig = useCallback((patch: Partial<MotionSettingsConfig>) => {
    setConfig((prev) => ({
      ...prev,
      ...patch,
      categories: patch.categories
        ? { ...prev.categories, ...patch.categories }
        : prev.categories,
    }));
  }, []);

  const toggleCategory = useCallback(
    (category: MotionCategory, enabled?: boolean) => {
      setConfig((prev) => ({
        ...prev,
        categories: {
          ...prev.categories,
          [category]:
            typeof enabled === 'boolean' ? enabled : !prev.categories[category],
        },
      }));
    },
    []
  );

  const disableCategory = useCallback((category: MotionCategory) => {
    setConfig((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [category]: false,
      },
    }));
  }, []);

  const resetToDefaults = useCallback(() => {
    setConfig(DEFAULT_MOTION_CONFIG);
  }, []);

  const isCategoryActive = useCallback(
    (category: MotionCategory) => {
      if (!config.enabled || effectiveReducedMotion) return false;
      if (category === 'canvasMotionBlur' && !config.motionBlurEnabled) return false;
      if (category === 'parallaxDepth' && !config.parallaxEnabled) return false;
      return Boolean(config.categories[category]);
    },
    [
      config.enabled,
      config.motionBlurEnabled,
      config.parallaxEnabled,
      config.categories,
      effectiveReducedMotion,
    ]
  );

  const getEaseCurve = useCallback(
    () => EASING_CUBIC_BEZIER[config.personality] || EASING_CUBIC_BEZIER.editorial,
    [config.personality]
  );

  const getDuration = useCallback(
    (baseSeconds: number) => {
      if (!config.enabled || effectiveReducedMotion) return 0.01;
      return Math.max(0.08, baseSeconds / Math.max(0.5, config.speedMultiplier));
    },
    [config.enabled, config.speedMultiplier, effectiveReducedMotion]
  );

  const value: MotionContextValue = {
    config,
    systemPrefersReduced,
    effectiveReducedMotion,
    isMotionActive: config.enabled && !effectiveReducedMotion,
    isCategoryActive,
    updateConfig,
    toggleCategory,
    disableCategory,
    resetToDefaults,
    getEaseCurve,
    getDuration,
  };

  return (
    <MotionSystemContext.Provider value={value}>
      <MotionConfig reducedMotion={effectiveReducedMotion ? 'always' : 'never'}>
        {children}
      </MotionConfig>
    </MotionSystemContext.Provider>
  );
};

export function useMotionSystem(): MotionContextValue {
  const ctx = useContext(MotionSystemContext);
  if (!ctx) {
    throw new Error('useMotionSystem must be used inside StudioMotionProvider');
  }
  return ctx;
}

/**
 * Lightweight live rAF telemetry hook. Samples frame timing only while mounted.
 */
export function useMotionTelemetry(active = true): MotionTelemetrySnapshot {
  const [snapshot, setSnapshot] = useState<MotionTelemetrySnapshot>({
    fps: 60,
    avgFrameMs: 16.6,
    droppedFrames: 0,
    sampledFrames: 0,
    status: 'optimal',
  });

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    let rafId = 0;
    let lastTime = performance.now();
    let windowStart = lastTime;
    let frameCount = 0;
    let totalMs = 0;
    let drops = 0;
    let cumulativeSampled = 0;

    const tick = (now: number) => {
      const dt = now - lastTime;
      lastTime = now;

      // Ignore tab-inactive huge pauses (> 250ms)
      if (dt > 0 && dt < 250) {
        frameCount++;
        cumulativeSampled++;
        totalMs += dt;
        if (dt > 24) drops++;
      }

      if (now - windowStart >= 750 && frameCount > 0) {
        const avgMs = totalMs / frameCount;
        const fps = Math.min(120, Math.round(1000 / Math.max(4, avgMs)));
        const status: MotionTelemetrySnapshot['status'] =
          fps >= 54 ? 'optimal' : fps >= 40 ? 'moderate' : 'degraded';

        setSnapshot({
          fps,
          avgFrameMs: Number(avgMs.toFixed(1)),
          droppedFrames: drops,
          sampledFrames: cumulativeSampled,
          status,
        });

        windowStart = now;
        frameCount = 0;
        totalMs = 0;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [active]);

  return snapshot;
}
