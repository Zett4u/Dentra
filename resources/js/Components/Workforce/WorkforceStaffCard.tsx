import React from 'react';
import { resolveDentistStandingBadge, type FoundationDentist, type FoundationMember } from '@/Components/Admin/types';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { formatRoleLabel, resolveClinicRoleValue, parseClinicRoleValue } from '@/lib/roleLabels';
import { CalendarRange, Award, ShieldAlert, XCircle, CheckCircle } from 'lucide-react';

export interface WorkforceStaffCardProps {
    member: FoundationMember;
    dentist?: FoundationDentist | null;
    branchNameById: Map<number, string>;
    currentUserId?: number | null;
    canManageTeam: boolean;
    canManageLifecycle?: boolean;
    canManageSchedules: boolean;
    canVerifyDoctors?: boolean;
    isDoctorVerified?: boolean;
    isReadOnly: boolean;
    isSubmitting?: boolean;
    isDoctor: boolean;
    onViewProfile: (m: FoundationMember) => void;
    onEditProfile: (m: FoundationMember) => void;
    onConfigureSchedule: (m: FoundationMember) => void;
    onDoctorCredentials?: (m: FoundationMember) => void;
    onVerifyDoctor?: () => void;
    onRejectDoctor?: () => void;
    onRevokeDoctor?: () => void;
    onSuspend: (m: FoundationMember) => void;
    onRestore: (m: FoundationMember) => void;
}

function resolveMemberStatusTone(status: string): StatusTone {
    if (status === 'active') return 'success';
    if (status === 'suspended') return 'warning';
    return 'danger';
}

export const WorkforceStaffCard: React.FC<WorkforceStaffCardProps> = ({
    member,
    dentist = null,
    branchNameById,
    currentUserId = null,
    canManageTeam,
    canManageLifecycle = canManageTeam,
    canManageSchedules,
    canVerifyDoctors = false,
    isDoctorVerified = false,
    isReadOnly,
    isSubmitting = false,
    isDoctor,
    onViewProfile,
    onEditProfile: _onEditProfile,
    onConfigureSchedule,
    onDoctorCredentials,
    onVerifyDoctor,
    onRejectDoctor,
    onRevokeDoctor,
    onSuspend,
    onRestore,
}) => {
    const branchIds = member.assigned_branch_ids ?? [];
    const assignedNames = branchIds.map((id) => branchNameById.get(id)).filter(Boolean);
    const branchLabel = assignedNames.length > 0 ? assignedNames.join(', ') : 'All Branches (Global)';
    const effectiveDoctorVerified = dentist ? dentist.is_verified : isDoctorVerified;
    const standingBadge = dentist ? resolveDentistStandingBadge(dentist.verification_status) : null;
    const primaryDoctorBranch = dentist?.primary_branch_id
        ? branchNameById.get(dentist.primary_branch_id) ?? '—'
        : null;

    const roleChoice = parseClinicRoleValue(
        resolveClinicRoleValue(member.tenant_role, member.staff_category)
    );
    const primaryRoleDisplay = roleChoice.label || formatRoleLabel(member.tenant_role, member.staff_category);

    const initials = member.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');

    const actions: RowAction[] = [];

    actions.push({
        key: 'schedule',
        label: isDoctor ? 'Configure Working Hours' : 'Schedule',
        icon: <CalendarRange className="h-3.5 w-3.5 text-slate-500" />,
        onSelect: () => onConfigureSchedule(member),
        disabled: !canManageSchedules,
    });

    if (isDoctor && onDoctorCredentials) {
        actions.push({
            key: 'doctor-credentials',
            label: 'Edit Credentials',
            icon: <Award className="h-3.5 w-3.5 text-teal-600" />,
            onSelect: () => onDoctorCredentials(member),
            disabled: !canVerifyDoctors || isReadOnly,
        });

        if (canVerifyDoctors && !effectiveDoctorVerified && onVerifyDoctor) {
            actions.push({
                key: 'verify-doctor',
                label: 'Verify Credentials',
                icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
                onSelect: onVerifyDoctor,
                disabled: isReadOnly || isSubmitting,
            });
        }
        if (canVerifyDoctors && !effectiveDoctorVerified && onRejectDoctor) {
            actions.push({
                key: 'reject-doctor',
                label: 'Reject Credentials',
                icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
                destructive: true,
                onSelect: onRejectDoctor,
                disabled: isReadOnly || isSubmitting,
            });
        }
        if (canVerifyDoctors && effectiveDoctorVerified && onRevokeDoctor) {
            actions.push({
                key: 'revoke-doctor',
                label: 'Revoke Standing',
                icon: <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />,
                destructive: true,
                onSelect: onRevokeDoctor,
                disabled: isReadOnly || isSubmitting,
            });
        }
    }

    const allowLifecycleActions = canManageLifecycle && !isReadOnly && member.user_id !== currentUserId;
    if (allowLifecycleActions && member.status === 'active' && member.tenant_role !== 'org_owner') {
        actions.push({
            key: 'suspend-account',
            label: 'Suspend Account',
            icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
            destructive: true,
            onSelect: () => onSuspend(member),
            disabled: isSubmitting,
        });
    } else if (allowLifecycleActions && member.status === 'suspended') {
        actions.push({
            key: 'restore-account',
            label: 'Restore Account',
            icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
            onSelect: () => onRestore(member),
            disabled: isSubmitting,
        });
    }

    return (
        <article
            data-testid={`workforce-mobile-card-${member.user_id}`}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-md space-y-3"
        >
            {/* Top Row: Avatar + Identity + Status Badge */}
            <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#122a50]/5 text-[#122a50] border border-[#122a50]/10 font-bold text-sm tracking-tight select-none">
                        {initials || 'ST'}
                    </div>
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-900 text-sm leading-snug truncate">
                                {member.name}
                            </span>
                        </div>
                        <div className="text-xs text-slate-500 font-mono truncate">
                            {member.workforce_code ? `#${member.workforce_code} • ` : ''}
                            {member.email}
                        </div>
                    </div>
                </div>

                <StatusBadge
                    tone={resolveMemberStatusTone(member.status)}
                    dot
                    size="sm"
                >
                    {member.status.toUpperCase()}
                </StatusBadge>
            </div>

            {/* Middle Section: Role & Branch Summary */}
            <div className="rounded-xl bg-slate-50/80 p-3 border border-slate-200/70 flex flex-col gap-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Clinic Role</span>
                    <span className="font-semibold text-[#122a50] text-right">
                        {primaryRoleDisplay}
                    </span>
                </div>

                <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-200/60">
                    <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Assigned Branches</span>
                    <div className="flex flex-wrap gap-1.5 items-center">
                        {assignedNames.length > 0 ? (
                            assignedNames.map((name, i) => (
                                <span
                                    key={i}
                                    className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-white text-slate-700 border border-slate-200"
                                >
                                    {name}
                                </span>
                            ))
                        ) : (
                            <span className="text-slate-500 italic text-[11px]">{branchLabel}</span>
                        )}
                    </div>
                </div>

                {isDoctor && dentist && standingBadge && (
                    <div
                        className="flex flex-col gap-1.5 pt-2 border-t border-slate-200/70"
                        data-testid={`mobile-doctor-credentials-${member.user_id}`}
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                                Professional Credentials
                            </span>
                            <StatusBadge tone={standingBadge.tone} dot size="sm">
                                {standingBadge.label}
                            </StatusBadge>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                            <span className="font-mono font-bold text-[#122a50]">
                                {dentist.license_number ? dentist.license_number : 'Pending PRC Submission'}
                            </span>
                            <span className="text-slate-600 font-medium truncate">
                                {dentist.specialization || 'General Dentistry'}
                            </span>
                        </div>
                        {primaryDoctorBranch && (
                            <div className="text-[11px] text-slate-500">
                                Primary Branch: <span className="font-semibold text-slate-700">{primaryDoctorBranch}</span>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Bottom Actions Row: Full-Width Primary Profile Button */}
            <div className="flex items-center gap-2 pt-1 w-full">
                <button
                    type="button"
                    data-testid={`btn-view-member-${member.user_id}`}
                    onClick={() => onViewProfile(member)}
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs transition cursor-pointer shadow-xs text-center"
                >
                    View Profile &amp; Access
                </button>
                {actions.length > 0 && (
                    <RowActionMenu
                        actions={actions}
                        align="end"
                        label={`More actions for ${member.name}`}
                        triggerClassName="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    />
                )}
            </div>
        </article>
    );
};
