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
                row.receptionist.toLowerCase().includes(needle) ||
                row.dental_assistant.toLowerCase().includes(needle) ||
                row.administrative_staff.toLowerCase().includes(needle)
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
            {
                key: 'dental_assistant',
                header: 'Dental Assistant',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.dental_assistant),
            },
            {
                key: 'administrative_staff',
                header: 'Admin Staff',
                kind: 'status',
                render: (row) => renderPermissionBadge(row.administrative_staff),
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
            activeSection="admin-roles"
            title="Roles & Permissions"
        >
            <Head title="Roles & Permissions · Clinic Admin · DENTRA" />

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
                                Roles, Clinical Standing &amp; Permission Governance
                            </h1>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Review role capabilities and server-enforced boundaries between administration and clinical authority.
                            </p>
                        </div>
                        <div className="flex w-full shrink-0 items-center sm:w-auto">
                            <Link
                                href="/app/admin/staff"
                                data-testid="btn-configure-member-roles"
                                className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white no-underline shadow-xs transition hover:bg-[#1a3a6c]"
                            >
                                <i className="bi bi-people-fill" aria-hidden="true" />
                                <span>Assign Roles &amp; Capabilities</span>
                            </Link>
                        </div>
                    </div>
                </header>

                {isReadOnly && (
                    <AdminModuleNav
                        activeModule="dashboard"
                        seatGovernance={seatGovernance}
                        adminPermissions={adminPermissions}
                        isReadOnly={isReadOnly}
                    />
                )}

                <div
                    data-testid="rbac-guardrails-banner"
                    className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3"
                >
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="font-bold text-slate-900">Clinical Chart Isolation</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                            Clinic Owners, Admins, Branch Managers, Receptionists, and Billing personnel cannot edit SOAP notes, prescribe, or write clinical odontogram findings without verified PRC Dentist standing.
                        </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="font-bold text-slate-900">Non-Delegable Governance Boundaries</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                            Server policy blocks self-escalation, receptionists voiding finalized invoices without authorization, branch managers modifying other branches, or granting Central Platform Super Admin access.
                        </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                        <div className="font-bold text-slate-900">Platform Operator Clinical Separation</div>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                            Central Platform Operators remain strictly isolated from clinic patient records, billing ledgers, audit logs, and clinic admin pages.
                        </p>
                    </div>
                </div>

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
