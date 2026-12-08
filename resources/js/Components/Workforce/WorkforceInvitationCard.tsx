import React from 'react';
import type { FoundationInvitation } from '@/Components/Admin/types';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { parseClinicRoleValue, resolveClinicRoleValue } from '@/lib/roleLabels';
import { Mail, Clock, Send, Ban } from 'lucide-react';

export interface WorkforceInvitationCardProps {
    invitation: FoundationInvitation;
    branchNameById: Map<number, string>;
    canManageInvitations?: boolean;
    isReadOnly: boolean;
    isBusy: boolean;
    onResend: (id: number) => void;
    onRevoke: (inv: FoundationInvitation) => void;
}

function resolveInvitationStatusTone(status: string): StatusTone {
    if (status === 'accepted') return 'success';
    if (status === 'pending') return 'warning';
    if (status === 'revoked' || status === 'expired') return 'danger';
    return 'neutral';
}

export const WorkforceInvitationCard: React.FC<WorkforceInvitationCardProps> = ({
    invitation,
    branchNameById,
    canManageInvitations = true,
    isReadOnly,
    isBusy,
    onResend,
    onRevoke,
}) => {
    const inviteeName =
        invitation.first_name || invitation.last_name
            ? `${invitation.first_name ?? ''} ${invitation.last_name ?? ''}`.trim()
            : invitation.email;

    const designatedRole = parseClinicRoleValue(
        resolveClinicRoleValue(invitation.role, invitation.staff_category)
    ).label;

    const assignedBranches = invitation.branch_ids.map((id) => branchNameById.get(id)).filter(Boolean);

    return (
        <article
            data-testid={`invitation-mobile-card-${invitation.id}`}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-md space-y-3.5"
        >
            {/* Header: Name + Email + Status */}
            <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 border border-blue-200 font-bold text-sm select-none">
                        <Mail className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                        <span className="font-bold text-slate-900 text-sm leading-snug block truncate">
                            {inviteeName}
                        </span>
                        <div className="text-xs text-slate-500 font-mono truncate">{invitation.email}</div>
                    </div>
                </div>

                <StatusBadge
                    tone={resolveInvitationStatusTone(invitation.status)}
                    dot
                    size="sm"
                >
                    {invitation.status.toUpperCase()}
                </StatusBadge>
            </div>

            {/* Role & Expiration Info */}
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-slate-500">Clinic Role</span>
                    <span className="font-semibold text-[#122a50]">
                        {designatedRole}
                    </span>
                </div>

                <div className="flex flex-col gap-1.5 pt-1.5 border-t border-slate-200/60">
                    <span className="text-[11px] font-bold uppercase text-slate-400">Branches</span>
                    <div className="flex flex-wrap gap-1.5 items-center">
                        {assignedBranches.length > 0 ? (
                            assignedBranches.map((name, i) => (
                                <span
                                    key={i}
                                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200"
                                >
                                    {name}
                                </span>
                            ))
                        ) : (
                            <span className="text-slate-400 italic text-[11px]">All Branches</span>
                        )}
                    </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 text-slate-500">
                    <span className="inline-flex items-center gap-1 text-[11px]">
                        <Clock className="h-3 w-3 text-slate-400" />
                        <span>Expiration:</span>
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-slate-700">
                        {invitation.expires_at ?? '7 days from issuance'}
                    </span>
                </div>
            </div>

            {/* Actions for Pending Invitations */}
            {canManageInvitations && invitation.status === 'pending' && !isReadOnly && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                        type="button"
                        onClick={() => onResend(invitation.id)}
                        disabled={isBusy}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition cursor-pointer shadow-2xs disabled:opacity-50"
                    >
                        <Send className="h-3.5 w-3.5 text-sky-600" />
                        <span>Resend</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => onRevoke(invitation)}
                        disabled={isBusy}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs transition cursor-pointer shadow-2xs disabled:opacity-50"
                    >
                        <Ban className="h-3.5 w-3.5 text-rose-600" />
                        <span>Revoke</span>
                    </button>
                </div>
            )}
        </article>
    );
};
