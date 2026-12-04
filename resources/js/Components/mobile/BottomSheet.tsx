import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, m } from 'motion/react';
import type { PanInfo } from 'motion/react';
import { MOTION_EASINGS, MOTION_TIMINGS } from './MotionPrimitives';

export interface BottomSheetProps {
    isOpen: boolean;
    onClose: () => void;
    title?: React.ReactNode;
    subtitle?: React.ReactNode;
    icon?: React.ReactNode;
    showCloseButton?: boolean;
    dragToDismiss?: boolean;
    closeOnBackdropClick?: boolean;
    closeOnEscape?: boolean;
    footer?: React.ReactNode;
    zIndexClass?: string;
    maxHeightClass?: string;
    fullScreen?: boolean;
    className?: string;
    bodyClassName?: string;
    testId?: string;
    children: React.ReactNode;
}

type SheetStackEntry = { token: symbol; zIndex: number };
let openSheetCount = 0;
const openSheetStack: SheetStackEntry[] = [];

function parseZIndexValue(zIndexClass: string): number {
    const match = zIndexClass.match(/z-\[(\d+)\]/);
    return match ? Number(match[1]) : 1100;
}

function getTopSheetToken(): symbol | null {
    if (openSheetStack.length === 0) return null;
    let top = openSheetStack[0]!;
    for (let i = 1; i < openSheetStack.length; i++) {
        const entry = openSheetStack[i]!;
        if (entry.zIndex >= top.zIndex) {
            top = entry;
        }
    }
    return top.token;
}

/**
 * BottomSheet: Native-feeling swipe-to-dismiss mobile bottom sheet.
 * Features:
 * - motion/react AnimatePresence & GPU-accelerated spring slide-up
 * - Vertical drag / pointer dismissal with drag-handle pill
 * - Backdrop click & Escape key listener
 * - Focus save & restore on close
 * - Safe-area inset aware: env(safe-area-inset-bottom)
 * - Accessible: role="dialog", aria-modal="true", z-[1100]
 * - Keyboard-safe scrollable body with max-h-[90dvh]
 */
export const BottomSheet: React.FC<BottomSheetProps> = ({
    isOpen,
    onClose,
    title,
    subtitle,
    icon,
    showCloseButton = true,
    dragToDismiss = true,
    closeOnBackdropClick = true,
    closeOnEscape = true,
    footer,
    zIndexClass = 'z-[1100]',
    maxHeightClass = 'max-h-[90dvh]',
    fullScreen = false,
    className = '',
    bodyClassName = '',
    testId,
    children,
}) => {
    const generatedTitleId = useId();
    const sheetRef = useRef<HTMLDivElement | null>(null);
    const sheetTokenRef = useRef<symbol>(Symbol('BottomSheet'));
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    // Focus save and restore + Body scroll lock
    useEffect(() => {
        if (!isOpen || typeof document === 'undefined') return;

        const previousFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        openSheetCount += 1;
        const sheetToken = sheetTokenRef.current;
        openSheetStack.push({ token: sheetToken, zIndex: parseZIndexValue(zIndexClass) });
        const previousOverflow = document.body.style.overflow;

        if (openSheetCount === 1) {
            document.body.style.overflow = 'hidden';
        }

        const sheetEl = sheetRef.current;
        if (sheetEl && !sheetEl.contains(document.activeElement)) {
            try {
                sheetEl.focus({ preventScroll: true });
            } catch {
                // Ignore focus errors
            }
        }

        return () => {
            openSheetCount = Math.max(0, openSheetCount - 1);
            const idx = openSheetStack.findIndex((entry) => entry.token === sheetToken);
            if (idx !== -1) {
                openSheetStack.splice(idx, 1);
            }
            if (openSheetCount === 0) {
                document.body.style.overflow = previousOverflow;
            }
            if (previousFocused && previousFocused.isConnected) {
                try {
                    previousFocused.focus({ preventScroll: true });
                } catch {
                    // Ignore restoration errors
                }
            }
        };
    }, [isOpen, zIndexClass]);

    // Capture-phase Escape listener on window closes only the topmost BottomSheet before underlying modals/drawers see the event.
    useEffect(() => {
        if (!isOpen || !closeOnEscape) return;

        const sheetToken = sheetTokenRef.current;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && getTopSheetToken() === sheetToken) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                onCloseRef.current();
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen, closeOnEscape]);

    const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
        // Dismiss if dragged down > 60px OR downward flick velocity > 250 px/s
        if (info.offset.y > 60 || info.velocity.y > 250) {
            onCloseRef.current();
        }
    };

    const content = (
        <AnimatePresence>
            {isOpen && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={title ? generatedTitleId : undefined}
                    data-testid={testId}
                    onClick={(e) => e.stopPropagation()}
                    className={`fixed inset-0 !m-0 !p-0 ${zIndexClass} flex flex-col justify-end pointer-events-none`}
                >
                    {/* Backdrop */}
                    <m.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.2, ease: 'easeOut' }}
                        onClick={closeOnBackdropClick ? () => onCloseRef.current() : undefined}
                        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs pointer-events-auto"
                        aria-hidden="true"
                    />

                    {/* Sheet panel */}
                    <m.div
                        ref={sheetRef}
                        tabIndex={-1}
                        initial={{ y: '100%' }}
                        animate={{ y: 0 }}
                        exit={{ y: '100%' }}
                        transition={{
                            duration: MOTION_TIMINGS.sheetMs / 1000,
                            ease: MOTION_EASINGS.clinicalOut,
                        }}
                        drag={dragToDismiss && !fullScreen ? 'y' : false}
                        dragDirectionLock
                        dragConstraints={{ top: 0 }}
                        dragElastic={{ top: 0, bottom: 0.6 }}
                        onDragEnd={handleDragEnd}
                        className={[
                            `relative z-10 w-full ${fullScreen ? 'h-dvh max-h-dvh rounded-none border-t-0' : `${maxHeightClass} rounded-t-3xl border-t border-slate-200/90`} flex flex-col bg-white text-slate-900 shadow-2xl focus:outline-none pointer-events-auto`,
                            fullScreen
                                ? 'select-none sm:select-auto sm:max-w-lg sm:mx-auto'
                                : 'touch-pan-y select-none sm:select-auto sm:max-w-lg sm:mx-auto',
                            className,
                        ].join(' ')}
                    >
                        {/* Drag Handle Pill */}
                        {dragToDismiss && !fullScreen && (
                            <div className="flex justify-center pt-3 pb-2 cursor-grab active:cursor-grabbing touch-none select-none">
                                <div
                                    data-testid="bottom-sheet-drag-handle"
                                    className="h-1.5 w-12 rounded-full bg-slate-300 hover:bg-slate-400 active:bg-slate-500 transition-colors"
                                    aria-hidden="true"
                                />
                            </div>
                        )}

                        {/* Sheet Header */}
                        {(title !== undefined || showCloseButton) && (
                            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-3">
                                <div className="flex min-w-0 items-center gap-3">
                                    {icon && <div className="shrink-0">{icon}</div>}
                                    <div className="min-w-0">
                                        {title !== undefined && (
                                            <h3
                                                id={generatedTitleId}
                                                className="text-base font-bold text-[#122a50] leading-snug truncate"
                                            >
                                                {title}
                                            </h3>
                                        )}
                                        {subtitle && (
                                            <p className="mt-0.5 text-xs text-slate-500 truncate">{subtitle}</p>
                                        )}
                                    </div>
                                </div>
                                {showCloseButton && (
                                    <button
                                        type="button"
                                        onClick={() => onCloseRef.current()}
                                        aria-label="Close bottom sheet"
                                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] transition-colors cursor-pointer"
                                    >
                                        <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Scrollable Body */}
                        <div
                            className={[
                                'flex-1 overflow-y-auto px-5 py-4 overscroll-contain text-sm text-slate-800',
                                bodyClassName,
                            ].join(' ')}
                        >
                            {children}
                        </div>

                        {/* Safe Area Aware Footer */}
                        {footer && (
                            <div className="shrink-0 border-t border-slate-100 bg-white px-5 pt-3 pb-[calc(1.5rem+env(safe-area-inset-bottom,16px))]">
                                {footer}
                            </div>
                        )}
                        {!footer && (
                            <div
                                className="h-[calc(1.5rem+env(safe-area-inset-bottom,16px))] bg-white shrink-0"
                                aria-hidden="true"
                            />
                        )}
                    </m.div>
                </div>
            )}
        </AnimatePresence>
    );

    if (typeof document !== 'undefined') {
        return createPortal(content, document.body);
    }

    return content;
};
