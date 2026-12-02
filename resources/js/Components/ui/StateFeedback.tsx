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
    info: 'border-blue-200 bg-blue-50 text-blue-950',
    notice: 'border-slate-200 bg-slate-50 text-slate-900',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-950',
    warning: 'border-amber-200 bg-amber-50 text-amber-950',
    danger: 'border-red-200 bg-red-50 text-red-950',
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
                    <p className="text-sm font-bold">{title}</p>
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
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600">
                <i className="bi bi-people text-xl" />
            </div>
            <h3 className="mt-4 text-base font-bold text-[#122a50]">{title}</h3>
            <p className="mt-1 max-w-md text-sm text-slate-500">{description}</p>
            {actionLabel && onAction && (
                <div className="mt-5">
                    <Button variant="primary" isPill onClick={onAction} disabled={actionDisabled}>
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
            className="rounded-xl border border-red-200 bg-red-50 p-6 text-red-950"
        >
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                    <div className="flex items-center gap-2">
                        <span className="inline-flex h-2.5 w-2.5 rounded-full bg-red-600" aria-hidden="true" />
                        <h3 className="text-base font-bold">{title}</h3>
                        {errorCode && (
                            <code className="rounded bg-red-100 px-2 py-0.5 text-xs font-mono text-red-800">
                                {errorCode}
                            </code>
                        )}
                    </div>
                    <p className="text-sm text-red-900">{message}</p>
                </div>
                {onRetry && (
                    <Button variant="outline" size="sm" isPill onClick={onRetry}>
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
            className="overflow-hidden rounded-xl border border-[#dfe6e8] bg-white p-5 shadow-xs"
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

export interface LoadingSkeletonCardProps {
    count?: number;
    label?: string;
}

export const LoadingSkeletonCard: React.FC<LoadingSkeletonCardProps> = ({
    count = 4,
    label = 'Loading metric cards...',
}) => {
    return (
        <div
            role="status"
            aria-busy="true"
            aria-label={label}
            className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4"
        >
            <span className="sr-only">{label}</span>
            {Array.from({ length: count }).map((_, i) => (
                <div
                    key={i}
                    className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200/80 shadow-xs animate-pulse motion-reduce:animate-none space-y-2.5"
                >
                    <div className="h-3 w-1/2 rounded bg-slate-200" />
                    <div className="h-6 w-3/4 rounded bg-slate-200" />
                    <div className="h-2.5 w-1/3 rounded bg-slate-100" />
                </div>
            ))}
        </div>
    );
};

export interface LoadingSkeletonTimelineProps {
    items?: number;
    label?: string;
}

export const LoadingSkeletonTimeline: React.FC<LoadingSkeletonTimelineProps> = ({
    items = 3,
    label = 'Loading timeline history...',
}) => {
    return (
        <div
            role="status"
            aria-busy="true"
            aria-label={label}
            className="space-y-4 rounded-2xl bg-white border border-slate-200/80 p-5 shadow-xs"
        >
            <span className="sr-only">{label}</span>
            {Array.from({ length: items }).map((_, i) => (
                <div key={i} className="flex gap-3 animate-pulse motion-reduce:animate-none">
                    <div className="h-8 w-8 rounded-full bg-slate-200 shrink-0" />
                    <div className="flex-1 space-y-2 py-1">
                        <div className="h-3.5 w-1/3 rounded bg-slate-200" />
                        <div className="h-2.5 w-2/3 rounded bg-slate-100" />
                    </div>
                </div>
            ))}
        </div>
    );
};
