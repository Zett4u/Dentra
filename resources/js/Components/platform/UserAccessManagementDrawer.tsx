import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { Drawer } from '@/Components/ui/Drawer';
import { ConfirmModal } from '@/Components/ui/Modal';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';

export interface UserAccessData {
    id: number;
    name: string;
    first_name?: string;
    last_name?: string;
    email: string;
    phone?: string;
    role: string;
    status: string;
    is_platform_operator?: boolean;
    is_central_identity?: boolean;
    central_subject?: string | null;
    identity_authority?: string;
    mfa_enabled?: boolean;
    created_at?: string;
    memberships?: Array<{
        id: number;
        tenant_id: number;
        tenant_name: string;
        role: string;
        staff_category?: string;
        status: string;
        primary_branch_id?: number | null;
        primary_branch_name?: string;
    }>;
    recent_audits?: Array<{
        id: number;
        action: string;
        actor_type: string;
        occurred_at: string;
        context?: any;
    }>;
}

interface Props {
    isOpen: boolean;
    onClose: () => void;
    userId: number | null;
    initialUser?: Partial<UserAccessData> | null;
    initialTab?: 'password' | 'status_sessions' | 'roles' | 'security';
    allClinics?: Array<{ id: number; name: string; slug: string }>;
    allBranches?: Array<{ id: number; tenant_id: number; name: string }>;
    onUserUpdated?: () => void;
}

export const UserAccessManagementDrawer: React.FC<Props> = ({
    isOpen,
    onClose,
    userId,
    initialUser,
    initialTab = 'password',
    allClinics = [],
    allBranches = [],
    onUserUpdated,
}) => {
    const [activeTab, setActiveTab] = useState<'password' | 'status_sessions' | 'roles' | 'security'>(initialTab);
    const [user, setUser] = useState<UserAccessData | null>(null);
    const [loading, setLoading] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

    // Password State
    const [newPassword, setNewPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [requirePasswordChange, setRequirePasswordChange] = useState(true);
    const [revokeOnPasswordReset, setRevokeOnPasswordReset] = useState(true);
    const [isSavingPassword, setIsSavingPassword] = useState(false);
    const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);
    const [copiedNewPassword, setCopiedNewPassword] = useState(false);

    // Status State
    const [selectedStatus, setSelectedStatus] = useState<string>('active');
    const [statusReason, setStatusReason] = useState<string>('');
    const [isSavingStatus, setIsSavingStatus] = useState(false);

    // Sessions State
    const [isRevokingSessions, setIsRevokingSessions] = useState(false);

    // Role State
    const [selectedTenantId, setSelectedTenantId] = useState<number>(0);
    const [selectedRole, setSelectedRole] = useState<string>('staff');
    const [selectedStaffCategory, setSelectedStaffCategory] = useState<string>('');
    const [selectedPrimaryBranchId, setSelectedPrimaryBranchId] = useState<number>(0);
    const [isSavingRole, setIsSavingRole] = useState(false);

    // MFA State
    const [isResettingMfa, setIsResettingMfa] = useState(false);
    const [pendingSecurityAction, setPendingSecurityAction] = useState<'revoke_sessions' | 'reset_mfa' | null>(null);

    // Fetch user details when drawer opens
    useEffect(() => {
        if (!isOpen || !userId) {
            setUser(null);
            setFeedback(null);
            setNewPassword('');
            return;
        }

        setActiveTab(initialTab || 'password');

        // Initialize with available data
        if (initialUser) {
            setUser(initialUser as UserAccessData);
            setSelectedStatus(initialUser.status || 'active');
            setSelectedRole(initialUser.role || 'staff');
            if (initialUser.memberships && initialUser.memberships.length > 0) {
                const primary = initialUser.memberships[0];
                if (primary) {
                    setSelectedTenantId(primary.tenant_id);
                    setSelectedRole(primary.role || initialUser.role || 'staff');
                    setSelectedStaffCategory(primary.staff_category || '');
                    setSelectedPrimaryBranchId(primary.primary_branch_id || 0);
                }
            }
        }

        fetchUserDetails(userId);
    }, [isOpen, userId, initialTab]);

    const fetchUserDetails = async (id: number) => {
        setLoading(true);
        try {
            const resp = await axios.get(`/app/platform/accounts/${id}/details`);
            if (resp.data.success && resp.data.user) {
                const u: UserAccessData = resp.data.user;
                setUser(u);
                setSelectedStatus(u.status);
                setSelectedRole(u.role);
                if (u.memberships && u.memberships.length > 0) {
                    const primary = u.memberships[0];
                    if (primary) {
                        setSelectedTenantId(primary.tenant_id);
                        setSelectedRole(primary.role || u.role);
                        setSelectedStaffCategory(primary.staff_category || '');
                        setSelectedPrimaryBranchId(primary.primary_branch_id || 0);
                    }
                }
            }
        } catch (err: unknown) {
            setFeedback({
                type: 'error',
                message: extractAxiosError(err, 'Failed to load user access details.'),
            });
        } finally {
            setLoading(false);
        }
    };

    // Helper: Generate Secure Password
    const generateStrongPassword = () => {
        const length = 16;
        const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        const lower = 'abcdefghijkmnopqrstuvwxyz';
        const digits = '23456789';
        const symbols = '!@#$%^&*()-_=+';
        const all = upper + lower + digits + symbols;

        let pwd = '';
        pwd += upper[Math.floor(Math.random() * upper.length)];
        pwd += lower[Math.floor(Math.random() * lower.length)];
        pwd += digits[Math.floor(Math.random() * digits.length)];
        pwd += symbols[Math.floor(Math.random() * symbols.length)];

        for (let i = 4; i < length; i++) {
            pwd += all[Math.floor(Math.random() * all.length)];
        }

        // Shuffle
        pwd = pwd.split('').sort(() => 0.5 - Math.random()).join('');
        setNewPassword(pwd);
        setShowPassword(true);

        navigator.clipboard.writeText(pwd).then(() => {
            setCopiedNewPassword(true);
            setTimeout(() => setCopiedNewPassword(false), 2500);
        });
    };

    // Action 1: Direct Password Override
    const handleDirectPasswordReset = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!userId || !newPassword) return;

        setIsSavingPassword(true);
        setFeedback(null);

        try {
            const resp = await axios.post(`/app/platform/accounts/${userId}/reset-password`, {
                password: newPassword,
                require_password_change: requirePasswordChange,
                revoke_sessions: revokeOnPasswordReset,
            });

            setFeedback({ type: 'success', message: resp.data.message || 'Password successfully updated.' });
            setNewPassword('');
            fetchUserDetails(userId);
            if (onUserUpdated) onUserUpdated();
        } catch (err: unknown) {
            setFeedback({ type: 'error', message: extractAxiosError(err, 'Failed to update password.') });
        } finally {
            setIsSavingPassword(false);
        }
    };

    // Action 2: Send Password Recovery Email (Zero raw tokens or usable reset URLs exposed)
    const handleSendResetEmail = async (force: boolean = false) => {
        if (!userId) return;

        setIsSendingResetEmail(true);
        setFeedback(null);

        try {
            const resp = await axios.post(`/app/platform/accounts/${userId}/send-reset-link`, { force });
            if (resp.data.success) {
                setFeedback({
                    type: 'success',
                    message: resp.data.message || 'Password recovery email dispatched.',
                });
                fetchUserDetails(userId);
                if (onUserUpdated) onUserUpdated();
            }
        } catch (err: unknown) {
            setFeedback({ type: 'error', message: extractAxiosError(err, 'Failed to dispatch reset email.') });
        } finally {
            setIsSendingResetEmail(false);
        }
    };

    // Action 4: Save Account Status
    const handleSaveStatus = async () => {
        if (!userId) return;

        setIsSavingStatus(true);
        setFeedback(null);

        try {
            const resp = await axios.patch(`/app/platform/accounts/${userId}/status`, {
                status: selectedStatus,
                reason: statusReason,
            });

            setFeedback({ type: 'success', message: resp.data.message || 'Account status updated.' });
            fetchUserDetails(userId);
            if (onUserUpdated) onUserUpdated();
        } catch (err: unknown) {
            setFeedback({ type: 'error', message: extractAxiosError(err, 'Failed to update status.') });
        } finally {
            setIsSavingStatus(false);
        }
    };

    // Action 5: Revoke All Sessions
    const executeRevokeSessions = async () => {
        if (!userId) return;

        setIsRevokingSessions(true);
        setFeedback(null);

        try {
            const resp = await axios.post(`/app/platform/accounts/${userId}/revoke-sessions`);
            setFeedback({ type: 'success', message: resp.data.message || 'All user sessions terminated.' });
            setPendingSecurityAction(null);
            fetchUserDetails(userId);
            if (onUserUpdated) onUserUpdated();
        } catch (err: unknown) {
            setFeedback({ type: 'error', message: extractAxiosError(err, 'Failed to revoke sessions.') });
            setPendingSecurityAction(null);
        } finally {
            setIsRevokingSessions(false);
        }
    };

    // Action 6: Save Role & Branches
    const handleSaveRole = async () => {
        if (!userId) return;

        setIsSavingRole(true);
        setFeedback(null);

        try {
            const resp = await axios.patch(`/app/platform/accounts/${userId}/role`, {
                tenant_id: selectedTenantId || undefined,
                role: selectedRole,
                staff_category: selectedStaffCategory || undefined,
                primary_branch_id: selectedPrimaryBranchId || undefined,
            });

            setFeedback({ type: 'success', message: resp.data.message || 'User role and permissions updated.' });
            fetchUserDetails(userId);
            if (onUserUpdated) onUserUpdated();
        } catch (err: unknown) {
            setFeedback({ type: 'error', message: extractAxiosError(err, 'Failed to update permissions.') });
        } finally {
            setIsSavingRole(false);
        }
    };

    // Action 7: Reset MFA
    const executeResetMfa = async () => {
        if (!userId) return;

        setIsResettingMfa(true);
        setFeedback(null);

        try {
            const resp = await axios.post(`/app/platform/accounts/${userId}/reset-mfa`);
            setFeedback({ type: 'success', message: resp.data.message || 'Two-factor authentication reset.' });
            setPendingSecurityAction(null);
            fetchUserDetails(userId);
            if (onUserUpdated) onUserUpdated();
        } catch (err: unknown) {
            setFeedback({ type: 'error', message: extractAxiosError(err, 'Failed to reset MFA.') });
            setPendingSecurityAction(null);
        } finally {
            setIsResettingMfa(false);
        }
    };

    // Filter branches for selected clinic
    const availableBranches = allBranches.filter((b) => !selectedTenantId || b.tenant_id === selectedTenantId);

    const userName = user?.name || (initialUser?.first_name ? `${initialUser.first_name} ${initialUser.last_name}` : 'User Access Control');

    return (
        <>
        <Drawer
            isOpen={isOpen}
            onClose={onClose}
            title={userName}
            subtitle={loading ? 'Loading user details...' : (user?.email ? `${user.email} • ID #${user.id}` : 'Platform Security & Access Management')}
            widthClass="max-w-2xl"
        >
            <div className="space-y-6">
                {/* Feedback Notification Banner */}
                {feedback && (
                    <div
                        role={feedback.type === 'error' ? 'alert' : 'status'}
                        className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-3 ${
                            feedback.type === 'success'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                    >
                        <div className="flex items-center gap-2">
                            <i className={`bi ${feedback.type === 'success' ? 'bi-check-circle-fill text-emerald-600' : 'bi-exclamation-triangle-fill text-rose-600'} text-sm`} />
                            <span>{feedback.message}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setFeedback(null)}
                            aria-label="Dismiss notification"
                            className="text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                            <i className="bi bi-x" />
                        </button>
                    </div>
                )}

                {/* Identity Summary Pill Card */}
                {user && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="h-10 w-10 rounded-xl bg-[#122a50] text-white flex items-center justify-center font-bold text-sm shadow-sm">
                                {user.first_name?.[0] || user.name?.[0] || 'U'}
                            </div>
                            <div>
                                <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                                    <span>{user.name}</span>
                                    {user.is_platform_operator && (
                                        <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[10px] font-bold">
                                            Platform Operator
                                        </span>
                                    )}
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">{user.email}</div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2">
                            <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase ${
                                    user.status === 'active'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                                }`}
                            >
                                {user.status}
                            </span>
                            <span className="px-2 py-1 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                                {formatRoleLabel(user.role, user.memberships?.[0]?.staff_category)}
                            </span>
                        </div>
                    </div>
                )}

                {/* Tab Navigation */}
                <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto text-xs font-semibold">
                    <button
                        type="button"
                        onClick={() => setActiveTab('password')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                            activeTab === 'password'
                                ? 'bg-[#122a50] text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <i className="bi bi-key" />
                        <span>Credentials &amp; Password</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('status_sessions')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                            activeTab === 'status_sessions'
                                ? 'bg-[#122a50] text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <i className="bi bi-shield-slash" />
                        <span>Status &amp; Sessions</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('roles')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                            activeTab === 'roles'
                                ? 'bg-[#122a50] text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <i className="bi bi-diagram-3" />
                        <span>Role &amp; Branches</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('security')}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                            activeTab === 'security'
                                ? 'bg-[#122a50] text-white'
                                : 'text-slate-600 hover:bg-slate-100'
                        }`}
                    >
                        <i className="bi bi-clock-history" />
                        <span>Audit Log</span>
                    </button>
                </div>

                {/* TAB 1: CREDENTIALS & PASSWORD */}
                {activeTab === 'password' && (() => {
                    const isCentralIdentity = Boolean(user?.is_central_identity ?? true);
                    return (
                        <div className="space-y-6">
                            {/* Authority Boundary Notice */}
                            <div className={`p-4 rounded-2xl border ${
                                isCentralIdentity
                                    ? 'bg-indigo-50/70 border-indigo-200 text-indigo-950'
                                    : 'bg-amber-50/70 border-amber-200 text-amber-950'
                            } space-y-1.5`}>
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
                                        <i className={`bi ${isCentralIdentity ? 'bi-shield-lock-fill text-indigo-700' : 'bi-person-badge text-amber-700'}`} />
                                        <span>
                                            {isCentralIdentity
                                                ? 'Central Xoftware X Identity Authority'
                                                : 'Legacy Local Authentication Exception'}
                                        </span>
                                    </div>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/80 border border-current/20">
                                        {isCentralIdentity ? (user?.central_subject || 'xoftware_x_oidc') : 'local_legacy'}
                                    </span>
                                </div>
                                <p className="text-[11px] leading-relaxed opacity-90">
                                    {isCentralIdentity
                                        ? 'Xoftware X owns Central user passwords, MFA enrollment, and identity recovery. Direct DENTRA password hash overrides and raw recovery links are disabled to preserve SSO authority.'
                                        : 'This account has no linked Central OIDC subject and uses legacy local authentication. Reset tokens are dispatched solely via email and are never displayed in the browser or audit logs.'}
                                </p>
                            </div>

                            {/* Section A: Direct Password Override */}
                            <div className={`p-5 rounded-2xl border border-slate-200 bg-white space-y-4 shadow-2xs ${isCentralIdentity ? 'opacity-65' : ''}`}>
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                            Super Admin Password Override
                                        </h4>
                                        <p className="text-[11px] text-slate-500">
                                            {isCentralIdentity
                                                ? 'Disabled for Central SSO identities — credentials must be changed in Xoftware X Central.'
                                                : 'Directly assign a new secure password for this legacy local-auth user.'}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={generateStrongPassword}
                                        disabled={isCentralIdentity}
                                        className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-[11px] font-bold text-[#122a50] bg-slate-50 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
                                    >
                                        <i className="bi bi-magic" />
                                        <span>Generate Strong Password</span>
                                    </button>
                                </div>

                                <form onSubmit={handleDirectPasswordReset} className="space-y-3">
                                    <div>
                                        <div className="relative">
                                            <input
                                                type={showPassword ? 'text' : 'password'}
                                                value={newPassword}
                                                onChange={(e) => setNewPassword(e.target.value)}
                                                disabled={isCentralIdentity}
                                                placeholder={
                                                    isCentralIdentity
                                                        ? 'Managed by Xoftware X Central Identity Provider'
                                                        : 'Enter new password (minimum 8 characters)...'
                                                }
                                                className="w-full text-xs rounded-xl border border-slate-200 pl-3 pr-20 py-2.5 text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#122a50] disabled:bg-slate-100 disabled:text-slate-500"
                                            />
                                            <div className="absolute right-2.5 top-2 flex items-center gap-1.5 text-slate-400">
                                                {copiedNewPassword && (
                                                    <span className="text-[10px] text-emerald-600 font-bold bg-emerald-50 px-1.5 py-0.5 rounded">
                                                        Copied!
                                                    </span>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPassword(!showPassword)}
                                                    disabled={isCentralIdentity}
                                                    className="hover:text-slate-600 text-xs disabled:opacity-40"
                                                    title="Toggle Visibility"
                                                >
                                                    <i className={`bi ${showPassword ? 'bi-eye-slash' : 'bi-eye'}`} />
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="space-y-2 pt-1 text-xs text-slate-700">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={requirePasswordChange}
                                                disabled={isCentralIdentity}
                                                onChange={(e) => setRequirePasswordChange(e.target.checked)}
                                                className="rounded text-[#122a50] focus:ring-[#122a50]"
                                            />
                                            <span>Require user to change password on next sign-in</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={revokeOnPasswordReset}
                                                disabled={isCentralIdentity}
                                                onChange={(e) => setRevokeOnPasswordReset(e.target.checked)}
                                                className="rounded text-[#122a50] focus:ring-[#122a50]"
                                            />
                                            <span>Revoke all active sessions upon password reset (Recommended)</span>
                                        </label>
                                    </div>

                                    <div className="pt-2">
                                        <button
                                            type="submit"
                                            disabled={isCentralIdentity || !newPassword || newPassword.length < 8 || isSavingPassword}
                                            className="px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1b3d73] transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-2"
                                        >
                                            {isSavingPassword ? (
                                                <>
                                                    <i className="bi bi-arrow-repeat animate-spin" />
                                                    <span>Setting Password...</span>
                                                </>
                                            ) : (
                                                <>
                                                    <i className="bi bi-check2-shield" />
                                                    <span>
                                                        {isCentralIdentity ? 'Direct Override Disabled (Central SSO)' : 'Apply New Password'}
                                                    </span>
                                                </>
                                            )}
                                        </button>
                                    </div>
                                </form>
                            </div>

                            {/* Section B: Send / Force Resend Password Reset Email */}
                            <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-4 shadow-2xs">
                                <div>
                                    <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                        Identity Recovery Email Dispatch
                                    </h4>
                                    <p className="text-[11px] text-slate-500">
                                        {isCentralIdentity
                                            ? 'Requests Central Xoftware X (/api/v1/auth/forgot-password) to send an identity recovery email directly to the user. Reset tokens are never exposed to DENTRA.'
                                            : 'Dispatches a password reset email to this legacy local-auth user. Raw tokens and reset URLs are never rendered in the admin UI or audit logs.'}
                                    </p>
                                </div>

                                <div className="flex flex-wrap items-center gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => handleSendResetEmail(false)}
                                        disabled={isSendingResetEmail}
                                        className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-2"
                                    >
                                        {isSendingResetEmail ? (
                                            <i className="bi bi-arrow-repeat animate-spin" />
                                        ) : (
                                            <i className="bi bi-envelope-paper" />
                                        )}
                                        <span>
                                            {isCentralIdentity ? 'Request Central Recovery Email' : 'Send Reset Email'}
                                        </span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => handleSendResetEmail(true)}
                                        disabled={isSendingResetEmail || isCentralIdentity}
                                        title={
                                            isCentralIdentity
                                                ? 'Disabled: Central M2M force-resend endpoint pending WS2 integration (CR-WS2-CENTRAL-IDENTITY-RECOVERY)'
                                                : 'Invalidate previous local token and send a fresh reset email'
                                        }
                                        className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 bg-white text-xs font-bold hover:bg-slate-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-2"
                                    >
                                        <i className="bi bi-arrow-clockwise" />
                                        <span>
                                            {isCentralIdentity ? 'Force Resend (Requires Central M2M API)' : 'Force Resend Fresh Email'}
                                        </span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {/* TAB 2: STATUS & SESSIONS */}
                {activeTab === 'status_sessions' && (
                    <div className="space-y-6">
                        {/* Account Status Control */}
                        <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-4 shadow-2xs">
                            <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                Account Access Status
                            </h4>

                            <div className="space-y-3">
                                <div className="grid grid-cols-2 gap-3 text-xs">
                                    <label
                                        className={`p-3 rounded-xl border cursor-pointer flex items-center gap-3 transition-colors ${
                                            selectedStatus === 'active'
                                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold'
                                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="userStatus"
                                            value="active"
                                            checked={selectedStatus === 'active'}
                                            onChange={(e) => setSelectedStatus(e.target.value)}
                                            className="text-emerald-600 focus:ring-emerald-500"
                                        />
                                        <div>
                                            <div className="flex items-center gap-1.5">
                                                <i className="bi bi-check-circle-fill text-emerald-600" />
                                                <span>Active</span>
                                            </div>
                                            <p className="text-[10px] font-normal text-slate-500">Full operational clinic access</p>
                                        </div>
                                    </label>

                                    <label
                                        className={`p-3 rounded-xl border cursor-pointer flex items-center gap-3 transition-colors ${
                                            selectedStatus === 'suspended'
                                                ? 'bg-rose-50 border-rose-300 text-rose-900 font-bold'
                                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                        }`}
                                    >
                                        <input
                                            type="radio"
                                            name="userStatus"
                                            value="suspended"
                                            checked={selectedStatus === 'suspended'}
                                            onChange={(e) => setSelectedStatus(e.target.value)}
                                            className="text-rose-600 focus:ring-rose-500"
                                        />
                                        <div>
                                            <div className="flex items-center gap-1.5">
                                                <i className="bi bi-slash-circle-fill text-rose-600" />
                                                <span>Suspended</span>
                                            </div>
                                            <p className="text-[10px] font-normal text-slate-500">Blocks login &amp; revokes sessions</p>
                                        </div>
                                    </label>
                                </div>

                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                        Operator Note / Reason
                                    </label>
                                    <textarea
                                        rows={2}
                                        value={statusReason}
                                        onChange={(e) => setStatusReason(e.target.value)}
                                        placeholder="Optional administrative reason for security audit..."
                                        className="w-full text-xs rounded-xl border border-slate-200 p-2.5 text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    />
                                </div>

                                <button
                                    type="button"
                                    onClick={handleSaveStatus}
                                    disabled={isSavingStatus}
                                    className="px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1b3d73] transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-2"
                                >
                                    {isSavingStatus ? (
                                        <i className="bi bi-arrow-repeat animate-spin" />
                                    ) : (
                                        <i className="bi bi-shield-check" />
                                    )}
                                    <span>Save Account Status</span>
                                </button>
                            </div>
                        </div>

                        {/* Active Sessions Revocation */}
                        <div className="p-5 rounded-2xl border border-rose-200 bg-rose-50/30 space-y-3">
                            <div className="flex items-center gap-2 text-rose-900 font-bold text-xs">
                                <i className="bi bi-door-closed text-base text-rose-600" />
                                <span>Terminate Active Sessions (Force Sign-Out)</span>
                            </div>
                            <p className="text-[11px] text-slate-600 leading-relaxed">
                                Instantly purges all active session cookies and tokens in the Redis distributed store across mobile, tablet, and browser tabs. The user will be immediately redirected to the sign-in screen upon their next click.
                            </p>
                            <button
                                type="button"
                                onClick={() => setPendingSecurityAction('revoke_sessions')}
                                disabled={isRevokingSessions}
                                className="px-3.5 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-2 shadow-sm"
                            >
                                {isRevokingSessions ? (
                                    <i className="bi bi-arrow-repeat animate-spin" />
                                ) : (
                                    <i className="bi bi-box-arrow-right" />
                                )}
                                <span>Revoke All Active Sessions</span>
                            </button>
                        </div>
                    </div>
                )}

                {/* TAB 3: ROLES & BRANCHES */}
                {activeTab === 'roles' && (
                    <div className="p-5 rounded-2xl border border-slate-200 bg-white space-y-4 shadow-2xs">
                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                            Clinic Workforce Role &amp; Branch Permissions
                        </h4>

                        <div className="space-y-4 text-xs">
                            {allClinics.length > 0 && (
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                        Assigned Clinic Organization
                                    </label>
                                    <select
                                        value={selectedTenantId}
                                        onChange={(e) => setSelectedTenantId(Number(e.target.value))}
                                        className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    >
                                        <option value={0}>Select Clinic...</option>
                                        {allClinics.map((c) => (
                                            <option key={c.id} value={c.id}>
                                                {c.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                    Primary Role Tier
                                </label>
                                <select
                                    value={selectedRole}
                                    onChange={(e) => setSelectedRole(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="admin">Clinic Admin (Full Clinic Governance)</option>
                                    <option value="branch_admin">Branch Admin (Local Branch Operations)</option>
                                    <option value="doctor">Doctor / Dentist (Clinical Workspace)</option>
                                    <option value="staff">Staff / Receptionist (Reception &amp; Queue)</option>
                                    <option value="patient">Patient (Self-Service Portal)</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                    Clinical Staff Category
                                </label>
                                <select
                                    value={selectedStaffCategory}
                                    onChange={(e) => setSelectedStaffCategory(e.target.value)}
                                    className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                >
                                    <option value="">Standard Role Mapping</option>
                                    <option value="clinic_owner">Clinic Owner / Partner</option>
                                    <option value="clinic_manager">Clinic Operations Manager</option>
                                    <option value="dentist">Licensed Dentist / Specialist</option>
                                    <option value="receptionist">Front Desk Receptionist</option>
                                    <option value="dental_assistant">Dental Assistant / Nurse</option>
                                    <option value="administrative_staff">Administrative Staff</option>
                                </select>
                            </div>

                            {availableBranches.length > 0 && (
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                                        Primary Assigned Branch
                                    </label>
                                    <select
                                        value={selectedPrimaryBranchId}
                                        onChange={(e) => setSelectedPrimaryBranchId(Number(e.target.value))}
                                        className="w-full text-xs rounded-xl border border-slate-200 px-3 py-2 bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#122a50]"
                                    >
                                        <option value={0}>All Branches (Multi-Branch Floating)</option>
                                        {availableBranches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="pt-2">
                                <button
                                    type="button"
                                    onClick={handleSaveRole}
                                    disabled={isSavingRole}
                                    className="px-4 py-2 rounded-xl bg-[#122a50] text-white text-xs font-bold hover:bg-[#1b3d73] transition-colors disabled:opacity-50 cursor-pointer flex items-center gap-2"
                                >
                                    {isSavingRole ? (
                                        <i className="bi bi-arrow-repeat animate-spin" />
                                    ) : (
                                        <i className="bi bi-check2-circle" />
                                    )}
                                    <span>Update Role &amp; Permissions</span>
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {/* TAB 4: AUDIT & MFA */}
                {activeTab === 'security' && (() => {
                    const isCentralIdentity = Boolean(user?.is_central_identity ?? true);
                    return (
                        <div className="space-y-6">
                            {/* MFA Control */}
                            <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3 shadow-2xs">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                            Two-Factor Authentication (MFA)
                                        </h4>
                                        <p className="text-[11px] text-slate-500">
                                            Current status: {user?.mfa_enabled ? 'Enrolled & Verified' : 'Standard Authentication'}
                                            {isCentralIdentity ? ' (Governed by Xoftware X Central)' : ' (Local Legacy Scope)'}
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setPendingSecurityAction('reset_mfa')}
                                        disabled={isResettingMfa || isCentralIdentity}
                                        title={
                                            isCentralIdentity
                                                ? 'Disabled: MFA factors for Central SSO identities are governed by Xoftware X (CR-WS2-CENTRAL-MFA-RESET)'
                                                : 'Clear local MFA enrollment cache'
                                        }
                                        className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 bg-slate-50 text-[11px] font-bold hover:bg-slate-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1.5"
                                    >
                                        {isResettingMfa ? (
                                            <i className="bi bi-arrow-repeat animate-spin" />
                                        ) : (
                                            <i className="bi bi-shield-x" />
                                        )}
                                        <span>{isCentralIdentity ? 'MFA Governed by Central' : 'Reset Local MFA'}</span>
                                    </button>
                                </div>
                            </div>

                            {/* Recent User Audits */}
                            <div className="space-y-2">
                                <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                                    Recent Security Events for User
                                </h4>
                                {user?.recent_audits && user.recent_audits.length > 0 ? (
                                    <div className="space-y-2">
                                        {user.recent_audits.map((a) => (
                                            <div
                                                key={a.id}
                                                className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs flex items-center justify-between gap-3"
                                            >
                                                <div className="flex items-center gap-2">
                                                    <i className="bi bi-journal-text text-slate-400" />
                                                    <span className="font-mono text-slate-900 font-semibold">{a.action}</span>
                                                </div>
                                                <span className="text-[11px] text-slate-500 font-mono">
                                                    {new Date(a.occurred_at).toLocaleString()}
                                                </span>
                                            </div>
                                        ))}
                                    </div>
                                ) : (
                                    <p className="text-xs text-slate-600 italic">No recent audit log entries found.</p>
                                )}
                            </div>
                        </div>
                    );
                })()}
            </div>
        </Drawer>

        <ConfirmModal
            isOpen={pendingSecurityAction !== null}
            onClose={() => {
                if (!isRevokingSessions && !isResettingMfa) {
                    setPendingSecurityAction(null);
                }
            }}
            onConfirm={pendingSecurityAction === 'revoke_sessions' ? executeRevokeSessions : executeResetMfa}
            title={
                pendingSecurityAction === 'revoke_sessions'
                    ? 'Terminate Active Sessions'
                    : 'Reset Two-Factor Authentication'
            }
            message={
                pendingSecurityAction === 'revoke_sessions'
                    ? 'Are you sure you want to terminate all active sessions for this user? They will be signed out immediately.'
                    : 'Reset two-factor authentication requirement for this user? They will be prompted to re-enroll on their next login.'
            }
            confirmLabel={pendingSecurityAction === 'revoke_sessions' ? 'Revoke All Sessions' : 'Reset MFA'}
            variant={pendingSecurityAction === 'revoke_sessions' ? 'danger' : 'warning'}
            isLoading={pendingSecurityAction === 'revoke_sessions' ? isRevokingSessions : isResettingMfa}
            testId="confirm-modal-user-security-action"
            confirmTestId="btn-confirm-user-security-action"
            cancelTestId="btn-cancel-user-security-action"
        />
        </>
    );
};

