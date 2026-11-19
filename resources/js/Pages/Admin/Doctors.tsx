import { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { DentistScheduleModal } from '@/Components/Admin/DentistScheduleModal';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import type { AdminBaseProps, FoundationDentist } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { Modal } from '@/Components/ui/Modal';
import { PageHeader } from '@/Components/ui/PageHeader';
import { extractAxiosError } from '@/lib/httpErrors';

interface AdminDoctorsProps extends AdminBaseProps {
    dentists?: FoundationDentist[];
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

    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [schedulingDentist, setSchedulingDentist] = useState<FoundationDentist | null>(null);
    const [rejectingDentist, setRejectingDentist] = useState<FoundationDentist | null>(null);
    const [rejectReason, setRejectReason] = useState('');
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionMessage, setActionMessage] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const reloadDoctors = () => {
        router.reload({ only: ['dentists'] });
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
            activeSection="admin-doctors"
            title="Doctors & Verification"
        >
            <Head title="Doctors & Verification · Clinic Admin · DENTRA" />

            <PageHeader
                eyebrow={`Clinic Administration · ${tenant?.name || 'Dental Practice'}`}
                title="Doctors &amp; PRC Credential Verification"
                subtitle="Only verified doctors with valid PRC license numbers can conduct encounters, chart odontograms, or issue prescriptions."
                actions={
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        {canInviteStaff && (
                            <button
                                type="button"
                                data-testid="btn-invite-doctor-header"
                                onClick={() => setShowInviteModal(true)}
                                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[44px] md:min-h-9 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition w-full sm:w-auto"
                            >
                                <i className="bi bi-person-plus-fill" aria-hidden="true" />
                                <span>Invite Doctor</span>
                            </button>
                        )}
                        <Link
                            href="/app/admin/schedules"
                            data-testid="btn-open-schedules-grid"
                            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition no-underline w-full sm:w-auto"
                        >
                            <i className="bi bi-calendar-week-fill" aria-hidden="true" />
                            <span>Workforce Schedules</span>
                        </Link>
                    </div>
                }
            />

            <div className="space-y-6 mt-4">
                <AdminModuleNav
                    activeModule="doctors"
                    seatGovernance={seatGovernance}
                    adminPermissions={adminPermissions}
                    actionMessage={actionMessage}
                    actionError={actionError}
                    isReadOnly={isReadOnly}
                />

                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
                    {dentists.length === 0 ? (
                        <div className="p-10 text-center space-y-3" data-testid="empty-doctors-state">
                            <div className="h-12 w-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto text-2xl">
                                <i className="bi bi-person-badge" />
                            </div>
                            <div>
                                <h3 className="text-sm font-bold text-slate-900">No Doctors Added Yet</h3>
                                <p className="text-xs text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
                                    No doctors have been added yet. Invite a doctor to configure schedules and begin clinical consultations.
                                </p>
                            </div>
                            {canInviteStaff && (
                                <button
                                    type="button"
                                    onClick={() => setShowInviteModal(true)}
                                    data-testid="btn-empty-invite-doctor"
                                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 min-h-[44px] md:min-h-9 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
                                >
                                    <i className="bi bi-person-plus-fill" />
                                    <span>Invite Doctor</span>
                                </button>
                            )}
                        </div>
                    ) : (
                        <>
                            {/* Desktop Table View */}
                            <div className="hidden md:block overflow-x-auto">
                                <table className="w-full text-left text-xs border-collapse" data-testid="doctors-management-table">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200 text-[11px]">
                                            <th className="py-3 px-4">Doctor Name</th>
                                            <th className="py-3 px-4">PRC License #</th>
                                            <th className="py-3 px-4">Specialization &amp; Chair</th>
                                            <th className="py-3 px-4 text-center">Prescribing / POS</th>
                                            <th className="py-3 px-4 text-center">Leave / Appts</th>
                                            <th className="py-3 px-4 text-center">Verification Standing</th>
                                            <th className="py-3 px-4 text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {dentists.map((d) => {
                                            const isPendingInvite = d.verification_status === 'invited';
                                            return (
                                                <tr key={d.user_id} className="hover:bg-slate-50/50" data-testid={`doctor-row-${d.user_id}`}>
                                                    <td className="py-3.5 px-4 font-bold text-slate-900">
                                                        <div>{d.name}</div>
                                                        <div className="text-[11px] text-slate-400 font-mono font-normal">{d.email}</div>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-mono font-bold text-blue-700">
                                                        {d.license_number || (
                                                            <span className="text-slate-400 italic font-normal">Pending Registration</span>
                                                        )}
                                                        {d.expires_at && (
                                                            <div className="text-[10px] text-slate-400 font-normal">
                                                                Exp: {d.expires_at}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-slate-700 font-medium">
                                                        <div>{d.specialization}</div>
                                                        {d.chair_assignment && (
                                                            <div className="text-[11px] text-slate-500">Chair: {d.chair_assignment}</div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center space-y-1">
                                                        <div>
                                                            <span
                                                                className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                    d.can_prescribe ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                                                                }`}
                                                            >
                                                                Rx: {d.can_prescribe ? 'Authorized' : 'Restricted'}
                                                            </span>
                                                        </div>
                                                        <div>
                                                            <span
                                                                className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                                    d.can_collect_payments ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'
                                                                }`}
                                                            >
                                                                Billing: {d.can_collect_payments ? 'Enabled' : 'Reception Only'}
                                                            </span>
                                                        </div>
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center font-mono text-[11px] text-slate-600">
                                                        <div>{d.upcoming_appointments_count ?? 0} upcoming</div>
                                                        {(d.leave_dates?.length ?? 0) > 0 && (
                                                            <div className="text-amber-700 font-semibold">
                                                                {d.leave_dates?.length} leave date(s)
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-center">
                                                        <span
                                                            data-testid={`dentist-standing-${d.user_id}`}
                                                            className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                                                                d.is_verified
                                                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                                    : isPendingInvite
                                                                    ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                                                    : d.verification_status === 'rejected'
                                                                    ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                                                    : 'bg-amber-100 text-amber-800 border border-amber-300'
                                                            }`}
                                                        >
                                                            {d.is_verified
                                                                ? 'Verified (Admin Review)'
                                                                : isPendingInvite
                                                                ? 'Invited (Pending)'
                                                                : d.verification_status === 'rejected'
                                                                ? 'Rejected'
                                                                : 'Pending Admin Review'}
                                                        </span>
                                                        {d.verified_by_name && (
                                                            <div className="text-[10px] text-slate-400 mt-0.5">
                                                                Reviewed by {d.verified_by_name}
                                                                {d.verified_at ? ` · ${new Date(d.verified_at).toLocaleDateString()}` : ''}
                                                            </div>
                                                        )}
                                                        {d.verification_status === 'rejected' && d.rejection_reason && (
                                                            <div
                                                                data-testid={`dentist-rejection-reason-${d.user_id}`}
                                                                className="mt-1 text-[10px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-0.5 max-w-[200px] mx-auto"
                                                            >
                                                                {d.rejection_reason}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-3.5 px-4 text-right">
                                                        {!isReadOnly && !isPendingInvite && (
                                                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                                <button
                                                                    type="button"
                                                                    data-testid={`btn-schedule-dentist-${d.user_id}`}
                                                                    onClick={() => setSchedulingDentist(d)}
                                                                    className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition min-h-[32px]"
                                                                >
                                                                    Schedule
                                                                </button>
                                                                {canVerifyDoctors && (
                                                                    <>
                                                                        <button
                                                                            type="button"
                                                                            data-testid={`btn-edit-dentist-${d.user_id}`}
                                                                            onClick={() => setEditingDentist(d)}
                                                                            className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition min-h-[32px]"
                                                                        >
                                                                            Edit Credentials
                                                                        </button>
                                                                        {!d.is_verified ? (
                                                                            <>
                                                                                <button
                                                                                    type="button"
                                                                                    data-testid={`btn-verify-dentist-${d.user_id}`}
                                                                                    disabled={isSubmitting || !d.license_number}
                                                                                    onClick={() => handleVerifyDentist(d)}
                                                                                    className="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition disabled:opacity-50 min-h-[32px]"
                                                                                >
                                                                                    Verify Credentials (Admin Review)
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    data-testid={`btn-reject-dentist-${d.user_id}`}
                                                                                    disabled={isSubmitting}
                                                                                    onClick={() => {
                                                                                        setRejectingDentist(d);
                                                                                        setRejectReason('');
                                                                                    }}
                                                                                    className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition disabled:opacity-50 min-h-[32px]"
                                                                                >
                                                                                    Reject
                                                                                </button>
                                                                            </>
                                                                        ) : (
                                                                            <button
                                                                                type="button"
                                                                                data-testid={`btn-revoke-dentist-${d.user_id}`}
                                                                                disabled={isSubmitting}
                                                                                onClick={() => handleRevokeDentist(d)}
                                                                                className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition disabled:opacity-50 min-h-[32px]"
                                                                            >
                                                                                Revoke
                                                                            </button>
                                                                        )}
                                                                    </>
                                                                )}
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>

                            {/* Mobile Stacked Cards View (< 768px) */}
                            <div className="md:hidden divide-y divide-slate-100" data-testid="doctors-mobile-cards-list">
                                {dentists.map((d) => {
                                    const isPendingInvite = d.verification_status === 'invited';
                                    return (
                                        <div key={d.user_id} className="p-4 space-y-3" data-testid={`doctor-card-${d.user_id}`}>
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <div className="font-bold text-sm text-slate-900 truncate">{d.name}</div>
                                                    <div className="text-xs text-slate-400 font-mono truncate">{d.email}</div>
                                                </div>
                                                <span
                                                    className={`shrink-0 inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                        d.is_verified
                                                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                                            : isPendingInvite
                                                            ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                                            : d.verification_status === 'rejected'
                                                            ? 'bg-rose-100 text-rose-800 border border-rose-300'
                                                            : 'bg-amber-100 text-amber-800 border border-amber-300'
                                                    }`}
                                                >
                                                    {d.is_verified
                                                        ? 'Verified'
                                                        : isPendingInvite
                                                        ? 'Invited'
                                                        : d.verification_status === 'rejected'
                                                        ? 'Rejected'
                                                        : 'Pending Review'}
                                                </span>
                                            </div>

                                            {d.verification_status === 'rejected' && d.rejection_reason && (
                                                <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                                                    <span className="font-bold">Rejection reason:</span> {d.rejection_reason}
                                                </div>
                                            )}

                                            <div className="grid grid-cols-2 gap-2 text-xs">
                                                <div className="bg-slate-50 p-2.5 rounded-xl">
                                                    <div className="text-[10px] uppercase font-bold text-slate-400">PRC License</div>
                                                    <div className="font-mono font-bold text-blue-700 truncate">
                                                        {d.license_number || 'Pending'}
                                                    </div>
                                                    {d.expires_at && (
                                                        <div className="text-[10px] text-slate-400">Exp: {d.expires_at}</div>
                                                    )}
                                                </div>
                                                <div className="bg-slate-50 p-2.5 rounded-xl">
                                                    <div className="text-[10px] uppercase font-bold text-slate-400">Specialization</div>
                                                    <div className="font-medium text-slate-800 truncate">{d.specialization}</div>
                                                    {d.chair_assignment && (
                                                        <div className="text-[10px] text-slate-500">Chair: {d.chair_assignment}</div>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="flex flex-wrap gap-2 text-[10px] font-bold uppercase">
                                                <span
                                                    className={`inline-flex px-2 py-0.5 rounded ${
                                                        d.can_prescribe ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                >
                                                    Rx: {d.can_prescribe ? 'Authorized' : 'Restricted'}
                                                </span>
                                                <span
                                                    className={`inline-flex px-2 py-0.5 rounded ${
                                                        d.can_collect_payments ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'
                                                    }`}
                                                >
                                                    Billing: {d.can_collect_payments ? 'Enabled' : 'Reception Only'}
                                                </span>
                                                <span className="inline-flex px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-mono">
                                                    {d.upcoming_appointments_count ?? 0} upcoming
                                                </span>
                                            </div>

                                            {!isReadOnly && !isPendingInvite && (
                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => setSchedulingDentist(d)}
                                                        className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition"
                                                    >
                                                        <i className="bi bi-calendar-event mr-1.5" />
                                                        <span>Schedule</span>
                                                    </button>
                                                    {canVerifyDoctors && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingDentist(d)}
                                                                className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
                                                            >
                                                                <i className="bi bi-pencil-square mr-1.5" />
                                                                <span>Edit Credentials</span>
                                                            </button>
                                                            {!d.is_verified ? (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isSubmitting || !d.license_number}
                                                                        onClick={() => handleVerifyDentist(d)}
                                                                        className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition disabled:opacity-50"
                                                                    >
                                                                        <i className="bi bi-check-circle mr-1.5" />
                                                                        <span>Verify Credentials</span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        disabled={isSubmitting}
                                                                        onClick={() => {
                                                                            setRejectingDentist(d);
                                                                            setRejectReason('');
                                                                        }}
                                                                        className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition disabled:opacity-50"
                                                                    >
                                                                        <i className="bi bi-x-circle mr-1.5" />
                                                                        <span>Reject Credentials</span>
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    disabled={isSubmitting}
                                                                    onClick={() => handleRevokeDentist(d)}
                                                                    className="inline-flex items-center justify-center min-h-[44px] px-3 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition disabled:opacity-50 col-span-full"
                                                                >
                                                                    <i className="bi bi-shield-x mr-1.5" />
                                                                    <span>Revoke Credentials</span>
                                                                </button>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </>
                    )}
                </div>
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
                <p className="text-xs text-slate-600 leading-relaxed">
                    Specify the reason for rejecting PRC credential review. The practitioner will remain restricted from clinical encounters until revised credentials are submitted.
                </p>
                <div>
                    <label htmlFor="reject-doctor-reason" className="block text-xs font-bold text-slate-700 uppercase mb-1">
                        Rejection Reason *
                    </label>
                    <textarea
                        id="reject-doctor-reason"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        rows={3}
                        placeholder="e.g. License expired on PRC registry; clear copy required."
                        className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800"
                    />
                </div>
            </Modal>
        </AppShellLayout>
    );
}

