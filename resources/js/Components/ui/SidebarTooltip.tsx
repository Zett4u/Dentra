import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SidebarTooltipProps {
    label: string;
    description?: string;
    badge?: string;
    active?: boolean;
    enabled: boolean;
    children: React.ReactNode;
    wrapperClassName?: string;
}

interface TooltipCoords {
    top: number;
    left: number;
}

/**
 * Lightweight, accessible portal-rendered tooltip for collapsed desktop sidebar rail
 * and sidebar toggle controls. Shows single-line navigation item label with a short delay.
 * Escapes overflow containers cleanly without ever causing horizontal page overflow.
 */
export const SidebarTooltip: React.FC<SidebarTooltipProps> = ({
    label,
    badge,
    enabled,
    children,
    wrapperClassName = 'block w-full',
}) => {
    const tooltipId = useId();
    const triggerRef = useRef<HTMLDivElement | null>(null);
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState<TooltipCoords | null>(null);

    const updatePosition = useCallback(() => {
        const el = triggerRef.current;
        if (!el || typeof window === 'undefined') return;
        const rect = el.getBoundingClientRect();
        const estimatedHalfHeight = 14;
        const clampedTop = Math.min(
            Math.max(rect.top + rect.height / 2, estimatedHalfHeight + 8),
            window.innerHeight - estimatedHalfHeight - 8
        );
        setCoords({
            top: clampedTop,
            left: rect.right + 8,
        });
    }, []);

    const handleOpen = useCallback(() => {
        if (!enabled) return;
        updatePosition();
        setOpen(true);
    }, [enabled, updatePosition]);

    const handleClose = useCallback(() => {
        setOpen(false);
    }, []);

    useEffect(() => {
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!enabled && open) {
            setOpen(false);
        }
    }, [enabled, open]);

    useEffect(() => {
        if (!open) return;

        const onDismiss = () => handleClose();
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                handleClose();
            }
        };

        window.addEventListener('scroll', onDismiss, true);
        window.addEventListener('resize', onDismiss);
        window.addEventListener('keydown', onKeyDown);

        return () => {
            window.removeEventListener('scroll', onDismiss, true);
            window.removeEventListener('resize', onDismiss);
            window.removeEventListener('keydown', onKeyDown);
        };
    }, [open, handleClose]);

    const isVisible = enabled && open && coords !== null && typeof document !== 'undefined';

    return (
        <div
            ref={triggerRef}
            className={wrapperClassName}
            onMouseEnter={handleOpen}
            onMouseLeave={handleClose}
            onFocus={handleOpen}
            onBlur={handleClose}
            onClick={handleClose}
            aria-describedby={isVisible ? tooltipId : undefined}
        >
            {children}
            {isVisible &&
                createPortal(
                    <div
                        id={tooltipId}
                        role="tooltip"
                        data-testid="sidebar-tooltip"
                        style={{
                            position: 'fixed',
                            top: `${coords.top}px`,
                            left: `${coords.left}px`,
                            transform: 'translateY(-50%)',
                        }}
                        className="pointer-events-none z-[1250] inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white shadow-md ring-1 ring-white/10 animate-in fade-in-0 zoom-in-95 duration-100 whitespace-nowrap"
                    >
                        <span>{label}</span>
                        {badge && (
                            <span className="rounded bg-white/20 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-slate-200">
                                {badge}
                            </span>
                        )}
                    </div>,
                    document.body
                )}
        </div>
    );
};
