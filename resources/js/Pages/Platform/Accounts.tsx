import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { UserAccessManagementDrawer } from '@/Components/platform/UserAccessManagementDrawer';
import { Pagination } from '@/Components/ui/Pagination';
import { ConfirmModal, Modal } from '@/Components/ui/Modal';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';

interface AccountUser {
    id: number;
    name: string;
    first_name: string;
    last_name: string;
    email: string;
    status: string;
    role: string;
    is_platform_operator: boolean;
    mfa_enabled: boolean;
    created_at?: string;
    tenants?: Array<{
        tenant_id: number;
        tenant_name: string;
        role: string;
        status: string;
    }>;
    doctor_details?: {
        license_number?: string | null;
        specialization: string;
        verification_status: string;
        can_prescribe: boolean;
    };
}

interface AccountsData {
    summary: {
        total_users: number;
        super_admins: number;
        clinic_admins: number;
        doctors: number;
        receptionists: number;
        patients: number;
    };
    super_admins: AccountUser[];
    clinic_admins: AccountUser[];
    doctors: AccountUser[];
    receptionists: AccountUser[];
    patients: AccountUser[];
    all_clinics: Array<{ id: number; name: string; slug: string }>;
    all_branches: Array<{ id: number; tenant_id: number; name: string }>;
}

interface Props {
    accounts: AccountsData;
    currentFilter: string;
    searchQuery: string;
}

export default function PlatformAccounts({ accounts, currentFilter: _currentFilter = 'all', searchQuery = '' }: Props) {
    const [selectedTab, setSelectedTab] = useState<'super_admins' | 'clinic_admins' | 'doctors' | 'receptionists' | 'patients'>(
        'super_admins'
    );
    const [search, setSearch] = useState(searchQuery);
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [showSuperAdminModal, setShowSuperAdminModal] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [inviteFormError, setInviteFormError] = useState<string | null>(null);
    const [superAdminFormError, setSuperAdminFormError] = useState<string | null>(null);
    const [pendingStatusUser, setPendingStatusUser] = useState<{
        id: number;
        name: string;
        currentStatus: string;
    } | null>(null);
    const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

    // Access Management Drawer state
    const [isAccessDrawerOpen, setIsAccessDrawerOpen] = useState(false);
    const [drawerInitialTab, setDrawerInitialTab] = useState<'password' | 'status_sessions' | 'roles' | 'security'>('password');
    const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
    const [selectedUserData, setSelectedUserData] = useState<any | null>(null);
    const [currentPage, setCurrentPage] = useState(1);
    const [perPage, setPerPage] = useState(25);

    // Workforce Invite form state
    const [inviteTenantId, setInviteTenantId] = useState<number | ''>(accounts.all_clinics[0]?.id || '');
    const [inviteBranchId, setInviteBranchId] = useState<number | ''>('');
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteRole, setInviteRole] = useState('doctor');

    // Super Admin Invite form state
    const [superAdminEmail, setSuperAdminEmail] = useState('');
    const [superAdminFirstName, setSuperAdminFirstName] = useState('');
    const [superAdminLastName, setSuperAdminLastName] = useState('');
    const [superAdminReason, setSuperAdminReason] = useState('');

    const filteredBranches = accounts.all_branches.filter(
        (b) => inviteTenantId === '' || b.tenant_id === Number(inviteTenantId)
    );

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        router.get('/app/platform/accounts', { search }, { preserveState: true });
    };

    const handleConfirmStatusToggle = async () => {
        if (!pendingStatusUser) return;
        const nextStatus = pendingStatusUser.currentStatus === 'active' ? 'suspended' : 'active';
        setIsUpdatingStatus(true);
        setActionError(null);

        try {
            await axios.patch(`/app/platform/accounts/${pendingStatusUser.id}/status`, { status: nextStatus });
            setActionMsg(`Account status updated to ${nextStatus}.`);
            setPendingStatusUser(null);
            router.reload({ only: ['accounts'] });
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to update status.'));
            setPendingStatusUser(null);
        } finally {
            setIsUpdatingStatus(false);
        }
    };

    const handleInviteSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setInviteFormError(null);
        try {
            await axios.post('/app/platform/accounts/invite', {
                tenant_id: inviteTenantId,
                branch_id: inviteBranchId || filteredBranches[0]?.id,
                email: inviteEmail,
                role: inviteRole,
            });
            setShowInviteModal(false);
            setInviteEmail('');
            setActionMsg(`Workforce invitation created for ${inviteEmail}.`);
            router.reload({ only: ['accounts'] });
        } catch (err: unknown) {
            setInviteFormError(extractAxiosError(err, 'Failed to invite user.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSuperAdminInviteSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
        setSuperAdminFormError(null);
        try {
            const resp = await axios.post('/app/platform/accounts/super-admin/invite', {
                email: superAdminEmail,
                first_name: superAdminFirstName,
                last_name: superAdminLastName,
                reason: superAdminReason || 'Authorized platform expansion',
            });
            setShowSuperAdminModal(false);
            setSuperAdminEmail('');
            setSuperAdminFirstName('');
            setSuperAdminLastName('');
            setSuperAdminReason('');
            setActionMsg(resp.data?.message || `Super Admin invitation contract issued for ${superAdminEmail}.`);
            router.reload({ only: ['accounts'] });
        } catch (err: unknown) {
            setSuperAdminFormError(extractAxiosError(err, 'Failed to issue Super Admin invitation.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const currentList: AccountUser[] = accounts[selectedTab] || [];
    const totalPages = Math.ceil(currentList.length / perPage) || 1;
    const paginatedList = currentList.slice((currentPage - 1) * perPage, currentPage * perPage);
    const pendingNextStatus = pendingStatusUser?.currentStatus === 'active' ? 'suspended' : 'active';

    return (
        <AppShellLayout
            activeSection="platform-accounts"
            title="Account Management — Enterprise Five-Role Authority"
            subtitle="Central identity verification, workforce memberships, and cross-clinic account administration"
        >
            <Head title="Platform Account Management" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-accounts-root">
                {actionError && (
                    <AlertBanner
                        tone="danger"
                        title="Account action failed"
                        role="alert"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionError(null)}
                                aria-label="Dismiss error"
                                className="rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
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
                        title="Account action completed"
                        role="status"
                        action={
                            <button
                                type="button"
                                onClick={() => setActionMsg(null)}
                                aria-label="Dismiss notice"
                                className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionMsg}
                    </AlertBanner>
                )}

                {/* Top Action Bar: Search & Invitations */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                    <form onSubmit={handleSearch} className="flex items-center gap-2 w-full sm:w-auto">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search accounts by name or email..."
                            aria-label="Search accounts by name or email"
                            className="min-h-[44px] md:min-h-9 text-base sm:text-xs p-2.5 rounded-xl border border-slate-300 w-full sm:w-72 bg-white text-slate-900"
                            data-testid="input-search-accounts"
                        />
                        <button
                            type="submit"
                            className="min-h-[44px] md:min-h-9 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0 cursor-pointer"
                        >
                            Search
                        </button>
                    </form>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
                        <button
                            type="button"
                            data-testid="btn-open-superadmin-invite-modal"
                            onClick={() => {
                                setSuperAdminFormError(null);
                                setShowSuperAdminModal(true);
                            }}
                            className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 gap-2 px-3.5 py-2 rounded-xl bg-purple-900 text-purple-100 text-xs font-bold hover:bg-purple-950 transition shadow-2xs cursor-pointer w-full sm:w-auto"
                        >
                            <i className="bi bi-shield-plus" />
                            <span>Invite Super Admin</span>
                        </button>

                        <button
                            type="button"
                            data-testid="btn-open-invite-modal"
                            onClick={() => {
                                setInviteFormError(null);
                                const firstBranch = filteredBranches[0];
                                if (firstBranch) setInviteBranchId(firstBranch.id);
                                setShowInviteModal(true);
                            }}
                            className="inline-flex items-center justify-center min-h-[44px] md:min-h-9 gap-2 px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition shadow-2xs cursor-pointer w-full sm:w-auto"
                        >
                            <i className="bi bi-person-plus-fill" />
                            <span>Invite Workforce User</span>
                        </button>
                    </div>
                </div>

                {/* 5 Product Role Tabs */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3" data-testid="account-role-tabs">
                    {[
                        { id: 'super_admins', label: 'Super Admins', count: accounts.summary.super_admins, icon: 'bi-shield-shaded' },
                        { id: 'clinic_admins', label: 'Clinic Admins', count: accounts.summary.clinic_admins, icon: 'bi-building-gear' },
                        { id: 'doctors', label: 'Doctors', count: accounts.summary.doctors, icon: 'bi-hospital' },
                        { id: 'receptionists', label: 'Receptionists', count: accounts.summary.receptionists, icon: 'bi-person-badge' },
                        { id: 'patients', label: 'Patients', count: accounts.summary.patients, icon: 'bi-person' },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            data-testid={`tab-role-${tab.id}`}
                            onClick={() => {
                                setSelectedTab(tab.id as any);
                                setCurrentPage(1);
                            }}
                            className={`p-3.5 rounded-2xl border text-left transition min-h-[44px] ${
                                selectedTab === tab.id
                                    ? 'bg-[#122a50] text-white border-[#122a50] shadow-sm'
                                    : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                            }`}
                        >
                            <div className="flex items-center justify-between text-xs opacity-80">
                                <span>{tab.label}</span>
                                <i className={`bi ${tab.icon}`} />
                            </div>
                            <div className="text-xl font-bold font-mono mt-1">{tab.count}</div>
                        </button>
                    ))}
                </div>

                {/* User Directory Table */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    <div className="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
                        <table className="w-full text-left text-xs border-collapse min-w-[700px]" data-testid="accounts-directory-table">
                            <thead>
                                <tr className="border-b border-slate-200 text-slate-600 font-bold uppercase text-[10px] bg-slate-50">
                                    <th className="py-3 px-4">User Identity</th>
                                    <th className="py-3 px-4">Role &amp; Details</th>
                                    <th className="py-3 px-4">Clinic Memberships</th>
                                    <th className="py-3 px-4">MFA Status</th>
                                    <th className="py-3 px-4">Account Status</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {paginatedList.length > 0 ? (
                                    paginatedList.map((u) => (
                                        <tr key={u.id} className="hover:bg-slate-50/50" data-testid={`account-row-${u.id}`}>
                                            <td className="py-3 px-4">
                                                <div className="font-bold text-slate-900">{u.name}</div>
                                                <div className="font-mono text-[11px] text-slate-600">{u.email}</div>
                                            </td>
                                            <td className="py-3 px-4">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="font-semibold text-slate-700">{formatRoleLabel(u.role)}</span>
                                                    {u.is_platform_operator && (
                                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                                            OPERATOR
                                                        </span>
                                                    )}
                                                </div>
                                                {u.doctor_details && (
                                                    <div className="text-[10px] text-slate-600 mt-0.5">
                                                        Lic: {u.doctor_details.license_number || 'N/A'} · {u.doctor_details.specialization}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-3 px-4">
                                                {u.tenants && u.tenants.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1">
                                                        {u.tenants.map((t) => (
                                                            <span
                                                                key={t.tenant_id}
                                                                className="px-2 py-0.5 rounded text-[10px] bg-slate-100 text-slate-700 border border-slate-200"
                                                            >
                                                                {t.tenant_name} ({formatRoleLabel(t.role)})
                                                            </span>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <span className="text-slate-600 text-[11px]">System / No Clinics</span>
                                                )}
                                            </td>
                                            <td className="py-3 px-4">
                                                {u.mfa_enabled ? (
                                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                        MFA ENFORCED
                                                    </span>
                                                ) : (
                                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                                        STANDARD
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-3 px-4">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        u.status === 'active'
                                                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                                                    }`}
                                                >
                                                    {u.status}
                                                </span>
                                            </td>
                                            <td className="py-3 px-4 text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedUserId(u.id);
                                                            setSelectedUserData(u);
                                                            setDrawerInitialTab('password');
                                                            setIsAccessDrawerOpen(true);
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[#122a50] text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                                        data-testid={`btn-password-reset-${u.id}`}
                                                    >
                                                        <i className="bi bi-key" />
                                                        <span>Password / Reset</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setSelectedUserId(u.id);
                                                            setSelectedUserData(u);
                                                            setDrawerInitialTab('status_sessions');
                                                            setIsAccessDrawerOpen(true);
                                                        }}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                                        data-testid={`btn-manage-access-${u.id}`}
                                                    >
                                                        <i className="bi bi-shield-lock text-slate-500" />
                                                        <span>Manage Access</span>
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setPendingStatusUser({
                                                                id: u.id,
                                                                name: u.name,
                                                                currentStatus: u.status,
                                                            })
                                                        }
                                                        className={`inline-flex items-center justify-center px-2.5 py-1.5 min-h-[36px] rounded-xl text-xs font-bold transition cursor-pointer ${
                                                            u.status === 'active'
                                                                ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                                                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                                                        }`}
                                                        data-testid={`btn-toggle-status-${u.id}`}
                                                    >
                                                        {u.status === 'active' ? 'Suspend' : 'Activate'}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                ) : (
                                    <tr>
                                        <td colSpan={6} className="py-8 text-center text-slate-600">
                                            Zero accounts found in this role category.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination */}
                    <Pagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        totalItems={currentList.length}
                        pageSize={perPage}
                        pageSizeOptions={[10, 25, 50, 100]}
                        onPageChange={setCurrentPage}
                        onPageSizeChange={(sz) => {
                            setPerPage(sz);
                            setCurrentPage(1);
                        }}
                        itemLabel="accounts"
                    />
                </div>

                {/* Super Admin Invitation Modal */}
                <Modal
                    isOpen={showSuperAdminModal}
                    onClose={() => {
                        if (!isSubmitting) {
                            setShowSuperAdminModal(false);
                            setSuperAdminFormError(null);
                        }
                    }}
                    title="Invite Platform Super Admin"
                    subtitle="Central Identity Authority Delegation"
                    size="lg"
                    testId="modal-superadmin-invite"
                    closeOnBackdropClick={!isSubmitting}
                    closeOnEscape={!isSubmitting}
                    icon={
                        <div className="h-9 w-9 rounded-xl bg-purple-50 text-purple-700 border border-purple-200 flex items-center justify-center font-bold">
                            <i className="bi bi-shield-plus" aria-hidden="true" />
                        </div>
                    }
                    secondaryAction={{
                        label: 'Cancel',
                        onClick: () => {
                            setShowSuperAdminModal(false);
                            setSuperAdminFormError(null);
                        },
                        disabled: isSubmitting,
                    }}
                    primaryAction={{
                        label: 'Issue Central Invitation',
                        type: 'submit',
                        form: 'form-superadmin-invite',
                        variant: 'primary',
                        isLoading: isSubmitting,
                        loadingLabel: 'Issuing...',
                        testId: 'btn-submit-superadmin-invite',
                    }}
                >
                    <div className="space-y-4">
                        {/* Central Identity Policy Card */}
                        <div className="p-3.5 rounded-xl bg-purple-50/70 border border-purple-200 text-xs text-purple-900 space-y-1">
                            <div className="font-bold flex items-center gap-1.5">
                                <i className="bi bi-info-circle-fill text-purple-700" aria-hidden="true" />
                                <span>Central Security Guarantee</span>
                            </div>
                            <p className="text-[11px] text-purple-800 leading-relaxed">
                                Super Admin identities originate exclusively in <strong>Xoftware X</strong>. DENTRA does not create local passwords. The invited operator will receive a secure activation link from Central to establish their password and configure mandatory MFA.
                            </p>
                        </div>

                        {superAdminFormError && (
                            <AlertBanner
                                tone="danger"
                                title="Invitation failed"
                                role="alert"
                                action={
                                    <button
                                        type="button"
                                        onClick={() => setSuperAdminFormError(null)}
                                        aria-label="Dismiss error"
                                        className="rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                                    >
                                        Dismiss
                                    </button>
                                }
                            >
                                {superAdminFormError}
                            </AlertBanner>
                        )}

                        <form id="form-superadmin-invite" onSubmit={handleSuperAdminInviteSubmit} className="space-y-4 text-xs">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">First Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={superAdminFirstName}
                                        onChange={(e) => setSuperAdminFirstName(e.target.value)}
                                        placeholder="Operator first name"
                                        className="w-full p-2.5 rounded-xl border border-slate-300 text-slate-900"
                                        data-testid="input-superadmin-first-name"
                                    />
                                </div>
                                <div>
                                    <label className="block font-bold text-slate-700 mb-1">Last Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={superAdminLastName}
                                        onChange={(e) => setSuperAdminLastName(e.target.value)}
                                        placeholder="Operator last name"
                                        className="w-full p-2.5 rounded-xl border border-slate-300 text-slate-900"
                                        data-testid="input-superadmin-last-name"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={superAdminEmail}
                                    onChange={(e) => setSuperAdminEmail(e.target.value)}
                                    placeholder="operator@xoftwarex.com"
                                    className="w-full p-2.5 rounded-xl border border-slate-300 text-slate-900"
                                    data-testid="input-superadmin-email"
                                />
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Delegation Justification</label>
                                <input
                                    type="text"
                                    value={superAdminReason}
                                    onChange={(e) => setSuperAdminReason(e.target.value)}
                                    placeholder="Reason for granting platform operator privileges"
                                    className="w-full p-2.5 rounded-xl border border-slate-300 text-slate-900"
                                    data-testid="input-superadmin-reason"
                                />
                            </div>
                        </form>
                    </div>
                </Modal>

                {/* Workforce Invite Modal */}
                <Modal
                    isOpen={showInviteModal}
                    onClose={() => {
                        if (!isSubmitting) {
                            setShowInviteModal(false);
                            setInviteFormError(null);
                        }
                    }}
                    title="Invite Clinic Workforce Member"
                    size="md"
                    testId="modal-workforce-invite"
                    closeOnBackdropClick={!isSubmitting}
                    closeOnEscape={!isSubmitting}
                    secondaryAction={{
                        label: 'Cancel',
                        onClick: () => {
                            setShowInviteModal(false);
                            setInviteFormError(null);
                        },
                        disabled: isSubmitting,
                    }}
                    primaryAction={{
                        label: 'Send Invitation',
                        type: 'submit',
                        form: 'form-workforce-invite',
                        variant: 'primary',
                        isLoading: isSubmitting,
                        loadingLabel: 'Sending...',
                        testId: 'btn-submit-invite',
                    }}
                >
                    <div className="space-y-4">
                        {inviteFormError && (
                            <AlertBanner
                                tone="danger"
                                title="Invitation failed"
                                role="alert"
                                action={
                                    <button
                                        type="button"
                                        onClick={() => setInviteFormError(null)}
                                        aria-label="Dismiss error"
                                        className="rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100 cursor-pointer"
                                    >
                                        Dismiss
                                    </button>
                                }
                            >
                                {inviteFormError}
                            </AlertBanner>
                        )}

                        <form id="form-workforce-invite" onSubmit={handleInviteSubmit} className="space-y-4 text-xs">
                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Select Clinic</label>
                                <select
                                    value={inviteTenantId}
                                    onChange={(e) => {
                                        setInviteTenantId(Number(e.target.value));
                                        setInviteBranchId('');
                                    }}
                                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                                    data-testid="select-invite-tenant"
                                >
                                    {accounts.all_clinics.map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Select Primary Branch</label>
                                <select
                                    value={inviteBranchId}
                                    onChange={(e) => setInviteBranchId(Number(e.target.value))}
                                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                                    data-testid="select-invite-branch"
                                >
                                    {filteredBranches.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={inviteEmail}
                                    onChange={(e) => setInviteEmail(e.target.value)}
                                    placeholder="dentist@clinic.com"
                                    className="w-full p-2.5 rounded-xl border border-slate-300 text-slate-900"
                                    data-testid="input-invite-email"
                                />
                            </div>

                            <div>
                                <label className="block font-bold text-slate-700 mb-1">Assigned Role</label>
                                <select
                                    value={inviteRole}
                                    onChange={(e) => setInviteRole(e.target.value)}
                                    className="w-full p-2.5 rounded-xl border border-slate-300 bg-white text-slate-900"
                                    data-testid="select-invite-role"
                                >
                                    <option value="admin">Clinic Administrator</option>
                                    <option value="doctor">Doctor / Dentist</option>
                                    <option value="staff">Receptionist / Staff</option>
                                </select>
                            </div>
                        </form>
                    </div>
                </Modal>

                {/* Status Toggle Confirmation Modal */}
                <ConfirmModal
                    isOpen={Boolean(pendingStatusUser)}
                    onClose={() => {
                        if (!isUpdatingStatus) setPendingStatusUser(null);
                    }}
                    onConfirm={handleConfirmStatusToggle}
                    title={pendingNextStatus === 'suspended' ? 'Suspend User Account' : 'Activate User Account'}
                    message={
                        pendingStatusUser ? (
                            <span>
                                Are you sure you want to set <strong>{pendingStatusUser.name}</strong>&apos;s status to{' '}
                                <span className="font-mono font-bold">{pendingNextStatus}</span>?
                            </span>
                        ) : null
                    }
                    confirmLabel={pendingNextStatus === 'suspended' ? 'Suspend Account' : 'Activate Account'}
                    variant={pendingNextStatus === 'suspended' ? 'danger' : 'teal'}
                    isLoading={isUpdatingStatus}
                    testId="confirm-modal-toggle-status"
                    confirmTestId="btn-confirm-toggle-status"
                    cancelTestId="btn-cancel-toggle-status"
                />

                {/* User Access Management Drawer */}
                <UserAccessManagementDrawer
                    isOpen={isAccessDrawerOpen}
                    onClose={() => {
                        setIsAccessDrawerOpen(false);
                        setSelectedUserId(null);
                        setSelectedUserData(null);
                    }}
                    userId={selectedUserId}
                    initialUser={selectedUserData}
                    initialTab={drawerInitialTab}
                    allClinics={accounts.all_clinics}
                    allBranches={accounts.all_branches}
                    onUserUpdated={() => {
                        router.reload({ only: ['accounts'] });
                    }}
                />
            </div>
        </AppShellLayout>
    );
}
