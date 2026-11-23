import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer, MobileRecordCard } from '@/Components/framework';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { extractAxiosError } from '@/lib/httpErrors';
import {
    formatMoney,
    type AdminBaseProps,
    type FoundationExport,
    type ReportsWorkspaceData,
} from '@/Components/Admin/types';

type BranchBreakdownRow = ReportsWorkspaceData['branch_breakdown'][number];

interface AdminReportsProps extends AdminBaseProps {
    reports?: ReportsWorkspaceData | null;
    scope?: {
        mode: 'branch' | 'tenant';
        branch_id: number | null;
        branch_name: string;
        can_toggle_tenant_scope: boolean;
    } | null;
    exports?: FoundationExport[];
}

export default function AdminReports({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    reports = null,
    scope = null,
    branches = [],
    exports = [],
    seatGovernance = null,
}: AdminReportsProps) {
    const isReadOnly = effectiveAccess?.is_read_only ?? false;
    const canExport = Boolean(adminPermissions?.can_export_data);
    const [requestingExport, setRequestingExport] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const handleScopeChange = (nextMode: 'branch' | 'tenant', nextBranchId?: number) => {
        const params: Record<string, string | number> = { scope: nextMode };
        if (nextMode === 'branch' && nextBranchId) {
            params.branch_id = nextBranchId;
        }
        router.get('/app/admin/reports', params, {
            preserveState: true,
            preserveScroll: true,
        });
    };

    const handleRequestExport = async () => {
        setRequestingExport(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/exports');
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Cryptographic archive export generated.');
                router.reload({ only: ['exports'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to generate cryptographic clinic archive.'));
        } finally {
            setRequestingExport(false);
        }
    };

    const overview = reports?.overview;
    const currency = reports?.currency ?? tenant?.currency ?? 'PHP';

    const branchColumns = useMemo<DataTableColumn<BranchBreakdownRow>[]>(
        () => [
            {
                key: 'branch_name',
                header: 'Branch',
                kind: 'text',
                sortValue: (row) => row.branch_name,
                render: (row) => <span className="font-semibold text-slate-900">{row.branch_name}</span>,
            },
            {
                key: 'active_workforce',
                header: 'Workforce',
                kind: 'number',
                sortValue: (row) => row.active_workforce,
                render: (row) => row.active_workforce.toLocaleString(),
            },
            {
                key: 'today_appointments',
                header: 'Appts Today',
                kind: 'number',
                sortValue: (row) => row.today_appointments,
                render: (row) => row.today_appointments.toLocaleString(),
            },
            {
                key: 'active_queue',
                header: 'Active Queue',
                kind: 'number',
                sortValue: (row) => row.active_queue ?? -1,
                render: (row) =>
                    row.active_queue !== null ? (
                        row.active_queue.toLocaleString()
                    ) : (
                        <StatusBadge tone="neutral" size="sm">
                            Pro only
                        </StatusBadge>
                    ),
            },
            {
                key: 'pending_follow_ups',
                header: 'Open Recalls',
                kind: 'number',
                sortValue: (row) => row.pending_follow_ups,
                render: (row) => row.pending_follow_ups.toLocaleString(),
            },
            {
                key: 'month_collected',
                header: 'Collected MTD',
                kind: 'currency',
                sortValue: (row) => row.month_collected ?? -1,
                cellClassName: 'font-semibold text-emerald-700',
                render: (row) =>
                    row.month_collected !== null ? (
                        formatMoney(row.month_collected, currency)
                    ) : (
                        <span className="text-xs font-normal text-slate-400">Pro only</span>
                    ),
            },
            {
                key: 'outstanding_balance',
                header: 'Open Balance',
                kind: 'currency',
                sortValue: (row) => row.outstanding_balance ?? -1,
                cellClassName: 'text-amber-800',
                render: (row) =>
                    row.outstanding_balance !== null ? (
                        formatMoney(row.outstanding_balance, currency)
                    ) : (
                        <span className="text-xs font-normal text-slate-400">Pro only</span>
                    ),
            },
        ],
        [currency]
    );

    const exportColumns = useMemo<DataTableColumn<FoundationExport>[]>(
        () => [
            {
                key: 'id',
                header: 'Archive ID',
                kind: 'text',
                sortValue: (exp) => exp.id,
                render: (exp) => (
                    <span className="font-mono text-xs font-semibold text-slate-900">EXP-{exp.id}</span>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (exp) => exp.status,
                render: (exp) => <StatusBadge status={exp.status} dot size="sm" />,
            },
            {
                key: 'checksum',
                header: 'SHA-256 Checksum',
                kind: 'text',
                render: (exp) => (
                    <span className="font-mono text-xs text-slate-500">
                        {exp.checksum ? `${exp.checksum.slice(0, 16)}...` : 'Pending'}
                    </span>
                ),
            },
            {
                key: 'created_at',
                header: 'Requested At',
                kind: 'datetime',
                sortValue: (exp) => exp.created_at ?? '',
                render: (exp) => (
                    <span className="text-xs text-slate-600">
                        {exp.created_at ? new Date(exp.created_at).toLocaleString() : '—'}
                    </span>
                ),
            },
            {
                key: 'actions',
                header: 'Download',
                kind: 'actions',
                render: (exp) =>
                    exp.status === 'completed' ? (
                        <RowActionsCell>
                            <a
                                href={exp.download_url}
                                data-testid={`btn-download-export-${exp.id}`}
                                className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#122a50] shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 no-underline"
                            >
                                <i className="bi bi-download text-xs" aria-hidden="true" />
                                <span>Download Archive</span>
                            </a>
                        </RowActionsCell>
                    ) : null,
            },
        ],
        []
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-reports"
            title="Management Reports"
        >
            <Head title="Management Reports · Clinic Admin · DENTRA" />

            <PageContainer testId="reports-root" className="space-y-5 min-w-0 max-w-full print-landscape" data-print-orientation="landscape">
                {/* Print-Only Formal Management Report Header (A4 Landscape) */}
                <div
                    data-testid="printable-reports-header"
                    className="hidden print:block print-avoid-break border-b-2 border-[#122a50] pb-3 mb-4"
                >
                    <div className="flex items-start justify-between gap-4">
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
                                {tenant?.name || 'Dental Clinic'} &bull; Management Operations Report
                            </p>
                            <h1 className="text-xl font-black text-[#122a50] tracking-tight">
                                Authorized Clinic Management Report
                            </h1>
                            <p className="text-xs text-slate-600 mt-0.5">
                                Scope: <strong>{scope?.branch_name || branch?.name || 'Clinic-Wide'}</strong>
                                {reports?.generated_at ? ` · Snapshot: ${new Date(reports.generated_at).toLocaleString('en-PH')}` : ''}
                            </p>
                        </div>
                        <div className="text-right text-[11px] text-slate-600 shrink-0">
                            <div>
                                Printed:{' '}
                                <strong className="text-slate-900">
                                    {new Date().toLocaleString('en-PH', {
                                        year: 'numeric',
                                        month: 'short',
                                        day: '2-digit',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    })}
                                </strong>
                            </div>
                            {auth?.user?.name && (
                                <div>Prepared by: <strong>{auth.user.name}</strong></div>
                            )}
                        </div>
                    </div>
                </div>

                <header className="no-print print:hidden rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
                    <nav
                        aria-label="Clinic Administration Breadcrumb"
                        data-testid="admin-breadcrumb"
                        className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100 text-xs"
                    >
                        <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                            <Link
                                href="/app/admin"
                                data-testid="breadcrumb-admin-home"
                                className="inline-flex items-center gap-1.5 font-semibold text-[#122a50] hover:underline no-underline shrink-0"
                            >
                                <i className="bi bi-grid" aria-hidden="true" />
                                <span>Admin Overview</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="font-bold text-slate-800 truncate">Management Reports</span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                            {seatGovernance && (
                                <span
                                    data-testid="admin-nav-plan-summary"
                                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-600 tabular-nums"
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
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition no-underline"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Back to Overview</span>
                            </Link>
                        </div>
                    </nav>

                    <div className="no-print print:hidden flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pt-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            {scope?.can_toggle_tenant_scope && (
                                <div className="inline-flex w-full sm:w-auto rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
                                    <button
                                        type="button"
                                        data-testid="reports-scope-branch"
                                        onClick={() => handleScopeChange('branch', scope.branch_id ?? branch?.id ?? branches[0]?.id)}
                                        className={`flex-1 sm:flex-initial px-3 py-1.5 min-h-[44px] md:min-h-8 rounded-lg font-bold transition text-center cursor-pointer ${scope.mode === 'branch' ? 'bg-[#122a50] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                                            }`}
                                    >
                                        Active Branch
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="reports-scope-tenant"
                                        onClick={() => handleScopeChange('tenant')}
                                        className={`flex-1 sm:flex-initial px-3 py-1.5 min-h-[44px] md:min-h-8 rounded-lg font-bold transition text-center cursor-pointer ${scope.mode === 'tenant' ? 'bg-[#122a50] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                                            }`}
                                    >
                                        All Clinic Branches
                                    </button>
                                </div>
                            )}
                            {scope && (
                                <span className="hidden md:inline-flex px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 font-semibold text-slate-700">
                                    Scope: {scope.branch_name}
                                </span>
                            )}
                            {reports?.generated_at && (
                                <span className="hidden lg:inline-flex px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-500 tabular-nums">
                                    Snapshot: {new Date(reports.generated_at).toLocaleString()}
                                </span>
                            )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 w-full sm:w-auto">
                            <button
                                type="button"
                                data-testid="btn-print-report"
                                onClick={() => window.print()}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-semibold text-xs rounded-xl shadow-2xs transition w-full sm:w-auto cursor-pointer"
                            >
                                <i className="bi bi-printer" aria-hidden="true" />
                                <span>Print Report</span>
                            </button>
                            {canExport && (
                                <button
                                    type="button"
                                    disabled={requestingExport}
                                    data-testid="btn-request-export"
                                    onClick={handleRequestExport}
                                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-[#1a3a6c] text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50 w-full sm:w-auto cursor-pointer"
                                >
                                    <i className={`bi ${requestingExport ? 'bi-arrow-repeat animate-spin' : 'bi-cloud-arrow-down-fill'}`} aria-hidden="true" />
                                    <span>{requestingExport ? 'Exporting...' : 'Export'}</span>
                                </button>
                            )}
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

                {!reports || !overview ? (
                    <div
                        data-testid="reports-data-error"
                        className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-3"
                    >
                        <div className="space-y-1">
                            <div className="font-bold text-sm">Management report dataset failed to load</div>
                            <p className="text-rose-800">
                                Figures are suppressed whenever the reporting query is unavailable so financial metrics are never reported as zero in error.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => router.reload()}
                            className="px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold cursor-pointer"
                        >
                            Retry Report Load
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Canonical Metrics Summary */}
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 print:grid-cols-4 gap-4" data-testid="reports-kpi-grid">
                            <div className="print-summary-card print-avoid-break bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Appointments Today</div>
                                <div className="mt-1 text-3xl font-extrabold text-slate-900 tabular-nums">
                                    {overview.appointments.today_total}
                                </div>
                                <div className="mt-2 text-xs text-slate-600">
                                    {overview.appointments.completed} completed · {overview.appointments.upcoming_7_days} upcoming 7d
                                </div>
                            </div>

                            <div className="print-summary-card print-avoid-break bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Collections MTD (Net)</div>
                                {reports.entitlements.has_billing ? (
                                    <>
                                        <div className="mt-1 text-2xl font-extrabold text-emerald-700 tabular-nums">
                                            {formatMoney(overview.collections.month_collected, currency)}
                                        </div>
                                        <div className="mt-2 text-xs text-slate-600">
                                            Open balances: {formatMoney(overview.collections.outstanding_balance, currency)} ({overview.collections.open_invoices_count})
                                        </div>
                                    </>
                                ) : (
                                    <div className="mt-2 text-xs text-slate-500">
                                        Billing reports require a Clinic Pro plan entitlement.
                                    </div>
                                )}
                            </div>

                            <div className="print-summary-card print-avoid-break bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Follow-Up Compliance</div>
                                <div className="mt-1 text-3xl font-extrabold text-slate-900 tabular-nums">
                                    {overview.follow_ups.pending_total}
                                </div>
                                <div className="mt-2 text-xs text-rose-700 font-semibold">
                                    {overview.follow_ups.overdue} overdue · {overview.follow_ups.due_today} due today
                                </div>
                            </div>

                            <div className="print-summary-card print-avoid-break bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Email Delivery (30d)</div>
                                <div className="mt-1 flex items-baseline gap-2">
                                    <span className="text-3xl font-extrabold text-slate-900 tabular-nums">
                                        {reports.notification_health.sent_30d}
                                    </span>
                                    <span className="text-xs text-slate-500">sent</span>
                                </div>
                                <div className="mt-2 text-xs text-slate-600">
                                    {reports.notification_health.failed_30d} failed delivery attempt(s)
                                </div>
                            </div>
                        </div>

                        {/* Branch Breakdown Table */}
                        <DataTable<BranchBreakdownRow>
                            caption="Branch Operational Breakdown"
                            columns={branchColumns}
                            data={reports.branch_breakdown}
                            getRowKey={(row) => String(row.branch_id)}
                            density="compact"
                            testId="reports-branch-table"
                            className="rounded-2xl print:overflow-visible print:shadow-none"
                            mobileCard={(row) => (
                                <MobileRecordCard
                                    testId={`branch-breakdown-card-${row.branch_id}`}
                                    title={row.branch_name}
                                    subtitle={`${row.active_workforce} Workforce • ${row.today_appointments} Appts Today`}
                                    amount={row.month_collected !== null ? formatMoney(row.month_collected, currency) : 'Pro only'}
                                    amountLabel="MTD Collected"
                                    fields={[
                                        { label: 'Open Recalls', value: row.pending_follow_ups },
                                        { label: 'Active Queue', value: row.active_queue ?? 'Pro only' },
                                        { label: 'Open Balance', value: row.outstanding_balance !== null ? formatMoney(row.outstanding_balance, currency) : 'Pro only' },
                                    ]}
                                />
                            )}
                            clientPagination={{
                                initialPageSize: 100,
                                pageSizeOptions: [10, 25, 50, 100],
                                itemLabel: 'branches',
                            }}
                            toolbar={
                                <div className="border-b border-slate-100 px-4 py-4 sm:px-6">
                                    <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                        Branch Operational Breakdown ({reports.branch_breakdown.length})
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Real-time totals scoped strictly to branches you are authorized to govern.
                                    </p>
                                </div>
                            }
                            emptyState={{
                                icon: 'bi-building',
                                title: 'No branch data available',
                                description: 'No authorized branches were found in the current reporting scope.',
                            }}
                        />

                        {/* Authorized Cryptographic Archive Exports (Interactive Download Section — Hidden in Print) */}
                        <div className="no-print print:hidden" id="exports">
                            {!canExport ? (
                                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                                    <div className="px-5 py-4 border-b border-slate-100">
                                        <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                            Cryptographic Clinic Archives ({exports.length})
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            AES-encrypted ZIP bundles verified by SHA-256 checksum. Available strictly to Clinic Owners &amp; Clinic Administrators on Pro/active export plans.
                                        </p>
                                    </div>
                                    <div className="p-5 text-xs text-slate-600 bg-slate-50">
                                        Cryptographic data exports are restricted by your role scope or current plan entitlements.
                                    </div>
                                </div>
                            ) : (
                                <DataTable<FoundationExport>
                                    caption="Cryptographic Clinic Archives"
                                    columns={exportColumns}
                                    data={exports}
                                    getRowKey={(exp) => String(exp.id)}
                                    density="compact"
                                    testId="exports-table"
                                    className="rounded-2xl"
                                    mobileCard={(exp) => (
                                        <MobileRecordCard
                                            testId={`export-mobile-card-${exp.id}`}
                                            title={`Archive #${exp.id}`}
                                            subtitle={`${exp.branch_name || 'Clinic Data'} • ${exp.created_at || 'Recent'}`}
                                            badge={
                                                <StatusBadge size="sm" tone={exp.status === 'completed' ? 'success' : exp.status === 'failed' ? 'danger' : 'info'}>
                                                    {exp.status.toUpperCase()}
                                                </StatusBadge>
                                            }
                                            fields={[
                                                { label: 'Checksum', value: exp.checksum ? exp.checksum.substring(0, 10) + '...' : 'Verified' },
                                                { label: 'Size', value: exp.file_size_bytes ? `${(exp.file_size_bytes / 1024).toFixed(1)} KB` : 'ZIP bundle' },
                                            ]}
                                            actions={
                                                exp.download_url ? (
                                                    <a
                                                        href={exp.download_url}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#122a50] text-white min-h-[38px] no-underline"
                                                    >
                                                        <i className="bi bi-download text-xs" />
                                                        <span>Download</span>
                                                    </a>
                                                ) : undefined
                                            }
                                        />
                                    )}
                                    clientPagination={{
                                        initialPageSize: 10,
                                        pageSizeOptions: [10, 25, 50, 100],
                                        itemLabel: 'archives',
                                    }}
                                    toolbar={
                                        <div className="border-b border-slate-100 px-4 py-4 sm:px-6">
                                            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                                Cryptographic Clinic Archives ({exports.length})
                                            </h2>
                                            <p className="text-xs text-slate-500 mt-0.5">
                                                AES-encrypted ZIP bundles verified by SHA-256 checksum. Available strictly to Clinic Owners &amp; Clinic Administrators on Pro/active export plans.
                                            </p>
                                        </div>
                                    }
                                    emptyState={{
                                        icon: 'bi-file-earmark-zip',
                                        title: 'No clinic exports generated yet',
                                        description: 'Generate an encrypted clinic backup archive to download a SHA-256 verified bundle.',
                                        actionLabel: requestingExport ? 'Encrypting Archive...' : 'Generate Encrypted Export',
                                        onAction: handleRequestExport,
                                        actionDisabled: requestingExport,
                                    }}
                                />
                            )}
                        </div>

                        {/* Print-Only Management Report Verification Sign-Off */}
                        <div className="hidden print:grid print-signature-block print-avoid-break grid-cols-2 gap-12 pt-8 pb-2">
                            <div className="text-center">
                                <div className="border-b border-slate-800 min-h-[24px]" />
                                <div className="mt-1 text-xs font-bold text-slate-900">
                                    {auth?.user?.name || 'Clinic Administrator'}
                                </div>
                                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                                    Prepared By &bull; Authorized Clinic Administrator
                                </div>
                            </div>
                            <div className="text-center">
                                <div className="border-b border-slate-800 min-h-[24px]" />
                                <div className="mt-1 text-xs font-bold text-slate-900">
                                    Clinic Owner / Medical Director
                                </div>
                                <div className="text-[10px] uppercase tracking-wider text-slate-500">
                                    Reviewed &amp; Verified By &bull; Date: ____________
                                </div>
                            </div>
                        </div>
                    </>
                )}
            </PageContainer>
        </AppShellLayout>
    );
}
