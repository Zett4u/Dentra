import React, { useMemo, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { UserAccessManagementDrawer } from '@/Components/platform/UserAccessManagementDrawer';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { AlertBanner } from '@/Components/ui/StateFeedback';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { TablePagination } from '@/Components/ui/TablePagination';
import { TableToolbar } from '@/Components/ui/TableToolbar';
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
    const [selectedUserData, setSelectedUserData] = useState<AccountUser | null>(null);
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

    const submitSearch = (nextSearch: string) => {
        setCurrentPage(1);
        router.get(
            '/app/platform/accounts',
            nextSearch.trim() ? { search: nextSearch.trim() } : {},
            { preserveState: true, preserveScroll: true }
        );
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

    const currentList = useMemo<AccountUser[]>(() => accounts[selectedTab] || [], [accounts, selectedTab]);
    const totalPages = Math.max(1, Math.ceil(currentList.length / perPage));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedList = useMemo(
        () => currentList.slice((safePage - 1) * perPage, safePage * perPage),
        [currentList, safePage, perPage]
    );
    const pendingNextStatus = pendingStatusUser?.currentStatus === 'active' ? 'suspended' : 'active';

    const columns: DataTableColumn<AccountUser>[] = useMemo(
        () => [
            {
                key: 'identity',
                header: 'User Identity',
                kind: 'text',
                sortValue: (u) => u.name.toLowerCase(),
                render: (u) => (
                    <div data-testid={`account-row-${u.id}`}>
                        <div className="font-semibold text-slate-900">{u.name}</div>
                        <div className="font-mono text-xs text-slate-500">{u.email}</div>
                    </div>
                ),
            },
            {
                key: 'role',
                header: 'Role & Details',
                kind: 'text',
                sortValue: (u) => formatRoleLabel(u.role),
                render: (u) => (
                    <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-700">{formatRoleLabel(u.role)}</span>
                            {u.is_platform_operator && (
                                <StatusBadge tone="brand" size="sm">
                                    Operator
                                </StatusBadge>
                            )}
                        </div>
                        {u.doctor_details && (
                            <div className="mt-0.5 text-xs text-slate-500">
                                Lic: {u.doctor_details.license_number || 'N/A'} · {u.doctor_details.specialization}
                            </div>
                        )}
                    </div>
                ),
            },
            {
                key: 'memberships',
                header: 'Clinic Memberships',
                kind: 'text',
                render: (u) =>
                    u.tenants && u.tenants.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                            {u.tenants.map((t) => (
                                <span
                                    key={t.tenant_id}
                                    className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                                >
                                    {t.tenant_name} ({formatRoleLabel(t.role)})
                                </span>
                            ))}
                        </div>
                    ) : (
                        <span className="text-xs text-slate-500">System / No Clinics</span>
                    ),
            },
            {
                key: 'mfa',
                header: 'MFA Status',
                kind: 'status',
                sortValue: (u) => (u.mfa_enabled ? 1 : 0),
                render: (u) =>
                    u.mfa_enabled ? (
                        <StatusBadge tone="success" size="sm" icon="bi-shield-check">
                            MFA Enforced
                        </StatusBadge>
                    ) : (
                        <StatusBadge tone="neutral" size="sm">
                            Standard
                        </StatusBadge>
                    ),
            },
            {
                key: 'status',
                header: 'Account Status',
                kind: 'status',
                sortValue: (u) => u.status,
                render: (u) => <StatusBadge status={u.status} dot size="sm" />,
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                render: (u) => (
                    <RowActionsCell>
                        <button
                            type="button"
                            onClick={() => {
                                setSelectedUserId(u.id);
                                setSelectedUserData(u);
                                setDrawerInitialTab('password');
                                setIsAccessDrawerOpen(true);
                            }}
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#122a50] shadow-2xs transition-colors hover:bg-slate-50"
                            data-testid={`btn-password-reset-${u.id}`}
                        >
                            <i className="bi bi-key" aria-hidden="true" />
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
                            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50"
                            data-testid={`btn-manage-access-${u.id}`}
                        >
                            <i className="bi bi-shield-lock text-slate-500" aria-hidden="true" />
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
                            className={`inline-flex h-8 cursor-pointer items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                                u.status === 'active'
                                    ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                            data-testid={`btn-toggle-status-${u.id}`}
                        >
                            {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                    </RowActionsCell>
                ),
            },
        ],
        []
    );

    return (
        <AppShellLayout
            activeSection="platform-accounts"
            title="Account Management — Enterprise Five-Role Authority"
            subtitle="Central identity verification, workforce memberships, and cross-clinic account administration"
        >
            <Head title="Platform Account Management" />

            <div className="mx-auto w-full max-w-7xl min-w-0 space-y-6" data-testid="platform-accounts-root">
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
                                className="cursor-pointer rounded-lg border border-red-300 bg-white px-2.5 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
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
                                className="cursor-pointer rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900 hover:bg-emerald-100"
                            >
                                Dismiss
                            </button>
                        }
                    >
                        {actionMsg}
                    </AlertBanner>
                )}

                {/* 5 Product Role Tabs */}
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5" data-testid="account-role-tabs">
                    {(
                        [
                            { id: 'super_admins', label: 'Super Admins', count: accounts.summary.super_admins, icon: 'bi-shield-shaded' },
                            { id: 'clinic_admins', label: 'Clinic Admins', count: accounts.summary.clinic_admins, icon: 'bi-building-gear' },
                            { id: 'doctors', label: 'Doctors', count: accounts.summary.doctors, icon: 'bi-hospital' },
                            { id: 'receptionists', label: 'Receptionists', count: accounts.summary.receptionists, icon: 'bi-person-badge' },
                            { id: 'patients', label: 'Patients', count: accounts.summary.patients, icon: 'bi-person' },
                        ] as const
                    ).map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            data-testid={`tab-role-${tab.id}`}
                            onClick={() => {
                                setSelectedTab(tab.id);
                                setCurrentPage(1);
                            }}
                            className={`min-h-[44px] cursor-pointer rounded-2xl border p-3.5 text-left transition ${
                                selectedTab === tab.id
                                    ? 'border-[#122a50] bg-[#122a50] text-white shadow-sm'
                                    : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                            }`}
                        >
                            <div className="flex items-center justify-between text-xs opacity-80">
                                <span>{tab.label}</span>
                                <i className={`bi ${tab.icon}`} aria-hidden="true" />
                            </div>
                            <div className="mt-1 text-xl font-bold tabular-nums">{tab.count.toLocaleString()}</div>
                        </button>
                    ))}
                </div>

                {/* User Directory Table */}
                <DataTable
                    caption="Platform user accounts directory"
                    columns={columns}
                    data={paginatedList}
                    getRowKey={(u) => String(u.id)}
                    testId="accounts-directory-table"
                    toolbar={
                        <TableToolbar
                            embedded
                            search={{
                                value: search,
                                onChange: setSearch,
                                onSubmit: submitSearch,
                                placeholder: 'Search accounts by name or email...',
                                label: 'Search accounts by name or email',
                                testId: 'input-search-accounts',
                            }}
                            hasActiveFilters={search.trim() !== ''}
                            onResetFilters={() => {
                                setSearch('');
                                submitSearch('');
                            }}
                            actions={
                                <>
                                    <button
                                        type="button"
                                        onClick={() => submitSearch(search)}
                                        className="inline-flex h-9 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-200"
                                    >
                                        Search
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="btn-open-superadmin-invite-modal"
                                        onClick={() => {
                                            setSuperAdminFormError(null);
                                            setShowSuperAdminModal(true);
                                        }}
                                        className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-purple-900 px-3 text-xs font-semibold text-purple-100 shadow-2xs transition hover:bg-purple-950"
                                    >
                                        <i className="bi bi-shield-plus" aria-hidden="true" />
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
                                        className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#122a50] px-3.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-[#1a3a6c]"
                                    >
                                        <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                        <span>Invite Workforce User</span>
                                    </button>
                                </>
                            }
                        />
                    }
                    emptyState={{
                        icon: 'bi-people',
                        title: 'Zero accounts found',
                        description: 'Zero accounts found in this role category.',
                    }}
                    pagination={
                        <TablePagination
                            currentPage={safePage}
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
                            testId="accounts-pagination"
                        />
                    }
                />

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
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-purple-200 bg-purple-50 font-bold text-purple-700">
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
                        <div className="space-y-1 rounded-xl border border-purple-200 bg-purple-50/70 p-3.5 text-xs text-purple-900">
                            <div className="flex items-center gap-1.5 font-bold">
                                <i className="bi bi-info-circle-fill text-purple-700" aria-hidden="true" />
                                <span>Central Security Guarantee</span>
                            </div>
                            <p className="text-[11px] leading-relaxed text-purple-800">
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
                                        className="cursor-pointer rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
                                    >
                                        Dismiss
                                    </button>
                                }
                            >
                                {superAdminFormError}
                            </AlertBanner>
                        )}

                        <form id="form-superadmin-invite" onSubmit={handleSuperAdminInviteSubmit} className="space-y-4 text-xs">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                    <label className="mb-1 block font-bold text-slate-700">First Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={superAdminFirstName}
                                        onChange={(e) => setSuperAdminFirstName(e.target.value)}
                                        placeholder="Operator first name"
                                        className="w-full rounded-xl border border-slate-300 p-2.5 text-slate-900"
                                        data-testid="input-superadmin-first-name"
                                    />
                                </div>
                                <div>
                                    <label className="mb-1 block font-bold text-slate-700">Last Name</label>
                                    <input
                                        type="text"
                                        required
                                        value={superAdminLastName}
                                        onChange={(e) => setSuperAdminLastName(e.target.value)}
                                        placeholder="Operator last name"
                                        className="w-full rounded-xl border border-slate-300 p-2.5 text-slate-900"
                                        data-testid="input-superadmin-last-name"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="mb-1 block font-bold text-slate-700">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={superAdminEmail}
                                    onChange={(e) => setSuperAdminEmail(e.target.value)}
                                    placeholder="operator@xoftwarex.com"
                                    className="w-full rounded-xl border border-slate-300 p-2.5 text-slate-900"
                                    data-testid="input-superadmin-email"
                                />
                            </div>

                            <div>
                                <label className="mb-1 block font-bold text-slate-700">Delegation Justification</label>
                                <input
                                    type="text"
                                    value={superAdminReason}
                                    onChange={(e) => setSuperAdminReason(e.target.value)}
                                    placeholder="Reason for granting platform operator privileges"
                                    className="w-full rounded-xl border border-slate-300 p-2.5 text-slate-900"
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
                                        className="cursor-pointer rounded-lg border border-red-300 bg-white px-2 py-1 text-xs font-bold text-red-900 hover:bg-red-100"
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
                                <label className="mb-1 block font-bold text-slate-700">Select Clinic</label>
                                <select
                                    value={inviteTenantId}
                                    onChange={(e) => {
                                        setInviteTenantId(Number(e.target.value));
                                        setInviteBranchId('');
                                    }}
                                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-slate-900"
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
                                <label className="mb-1 block font-bold text-slate-700">Select Primary Branch</label>
                                <select
                                    value={inviteBranchId}
                                    onChange={(e) => setInviteBranchId(Number(e.target.value))}
                                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-slate-900"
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
                                <label className="mb-1 block font-bold text-slate-700">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={inviteEmail}
                                    onChange={(e) => setInviteEmail(e.target.value)}
                                    placeholder="dentist@clinic.com"
                                    className="w-full rounded-xl border border-slate-300 p-2.5 text-slate-900"
                                    data-testid="input-invite-email"
                                />
                            </div>

                            <div>
                                <label className="mb-1 block font-bold text-slate-700">Assigned Role</label>
                                <select
                                    value={inviteRole}
                                    onChange={(e) => setInviteRole(e.target.value)}
                                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-slate-900"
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

                {/* Status Toggle Confirmation Dialog */}
                <ConfirmDialog
                    open={Boolean(pendingStatusUser)}
                    onOpenChange={(open) => {
                        if (!open && !isUpdatingStatus) setPendingStatusUser(null);
                    }}
                    onConfirm={handleConfirmStatusToggle}
                    title={pendingNextStatus === 'suspended' ? 'Suspend User Account' : 'Activate User Account'}
                    description={
                        pendingStatusUser ? (
                            <span>
                                Are you sure you want to set <strong>{pendingStatusUser.name}</strong>&apos;s status to{' '}
                                <span className="font-mono font-bold">{pendingNextStatus}</span>?
                            </span>
                        ) : null
                    }
                    confirmLabel={pendingNextStatus === 'suspended' ? 'Suspend Account' : 'Activate Account'}
                    tone={pendingNextStatus === 'suspended' ? 'destructive' : 'default'}
                    busy={isUpdatingStatus}
                    busyLabel="Updating…"
                    testId="confirm-modal-toggle-status"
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
