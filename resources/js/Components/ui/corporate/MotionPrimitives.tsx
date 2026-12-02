import { ReactNode } from 'react';
import { motion, useReducedMotion } from 'motion/react';

export function useShouldDisableMotion(): boolean {
    const shouldReduceMotion = useReducedMotion();
    const hasObserver = typeof window !== 'undefined' && 'IntersectionObserver' in window;
    return !hasObserver || Boolean(shouldReduceMotion);
}

interface MotionRevealProps {
    children: ReactNode;
    className?: string;
    delay?: number;
    duration?: number;
    yOffset?: number;
}

export function MotionReveal({
    children,
    className = '',
    delay = 0,
    duration = 0.5,
    yOffset = 20,
}: MotionRevealProps) {
    const disableMotion = useShouldDisableMotion();

    if (disableMotion) {
        return <div className={className}>{children}</div>;
    }

    return (
        <motion.div
            initial={{ opacity: 0, y: yOffset }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{
                duration,
                delay,
                ease: [0.16, 1, 0.3, 1], // easeOutExpo
            }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

interface MotionStaggerProps {
    children: ReactNode;
    className?: string;
    staggerDelay?: number;
    delayChildren?: number;
}

export function MotionStagger({
    children,
    className = '',
    staggerDelay = 0.08,
    delayChildren = 0.1,
}: MotionStaggerProps) {
    const disableMotion = useShouldDisableMotion();

    if (disableMotion) {
        return <div className={className}>{children}</div>;
    }

    return (
        <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: '-50px' }}
            variants={{
                hidden: { opacity: 0 },
                visible: {
                    opacity: 1,
                    transition: {
                        staggerChildren: staggerDelay,
                        delayChildren,
                    },
                },
            }}
            className={className}
        >
            {children}
        </motion.div>
    );
}

export function MotionStaggerItem({
    children,
    className = '',
    yOffset = 16,
}: {
    children: ReactNode;
    className?: string;
    yOffset?: number;
}) {
    const disableMotion = useShouldDisableMotion();

    if (disableMotion) {
        return <div className={className}>{children}</div>;
    }

    return (
        <motion.div
            variants={{
                hidden: { opacity: 0, y: yOffset },
                visible: {
                    opacity: 1,
                    y: 0,
                    transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] },
                },
            }}
            className={className}
        >
            {children}
        </motion.div>
    );
}
