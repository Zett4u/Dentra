import React from 'react';
import {
    AnimatePresence,
    LazyMotion,
    MotionConfig,
    m,
} from 'motion/react';

// Dynamic async loader for domAnimation to ensure motion is split cleanly into its own chunk
const loadFeatures = () => import('motion/react').then((res) => res.domAnimation);

/**
 * Standardized Stage 8 Clinical Motion Tokens
 * Adheres strictly to: 100–150ms tap, 180–240ms screen transition, 180–250ms tab indicator, 250–350ms sheet
 */
export const MOTION_TIMINGS = {
    tapMs: 120,
    screenTransitionMs: 200,
    tabIndicatorMs: 220,
    sheetMs: 280,
} as const;

export const MOTION_EASINGS = {
    clinicalOut: [0.16, 1, 0.3, 1],
    clinicalIn: [0.7, 0, 0.84, 0],
    clinicalInOut: [0.4, 0, 0.2, 1],
} as const;

export interface MotionProviderProps {
    children: React.ReactNode;
}

/**
 * MotionProvider: Configures LazyMotion with async domAnimation and user reduced-motion adherence.
 */
export const MotionProvider: React.FC<MotionProviderProps> = ({ children }) => {
    return (
        <LazyMotion features={loadFeatures}>
            <MotionConfig reducedMotion="user">
                {children}
            </MotionConfig>
        </LazyMotion>
    );
};

export interface PageTransitionProps {
    children: React.ReactNode;
    className?: string;
}

/**
 * PageTransition: GPU-only opacity/transform page transition (200ms ease-out).
 */
export const PageTransition: React.FC<PageTransitionProps> = ({ children, className = '' }) => {
    return (
        <m.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{
                duration: MOTION_TIMINGS.screenTransitionMs / 1000,
                ease: MOTION_EASINGS.clinicalOut,
            }}
            className={className}
        >
            {children}
        </m.div>
    );
};

export interface TapScaleProps {
    children: React.ReactNode;
    className?: string;
    scale?: number;
    onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
    disabled?: boolean;
}

/**
 * TapScale: Immediate tactile touch feedback (120ms tap scale).
 */
export const TapScale: React.FC<TapScaleProps> = ({
    children,
    className = '',
    scale = 0.96,
    onClick,
    disabled = false,
}) => {
    return (
        <m.div
            whileTap={disabled ? undefined : { scale }}
            transition={{ duration: MOTION_TIMINGS.tapMs / 1000, ease: 'easeOut' }}
            onClick={disabled ? undefined : onClick}
            className={className}
        >
            {children}
        </m.div>
    );
};

export interface ExpandablePanelProps {
    isOpen: boolean;
    children: React.ReactNode;
    className?: string;
}

/**
 * ExpandablePanel: Smooth collapsible panel for accordions & quick details.
 */
export const ExpandablePanel: React.FC<ExpandablePanelProps> = ({
    isOpen,
    children,
    className = '',
}) => {
    return (
        <AnimatePresence initial={false}>
            {isOpen && (
                <m.div
                    initial={{ opacity: 0, height: 0, overflow: 'hidden' }}
                    animate={{ opacity: 1, height: 'auto', overflow: 'hidden' }}
                    exit={{ opacity: 0, height: 0, overflow: 'hidden' }}
                    transition={{
                        duration: MOTION_TIMINGS.screenTransitionMs / 1000,
                        ease: MOTION_EASINGS.clinicalOut,
                    }}
                    className={className}
                >
                    {children}
                </m.div>
            )}
        </AnimatePresence>
    );
};

export { AnimatePresence, m };
