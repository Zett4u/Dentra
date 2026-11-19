import { useCallback, useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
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

    const hasActiveFilters = searchQuery.trim().length > 0 || selectedBranchId !== 'all';

    const resetFilters = () => {
        setSearchQuery('');
        setSelectedBranchId('all');
    };

    const reloadSchedules = () => {
        router.reload({ only: ['dentists', 'scheduleSummary'] });
    };

    const renderWorkingSummary = useCallback((sched: DentistBranchSchedule) => {
        const activeDays = DAY_ROWS.filter((day) => Boolean(sched[`${day.key}_working` as keyof DentistBranchSchedule]));
        if (activeDays.length === 0) {
            return <span className="italic text-slate-400">No active clinic shifts configured</span>;
        }
        return (
            <div className="flex flex-wrap gap-1.5">
                {activeDays.map((day) => {
                    const start = String(sched[`${day.key}_start` as keyof DentistBranchSchedule] ?? '');
                    const end = String(sched[`${day.key}_end` as keyof DentistBranchSchedule] ?? '');
                    return (
                        <span
                            key={day.key}
                            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 tabular-nums"
                        >
                            <span className="font-sans font-bold text-slate-900">{day.label}:</span>
                            {start}–{end}
                        </span>
                    );
                })}
            </div>
        );
    }, []);

    const columns = useMemo<DataTableColumn<FoundationDentist>[]>(
        () => [
            {
                key: 'clinician',
                header: 'Clinician',
                kind: 'text',
                sortValue: (d) => d.name,
                cellClassName: 'align-top',
                render: (d) => (
                    <div data-testid={`schedule-row-${d.user_id}`}>
                        <div className="font-semibold text-slate-900">{d.name}</div>
                        <div className="text-xs text-slate-500">{d.specialization}</div>
                        {d.chair_assignment && (
                            <div className="mt-0.5 text-[11px] font-semibold text-indigo-700">
                                {d.chair_assignment}
                            </div>
                        )}
                    </div>
                ),
            },
            {
                key: 'shifts',
                header: 'Weekly Working Shifts',
                kind: 'text',
                cellClassName: 'align-top',
                render: (d) => (
                    <div className="space-y-2">
                        {!d.schedules || d.schedules.length === 0 ? (
                            <span className="inline-block rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-700">
                                Using clinic default availability · Click Edit Schedule to set branch hours
                            </span>
                        ) : (
                            d.schedules
                                .filter((s) => selectedBranchId === 'all' || s.branch_id === Number(selectedBranchId))
                                .map((s) => (
                                    <div key={s.branch_id} className="space-y-1">
                                        <div className="text-[10px] font-bold uppercase text-slate-500 tabular-nums">
                                            {branchNameById.get(s.branch_id) ?? `Branch #${s.branch_id}`} · Lunch {s.lunch_start}–{s.lunch_end}
                                        </div>
                                        {renderWorkingSummary(s)}
                                    </div>
                                ))
                        )}
                    </div>
                ),
            },
            {
                key: 'capacity',
                header: 'Slot & Capacity',
                kind: 'number',
                sortValue: (d) => d.schedules?.[0]?.max_patients_per_day ?? 0,
                cellClassName: 'align-top',
                render: (d) =>
                    d.schedules?.[0] ? (
                        <div className="space-y-0.5 text-right text-xs tabular-nums">
                            <div className="font-medium text-slate-800">{d.schedules[0].slot_duration_minutes}m slots</div>
                            <div className="text-[11px] text-slate-500">{d.schedules[0].max_patients_per_day} pts/day max</div>
                        </div>
                    ) : (
                        <span className="text-xs text-slate-400">Default 30m</span>
                    ),
            },
            {
                key: 'availability',
                header: 'Leave / Availability',
                kind: 'number',
                sortValue: (d) => d.upcoming_appointments_count ?? 0,
                cellClassName: 'align-top',
                render: (d) => (
                    <div className="flex flex-col items-end gap-1 text-xs">
                        <div className="font-semibold text-slate-700 tabular-nums">
                            {d.upcoming_appointments_count ?? 0} upcoming
                        </div>
                        {(d.leave_dates?.length ?? 0) > 0 && (
                            <StatusBadge tone="warning" size="sm">
                                {d.leave_dates?.length} leave date(s)
                            </StatusBadge>
                        )}
                    </div>
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                cellClassName: 'align-top',
                render: (d) =>
                    canManageSchedules ? (
                        <RowActionsCell>
                            <button
                                type="button"
                                data-testid={`btn-configure-schedule-${d.user_id}`}
                                onClick={() => setSchedulingDentist(d)}
                                className="inline-flex min-h-[32px] cursor-pointer items-center rounded-lg bg-[#122a50] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
                            >
                                Edit Schedule
                            </button>
                        </RowActionsCell>
                    ) : null,
            },
        ],
        [selectedBranchId, branchNameById, renderWorkingSummary, canManageSchedules]
    );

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

            <div className="min-w-0 max-w-full space-y-5">
                <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
                    <nav
                        aria-label="Clinic Administration Breadcrumb"
                        data-testid="admin-breadcrumb"
                        className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs"
                    >
                        <div className="flex min-w-0 items-center gap-1.5 text-slate-500">
                            <Link
                                href="/app/admin"
                                data-testid="breadcrumb-admin-home"
                                className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-[#122a50] no-underline hover:underline"
                            >
                                <i className="bi bi-speedometer2" aria-hidden="true" />
                                <span>Admin Dashboard</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="truncate font-bold text-slate-800">Workforce Schedules</span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                            {seatGovernance && (
                                <span
                                    data-testid="admin-nav-plan-summary"
                                    className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 tabular-nums"
                                >
                                    <span>Plan: {seatGovernance.plan_code.replace('dentra_', '').replace('clinic-', '').toUpperCase()}</span>
                                    <span>•</span>
                                    <span>Seats: {seatGovernance.reserved_seats}/{seatGovernance.max_users}</span>
                                    {seatGovernance.subscription_version ? (
                                        <>
                                            <span>•</span>
                                            <span>v{seatGovernance.subscription_version}</span>
                                        </>
                                    ) : null}
                                </span>
                            )}
                            <Link
                                href="/app/admin"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 no-underline transition hover:bg-slate-50"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Back to Overview</span>
                            </Link>
                        </div>
                    </nav>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                            <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                                Workforce &amp; Doctor Schedules
                            </h1>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Configure branch shift hours, lunch breaks, slot capacity, and planned leave dates.
                            </p>
                        </div>
                        <div className="flex w-full shrink-0 items-center sm:w-auto">
                            <Link
                                href="/app/admin/doctors"
                                className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 no-underline shadow-2xs transition hover:bg-slate-50"
                            >
                                <i className="bi bi-person-badge-fill text-[#122a50]" aria-hidden="true" />
                                <span>Doctors &amp; PRC Verification</span>
                            </Link>
                        </div>
                    </div>
                </header>

                {(isReadOnly || actionMessage || actionError) && (
                    <AdminModuleNav
                        activeModule="dashboard"
                        seatGovernance={seatGovernance}
                        adminPermissions={adminPermissions}
                        actionMessage={actionMessage}
                        actionError={actionError}
                        isReadOnly={isReadOnly}
                    />
                )}

                {dentists.length === 0 ? (
                    <div
                        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-2xs"
                        data-testid="empty-schedules-state"
                    >
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-2xl text-indigo-600">
                            <i className="bi bi-calendar-x" aria-hidden="true" />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">No Doctor Schedules Configured</h3>
                            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                                Invite and verify doctors to configure per-branch shift timetables and appointment availability.
                            </p>
                        </div>
                        <div className="flex items-center justify-center gap-3 pt-2">
                            <Link
                                href="/app/admin/doctors"
                                data-testid="btn-go-to-doctors"
                                className="inline-flex min-h-[44px] md:min-h-9 items-center gap-1.5 rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white no-underline shadow-xs transition hover:bg-[#1a3a6c]"
                            >
                                <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                <span>Go to Doctors &amp; Verification</span>
                            </Link>
                        </div>
                    </div>
                ) : (
                    <>
                        {scheduleSummary && (
                            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="schedules-summary-grid">
                                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">Doctors in Scope</div>
                                    <div className="mt-1 text-2xl font-extrabold text-slate-900 tabular-nums">
                                        {scheduleSummary.total_doctors}
                                    </div>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">Configured Schedules</div>
                                    <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                                        {scheduleSummary.configured_branch_schedules}
                                    </div>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">On Leave Today</div>
                                    <div className="mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
                                        {scheduleSummary.on_leave_today_count}
                                    </div>
                                </div>
                                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                                    <div className="text-[11px] font-bold uppercase text-slate-500">Upcoming Bookings</div>
                                    <div className="mt-1 text-2xl font-extrabold text-indigo-700 tabular-nums">
                                        {scheduleSummary.upcoming_appointments_total}
                                    </div>
                                </div>
                            </div>
                        )}

                        <DataTable
                            caption="Clinician branch schedules"
                            testId="workforce-schedules-table"
                            columns={columns}
                            data={filteredDentists}
                            getRowKey={(d) => String(d.user_id)}
                            clientPagination={{
                                initialPageSize: 10,
                                pageSizeOptions: [10, 25, 50, 100],
                                itemLabel: 'clinicians',
                            }}
                            toolbar={
                                <div>
                                    <div className="border-b border-slate-100 px-4 py-3.5 sm:px-6">
                                        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                                            Clinician Branch Schedules ({filteredDentists.length})
                                        </h2>
                                        <p className="mt-0.5 text-xs text-slate-500">
                                            Changes apply immediately to appointment booking availability in the selected branch.
                                        </p>
                                    </div>
                                    <TableToolbar
                                        embedded
                                        search={{
                                            value: searchQuery,
                                            onChange: setSearchQuery,
                                            placeholder: 'Search doctor or specialty...',
                                            label: 'Search clinician schedules',
                                            testId: 'input-search-schedules',
                                        }}
                                        filters={
                                            branches.length > 0
                                                ? [
                                                      {
                                                          key: 'branch',
                                                          label: 'Filter schedules by branch',
                                                          value: selectedBranchId === 'all' ? '' : selectedBranchId,
                                                          allLabel: 'All Authorized Branches',
                                                          options: branches.map((b) => ({
                                                              value: String(b.id),
                                                              label: b.name,
                                                          })),
                                                          onChange: (val) => setSelectedBranchId(val || 'all'),
                                                          testId: 'select-schedule-branch-filter',
                                                      },
                                                  ]
                                                : []
                                        }
                                        hasActiveFilters={hasActiveFilters}
                                        onResetFilters={resetFilters}
                                    />
                                </div>
                            }
                            mobileCard={(d) => (
                                <div className="space-y-3" data-testid={`schedule-card-${d.user_id}`}>
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-bold text-slate-900">{d.name}</div>
                                            <div className="truncate text-xs text-slate-500">{d.specialization}</div>
                                            {d.chair_assignment && (
                                                <div className="mt-0.5 text-[11px] font-semibold text-indigo-700">
                                                    {d.chair_assignment}
                                                </div>
                                            )}
                                        </div>
                                        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                                            {d.upcoming_appointments_count ?? 0} upcoming
                                        </span>
                                    </div>

                                    <div className="space-y-2 rounded-xl bg-slate-50 p-2.5 text-xs">
                                        {!d.schedules || d.schedules.length === 0 ? (
                                            <span className="text-amber-700">
                                                Using clinic default availability
                                            </span>
                                        ) : (
                                            d.schedules
                                                .filter((s) => selectedBranchId === 'all' || s.branch_id === Number(selectedBranchId))
                                                .map((s) => (
                                                    <div key={s.branch_id} className="space-y-1">
                                                        <div className="text-[10px] font-bold uppercase text-slate-500 tabular-nums">
                                                            {branchNameById.get(s.branch_id) ?? `Branch #${s.branch_id}`} · Lunch {s.lunch_start}–{s.lunch_end}
                                                        </div>
                                                        {renderWorkingSummary(s)}
                                                    </div>
                                                ))
                                        )}
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                                        <span>
                                            {d.schedules?.[0]
                                                ? `${d.schedules[0].slot_duration_minutes}m slots · ${d.schedules[0].max_patients_per_day} pts/day max`
                                                : 'Default 30m slots'}
                                        </span>
                                        {(d.leave_dates?.length ?? 0) > 0 && (
                                            <StatusBadge tone="warning" size="sm">
                                                {d.leave_dates?.length} leave date(s)
                                            </StatusBadge>
                                        )}
                                    </div>

                                    {canManageSchedules && (
                                        <div className="pt-1">
                                            <button
                                                type="button"
                                                onClick={() => setSchedulingDentist(d)}
                                                className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-xl bg-[#122a50] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-slate-800"
                                            >
                                                Edit Schedule
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            emptyState={{
                                title: 'No matching clinicians',
                                description: 'No clinicians match the selected branch or search filter.',
                                icon: 'bi-calendar-week',
                                secondaryActionLabel: hasActiveFilters ? 'Clear filters' : undefined,
                                onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
                            }}
                        />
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
