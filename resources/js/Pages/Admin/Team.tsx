import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import type { AdminBaseProps, FoundationMember } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';

interface AdminTeamProps extends AdminBaseProps {
    members?: FoundationMember[];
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

    const filteredMembers = members.filter((m) => {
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
    });

    const reloadTeam = () => {
        router.reload({ only: ['members', 'branches', 'seatGovernance'] });
    };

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

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Team & Workforce Directory"
                subtitle="Search personnel, adjust role assignments, delegate capabilities, and configure branch permissions."
                actions={
                    canInvite ? (
                        <button
                            type="button"
                            data-testid="btn-invite-team-member"
                            onClick={() => setShowInviteModal(true)}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition min-h-[44px] md:min-h-9 w-full sm:w-auto"
                        >
                            <i className="bi bi-person-plus-fill" />
                            <span>Invite Team Member</span>
                        </button>
                    ) : undefined
                }
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="team"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="p-4 border-b border-slate-100 bg-slate-50/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Search Name / Email / Code
                            </label>
                            <input
                                type="search"
                                data-testid="team-search-input"
                                value={teamSearch}
                                onChange={(e) => setTeamSearch(e.target.value)}
                                placeholder="Search team directory..."
                                className="w-full px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Filter by Role
                            </label>
                            <select
                                data-testid="team-filter-role"
                                value={teamRoleFilter}
                                onChange={(e) => setTeamRoleFilter(e.target.value)}
                                className="w-full px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                            >
                                <option value="all">All Roles</option>
                                <option value="org_owner">Clinic Owner</option>
                                <option value="admin">Clinic Administrator</option>
                                <option value="branch_admin">Branch Manager</option>
                                <option value="doctor">Doctor / Dentist</option>
                                <option value="staff">Support Staff</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Filter by Branch
                            </label>
                            <select
                                data-testid="team-filter-branch"
                                value={teamBranchFilter}
                                onChange={(e) => setTeamBranchFilter(e.target.value)}
                                className="w-full px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                            >
                                <option value="all">All Branches</option>
                                {branches.map((b) => (
                                    <option key={b.id} value={String(b.id)}>
                                        {b.name}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                                Filter by Status
                            </label>
                            <select
                                data-testid="team-filter-status"
                                value={teamStatusFilter}
                                onChange={(e) => setTeamStatusFilter(e.target.value)}
                                className="w-full px-3 py-2 md:py-1.5 min-h-[44px] md:min-h-9 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                            >
                                <option value="all">All Statuses</option>
                                <option value="active">Active</option>
                                <option value="suspended">Suspended</option>
                                <option value="inactive">Revoked / Inactive</option>
                            </select>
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
                                    filteredMembers.map((m) => (
                                        <tr key={m.user_id} className="hover:bg-slate-50/50" data-testid={`team-member-row-${m.user_id}`}>
                                            <td className="py-3.5 px-4 font-bold text-slate-900">
                                                <div>{m.name}</div>
                                                <div className="text-[11px] text-slate-400 font-mono font-normal">{m.email}</div>
                                            </td>
                                            <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                {m.workforce_code || `WF-${m.user_id}`}
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-indigo-50 text-indigo-800 border border-indigo-200">
                                                    {m.tenant_role.replace('_', ' ')}
                                                </span>
                                                {m.staff_category && (
                                                    <div className="text-[11px] text-slate-500 mt-0.5 capitalize">
                                                        {m.staff_category.replace(/_/g, ' ')}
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
                                                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition min-h-[36px]"
                                                >
                                                    {isReadOnly ? 'View Details' : 'Manage Member'}
                                                </button>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Stacked Cards View (< 768px) */}
                    <div className="md:hidden divide-y divide-slate-100" data-testid="team-members-mobile-cards">
                        {filteredMembers.length === 0 ? (
                            <div className="p-6 text-center text-slate-400 italic text-xs">
                                No team members match the current filters.
                            </div>
                        ) : (
                            filteredMembers.map((m) => (
                                <div key={m.user_id} className="p-4 space-y-3" data-testid={`team-member-card-${m.user_id}`}>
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
                                            <div className="text-[10px] uppercase font-bold text-slate-400">Workforce Code</div>
                                            <div className="font-mono text-slate-700 font-semibold">{m.workforce_code || `WF-${m.user_id}`}</div>
                                        </div>
                                        <div className="bg-slate-50 p-2 rounded-lg">
                                            <div className="text-[10px] uppercase font-bold text-slate-400">Role</div>
                                            <div className="font-semibold text-indigo-700 uppercase text-[11px] truncate">
                                                {m.tenant_role.replace('_', ' ')}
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
                                            {isReadOnly ? 'View Details' : 'Manage Member'}
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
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

