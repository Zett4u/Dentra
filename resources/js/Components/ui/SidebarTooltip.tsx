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
 * Accessible portal-rendered tooltip for the collapsed desktop sidebar rail
 * and sidebar toggle controls. Escapes overflow-hidden/overflow-y-auto
 * containers cleanly without ever causing horizontal page overflow.
 */
export const SidebarTooltip: React.FC<SidebarTooltipProps> = ({
    label,
    description,
    badge,
    active = false,
    enabled,
    children,
    wrapperClassName = 'block w-full',
}) => {
    const tooltipId = useId();
    const triggerRef = useRef<HTMLDivElement | null>(null);
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState<TooltipCoords | null>(null);

    const updatePosition = useCallback(() => {
        const el = triggerRef.current;
        if (!el || typeof window === 'undefined') return;
        const rect = el.getBoundingClientRect();
        const estimatedHalfHeight = 20;
        const clampedTop = Math.min(
            Math.max(rect.top + rect.height / 2, estimatedHalfHeight + 8),
            window.innerHeight - estimatedHalfHeight - 8
        );
        setCoords({
            top: clampedTop,
            left: rect.right + 12,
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
        if (!enabled && open) {
            setOpen(false);
        }
    }, [enabled, open]);

    useEffect(() => {
        if (!open) return;

        const onDismiss = () => setOpen(false);
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setOpen(false);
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
    }, [open]);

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
                        className="pointer-events-none z-[1150] flex items-center gap-2 rounded-xl bg-[#122a50] px-3 py-2 text-white shadow-[0_12px_28px_-6px_rgba(15,23,42,0.45)] ring-1 ring-white/15 animate-fade-in"
                    >
                        {/* Left pointer caret */}
                        <span
                            aria-hidden="true"
                            className="absolute -left-1.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 rounded-[2px] bg-[#122a50] border-l border-b border-white/15"
                        />
                        <div className="relative flex flex-col min-w-0">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold tracking-tight whitespace-nowrap text-white">
                                    {label}
                                </span>
                                {active && (
                                    <span
                                        className="h-1.5 w-1.5 rounded-full bg-[#c5a059] shrink-0"
                                        aria-hidden="true"
                                    />
                                )}
                                {badge && (
                                    <span className="rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-200 whitespace-nowrap">
                                        {badge}
                                    </span>
                                )}
                            </div>
                            {description && (
                                <span className="text-[10.5px] font-medium text-slate-300/90 whitespace-nowrap leading-tight mt-0.5">
                                    {description}
                                </span>
                            )}
                        </div>
                    </div>,
                    document.body
                )}
        </div>
    );
};
