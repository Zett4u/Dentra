import React from 'react';
import * as AlertDialog from '@radix-ui/react-alert-dialog';

export type ConfirmDialogTone = 'default' | 'warning' | 'destructive';

export interface ConfirmDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description: React.ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    busyLabel?: string;
    destructive?: boolean;
    tone?: ConfirmDialogTone;
    busy?: boolean;
    confirmDisabled?: boolean;
    onConfirm: () => void;
    /** Optional additional context block (e.g., affected record summary or reason input). */
    children?: React.ReactNode;
    testId?: string;
}

const TONE_META: Record<
    ConfirmDialogTone,
    { icon: string; badgeClass: string; buttonClass: string }
> = {
    default: {
        icon: 'bi-question-circle-fill',
        badgeClass: 'bg-[#122a50]/10 text-[#122a50]',
        buttonClass: 'bg-[#122a50] hover:bg-[#0e2238] focus-visible:ring-[#0d9488]',
    },
    warning: {
        icon: 'bi-exclamation-triangle-fill',
        badgeClass: 'bg-amber-100 text-amber-800',
        buttonClass: 'bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500',
    },
    destructive: {
        icon: 'bi-exclamation-octagon-fill',
        badgeClass: 'bg-rose-100 text-rose-700',
        buttonClass: 'bg-rose-700 hover:bg-rose-800 focus-visible:ring-rose-500',
    },
};

/**
 * Accessible confirmation dialog for destructive or irreversible actions
 * (Radix AlertDialog: focus trap, Escape key, ARIA roles, zero browser confirm()).
 */
export function ConfirmDialog({
    open,
    onOpenChange,
    title,
    description,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    busyLabel = 'Working…',
    destructive = false,
    tone,
    busy = false,
    confirmDisabled = false,
    onConfirm,
    children,
    testId,
}: ConfirmDialogProps) {
    const resolvedTone: ConfirmDialogTone = tone ?? (destructive ? 'destructive' : 'default');
    const meta = TONE_META[resolvedTone];

    const handleOpenChange = (nextOpen: boolean) => {
        if (busy && !nextOpen) return;
        onOpenChange(nextOpen);
    };

    return (
        <AlertDialog.Root open={open} onOpenChange={handleOpenChange}>
            <AlertDialog.Portal>
                <AlertDialog.Overlay className="fixed inset-0 z-[1300] bg-slate-900/50 backdrop-blur-[2px] print:hidden" />
                <AlertDialog.Content
                    data-testid={testId}
                    className="fixed left-1/2 top-1/2 z-[1310] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 shadow-xl focus:outline-none print:hidden"
                >
                    <div className="flex items-start gap-3.5">
                        <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${meta.badgeClass}`}
                            aria-hidden="true"
                        >
                            <i className={`bi ${meta.icon} text-lg`} />
                        </span>
                        <div className="min-w-0 flex-1">
                            <AlertDialog.Title className="text-base font-semibold leading-snug text-slate-900">
                                {title}
                            </AlertDialog.Title>
                            <AlertDialog.Description asChild>
                                <div className="mt-1.5 text-sm leading-relaxed text-slate-600">{description}</div>
                            </AlertDialog.Description>
                        </div>
                    </div>

                    {children && <div className="mt-4">{children}</div>}

                    <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                        <AlertDialog.Cancel asChild>
                            <button
                                type="button"
                                disabled={busy}
                                data-testid={testId ? `${testId}-cancel` : undefined}
                                className="min-h-[40px] cursor-pointer rounded-xl border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0d9488] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                {cancelLabel}
                            </button>
                        </AlertDialog.Cancel>
                        <button
                            type="button"
                            disabled={busy || confirmDisabled}
                            aria-busy={busy || undefined}
                            data-testid={testId ? `${testId}-confirm` : undefined}
                            onClick={onConfirm}
                            className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${meta.buttonClass}`}
                        >
                            {busy && (
                                <span
                                    className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-r-transparent motion-reduce:animate-none"
                                    aria-hidden="true"
                                />
                            )}
                            <span>{busy ? busyLabel : confirmLabel}</span>
                        </button>
                    </div>
                </AlertDialog.Content>
            </AlertDialog.Portal>
        </AlertDialog.Root>
    );
}
