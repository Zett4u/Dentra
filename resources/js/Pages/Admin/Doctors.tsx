import { useState } from 'react';
import { Head, Link, router } from '@inertiajs/react';
import axios from 'axios';
import { AdminModuleNav } from '@/Components/Admin/AdminModuleNav';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { DentistScheduleModal } from '@/Components/Admin/DentistScheduleModal';
import type { AdminBaseProps, FoundationDentist } from '@/Components/Admin/types';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import { PageHeader } from '@/Components/ui/PageHeader';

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

    const [editingDentist, setEditingDentist] = useState<FoundationDentist | null>(null);
    const [schedulingDentist, setSchedulingDentist] = useState<FoundationDentist | null>(null);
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
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            setActionError(msg || 'Failed to verify doctor credentials.');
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
            const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
            setActionError(msg || 'Failed to revoke doctor credentials.');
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
                    <Link
                        href="/app/admin/schedules"
                        data-testid="btn-open-schedules-grid"
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#122a50] hover:bg-slate-800 text-white font-bold text-xs rounded-xl shadow-xs transition no-underline"
                    >
                        <i className="bi bi-calendar-week-fill" aria-hidden="true" />
                        <span>Workforce Schedules</span>
                    </Link>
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
                    <div className="overflow-x-auto">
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
                                {dentists.length === 0 ? (
                                    <tr>
                                        <td colSpan={7} className="py-8 text-center text-slate-400 italic">
                                            No doctor accounts found in this scope. Invite a dentist from Team &amp; Users.
                                        </td>
                                    </tr>
                                ) : (
                                    dentists.map((d) => (
                                        <tr key={d.user_id} className="hover:bg-slate-50/50">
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
                                                            : 'bg-amber-100 text-amber-800 border border-amber-300'
                                                    }`}
                                                >
                                                    {d.is_verified ? 'Verified Active' : d.verification_status}
                                                </span>
                                                {d.verified_by_name && (
                                                    <div className="text-[10px] text-slate-400 mt-0.5">
                                                        by {d.verified_by_name}
                                                    </div>
                                                )}
                                            </td>
                                            <td className="py-3.5 px-4 text-right">
                                                {!isReadOnly && (
                                                    <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                                        <button
                                                            type="button"
                                                            data-testid={`btn-schedule-dentist-${d.user_id}`}
                                                            onClick={() => setSchedulingDentist(d)}
                                                            className="px-2.5 py-1 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                                                        >
                                                            Schedule
                                                        </button>
                                                        {canVerifyDoctors && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    data-testid={`btn-edit-dentist-${d.user_id}`}
                                                                    onClick={() => setEditingDentist(d)}
                                                                    className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition"
                                                                >
                                                                    Edit Credentials
                                                                </button>
                                                                {!d.is_verified ? (
                                                                    <button
                                                                        type="button"
                                                                        data-testid={`btn-verify-dentist-${d.user_id}`}
                                                                        disabled={isSubmitting || !d.license_number}
                                                                        onClick={() => handleVerifyDentist(d)}
                                                                        className="px-2.5 py-1 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition disabled:opacity-50"
                                                                    >
                                                                        Verify PRC
                                                                    </button>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        data-testid={`btn-revoke-dentist-${d.user_id}`}
                                                                        disabled={isSubmitting}
                                                                        onClick={() => handleRevokeDentist(d)}
                                                                        className="px-2.5 py-1 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition disabled:opacity-50"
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
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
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
        </AppShellLayout>
    );
}

