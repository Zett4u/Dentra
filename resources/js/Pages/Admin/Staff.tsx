import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import type { AdminBaseProps, FoundationInvitation, FoundationMember } from '@/Components/Admin/types';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';
import { Send, Trash2, UserCheck } from 'lucide-react';

type StaffViewMode = 'directory' | 'invitations' | 'matrix';

interface StaffPageProps extends AdminBaseProps {
    members?: FoundationMember[];
    invitations?: FoundationInvitation[];
    initialView?: StaffViewMode;
}

function resolveMemberStatusTone(status: string): StatusTone {
    if (status === 'active') return 'success';
    if (status === 'suspended') return 'warning';
    return 'danger';
}

function resolveInvitationStatusTone(status: string): StatusTone {
    if (status === 'accepted') return 'success';
    if (status === 'pending') return 'warning';
    if (status === 'revoked' || status === 'expired') return 'danger';
    return 'neutral';
}

export default function AdminStaff({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    members = [],
    invitations = [],
    branches = [],
    seatGovernance = null,
    initialView = 'directory',
}: StaffPageProps) {
    const isReadOnly = effectiveAccess?.is_read_only ?? false;
    const canInviteStaff = (adminPermissions?.can_invite_staff ?? true) && !isReadOnly;
    const canManageTeam = (adminPermissions?.can_manage_team ?? true) && !isReadOnly;
    const allowAdminRoles = adminPermissions?.can_verify_doctors ?? true;

    const [viewMode, setViewMode] = useState<StaffViewMode>(initialView);
    const [searchQuery, setSearchQuery] = useState('');
    const [roleFilter, setRoleFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [branchFilter, setBranchFilter] = useState('all');
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [invitationSearch, setInvitationSearch] = useState('');
    const [invitationStatusFilter, setInvitationStatusFilter] = useState('all');
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [selectedMember, setSelectedMember] = useState<FoundationMember | null>(null);
    const [confirmRevokeInv, setConfirmRevokeInv] = useState<FoundationInvitation | null>(null);
    const [busyMatrixKey, setBusyMatrixKey] = useState<string | null>(null);
    const [busyInvId, setBusyInvId] = useState<number | null>(null);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const filteredMembers = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return members.filter((m) => {
            if (roleFilter !== 'all' && m.tenant_role !== roleFilter) return false;
            if (statusFilter !== 'all' && m.status !== statusFilter) return false;
            if (branchFilter !== 'all' && !m.assigned_branch_ids.includes(Number(branchFilter))) return false;
            if (!needle) return true;
            return (
                m.name.toLowerCase().includes(needle) ||
                m.email.toLowerCase().includes(needle) ||
                (m.workforce_code ?? '').toLowerCase().includes(needle)
            );
        });
    }, [members, searchQuery, roleFilter, statusFilter, branchFilter]);

    const hasActiveDirectoryFilters =
        searchQuery.trim().length > 0 ||
        roleFilter !== 'all' ||
        statusFilter !== 'all' ||
        branchFilter !== 'all';

    const resetDirectoryFilters = () => {
        setSearchQuery('');
        setRoleFilter('all');
        setStatusFilter('all');
        setBranchFilter('all');
        setCurrentPage(1);
    };

    const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
    const safeCurrentPage = Math.min(currentPage, totalPages);
    const paginatedMembers = useMemo(() => {
        const start = (safeCurrentPage - 1) * pageSize;
        return filteredMembers.slice(start, start + pageSize);
    }, [filteredMembers, safeCurrentPage, pageSize]);

    const filteredInvitations = useMemo(() => {
        const needle = invitationSearch.trim().toLowerCase();
        return invitations.filter((inv) => {
            if (invitationStatusFilter !== 'all' && inv.status !== invitationStatusFilter) return false;
            if (!needle) return true;
            return (
                inv.full_name.toLowerCase().includes(needle) ||
                inv.email.toLowerCase().includes(needle) ||
                (inv.primary_branch_name ?? '').toLowerCase().includes(needle)
            );
        });
    }, [invitations, invitationSearch, invitationStatusFilter]);

    const hasActiveInvitationFilters =
        invitationSearch.trim().length > 0 || invitationStatusFilter !== 'all';

    const pendingInvitationsCount = useMemo(
        () => invitations.filter((inv) => inv.status === 'pending').length,
        [invitations]
    );

    const reloadStaff = () => {
        router.reload({ only: ['members', 'invitations', 'branches', 'seatGovernance'] });
    };

    const handleToggleBranchAssignment = async (member: FoundationMember, branchId: number, currentlyAssigned: boolean) => {
        const key = `${member.user_id}-${branchId}`;
        setBusyMatrixKey(key);
        setActionError(null);
        setActionMessage(null);
        try {
            const res = await axios.post('/app/foundation/staff/assign-branch', {
                user_id: member.user_id,
                branch_id: branchId,
                assigned: !currentlyAssigned,
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Branch assignment updated.');
                reloadStaff();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update branch assignment.'));
        } finally {
            setBusyMatrixKey(null);
        }
    };

    const handleResendInvitation = async (inv: FoundationInvitation) => {
        setBusyInvId(inv.id);
        setActionError(null);
        setActionMessage(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${inv.id}/resend`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Invitation email resent to ${inv.email}.`);
                reloadStaff();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to resend workforce invitation.'));
        } finally {
            setBusyInvId(null);
        }
    };

    const handleRevokeInvitation = async (inv: FoundationInvitation) => {
        setBusyInvId(inv.id);
        setActionError(null);
        setActionMessage(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${inv.id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Revoked invitation for ${inv.email}.`);
                reloadStaff();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke workforce invitation.'));
        } finally {
            setBusyInvId(null);
            setConfirmRevokeInv(null);
        }
    };

    const directoryColumns = useMemo<DataTableColumn<FoundationMember>[]>(
        () => [
            {
                key: 'member',
                header: 'Team Member',
                kind: 'text',
                sortValue: (m) => m.name,
                render: (m) => (
                    <div data-testid={`team-member-row-${m.user_id}`}>
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900">{m.name}</span>
                            {m.is_oidc_only ? (
                                <span className="inline-flex items-center text-[10px] font-medium text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-100" data-testid={`auth-badge-${m.user_id}`}>
                                    Xoftware X SSO
                                </span>
                            ) : (
                                <span className="inline-flex items-center text-[10px] font-medium text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded" data-testid={`auth-badge-${m.user_id}`}>
                                    Local
                                </span>
                            )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">{m.email}</div>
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
                align: 'center',
                className: 'w-16 text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                render: (m) => {
                    const actions: RowAction[] = [
                        {
                            key: 'manage',
                            label: isReadOnly || !canManageTeam ? 'View Details' : 'Manage Member',
                            icon: <UserCheck className="h-3.5 w-3.5" />,
                            testId: `btn-manage-member-${m.user_id}`,
                            onSelect: () => setSelectedMember(m),
                        },
                    ];

                    return (
                        <RowActionMenu
                            actions={actions}
                            label={`Open actions for member ${m.name}`}
                            testId={`btn-member-actions-${m.user_id}`}
                            align="center"
                        />
                    );
                },
            },
        ],
        [branches, isReadOnly, canManageTeam]
    );

    const invitationColumns = useMemo<DataTableColumn<FoundationInvitation>[]>(
        () => [
            {
                key: 'invitee',
                header: 'Invitee',
                kind: 'text',
                sortValue: (inv) => inv.full_name,
                render: (inv) => (
                    <div data-testid={`invitation-row-${inv.id}`}>
                        <div className="font-semibold text-slate-900">{inv.full_name}</div>
                        <div className="text-[11px] font-mono text-slate-400">{inv.email}</div>
                    </div>
                ),
            },
            {
                key: 'role',
                header: 'Assigned Role',
                kind: 'status',
                sortValue: (inv) => formatRoleLabel(inv.role, inv.staff_category),
                render: (inv) => (
                    <div className="inline-flex flex-col items-center gap-0.5">
                        <StatusBadge tone="brand" size="sm">
                            {formatRoleLabel(inv.role, inv.staff_category)}
                        </StatusBadge>
                        {inv.staff_category &&
                            formatRoleLabel(inv.role, inv.staff_category) !== formatRoleLabel(inv.role) && (
                                <span className="text-[11px] text-slate-500">
                                    {formatRoleLabel(inv.role)}
                                </span>
                            )}
                    </div>
                ),
            },
            {
                key: 'branch',
                header: 'Primary Branch',
                kind: 'text',
                sortValue: (inv) => inv.primary_branch_name || 'Main Clinic',
                render: (inv) => (
                    <span className="text-slate-700">{inv.primary_branch_name || 'Main Clinic'}</span>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (inv) => inv.status,
                render: (inv) => (
                    <StatusBadge
                        tone={resolveInvitationStatusTone(inv.status)}
                        status={inv.status}
                        dot
                        size="sm"
                    />
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                align: 'center',
                className: 'w-16 text-center',
                headerClassName: 'text-center',
                cellClassName: 'text-center',
                render: (inv) => {
                    if (isReadOnly || !canInviteStaff || inv.status !== 'pending') {
                        return (
                            <span className="text-xs text-slate-400">
                                Invited by {inv.invited_by_name}
                            </span>
                        );
                    }

                    const actions: RowAction[] = [
                        {
                            key: 'resend',
                            label: 'Resend Invitation',
                            icon: <Send className="h-3.5 w-3.5" />,
                            disabled: busyInvId === inv.id,
                            testId: `btn-resend-invitation-${inv.id}`,
                            onSelect: () => handleResendInvitation(inv),
                        },
                        {
                            key: 'revoke',
                            label: 'Revoke Invitation',
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            destructive: true,
                            disabled: busyInvId === inv.id,
                            separatorBefore: true,
                            testId: `btn-revoke-invitation-${inv.id}`,
                            onSelect: () => setConfirmRevokeInv(inv),
                        },
                    ];

                    return (
                        <RowActionMenu
                            actions={actions}
                            label={`Open actions for invitation to ${inv.full_name}`}
                            testId={`btn-invitation-actions-${inv.id}`}
                            align="center"
                        />
                    );
                },
            },
        ],
        [isReadOnly, canInviteStaff, busyInvId]
    );

    const matrixColumns = useMemo<DataTableColumn<FoundationMember>[]>(
        () => [
            {
                key: 'personnel',
                header: 'Personnel',
                kind: 'text',
                sortValue: (m) => m.name,
                render: (m) => <span className="font-semibold text-slate-900">{m.name}</span>,
            },
            {
                key: 'role',
                header: 'Role',
                kind: 'status',
                sortValue: (m) => formatRoleLabel(m.tenant_role, m.staff_category),
                render: (m) => (
                    <StatusBadge tone="brand" size="sm">
                        {formatRoleLabel(m.tenant_role, m.staff_category)}
                    </StatusBadge>
                ),
            },
            ...branches.map(
                (b): DataTableColumn<FoundationMember> => ({
                    key: `branch-${b.id}`,
                    header: b.name,
                    kind: 'status',
                    render: (m) => {
                        const assigned = m.assigned_branch_ids.includes(b.id);
                        const key = `${m.user_id}-${b.id}`;
                        return (
                            <button
                                type="button"
                                disabled={isReadOnly || !canManageTeam || busyMatrixKey === key}
                                data-testid={`staff-matrix-toggle-${m.user_id}-${b.id}`}
                                onClick={() => handleToggleBranchAssignment(m, b.id, assigned)}
                                className={`min-h-[40px] md:min-h-8 cursor-pointer rounded-lg px-3 py-1.5 md:py-1 text-[11px] font-bold transition ${
                                    assigned
                                        ? 'border border-emerald-300 bg-emerald-100 text-emerald-800 hover:bg-emerald-200/70'
                                        : 'border border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                                } disabled:cursor-not-allowed disabled:opacity-50`}
                            >
                                {assigned ? 'Assigned' : 'Unassigned'}
                            </button>
                        );
                    },
                })
            ),
        ],
        [branches, isReadOnly, canManageTeam, busyMatrixKey]
    );

    const directoryFilters = useMemo(() => {
        const list = [
            {
                key: 'role',
                label: 'Filter by role',
                value: roleFilter === 'all' ? '' : roleFilter,
                allLabel: 'All Roles',
                options: [
                    { value: 'org_owner', label: 'Clinic Owner' },
                    { value: 'admin', label: 'Clinic Admin' },
                    { value: 'branch_admin', label: 'Branch Manager' },
                    { value: 'doctor', label: 'Doctor' },
                    { value: 'staff', label: 'Staff' },
                ],
                onChange: (val: string) => {
                    setRoleFilter(val || 'all');
                    setCurrentPage(1);
                },
            },
            {
                key: 'status',
                label: 'Filter by status',
                value: statusFilter === 'all' ? '' : statusFilter,
                allLabel: 'All Statuses',
                options: [
                    { value: 'active', label: 'Active' },
                    { value: 'suspended', label: 'Suspended' },
                    { value: 'inactive', label: 'Revoked / Inactive' },
                ],
                onChange: (val: string) => {
                    setStatusFilter(val || 'all');
                    setCurrentPage(1);
                },
            },
        ];

        if (branches.length > 1) {
            list.push({
                key: 'branch',
                label: 'Filter by branch',
                value: branchFilter === 'all' ? '' : branchFilter,
                allLabel: 'All Branches',
                options: branches.map((b) => ({ value: String(b.id), label: b.name })),
                onChange: (val: string) => {
                    setBranchFilter(val || 'all');
                    setCurrentPage(1);
                },
            });
        }

        return list;
    }, [roleFilter, statusFilter, branchFilter, branches]);

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-staff"
            title="Staff Management"
        >
            <Head title="Staff Management · Clinic Admin · DENTRA" />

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
                            <span className="truncate font-bold text-slate-800">Staff Management</span>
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
                                Staff Management
                            </h1>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Manage workforce members, invitations, role permissions, and branch assignments.
                            </p>
                        </div>
                        {canInviteStaff && (
                            <div className="flex w-full shrink-0 items-center sm:w-auto">
                                <button
                                    type="button"
                                    data-testid="btn-invite-team-member"
                                    onClick={() => setShowInviteModal(true)}
                                    className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#1a3a6c]"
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

                {/* Workflow Mode Filter inside Staff Management */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div
                        className="no-scrollbar inline-flex w-full sm:w-auto overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 text-xs shadow-2xs"
                        role="tablist"
                        aria-label="Staff management views"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'directory'}
                            data-testid="staff-view-directory"
                            onClick={() => setViewMode('directory')}
                            className={`min-h-[44px] md:min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 sm:px-3.5 py-2 md:py-1.5 font-bold transition ${
                                viewMode === 'directory' ? 'bg-[#122a50] text-white' : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            Staff Directory ({members.length})
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'invitations'}
                            data-testid="staff-view-invitations"
                            onClick={() => setViewMode('invitations')}
                            className={`min-h-[44px] md:min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 sm:px-3.5 py-2 md:py-1.5 font-bold transition ${
                                viewMode === 'invitations' ? 'bg-[#122a50] text-white' : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            Invitations ({pendingInvitationsCount} pending)
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'matrix'}
                            data-testid="staff-view-matrix"
                            onClick={() => setViewMode('matrix')}
                            className={`min-h-[44px] md:min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3 sm:px-3.5 py-2 md:py-1.5 font-bold transition ${
                                viewMode === 'matrix' ? 'bg-[#122a50] text-white' : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            Branch Matrix
                        </button>
                    </div>
                </div>

                {viewMode === 'directory' && (
                    <DataTable
                        caption="Workforce directory"
                        testId="team-members-table"
                        columns={directoryColumns}
                        data={paginatedMembers}
                        getRowKey={(m) => String(m.user_id)}
                        toolbar={
                            <div>
                                <div className="border-b border-slate-100 px-4 py-3.5 sm:px-6">
                                    <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                                        Workforce Directory ({filteredMembers.length})
                                    </h2>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        Review active, suspended, and revoked accounts; adjust roles, branches, or delegated capabilities.
                                    </p>
                                </div>
                                <TableToolbar
                                    embedded
                                    search={{
                                        value: searchQuery,
                                        onChange: (value) => {
                                            setSearchQuery(value);
                                            setCurrentPage(1);
                                        },
                                        placeholder: 'Search name, email, or WF code...',
                                        label: 'Search team directory',
                                        testId: 'input-search-team',
                                    }}
                                    filters={directoryFilters}
                                    hasActiveFilters={hasActiveDirectoryFilters}
                                    onResetFilters={resetDirectoryFilters}
                                />
                            </div>
                        }
                        mobileCard={(m) => (
                            <div className="space-y-3" data-testid={`staff-card-${m.user_id}`}>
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
                                        <div className="text-[10px] font-bold uppercase text-slate-400">Code</div>
                                        <div className="font-mono font-semibold text-slate-700 tabular-nums">
                                            {m.workforce_code || `WF-${m.user_id}`}
                                        </div>
                                    </div>
                                    <div className="rounded-lg bg-slate-50 p-2">
                                        <div className="text-[10px] font-bold uppercase text-slate-400">Role</div>
                                        <div className="break-words text-xs font-semibold leading-snug text-indigo-700">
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
                                        {isReadOnly || !canManageTeam ? 'View Details' : 'Manage Member'}
                                    </button>
                                </div>
                            </div>
                        )}
                        emptyState={{
                            title: 'No team members found',
                            description: 'No team members match the current filters.',
                            icon: 'bi-people',
                            secondaryActionLabel: hasActiveDirectoryFilters ? 'Clear filters' : undefined,
                            onSecondaryAction: hasActiveDirectoryFilters ? resetDirectoryFilters : undefined,
                            actionLabel: !hasActiveDirectoryFilters && canInviteStaff ? 'Invite Team Member' : undefined,
                            onAction: !hasActiveDirectoryFilters && canInviteStaff ? () => setShowInviteModal(true) : undefined,
                        }}
                        pagination={
                            filteredMembers.length > 0 ? (
                                <TablePagination
                                    embedded
                                    testId="staff-pagination"
                                    currentPage={safeCurrentPage}
                                    totalPages={totalPages}
                                    totalItems={filteredMembers.length}
                                    pageSize={pageSize}
                                    pageSizeOptions={[10, 25, 50, 100]}
                                    onPageChange={setCurrentPage}
                                    onPageSizeChange={(size) => {
                                        setPageSize(size);
                                        setCurrentPage(1);
                                    }}
                                    itemLabel="members"
                                />
                            ) : undefined
                        }
                    />
                )}

                {viewMode === 'invitations' && (
                    <DataTable
                        caption="Workforce onboarding invitations"
                        testId="invitations-table"
                        columns={invitationColumns}
                        data={filteredInvitations}
                        getRowKey={(inv) => String(inv.id)}
                        clientPagination={{
                            initialPageSize: 10,
                            pageSizeOptions: [10, 25, 50, 100],
                            itemLabel: 'invitations',
                        }}
                        toolbar={
                            <div>
                                <div className="border-b border-slate-100 px-4 py-3.5 sm:px-6">
                                    <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                                        Workforce Onboarding Invitations ({filteredInvitations.length})
                                    </h2>
                                    <p className="mt-0.5 text-xs text-slate-500">
                                        Track pending invites, resend email tokens, or revoke unused invitations.
                                    </p>
                                </div>
                                {invitations.length > 0 && (
                                    <TableToolbar
                                        embedded
                                        search={{
                                            value: invitationSearch,
                                            onChange: setInvitationSearch,
                                            placeholder: 'Search invitee name, email, or branch...',
                                            label: 'Search invitations',
                                        }}
                                        filters={[
                                            {
                                                key: 'invitation-status',
                                                label: 'Filter invitations by status',
                                                value: invitationStatusFilter === 'all' ? '' : invitationStatusFilter,
                                                allLabel: 'All Statuses',
                                                options: [
                                                    { value: 'pending', label: 'Pending' },
                                                    { value: 'accepted', label: 'Accepted' },
                                                    { value: 'revoked', label: 'Revoked' },
                                                    { value: 'expired', label: 'Expired' },
                                                ],
                                                onChange: (val) => setInvitationStatusFilter(val || 'all'),
                                            },
                                        ]}
                                        hasActiveFilters={hasActiveInvitationFilters}
                                        onResetFilters={() => {
                                            setInvitationSearch('');
                                            setInvitationStatusFilter('all');
                                        }}
                                    />
                                )}
                            </div>
                        }
                        mobileCard={(inv) => (
                            <div className="space-y-3" data-testid={`invitation-card-${inv.id}`}>
                                <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0">
                                        <div className="truncate text-sm font-bold text-slate-900">{inv.full_name}</div>
                                        <div className="truncate font-mono text-xs text-slate-400">{inv.email}</div>
                                    </div>
                                    <StatusBadge
                                        tone={resolveInvitationStatusTone(inv.status)}
                                        status={inv.status}
                                        dot
                                        size="sm"
                                        className="shrink-0"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-2 text-xs">
                                    <div className="rounded-lg bg-slate-50 p-2">
                                        <div className="text-[10px] font-bold uppercase text-slate-400">Role</div>
                                        <div className="break-words text-xs font-semibold leading-snug text-indigo-700">
                                            {formatRoleLabel(inv.role, inv.staff_category)}
                                        </div>
                                    </div>
                                    <div className="rounded-lg bg-slate-50 p-2">
                                        <div className="text-[10px] font-bold uppercase text-slate-400">Primary Branch</div>
                                        <div className="truncate text-[11px] font-semibold text-slate-700">
                                            {inv.primary_branch_name || 'Main Clinic'}
                                        </div>
                                    </div>
                                </div>

                                {!isReadOnly && canInviteStaff && inv.status === 'pending' ? (
                                    <div className="grid grid-cols-2 gap-2 pt-1">
                                        <button
                                            type="button"
                                            disabled={busyInvId === inv.id}
                                            onClick={() => handleResendInvitation(inv)}
                                            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                                        >
                                            Resend Invite
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busyInvId === inv.id}
                                            onClick={() => setConfirmRevokeInv(inv)}
                                            className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                        >
                                            Revoke
                                        </button>
                                    </div>
                                ) : (
                                    <div className="text-[11px] text-slate-400">
                                        Invited by {inv.invited_by_name}
                                    </div>
                                )}
                            </div>
                        )}
                        emptyState={{
                            title: 'No workforce invitations',
                            description: hasActiveInvitationFilters
                                ? 'No invitations match the current filters.'
                                : 'No workforce invitations recorded yet.',
                            icon: 'bi-envelope-paper',
                            secondaryActionLabel: hasActiveInvitationFilters ? 'Clear filters' : undefined,
                            onSecondaryAction: hasActiveInvitationFilters
                                ? () => {
                                      setInvitationSearch('');
                                      setInvitationStatusFilter('all');
                                  }
                                : undefined,
                            actionLabel: !hasActiveInvitationFilters && canInviteStaff ? 'Invite Team Member' : undefined,
                            onAction: !hasActiveInvitationFilters && canInviteStaff ? () => setShowInviteModal(true) : undefined,
                        }}
                    />
                )}

                {viewMode === 'matrix' && (
                    <DataTable
                        caption="Staff and doctor branch assignment matrix"
                        testId="staff-branch-matrix-table"
                        columns={matrixColumns}
                        data={members}
                        getRowKey={(m) => String(m.user_id)}
                        density="compact"
                        clientPagination={{
                            initialPageSize: 10,
                            pageSizeOptions: [10, 25, 50, 100],
                            itemLabel: 'members',
                        }}
                        toolbar={
                            <div className="border-b border-slate-100 px-4 py-3.5 sm:px-6">
                                <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900">
                                    Staff &amp; Doctor Branch Assignment Matrix
                                </h2>
                                <p className="mt-0.5 text-xs text-slate-500">
                                    Assign or remove active personnel per clinic branch within your authorized management scope.
                                </p>
                            </div>
                        }
                        emptyState={{
                            title: 'No personnel found',
                            description: 'Invite team members to configure per-branch assignments.',
                            icon: 'bi-grid-3x3-gap',
                        }}
                    />
                )}
            </div>

            <InviteTeamModal
                isOpen={showInviteModal}
                branches={branches}
                defaultRole="staff"
                allowAdminRoles={allowAdminRoles}
                onClose={() => setShowInviteModal(false)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadStaff();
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
                    reloadStaff();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />

            <ConfirmDialog
                open={Boolean(confirmRevokeInv)}
                onOpenChange={(open) => {
                    if (!open && busyInvId === null) {
                        setConfirmRevokeInv(null);
                    }
                }}
                title="Revoke Workforce Invitation"
                description={
                    confirmRevokeInv
                        ? `Revoke the pending invitation for ${confirmRevokeInv.full_name} (${confirmRevokeInv.email})? The invite link will immediately stop working and the reserved seat will be released.`
                        : ''
                }
                confirmLabel="Revoke Invitation"
                busyLabel="Revoking…"
                destructive
                busy={confirmRevokeInv !== null && busyInvId === confirmRevokeInv.id}
                testId="confirm-revoke-invitation-dialog"
                onConfirm={() => {
                    if (confirmRevokeInv) {
                        void handleRevokeInvitation(confirmRevokeInv);
                    }
                }}
            />
        </AppShellLayout>
    );
}
