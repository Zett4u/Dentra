import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { DentistScheduleModal } from '@/Components/Admin/DentistScheduleModal';
import type {
    AdminBaseProps,
    DentistBranchSchedule,
    FoundationDentist,
    ScheduleSummaryData,
} from '@/Components/Admin/types';

interface AdminSchedulesProps extends AdminBaseProps {
    dentists?: FoundationDentist[];
    scheduleSummary?: ScheduleSummaryData | null;
}

const DAY_ROWS: Array<{ key: string; label: string }> = [
    { key: 'mon', label: 'Mon' },
    { key: 'tue', label: 'Tue' },
    { key: 'wed', label: 'Wed' },
    { key: 'thu', label: 'Thu' },
    { key: 'fri', label: 'Fri' },
    { key: 'sat', label: 'Sat' },
    { key: 'sun', label: 'Sun' },
];

export default function AdminSchedules({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    dentists = [],
    branches = [],
    scheduleSummary = null,
    seatGovernance = null,
}: AdminSchedulesProps) {
    const isReadOnly = effectiveAccess?.is_read_only ?? false;
    const canManageSchedules = (adminPermissions?.can_manage_schedules ?? true) && !isReadOnly;

    const [selectedBranchId, setSelectedBranchId] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [schedulingDentist, setSchedulingDentist] = useState<FoundationDentist | null>(null);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const branchNameById = useMemo(() => {
        const map = new Map<number, string>();
        branches.forEach((b) => map.set(b.id, b.name));
        return map;
    }, [branches]);

    const filteredDentists = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return dentists.filter((d) => {
            if (selectedBranchId !== 'all') {
                const branchNum = Number(selectedBranchId);
                const hasBranchSchedule = d.schedules?.some((s) => s.branch_id === branchNum);
                const matchesPrimary = d.primary_branch_id === branchNum;
                if (!hasBranchSchedule && !matchesPrimary) {
                    return false;
                }
            }
            if (!needle) return true;
            return (
                d.name.toLowerCase().includes(needle) ||
                d.specialization.toLowerCase().includes(needle)
            );
        });
    }, [dentists, selectedBranchId, searchQuery]);

    const reloadSchedules = () => {
        router.reload({ only: ['dentists', 'scheduleSummary'] });
    };

    const renderWorkingSummary = (sched: DentistBranchSchedule) => {
        const activeDays = DAY_ROWS.filter((day) => Boolean(sched[`${day.key}_working` as keyof DentistBranchSchedule]));
        if (activeDays.length === 0) {
            return <span className="text-slate-400 italic">No active clinic shifts configured</span>;
        }
        return (
            <div className="flex flex-wrap gap-1.5">
                {activeDays.map((day) => {
                    const start = String(sched[`${day.key}_start` as keyof DentistBranchSchedule] ?? '');
                    const end = String(sched[`${day.key}_end` as keyof DentistBranchSchedule] ?? '');
                    return (
                        <span
                            key={day.key}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700"
                        >
                            <span className="font-sans font-bold text-slate-900">{day.label}:</span>
                            {start}–{end}
                        </span>
                    );
                })}
            </div>
        );
    };

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-schedules"
            title="Workforce Schedules"
        >
            <Head title="Workforce Schedules · Clinic Admin · DENTRA" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Workforce &amp; Doctor Schedules"
                subtitle="Configure per-branch dentist shift days, clinic hours, lunch breaks, slot durations, daily capacity limits, and planned leaves."
                actions={
                    <Link
                        href="/app/admin/doctors"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-bold text-xs rounded-xl shadow-2xs transition no-underline"
                    >
                        <i className="bi bi-person-badge-fill text-indigo-600" aria-hidden="true" />
                        <span>Doctors &amp; PRC Verification</span>
                    </Link>
                }
            />

            <div className="space-y-5 mt-4">
                <AdminModuleNav
                    activeModule="schedules"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                {dentists.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4 shadow-2xs" data-testid="empty-schedules-state">
                        <div className="h-12 w-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-2xl">
                            <i className="bi bi-calendar-x" />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">No Doctor Schedules Configured</h3>
                            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
                                No doctors have been registered or invited to this clinic yet. Invite and verify doctors to configure per-branch shift timetables and enable appointment availability.
                            </p>
                        </div>
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <Link
                                href="/app/admin/doctors"
                                data-testid="btn-go-to-doctors"
                                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition no-underline"
                            >
                                <i className="bi bi-person-plus-fill" />
                                <span>Go to Doctors &amp; Verification</span>
                            </Link>
                        </div>
                    </div>
                ) : (
                    <>
                        {scheduleSummary && (
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="schedules-summary-grid">
                                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">Doctors in Scope</div>
                                    <div className="mt-1 text-2xl font-extrabold text-slate-900 font-mono">
                                        {scheduleSummary.total_doctors}
                                    </div>
                                </div>
                                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">Configured Schedules</div>
                                    <div className="mt-1 text-2xl font-extrabold text-emerald-700 font-mono">
                                        {scheduleSummary.configured_branch_schedules}
                                    </div>
                                </div>
                                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">On Leave Today</div>
                                    <div className="mt-1 text-2xl font-extrabold text-amber-700 font-mono">
                                        {scheduleSummary.on_leave_today_count}
                                    </div>
                                </div>
                                <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">Upcoming Bookings</div>
                                    <div className="mt-1 text-2xl font-extrabold text-indigo-700 font-mono">
                                        {scheduleSummary.upcoming_appointments_total}
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                        Clinician Branch Schedules ({filteredDentists.length})
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Changes apply immediately to appointment booking availability in the selected branch.
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <input
                                        type="search"
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        placeholder="Search doctor or specialty..."
                                        data-testid="input-search-schedules"
                                        className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs w-52"
                                    />
                                    {branches.length > 0 && (
                                        <select
                                            value={selectedBranchId}
                                            onChange={(e) => setSelectedBranchId(e.target.value)}
                                            aria-label="Filter schedules by branch"
                                            data-testid="select-schedule-branch-filter"
                                            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                                        >
                                            <option value="all">All Authorized Branches</option>
                                            {branches.map((b) => (
                                                <option key={b.id} value={String(b.id)}>
                                                    {b.name}
                                                </option>
                                            ))}
                                        </select>
                                    )}
                                </div>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse" data-testid="workforce-schedules-table">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                            <th className="py-3 px-4">Clinician</th>
                                            <th className="py-3 px-4">Weekly Working Shifts</th>
                                            <th className="py-3 px-4 text-center">Slot &amp; Capacity</th>
                                            <th className="py-3 px-4 text-center">Leave / Availability</th>
                                            <th className="py-3 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {filteredDentists.length === 0 ? (
                                            <tr>
                                                <td colSpan={5} className="py-8 text-center text-slate-400 italic">
                                                    No clinicians match the selected branch or search filter.
                                                </td>
                                            </tr>
                                        ) : (
                                            filteredDentists.map((d) => (
                                                <tr key={d.user_id} className="hover:bg-slate-50/50" data-testid={`schedule-row-${d.user_id}`}>
                                                    <td className="py-3.5 px-4 align-top">
                                                        <div className="font-bold text-slate-900">{d.name}</div>
                                                        <div className="text-[11px] text-slate-500">{d.specialization}</div>
                                                        {d.chair_assignment && (
                                                            <div className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                                                                {d.chair_assignment}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 align-top space-y-2">
                                                        {!d.schedules || d.schedules.length === 0 ? (
                                                            <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg inline-block">
                                                                Using clinic default availability · Click Configure to set branch hours
                                                            </span>
                                                        ) : (
                                                            d.schedules
                                                                .filter((s) => selectedBranchId === 'all' || s.branch_id === Number(selectedBranchId))
                                                                .map((s) => (
                                                                    <div key={s.branch_id} className="space-y-1">
                                                                        <div className="text-[10px] font-bold uppercase text-slate-500">
                                                                            {branchNameById.get(s.branch_id) ?? `Branch #${s.branch_id}`} · Lunch {s.lunch_start}–{s.lunch_end}
                                                                        </div>
                                                                        {renderWorkingSummary(s)}
                                                                    </div>
                                                                ))
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center align-top font-mono text-[11px] text-slate-700">
                                                        {d.schedules?.[0] ? (
                                                            <div className="space-y-0.5">
                                                                <div>{d.schedules[0].slot_duration_minutes}m slots</div>
                                                                <div className="text-slate-500">{d.schedules[0].max_patients_per_day} pts/day max</div>
                                                            </div>
                                                        ) : (
                                                            <span className="text-slate-400">Default 30m</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center align-top text-[11px]">
                                                        <div className="font-mono font-semibold text-slate-700">
                                                            {d.upcoming_appointments_count ?? 0} upcoming
                                                        </div>
                                                        {(d.leave_dates?.length ?? 0) > 0 && (
                                                            <div className="mt-1 inline-flex px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                                                                {d.leave_dates?.length} leave date(s)
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-right align-top">
                                                        {canManageSchedules && (
                                                            <button
                                                                type="button"
                                                                data-testid={`btn-configure-schedule-${d.user_id}`}
                                                                onClick={() => setSchedulingDentist(d)}
                                                                className="px-3 py-1.5 rounded-lg bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs transition"
                                                            >
                                                                Edit Schedule
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </>
                )}
            </div>

            <DentistScheduleModal
                dentist={schedulingDentist}
                branches={branches}
                onClose={() => setSchedulingDentist(null)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadSchedules();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />
        </AppShellLayout>
    );
}
