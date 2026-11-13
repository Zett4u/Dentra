import React, { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';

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
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMsg, setActionMsg] = useState<string | null>(null);

    // Invite form state
    const [inviteTenantId, setInviteTenantId] = useState<number | ''>(accounts.all_clinics[0]?.id || '');
    const [inviteBranchId, setInviteBranchId] = useState<number | ''>('');
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteRole, setInviteRole] = useState('doctor');

    const filteredBranches = accounts.all_branches.filter(
        (b) => inviteTenantId === '' || b.tenant_id === Number(inviteTenantId)
    );

    const handleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        router.get('/app/platform/accounts', { search }, { preserveState: true });
    };

    const handleStatusToggle = async (userId: number, currentStatus: string) => {
        const nextStatus = currentStatus === 'active' ? 'suspended' : 'active';
        if (!confirm(`Are you sure you want to set this user status to '${nextStatus}'?`)) return;

        try {
            await axios.patch(`/app/platform/accounts/${userId}/status`, { status: nextStatus });
            setActionMsg(`Account status updated to ${nextStatus}.`);
            router.reload({ only: ['accounts'] });
        } catch (err: any) {
            alert(err.response?.data?.error || err.response?.data?.message || 'Failed to update status.');
        }
    };

    const handleInviteSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);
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
        } catch (err: any) {
            alert(err.response?.data?.message || 'Failed to invite user.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const currentList: AccountUser[] = accounts[selectedTab] || [];

    return (
        <AppShellLayout
            activeSection="platform-accounts"
            title="Account Management — Enterprise Five-Role Authority"
            subtitle="Central identity verification, workforce memberships, and cross-clinic account administration"
        >
            <Head title="Platform Account Management" />

            <div className="max-w-7xl mx-auto space-y-6" data-testid="platform-accounts-root">
                {actionMsg && (
                    <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center justify-between">
                        <span>{actionMsg}</span>
                        <button type="button" onClick={() => setActionMsg(null)} className="text-emerald-900">×</button>
                    </div>
                )}

                {/* Top Action Bar: Search & Workforce Invitation */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                    <form onSubmit={handleSearch} className="flex items-center gap-2 w-full sm:w-auto">
                        <input
                            type="text"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search accounts by name or email..."
                            className="text-xs p-2.5 rounded-xl border border-slate-300 w-72 bg-white"
                            data-testid="input-search-accounts"
                        />
                        <button
                            type="submit"
                            className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
                        >
                            Search
                        </button>
                    </form>

                    <button
                        type="button"
                        data-testid="btn-open-invite-modal"
                        onClick={() => {
                            const firstBranch = filteredBranches[0];
                            if (firstBranch) setInviteBranchId(firstBranch.id);
                            setShowInviteModal(true);
                        }}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1a3a6c] transition shadow-2xs"
                    >
                        <i className="bi bi-person-plus-fill" />
                        <span>Invite Workforce User</span>
                    </button>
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
                            onClick={() => setSelectedTab(tab.id as any)}
                            className={`p-3.5 rounded-2xl border text-left transition ${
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
                    <table className="w-full text-left text-xs border-collapse" data-testid="accounts-directory-table">
                        <thead>
                            <tr className="border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] bg-slate-50">
                                <th className="py-3 px-4">User</th>
                                <th className="py-3 px-4">Role &amp; Details</th>
                                <th className="py-3 px-4">Clinic Memberships</th>
                                <th className="py-3 px-4 text-center">MFA Assurance</th>
                                <th className="py-3 px-4 text-center">Status</th>
                                <th className="py-3 px-4 text-right">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {currentList && currentList.length > 0 ? (
                                currentList.map((user) => (
                                    <tr key={user.id} className="hover:bg-slate-50/50" data-testid={`user-account-row-${user.id}`}>
                                        <td className="py-3.5 px-4">
                                            <div className="font-bold text-slate-900">{user.name}</div>
                                            <div className="text-[11px] font-mono text-slate-500">{user.email}</div>
                                        </td>
                                        <td className="py-3.5 px-4 text-slate-700">
                                            <div className="capitalize font-semibold">{user.role}</div>
                                            {user.doctor_details && (
                                                <div className="text-[11px] text-slate-500">
                                                    PRC: {user.doctor_details.license_number || 'Unverified'} · {user.doctor_details.specialization}
                                                </div>
                                            )}
                                        </td>
                                        <td className="py-3.5 px-4 text-slate-600">
                                            {user.is_platform_operator ? (
                                                <span className="text-purple-700 font-bold">Central Control Plane</span>
                                            ) : user.tenants && user.tenants.length > 0 ? (
                                                <div className="space-y-0.5">
                                                    {user.tenants.map((t) => (
                                                        <div key={t.tenant_id} className="text-[11px] font-medium text-slate-700">
                                                            {t.tenant_name} ({t.role})
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <span className="text-slate-400">None</span>
                                            )}
                                        </td>
                                        <td className="py-3.5 px-4 text-center">
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${user.mfa_enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                                                {user.mfa_enabled ? 'MFA Active' : 'Standard'}
                                            </span>
                                        </td>
                                        <td className="py-3.5 px-4 text-center">
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${user.status === 'active' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                                {user.status}
                                            </span>
                                        </td>
                                        <td className="py-3.5 px-4 text-right">
                                            <button
                                                type="button"
                                                data-testid={`btn-toggle-status-${user.id}`}
                                                onClick={() => handleStatusToggle(user.id, user.status)}
                                                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition border ${
                                                    user.status === 'active'
                                                        ? 'border-rose-200 text-rose-700 hover:bg-rose-50'
                                                        : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                                }`}
                                            >
                                                {user.status === 'active' ? 'Suspend' : 'Activate'}
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan={6} className="py-8 text-center text-slate-400">No accounts found matching this category.</td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* INVITE MODAL */}
            {showInviteModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
                        <h3 className="text-base font-bold text-slate-900">Invite Workforce Account</h3>
                        <form onSubmit={handleInviteSubmit} className="space-y-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Target Clinic</label>
                                <select
                                    value={inviteTenantId}
                                    onChange={(e) => {
                                        setInviteTenantId(Number(e.target.value));
                                        const bList = accounts.all_branches.filter((b) => b.tenant_id === Number(e.target.value));
                                        const firstB = bList[0];
                                        if (firstB) setInviteBranchId(firstB.id);
                                    }}
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    data-testid="select-invite-clinic"
                                >
                                    {accounts.all_clinics.map((c) => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Assigned Branch</label>
                                <select
                                    value={inviteBranchId}
                                    onChange={(e) => setInviteBranchId(Number(e.target.value))}
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    data-testid="select-invite-branch"
                                >
                                    {filteredBranches.map((b) => (
                                        <option key={b.id} value={b.id}>{b.name}</option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Workforce Role</label>
                                <select
                                    value={inviteRole}
                                    onChange={(e) => setInviteRole(e.target.value)}
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    data-testid="select-invite-role"
                                >
                                    <option value="doctor">Doctor</option>
                                    <option value="staff">Receptionist / Staff</option>
                                    <option value="branch_admin">Branch Admin</option>
                                    <option value="admin">Clinic Admin</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Email Address</label>
                                <input
                                    type="email"
                                    required
                                    value={inviteEmail}
                                    onChange={(e) => setInviteEmail(e.target.value)}
                                    placeholder="dentist@clinic.ph"
                                    className="w-full text-xs p-2.5 rounded-xl border border-slate-300"
                                    data-testid="input-invite-email"
                                />
                            </div>
                            <div className="flex items-center justify-end gap-3 pt-2">
                                <button
                                    type="button"
                                    onClick={() => setShowInviteModal(false)}
                                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSubmitting}
                                    className="px-4 py-2 text-xs font-bold text-white bg-[#122a50] hover:bg-[#1a3a6c] rounded-xl"
                                    data-testid="btn-submit-workforce-invite"
                                >
                                    {isSubmitting ? 'Inviting...' : 'Send Invitation'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </AppShellLayout>
    );
}

