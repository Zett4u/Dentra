import { useMemo, useState } from 'react';
import { Head } from '@inertiajs/react';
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
    customRoles = [],
}: AdminBaseProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );

    const [searchQuery, setSearchQuery] = useState('');

    const matrixRows = useMemo(
        () => seatGovernance?.role_permission_matrix ?? [],
        [seatGovernance?.role_permission_matrix]
    );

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

                {isReadOnly && (
                    <AdminModuleNav
                        activeModule="dashboard"
                        seatGovernance={seatGovernance}
                        adminPermissions={adminPermissions}
                        isReadOnly={isReadOnly}
                    />
                )}



                {customRoles.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                            <span className="font-bold text-[#122a50]">Custom Checklist Roles:</span>{' '}
                            <span className="text-slate-600">
                                {customRoles.filter((r) => r.status === 'active').length} active custom role(s) defined.
                            </span>
                        </div>
                        <span className="text-slate-500">
                            Manage custom roles under Workforce Management &rarr; Roles &amp; Permissions.
                        </span>
                    </div>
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
