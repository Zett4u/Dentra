import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { BranchFormModal } from '@/Components/Admin/BranchFormModal';
import type { AdminBaseProps, FoundationBranch } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';

export default function AdminBranches({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    branches = [],
    seatGovernance = null,
}: AdminBaseProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canCreateBranches = Boolean((adminPermissions?.can_create_branches ?? false) && !isReadOnly);
    const canEditBranches = Boolean((adminPermissions?.can_edit_branches ?? true) && !isReadOnly);
    const canToggleBranches = Boolean((adminPermissions?.can_toggle_branches ?? false) && !isReadOnly);

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [showAddModal, setShowAddModal] = useState(false);
    const [editingBranch, setEditingBranch] = useState<FoundationBranch | null>(null);
    const [confirmDeactivateBranch, setConfirmDeactivateBranch] = useState<FoundationBranch | null>(null);
    const [isTogglingBranch, setIsTogglingBranch] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const filteredBranches = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return branches.filter((b) => {
            if (statusFilter !== 'all' && b.status !== statusFilter) return false;
            if (!needle) return true;
            return (
                b.name.toLowerCase().includes(needle) ||
                b.slug.toLowerCase().includes(needle) ||
                (b.address ?? '').toLowerCase().includes(needle) ||
                (b.phone ?? '').toLowerCase().includes(needle)
            );
        });
    }, [branches, searchQuery, statusFilter]);

    const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== 'all';

    const resetFilters = () => {
        setSearchQuery('');
        setStatusFilter('all');
    };

    const reloadBranches = () => {
        router.reload({ only: ['branches', 'seatGovernance', 'branch'] });
    };

    const handleToggleBranchStatus = async (b: FoundationBranch) => {
        setActionMessage(null);
        setActionError(null);
        setIsTogglingBranch(true);
        const nextStatus = b.status === 'active' ? 'inactive' : 'active';
        try {
            const res = await axios.patch(`/app/foundation/branches/${b.id}`, { status: nextStatus });
            if (res.data?.success) {
                setActionMessage(res.data.message || `Branch ${b.name} marked ${nextStatus}.`);
                reloadBranches();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to toggle branch status.'));
        } finally {
            setIsTogglingBranch(false);
        }
    };

    const columns = useMemo<DataTableColumn<FoundationBranch>[]>(
        () => [
            {
                key: 'branch',
                header: 'Branch Location',
                kind: 'text',
                sortValue: (b) => b.name,
                cellClassName: 'align-top',
                render: (b) => (
                    <div data-testid={`branch-row-${b.id}`}>
                        <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <i className="bi bi-building text-slate-400" aria-hidden="true" />
                            <span>{b.name}</span>
                        </div>
                        <div className="mt-1">
                            <span className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                                {b.slug}
                            </span>
                        </div>
                    </div>
                ),
            },
            {
                key: 'contact',
                header: 'Address & Contact',
                kind: 'text',
                cellClassName: 'align-top',
                render: (b) => (
                    <div className="text-xs text-slate-600">
                        <div>{b.address || '—'}</div>
                        {b.phone && <div className="text-[11px] text-slate-500 tabular-nums">{b.phone}</div>}
                        {b.reply_to_email && (
                            <div className="font-mono text-[10px] text-slate-400">{b.reply_to_email}</div>
                        )}
                    </div>
                ),
            },
            {
                key: 'hours',
                header: 'Operating Hours',
                kind: 'text',
                cellClassName: 'align-top',
                render: (b) => (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800">
                        <i className="bi bi-clock text-[11px] text-slate-500" aria-hidden="true" />
                        <span>{b.operating_hours || 'Mon–Sat • 9:00 AM – 6:00 PM'}</span>
                    </span>
                ),
            },
            {
                key: 'workforce',
                header: 'Workforce',
                kind: 'number',
                sortValue: (b) => b.memberships_count,
                cellClassName: 'align-top',
                render: (b) => (
                    <div className="text-right text-xs tabular-nums">
                        <div className="font-semibold text-slate-900">{b.memberships_count} total</div>
                        <div className="text-[11px] text-slate-500">
                            {b.doctors_count ?? 0} docs • {b.staff_count ?? 0} staff
                        </div>
                    </div>
                ),
            },
            {
                key: 'activity',
                header: "Today's Activity",
                kind: 'number',
                sortValue: (b) => b.today_appointments_count ?? 0,
                cellClassName: 'align-top',
                render: (b) => (
                    <div className="text-right text-xs tabular-nums">
                        <div className="font-semibold text-slate-900">{b.today_appointments_count ?? 0} appts</div>
                        <div className="text-[11px] text-slate-500">{b.queue_count ?? 0} in queue</div>
                    </div>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (b) => b.status,
                cellClassName: 'align-top',
                render: (b) => (
                    <StatusBadge
                        tone={b.status === 'active' ? 'success' : 'neutral'}
                        status={b.status}
                        dot
                        size="sm"
                    />
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                cellClassName: 'align-top',
                render: (b) => (
                    <RowActionsCell>
                        {canEditBranches && (
                            <button
                                type="button"
                                data-testid={`btn-edit-branch-${b.id}`}
                                onClick={() => {
                                    setEditingBranch(b);
                                    setShowAddModal(false);
                                }}
                                className="inline-flex min-h-[32px] cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
                            >
                                Edit &amp; Hours
                            </button>
                        )}
                        {canToggleBranches && (
                            <RowActionMenu
                                label={`More actions for ${b.name}`}
                                size="sm"
                                disabled={isTogglingBranch}
                                actions={[
                                    {
                                        key: 'toggle-status',
                                        label: b.status === 'active' ? 'Deactivate Branch' : 'Activate Branch',
                                        icon: b.status === 'active' ? 'bi-slash-circle' : 'bi-check-circle',
                                        destructive: b.status === 'active',
                                        disabled: isTogglingBranch,
                                        testId: `btn-toggle-branch-${b.id}`,
                                        onSelect: () => {
                                            if (b.status === 'active') {
                                                setConfirmDeactivateBranch(b);
                                                return;
                                            }
                                            void handleToggleBranchStatus(b);
                                        },
                                    },
                                ]}
                            />
                        )}
                    </RowActionsCell>
                ),
            },
        ],
        [canEditBranches, canToggleBranches, isTogglingBranch]
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-branches"
            title="Operational Branches"
        >
            <Head title="Operational Branches · Clinic Administration" />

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
                            <span className="truncate font-bold text-slate-800">Branch Management</span>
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
                                Operational Branch Locations
                            </h1>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Manage clinic locations, operating hours, and branch-isolated queues and schedules.
                            </p>
                        </div>
                        {canCreateBranches && (
                            <div className="flex w-full shrink-0 items-center sm:w-auto">
                                <button
                                    type="button"
                                    data-testid="btn-add-branch"
                                    onClick={() => {
                                        setEditingBranch(null);
                                        setShowAddModal(true);
                                    }}
                                    className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#1a3a6c]"
                                >
                                    <i className="bi bi-building-add" aria-hidden="true" />
                                    <span>Add Operational Branch</span>
                                </button>
                            </div>
                        )}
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

                <DataTable
                    caption="Operational branch locations"
                    testId="branches-table"
                    columns={columns}
                    data={filteredBranches}
                    getRowKey={(b) => String(b.id)}
                    clientPagination={{
                        initialPageSize: 10,
                        pageSizeOptions: [10, 25, 50, 100],
                        itemLabel: 'branches',
                    }}
                    toolbar={
                        branches.length > 0 ? (
                            <TableToolbar
                                embedded
                                search={{
                                    value: searchQuery,
                                    onChange: setSearchQuery,
                                    placeholder: 'Search branch name, slug, or address...',
                                    label: 'Search operational branches',
                                }}
                                filters={[
                                    {
                                        key: 'status',
                                        label: 'Filter branches by status',
                                        value: statusFilter === 'all' ? '' : statusFilter,
                                        allLabel: 'All Statuses',
                                        options: [
                                            { value: 'active', label: 'Active' },
                                            { value: 'inactive', label: 'Inactive' },
                                        ],
                                        onChange: (val) => setStatusFilter(val || 'all'),
                                    },
                                ]}
                                hasActiveFilters={hasActiveFilters}
                                onResetFilters={resetFilters}
                            />
                        ) : undefined
                    }
                    mobileCard={(b) => (
                        <div data-testid={`branch-card-${b.id}`} className="space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                                        <i className="bi bi-building text-xs text-slate-400" aria-hidden="true" />
                                        <span>{b.name}</span>
                                    </div>
                                    <div className="mt-1">
                                        <span className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                                            {b.slug}
                                        </span>
                                    </div>
                                </div>
                                <StatusBadge
                                    tone={b.status === 'active' ? 'success' : 'neutral'}
                                    status={b.status}
                                    dot
                                    size="sm"
                                />
                            </div>

                            <div className="space-y-1 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs text-slate-600">
                                <div>Address: {b.address || '—'}</div>
                                {b.phone && <div className="text-slate-500 tabular-nums">Phone: {b.phone}</div>}
                                {b.reply_to_email && (
                                    <div className="font-mono text-[11px] text-slate-400">
                                        Email: {b.reply_to_email}
                                    </div>
                                )}
                                <div className="flex items-center gap-1.5 pt-1 font-medium text-slate-800">
                                    <i className="bi bi-clock text-[11px] text-slate-500" aria-hidden="true" />
                                    <span>{b.operating_hours || 'Mon–Sat • 9:00 AM – 6:00 PM'}</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 py-1 text-center text-xs tabular-nums">
                                <div className="rounded-xl border border-slate-100 bg-slate-50 p-2">
                                    <div className="text-[10px] font-bold uppercase text-slate-500">Workforce</div>
                                    <div className="mt-0.5 font-bold text-slate-900">{b.memberships_count} total</div>
                                    <div className="text-[10px] text-slate-500">
                                        {b.doctors_count ?? 0} docs • {b.staff_count ?? 0} staff
                                    </div>
                                </div>
                                <div className="rounded-xl border border-slate-100 bg-slate-50 p-2">
                                    <div className="text-[10px] font-bold uppercase text-slate-500">
                                        Today&apos;s Activity
                                    </div>
                                    <div className="mt-0.5 font-bold text-slate-900">
                                        {b.today_appointments_count ?? 0} appts
                                    </div>
                                    <div className="text-[10px] text-slate-500">{b.queue_count ?? 0} in queue</div>
                                </div>
                            </div>

                            <div className="flex items-center gap-2 pt-1">
                                {canEditBranches && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setEditingBranch(b);
                                            setShowAddModal(false);
                                        }}
                                        className="flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50"
                                    >
                                        Edit &amp; Hours
                                    </button>
                                )}
                                {canToggleBranches && (
                                    <button
                                        type="button"
                                        disabled={isTogglingBranch}
                                        onClick={() => {
                                            if (b.status === 'active') {
                                                setConfirmDeactivateBranch(b);
                                                return;
                                            }
                                            void handleToggleBranchStatus(b);
                                        }}
                                        className={`flex min-h-[44px] flex-1 cursor-pointer items-center justify-center rounded-xl px-3.5 py-2.5 text-xs font-bold transition disabled:opacity-50 ${
                                            b.status === 'active'
                                                ? 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50'
                                                : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                        }`}
                                    >
                                        {b.status === 'active' ? 'Deactivate' : 'Activate'}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                    emptyState={{
                        title: 'No operational branches',
                        description: hasActiveFilters
                            ? 'No branches match the current filters.'
                            : 'No operational branches configured.',
                        icon: 'bi-building',
                        secondaryActionLabel: hasActiveFilters ? 'Clear filters' : undefined,
                        onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
                        actionLabel: !hasActiveFilters && canCreateBranches ? 'Add Operational Branch' : undefined,
                        onAction:
                            !hasActiveFilters && canCreateBranches
                                ? () => {
                                      setEditingBranch(null);
                                      setShowAddModal(true);
                                  }
                                : undefined,
                    }}
                />
            </div>

            <BranchFormModal
                isOpen={showAddModal || Boolean(editingBranch)}
                editingBranch={editingBranch}
                onClose={() => {
                    setShowAddModal(false);
                    setEditingBranch(null);
                }}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadBranches();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />

            <ConfirmDialog
                open={Boolean(confirmDeactivateBranch)}
                onOpenChange={(open) => {
                    if (!open && !isTogglingBranch) {
                        setConfirmDeactivateBranch(null);
                    }
                }}
                title="Deactivate Operational Branch"
                description={
                    confirmDeactivateBranch
                        ? `Are you sure you want to deactivate '${confirmDeactivateBranch.name}'? Branches with active appointments or patients in queue cannot be deactivated.`
                        : ''
                }
                confirmLabel="Deactivate"
                cancelLabel="Cancel"
                busyLabel="Deactivating…"
                destructive
                busy={isTogglingBranch}
                testId="confirm-deactivate-branch-modal"
                onConfirm={async () => {
                    if (!confirmDeactivateBranch) return;
                    const target = confirmDeactivateBranch;
                    await handleToggleBranchStatus(target);
                    setConfirmDeactivateBranch(null);
                }}
            />
        </AppShellLayout>
    );
}
