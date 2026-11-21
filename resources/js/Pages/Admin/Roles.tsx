import { useMemo, useState } from 'react';
import { Head, Link } from '@inertiajs/react';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, SeatGovernanceProps } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';

type RolePermissionRow = SeatGovernanceProps['role_permission_matrix'][number];

function resolvePermissionTone(value: string): StatusTone {
    const normalized = value.trim().toLowerCase();
    if (!normalized || normalized === '—' || normalized === '-') return 'neutral';
    if (/(none|blocked|denied|isolated|prohibited|\bno\b)/.test(normalized)) return 'danger';
    if (/(view only|read only|read-only|limited|self|unverified|pending)/.test(normalized)) return 'warning';
    if (/(branch|scoped|delegat|assigned)/.test(normalized)) return 'info';
    if (/(full|allow|write|yes|verified|all)/.test(normalized)) return 'success';
    return 'neutral';
}

function renderPermissionBadge(value: string) {
    return (
        <StatusBadge tone={resolvePermissionTone(value)} size="sm">
            {value}
        </StatusBadge>
    );
}

export default function AdminRoles({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    seatGovernance = null,
}: AdminBaseProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );

    const [searchQuery, setSearchQuery] = useState('');

    const matrixRows = seatGovernance?.role_permission_matrix ?? [];

    const filteredRows = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        if (!needle) return matrixRows;
        return matrixRows.filter(
            (row) =>
                row.category.toLowerCase().includes(needle) ||
                row.org_owner.toLowerCase().includes(needle) ||
                row.admin.toLowerCase().includes(needle) ||
                row.branch_admin.toLowerCase().includes(needle) ||
                row.doctor_verified.toLowerCase().includes(needle) ||
                row.doctor_unverified.toLowerCase().includes(needle) ||
                row.receptionist.toLowerCase().includes(needle)
        );
    }, [matrixRows, searchQuery]);

    const columns = useMemo<DataTableColumn<RolePermissionRow>[]>(
        () => [
            {
                key: 'category',
                header: 'Operational / Clinical Capability',
                kind: 'text',
                sortValue: (row) => row.category,
                render: (row) => <span className="font-semibold text-slate-900">{row.category}</span>,
            },
            {
                key: 'org_owner',
                header: 'Clinic Owner',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.org_owner),
            },
            {
                key: 'admin',
                header: 'Clinic Admin',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.admin),
            },
            {
                key: 'branch_admin',
                header: 'Branch Manager',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.branch_admin),
            },
            {
                key: 'doctor_verified',
                header: 'Doctor (Verified)',
                kind: 'status',
                headerClassName: 'text-emerald-800',
                render: (row) => renderPermissionBadge(row.doctor_verified),
            },
            {
                key: 'doctor_unverified',
                header: 'Doctor (Unverified)',
                kind: 'status',
                headerClassName: 'text-amber-800',
                render: (row) => renderPermissionBadge(row.doctor_unverified),
            },
            {
                key: 'receptionist',
                header: 'Receptionist',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.receptionist),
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
            activeSection="admin-workforce"
            title="Roles & Permissions"
        >
            <Head title="Roles & Permissions · Clinic Admin · DENTRA" />

            <div className="min-w-0 max-w-full space-y-5">
                <header className="rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:px-5 shadow-2xs">
                    <nav
                        aria-label="Clinic Administration Breadcrumb"
                        data-testid="admin-breadcrumb"
                        className="flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                        <div className="flex min-w-0 items-center gap-1.5 text-slate-500">
                            <Link
                                href="/app/admin"
                                data-testid="breadcrumb-admin-home"
                                className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-[#122a50] no-underline hover:underline"
                            >
                                <i className="bi bi-grid" aria-hidden="true" />
                                <span>Admin Overview</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <Link
                                href="/app/admin/workforce"
                                className="font-semibold text-slate-600 no-underline hover:underline"
                            >
                                Workforce
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="truncate font-bold text-slate-800">Roles &amp; Permissions</span>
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
                                href="/app/admin/workforce"
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 no-underline transition hover:bg-slate-50"
                            >
                                <i className="bi bi-arrow-left" aria-hidden="true" />
                                <span>Back to Workforce</span>
                            </Link>
                        </div>
                    </nav>
                </header>

                {isReadOnly && (
                    <AdminModuleNav
                        activeModule="dashboard"
                        seatGovernance={seatGovernance}
                        adminPermissions={adminPermissions}
                        isReadOnly={isReadOnly}
                    />
                )}



                {seatGovernance && (
                    <DataTable
                        caption="Roles and permissions governance matrix"
                        testId="roles-permissions-matrix"
                        columns={columns}
                        data={filteredRows}
                        getRowKey={(row) => row.category}
                        density="compact"
                        clientPagination={{
                            initialPageSize: 25,
                            pageSizeOptions: [10, 25, 50, 100],
                            itemLabel: 'capabilities',
                        }}
                        toolbar={
                            <TableToolbar
                                embedded
                                search={{
                                    value: searchQuery,
                                    onChange: setSearchQuery,
                                    placeholder: 'Search capabilities or access levels...',
                                    label: 'Search roles and permissions matrix',
                                }}
                                hasActiveFilters={searchQuery.trim().length > 0}
                                onResetFilters={() => setSearchQuery('')}
                            />
                        }
                        emptyState={{
                            title: 'No matching capabilities',
                            description: 'No permission rows match your search filter.',
                            icon: 'bi-shield-lock',
                            secondaryActionLabel: searchQuery.trim().length > 0 ? 'Clear search' : undefined,
                            onSecondaryAction: searchQuery.trim().length > 0 ? () => setSearchQuery('') : undefined,
                        }}
                    />
                )}
            </div>
        </AppShellLayout>
    );
}
