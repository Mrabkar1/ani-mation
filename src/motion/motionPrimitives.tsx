import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionSystem } from './MotionSystemContext';

interface PageStageTransitionProps {
  pageKey: string;
  children: React.ReactNode;
}

/**
 * GPU-composited (transform + opacity only) page transition wrapper.
 * Automatically honors global governance toggle, speed, intensity, and Reduced Motion.
 */
export const PageStageTransition: React.FC<PageStageTransitionProps> = ({
  pageKey,
  children,
}) => {
  const { config, effectiveReducedMotion, isCategoryActive, getEaseCurve, getDuration } =
    useMotionSystem();

  const animatePages = isCategoryActive('pageTransitions') && !effectiveReducedMotion;
  const shiftY = animatePages ? Math.round(6 * config.intensity) : 0;
  const duration = getDuration(0.2);
  const ease = getEaseCurve();

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={pageKey}
        initial={
          animatePages
            ? { opacity: 0, y: shiftY }
            : { opacity: effectiveReducedMotion ? 1 : 0.92 }
        }
        animate={{ opacity: 1, y: 0 }}
        exit={
          animatePages
            ? { opacity: 0, y: -Math.round(shiftY * 0.5) }
            : { opacity: effectiveReducedMotion ? 1 : 0.92 }
        }
        transition={{
          duration: effectiveReducedMotion ? 0.01 : duration,
          ease,
        }}
        className="flex-1 flex overflow-hidden min-w-0"
        style={{ willChange: animatePages ? 'transform, opacity' : undefined }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
};

interface MotionModalProps {
  children: React.ReactNode;
  className?: string;
}

export const MotionModalBackdrop: React.FC<MotionModalProps> = ({
  children,
  className = '',
}) => {
  const { effectiveReducedMotion, isCategoryActive, getDuration, getEaseCurve } =
    useMotionSystem();
  const active = isCategoryActive('modalsAndOverlays') && !effectiveReducedMotion;

  return (
    <motion.div
      initial={{ opacity: active ? 0 : 1 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: active ? 0 : 1 }}
      transition={{ duration: active ? getDuration(0.16) : 0.01, ease: getEaseCurve() }}
      className={className}
    >
      {children}
    </motion.div>
  );
};

export const MotionModalCard: React.FC<MotionModalProps> = ({
  children,
  className = '',
}) => {
  const { config, effectiveReducedMotion, isCategoryActive, getDuration, getEaseCurve } =
    useMotionSystem();
  const active = isCategoryActive('modalsAndOverlays') && !effectiveReducedMotion;
  const offset = active ? Math.round(8 * config.intensity) : 0;

  return (
    <motion.div
      initial={active ? { opacity: 0, scale: 0.985, y: offset } : { opacity: 1 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={active ? { opacity: 0, scale: 0.99, y: Math.round(offset * 0.5) } : { opacity: 1 }}
      transition={{ duration: active ? getDuration(0.22) : 0.01, ease: getEaseCurve() }}
      className={className}
      style={{ willChange: active ? 'transform, opacity' : undefined }}
    >
      {children}
    </motion.div>
  );
};
