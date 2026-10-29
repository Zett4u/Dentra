import React from 'react';
import { Button } from './Button';

export type AlertTone = 'info' | 'warning' | 'danger' | 'success' | 'notice';

export interface AlertBannerProps {
    tone: AlertTone;
    title: string;
    children: React.ReactNode;
    action?: React.ReactNode;
    role?: 'status' | 'alert';
}

const toneStyles: Record<AlertTone, string> = {
    info: 'border-sky-300 bg-sky-50 text-sky-950',
    notice: 'border-teal-300 bg-teal-50 text-teal-950',
    success: 'border-emerald-300 bg-emerald-50 text-emerald-950',
    warning: 'border-amber-300 bg-amber-50 text-amber-950',
    danger: 'border-rose-300 bg-rose-50 text-rose-950',
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
    tone,
    title,
    children,
    action,
    role = tone === 'danger' || tone === 'warning' ? 'alert' : 'status',
}) => {
    return (
        <div
            role={role}
            className={`rounded-xl border px-4 py-3.5 shadow-2xs ${toneStyles[tone]}`}
        >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-0.5">
                    <p className="text-sm font-semibold">{title}</p>
                    <div className="text-xs sm:text-sm opacity-90">{children}</div>
                </div>
                {action && <div className="shrink-0">{action}</div>}
            </div>
        </div>
    );
};

export interface EmptyStateCardProps {
    title: string;
    description: string;
    actionLabel?: string;
    onAction?: () => void;
    actionDisabled?: boolean;
}

export const EmptyStateCard: React.FC<EmptyStateCardProps> = ({
    title,
    description,
    actionLabel,
    onAction,
    actionDisabled = false,
}) => {
    return (
        <div
            role="status"
            className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"
        >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-teal-50 text-teal-700">
                <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                </svg>
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">{title}</h3>
            <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
            {actionLabel && onAction && (
                <div className="mt-5">
                    <Button variant="primary" onClick={onAction} disabled={actionDisabled}>
                        {actionLabel}
                    </Button>
                </div>
            )}
        </div>
    );
};

export interface ErrorStateCardProps {
    title: string;
    message: string;
    errorCode?: string;
    onRetry?: () => void;
}

export const ErrorStateCard: React.FC<ErrorStateCardProps> = ({
    title,
    message,
    errorCode,
    onRetry,
}) => {
    return (
        <div
            role="alert"
            className="rounded-xl border border-rose-300 bg-rose-50/70 p-6 text-rose-950"
        >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-600" aria-hidden="true" />
                        <h3 className="text-base font-semibold">{title}</h3>
                        {errorCode && (
                            <code className="rounded bg-rose-100 px-2 py-0.5 text-xs font-mono text-rose-800">
                                {errorCode}
                            </code>
                        )}
                    </div>
                    <p className="text-sm text-rose-900">{message}</p>
                </div>
                {onRetry && (
                    <Button variant="outline" size="sm" onClick={onRetry}>
                        Retry Request
                    </Button>
                )}
            </div>
        </div>
    );
};

export interface LoadingSkeletonTableProps {
    rows?: number;
    label?: string;
}

export const LoadingSkeletonTable: React.FC<LoadingSkeletonTableProps> = ({
    rows = 4,
    label = 'Loading clinical workspace records...',
}) => {
    return (
        <div
            role="status"
            aria-busy="true"
            aria-label={label}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white p-5 shadow-2xs"
        >
            <span className="sr-only">{label}</span>
            <div className="space-y-3">
                {Array.from({ length: rows }).map((_, index) => (
                    <div
                        key={index}
                        className="grid grid-cols-4 gap-4 rounded-lg border border-slate-100 bg-slate-50/70 p-3 animate-pulse motion-reduce:animate-none"
                    >
                        <div className="h-4 rounded bg-slate-200" />
                        <div className="h-4 rounded bg-slate-200" />
                        <div className="h-4 rounded bg-slate-200" />
                        <div className="h-4 rounded bg-slate-200" />
                    </div>
                ))}
            </div>
        </div>
    );
};

