import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';

interface ClinicRow {
    id: number;
    name: string;
    slug: string;
    status: string;
    currency: string;
    timezone: string;
    branding_logo?: string | null;
    subscription: {
        plan_code: string;
        status: string;
        expires_at?: string | null;
    };
    branch_count: number;
    active_branch_count: number;
    workforce_summary: {
        administrators: number;
        doctors: number;
        receptionists: number;
        total_active: number;
    };
    patient_count: number;
    created_at?: string;
}

interface Props {
    clinics: ClinicRow[];
}

function getPlanTone(planCode: string): StatusTone {
    const normalized = planCode.toLowerCase();
    if (normalized.includes('enterprise')) return 'brand';
    if (normalized.includes('pro')) return 'info';
    if (normalized.includes('trial')) return 'warning';
    return 'neutral';
}

function formatPlanLabel(planCode: string): string {
    return planCode
        .replace(/^clinic[-_]/i, '')
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function ClinicsIndex({ clinics }: Props) {
    const [search, setSearch] = useState('');
    const [planFilter, setPlanFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(25);
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [pendingToggleClinic, setPendingToggleClinic] = useState<{
        id: number;
        name: string;
        currentStatus: string;
    } | null>(null);
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

    const filtered = useMemo(() => {
        const needle = search.trim().toLowerCase();
        return clinics.filter((c) => {
            const matchesSearch =
                needle === '' ||
                c.name.toLowerCase().includes(needle) ||
                c.slug.toLowerCase().includes(needle);
            const matchesPlan = planFilter === 'all' || c.subscription.plan_code === planFilter;
            const matchesStatus = statusFilter === 'all' || c.status === statusFilter;
            return matchesSearch && matchesPlan && matchesStatus;
        });
    }, [clinics, search, planFilter, statusFilter]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedClinics = useMemo(
        () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
        [filtered, safePage, pageSize]
    );

    const hasActiveFilters = search.trim() !== '' || planFilter !== 'all' || statusFilter !== 'all';

    const resetFilters = () => {
        setSearch('');
        setPlanFilter('all');
        setStatusFilter('all');
        setCurrentPage(1);
    };

    const handleConfirmToggleClinicStatus = async () => {
        if (!pendingToggleClinic) return;
        const nextStatus = pendingToggleClinic.currentStatus === 'active' ? 'suspended' : 'active';
        setIsUpdatingStatus(true);
        setActionError(null);

        try {
            await axios.patch(`/app/platform/clinics/${pendingToggleClinic.id}/status`, { status: nextStatus });
            setActionMsg(`Clinic status set to ${nextStatus}.`);
            setPendingToggleClinic(null);
            router.reload({ only: ['clinics'] });
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update clinic status.'));
            setPendingToggleClinic(null);
        } finally {
            setIsUpdatingStatus(false);
        }
    };

    const pendingNextStatus = pendingToggleClinic?.currentStatus === 'active' ? 'suspended' : 'active';

    const columns: DataTableColumn<ClinicRow>[] = useMemo(
        () => [
            {
                key: 'clinic',
                header: 'Clinic Organization',
                kind: 'text',
                sortValue: (c) => c.name.toLowerCase(),
                render: (clinic) => (
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-xs font-bold text-[#c5a059]">
                            {clinic.name.substring(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <div className="truncate font-semibold text-slate-900">{clinic.name}</div>
                            <div className="mt-0.5 flex items-center gap-1.5">
                                <span className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                                    {clinic.slug}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                    {clinic.currency} · {clinic.timezone}
                                </span>
                            </div>
                        </div>
                    </div>
                ),
            },
            {
                key: 'plan',
                header: 'Plan Tier',
                kind: 'status',
                sortValue: (c) => c.subscription.plan_code,
                render: (clinic) => (
                    <StatusBadge tone={getPlanTone(clinic.subscription.plan_code)} size="sm">
                        {formatPlanLabel(clinic.subscription.plan_code)}
                    </StatusBadge>
                ),
            },
            {
                key: 'branches',
                header: 'Active Branches',
                kind: 'number',
                sortValue: (c) => c.branch_count,
                render: (clinic) => (
                    <span className="font-semibold text-slate-800">
                        {clinic.active_branch_count.toLocaleString()} / {clinic.branch_count.toLocaleString()}
                    </span>
                ),
            },
            {
                key: 'workforce',
                header: 'Workforce',
                kind: 'number',
                sortValue: (c) => c.workforce_summary.total_active,
                render: (clinic) => (
                    <span className="font-semibold text-slate-800">
                        {clinic.workforce_summary.total_active.toLocaleString()}
                    </span>
                ),
            },
            {
                key: 'patients',
                header: 'Patients',
                kind: 'number',
                sortValue: (c) => c.patient_count,
                render: (clinic) => (
                    <span className="font-semibold text-slate-800">
                        {clinic.patient_count.toLocaleString()}
                    </span>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (c) => c.status,
                render: (clinic) => <StatusBadge status={clinic.status} dot size="sm" />,
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                render: (clinic) => {
                    const isActive = clinic.status === 'active';
                    return (
                        <RowActionsCell>
                            <button
                                type="button"
                                onClick={() =>
                                    setPendingToggleClinic({
                                        id: clinic.id,
                                        name: clinic.name,
                                        currentStatus: clinic.status,
                                    })
                                }
                                className={`inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                    isActive
                                        ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                        : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                                data-testid={`btn-toggle-clinic-${clinic.id}`}
                            >
                                {isActive ? 'Suspend' : 'Activate'}
                            </button>

                            <Link
                                href={`/app/platform/clinics/${clinic.id}`}
                                className="inline-flex h-8 items-center justify-center gap-1 rounded-lg bg-[#122a50] px-3 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-[#1a3a6c] no-underline"
                                data-testid={`btn-view-clinic-${clinic.id}`}
                            >
                                <span>View Clinic</span>
                                <i className="bi bi-arrow-right text-[11px]" aria-hidden="true" />
                            </Link>
                        </RowActionsCell>
                    );
                },
            },
        ],
        []
    );

    return (
        <AppShellLayout
            activeSection="platform-clinics"
            title="Clinics &amp; Branches Directory"
            subtitle="Central administrative registry of dental clinic organizations, subscriptions, and branch locations"
        >
            <Head title="Platform Clinics Directory" />

            <div className="mx-auto w-full max-w-7xl min-w-0 space-y-6" data-testid="platform-clinics-root">
                {actionError && (
                    <AlertBanner
                        tone="danger"
                        title="Status update failed"
                        role="alert"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionError(null)}
                                aria-label="Dismiss error"
                                className="cursor-pointer rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionError}
                    </AlertBanner>
                )}

                {actionMsg && (
                    <AlertBanner
                        tone="success"
                        title="Clinic status updated"
                        role="status"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionMsg(null)}
                                aria-label="Dismiss notice"
                                className="cursor-pointer rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionMsg}
                    </AlertBanner>
                )}

                <DataTable
                    caption="Platform clinics and branches directory"
                    columns={columns}
                    data={paginatedClinics}
                    getRowKey={(c) => String(c.id)}
                    testId="clinics-cards-grid"
                    toolbar={
                        <TableToolbar
                            embedded
                            search={{
                                value: search,
                                onChange: (val) => {
                                    setSearch(val);
                                    setCurrentPage(1);
                                },
                                placeholder: 'Search clinics by name or slug...',
                                label: 'Search clinics by name or slug',
                                testId: 'input-search-clinics',
                            }}
                            filters={[
                                {
                                    key: 'plan',
                                    label: 'Filter by plan',
                                    value: planFilter,
                                    onChange: (val) => {
                                        setPlanFilter(val);
                                        setCurrentPage(1);
                                    },
                                    options: [
                                        { value: 'all', label: 'All Plans' },
                                        { value: 'clinic-enterprise', label: 'Enterprise' },
                                        { value: 'clinic-pro', label: 'Pro' },
                                        { value: 'clinic-starter', label: 'Starter' },
                                        { value: 'trial', label: 'Trial' },
                                    ],
                                    testId: 'select-filter-plan',
                                },
                                {
                                    key: 'status',
                                    label: 'Filter by status',
                                    value: statusFilter,
                                    onChange: (val) => {
                                        setStatusFilter(val);
                                        setCurrentPage(1);
                                    },
                                    options: [
                                        { value: 'all', label: 'All Statuses' },
                                        { value: 'active', label: 'Active' },
                                        { value: 'suspended', label: 'Suspended' },
                                    ],
                                    testId: 'select-filter-status',
                                },
                            ]}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={resetFilters}
                            actions={
                                <div className="text-xs font-semibold text-slate-500 tabular-nums">
                                    <span className="text-slate-900">{filtered.length.toLocaleString()}</span> of{' '}
                                    <span className="text-slate-900">{clinics.length.toLocaleString()}</span> clinics
                                </div>
                            }
                        />
                    }
                    mobileCard={(clinic) => {
                        const isActive = clinic.status === 'active';
                        return (
                            <div className="space-y-3" data-testid={`clinic-card-${clinic.id}`}>
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#122a50] text-sm font-bold text-[#c5a059]">
                                            {clinic.name.substring(0, 2).toUpperCase()}
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="truncate text-sm font-bold text-slate-900">{clinic.name}</h3>
                                            <span className="mt-0.5 inline-flex items-center rounded-md border border-slate-200/80 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                                                {clinic.slug}
                                            </span>
                                        </div>
                                    </div>
                                    <StatusBadge status={clinic.status} dot size="sm" />
                                </div>

                                <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs">
                                    <div>
                                        <div className="text-[10px] font-semibold uppercase text-slate-500">Plan</div>
                                        <div className="mt-0.5 font-semibold text-slate-800">
                                            {formatPlanLabel(clinic.subscription.plan_code)}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-semibold uppercase text-slate-500">Branches</div>
                                        <div className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                                            {clinic.active_branch_count} / {clinic.branch_count}
                                        </div>
                                    </div>
                                    <div>
                                        <div className="text-[10px] font-semibold uppercase text-slate-500">Patients</div>
                                        <div className="mt-0.5 font-semibold text-slate-800 tabular-nums">
                                            {clinic.patient_count.toLocaleString()}
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setPendingToggleClinic({
                                                id: clinic.id,
                                                name: clinic.name,
                                                currentStatus: clinic.status,
                                            })
                                        }
                                        className={`inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                                            isActive
                                                ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                        }`}
                                    >
                                        {isActive ? 'Suspend' : 'Activate'}
                                    </button>

                                    <Link
                                        href={`/app/platform/clinics/${clinic.id}`}
                                        className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-[#122a50] px-3.5 py-1.5 text-center text-xs font-bold text-white shadow-2xs transition hover:bg-[#1a3a6c] no-underline"
                                    >
                                        View Clinic →
                                    </Link>
                                </div>
                            </div>
                        );
                    }}
                    emptyState={{
                        icon: 'bi-building',
                        title: 'Zero clinics match your filters',
                        description: 'Zero clinics match the selected search or filter criteria.',
                        secondaryActionLabel: hasActiveFilters ? 'Reset Filters' : undefined,
                        onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
                    }}
                    pagination={
                        <TablePagination
                            currentPage={safePage}
                            totalPages={totalPages}
                            totalItems={filtered.length}
                            pageSize={pageSize}
                            pageSizeOptions={[10, 25, 50, 100]}
                            onPageChange={setCurrentPage}
                            onPageSizeChange={(sz) => {
                                setPageSize(sz);
                                setCurrentPage(1);
                            }}
                            itemLabel="clinics"
                            testId="clinics-pagination"
                        />
                    }
                />
            </div>

            <ConfirmDialog
                open={Boolean(pendingToggleClinic)}
                onOpenChange={(open) => {
                    if (!open && !isUpdatingStatus) setPendingToggleClinic(null);
                }}
                onConfirm={handleConfirmToggleClinicStatus}
                title={pendingNextStatus === 'suspended' ? 'Suspend Clinic Organization' : 'Activate Clinic Organization'}
                description={
                    pendingToggleClinic ? (
                        <span>
                            Are you sure you want to change <strong>{pendingToggleClinic.name}</strong>&apos;s status to{' '}
                            <span className="font-mono font-bold">{pendingNextStatus}</span>?
                        </span>
                    ) : null
                }
                confirmLabel={pendingNextStatus === 'suspended' ? 'Suspend Clinic' : 'Activate Clinic'}
                tone={pendingNextStatus === 'suspended' ? 'destructive' : 'default'}
                busy={isUpdatingStatus}
                busyLabel="Updating…"
                testId="confirm-modal-toggle-clinic"
            />
        </AppShellLayout>
    );
}
