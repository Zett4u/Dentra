import React from 'react';
import type { FoundationDentist } from '@/Components/Admin/types';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { Award, CalendarRange, CheckCircle, ShieldAlert, XCircle } from 'lucide-react';

export interface CredentialReviewCardProps {
    dentist: FoundationDentist;
    branchNameById: Map<number, string>;
    canVerifyDoctors: boolean;
    canManageSchedules: boolean;
    isReadOnly: boolean;
    onReviewCredentials: (d: FoundationDentist) => void;
    onVerify: (d: FoundationDentist) => void;
    onReject: (d: FoundationDentist) => void;
    onRevoke: (d: FoundationDentist) => void;
    onConfigureSchedule: (d: FoundationDentist) => void;
}

function resolveStandingTone(status: string): StatusTone {
    if (status === 'verified') return 'success';
    if (status === 'rejected') return 'danger';
    if (status === 'revoked') return 'neutral';
    return 'warning';
}

function resolveStandingLabel(status: string): string {
    if (status === 'verified') return 'Verified PRC';
    if (status === 'rejected') return 'Rejected';
    if (status === 'revoked') return 'Revoked';
    return 'Pending Review';
}

export const CredentialReviewCard: React.FC<CredentialReviewCardProps> = ({
    dentist,
    branchNameById,
    canVerifyDoctors,
    canManageSchedules,
    isReadOnly,
    onReviewCredentials,
    onVerify,
    onReject,
    onRevoke,
    onConfigureSchedule,
}) => {
    const primaryBranch = dentist.primary_branch_id
        ? branchNameById.get(dentist.primary_branch_id) ?? '—'
        : 'All Branches (Global)';

    const initials = dentist.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('');

    const actions: RowAction[] = [
        {
            key: 'working-hours',
            label: 'Configure Working Hours',
            icon: <CalendarRange className="h-3.5 w-3.5 text-slate-500" />,
            onSelect: () => onConfigureSchedule(dentist),
            disabled: !canManageSchedules,
        },
    ];

    if (canVerifyDoctors && !isReadOnly) {
        if (!dentist.is_verified) {
            actions.push({
                key: 'verify',
                label: 'Verify Credentials',
                icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
                onSelect: () => onVerify(dentist),
            });
            actions.push({
                key: 'reject',
                label: 'Reject Credentials',
                icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
                destructive: true,
                onSelect: () => onReject(dentist),
            });
        } else {
            actions.push({
                key: 'revoke',
                label: 'Revoke Standing',
                icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />,
                destructive: true,
                onSelect: () => onRevoke(dentist),
            });
        }
    }

    return (
        <article
            data-testid={`doctor-mobile-card-${dentist.id}`}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-md space-y-3.5"
        >
            {/* Header: Avatar + Doctor Name + PRC Badge */}
            <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800 border border-teal-200 font-bold text-sm tracking-tight select-none">
                        {initials || 'DR'}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-900 text-sm leading-snug truncate">
                                {`Dr. ${dentist.name.replace(/^(?:dr\.?\s*)+/i, '').trim()}`}
                            </span>
                            {dentist.is_verified && (
                                <i className="bi bi-patch-check-fill text-teal-600 text-sm" title="Verified Licensed Dentist" />
                            )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono truncate">{dentist.email}</div>
                    </div>
                </div>

                <StatusBadge
                    tone={resolveStandingTone(dentist.verification_status)}
                    dot
                    size="sm"
                >
                    {resolveStandingLabel(dentist.verification_status)}
                </StatusBadge>
            </div>

            {/* PRC License Banner */}
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-200/80 flex items-center justify-between gap-2">
                <div>
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        PRC Professional License
                    </span>
                    <span className="font-mono text-xs font-bold text-[#122a50]">
                        {dentist.license_number ? `PRC-${dentist.license_number}` : 'Pending PRC Submission'}
                    </span>
                </div>
                <div className="shrink-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white border border-slate-200 text-slate-700">
                        <Award className="h-3 w-3 text-teal-600" />
                        <span>{dentist.specialization || 'General'}</span>
                    </span>
                </div>
            </div>

            {/* Details Grid */}
            <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-slate-50/50 p-2.5 border border-slate-100">
                    <span className="block text-[10px] font-bold uppercase text-slate-400">Chair Assignment</span>
                    <span className="font-semibold text-slate-800 mt-0.5 block truncate">
                        {dentist.chair_assignment || 'General Chair'}
                    </span>
                </div>
                <div className="rounded-xl bg-slate-50/50 p-2.5 border border-slate-100">
                    <span className="block text-[10px] font-bold uppercase text-slate-400">Primary Branch</span>
                    <span className="font-semibold text-slate-800 mt-0.5 block truncate">
                        {primaryBranch}
                    </span>
                </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 pt-1">
                {!isReadOnly ? (
                    <button
                        type="button"
                        onClick={() => onReviewCredentials(dentist)}
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs transition cursor-pointer shadow-xs text-center"
                    >
                        Review Standing
                    </button>
                ) : (
                    <button
                        type="button"
                        onClick={() => onReviewCredentials(dentist)}
                        className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition cursor-pointer text-center"
                    >
                        View Credentials
                    </button>
                )}

                {actions.length > 0 && (
                    <RowActionMenu
                        actions={actions}
                        label={`Actions for Dr. ${dentist.name}`}
                        triggerClassName="min-h-[42px] min-w-[42px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    />
                )}
            </div>
        </article>
    );
};
