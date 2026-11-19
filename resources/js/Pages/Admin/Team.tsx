import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import type { AdminBaseProps, FoundationMember } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { formatRoleLabel } from '@/lib/roleLabels';

interface AdminTeamProps extends AdminBaseProps {
    members?: FoundationMember[];
}

function resolveMemberStatusTone(status: string): StatusTone {
    if (status === 'active') return 'success';
    if (status === 'suspended') return 'warning';
    return 'danger';
}

export default function AdminTeam({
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
}: AdminTeamProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canInvite = Boolean((adminPermissions?.can_invite_staff ?? true) && !isReadOnly);

    const [teamSearch, setTeamSearch] = useState('');
    const [teamRoleFilter, setTeamRoleFilter] = useState('all');
    const [teamBranchFilter, setTeamBranchFilter] = useState('all');
    const [teamStatusFilter, setTeamStatusFilter] = useState('all');
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [selectedMember, setSelectedMember] = useState<FoundationMember | null>(null);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const filteredMembers = useMemo(
        () =>
            members.filter((m) => {
                const q = teamSearch.trim().toLowerCase();
                if (q) {
                    const matchesName = m.name.toLowerCase().includes(q);
                    const matchesEmail = (m.email ?? '').toLowerCase().includes(q);
                    const matchesCode = (m.workforce_code ?? '').toLowerCase().includes(q);
                    if (!matchesName && !matchesEmail && !matchesCode) return false;
                }
                if (teamRoleFilter !== 'all' && m.tenant_role !== teamRoleFilter) return false;
                if (teamStatusFilter !== 'all' && m.status !== teamStatusFilter) return false;
                if (teamBranchFilter !== 'all' && !m.assigned_branch_ids.includes(Number(teamBranchFilter))) return false;
                return true;
            }),
        [members, teamSearch, teamRoleFilter, teamStatusFilter, teamBranchFilter]
    );

    const hasActiveFilters =
        teamSearch.trim().length > 0 ||
        teamRoleFilter !== 'all' ||
        teamBranchFilter !== 'all' ||
        teamStatusFilter !== 'all';

    const resetFilters = () => {
        setTeamSearch('');
        setTeamRoleFilter('all');
        setTeamBranchFilter('all');
        setTeamStatusFilter('all');
    };

    const reloadTeam = () => {
        router.reload({ only: ['members', 'branches', 'seatGovernance'] });
    };

    const columns = useMemo<DataTableColumn<FoundationMember>[]>(
        () => [
            {
                key: 'member',
                header: 'Team Member',
                kind: 'text',
                sortValue: (m) => m.name,
                render: (m) => (
                    <div data-testid={`team-member-row-${m.user_id}`}>
                        <div className="font-semibold text-slate-900">{m.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">{m.email}</div>
                    </div>
                ),
            },
            {
                key: 'code',
                header: 'Code',
                kind: 'text',
                nowrap: true,
                sortValue: (m) => m.workforce_code || `WF-${m.user_id}`,
                render: (m) => (
                    <span className="font-mono text-xs text-slate-600 tabular-nums">
                        {m.workforce_code || `WF-${m.user_id}`}
                    </span>
                ),
            },
            {
                key: 'role',
                header: 'Role & Sub-Category',
                kind: 'status',
                sortValue: (m) => formatRoleLabel(m.tenant_role, m.staff_category),
                render: (m) => (
                    <div className="inline-flex flex-col items-center gap-0.5">
                        <StatusBadge tone="brand" size="sm">
                            {formatRoleLabel(m.tenant_role, m.staff_category)}
                        </StatusBadge>
                        {m.staff_category &&
                            formatRoleLabel(m.tenant_role, m.staff_category) !== formatRoleLabel(m.tenant_role) && (
                                <span className="text-[11px] text-slate-500">
                                    {formatRoleLabel(m.tenant_role)}
                                </span>
                            )}
                    </div>
                ),
            },
            {
                key: 'standing',
                header: 'Clinical Standing',
                kind: 'status',
                render: (m) =>
                    m.tenant_role === 'doctor' ? (
                        <StatusBadge
                            tone={m.dentist_profile?.is_verified ? 'success' : 'warning'}
                            dot
                            size="sm"
                        >
                            {m.dentist_profile?.is_verified
                                ? `Verified (${m.dentist_profile.license_number})`
                                : 'Unverified PRC'}
                        </StatusBadge>
                    ) : (
                        <span className="text-xs text-slate-400">Non-Clinical / Support</span>
                    ),
            },
            {
                key: 'branches',
                header: 'Assigned Branches',
                kind: 'text',
                render: (m) => (
                    <div className="flex flex-wrap gap-1">
                        {branches
                            .filter((b) => m.assigned_branch_ids.includes(b.id))
                            .map((b) => (
                                <span
                                    key={b.id}
                                    className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                                >
                                    {b.name}
                                </span>
                            ))}
                        {m.assigned_branch_ids.length === 0 && (
                            <span className="text-xs italic text-rose-500">No branch assigned</span>
                        )}
                    </div>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (m) => m.status,
                render: (m) => (
                    <StatusBadge
                        data-testid={`member-status-${m.user_id}`}
                        tone={resolveMemberStatusTone(m.status)}
                        status={m.status}
                        dot
                        size="sm"
                    />
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                render: (m) => (
                    <RowActionsCell>
                        <button
                            type="button"
                            data-testid={`btn-manage-member-${m.user_id}`}
                            onClick={() => setSelectedMember(m)}
                            className="inline-flex min-h-[36px] cursor-pointer items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50]"
                        >
                            {isReadOnly ? 'View Details' : 'Manage Member'}
                        </button>
                    </RowActionsCell>
                ),
            },
        ],
        [branches, isReadOnly]
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-team"
            title="Team & Users Directory"
        >
            <Head title="Team & Users · Clinic Administration" />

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
                            <span className="truncate font-bold text-slate-800">Staff Directory</span>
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
                                Team &amp; Workforce Directory
                            </h1>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Search personnel, adjust role assignments, and configure branch permissions.
                            </p>
                        </div>
                        {canInvite && (
                            <div className="flex w-full shrink-0 items-center sm:w-auto">
                                <button
                                    type="button"
                                    data-testid="btn-invite-team-member"
                                    onClick={() => setShowInviteModal(true)}
                                    className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#1a3a6c]"
                                >
                                    <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                    <span>Invite Team Member</span>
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
                    caption="Team and workforce directory"
                    testId="team-members-table"
                    columns={columns}
                    data={filteredMembers}
                    getRowKey={(m) => String(m.user_id)}
                    clientPagination={{
                        initialPageSize: 10,
                        pageSizeOptions: [10, 25, 50, 100],
                        itemLabel: 'members',
                    }}
                    toolbar={
                        <TableToolbar
                            embedded
                            search={{
                                value: teamSearch,
                                onChange: setTeamSearch,
                                placeholder: 'Search team directory...',
                                label: 'Search Name / Email / Code',
                                testId: 'team-search-input',
                            }}
                            filters={[
                                {
                                    key: 'role',
                                    label: 'Filter by Role',
                                    value: teamRoleFilter === 'all' ? '' : teamRoleFilter,
                                    allLabel: 'All Roles',
                                    options: [
                                        { value: 'org_owner', label: 'Clinic Owner' },
                                        { value: 'admin', label: 'Clinic Administrator' },
                                        { value: 'branch_admin', label: 'Branch Manager' },
                                        { value: 'doctor', label: 'Doctor / Dentist' },
                                        { value: 'staff', label: 'Support Staff' },
                                    ],
                                    onChange: (val) => setTeamRoleFilter(val || 'all'),
                                    testId: 'team-filter-role',
                                },
                                {
                                    key: 'branch',
                                    label: 'Filter by Branch',
                                    value: teamBranchFilter === 'all' ? '' : teamBranchFilter,
                                    allLabel: 'All Branches',
                                    options: branches.map((b) => ({
                                        value: String(b.id),
                                        label: b.name,
                                    })),
                                    onChange: (val) => setTeamBranchFilter(val || 'all'),
                                    testId: 'team-filter-branch',
                                },
                                {
                                    key: 'status',
                                    label: 'Filter by Status',
                                    value: teamStatusFilter === 'all' ? '' : teamStatusFilter,
                                    allLabel: 'All Statuses',
                                    options: [
                                        { value: 'active', label: 'Active' },
                                        { value: 'suspended', label: 'Suspended' },
                                        { value: 'inactive', label: 'Revoked / Inactive' },
                                    ],
                                    onChange: (val) => setTeamStatusFilter(val || 'all'),
                                    testId: 'team-filter-status',
                                },
                            ]}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={resetFilters}
                        />
                    }
                    mobileCard={(m) => (
                        <div className="space-y-3" data-testid={`team-member-card-${m.user_id}`}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="truncate text-sm font-bold text-slate-900">{m.name}</div>
                                    <div className="truncate font-mono text-xs text-slate-400">{m.email}</div>
                                </div>
                                <StatusBadge
                                    tone={resolveMemberStatusTone(m.status)}
                                    status={m.status}
                                    dot
                                    size="sm"
                                    className="shrink-0"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="rounded-lg bg-slate-50 p-2">
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Workforce Code</div>
                                    <div className="font-mono font-semibold text-slate-700 tabular-nums">
                                        {m.workforce_code || `WF-${m.user_id}`}
                                    </div>
                                </div>
                                <div className="rounded-lg bg-slate-50 p-2">
                                    <div className="text-[10px] font-bold uppercase text-slate-400">Role</div>
                                    <div className="truncate text-[11px] font-semibold text-indigo-700">
                                        {formatRoleLabel(m.tenant_role, m.staff_category)}
                                    </div>
                                </div>
                            </div>

                            {m.tenant_role === 'doctor' && (
                                <div className="flex items-center gap-1.5 text-xs">
                                    <span className="text-[11px] text-slate-400">PRC Standing:</span>
                                    <StatusBadge
                                        tone={m.dentist_profile?.is_verified ? 'success' : 'warning'}
                                        dot
                                        size="sm"
                                    >
                                        {m.dentist_profile?.is_verified
                                            ? `Verified (${m.dentist_profile.license_number})`
                                            : 'Unverified PRC'}
                                    </StatusBadge>
                                </div>
                            )}

                            <div>
                                <div className="mb-1 text-[10px] font-bold uppercase text-slate-400">
                                    Assigned Branches
                                </div>
                                <div className="flex flex-wrap gap-1">
                                    {branches
                                        .filter((b) => m.assigned_branch_ids.includes(b.id))
                                        .map((b) => (
                                            <span
                                                key={b.id}
                                                className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                                            >
                                                {b.name}
                                            </span>
                                        ))}
                                    {m.assigned_branch_ids.length === 0 && (
                                        <span className="text-[11px] italic text-rose-500">No branch assigned</span>
                                    )}
                                </div>
                            </div>

                            <div className="pt-1">
                                <button
                                    type="button"
                                    onClick={() => setSelectedMember(m)}
                                    className="inline-flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-800 transition hover:bg-slate-200"
                                >
                                    {isReadOnly ? 'View Details' : 'Manage Member'}
                                </button>
                            </div>
                        </div>
                    )}
                    emptyState={{
                        title: 'No team members found',
                        description: 'No team members match the current filters.',
                        icon: 'bi-people',
                        secondaryActionLabel: hasActiveFilters ? 'Clear filters' : undefined,
                        onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
                        actionLabel: !hasActiveFilters && canInvite ? 'Invite Team Member' : undefined,
                        onAction: !hasActiveFilters && canInvite ? () => setShowInviteModal(true) : undefined,
                    }}
                />
            </div>

            <InviteTeamModal
                isOpen={showInviteModal}
                branches={branches}
                allowAdminRoles={adminPermissions?.can_verify_doctors ?? true}
                onClose={() => setShowInviteModal(false)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadTeam();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />

            <MemberDetailDrawer
                member={selectedMember}
                currentUserId={auth?.user?.id ?? null}
                branches={branches}
                seatGovernance={seatGovernance}
                isReadOnly={isReadOnly}
                onClose={() => setSelectedMember(null)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadTeam();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />
        </AppShellLayout>
    );
}
