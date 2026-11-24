import React from 'react';
import type { FoundationMember } from '@/Components/Admin/types';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { formatRoleLabel } from '@/lib/roleLabels';
import { CalendarRange, Award, XCircle, CheckCircle, Pencil } from 'lucide-react';

export interface WorkforceStaffCardProps {
    member: FoundationMember;
    branchNameById: Map<number, string>;
    canManageTeam: boolean;
    canManageSchedules: boolean;
    isReadOnly: boolean;
    isDoctor: boolean;
    onViewProfile: (m: FoundationMember) => void;
    onEditProfile: (m: FoundationMember) => void;
    onConfigureSchedule: (m: FoundationMember) => void;
    onDoctorCredentials?: (m: FoundationMember) => void;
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
    branchNameById,
    canManageTeam,
    canManageSchedules,
    isReadOnly,
    isDoctor,
    onViewProfile,
    onEditProfile,
    onConfigureSchedule,
    onDoctorCredentials,
    onSuspend,
    onRestore,
}) => {
    const branchIds = member.assigned_branch_ids ?? [];
    const assignedNames = branchIds.map((id) => branchNameById.get(id)).filter(Boolean);
    const branchLabel = assignedNames.length > 0 ? assignedNames.join(', ') : 'All Branches (Global)';

    const initials = member.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('');

    const actions: RowAction[] = [];

    if (!isReadOnly && canManageTeam) {
        actions.push({
            key: 'edit-profile',
            label: 'Edit Profile & Roles',
            icon: <Pencil className="h-3.5 w-3.5 text-slate-500" />,
            onSelect: () => onEditProfile(member),
        });
    }

    actions.push({
        key: 'schedule',
        label: 'Configure Shifts / Schedule',
        icon: <CalendarRange className="h-3.5 w-3.5 text-slate-500" />,
        onSelect: () => onConfigureSchedule(member),
        disabled: !canManageSchedules,
    });

    if (isDoctor && onDoctorCredentials) {
        actions.push({
            key: 'doctor-credentials',
            label: 'Doctor Credentials & Verification',
            icon: <Award className="h-3.5 w-3.5 text-teal-600" />,
            onSelect: () => onDoctorCredentials(member),
            disabled: isReadOnly,
        });
    }

    if (member.status === 'active' && member.tenant_role !== 'org_owner') {
        actions.push({
            key: 'suspend-account',
            label: 'Suspend Account',
            icon: <XCircle className="h-3.5 w-3.5 text-rose-500" />,
            destructive: true,
            onSelect: () => onSuspend(member),
            disabled: !canManageTeam,
        });
    } else if (member.status === 'suspended') {
        actions.push({
            key: 'restore-account',
            label: 'Restore Account',
            icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-600" />,
            onSelect: () => onRestore(member),
            disabled: !canManageTeam,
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
                            {member.tenant_role === 'org_owner' && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200/80">
                                    Owner
                                </span>
                            )}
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

            {/* Middle Section: Role & Branch Pills */}
            <div className="rounded-xl bg-slate-50/80 p-3 border border-slate-100 flex flex-col gap-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase text-slate-400">Role & Category</span>
                    <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-800">
                            {formatRoleLabel(member.tenant_role)}
                        </span>
                        {member.staff_category && member.staff_category !== member.tenant_role && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-700 text-[10px] font-semibold capitalize">
                                {member.staff_category.replace('_', ' ')}
                            </span>
                        )}
                    </div>
                </div>

                <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-200/60">
                    <span className="text-[11px] font-bold uppercase text-slate-400 shrink-0">Branches</span>
                    <div className="text-right flex flex-wrap justify-end gap-1">
                        {assignedNames.length > 0 ? (
                            assignedNames.map((name, i) => (
                                <span
                                    key={i}
                                    className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-teal-50 text-teal-800 border border-teal-200/60"
                                >
                                    {name}
                                </span>
                            ))
                        ) : (
                            <span className="text-slate-500 italic text-[11px]">{branchLabel}</span>
                        )}
                    </div>
                </div>
            </div>

            {/* Bottom Actions Row: Full-Width Primary Profile Button */}
            <div className="flex items-center gap-2 pt-1 w-full">
                <button
                    type="button"
                    data-testid={`btn-view-member-${member.user_id}`}
                    onClick={() => onViewProfile(member)}
                    className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs transition cursor-pointer shadow-xs text-center"
                >
                    Profile
                </button>
                {actions.length > 0 && (
                    <RowActionMenu
                        actions={actions}
                        label={`More actions for ${member.name}`}
                        triggerClassName="min-h-[44px] min-w-[44px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                    />
                )}
            </div>
        </article>
    );
};
