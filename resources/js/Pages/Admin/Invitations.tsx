import { useState } from 'react';
import { Head, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import type { AdminBaseProps, FoundationInvitation } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';

interface AdminInvitationsProps extends AdminBaseProps {
    invitations?: FoundationInvitation[];
}

export default function AdminInvitations({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    branches = [],
    invitations = [],
    seatGovernance = null,
}: AdminInvitationsProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canInvite = Boolean((adminPermissions?.can_invite_staff ?? true) && !isReadOnly);

    const [showInviteModal, setShowInviteModal] = useState(false);
    const [latestAcceptUrl, setLatestAcceptUrl] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const reloadInvitations = () => {
        router.reload({ only: ['invitations', 'seatGovernance'] });
    };

    const handleResendInvitation = async (inv: FoundationInvitation) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${inv.id}/resend`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Invitation resent to ${inv.email}.`);
                if (res.data.accept_url) setLatestAcceptUrl(res.data.accept_url);
                reloadInvitations();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to resend invitation.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeInvitation = async (inv: FoundationInvitation) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${inv.id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Invitation revoked.');
                reloadInvitations();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke invitation.'));
        } finally {
            setIsSubmitting(false);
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
            activeSection="admin-invitations"
            title="Workforce Invitations"
        >
            <Head title="Workforce Invitations · Clinic Administration" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Workforce Invitations & Onboarding Queue"
                subtitle="Tenant-bound, single-use onboarding invitations synchronized with Xoftware X Central identity."
                actions={
                    canInvite ? (
                        <button
                            type="button"
                            data-testid="btn-invite-team-member"
                            onClick={() => setShowInviteModal(true)}
                            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition w-full sm:w-auto"
                        >
                            <i className="bi bi-person-plus-fill" />
                            <span>+ New Invitation</span>
                        </button>
                    ) : undefined
                }
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="invitations"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                {latestAcceptUrl && (
                    <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs text-indigo-900 flex flex-wrap items-center justify-between gap-2">
                        <span>
                            <strong>Latest Onboarding Link:</strong>{' '}
                            <code className="font-mono break-all bg-white px-2 py-0.5 rounded border border-indigo-200">
                                {latestAcceptUrl}
                            </code>
                        </span>
                    </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    {/* Desktop Table View */}
                    <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse" data-testid="invitations-table">
                            <thead>
                                <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                    <th className="py-3 px-4">Invitee</th>
                                    <th className="py-3 px-4">Role / Category</th>
                                    <th className="py-3 px-4">Primary Branch</th>
                                    <th className="py-3 px-4">Expires At</th>
                                    <th className="py-3 px-4 text-center">Status</th>
                                    <th className="py-3 px-4 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {invitations.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="py-8 text-center text-slate-400 italic">
                                            No workforce invitations sent yet. Invite doctors or staff to reserve seats and onboard cleanly.
                                        </td>
                                    </tr>
                                ) : (
                                    invitations.map((inv) => (
                                        <tr key={inv.id} data-testid={`invitation-row-${inv.id}`} className="hover:bg-slate-50/50">
                                            <td className="py-3.5 px-4 font-bold text-slate-900">
                                                <div>{inv.full_name}</div>
                                                <div className="text-[11px] font-mono text-slate-500 font-normal">{inv.email}</div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200/70">
                                                    {formatRoleLabel(inv.role, inv.staff_category)}
                                                </span>
                                                {inv.staff_category && formatRoleLabel(inv.role, inv.staff_category) !== formatRoleLabel(inv.role) && (
                                                    <span className="ml-1.5 text-[11px] text-slate-500">
                                                        ({formatRoleLabel(inv.role)})
                                                    </span>
                                                )}
                                            </td>
                                            <td className="py-3.5 px-4 text-slate-700">
                                                {inv.primary_branch_name || 'Assigned Branch'}
                                            </td>
                                            <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                                                {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : '—'}
                                            </td>
                                            <td className="py-3.5 px-4 text-center">
                                                <span
                                                    data-testid={`invitation-status-${inv.id}`}
                                                    className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        inv.status === 'accepted'
                                                            ? 'bg-emerald-100 text-emerald-800'
                                                            : inv.status === 'pending'
                                                              ? 'bg-blue-100 text-blue-800'
                                                              : 'bg-slate-200 text-slate-600'
                                                    }`}
                                                >
                                                    {inv.status}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 text-right">
                                                {inv.status === 'pending' && canInvite && (
                                                    <div className="flex items-center justify-end gap-1.5">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-resend-invitation-${inv.id}`}
                                                            disabled={isSubmitting}
                                                            onClick={() => handleResendInvitation(inv)}
                                                            className="px-2.5 py-1 min-h-[32px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs"
                                                        >
                                                            Resend
                                                        </button>
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-revoke-invitation-${inv.id}`}
                                                            disabled={isSubmitting}
                                                            onClick={() => handleRevokeInvitation(inv)}
                                                            className="px-2.5 py-1 min-h-[32px] rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs"
                                                        >
                                                            Revoke
                                                        </button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile Stacked Cards View (< 768px) */}
                    <div className="md:hidden divide-y divide-slate-100" data-testid="invitations-mobile-cards-list">
                        {invitations.length === 0 ? (
                            <div className="p-6 text-center text-slate-400 italic text-xs">
                                No workforce invitations sent yet. Invite doctors or staff to reserve seats and onboard cleanly.
                            </div>
                        ) : (
                            invitations.map((inv) => (
                                <div key={inv.id} className="p-4 space-y-3" data-testid={`invitation-card-${inv.id}`}>
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="font-bold text-sm text-slate-900 truncate">{inv.full_name}</div>
                                            <div className="text-xs text-slate-500 font-mono truncate">{inv.email}</div>
                                        </div>
                                        <span
                                            className={`shrink-0 inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                inv.status === 'accepted'
                                                    ? 'bg-emerald-100 text-emerald-800'
                                                    : inv.status === 'pending'
                                                      ? 'bg-blue-100 text-blue-800'
                                                      : 'bg-slate-200 text-slate-600'
                                            }`}
                                        >
                                            {inv.status}
                                        </span>
                                    </div>

                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                        <div className="bg-slate-50 p-2.5 rounded-xl">
                                            <div className="text-[10px] uppercase font-bold text-slate-400">Role / Category</div>
                                            <div className="font-semibold text-indigo-800 text-xs leading-snug break-words">
                                                {formatRoleLabel(inv.role, inv.staff_category)}
                                            </div>
                                            {inv.staff_category && formatRoleLabel(inv.role, inv.staff_category) !== formatRoleLabel(inv.role) && (
                                                <div className="text-[10px] text-slate-500">{formatRoleLabel(inv.role)}</div>
                                            )}
                                        </div>
                                        <div className="bg-slate-50 p-2.5 rounded-xl">
                                            <div className="text-[10px] uppercase font-bold text-slate-400">Branch & Expiry</div>
                                            <div className="font-medium text-slate-700 truncate">{inv.primary_branch_name || 'Assigned Branch'}</div>
                                            <div className="text-[10px] text-slate-400">
                                                Exp: {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : '—'}
                                            </div>
                                        </div>
                                    </div>

                                    {inv.status === 'pending' && canInvite && (
                                        <div className="grid grid-cols-2 gap-2 pt-1">
                                            <button
                                                type="button"
                                                disabled={isSubmitting}
                                                onClick={() => handleResendInvitation(inv)}
                                                className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs"
                                            >
                                                Resend Invite
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isSubmitting}
                                                onClick={() => handleRevokeInvitation(inv)}
                                                className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs border border-rose-200"
                                            >
                                                Revoke
                                            </button>
                                        </div>
                                    )}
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
                onSuccess={(msg, acceptUrl) => {
                    setActionError(null);
                    setActionMessage(msg);
                    if (acceptUrl) setLatestAcceptUrl(acceptUrl);
                    reloadInvitations();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />
        </AppShellLayout>
    );
}

