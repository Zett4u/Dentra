import { useMemo } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { ClinicOnboardingWizard } from '@/Components/Admin/ClinicOnboardingWizard';
import {
    formatMoney,
    type AdminBaseProps,
    type DashboardOverviewData,
} from '@/Components/Admin/types';
import { formatRoleLabel } from '@/lib/roleLabels';

interface AdminDashboardPageProps extends AdminBaseProps {
    dashboard?: DashboardOverviewData | null;
}

export default function AdminDashboard({
    auth,
    tenant,
    branch,
    capabilities = {},
    navigation,
    effectiveAccess,
    adminPermissions,
    dashboard = null,
    branches = [],
    seatGovernance = null,
}: AdminDashboardPageProps) {
    const isReadOnly = effectiveAccess?.is_read_only ?? false;
    const resolvedRole = tenant?.role ?? effectiveAccess?.role ?? auth?.user?.role ?? 'staff';

    const permittedCapabilityList = useMemo(
        () =>
            Object.entries(capabilities ?? {})
                .filter(([, allowed]) => Boolean(allowed))
                .map(([key]) => key)
                .sort(),
        [capabilities]
    );

    const handleScopeChange = (nextMode: 'branch' | 'tenant', nextBranchId?: number) => {
        const targetPath =
            typeof window !== 'undefined' && window.location.pathname.startsWith('/app/foundation')
                ? '/app/foundation'
                : '/app/admin';
        const params: Record<string, string | number> = { scope: nextMode };
        if (nextMode === 'branch' && nextBranchId) {
            params.branch_id = nextBranchId;
        }
        router.get(targetPath, params, {
            preserveState: true,
            preserveScroll: true,
        });
    };

    const scope = dashboard?.scope;
    const appts = dashboard?.appointments;
    const queue = dashboard?.queue;
    const collections = dashboard?.collections;
    const followUps = dashboard?.follow_ups;
    const staff = dashboard?.doctors_and_staff;
    const alerts = dashboard?.alerts ?? [];
    const activity = dashboard?.recent_activity ?? [];
    const currency = collections?.currency ?? tenant?.currency ?? 'PHP';

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-dashboard"
            title="Clinic Admin Dashboard"
        >
            <Head title="Clinic Admin Dashboard · DENTRA" />

            <div data-testid="permitted-capabilities-list" className="sr-only">
                {permittedCapabilityList.join(', ')}
            </div>

            <div className="space-y-5" data-testid="admin-dashboard-overview">
                <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                                    Clinic Admin Dashboard
                                </h1>
                                <span
                                    data-testid="foundation-badge"
                                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300"
                                >
                                    {seatGovernance?.plan_code
                                        ? seatGovernance.plan_code.replace('dentra_', 'DENTRA ').toUpperCase()
                                        : 'Active Clinic'}
                                </span>
                                {seatGovernance && (
                                    <span
                                        data-testid="dashboard-subscription-meta"
                                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200 tabular-nums"
                                    >
                                        <span>
                                            Seats {seatGovernance.reserved_seats}/{seatGovernance.max_users}
                                        </span>
                                        {seatGovernance.subscription_version ? (
                                            <span>· v{seatGovernance.subscription_version}</span>
                                        ) : null}
                                        {seatGovernance.expires_at ? (
                                            <span>
                                                · Exp{' '}
                                                {new Date(seatGovernance.expires_at).toLocaleDateString('en-US', {
                                                    month: 'short',
                                                    day: 'numeric',
                                                    year: 'numeric',
                                                })}
                                            </span>
                                        ) : null}
                                    </span>
                                )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
                                Live operational overview of appointments, queue, collections, recalls, and workforce readiness.
                            </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2 w-full sm:w-auto">
                            <Link
                                href="/app/admin/staff"
                                data-testid="btn-open-staff-module"
                                className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-[#1a3a6c] text-white font-bold text-xs rounded-xl shadow-xs transition no-underline"
                            >
                                <i className="bi bi-people-fill" aria-hidden="true" />
                                <span>Staff Management</span>
                            </Link>
                            <Link
                                href="/app/admin/doctors"
                                data-testid="btn-open-doctors-module"
                                className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold text-xs rounded-xl shadow-2xs transition no-underline"
                            >
                                <i className="bi bi-person-badge-fill text-[#122a50]" aria-hidden="true" />
                                <span>Doctors</span>
                            </Link>
                            {(adminPermissions?.can_view_reports ?? true) && (
                                <Link
                                    href="/app/admin/reports"
                                    data-testid="btn-open-reports-module"
                                    className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-bold text-xs rounded-xl shadow-2xs transition no-underline"
                                >
                                    <i className="bi bi-graph-up-arrow text-[#0d9488]" aria-hidden="true" />
                                    <span>Reports</span>
                                </Link>
                            )}
                        </div>
                    </div>
                </header>

                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span data-testid="dashboard-scope-tenant-pill" className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-slate-700">
                            Tenant: {tenant?.name ?? 'Practice'}
                        </span>
                        <span data-testid="dashboard-scope-branch-pill" className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-slate-700">
                            Scope: {scope?.branch_name ?? branch?.name ?? 'Main Branch'}
                        </span>
                        <span data-testid="dashboard-scope-role-pill" className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-slate-700">
                            Role: {formatRoleLabel(resolvedRole)}
                        </span>
                    </div>

                    {scope && (
                        <div className="flex flex-wrap items-center gap-2" data-testid="dashboard-scope-switcher">
                            {scope.can_toggle_tenant_scope && (
                                <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
                                    <button
                                        type="button"
                                        data-testid="scope-btn-branch"
                                        onClick={() => handleScopeChange('branch', scope.branch_id ?? branch?.id ?? branches[0]?.id)}
                                        className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                                            scope.mode === 'branch'
                                                ? 'bg-[#122a50] text-white'
                                                : 'text-slate-600 hover:bg-slate-50'
                                        }`}
                                    >
                                        Active Branch
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="scope-btn-tenant"
                                        onClick={() => handleScopeChange('tenant')}
                                        className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                                            scope.mode === 'tenant'
                                                ? 'bg-[#122a50] text-white'
                                                : 'text-slate-600 hover:bg-slate-50'
                                        }`}
                                    >
                                        All Clinic Branches
                                    </button>
                                </div>
                            )}
                            {branches.length > 0 && (
                                <select
                                    aria-label="Filter dashboard by branch"
                                    data-testid="dashboard-branch-filter"
                                    value={scope.mode === 'tenant' ? 'all' : String(scope.branch_id ?? branch?.id ?? branches[0]?.id ?? '')}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        if (val === 'all') {
                                            handleScopeChange('tenant');
                                        } else {
                                            handleScopeChange('branch', Number(val));
                                        }
                                    }}
                                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700"
                                >
                                    {scope.can_toggle_tenant_scope && <option value="all">All Clinic Branches</option>}
                                    {branches.map((b) => (
                                        <option key={b.id} value={String(b.id)}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            )}
                        </div>
                    )}
                </div>

                {isReadOnly && (
                    <AdminModuleNav
                        activeModule="dashboard"
                        seatGovernance={seatGovernance}
                        showSeatGovernance={false}
                        adminPermissions={adminPermissions}
                        isReadOnly={isReadOnly}
                    />
                )}

                {dashboard?.onboarding && (
                    <ClinicOnboardingWizard
                        onboarding={dashboard.onboarding}
                        clinicName={tenant?.name || 'Practice'}
                    />
                )}

                {/* Enterprise Quick Actions Bar */}
                <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-2">
                        <i className="bi bi-lightning-charge-fill text-amber-500" />
                        <span>Clinic Administration &amp; Operational Controls</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                        <Link
                            href="/app/admin/staff"
                            data-testid="quick-action-invite-team"
                            className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-center no-underline flex flex-col items-center gap-1.5"
                        >
                            <i className="bi bi-person-plus text-indigo-600 text-lg" />
                            <span className="text-xs font-bold text-slate-800">Invite Member</span>
                        </Link>
                        <Link
                            href="/app/admin/doctors"
                            data-testid="quick-action-verify-doctors"
                            className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-center no-underline flex flex-col items-center gap-1.5"
                        >
                            <i className="bi bi-patch-check text-emerald-600 text-lg" />
                            <span className="text-xs font-bold text-slate-800">Verify Doctors</span>
                        </Link>
                        <Link
                            href="/app/admin/branches"
                            data-testid="quick-action-manage-branches"
                            className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-center no-underline flex flex-col items-center gap-1.5"
                        >
                            <i className="bi bi-building text-slate-700 text-lg" />
                            <span className="text-xs font-bold text-slate-800">Manage Branches</span>
                        </Link>
                        <Link
                            href="/app/admin/schedules"
                            data-testid="quick-action-configure-schedules"
                            className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-center no-underline flex flex-col items-center gap-1.5"
                        >
                            <i className="bi bi-calendar-week text-blue-600 text-lg" />
                            <span className="text-xs font-bold text-slate-800">Schedules</span>
                        </Link>
                        <Link
                            href="/app/reception"
                            data-testid="quick-action-open-reception"
                            className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-center no-underline flex flex-col items-center gap-1.5"
                        >
                            <i className="bi bi-people text-purple-600 text-lg" />
                            <span className="text-xs font-bold text-slate-800">Live Reception</span>
                        </Link>
                        <Link
                            href="/app/billing"
                            data-testid="quick-action-open-billing"
                            className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition text-center no-underline flex flex-col items-center gap-1.5"
                        >
                            <i className="bi bi-cash-stack text-teal-600 text-lg" />
                            <span className="text-xs font-bold text-slate-800">Billing &amp; POS</span>
                        </Link>
                    </div>
                </div>

                {!dashboard ? (
                    <div
                        data-testid="dashboard-data-error"
                        className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-3"
                    >
                        <div className="space-y-1">
                            <div className="font-bold text-sm">Dashboard metrics could not be loaded</div>
                            <p className="text-rose-800">
                                Real-time operational totals are temporarily unavailable rather than displaying placeholder zero values.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => router.reload()}
                            className="px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold"
                        >
                            Retry Load
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Top Operational Summary Grid */}
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                            {/* 1. Today's Appointments */}
                            <section
                                data-testid="card-appointments-summary"
                                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                            Today&apos;s Appointments
                                        </span>
                                        <i className="bi bi-calendar2-check text-indigo-600 text-lg" aria-hidden="true" />
                                    </div>
                                    <div className="mt-2 flex items-baseline gap-2">
                                        <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                                            {appts?.today_total ?? 0}
                                        </span>
                                        <span className="text-xs text-slate-500">scheduled today</span>
                                    </div>
                                    <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                                        <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5">
                                            <span className="font-bold text-emerald-800">{appts?.confirmed ?? 0}</span> Confirmed
                                        </div>
                                        <div className="rounded-lg bg-amber-50 px-2.5 py-1.5">
                                            <span className="font-bold text-amber-800">{appts?.pending_confirmation ?? 0}</span> Pending
                                        </div>
                                        <div className="rounded-lg bg-blue-50 px-2.5 py-1.5">
                                            <span className="font-bold text-blue-800">{appts?.in_clinic ?? 0}</span> In Clinic
                                        </div>
                                        <div className="rounded-lg bg-slate-100 px-2.5 py-1.5">
                                            <span className="font-bold text-slate-800">{appts?.upcoming_7_days ?? 0}</span> Next 7d
                                        </div>
                                    </div>
                                </div>
                                <Link
                                    href="/app/calendar"
                                    className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-[#122a50] hover:underline no-underline"
                                >
                                    <span>Open Appointment Calendar</span>
                                    <i className="bi bi-arrow-right" />
                                </Link>
                            </section>

                            {/* 2. Live Queue & Waiting Room */}
                            <section
                                data-testid="card-queue-summary"
                                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                            Live Waiting-Room Queue
                                        </span>
                                        <i className="bi bi-people text-sky-600 text-lg" aria-hidden="true" />
                                    </div>

                                    {queue?.entitled === false ? (
                                        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                                            <div className="font-bold text-slate-800">Pro Plan Feature</div>
                                            <p className="mt-1 text-[11px]">
                                                Live chairside queue management unlocks with Clinic Pro plans.
                                            </p>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="mt-2 flex items-baseline gap-2">
                                                <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                                                    {queue?.active_tickets ?? 0}
                                                </span>
                                                <span className="text-xs text-slate-500">active patients</span>
                                            </div>
                                            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                                                <div className="rounded-lg bg-amber-50 px-2.5 py-1.5">
                                                    <span className="font-bold text-amber-800">{queue?.waiting ?? 0}</span> Waiting
                                                </div>
                                                <div className="rounded-lg bg-sky-50 px-2.5 py-1.5">
                                                    <span className="font-bold text-sky-800">{queue?.in_consultation ?? 0}</span> Serving
                                                </div>
                                                <div className="rounded-lg bg-emerald-50 px-2.5 py-1.5">
                                                    <span className="font-bold text-emerald-800">{queue?.completed_today ?? 0}</span> Served
                                                </div>
                                                <div className="rounded-lg bg-slate-100 px-2.5 py-1.5">
                                                    <span className="font-bold text-slate-800">{queue?.walk_ins_today ?? 0}</span> Walk-Ins
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>
                                {queue?.entitled !== false && (
                                    <Link
                                        href="/app/staff/dashboard"
                                        className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-[#122a50] hover:underline no-underline"
                                    >
                                        <span>Open Live Queue Desk</span>
                                        <i className="bi bi-arrow-right" />
                                    </Link>
                                )}
                            </section>

                            {/* 3. Collections & Balances */}
                            <section
                                data-testid="card-collections-summary"
                                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                            Collections &amp; Balances
                                        </span>
                                        <i className="bi bi-cash-coin text-emerald-600 text-lg" aria-hidden="true" />
                                    </div>

                                    {collections?.entitled === false ? (
                                        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                                            <div className="font-bold text-slate-800">Pro Plan Feature</div>
                                            <p className="mt-1 text-[11px]">
                                                Billing totals, collections, and package ledgers require Clinic Pro.
                                            </p>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="mt-2">
                                                <div className="text-2xl font-extrabold text-emerald-700 tabular-nums">
                                                    {formatMoney(collections?.today_collected ?? 0, currency)}
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                    Collected today ({collections?.today_transactions_count ?? 0} payment(s))
                                                </div>
                                            </div>
                                            <div className="mt-3 space-y-1.5 text-[11px]">
                                                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                                                    <span className="text-slate-600">Month-to-Date</span>
                                                    <span className="tabular-nums font-bold text-slate-900">
                                                        {formatMoney(collections?.month_collected ?? 0, currency)}
                                                    </span>
                                                </div>
                                                <div className="flex items-center justify-between rounded-lg bg-amber-50 px-2.5 py-1.5">
                                                    <span className="text-amber-900">
                                                        Open Balances ({collections?.open_invoices_count ?? 0})
                                                    </span>
                                                    <span className="tabular-nums font-bold text-amber-900">
                                                        {formatMoney(collections?.outstanding_balance ?? 0, currency)}
                                                    </span>
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>
                                {collections?.entitled !== false && (
                                    <Link
                                        href="/app/admin/reports"
                                        className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-[#122a50] hover:underline no-underline"
                                    >
                                        <span>Open Financial Reports</span>
                                        <i className="bi bi-arrow-right" />
                                    </Link>
                                )}
                            </section>

                            {/* 4. Pending Follow-Ups & Recalls */}
                            <section
                                data-testid="card-followups-summary"
                                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                            Follow-Ups &amp; Recalls
                                        </span>
                                        <i className="bi bi-arrow-repeat text-teal-600 text-lg" aria-hidden="true" />
                                    </div>
                                    <div className="mt-2 flex items-baseline gap-2">
                                        <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                                            {followUps?.pending_total ?? 0}
                                        </span>
                                        <span className="text-xs text-slate-500">open recalls</span>
                                    </div>
                                    <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] text-slate-600">
                                        <div className="rounded-lg bg-rose-50 px-2.5 py-1.5">
                                            <span className="font-bold text-rose-800">{followUps?.overdue ?? 0}</span> Overdue
                                        </div>
                                        <div className="rounded-lg bg-amber-50 px-2.5 py-1.5">
                                            <span className="font-bold text-amber-800">{followUps?.due_today ?? 0}</span> Due Today
                                        </div>
                                        <div className="col-span-2 rounded-lg bg-slate-100 px-2.5 py-1.5">
                                            <span className="font-bold text-slate-800">
                                                {followUps?.unconfirmed_appointments ?? 0}
                                            </span>{' '}
                                            Unconfirmed bookings (next 7 days)
                                        </div>
                                    </div>
                                </div>
                                <Link
                                    href="/app/follow-ups"
                                    className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-[#122a50] hover:underline no-underline"
                                >
                                    <span>Open Follow-Up Center</span>
                                    <i className="bi bi-arrow-right" />
                                </Link>
                            </section>
                        </div>

                        {/* Middle Row: Doctors & Operational Staffing + Administrative Alerts */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                            {/* 5. Available Doctors & Operational Staffing */}
                            <section
                                data-testid="card-doctors-summary"
                                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-3 gap-2">
                                        <div>
                                            <h2 className="text-sm font-bold text-slate-900">
                                                Doctors &amp; Workforce Readiness
                                            </h2>
                                            <p className="text-[11px] text-slate-500">
                                                {staff?.verified_doctors ?? 0} verified doctor(s) · {staff?.active_staff ?? 0} support staff in scope
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-3 shrink-0">
                                            <Link
                                                href="/app/admin/schedules"
                                                className="text-xs font-bold text-indigo-700 hover:underline no-underline"
                                            >
                                                Schedules →
                                            </Link>
                                            <Link
                                                href="/app/admin/doctors"
                                                className="text-xs font-bold text-[#122a50] hover:underline no-underline"
                                            >
                                                Doctors →
                                            </Link>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-3 gap-2 my-3 text-center text-[11px]">
                                        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2">
                                            <div className="text-lg font-extrabold text-emerald-800 tabular-nums">
                                                {staff?.available_doctors_now ?? 0}
                                            </div>
                                            <div className="font-semibold text-emerald-700">Available</div>
                                        </div>
                                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-2">
                                            <div className="text-lg font-extrabold text-amber-800 tabular-nums">
                                                {(staff?.busy_or_on_break_doctors ?? 0) + (staff?.on_leave_today_doctors ?? 0)}
                                            </div>
                                            <div className="font-semibold text-amber-700">Busy / Leave</div>
                                        </div>
                                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2">
                                            <div className="text-lg font-extrabold text-slate-800 tabular-nums">
                                                {staff?.unverified_doctors ?? 0}
                                            </div>
                                            <div className="font-semibold text-slate-600">Unverified PRC</div>
                                        </div>
                                    </div>

                                    {staff?.preview && staff.preview.length > 0 ? (
                                        <ul className="divide-y divide-slate-100 text-xs">
                                            {staff.preview.map((doc) => (
                                                <li key={doc.user_id} className="py-2 flex items-center justify-between gap-2">
                                                    <div className="min-w-0">
                                                        <div className="font-bold text-slate-900 truncate">{doc.name}</div>
                                                        <div className="text-[11px] text-slate-500 truncate">
                                                            {doc.specialization}
                                                            {doc.chair_assignment ? ` · ${doc.chair_assignment}` : ''}
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {!doc.is_verified && (
                                                            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">
                                                                Unverified
                                                            </span>
                                                        )}
                                                        <span
                                                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                doc.queue_status === 'available'
                                                                    ? 'bg-emerald-100 text-emerald-800'
                                                                    : doc.queue_status === 'on_leave'
                                                                      ? 'bg-rose-100 text-rose-800'
                                                                      : 'bg-slate-100 text-slate-600'
                                                            }`}
                                                        >
                                                            {doc.queue_status.replace('_', ' ')}
                                                        </span>
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <p className="py-4 text-center text-xs text-slate-400 italic">
                                            No active dentists assigned in the selected scope.
                                        </p>
                                    )}
                                </div>
                                <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                                    <span className="text-slate-500">
                                        {staff?.total_active_in_scope ?? 0} total active workforce member(s)
                                        {(staff?.pending_invitations ?? 0) > 0
                                            ? ` · ${staff?.pending_invitations} pending invite(s)`
                                            : ''}
                                    </span>
                                    <Link
                                        href="/app/admin/staff"
                                        className="font-bold text-[#122a50] hover:underline no-underline"
                                    >
                                        Manage Staff &amp; Branches →
                                    </Link>
                                </div>
                            </section>

                            {/* 6. Administrative Alerts */}
                            <section
                                data-testid="card-admin-alerts"
                                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                                        <div>
                                            <h2 className="text-sm font-bold text-slate-900">Administrative Alerts</h2>
                                            <p className="text-[11px] text-slate-500">
                                                Actionable governance, credentialing, delivery, and capacity notices.
                                            </p>
                                        </div>
                                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 tabular-nums text-xs font-bold">
                                            {alerts.length}
                                        </span>
                                    </div>

                                    {alerts.length === 0 ? (
                                        <div className="py-8 text-center text-xs text-slate-500">
                                            <i className="bi bi-shield-check text-2xl text-emerald-500 block mb-2" />
                                            No urgent administrative alerts in this scope.
                                        </div>
                                    ) : (
                                        <ul className="space-y-2.5 mt-3">
                                            {alerts.map((alert) => (
                                                <li
                                                    key={alert.id}
                                                    className={`rounded-xl border p-3 text-xs flex items-start justify-between gap-3 ${
                                                        alert.severity === 'critical'
                                                            ? 'border-rose-200 bg-rose-50 text-rose-950'
                                                            : alert.severity === 'warning'
                                                              ? 'border-amber-200 bg-amber-50 text-amber-950'
                                                              : 'border-blue-200 bg-blue-50 text-blue-950'
                                                    }`}
                                                >
                                                    <div>
                                                        <div className="font-bold">{alert.title}</div>
                                                        <p className="mt-0.5 text-[11px] opacity-90">{alert.description}</p>
                                                    </div>
                                                    <Link
                                                        href={alert.href}
                                                        className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-800 hover:bg-slate-50 no-underline"
                                                    >
                                                        {alert.action_label}
                                                    </Link>
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                                <div className="mt-3 pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                                    <span className="text-slate-500">{branches.length} operational branch(es) visible</span>
                                    <Link
                                        href="/app/admin/branches"
                                        className="font-bold text-[#122a50] hover:underline no-underline"
                                    >
                                        Manage Branches →
                                    </Link>
                                </div>
                            </section>
                        </div>

                        {/* Bottom Row: Recent Authorized Operational Activity */}
                        <section
                            data-testid="card-recent-activity"
                            className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs"
                        >
                            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                                <div>
                                    <h2 className="text-sm font-bold text-slate-900">Recent Operational Activity</h2>
                                    <p className="text-[11px] text-slate-500">
                                        PHI-scrubbed administrative and security activity within your authorized clinic scope.
                                    </p>
                                </div>
                                <Link
                                    href="/app/audit-logs"
                                    className="text-xs font-bold text-[#122a50] hover:underline no-underline"
                                >
                                    Full Audit Trail →
                                </Link>
                            </div>

                            {activity.length === 0 ? (
                                <p className="py-6 text-center text-xs text-slate-400 italic">
                                    No recent authorized audit events recorded yet.
                                </p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left text-xs border-collapse">
                                        <thead>
                                            <tr className="text-slate-500 font-bold uppercase text-[10px] border-b border-slate-100">
                                                <th className="py-2 pr-4">Activity</th>
                                                <th className="py-2 pr-4">Event Code</th>
                                                <th className="py-2 pr-4">Actor</th>
                                                <th className="py-2 text-right">Recorded</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {activity.map((item) => (
                                                <tr key={item.id}>
                                                    <td className="py-2.5 pr-4 font-semibold text-slate-800">{item.summary}</td>
                                                    <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-500">{item.action}</td>
                                                    <td className="py-2.5 pr-4 text-slate-700">{item.actor_name}</td>
                                                    <td className="py-2.5 text-right text-[11px] text-slate-500 font-mono">
                                                        {item.occurred_at ? new Date(item.occurred_at).toLocaleString() : '—'}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>
                    </>
                )}
            </div>
        </AppShellLayout>
    );
}
