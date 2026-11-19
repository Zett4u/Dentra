import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { extractAxiosError } from '@/lib/httpErrors';
import {
    formatMoney,
    type AdminBaseProps,
    type FoundationExport,
    type ReportsWorkspaceData,
} from '@/Components/Admin/types';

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

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Authorized Management Reports"
                subtitle="Canonical operational performance, void-excluded revenue collections, follow-up compliance, and authorized cryptographic data exports."
                actions={
                    canExport ? (
                        <button
                            type="button"
                            disabled={requestingExport}
                            data-testid="btn-request-export"
                            onClick={handleRequestExport}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50 w-full sm:w-auto"
                        >
                            <i className="bi bi-cloud-arrow-down-fill" />
                            <span>{requestingExport ? 'Encrypting Archive...' : 'Generate Encrypted Export'}</span>
                        </button>
                    ) : null
                }
            />

            <div className="space-y-5 mt-4">
                {scope && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 font-semibold text-slate-700">
                                Scope: {scope.branch_name}
                            </span>
                            {reports?.generated_at && (
                                <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-slate-500 font-mono">
                                    Snapshot: {new Date(reports.generated_at).toLocaleString()}
                                </span>
                            )}
                        </div>

                        {scope.can_toggle_tenant_scope && (
                            <div className="flex items-center gap-2 w-full sm:w-auto">
                                <div className="inline-flex w-full sm:w-auto rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
                                    <button
                                        type="button"
                                        data-testid="reports-scope-branch"
                                        onClick={() => handleScopeChange('branch', scope.branch_id ?? branch?.id ?? branches[0]?.id)}
                                        className={`flex-1 sm:flex-initial px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-8 rounded-lg font-bold transition text-center ${
                                            scope.mode === 'branch' ? 'bg-[#122a50] text-white' : 'text-slate-600 hover:bg-slate-50'
                                        }`}
                                    >
                                        Active Branch
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="reports-scope-tenant"
                                        onClick={() => handleScopeChange('tenant')}
                                        className={`flex-1 sm:flex-initial px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-8 rounded-lg font-bold transition text-center ${
                                            scope.mode === 'tenant' ? 'bg-[#122a50] text-white' : 'text-slate-600 hover:bg-slate-50'
                                        }`}
                                    >
                                        All Clinic Branches
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <AdminModuleNav
                    activeModule="reports"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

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
                            className="px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white font-bold"
                        >
                            Retry Report Load
                        </button>
                    </div>
                ) : (
                    <>
                        {/* Canonical Metrics Summary */}
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4" data-testid="reports-kpi-grid">
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Appointments Today</div>
                                <div className="mt-1 text-3xl font-extrabold text-slate-900 font-mono">
                                    {overview.appointments.today_total}
                                </div>
                                <div className="mt-2 text-xs text-slate-600">
                                    {overview.appointments.completed} completed · {overview.appointments.upcoming_7_days} upcoming 7d
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Collections MTD (Net)</div>
                                {reports.entitlements.has_billing ? (
                                    <>
                                        <div className="mt-1 text-2xl font-extrabold text-emerald-700 font-mono">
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

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Follow-Up Compliance</div>
                                <div className="mt-1 text-3xl font-extrabold text-slate-900 font-mono">
                                    {overview.follow_ups.pending_total}
                                </div>
                                <div className="mt-2 text-xs text-rose-700 font-semibold">
                                    {overview.follow_ups.overdue} overdue · {overview.follow_ups.due_today} due today
                                </div>
                            </div>

                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs">
                                <div className="text-[11px] font-bold uppercase text-slate-500">Email Delivery (30d)</div>
                                <div className="mt-1 flex items-baseline gap-2">
                                    <span className="text-3xl font-extrabold text-slate-900 font-mono">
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
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                            <div className="px-5 py-4 border-b border-slate-100">
                                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Branch Operational Breakdown ({reports.branch_breakdown.length})
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Real-time totals scoped strictly to branches you are authorized to govern.
                                </p>
                            </div>
                            <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                                <table className="w-full text-left text-xs border-collapse min-w-[600px]" data-testid="reports-branch-table">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                            <th className="py-3 px-4">Branch</th>
                                            <th className="py-3 px-4 text-center">Workforce</th>
                                            <th className="py-3 px-4 text-center">Appts Today</th>
                                            <th className="py-3 px-4 text-center">Active Queue</th>
                                            <th className="py-3 px-4 text-center">Open Recalls</th>
                                            <th className="py-3 px-4 text-right">Collected MTD</th>
                                            <th className="py-3 px-4 text-right">Open Balance</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {reports.branch_breakdown.map((row) => (
                                            <tr key={row.branch_id} className="hover:bg-slate-50/50">
                                                <td className="py-3.5 px-4 font-bold text-slate-900">{row.branch_name}</td>
                                                <td className="py-3.5 px-4 text-center font-mono">{row.active_workforce}</td>
                                                <td className="py-3.5 px-4 text-center font-mono">{row.today_appointments}</td>
                                                <td className="py-3.5 px-4 text-center font-mono">
                                                    {row.active_queue !== null ? row.active_queue : 'Pro only'}
                                                </td>
                                                <td className="py-3.5 px-4 text-center font-mono">{row.pending_follow_ups}</td>
                                                <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-700">
                                                    {row.month_collected !== null ? formatMoney(row.month_collected, currency) : 'Pro only'}
                                                </td>
                                                <td className="py-3.5 px-4 text-right font-mono text-amber-800">
                                                    {row.outstanding_balance !== null ? formatMoney(row.outstanding_balance, currency) : 'Pro only'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* Authorized Cryptographic Archive Exports */}
                        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs" id="exports">
                            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                                <div>
                                    <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                        Cryptographic Clinic Archives ({exports.length})
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        AES-encrypted ZIP bundles verified by SHA-256 checksum. Available strictly to Clinic Owners &amp; Clinic Administrators on Pro/active export plans.
                                    </p>
                                </div>
                            </div>

                            {!canExport ? (
                                <div className="p-5 text-xs text-slate-600 bg-slate-50">
                                    Cryptographic data exports are restricted by your role scope or current plan entitlements.
                                </div>
                            ) : (
                                <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                                    <table className="w-full text-left text-xs border-collapse min-w-[500px]" data-testid="exports-table">
                                        <thead>
                                            <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                                <th className="py-3 px-4">Archive ID</th>
                                                <th className="py-3 px-4">Status</th>
                                                <th className="py-3 px-4">SHA-256 Checksum</th>
                                                <th className="py-3 px-4">Requested At</th>
                                                <th className="py-3 px-4 text-right">Download</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {exports.length === 0 ? (
                                                <tr>
                                                    <td colSpan={5} className="py-8 text-center text-slate-400 italic">
                                                        No clinic exports generated yet.
                                                    </td>
                                                </tr>
                                            ) : (
                                                exports.map((exp) => (
                                                    <tr key={exp.id} className="hover:bg-slate-50/50">
                                                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                                                            EXP-{exp.id}
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            <span
                                                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                    exp.status === 'completed'
                                                                        ? 'bg-emerald-100 text-emerald-800'
                                                                        : 'bg-amber-100 text-amber-800'
                                                                }`}
                                                            >
                                                                {exp.status}
                                                            </span>
                                                        </td>
                                                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                                                            {exp.checksum ? `${exp.checksum.slice(0, 16)}...` : 'Pending'}
                                                        </td>
                                                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-500">
                                                            {exp.created_at ? new Date(exp.created_at).toLocaleString() : '—'}
                                                        </td>
                                                        <td className="py-3.5 px-4 text-right">
                                                            {exp.status === 'completed' && (
                                                                <a
                                                                    href={exp.download_url}
                                                                    data-testid={`btn-download-export-${exp.id}`}
                                                                    className="inline-flex items-center justify-center min-h-[44px] md:min-h-8 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs no-underline"
                                                                >
                                                                    Download Archive
                                                                </a>
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </>
                )}
            </div>
        </AppShellLayout>
    );
}
