import { useMemo, useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { DentistScheduleModal } from '@/Components/Admin/DentistScheduleModal';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import type { AdminBaseProps, FoundationDentist } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { ConfirmDialog } from '@/Components/ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { Modal } from '@/Components/ui/Modal';
import { RowActionMenu, type RowAction } from '@/Components/ui/RowActionMenu';
import { StatusBadge, type StatusTone } from '@/Components/ui/StatusBadge';
import { TableToolbar } from '@/Components/ui/TableToolbar';
import { extractAxiosError } from '@/lib/httpErrors';
import { Calendar, Pencil, CheckCircle, XCircle, ShieldAlert, Mail, Trash2 } from 'lucide-react';

interface AdminDoctorsProps extends AdminBaseProps {
    dentists?: FoundationDentist[];
}

function resolveDentistStandingTone(d: FoundationDentist): StatusTone {
    if (d.is_verified) return 'success';
    if (d.verification_status === 'invited') return 'info';
    if (d.verification_status === 'rejected' || d.verification_status === 'revoked') return 'danger';
    return 'warning';
}

function resolveDentistStandingLabel(d: FoundationDentist): string {
    if (d.is_verified) return 'Verified (Admin Review)';
    if (d.verification_status === 'invited') return 'Invited (Pending)';
    if (d.verification_status === 'rejected') return 'Rejected';
    return 'Pending Admin Review';
}

export default function AdminDoctors({
    auth,
    tenant,
    branch,
    capabilities,
    navigation,
    effectiveAccess,
    adminPermissions,
    branches = [],
    dentists = [],
    seatGovernance = null,
}: AdminDoctorsProps) {
    const isReadOnly = Boolean(
        effectiveAccess?.is_read_only ?? navigation?.effective_access?.is_read_only ?? navigation?.is_read_only ?? false
    );
    const canVerifyDoctors = Boolean((adminPermissions?.can_verify_doctors ?? false) && !isReadOnly);
    const canInviteStaff = Boolean((adminPermissions?.can_invite_staff ?? true) && !isReadOnly);

    const [searchQuery, setSearchQuery] = useState('');
    const [standingFilter, setStandingFilter] = useState('all');
    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [schedulingDentist, setSchedulingDentist] = useState<FoundationDentist | null>(null);
    const [rejectingDentist, setRejectingDentist] = useState<FoundationDentist | null>(null);
    const [confirmRevokeDentist, setConfirmRevokeDentist] = useState<FoundationDentist | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const filteredDentists = useMemo(() => {
        const needle = searchQuery.trim().toLowerCase();
        return dentists.filter((d) => {
            if (standingFilter === 'verified' && !d.is_verified) return false;
            if (standingFilter === 'pending' && (d.is_verified || d.verification_status === 'invited' || d.verification_status === 'rejected')) {
                return false;
            }
            if (standingFilter === 'invited' && d.verification_status !== 'invited') return false;
            if (standingFilter === 'rejected' && d.verification_status !== 'rejected') return false;
            if (!needle) return true;
            return (
                d.name.toLowerCase().includes(needle) ||
                d.email.toLowerCase().includes(needle) ||
                (d.license_number ?? '').toLowerCase().includes(needle) ||
                d.specialization.toLowerCase().includes(needle)
            );
        });
    }, [dentists, searchQuery, standingFilter]);

    const hasActiveFilters = searchQuery.trim().length > 0 || standingFilter !== 'all';

    const resetFilters = () => {
        setSearchQuery('');
        setStandingFilter('all');
    };

    const reloadDoctors = () => {
        router.reload({ only: ['dentists', 'branches', 'seatGovernance'] });
    };

    const handleVerifyDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/verify`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} verified successfully.`);
                reloadDoctors();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to verify doctor credentials.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRejectDentist = async () => {
        if (!rejectingDentist || !rejectReason.trim()) return;
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${rejectingDentist.user_id}/reject`, {
                reason: rejectReason.trim(),
            });
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${rejectingDentist.name} credentials rejected.`);
                setRejectingDentist(null);
                setRejectReason('');
                reloadDoctors();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to reject doctor credentials.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeDentist = async (dentist: FoundationDentist) => {
        setIsSubmitting(true);
        setActionMessage(null);
        setActionError(null);
        try {
            const res = await axios.post(`/app/foundation/dentists/${dentist.user_id}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Doctor ${dentist.name} credentials revoked.`);
                reloadDoctors();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke doctor credentials.'));
        } finally {
            setIsSubmitting(false);
            setConfirmRevokeDentist(null);
        }
    };

    const handleResendInvitation = async (invitationId: number, email: string) => {
        setIsSubmitting(true);
        setActionError(null);
        setActionMessage(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${invitationId}/resend`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Invitation email resent to ${email}.`);
                reloadDoctors();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to resend doctor invitation.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleRevokeInvitation = async (invitationId: number, email: string) => {
        setIsSubmitting(true);
        setActionError(null);
        setActionMessage(null);
        try {
            const res = await axios.post(`/app/foundation/invitations/${invitationId}/revoke`);
            if (res.data?.success) {
                setActionMessage(res.data.message || `Revoked invitation for ${email}.`);
                reloadDoctors();
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to revoke doctor invitation.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const columns = useMemo<DataTableColumn<FoundationDentist>[]>(
        () => [
            {
                key: 'doctor',
                header: 'Doctor Name',
                kind: 'text',
                sortValue: (d) => d.name,
                render: (d) => (
                    <div data-testid={`doctor-row-${d.user_id}`}>
                        <div className="font-semibold text-slate-900">{d.name}</div>
                        <div className="font-mono text-[11px] text-slate-400">{d.email}</div>
                    </div>
                ),
            },
            {
                key: 'license',
                header: 'PRC License #',
                kind: 'text',
                nowrap: true,
                sortValue: (d) => d.license_number || '',
                render: (d) => (
                    <div>
                        <div className="font-mono text-xs font-bold text-blue-700 tabular-nums">
                            {d.license_number || (
                                <span className="font-sans font-normal italic text-slate-400">
                                    Pending Registration
                                </span>
                            )}
                        </div>
                        {d.expires_at && (
                            <div className="text-[11px] text-slate-400 tabular-nums">Exp: {d.expires_at}</div>
                        )}
                    </div>
                ),
            },
            {
                key: 'specialization',
                header: 'Specialization & Chair',
                kind: 'text',
                sortValue: (d) => d.specialization,
                render: (d) => (
                    <div>
                        <div className="font-medium text-slate-800">{d.specialization}</div>
                        {d.chair_assignment && (
                            <div className="text-[11px] text-slate-500">Chair: {d.chair_assignment}</div>
                        )}
                    </div>
                ),
            },
            {
                key: 'privileges',
                header: 'Prescribing / POS',
                kind: 'status',
                render: (d) => (
                    <div className="inline-flex flex-col items-center gap-1">
                        <StatusBadge tone={d.can_prescribe ? 'success' : 'neutral'} size="sm">
                            Rx: {d.can_prescribe ? 'Authorized' : 'Restricted'}
                        </StatusBadge>
                        <StatusBadge tone={d.can_collect_payments ? 'info' : 'neutral'} size="sm">
                            Billing: {d.can_collect_payments ? 'Enabled' : 'Reception Only'}
                        </StatusBadge>
                    </div>
                ),
            },
            {
                key: 'appointments',
                header: 'Leave / Appts',
                kind: 'number',
                sortValue: (d) => d.upcoming_appointments_count ?? 0,
                render: (d) => (
                    <div className="text-right tabular-nums">
                        <div className="text-xs font-semibold text-slate-800">
                            {d.upcoming_appointments_count ?? 0} upcoming
                        </div>
                        {(d.leave_dates?.length ?? 0) > 0 && (
                            <div className="mt-0.5 text-[11px] font-semibold text-amber-700">
                                {d.leave_dates?.length} leave date(s)
                            </div>
                        )}
                    </div>
                ),
            },
            {
                key: 'standing',
                header: 'Verification Standing',
                kind: 'status',
                sortValue: (d) => resolveDentistStandingLabel(d),
                render: (d) => (
                    <div className="inline-flex flex-col items-center gap-1">
                        <StatusBadge
                            data-testid={`dentist-standing-${d.user_id}`}
                            tone={resolveDentistStandingTone(d)}
                            dot
                            size="sm"
                        >
                            {resolveDentistStandingLabel(d)}
                        </StatusBadge>
                        {d.verified_by_name && (
                            <div className="text-[11px] text-slate-400">
                                Reviewed by {d.verified_by_name}
                                {d.verified_at ? ` · ${new Date(d.verified_at).toLocaleDateString()}` : ''}
                            </div>
                        )}
                        {d.verification_status === 'rejected' && d.rejection_reason && (
                            <div
                                data-testid={`dentist-rejection-reason-${d.user_id}`}
                                className="max-w-[220px] whitespace-normal rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] text-rose-700"
                            >
                                {d.rejection_reason}
                            </div>
                        )}
                    </div>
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
                render: (d) => {
                    const isPendingInvite = d.verification_status === 'invited';

                    if (isPendingInvite && d.invitation_id) {
                        if (isReadOnly) return null;
                        const inviteActions: RowAction[] = [
                            {
                                key: 'resend-invite',
                                label: 'Resend Invitation Email',
                                icon: <Mail className="h-3.5 w-3.5" />,
                                disabled: isSubmitting,
                                testId: `btn-resend-doctor-invite-${d.invitation_id}`,
                                onSelect: () => handleResendInvitation(d.invitation_id!, d.email),
                            },
                            {
                                key: 'revoke-invite',
                                label: 'Revoke Invitation',
                                icon: <Trash2 className="h-3.5 w-3.5" />,
                                destructive: true,
                                disabled: isSubmitting,
                                separatorBefore: true,
                                testId: `btn-revoke-doctor-invite-${d.invitation_id}`,
                                onSelect: () => handleRevokeInvitation(d.invitation_id!, d.email),
                            },
                        ];
                        return (
                            <RowActionMenu
                                actions={inviteActions}
                                label={`Open actions for invited doctor ${d.name}`}
                                testId={`btn-doctor-invite-actions-${d.invitation_id}`}
                                align="center"
                            />
                        );
                    }

                    if (isReadOnly || isPendingInvite) return null;

                    const actions: RowAction[] = [
                        {
                            key: 'schedule',
                            label: 'Manage Schedule',
                            icon: <Calendar className="h-3.5 w-3.5" />,
                            testId: `btn-schedule-dentist-${d.user_id}`,
                            onSelect: () => setSchedulingDentist(d),
                        },
                        ...(canVerifyDoctors
                            ? [
                                  {
                                      key: 'edit',
                                      label: 'Edit Credentials',
                                      icon: <Pencil className="h-3.5 w-3.5" />,
                                      testId: `btn-edit-dentist-${d.user_id}`,
                                      onSelect: () => setEditingDentist(d),
                                  },
                                  ...(!d.is_verified
                                      ? [
                                            {
                                                key: 'verify',
                                                label: 'Verify Credentials (Admin Review)',
                                                icon: <CheckCircle className="h-3.5 w-3.5" />,
                                                disabled: isSubmitting || !d.license_number,
                                                testId: `btn-verify-dentist-${d.user_id}`,
                                                onSelect: () => handleVerifyDentist(d),
                                            },
                                            {
                                                key: 'reject',
                                                label: 'Reject Credentials',
                                                icon: <XCircle className="h-3.5 w-3.5" />,
                                                destructive: true,
                                                disabled: isSubmitting,
                                                separatorBefore: true,
                                                testId: `btn-reject-dentist-${d.user_id}`,
                                                onSelect: () => {
                                                    setRejectingDentist(d);
                                                    setRejectReason('');
                                                },
                                            },
                                        ]
                                      : [
                                            {
                                                key: 'revoke',
                                                label: 'Revoke Credentials',
                                                icon: <ShieldAlert className="h-3.5 w-3.5" />,
                                                destructive: true,
                                                disabled: isSubmitting,
                                                separatorBefore: true,
                                                testId: `btn-revoke-dentist-${d.user_id}`,
                                                onSelect: () => setConfirmRevokeDentist(d),
                                            },
                                        ]),
                              ]
                            : []),
                    ];

                    return (
                        <RowActionMenu
                            actions={actions}
                            label={`Open actions for doctor ${d.name}`}
                            testId={`btn-doctor-actions-${d.user_id}`}
                            align="center"
                        />
                    );
                },
            },
        ],
        [isReadOnly, canVerifyDoctors, isSubmitting]
    );

    return (
        <AppShellLayout
            user={auth?.user ?? null}
            tenant={tenant}
            branch={branch}
            capabilities={capabilities}
            navigation={navigation}
            effectiveAccess={effectiveAccess}
            activeSection="admin-doctors"
            title="Doctors & Verification"
        >
            <Head title="Doctors & Verification · Clinic Admin · DENTRA" />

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
                            <span className="truncate font-bold text-slate-800">Doctors &amp; Verification</span>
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
                                Doctors &amp; PRC Credential Verification
                            </h1>
                            <p className="mt-0.5 max-w-2xl text-xs text-slate-500">
                                Verify PRC dental licenses and authorize clinicians for chairside charting and prescribing.
                            </p>
                        </div>
                        <div className="flex w-full shrink-0 flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center">
                            <Link
                                href="/app/admin/schedules"
                                data-testid="btn-open-schedules-grid"
                                className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 no-underline shadow-2xs transition hover:bg-slate-50"
                            >
                                <i className="bi bi-calendar-week-fill text-[#122a50]" aria-hidden="true" />
                                <span>Workforce Schedules</span>
                            </Link>
                            {canInviteStaff && (
                                <button
                                    type="button"
                                    data-testid="btn-invite-doctor-header"
                                    onClick={() => setShowInviteModal(true)}
                                    className="inline-flex min-h-[44px] md:min-h-9 w-full sm:w-auto cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#1a3a6c]"
                                >
                                    <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                    <span>Invite Doctor</span>
                                </button>
                            )}
                        </div>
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

                {dentists.length === 0 ? (
                    <div
                        className="space-y-3 rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-2xs"
                        data-testid="empty-doctors-state"
                    >
                        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-2xl text-indigo-600">
                            <i className="bi bi-person-badge" aria-hidden="true" />
                        </div>
                        <div>
                            <h3 className="text-sm font-bold text-slate-900">No Doctors Added Yet</h3>
                            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                                No doctors have been added yet. Invite a doctor to configure schedules and begin clinical consultations.
                            </p>
                        </div>
                        {canInviteStaff && (
                            <button
                                type="button"
                                onClick={() => setShowInviteModal(true)}
                                data-testid="btn-empty-invite-doctor"
                                className="inline-flex min-h-[44px] md:min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800"
                            >
                                <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                <span>Invite Doctor</span>
                            </button>
                        )}
                    </div>
                ) : (
                    <DataTable
                        caption="Doctors and PRC credential verification"
                        testId="doctors-management-table"
                        columns={columns}
                        data={filteredDentists}
                        getRowKey={(d) => String(d.user_id)}
                        clientPagination={{
                            initialPageSize: 10,
                            pageSizeOptions: [10, 25, 50, 100],
                            itemLabel: 'doctors',
                        }}
                        toolbar={
                            <TableToolbar
                                embedded
                                search={{
                                    value: searchQuery,
                                    onChange: setSearchQuery,
                                    placeholder: 'Search doctor, email, PRC #, or specialty...',
                                    label: 'Search doctors',
                                }}
                                filters={[
                                    {
                                        key: 'standing',
                                        label: 'Filter by verification standing',
                                        value: standingFilter === 'all' ? '' : standingFilter,
                                        allLabel: 'All Standings',
                                        options: [
                                            { value: 'verified', label: 'Verified' },
                                            { value: 'pending', label: 'Pending Review' },
                                            { value: 'invited', label: 'Invited' },
                                            { value: 'rejected', label: 'Rejected' },
                                        ],
                                        onChange: (val) => setStandingFilter(val || 'all'),
                                    },
                                ]}
                                hasActiveFilters={hasActiveFilters}
                                onResetFilters={resetFilters}
                            />
                        }
                        mobileCard={(d) => {
                            const isPendingInvite = d.verification_status === 'invited';
                            return (
                                <div className="space-y-3" data-testid={`doctor-card-${d.user_id}`}>
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-bold text-slate-900">{d.name}</div>
                                            <div className="truncate font-mono text-xs text-slate-400">{d.email}</div>
                                        </div>
                                        <StatusBadge
                                            tone={resolveDentistStandingTone(d)}
                                            dot
                                            size="sm"
                                            className="shrink-0"
                                        >
                                            {d.is_verified
                                                ? 'Verified'
                                                : isPendingInvite
                                                  ? 'Invited'
                                                  : d.verification_status === 'rejected'
                                                    ? 'Rejected'
                                                    : 'Pending Review'}
                                        </StatusBadge>
                                    </div>

                                    {d.verification_status === 'rejected' && d.rejection_reason && (
                                        <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                                            <span className="font-bold">Rejection reason:</span> {d.rejection_reason}
                                        </div>
                                    )}

                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                        <div className="rounded-xl bg-slate-50 p-2.5">
                                            <div className="text-[10px] font-bold uppercase text-slate-400">PRC License</div>
                                            <div className="truncate font-mono font-bold text-blue-700 tabular-nums">
                                                {d.license_number || 'Pending'}
                                            </div>
                                            {d.expires_at && (
                                                <div className="text-[10px] text-slate-400 tabular-nums">
                                                    Exp: {d.expires_at}
                                                </div>
                                            )}
                                        </div>
                                        <div className="rounded-xl bg-slate-50 p-2.5">
                                            <div className="text-[10px] font-bold uppercase text-slate-400">Specialization</div>
                                            <div className="truncate font-medium text-slate-800">{d.specialization}</div>
                                            {d.chair_assignment && (
                                                <div className="text-[10px] text-slate-500">Chair: {d.chair_assignment}</div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap gap-1.5">
                                        <StatusBadge tone={d.can_prescribe ? 'success' : 'neutral'} size="sm">
                                            Rx: {d.can_prescribe ? 'Authorized' : 'Restricted'}
                                        </StatusBadge>
                                        <StatusBadge tone={d.can_collect_payments ? 'info' : 'neutral'} size="sm">
                                            Billing: {d.can_collect_payments ? 'Enabled' : 'Reception Only'}
                                        </StatusBadge>
                                        <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 tabular-nums">
                                            {d.upcoming_appointments_count ?? 0} upcoming
                                        </span>
                                    </div>

                                    {isPendingInvite && d.invitation_id && !isReadOnly && (
                                        <div className="grid grid-cols-2 gap-2 pt-1">
                                            <button
                                                type="button"
                                                disabled={isSubmitting}
                                                onClick={() => handleResendInvitation(d.invitation_id!, d.email)}
                                                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-50"
                                            >
                                                Resend Invite
                                            </button>
                                            <button
                                                type="button"
                                                disabled={isSubmitting}
                                                onClick={() => handleRevokeInvitation(d.invitation_id!, d.email)}
                                                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                            >
                                                Revoke
                                            </button>
                                        </div>
                                    )}

                                    {!isReadOnly && !isPendingInvite && (
                                        <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                                            <button
                                                type="button"
                                                onClick={() => setSchedulingDentist(d)}
                                                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
                                            >
                                                <i className="bi bi-calendar-event mr-1.5" aria-hidden="true" />
                                                <span>Schedule</span>
                                            </button>
                                            {canVerifyDoctors && (
                                                <>
                                                    <button
                                                        type="button"
                                                        onClick={() => setEditingDentist(d)}
                                                        className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-200"
                                                    >
                                                        <i className="bi bi-pencil-square mr-1.5" aria-hidden="true" />
                                                        <span>Edit Credentials</span>
                                                    </button>
                                                    {!d.is_verified ? (
                                                        <>
                                                            <button
                                                                type="button"
                                                                disabled={isSubmitting || !d.license_number}
                                                                onClick={() => handleVerifyDentist(d)}
                                                                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                                                            >
                                                                <i className="bi bi-check-circle mr-1.5" aria-hidden="true" />
                                                                <span>Verify Credentials</span>
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={isSubmitting}
                                                                onClick={() => {
                                                                    setRejectingDentist(d);
                                                                    setRejectReason('');
                                                                }}
                                                                className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                                                            >
                                                                <i className="bi bi-x-circle mr-1.5" aria-hidden="true" />
                                                                <span>Reject Credentials</span>
                                                            </button>
                                                        </>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            disabled={isSubmitting}
                                                            onClick={() => setConfirmRevokeDentist(d)}
                                                            className="col-span-full inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                                                        >
                                                            <i className="bi bi-shield-x mr-1.5" aria-hidden="true" />
                                                            <span>Revoke Credentials</span>
                                                        </button>
                                                    )}
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        }}
                        emptyState={{
                            title: 'No matching doctors',
                            description: 'No doctors match the current search or verification standing filter.',
                            icon: 'bi-person-badge',
                            secondaryActionLabel: hasActiveFilters ? 'Clear filters' : undefined,
                            onSecondaryAction: hasActiveFilters ? resetFilters : undefined,
                        }}
                    />
                )}
            </div>

            <DentistCredentialsModal
                dentist={editingDentist}
                onClose={() => setEditingDentist(null)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadDoctors();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />

            <DentistScheduleModal
                dentist={schedulingDentist}
                branches={branches}
                onClose={() => setSchedulingDentist(null)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadDoctors();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />

            <InviteTeamModal
                isOpen={showInviteModal}
                branches={branches}
                defaultRole="doctor"
                allowAdminRoles={true}
                onClose={() => setShowInviteModal(false)}
                onSuccess={(msg) => {
                    setActionError(null);
                    setActionMessage(msg);
                    reloadDoctors();
                }}
                onError={(err) => {
                    setActionMessage(null);
                    setActionError(err);
                }}
            />

            <ConfirmDialog
                open={Boolean(confirmRevokeDentist)}
                onOpenChange={(open) => {
                    if (!open && !isSubmitting) {
                        setConfirmRevokeDentist(null);
                    }
                }}
                title="Revoke PRC Verification"
                description={
                    confirmRevokeDentist
                        ? `Revoke verified clinical standing for ${confirmRevokeDentist.name}? They will be restricted from chairside charting and prescribing until re-verified.`
                        : ''
                }
                confirmLabel="Revoke Credentials"
                busyLabel="Revoking…"
                destructive
                busy={isSubmitting}
                testId="confirm-revoke-dentist-dialog"
                onConfirm={() => {
                    if (confirmRevokeDentist) {
                        void handleRevokeDentist(confirmRevokeDentist);
                    }
                }}
            />

            {/* Rejection Modal */}
            <Modal
                isOpen={Boolean(rejectingDentist)}
                onClose={() => {
                    if (!isSubmitting) {
                        setRejectingDentist(null);
                        setRejectReason('');
                    }
                }}
                title={rejectingDentist ? `Reject Credentials · ${rejectingDentist.name}` : 'Reject Credentials'}
                size="md"
                testId="reject-doctor-modal"
                closeOnBackdropClick={!isSubmitting}
                closeOnEscape={!isSubmitting}
                bodyClassName="space-y-4"
                secondaryAction={{
                    label: 'Cancel',
                    onClick: () => {
                        setRejectingDentist(null);
                        setRejectReason('');
                    },
                    disabled: isSubmitting,
                }}
                primaryAction={{
                    label: 'Confirm Rejection',
                    loadingLabel: 'Rejecting...',
                    isLoading: isSubmitting,
                    disabled: isSubmitting || rejectReason.trim().length < 5,
                    variant: 'danger',
                    onClick: handleRejectDentist,
                }}
            >
                <p className="text-xs leading-relaxed text-slate-600">
                    Specify the reason for rejecting PRC credential review. The practitioner will remain restricted from clinical encounters until revised credentials are submitted.
                </p>
                <div>
                    <label htmlFor="reject-doctor-reason" className="mb-1 block text-xs font-bold uppercase text-slate-700">
                        Rejection Reason *
                    </label>
                    <textarea
                        id="reject-doctor-reason"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={3}
                        placeholder="e.g. License expired on PRC registry; clear copy required."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800"
                    />
                </div>
            </Modal>
        </AppShellLayout>
    );
}
