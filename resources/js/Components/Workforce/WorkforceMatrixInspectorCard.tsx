import React from 'react';
import type { FoundationMember } from '@/Components/Admin/types';
import { formatRoleLabel } from '@/lib/roleLabels';
import { Building2, Plus, Loader2 } from 'lucide-react';

export interface WorkforceMatrixInspectorCardProps {
    member: FoundationMember;
    branches: Array<{ id: number; name: string }>;
    busyKey: string | null;
    canManageMatrix?: boolean;
    canToggleBranch?: (branchId: number) => boolean;
    isReadOnly: boolean;
    onToggleBranch: (member: FoundationMember, branchId: number, currentlyAssigned: boolean) => void;
}

export const WorkforceMatrixInspectorCard: React.FC<WorkforceMatrixInspectorCardProps> = ({
    member,
    branches,
    busyKey,
    canManageMatrix = true,
    canToggleBranch,
    isReadOnly,
    onToggleBranch,
}) => {
    const assignedCount = member.assigned_branch_ids.length;

    return (
        <article
            data-testid={`matrix-mobile-card-${member.user_id}`}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-md space-y-3.5"
        >
            {/* Header */}
            <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                    <span className="font-bold text-slate-900 text-sm leading-snug block truncate">
                        {member.name}
                    </span>
                    <span className="text-xs text-slate-500 font-medium">
                        {formatRoleLabel(member.tenant_role)}
                        {member.workforce_code && ` • #${member.workforce_code}`}
                    </span>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200/80 shrink-0">
                    {assignedCount} of {branches.length} Assigned
                </span>
            </div>

            {/* Branch Chips Grid with Direct Tap Toggle */}
            <div className="space-y-1.5">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Branch Facility Assignments
                </span>
                <div className="grid grid-cols-1 gap-2">
                    {branches.map((b) => {
                        const isAssigned = member.assigned_branch_ids.includes(b.id);
                        const isBusy = busyKey === `${member.user_id}-${b.id}`;
                        const canEditBranch = canManageMatrix && (canToggleBranch ? canToggleBranch(b.id) : true);

                        return (
                            <button
                                key={b.id}
                                type="button"
                                disabled={isBusy || isReadOnly || !canEditBranch}
                                onClick={() => onToggleBranch(member, b.id, isAssigned)}
                                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-xs font-bold transition-all cursor-pointer ${
                                    isAssigned
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900 shadow-2xs hover:bg-emerald-100'
                                        : 'bg-slate-50 border-slate-200/90 text-slate-600 hover:bg-slate-100'
                                } disabled:opacity-50`}
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <Building2 className={`h-4 w-4 shrink-0 ${isAssigned ? 'text-emerald-700' : 'text-slate-400'}`} />
                                    <span className="truncate">{b.name}</span>
                                </div>

                                <div className="shrink-0 flex items-center gap-1.5">
                                    {isBusy ? (
                                        <Loader2 className="h-4 w-4 animate-spin text-slate-500" />
                                    ) : isAssigned ? (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-black text-emerald-700 bg-emerald-100/80 px-2.5 py-0.5 rounded-md">
                                            <span>Assigned</span>
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                                            <Plus className="h-3 w-3" />
                                            <span>Add</span>
                                        </span>
                                    )}
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>
        </article>
    );
};
