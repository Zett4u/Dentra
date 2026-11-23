import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageContainer, MobileRecordCard } from '@/Components/framework';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, FoundationBranch, FoundationExport } from '@/Components/Admin/types';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';

interface AdminExportsProps extends AdminBaseProps {
    exports?: FoundationExport[];
    branches?: FoundationBranch[];
}

export default function AdminExports({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    exports = [],
    branches = [],
    seatGovernance = null,
}: AdminExportsProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const [isGeneratingExport, setIsGeneratingExport] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [selectedBranchId, setSelectedBranchId] = useState<number>(
        branch?.id ?? (branches && branches.length > 0 ? (branches[0]?.id ?? 0) : 0)
    );

    const handleGenerateExport = async (scope: 'business' | 'branch' = 'business') => {
        setIsGeneratingExport(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const payload: { scope: 'business' | 'branch'; branch_id?: number } = {
                scope,
            };
            if (scope === 'branch' && selectedBranchId) {
                payload.branch_id = selectedBranchId;
            }
            const res = await axios.post('/app/foundation/exports', payload);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Export generated successfully.');
                router.reload({ only: ['exports'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to generate clinic data export.'));
        } finally {
            setIsGeneratingExport(false);
        }
    };

    const filteredExports = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return exports.filter((exp) => {
            if (statusFilter && exp.status.toLowerCase() !== statusFilter) {
                return false;
            }
            if (!needle) return true;
            return (
                `#${exp.id}`.toLowerCase().includes(needle) ||
                String(exp.id).includes(needle) ||
                (exp.scope ?? '').toLowerCase().includes(needle) ||
                (exp.branch_name ?? '').toLowerCase().includes(needle) ||
                (exp.checksum ?? '').toLowerCase().includes(needle)
            );
        });
    }, [exports, searchQuery, statusFilter]);

    const hasActiveFilters = Boolean(searchQuery.trim() || statusFilter);

    const statusOptions = useMemo(() => {
        const unique = Array.from(new Set(exports.map((e) => e.status.toLowerCase())));
        const base = unique.length > 0 ? unique : ['completed', 'processing', 'failed'];
        return base.map((status) => ({
            value: status,
            label: status.charAt(0).toUpperCase() + status.slice(1),
        }));
    }, [exports]);

    const columns = useMemo<DataTableColumn<FoundationExport>[]>(
        () => [
            {
                key: 'id',
                header: 'Export ID',
                kind: 'text',
                sortValue: (exp) => exp.id,
                render: (exp) => (
                    <span className="font-mono text-xs font-semibold text-slate-900">#{exp.id}</span>
                ),
            },
            {
                key: 'scope',
                header: 'Export Scope',
                kind: 'text',
                sortValue: (exp) => exp.scope ?? 'business',
                render: (exp) => (
                    <span
                        data-testid={`export-scope-${exp.id}`}
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                            exp.scope === 'branch'
                                ? 'bg-teal-50 text-teal-800 border border-teal-200'
                                : 'bg-slate-100 text-slate-800 border border-slate-200'
                        }`}
                    >
                        <i className={`bi ${exp.scope === 'branch' ? 'bi-building' : 'bi-buildings'}`} />
                        <span>{exp.scope === 'branch' ? `Branch: ${exp.branch_name || '#' + exp.branch_id}` : 'Complete Business'}</span>
                    </span>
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
                    <span className="font-mono text-xs text-slate-600" title={exp.checksum ?? undefined}>
                        {exp.checksum ? `${exp.checksum.substring(0, 16)}...` : '—'}
                    </span>
                ),
            },
            {
                key: 'file_size_bytes',
                header: 'File Size',
                kind: 'number',
                sortValue: (exp) => exp.file_size_bytes ?? 0,
                render: (exp) =>
                    exp.file_size_bytes ? `${(exp.file_size_bytes / 1024).toFixed(1)} KB` : '—',
            },
            {
                key: 'completed_at',
                header: 'Generated At',
                kind: 'datetime',
                sortValue: (exp) => exp.completed_at ?? exp.created_at ?? '',
                render: (exp) => (
                    <span className="text-xs text-slate-600">
                        {exp.completed_at ? new Date(exp.completed_at).toLocaleString() : 'Processing'}
                    </span>
                ),
            },
            {
                key: 'actions',
                header: 'Download',
                kind: 'actions',
                render: (exp) => (
                    <RowActionsCell>
                        <a
                            href={exp.download_url}
                            data-testid={`btn-download-export-${exp.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#122a50] shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 no-underline cursor-pointer"
                        >
                            <i className="bi bi-download text-xs" aria-hidden="true" />
                            <span>Download ZIP</span>
                        </a>
                    </RowActionsCell>
                ),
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
            activeSection="admin-exports"
            title="Cryptographic Data Exports"
        >
            <Head title="Cryptographic Data Exports · Clinic Administration" />

            <PageContainer testId="exports-root" className="space-y-5 min-w-0 max-w-full">
                <header
                    className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs space-y-4"
                    data-testid="export-scope-controls"
                >
                    <nav
                        aria-label="Clinic Administration Breadcrumb"
                        data-testid="admin-breadcrumb"
                        className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 text-xs"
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
                            <span className="font-bold text-slate-800 truncate">Cryptographic Data Exports</span>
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

                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-1">
                        <p className="text-xs text-slate-600 font-medium leading-relaxed">
                            Generate and download SHA-256 verified tenant data archives anytime, including in read-only mode.
                        </p>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <button
                                type="button"
                                data-testid="btn-hero-generate-export"
                                disabled={isGeneratingExport}
                                onClick={() => handleGenerateExport('business')}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[38px] md:min-h-9 bg-[#122a50] hover:bg-[#1a3a6c] text-white font-bold text-xs rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
                            >
                                <i className={`bi ${isGeneratingExport ? 'bi-arrow-repeat animate-spin' : 'bi-buildings'}`} aria-hidden="true" />
                                <span>{isGeneratingExport ? 'Generating Export...' : 'Export Complete Business'}</span>
                            </button>

                            {branches && branches.length > 0 && (
                                <div className="flex items-center gap-1.5">
                                    <select
                                        data-testid="select-export-branch"
                                        value={selectedBranchId}
                                        onChange={(e) => setSelectedBranchId(Number(e.target.value))}
                                        aria-label="Filter export by branch"
                                        className="px-2.5 py-1.5 min-h-[38px] md:min-h-9 border border-slate-300 rounded-xl text-xs bg-white text-slate-800"
                                    >
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                Branch: {b.name}
                                            </option>
                                        ))}
                                    </select>
                                    <button
                                        type="button"
                                        data-testid="btn-generate-branch-export"
                                        disabled={isGeneratingExport || !selectedBranchId}
                                        onClick={() => handleGenerateExport('branch')}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[38px] md:min-h-9 border border-teal-600 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-xs rounded-xl shadow-2xs transition disabled:opacity-50 cursor-pointer"
                                    >
                                        <i className="bi bi-building" aria-hidden="true" />
                                        <span>Export Selected Branch</span>
                                    </button>
                                </div>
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

                <DataTable<FoundationExport>
                    caption="Cryptographic Clinic Data Exports"
                    columns={columns}
                    data={filteredExports}
                    getRowKey={(exp) => String(exp.id)}
                    density="compact"
                    testId="exports-table"
                    className="rounded-2xl"
                    mobileCard={(exp) => (
                        <MobileRecordCard
                            testId={`export-mobile-card-${exp.id}`}
                            title={`Archive Export #${exp.id}`}
                            subtitle={exp.scope === 'branch' ? `Branch: ${exp.branch_name || '#' + exp.branch_id}` : 'Complete Clinic Business'}
                            badge={<StatusBadge status={exp.status} dot size="sm" />}
                            fields={[
                                { label: 'Checksum', value: exp.checksum ? `${exp.checksum.substring(0, 12)}...` : 'Verified' },
                                { label: 'Size', value: exp.file_size_bytes ? `${(exp.file_size_bytes / 1024).toFixed(1)} KB` : '—' },
                                { label: 'Completed', value: exp.completed_at ? new Date(exp.completed_at).toLocaleString() : 'Processing' },
                            ]}
                            actions={
                                exp.download_url ? (
                                    <a
                                        href={exp.download_url}
                                        data-testid={`btn-download-export-${exp.id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex min-h-[44px] sm:min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-[#122a50] shadow-2xs hover:bg-slate-50 no-underline cursor-pointer w-full sm:w-auto"
                                    >
                                        <i className="bi bi-download text-xs" aria-hidden="true" />
                                        <span>Download ZIP</span>
                                    </a>
                                ) : undefined
                            }
                        />
                    )}
                    clientPagination={{
                        initialPageSize: 10,
                        pageSizeOptions: [10, 25, 50, 100],
                        itemLabel: 'exports',
                    }}
                    toolbar={
                        <TableToolbar
                            embedded
                            testId="exports-toolbar"
                            search={{
                                value: searchQuery,
                                onChange: setSearchQuery,
                                placeholder: 'Search by export ID or SHA-256 checksum...',
                                label: 'Search exports',
                            }}
                            filters={[
                                {
                                    key: 'status',
                                    label: 'Filter by export status',
                                    value: statusFilter,
                                    allLabel: 'All Statuses',
                                    options: statusOptions,
                                    onChange: setStatusFilter,
                                },
                            ]}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={() => {
                                setSearchQuery('');
                                setStatusFilter('');
                            }}
                        />
                    }
                    emptyState={
                        hasActiveFilters
                            ? {
                                  icon: 'bi-search',
                                  title: 'No matching export archives',
                                  description: 'Try clearing your search or status filter to view all archives.',
                                  secondaryActionLabel: 'Clear filters',
                                  onSecondaryAction: () => {
                                      setSearchQuery('');
                                      setStatusFilter('');
                                  },
                              }
                            : {
                                  icon: 'bi-cloud-arrow-down',
                                  title: 'No export archives generated yet',
                                  description:
                                      'Generate a SHA-256 verified tenant data archive anytime, including while in read-only mode.',
                                  actionLabel: isGeneratingExport ? 'Generating Export...' : 'Request Export Now',
                                  onAction: handleGenerateExport,
                                  actionDisabled: isGeneratingExport,
                              }
                    }
                />
            </PageContainer>
        </AppShellLayout>
    );
}
