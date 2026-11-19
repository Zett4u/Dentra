import React, { useEffect, useId, useRef } from 'react';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl' | 'full';
export type ModalActionVariant = 'primary' | 'teal' | 'danger';

export interface ModalAction {
    label: string;
    onClick?: () => void;
    variant?: ModalActionVariant;
    disabled?: boolean;
    isLoading?: boolean;
    loadingLabel?: string;
    type?: 'button' | 'submit';
    form?: string;
    testId?: string;
}

export interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title?: React.ReactNode;
    subtitle?: React.ReactNode;
    icon?: React.ReactNode;
    ariaLabel?: string;
    ariaLabelledBy?: string;
    size?: ModalSize;
    maxWidthClass?: string;
    closeOnBackdropClick?: boolean;
    closeOnEscape?: boolean;
    showCloseButton?: boolean;
    footer?: React.ReactNode;
    primaryAction?: ModalAction;
    secondaryAction?: {
        label: string;
        onClick?: () => void;
        disabled?: boolean;
        testId?: string;
    };
    panelClassName?: string;
    bodyClassName?: string;
    testId?: string;
    children: React.ReactNode;
}

const sizeClasses: Record<ModalSize, string> = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    full: 'max-w-4xl',
};

const actionVariantClasses: Record<ModalActionVariant, string> = {
    primary: 'bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white',
    teal: 'bg-[#0d9488] hover:bg-[#0f766e] active:bg-[#115e59] text-white',
    danger: 'bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white',
};

let openModalCount = 0;

export const Modal: React.FC<ModalProps> = ({
    isOpen,
    onClose,
    title,
    subtitle,
    icon,
    ariaLabel,
    ariaLabelledBy,
    size = 'md',
    maxWidthClass,
    closeOnBackdropClick = true,
    closeOnEscape = true,
    showCloseButton = true,
    footer,
    primaryAction,
    secondaryAction,
    panelClassName = '',
    bodyClassName = '',
    testId,
    children,
}) => {
    const generatedTitleId = useId();
    const panelRef = useRef<HTMLDivElement | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;

    const computedLabelledBy = ariaLabelledBy ?? (title !== undefined && title !== null ? generatedTitleId : undefined);

    useEffect(() => {
        if (!isOpen || !closeOnEscape) {
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                event.stopPropagation();
                onCloseRef.current();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, closeOnEscape]);

    useEffect(() => {
        if (!isOpen || typeof document === 'undefined') {
            return;
        }

        const previousFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        openModalCount += 1;
        const previousOverflow = document.body.style.overflow;
        if (openModalCount === 1) {
            document.body.style.overflow = 'hidden';
        }

        const panelEl = panelRef.current;
        if (panelEl && !panelEl.contains(document.activeElement)) {
            try {
                panelEl.focus({ preventScroll: true });
            } catch {
                // Ignore focus issues in restricted environments
            }
        }

        return () => {
            openModalCount = Math.max(0, openModalCount - 1);
            if (openModalCount === 0) {
                document.body.style.overflow = previousOverflow;
            }
            if (previousFocused && previousFocused.isConnected) {
                try {
                    previousFocused.focus({ preventScroll: true });
                } catch {
                    // Ignore focus restoration issues
                }
            }
        };
    }, [isOpen]);

    if (!isOpen) {
        return null;
    }

    const widthClass = maxWidthClass || sizeClasses[size];
    const hasActionsFooter = Boolean(footer || primaryAction || secondaryAction);

    return (
        <div
            className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center overflow-y-auto p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby={computedLabelledBy}
            aria-label={!computedLabelledBy ? ariaLabel ?? 'Dialog' : undefined}
            data-testid={testId}
        >
            <div
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity motion-reduce:transition-none"
                aria-hidden="true"
                onClick={closeOnBackdropClick ? () => onCloseRef.current() : undefined}
            />
            <div
                ref={panelRef}
                tabIndex={-1}
                onClick={(e) => e.stopPropagation()}
                className={`relative z-10 w-full ${widthClass} max-h-[90dvh] flex flex-col my-0 sm:my-auto rounded-t-3xl sm:rounded-2xl border-t sm:border border-slate-200 bg-white text-slate-900 shadow-2xl focus:outline-none ${panelClassName}`}
            >
                {/* Mobile top handle pill */}
                <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden shrink-0" aria-hidden="true">
                    <div className="h-1.5 w-12 rounded-full bg-slate-300" />
                </div>

                {(title !== undefined || showCloseButton) && (
                    <div className="sticky top-0 z-10 bg-white shrink-0 flex items-start justify-between gap-3 border-b border-slate-100 px-5 sm:px-6 py-3.5 sm:py-4 rounded-t-3xl sm:rounded-t-2xl">
                        <div className="flex min-w-0 items-center gap-3">
                            {icon && <div className="shrink-0">{icon}</div>}
                            <div className="min-w-0">
                                {title !== undefined && (
                                    <h3 id={generatedTitleId} className="text-base font-bold text-[#122a50] leading-snug">
                                        {title}
                                    </h3>
                                )}
                                {subtitle && (
                                    <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
                                )}
                            </div>
                        </div>
                        {showCloseButton && (
                            <button
                                type="button"
                                onClick={onClose}
                                aria-label="Close"
                                className="inline-flex h-9 w-9 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] transition-colors cursor-pointer"
                            >
                                <span aria-hidden="true" className="text-base font-bold leading-none">
                                    &times;
                                </span>
                            </button>
                        )}
                    </div>
                )}

                <div className={`flex-1 overflow-y-auto px-5 sm:px-6 py-4 sm:py-5 overscroll-contain ${bodyClassName}`}>{children}</div>

                {hasActionsFooter && (
                    <div className="sticky bottom-0 z-10 shrink-0 flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/95 backdrop-blur-xs px-5 sm:px-6 py-3.5 sm:py-4 rounded-b-none sm:rounded-b-2xl pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-4">
                        {footer ?? (
                            <>
                                {secondaryAction && (
                                    <button
                                        type="button"
                                        onClick={secondaryAction.onClick ?? onClose}
                                        disabled={secondaryAction.disabled}
                                        data-testid={secondaryAction.testId}
                                        className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] disabled:opacity-50 transition-colors cursor-pointer min-h-[38px]"
                                    >
                                        {secondaryAction.label}
                                    </button>
                                )}
                                {primaryAction && (
                                    <button
                                        type={primaryAction.type ?? 'button'}
                                        form={primaryAction.form}
                                        onClick={primaryAction.onClick}
                                        disabled={primaryAction.disabled || primaryAction.isLoading}
                                        data-testid={primaryAction.testId}
                                        className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2 disabled:opacity-50 transition-colors cursor-pointer min-h-[38px] ${actionVariantClasses[primaryAction.variant ?? 'primary']}`}
                                    >
                                        {primaryAction.isLoading && (
                                            <span
                                                className="inline-block h-3.5 w-3.5 animate-spin motion-reduce:animate-none rounded-full border-2 border-current border-r-transparent"
                                                aria-hidden="true"
                                            />
                                        )}
                                        <span>
                                            {primaryAction.isLoading
                                                ? (primaryAction.loadingLabel ?? primaryAction.label)
                                                : primaryAction.label}
                                        </span>
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

export interface ConfirmModalProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void | Promise<void>;
    title: string;
    message: React.ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: 'danger' | 'warning' | 'teal' | 'primary';
    isLoading?: boolean;
    confirmTestId?: string;
    cancelTestId?: string;
    testId?: string;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    variant = 'danger',
    isLoading = false,
    confirmTestId,
    cancelTestId,
    testId,
}) => {
    const iconBadgeClass =
        variant === 'danger'
            ? 'bg-rose-50 text-rose-600 border-rose-200'
            : variant === 'warning'
              ? 'bg-amber-50 text-amber-700 border-amber-200'
              : variant === 'teal'
                ? 'bg-teal-50 text-[#0d9488] border-teal-200'
                : 'bg-slate-100 text-[#122a50] border-slate-200';

    const iconClass =
        variant === 'danger'
            ? 'bi-exclamation-triangle-fill'
            : variant === 'warning'
              ? 'bi-exclamation-circle-fill'
              : 'bi-question-circle-fill';

    const actionVariant: ModalActionVariant =
        variant === 'danger' ? 'danger' : variant === 'teal' ? 'teal' : 'primary';

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title={title}
            size="md"
            testId={testId}
            closeOnBackdropClick={!isLoading}
            closeOnEscape={!isLoading}
            icon={
                <div className={`flex h-9 w-9 items-center justify-center rounded-xl border ${iconBadgeClass}`}>
                    <i className={`bi ${iconClass} text-sm`} aria-hidden="true" />
                </div>
            }
            secondaryAction={{
                label: cancelLabel,
                onClick: onClose,
                disabled: isLoading,
                testId: cancelTestId,
            }}
            primaryAction={{
                label: confirmLabel,
                onClick: () => {
                    void onConfirm();
                },
                variant: actionVariant,
                isLoading,
                loadingLabel: 'Processing...',
                testId: confirmTestId,
            }}
        >
            <div className="text-sm text-slate-700 leading-relaxed">{message}</div>
        </Modal>
    );
};
