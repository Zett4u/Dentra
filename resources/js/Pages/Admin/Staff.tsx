import { useMemo, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import type { AdminBaseProps, FoundationInvitation, FoundationMember } from '@/Components/Admin/types';
import { Pagination } from '@/Components/ui/Pagination';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';

type StaffViewMode = 'directory' | 'invitations' | 'matrix';

interface StaffPageProps extends AdminBaseProps {
    members?: FoundationMember[];
    invitations?: FoundationInvitation[];
    initialView?: StaffViewMode;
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
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [selectedMember, setSelectedMember] = useState<FoundationMember | null>(null);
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

    const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
    const safeCurrentPage = Math.min(currentPage, totalPages);
    const paginatedMembers = useMemo(() => {
        const start = (safeCurrentPage - 1) * pageSize;
        return filteredMembers.slice(start, start + pageSize);
    }, [filteredMembers, safeCurrentPage, pageSize]);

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
        }
    };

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

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Staff Management"
                subtitle="Search workforce members, onboard staff via invitation, configure roles & capabilities, manage suspension, and assign operational branches."
                actions={
                    canInviteStaff ? (
                        <button
                            type="button"
                            data-testid="btn-invite-team-member"
                            onClick={() => setShowInviteModal(true)}
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition w-full sm:w-auto"
                        >
                            <i className="bi bi-person-plus-fill" />
                            <span>Invite Team Member</span>
                        </button>
                    ) : null
                }
            />

            <div className="space-y-5 mt-4">
                <AdminModuleNav
                    activeModule="staff"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                {/* Workflow Mode Filter inside Staff Management */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex w-full sm:w-auto overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 text-xs shadow-2xs" role="tablist" aria-label="Staff management views">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={viewMode === 'directory'}
                            data-testid="staff-view-directory"
                            onClick={() => setViewMode('directory')}
                            className={`min-h-[44px] md:min-h-9 px-3.5 py-2 md:py-1.5 rounded-lg font-bold transition whitespace-nowrap shrink-0 ${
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
                            className={`min-h-[44px] md:min-h-9 px-3.5 py-2 md:py-1.5 rounded-lg font-bold transition whitespace-nowrap shrink-0 ${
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
                            className={`min-h-[44px] md:min-h-9 px-3.5 py-2 md:py-1.5 rounded-lg font-bold transition whitespace-nowrap shrink-0 ${
                                viewMode === 'matrix' ? 'bg-[#122a50] text-white' : 'text-slate-600 hover:bg-slate-50'
                            }`}
                        >
                            Branch Matrix
                        </button>
                    </div>
                </div>

                {viewMode === 'directory' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div>
                                <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                    Workforce Directory ({filteredMembers.length})
                                </h2>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    Review active, suspended, and revoked accounts; adjust roles, branches, or delegated capabilities.
                                </p>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap items-center gap-2">
                                <input
                                    type="search"
                                    value={searchQuery}
                                    onChange={(e) => {
                                        setSearchQuery(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    placeholder="Search name, email, or WF code..."
                                    data-testid="input-search-team"
                                    className="px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-slate-800 text-base sm:text-xs w-full sm:w-56"
                                />
                                <select
                                    value={roleFilter}
                                    onChange={(e) => {
                                        setRoleFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    aria-label="Filter by role"
                                    className="px-2.5 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs font-semibold text-slate-700 w-full sm:w-auto"
                                >
                                    <option value="all">All Roles</option>
                                    <option value="org_owner">Clinic Owner</option>
                                    <option value="admin">Clinic Admin</option>
                                    <option value="branch_admin">Branch Manager</option>
                                    <option value="doctor">Doctor</option>
                                    <option value="staff">Staff</option>
                                </select>
                                <select
                                    value={statusFilter}
                                    onChange={(e) => {
                                        setStatusFilter(e.target.value);
                                        setCurrentPage(1);
                                    }}
                                    aria-label="Filter by status"
                                    className="px-2.5 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs font-semibold text-slate-700 w-full sm:w-auto"
                                >
                                    <option value="all">All Statuses</option>
                                    <option value="active">Active</option>
                                    <option value="suspended">Suspended</option>
                                    <option value="inactive">Revoked / Inactive</option>
                                </select>
                                {branches.length > 1 && (
                                    <select
                                        value={branchFilter}
                                        onChange={(e) => {
                                            setBranchFilter(e.target.value);
                                            setCurrentPage(1);
                                        }}
                                        aria-label="Filter by branch"
                                        className="px-2.5 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs font-semibold text-slate-700 w-full sm:w-auto"
                                    >
                                        <option value="all">All Branches</option>
                                        {branches.map((b) => (
                                            <option key={b.id} value={String(b.id)}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                )}
                            </div>
                        </div>

                        {/* Desktop Table View */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse" data-testid="team-members-table">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Team Member</th>
                                        <th className="py-3 px-4">Code</th>
                                        <th className="py-3 px-4">Role &amp; Sub-Category</th>
                                        <th className="py-3 px-4">Clinical Standing</th>
                                        <th className="py-3 px-4">Assigned Branches</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {filteredMembers.length === 0 ? (
                                        <tr>
                                            <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                                No team members match the current filters.
                                            </td>
                                        </tr>
                                    ) : (
                                        paginatedMembers.map((m) => (
                                            <tr key={m.user_id} className="hover:bg-slate-50/50" data-testid={`team-member-row-${m.user_id}`}>
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{m.name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{m.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                    {m.workforce_code || `WF-${m.user_id}`}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200/80">
                                                        {formatRoleLabel(m.tenant_role, m.staff_category)}
                                                    </span>
                                                    {m.staff_category && formatRoleLabel(m.tenant_role, m.staff_category) !== formatRoleLabel(m.tenant_role) && (
                                                        <div className="text-[11px] text-slate-500 mt-0.5">
                                                            {formatRoleLabel(m.tenant_role)}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    {m.tenant_role === 'doctor' ? (
                                                        <span
                                                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                                m.dentist_profile?.is_verified
                                                                    ? 'bg-emerald-100 text-emerald-800'
                                                                    : 'bg-amber-100 text-amber-800'
                                                            }`}
                                                        >
                                                            {m.dentist_profile?.is_verified
                                                                ? `Verified (${m.dentist_profile.license_number})`
                                                                : 'Unverified PRC'}
                                                        </span>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-400">Non-Clinical / Support</span>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <div className="flex flex-wrap gap-1">
                                                        {branches
                                                            .filter((b) => m.assigned_branch_ids.includes(b.id))
                                                            .map((b) => (
                                                                <span
                                                                    key={b.id}
                                                                    className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700"
                                                                >
                                                                    {b.name}
                                                                </span>
                                                            ))}
                                                        {m.assigned_branch_ids.length === 0 && (
                                                            <span className="text-[11px] text-rose-500 italic">No branch assigned</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        data-testid={`member-status-${m.user_id}`}
                                                        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                            m.status === 'active'
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : m.status === 'suspended'
                                                                  ? 'bg-amber-100 text-amber-800'
                                                                  : 'bg-rose-100 text-rose-800'
                                                        }`}
                                                    >
                                                        {m.status}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    <button
                                                        type="button"
                                                        data-testid={`btn-manage-member-${m.user_id}`}
                                                        onClick={() => setSelectedMember(m)}
                                                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition min-h-[32px]"
                                                    >
                                                        {isReadOnly || !canManageTeam ? 'View Details' : 'Manage Member'}
                                                    </button>
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile Stacked Cards View (< 768px) */}
                        <div className="md:hidden divide-y divide-slate-100" data-testid="staff-mobile-cards-list">
                            {filteredMembers.length === 0 ? (
                                <div className="p-6 text-center text-slate-400 italic text-xs">
                                    No team members match the current filters.
                                </div>
                            ) : (
                                paginatedMembers.map((m) => (
                                    <div key={m.user_id} className="p-4 space-y-3" data-testid={`staff-card-${m.user_id}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-bold text-sm text-slate-900 truncate">{m.name}</div>
                                                <div className="text-xs text-slate-400 font-mono truncate">{m.email}</div>
                                            </div>
                                            <span
                                                className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                    m.status === 'active'
                                                        ? 'bg-emerald-100 text-emerald-800'
                                                        : m.status === 'suspended'
                                                          ? 'bg-amber-100 text-amber-800'
                                                          : 'bg-rose-100 text-rose-800'
                                                }`}
                                            >
                                                {m.status}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                            <div className="bg-slate-50 p-2 rounded-lg">
                                                <div className="text-[10px] uppercase font-bold text-slate-400">Code</div>
                                                <div className="font-mono text-slate-700 font-semibold">{m.workforce_code || `WF-${m.user_id}`}</div>
                                            </div>
                                            <div className="bg-slate-50 p-2 rounded-lg">
                                                <div className="text-[10px] uppercase font-bold text-slate-400">Role</div>
                                                <div className="font-semibold text-indigo-700 text-xs leading-snug break-words">
                                                    {formatRoleLabel(m.tenant_role, m.staff_category)}
                                                </div>
                                            </div>
                                        </div>

                                        {m.tenant_role === 'doctor' && (
                                            <div className="text-xs">
                                                <span className="text-slate-400 mr-1.5 text-[11px]">PRC Standing:</span>
                                                <span
                                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                                                        m.dentist_profile?.is_verified
                                                            ? 'bg-emerald-100 text-emerald-800'
                                                            : 'bg-amber-100 text-amber-800'
                                                    }`}
                                                >
                                                    {m.dentist_profile?.is_verified
                                                        ? `Verified (${m.dentist_profile.license_number})`
                                                        : 'Unverified PRC'}
                                                </span>
                                            </div>
                                        )}

                                        <div>
                                            <div className="text-[10px] uppercase font-bold text-slate-400 mb-1">Assigned Branches</div>
                                            <div className="flex flex-wrap gap-1">
                                                {branches
                                                    .filter((b) => m.assigned_branch_ids.includes(b.id))
                                                    .map((b) => (
                                                        <span
                                                            key={b.id}
                                                            className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700"
                                                        >
                                                            {b.name}
                                                        </span>
                                                    ))}
                                                {m.assigned_branch_ids.length === 0 && (
                                                    <span className="text-[11px] text-rose-500 italic">No branch assigned</span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="pt-1">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedMember(m)}
                                                className="w-full inline-flex items-center justify-center min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition"
                                            >
                                                {isReadOnly || !canManageTeam ? 'View Details' : 'Manage Member'}
                                            </button>
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {filteredMembers.length > 0 && (
                            <div data-testid="staff-pagination" className="border-t border-slate-100 px-4 py-3 bg-slate-50/50">
                                <Pagination
                                    currentPage={safeCurrentPage}
                                    totalPages={totalPages}
                                    totalItems={filteredMembers.length}
                                    pageSize={pageSize}
                                    pageSizeOptions={[10, 25, 50]}
                                    onPageChange={setCurrentPage}
                                    onPageSizeChange={(size) => {
                                        setPageSize(size);
                                        setCurrentPage(1);
                                    }}
                                    itemLabel="members"
                                />
                            </div>
                        )}
                    </div>
                )}

                {viewMode === 'invitations' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100">
                            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                Workforce Onboarding Invitations ({invitations.length})
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Track pending invites, resend email tokens, or revoke unused invitations.
                            </p>
                        </div>

                        {/* Desktop Invitations Table View */}
                        <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse" data-testid="invitations-table">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Invitee</th>
                                        <th className="py-3 px-4">Assigned Role</th>
                                        <th className="py-3 px-4">Primary Branch</th>
                                        <th className="py-3 px-4 text-center">Status</th>
                                        <th className="py-3 px-4 text-right">Actions</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {invitations.length === 0 ? (
                                        <tr>
                                            <td colSpan={5} className="py-8 text-center text-slate-400 italic">
                                                No workforce invitations recorded yet.
                                            </td>
                                        </tr>
                                    ) : (
                                        invitations.map((inv) => (
                                            <tr key={inv.id} className="hover:bg-slate-50/50" data-testid={`invitation-row-${inv.id}`}>
                                                <td className="py-3.5 px-4 font-bold text-slate-900">
                                                    <div>{inv.full_name}</div>
                                                    <div className="text-[11px] text-slate-400 font-mono font-normal">{inv.email}</div>
                                                </td>
                                                <td className="py-3.5 px-4 text-xs font-semibold text-indigo-800">
                                                    {formatRoleLabel(inv.role, inv.staff_category)}
                                                    {inv.staff_category && formatRoleLabel(inv.role, inv.staff_category) !== formatRoleLabel(inv.role)
                                                        ? ` · ${formatRoleLabel(inv.role)}`
                                                        : ''}
                                                </td>
                                                <td className="py-3.5 px-4 text-slate-600">
                                                    {inv.primary_branch_name || 'Main Clinic'}
                                                </td>
                                                <td className="py-3.5 px-4 text-center">
                                                    <span
                                                        className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                            inv.status === 'pending'
                                                                ? 'bg-amber-100 text-amber-800'
                                                                : inv.status === 'accepted'
                                                                  ? 'bg-emerald-100 text-emerald-800'
                                                                  : 'bg-slate-100 text-slate-500'
                                                        }`}
                                                    >
                                                        {inv.status}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-right">
                                                    {!isReadOnly && canInviteStaff && inv.status === 'pending' ? (
                                                        <div className="flex justify-end gap-1.5">
                                                            <button
                                                                type="button"
                                                                disabled={busyInvId === inv.id}
                                                                data-testid={`btn-resend-invitation-${inv.id}`}
                                                                onClick={() => handleResendInvitation(inv)}
                                                                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs disabled:opacity-50 min-h-[32px]"
                                                            >
                                                                Resend
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={busyInvId === inv.id}
                                                                data-testid={`btn-revoke-invitation-${inv.id}`}
                                                                onClick={() => handleRevokeInvitation(inv)}
                                                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs border border-rose-200 disabled:opacity-50 min-h-[32px]"
                                                             >
                                                                Revoke
                                                            </button>
                                                        </div>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-400">
                                                            Invited by {inv.invited_by_name}
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>

                        {/* Mobile Invitations Cards View (< 768px) */}
                        <div className="md:hidden divide-y divide-slate-100" data-testid="invitations-mobile-cards-list">
                            {invitations.length === 0 ? (
                                <div className="p-6 text-center text-slate-400 italic text-xs">
                                    No workforce invitations recorded yet.
                                </div>
                            ) : (
                                invitations.map((inv) => (
                                    <div key={inv.id} className="p-4 space-y-3" data-testid={`invitation-card-${inv.id}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <div className="font-bold text-sm text-slate-900 truncate">{inv.full_name}</div>
                                                <div className="text-xs text-slate-400 font-mono truncate">{inv.email}</div>
                                            </div>
                                            <span
                                                className={`shrink-0 inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                    inv.status === 'pending'
                                                        ? 'bg-amber-100 text-amber-800'
                                                        : inv.status === 'accepted'
                                                          ? 'bg-emerald-100 text-emerald-800'
                                                          : 'bg-slate-100 text-slate-500'
                                                }`}
                                            >
                                                {inv.status}
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                            <div className="bg-slate-50 p-2 rounded-lg">
                                                <div className="text-[10px] uppercase font-bold text-slate-400">Role</div>
                                                <div className="font-semibold text-indigo-700 text-xs leading-snug break-words">
                                                    {formatRoleLabel(inv.role, inv.staff_category)}
                                                </div>
                                            </div>
                                            <div className="bg-slate-50 p-2 rounded-lg">
                                                <div className="text-[10px] uppercase font-bold text-slate-400">Primary Branch</div>
                                                <div className="font-semibold text-slate-700 text-[11px] truncate">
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
                                                    className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs disabled:opacity-50"
                                                >
                                                    Resend Invite
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busyInvId === inv.id}
                                                    onClick={() => handleRevokeInvitation(inv)}
                                                    className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs border border-rose-200 disabled:opacity-50"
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
                                ))
                            )}
                        </div>
                    </div>
                )}

                {viewMode === 'matrix' && (
                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                        <div className="px-5 py-4 border-b border-slate-100">
                            <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                                Staff &amp; Doctor Branch Assignment Matrix
                            </h2>
                            <p className="text-xs text-slate-500 mt-0.5">
                                Assign or remove active personnel per clinic branch within your authorized management scope.
                            </p>
                        </div>

                        <div className="overflow-x-auto -mx-1 px-1 sm:mx-0 sm:px-0">
                            <table className="w-full text-left text-xs border-collapse min-w-[500px]" data-testid="staff-branch-matrix-table">
                                <thead>
                                    <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                        <th className="py-3 px-4">Personnel</th>
                                        <th className="py-3 px-4">Role</th>
                                        {branches.map((b) => (
                                            <th key={b.id} className="py-3 px-4 text-center">
                                                {b.name}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {members.map((m) => (
                                        <tr key={m.user_id} className="hover:bg-slate-50/50">
                                            <td className="py-3 px-4 font-bold text-slate-900">{m.name}</td>
                                            <td className="py-3 px-4 text-xs font-semibold text-indigo-800">
                                                {formatRoleLabel(m.tenant_role, m.staff_category)}
                                            </td>
                                            {branches.map((b) => {
                                                const assigned = m.assigned_branch_ids.includes(b.id);
                                                const key = `${m.user_id}-${b.id}`;
                                                return (
                                                    <td key={b.id} className="py-3 px-4 text-center">
                                                        <button
                                                            type="button"
                                                            disabled={isReadOnly || !canManageTeam || busyMatrixKey === key}
                                                            data-testid={`staff-matrix-toggle-${m.user_id}-${b.id}`}
                                                            onClick={() => handleToggleBranchAssignment(m, b.id, assigned)}
                                                            className={`min-h-[44px] md:min-h-8 px-3 py-1.5 md:py-1 rounded-lg text-[11px] font-bold transition ${
                                                                assigned
                                                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                                    : 'bg-slate-100 text-slate-500 border border-slate-200 hover:bg-slate-200'
                                                            } disabled:opacity-50`}
                                                        >
                                                            {assigned ? 'Assigned' : 'Unassigned'}
                                                        </button>
                                                    </td>
                                                );
                                            })}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            <InviteTeamModal
                isOpen={showInviteModal}
                branches={branches}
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
        </AppShellLayout>
    );
}
