import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import type { AdminBaseProps, FoundationMember } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';

interface AdminStaffMatrixProps extends AdminBaseProps {
    members?: FoundationMember[];
}

export default function AdminStaffMatrix({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    branches = [],
    members = [],
    seatGovernance = null,
}: AdminStaffMatrixProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [roleFilter, setRoleFilter] = useState('');
    const [branchFilter, setBranchFilter] = useState('');
    const [togglingKey, setTogglingKey] = useState<string | null>(null);

    const handleToggleStaffBranch = async (userId: number, branchId: number, currentlyAssigned: boolean) => {
        if (isReadOnly) return;
        const key = `${userId}-${branchId}`;
        setTogglingKey(key);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post('/app/foundation/staff/assign-branch', {
                user_id: userId,
                branch_id: branchId,
                assigned: !currentlyAssigned,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch assignment updated.');
                router.reload({ only: ['members', 'branches'] });
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update branch assignment.'));
        } finally {
            setTogglingKey(null);
        }
    };

    const roleOptions = useMemo(() => {
        const seen = new Map<string, string>();
        for (const member of members) {
            const key = `${member.tenant_role}:${member.staff_category ?? ''}`;
            if (!seen.has(key)) {
                seen.set(key, formatRoleLabel(member.tenant_role, member.staff_category));
            }
        }
        return Array.from(seen.entries()).map(([value, label]) => ({ value, label }));
    }, [members]);

    const filteredMembers = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return members.filter((member) => {
            if (roleFilter) {
                const memberRoleKey = `${member.tenant_role}:${member.staff_category ?? ''}`;
                if (memberRoleKey !== roleFilter) return false;
            }
            if (branchFilter) {
                const branchId = Number(branchFilter);
                if (!member.assigned_branch_ids.includes(branchId)) return false;
            }
            if (!needle) return true;
            const roleLabel = formatRoleLabel(member.tenant_role, member.staff_category).toLowerCase();
            return (
                member.name.toLowerCase().includes(needle) ||
                member.email.toLowerCase().includes(needle) ||
                roleLabel.includes(needle)
            );
        });
    }, [members, searchQuery, roleFilter, branchFilter]);

    const hasActiveFilters = Boolean(searchQuery.trim() || roleFilter || branchFilter);

    const columns = useMemo<DataTableColumn<FoundationMember>[]>(
        () => [
            {
                key: 'member',
                header: 'Staff Member',
                kind: 'text',
                sortValue: (s) => s.name,
                render: (s) => (
                    <div className="min-w-0">
                        <div className="font-semibold text-slate-900">{s.name}</div>
                        <div className="font-mono text-xs text-slate-500">{s.email}</div>
                    </div>
                ),
            },
            {
                key: 'role',
                header: 'Role & Sub-Category',
                kind: 'status',
                sortValue: (s) => formatRoleLabel(s.tenant_role, s.staff_category),
                render: (s) => {
                    const label = formatRoleLabel(s.tenant_role, s.staff_category);
                    const baseLabel = formatRoleLabel(s.tenant_role);
                    return (
                        <div className="inline-flex flex-col items-center gap-0.5">
                            <StatusBadge tone="brand" size="sm">
                                {label}
                            </StatusBadge>
                            {s.staff_category && label !== baseLabel && (
                                <span className="text-[11px] text-slate-500">{baseLabel}</span>
                            )}
                        </div>
                    );
                },
            },
            {
                key: 'assigned_count',
                header: 'Assigned',
                kind: 'number',
                sortValue: (s) => s.assigned_branch_ids.length,
                render: (s) => `${s.assigned_branch_ids.length}/${branches.length}`,
            },
            {
                key: 'branches',
                header: 'Assigned Operational Branches',
                kind: 'text',
                render: (s) => (
                    <div className="flex flex-wrap items-center gap-2">
                        {branches.map((b) => {
                            const isAssigned = s.assigned_branch_ids.includes(b.id);
                            const busy = togglingKey === `${s.user_id}-${b.id}`;
                            return (
                                <button
                                    key={b.id}
                                    type="button"
                                    disabled={isReadOnly || busy}
                                    aria-pressed={isAssigned}
                                    data-testid={`branch-assign-${s.user_id}-${b.id}`}
                                    onClick={() => handleToggleStaffBranch(s.user_id, b.id, isAssigned)}
                                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 md:py-1 min-h-[44px] md:min-h-8 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
                                        isAssigned
                                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300 shadow-2xs'
                                            : 'bg-white text-slate-500 border-slate-200 hover:border-slate-300 hover:text-slate-700'
                                    }`}
                                >
                                    <i
                                        className={`bi ${
                                            isAssigned ? 'bi-check-circle-fill text-emerald-600' : 'bi-circle text-slate-300'
                                        }`}
                                        aria-hidden="true"
                                    />
                                    <span>{b.name}</span>
                                </button>
                            );
                        })}
                    </div>
                ),
            },
        ],
        [branches, isReadOnly, togglingKey]
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-staff-matrix"
            title="Staff & Multi-Branch Assignment Matrix"
        >
            <Head title="Staff & Branch Matrix · Clinic Administration" />

            <div className="space-y-5 min-w-0 max-w-full">
                <header className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-2xs">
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
                                <i className="bi bi-speedometer2" aria-hidden="true" />
                                <span>Admin Dashboard</span>
                            </Link>
                            <span className="text-slate-300" aria-hidden="true">/</span>
                            <span className="font-bold text-slate-800 truncate">Staff Branch Matrix</span>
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

                    <div className="min-w-0 flex-1">
                        <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                            Clinical Staff &amp; Multi-Branch Assignment Matrix
                        </h1>
                        <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
                            Toggle operational branch access for receptionists, assistants, administrative staff, and doctors.
                        </p>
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

                <DataTable<FoundationMember>
                    caption="Clinical Staff and Multi-Branch Assignment Matrix"
                    columns={columns}
                    data={filteredMembers}
                    getRowKey={(s) => String(s.user_id)}
                    density="compact"
                    testId="staff-branch-matrix-table"
                    className="rounded-2xl"
                    clientPagination={{
                        initialPageSize: 10,
                        pageSizeOptions: [10, 25, 50, 100],
                        itemLabel: 'staff members',
                    }}
                    toolbar={
                        <TableToolbar
                            embedded
                            testId="staff-matrix-toolbar"
                            search={{
                                value: searchQuery,
                                onChange: setSearchQuery,
                                placeholder: 'Search staff by name, email, or role...',
                                label: 'Search staff members',
                            }}
                            filters={[
                                ...(roleOptions.length > 0
                                    ? [
                                          {
                                              key: 'role',
                                              label: 'Filter by role',
                                              value: roleFilter,
                                              allLabel: 'All Roles',
                                              options: roleOptions,
                                              onChange: setRoleFilter,
                                          },
                                      ]
                                    : []),
                                ...(branches.length > 0
                                    ? [
                                          {
                                              key: 'branch',
                                              label: 'Filter by assigned branch',
                                              value: branchFilter,
                                              allLabel: 'All Branches',
                                              options: branches.map((b) => ({
                                                  value: String(b.id),
                                                  label: b.name,
                                              })),
                                              onChange: setBranchFilter,
                                          },
                                      ]
                                    : []),
                            ]}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={() => {
                                setSearchQuery('');
                                setRoleFilter('');
                                setBranchFilter('');
                            }}
                        />
                    }
                    emptyState={
                        hasActiveFilters
                            ? {
                                  icon: 'bi-search',
                                  title: 'No matching staff members',
                                  description: 'Try adjusting your search query, role, or branch filter.',
                                  secondaryActionLabel: 'Clear filters',
                                  onSecondaryAction: () => {
                                      setSearchQuery('');
                                      setRoleFilter('');
                                      setBranchFilter('');
                                  },
                              }
                            : {
                                  icon: 'bi-people',
                                  title: 'No personnel registered in this scope',
                                  description:
                                      'Invite doctors or staff members first to configure multi-branch operational assignments.',
                              }
                    }
                />
            </div>
        </AppShellLayout>
    );
}
