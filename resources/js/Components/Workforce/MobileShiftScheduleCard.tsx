import React from 'react';
import type { FoundationMember, DentistBranchSchedule } from '@/Components/Admin/types';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { formatRoleLabel } from '@/lib/roleLabels';
import { CalendarRange, Coffee } from 'lucide-react';

export interface MobileShiftScheduleCardProps {
    member: FoundationMember;
    branchNameById: Map<number, string>;
    canManageSchedules: boolean;
    onConfigureSchedule: (m: FoundationMember) => void;
}

const DAY_LABELS: Array<{ key: string; label: string }> = [
    { key: 'mon', label: 'Mon' },
    { key: 'tue', label: 'Tue' },
    { key: 'wed', label: 'Wed' },
    { key: 'thu', label: 'Thu' },
    { key: 'fri', label: 'Fri' },
    { key: 'sat', label: 'Sat' },
    { key: 'sun', label: 'Sun' },
];

export const MobileShiftScheduleCard: React.FC<MobileShiftScheduleCardProps> = ({
    member,
    branchNameById,
    canManageSchedules,
    onConfigureSchedule,
}) => {
    const sched = member.schedules?.[0] as DentistBranchSchedule | undefined;
    const primaryBranch = member.primary_branch_id
        ? branchNameById.get(member.primary_branch_id) ?? '—'
        : 'All Branches (Global)';

    const activeDays = DAY_LABELS.filter(
        (day) => sched && Boolean(sched[`${day.key}_working` as keyof DentistBranchSchedule])
    );

    const hasLunch = sched && sched.lunch_start && sched.lunch_end;

    return (
        <article
            data-testid={`schedule-mobile-card-${member.user_id}`}
            className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs transition-shadow hover:shadow-md space-y-3.5"
        >
            {/* Header: Employee Name + Role Badge */}
            <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-900 text-sm leading-snug truncate">
                            {member.name}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#122a50]/5 text-[#122a50] border border-[#122a50]/15">
                            {member.tenant_role === 'doctor'
                                ? 'Doctor'
                                : member.tenant_role === 'staff'
                                  ? 'Receptionist'
                                  : formatRoleLabel(member.tenant_role)}
                        </span>
                    </div>
                    <div className="text-xs text-slate-500 font-mono truncate">{member.email}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                        Primary: {primaryBranch}
                    </div>
                </div>

                <StatusBadge size="sm" tone={member.status === 'active' ? 'success' : 'neutral'}>
                    {member.status.toUpperCase()}
                </StatusBadge>
            </div>

            {/* Shift Hours Visualization */}
            <div className="rounded-xl bg-slate-50 p-3 border border-slate-100 space-y-2">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Configured Shift Schedule
                </span>

                {activeDays.length > 0 ? (
                    <div className="grid grid-cols-2 gap-1.5">
                        {activeDays.map((day) => {
                            const start = String(sched![`${day.key}_start` as keyof DentistBranchSchedule] ?? '').slice(0, 5);
                            const end = String(sched![`${day.key}_end` as keyof DentistBranchSchedule] ?? '').slice(0, 5);
                            return (
                                <div
                                    key={day.key}
                                    className="flex items-center justify-between px-2 py-1 rounded-lg bg-white border border-slate-200/70 text-xs font-mono"
                                >
                                    <span className="font-bold text-[#122a50] text-[11px]">{day.label}</span>
                                    <span className="text-slate-700 text-[11px] font-medium">{start}–{end}</span>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="py-2 text-center text-xs text-slate-400 italic bg-white/60 rounded-lg border border-slate-200/50">
                        No active shifts configured yet
                    </div>
                )}

                {hasLunch && (
                    <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-200/60 text-xs text-slate-600">
                        <Coffee className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="text-[11px] font-semibold text-slate-500">Break / Lunch:</span>
                        <span className="font-mono text-[11px] font-bold text-slate-700">
                            {sched!.lunch_start!.slice(0, 5)}–{sched!.lunch_end!.slice(0, 5)}
                        </span>
                    </div>
                )}
            </div>

            {/* Action Button: Full-Width Primary Action */}
            <div>
                <button
                    type="button"
                    onClick={() => onConfigureSchedule(member)}
                    disabled={!canManageSchedules}
                    data-testid={`btn-schedule-${member.user_id}`}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#122a50] hover:bg-[#1a3a6c] active:bg-[#0e2238] text-white font-bold text-xs transition cursor-pointer shadow-xs disabled:opacity-50"
                >
                    <CalendarRange className="h-4 w-4" />
                    <span>Configure Shift</span>
                </button>
            </div>
        </article>
    );
};
