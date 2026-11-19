import { Link } from '@inertiajs/react';
import type { SubscriptionSummary } from '@/types/inertia';

export interface SubscriptionBadgeProps {
    subscription?: SubscriptionSummary | null;
    variant?: 'compact' | 'card';
    className?: string;
}

interface StatusStyle {
    label: string;
    pillClass: string;
    dotClass: string;
    barClass: string;
    needsAttention: boolean;
}

function resolveStatusStyle(status: string): StatusStyle {
    const normalized = (status ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');

    switch (normalized) {
        case 'active':
            return {
                label: 'Active',
                pillClass: 'border-emerald-200/80 bg-emerald-50 text-emerald-700',
                dotClass: 'bg-emerald-500',
                barClass: 'bg-[#0d9488]',
                needsAttention: false,
            };
        case 'trial':
            return {
                label: 'Trial',
                pillClass: 'border-teal-200/80 bg-teal-50 text-teal-700',
                dotClass: 'bg-teal-500',
                barClass: 'bg-teal-500',
                needsAttention: false,
            };
        case 'expiring':
            return {
                label: 'Expiring Soon',
                pillClass: 'border-amber-200/80 bg-amber-50 text-amber-800',
                dotClass: 'bg-amber-500',
                barClass: 'bg-amber-500',
                needsAttention: true,
            };
        case 'grace_period':
            return {
                label: 'Grace Period',
                pillClass: 'border-orange-200/80 bg-orange-50 text-orange-800',
                dotClass: 'bg-orange-500',
                barClass: 'bg-orange-500',
                needsAttention: true,
            };
        case 'past_due':
            return {
                label: 'Past Due',
                pillClass: 'border-rose-200/80 bg-rose-50 text-rose-700',
                dotClass: 'bg-rose-500',
                barClass: 'bg-rose-500',
                needsAttention: true,
            };
        case 'expired':
            return {
                label: 'Expired',
                pillClass: 'border-rose-200/80 bg-rose-50 text-rose-700',
                dotClass: 'bg-rose-500',
                barClass: 'bg-rose-500',
                needsAttention: true,
            };
        case 'suspended':
            return {
                label: 'Suspended',
                pillClass: 'border-red-200/80 bg-red-50 text-red-700',
                dotClass: 'bg-red-500',
                barClass: 'bg-red-500',
                needsAttention: true,
            };
        case 'cancelled':
            return {
                label: 'Cancelled',
                pillClass: 'border-slate-200/80 bg-slate-100 text-slate-700',
                dotClass: 'bg-slate-400',
                barClass: 'bg-slate-400',
                needsAttention: true,
            };
        default: {
            const label =
                normalized
                    .split('_')
                    .filter(Boolean)
                    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
                    .join(' ') || 'Status';
            return {
                label,
                pillClass: 'border-slate-200/80 bg-slate-100 text-slate-700',
                dotClass: 'bg-slate-400',
                barClass: 'bg-slate-500',
                needsAttention: false,
            };
        }
    }
}

function resolveRemainingLabel(subscription: SubscriptionSummary, statusLabel: string): string {
    if (subscription.days_remaining !== null && Number.isFinite(subscription.days_remaining)) {
        if (subscription.days_remaining === 1) {
            return '1 day left';
        }
        if (subscription.days_remaining >= 0) {
            return `${subscription.days_remaining} days left`;
        }
        return subscription.renewal_date_label
            ? `Ended ${subscription.renewal_date_label}`
            : statusLabel;
    }

    if (subscription.renewal_date_label) {
        return subscription.renewal_date_label;
    }

    return statusLabel;
}

function isSafeInternalRoute(route?: string | null): route is string {
    if (!route || typeof route !== 'string') {
        return false;
    }
    const trimmed = route.trim();
    return trimmed.startsWith('/app/') && !trimmed.startsWith('//');
}

export function SubscriptionBadge({
    subscription,
    variant = 'compact',
    className = '',
}: SubscriptionBadgeProps) {
    if (!subscription) {
        return null;
    }

    const statusStyle = resolveStatusStyle(subscription.status);
    const remainingLabel = resolveRemainingLabel(subscription, statusStyle.label);
    const hasSeatLimit =
        subscription.max_seats !== null &&
        Number.isFinite(subscription.max_seats) &&
        subscription.max_seats > 0;
    const seatLabel = hasSeatLimit
        ? `${subscription.used_seats} / ${subscription.max_seats} seats`
        : `${subscription.used_seats} ${subscription.used_seats === 1 ? 'seat' : 'seats'}`;
    const pendingSeats = Math.max(0, subscription.reserved_seats - subscription.used_seats);
    const canShowLink = subscription.can_renew && isSafeInternalRoute(subscription.upgrade_route);
    const actionLabel = statusStyle.needsAttention ? 'Renew' : 'Manage';

    if (variant === 'compact') {
        return (
            <div
                data-testid="subscription-indicator"
                data-variant="compact"
                className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-slate-200/80 bg-white/80 px-2.5 py-1.5 text-xs text-slate-700 shadow-xs backdrop-blur-sm ${className}`.trim()}
            >
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] whitespace-nowrap">
                    <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${statusStyle.dotClass}`}
                    />
                    {subscription.plan_label}
                </span>

                <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] leading-tight font-semibold whitespace-nowrap ${statusStyle.pillClass}`}
                >
                    {statusStyle.label}
                </span>

                {remainingLabel !== statusStyle.label && (
                    <span className="text-[11px] font-medium text-slate-600 tabular-nums whitespace-nowrap">
                        {remainingLabel}
                    </span>
                )}

                {hasSeatLimit && (
                    <span className="hidden xl:inline text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                        &middot; {seatLabel}
                    </span>
                )}

                {canShowLink && (
                    <Link
                        href={subscription.upgrade_route}
                        className="ml-auto inline-flex items-center font-semibold text-[#0d9488] transition-colors hover:text-[#0f766e] hover:underline whitespace-nowrap"
                    >
                        {actionLabel}
                    </Link>
                )}
            </div>
        );
    }

    const seatPercent =
        hasSeatLimit && subscription.max_seats
            ? Math.min(100, Math.max(0, Math.round((subscription.used_seats / subscription.max_seats) * 100)))
            : null;

    return (
        <div
            data-testid="subscription-indicator"
            data-variant="card"
            className={`dentra-glass-surface rounded-2xl p-3.5 sm:p-4 ${className}`.trim()}
        >
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                        Subscription
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-[#122a50] sm:text-base">
                            {subscription.plan_label}
                        </span>
                        <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${statusStyle.pillClass}`}
                        >
                            <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`}
                            />
                            {statusStyle.label}
                        </span>
                    </div>
                </div>

                {canShowLink && (
                    <Link
                        href={subscription.upgrade_route}
                        className="inline-flex min-h-[36px] items-center justify-center rounded-lg border border-slate-200/90 bg-white/90 px-3 py-1.5 text-xs font-semibold text-[#122a50] shadow-xs transition-colors hover:border-[#0d9488]/40 hover:bg-teal-50/50 hover:text-[#0f766e] whitespace-nowrap"
                    >
                        {actionLabel} Plan
                    </Link>
                )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs text-slate-600">
                <span className="font-medium text-slate-700 tabular-nums">{remainingLabel}</span>
                <span className="tabular-nums text-slate-600">
                    {seatLabel}
                    {pendingSeats > 0 ? ` (${pendingSeats} pending)` : ''}
                </span>
            </div>

            {seatPercent !== null && (
                <div
                    className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80"
                    role="progressbar"
                    aria-valuenow={seatPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Seat usage"
                >
                    <div
                        className={`h-full rounded-full transition-all ${
                            seatPercent >= 90 ? 'bg-amber-500' : statusStyle.barClass
                        }`}
                        style={{ width: `${seatPercent}%` }}
                    />
                </div>
            )}
        </div>
    );
}

export default SubscriptionBadge;
