import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import type { AdminBaseProps, FoundationInvitation } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { RowActionsCell } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';
import { formatRoleLabel } from '@/lib/roleLabels';

interface AdminInvitationsProps extends AdminBaseProps {
    invitations?: FoundationInvitation[];
}

function getInvitationTone(status: string): StatusTone {
    const normalized = status.toLowerCase();
    if (normalized === 'accepted') return 'success';
    if (normalized === 'pending') return 'warning';
    if (normalized === 'revoked' || normalized === 'expired') return 'danger';
    return 'neutral';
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
    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [revokeTarget, setRevokeTarget] = useState<FoundationInvitation | null>(null);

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

    const handleConfirmRevoke = async () => {
        if (!revokeTarget) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${revokeTarget.id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || 'Invitation revoked.');
                setRevokeTarget(null);
                reloadInvitations();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke invitation.'));
            setRevokeTarget(null);
        } finally {
            setIsSubmitting(false);
        }
    };

    const statusCounts = useMemo(() => {
        const counts = { all: invitations.length, pending: 0, accepted: 0, revoked: 0, expired: 0 };
        for (const inv of invitations) {
            const key = inv.status.toLowerCase();
            if (key === 'pending') counts.pending += 1;
            else if (key === 'accepted') counts.accepted += 1;
            else if (key === 'revoked') counts.revoked += 1;
            else if (key === 'expired') counts.expired += 1;
        }
        return counts;
    }, [invitations]);

    const filteredInvitations = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return invitations.filter((inv) => {
            if (statusFilter !== 'all' && inv.status.toLowerCase() !== statusFilter) {
                return false;
            }
            if (!needle) return true;
            const roleLabel = formatRoleLabel(inv.role, inv.staff_category).toLowerCase();
            return (
                inv.full_name.toLowerCase().includes(needle) ||
                inv.email.toLowerCase().includes(needle) ||
                roleLabel.includes(needle) ||
                (inv.primary_branch_name ?? '').toLowerCase().includes(needle)
            );
        });
    }, [invitations, searchQuery, statusFilter]);

    const hasActiveFilters = Boolean(searchQuery.trim() || statusFilter !== 'all');

    const columns = useMemo<DataTableColumn<FoundationInvitation>[]>(
        () => [
            {
                key: 'invitee',
                header: 'Invitee',
                kind: 'text',
                sortValue: (inv) => inv.full_name,
                render: (inv) => (
                    <div data-testid={`invitation-row-${inv.id}`} className="min-w-0">
                        <div className="font-semibold text-slate-900">{inv.full_name}</div>
                        <div className="font-mono text-xs text-slate-500">{inv.email}</div>
                    </div>
                ),
            },
            {
                key: 'role',
                header: 'Role / Category',
                kind: 'status',
                sortValue: (inv) => formatRoleLabel(inv.role, inv.staff_category),
                render: (inv) => {
                    const label = formatRoleLabel(inv.role, inv.staff_category);
                    const baseLabel = formatRoleLabel(inv.role);
                    return (
                        <div className="inline-flex flex-col items-center gap-0.5">
                            <StatusBadge tone="brand" size="sm">
                                {label}
                            </StatusBadge>
                            {inv.staff_category && label !== baseLabel && (
                                <span className="text-[11px] text-slate-500">({baseLabel})</span>
                            )}
                        </div>
                    );
                },
            },
            {
                key: 'primary_branch_name',
                header: 'Primary Branch',
                kind: 'text',
                sortValue: (inv) => inv.primary_branch_name ?? '',
                render: (inv) => (
                    <span className="text-slate-700">{inv.primary_branch_name || 'Assigned Branch'}</span>
                ),
            },
            {
                key: 'expires_at',
                header: 'Expires At',
                kind: 'date',
                sortValue: (inv) => inv.expires_at ?? '',
                render: (inv) => (
                    <span className="text-xs text-slate-600">
                        {inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : '—'}
                    </span>
                ),
            },
            {
                key: 'status',
                header: 'Status',
                kind: 'status',
                sortValue: (inv) => inv.status,
                render: (inv) => (
                    <StatusBadge
                        status={inv.status}
                        tone={getInvitationTone(inv.status)}
                        dot
                        size="sm"
                        data-testid={`invitation-status-${inv.id}`}
                    />
                ),
            },
            {
                key: 'actions',
                header: 'Actions',
                kind: 'actions',
                render: (inv) =>
                    inv.status === 'pending' && canInvite ? (
                        <RowActionsCell>
                            <button
                                type="button"
                                data-testid={`btn-resend-invitation-${inv.id}`}
                                disabled={isSubmitting}
                                onClick={() => handleResendInvitation(inv)}
                                className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-[#122a50] disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <i className="bi bi-send text-[11px]" aria-hidden="true" />
                                <span>Resend</span>
                            </button>
                            <button
                                type="button"
                                data-testid={`btn-revoke-invitation-${inv.id}`}
                                disabled={isSubmitting}
                                onClick={() => setRevokeTarget(inv)}
                                className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <i className="bi bi-x-circle text-[11px]" aria-hidden="true" />
                                <span>Revoke</span>
                            </button>
                        </RowActionsCell>
                    ) : null,
            },
        ],
        [canInvite, isSubmitting]
    );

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
                            <span className="font-bold text-slate-800 truncate">Workforce Invitations</span>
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

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                            <h1 className="text-lg font-bold tracking-tight text-[#122a50] sm:text-xl">
                                Workforce Invitations &amp; Onboarding Queue
                            </h1>
                            <p className="mt-0.5 text-xs text-slate-500 max-w-2xl">
                                Manage single-use onboarding invitations synchronized with Central identity.
                            </p>
                        </div>
                        {canInvite && (
                            <div className="flex shrink-0 items-center w-full sm:w-auto">
                                <button
                                    type="button"
                                    data-testid="btn-invite-team-member"
                                    onClick={() => setShowInviteModal(true)}
                                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-[#1a3a6c] text-white font-bold text-xs rounded-xl shadow-xs transition w-full sm:w-auto cursor-pointer"
                                >
                                    <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                    <span>New Invitation</span>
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

                <DataTable<FoundationInvitation>
                    caption="Workforce Invitations"
                    columns={columns}
                    data={filteredInvitations}
                    getRowKey={(inv) => String(inv.id)}
                    density="compact"
                    testId="invitations-table"
                    className="rounded-2xl"
                    clientPagination={{
                        initialPageSize: 10,
                        pageSizeOptions: [10, 25, 50, 100],
                        itemLabel: 'invitations',
                    }}
                    toolbar={
                        <TableToolbar
                            embedded
                            testId="invitations-toolbar"
                            search={{
                                value: searchQuery,
                                onChange: setSearchQuery,
                                placeholder: 'Search invitees by name, email, role, or branch...',
                                label: 'Search workforce invitations',
                            }}
                            filterBadges={[
                                {
                                    key: 'all',
                                    label: 'All',
                                    count: statusCounts.all,
                                    active: statusFilter === 'all',
                                    onClick: () => setStatusFilter('all'),
                                    tone: 'brand',
                                },
                                {
                                    key: 'pending',
                                    label: 'Pending',
                                    count: statusCounts.pending,
                                    active: statusFilter === 'pending',
                                    onClick: () => setStatusFilter('pending'),
                                    tone: 'warning',
                                },
                                {
                                    key: 'accepted',
                                    label: 'Accepted',
                                    count: statusCounts.accepted,
                                    active: statusFilter === 'accepted',
                                    onClick: () => setStatusFilter('accepted'),
                                    tone: 'success',
                                },
                                {
                                    key: 'revoked',
                                    label: 'Revoked',
                                    count: statusCounts.revoked,
                                    active: statusFilter === 'revoked',
                                    onClick: () => setStatusFilter('revoked'),
                                    tone: 'danger',
                                },
                                {
                                    key: 'expired',
                                    label: 'Expired',
                                    count: statusCounts.expired,
                                    active: statusFilter === 'expired',
                                    onClick: () => setStatusFilter('expired'),
                                    tone: 'danger',
                                },
                            ]}
                            hasActiveFilters={hasActiveFilters}
                            onResetFilters={() => {
                                setSearchQuery('');
                                setStatusFilter('all');
                            }}
                        />
                    }
                    emptyState={
                        hasActiveFilters
                            ? {
                                  icon: 'bi-search',
                                  title: 'No matching workforce invitations',
                                  description: 'Try clearing your search or status filter to view all invitations.',
                                  secondaryActionLabel: 'Clear filters',
                                  onSecondaryAction: () => {
                                      setSearchQuery('');
                                      setStatusFilter('all');
                                  },
                              }
                            : {
                                  icon: 'bi-envelope-plus',
                                  title: 'No workforce invitations sent yet',
                                  description:
                                      'Invite doctors or staff to reserve seats and onboard cleanly into your clinic branches.',
                                  actionLabel: canInvite ? 'New Invitation' : undefined,
                                  onAction: canInvite ? () => setShowInviteModal(true) : undefined,
                              }
                    }
                    mobileCard={(inv) => (
                        <div className="space-y-3" data-testid={`invitation-card-${inv.id}`}>
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <div className="font-bold text-sm text-slate-900 truncate">{inv.full_name}</div>
                                    <div className="text-xs text-slate-500 font-mono truncate">{inv.email}</div>
                                </div>
                                <StatusBadge
                                    status={inv.status}
                                    tone={getInvitationTone(inv.status)}
                                    dot
                                    size="sm"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="bg-slate-50 p-2.5 rounded-xl">
                                    <div className="text-[10px] uppercase font-bold text-slate-400">Role / Category</div>
                                    <div className="font-semibold text-indigo-800 text-xs leading-snug break-words">
                                        {formatRoleLabel(inv.role, inv.staff_category)}
                                    </div>
                                    {inv.staff_category &&
                                        formatRoleLabel(inv.role, inv.staff_category) !== formatRoleLabel(inv.role) && (
                                            <div className="text-[10px] text-slate-500">
                                                {formatRoleLabel(inv.role)}
                                            </div>
                                        )}
                                </div>
                                <div className="bg-slate-50 p-2.5 rounded-xl">
                                    <div className="text-[10px] uppercase font-bold text-slate-400">Branch &amp; Expiry</div>
                                    <div className="font-medium text-slate-700 truncate">
                                        {inv.primary_branch_name || 'Assigned Branch'}
                                    </div>
                                    <div className="text-[10px] text-slate-400 tabular-nums">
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
                                        className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs cursor-pointer disabled:opacity-50"
                                    >
                                        Resend Invite
                                    </button>
                                    <button
                                        type="button"
                                        disabled={isSubmitting}
                                        onClick={() => setRevokeTarget(inv)}
                                        className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs border border-rose-200 cursor-pointer disabled:opacity-50"
                                    >
                                        Revoke
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                />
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

            <ConfirmDialog
                open={Boolean(revokeTarget)}
                onOpenChange={(open) => {
                    if (!open) setRevokeTarget(null);
                }}
                destructive
                busy={isSubmitting}
                busyLabel="Revoking…"
                title="Revoke workforce invitation?"
                description={
                    revokeTarget ? (
                        <>
                            Revoking the pending invitation for{' '}
                            <strong className="text-slate-900">{revokeTarget.full_name}</strong> ({revokeTarget.email})
                            will immediately invalidate their single-use onboarding link and release the reserved seat.
                        </>
                    ) : (
                        ''
                    )
                }
                confirmLabel="Revoke Invitation"
                onConfirm={handleConfirmRevoke}
                testId="confirm-revoke-invitation"
            />
        </AppShellLayout>
    );
}
