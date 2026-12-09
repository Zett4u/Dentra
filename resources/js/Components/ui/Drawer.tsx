import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

export interface DrawerProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    subtitle?: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
    widthClass?: string;
}

const FOCUSABLE_SELECTOR =
    'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

let openDrawerCount = 0;
let previousDrawerBodyOverflow = '';

export const Drawer: React.FC<DrawerProps> = ({
    isOpen,
    onClose,
    title,
    subtitle,
    children,
    footer,
    widthClass = 'max-w-xl',
}) => {
    const titleId = useId();
    const panelRef = useRef<HTMLDivElement | null>(null);
    const closeButtonRef = useRef<HTMLButtonElement | null>(null);
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    useEffect(() => {
        if (!isOpen || typeof document === 'undefined') {
            return;
        }

        previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        openDrawerCount += 1;
        if (openDrawerCount === 1) {
            previousDrawerBodyOverflow = document.body.style.overflow === 'hidden' ? '' : document.body.style.overflow;
            document.body.style.overflow = 'hidden';
        }

        const focusTimer = window.setTimeout(() => {
            closeButtonRef.current?.focus();
        }, 0);

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                onCloseRef.current();
                return;
            }

            if (event.key === 'Tab' && panelRef.current) {
                const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
                if (focusables.length === 0) return;

                const first = focusables[0]!;
                const last = focusables[focusables.length - 1]!;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown);
            openDrawerCount = Math.max(0, openDrawerCount - 1);
            if (openDrawerCount === 0) {
                document.body.style.overflow = previousDrawerBodyOverflow;
            }
            if (previousFocusRef.current?.isConnected) {
                previousFocusRef.current.focus();
            }
        };
    }, [isOpen]);

    if (!isOpen) {
        return null;
    }

    return (
        <div
            className="fixed inset-0 z-[1100] overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
        >
            <div
                className="fixed inset-0 bg-slate-900/45 transition-opacity motion-reduce:transition-none"
                aria-hidden="true"
                onClick={onClose}
            />
            <div className="fixed inset-y-0 right-0 flex max-w-full pl-0 sm:pl-10">
                <div ref={panelRef} className={`w-screen ${widthClass} bg-white shadow-2xl flex flex-col`}>
                    <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 sm:px-6 py-4">
                        <div className="min-w-0 flex-1">
                            <h2 id={titleId} className="text-base sm:text-lg font-bold text-[#122a50] leading-snug break-words">
                                {title}
                            </h2>
                            {subtitle && (
                                <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-3">{subtitle}</p>
                            )}
                        </div>
                        <button
                            ref={closeButtonRef}
                            type="button"
                            onClick={onClose}
                            aria-label="Close drawer"
                            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                        >
                            <X className="h-5 w-5" />
                        </button>
                    </div>
                    <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] sm:py-5">{children}</div>
                    {footer && (
                        <div className="border-t border-slate-200 bg-slate-50 px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:py-4">
                            {footer}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

