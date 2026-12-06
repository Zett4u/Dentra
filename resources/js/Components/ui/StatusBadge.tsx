import React from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'brand';
export type StatusBadgeSize = 'sm' | 'md';

const TONE_CLASSES: Record<StatusTone, string> = {
    success: 'bg-emerald-50 text-emerald-800 border-emerald-200/90',
    warning: 'bg-amber-50 text-amber-900 border-amber-200/90',
    danger: 'bg-rose-50 text-rose-800 border-rose-200/90',
    info: 'bg-sky-50 text-sky-800 border-sky-200/90',
    neutral: 'bg-slate-100 text-slate-700 border-slate-200/90',
    brand: 'bg-[#122a50]/[0.07] text-[#122a50] border-[#122a50]/20',
};

const DOT_CLASSES: Record<StatusTone, string> = {
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    danger: 'bg-rose-500',
    info: 'bg-sky-500',
    neutral: 'bg-slate-400',
    brand: 'bg-[#122a50]',
};

const SIZE_CLASSES: Record<StatusBadgeSize, string> = {
    sm: 'px-2 py-0.5 text-[11px] gap-1',
    md: 'px-2.5 py-1 text-xs gap-1.5',
};

const STATUS_TONE_MAP: Record<string, StatusTone> = {
    // Success states
    active: 'success',
    paid: 'success',
    completed: 'success',
    complete: 'success',
    confirmed: 'success',
    sent: 'success',
    delivered: 'success',
    verified: 'success',
    approved: 'success',
    resolved: 'success',
    available: 'success',
    open_chair: 'success',
    checked_in: 'success',
    in_chair: 'success',
    published: 'success',
    enrolled: 'success',
    healthy: 'success',
    online: 'success',
    synced: 'success',
    enabled: 'success',
    success: 'success',
    succeeded: 'success',

    // Warning states
    pending: 'warning',
    pending_confirmation: 'warning',
    awaiting_response: 'warning',
    needs_reschedule: 'warning',
    retrying: 'warning',
    failed_retryable: 'warning',
    uncertain: 'warning',
    waiting: 'warning',
    partial: 'warning',
    partially_paid: 'warning',
    scheduled: 'warning',
    upcoming: 'warning',
    due_soon: 'warning',
    in_progress: 'warning',
    processing: 'warning',
    queued: 'warning',
    calling: 'warning',
    invited: 'warning',
    trial: 'warning',
    trialing: 'warning',
    degraded: 'warning',
    paused: 'warning',
    unverified: 'warning',
    draft: 'warning',
    rescheduled: 'warning',
    grace_period: 'warning',

    // Danger states
    cancelled: 'danger',
    canceled: 'danger',
    void: 'danger',
    voided: 'danger',
    overdue: 'danger',
    failed: 'danger',
    failed_terminal: 'danger',
    confirmed_failed: 'danger',
    bounced: 'danger',
    complained: 'danger',
    rejected: 'danger',
    declined: 'danger',
    no_show: 'danger',
    expired: 'danger',
    suspended: 'danger',
    revoked: 'danger',
    disabled: 'danger',
    critical: 'danger',
    error: 'danger',
    unpaid: 'danger',
    delinquent: 'danger',
    blocked: 'danger',
    past_due: 'danger',

    // Info states
    new: 'info',
    open: 'info',
    in_review: 'info',
    follow_up: 'info',
    walk_in: 'info',
    appointed: 'info',
    booked: 'info',
    info: 'info',
    recall: 'info',
    scheduled_recall: 'info',

    // Brand / priority / role states
    vip: 'brand',
    priority: 'brand',
    senior: 'brand',
    pwd: 'brand',
    pregnant: 'brand',
    emergency: 'brand',
    enterprise: 'brand',
    pro: 'brand',
    owner: 'brand',
    admin: 'brand',
    dentist: 'brand',
    doctor: 'brand',
};

/** Resolve a canonical StatusTone from a backend status string (snake_case, kebab-case, or space-separated). */
export function resolveStatusTone(value: string | null | undefined, fallback: StatusTone = 'neutral'): StatusTone {
    if (!value) return fallback;
    const normalized = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
    return STATUS_TONE_MAP[normalized] ?? fallback;
}

/** Humanize snake_case or kebab-case backend statuses: pending_confirmation -> Pending confirmation */
export function humanizeStatus(value: string): string {
    const cleaned = value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

export interface StatusBadgeProps {
    tone?: StatusTone;
    /** Optional raw status key; auto-derives label (when children omitted) and tone (when tone omitted). */
    status?: string | null;
    size?: StatusBadgeSize;
    /** Renders a compact semantic indicator dot before the label. */
    dot?: boolean;
    /** Renders a live ping/pulsing animation on the indicator dot. */
    pulse?: boolean;
    /** Optional bootstrap-icons class (e.g. "bi-check-circle-fill"). */
    icon?: string;
    children?: React.ReactNode;
    className?: string;
    title?: string;
    'data-testid'?: string;
}

/**
 * Standardized status pill across all DENTRA V2 modules.
 * Sentence case, WCAG AA contrast, zero wrapping, centered-column friendly.
 */
export function StatusBadge({
    tone,
    status,
    size = 'md',
    dot = false,
    pulse = false,
    icon,
    children,
    className = '',
    title,
    ...rest
}: StatusBadgeProps) {
    const resolvedTone: StatusTone = tone ?? (status ? resolveStatusTone(status) : 'neutral');
    const content = children ?? (status ? humanizeStatus(status) : '');

    return (
        <span
            title={title}
            data-testid={rest['data-testid']}
            data-status-tone={resolvedTone}
            className={`inline-flex items-center justify-center whitespace-nowrap rounded-full border font-medium leading-none ${SIZE_CLASSES[size]} ${TONE_CLASSES[resolvedTone]} ${className}`}
        >
            {dot && (
                pulse ? (
                    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                        <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${DOT_CLASSES[resolvedTone]}`} />
                        <span className={`relative inline-flex rounded-full h-2 w-2 ${DOT_CLASSES[resolvedTone]}`} />
                    </span>
                ) : (
                    <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_CLASSES[resolvedTone]}`}
                        aria-hidden="true"
                    />
                )
            )}
            {icon && <i className={`bi ${icon} text-[11px] leading-none`} aria-hidden="true" />}
            <span>{content}</span>
        </span>
    );
}
