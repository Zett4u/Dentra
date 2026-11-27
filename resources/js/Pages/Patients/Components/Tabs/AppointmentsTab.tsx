import React, { useState, useMemo } from 'react';
import { Link, router } from '@inertiajs/react';
import type { CalendarEventProps } from '@/Pages/Appointments/Components/AppointmentEvent';
import { AppointmentQuickView } from '@/Pages/Appointments/Components/AppointmentQuickView';
import type { PatientProfileRecord, PatientProfileAppointment } from '@/types/inertia';
import { DataTable, type DataTableColumn } from '@/Components/ui/DataTable';
import { StatusBadge } from '@/Components/ui/StatusBadge';
import { Modal } from '@/Components/ui/Modal';
import { InputField } from '@/Components/ui/InputField';
import { getCsrfToken } from '@/lib/csrf';
import { safeJson } from '@/lib/httpErrors';

export interface AppointmentsTabProps {
    patient: PatientProfileRecord;
    isReadOnly?: boolean;
    onBookAppointment: () => void;
    onRefreshPatient?: () => void;
}

type AppointmentFilter = 'upcoming' | 'past' | 'cancelled' | 'all';

export const AppointmentsTab: React.FC<AppointmentsTabProps> = ({
    patient,
    isReadOnly = false,
    onBookAppointment,
    onRefreshPatient,
}) => {
    const [activeFilter, setActiveFilter] = useState<AppointmentFilter>('upcoming');
    const [selectedQuickViewAppt, setSelectedQuickViewAppt] = useState<CalendarEventProps | null>(null);
    const [actionNotice, setActionNotice] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [isActionLoading, setIsActionLoading] = useState(false);

    // Cancel modal state
    const [cancellingAppt, setCancellingAppt] = useState<PatientProfileAppointment | null>(null);
    const [cancelReason, setCancelReason] = useState('');
    const [cancelNotes, setCancelNotes] = useState('');
    const [isCancelling, setIsCancelling] = useState(false);

    const appointments = patient.appointments || [];

    // Filter appointments
    const filteredAppointments = useMemo(() => {
        const todayStr = new Date().toISOString().slice(0, 10);
        return appointments.filter((appt) => {
            const isCancelled = appt.status === 'cancelled' || appt.status === 'no_show';
            const isCompleted = appt.status === 'completed' || appt.status === 'fulfilled';
            const isPast = (appt.appointment_day < todayStr && !isCancelled) || isCompleted;
            const isUpcoming = !isCancelled && !isPast;

            if (activeFilter === 'upcoming') return isUpcoming;
            if (activeFilter === 'past') return isPast;
            if (activeFilter === 'cancelled') return isCancelled;
            return true;
        });
    }, [appointments, activeFilter]);

    // Convert PatientProfileAppointment to CalendarEventProps for QuickView
    const mapToCalendarEvent = (appt: PatientProfileAppointment): CalendarEventProps => ({
        id: appt.id,
        patient_id: patient.id,
        patient_name: patient.full_name_formatted,
        patient_chart_number: patient.chart_number,
        dentist_user_id: patient.assigned_doctor?.id || 0,
        dentist_name: appt.dentist_name,
        scheduling_type: appt.scheduling_type,
        time_label: appt.time_label,
        status: appt.status,
        appointment_day: appt.appointment_day,
    });

    const getCsrfHeaders = (): Record<string, string> => {
        const token = getCsrfToken();
        return {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(token ? { 'X-CSRF-TOKEN': token } : {}),
        };
    };

    const handleConfirmAppointment = async (apptId: number) => {
        setIsActionLoading(true);
        setActionNotice(null);
        setActionError(null);
        try {
            const res = await fetch(`/app/appointments/${apptId}/confirm`, {
                method: 'POST',
                headers: getCsrfHeaders(),
            });
            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed to confirm appointment (${parsed.status})`);
            }
            setActionNotice(parsed.data?.message || 'Appointment confirmed successfully.');
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error confirming appointment.');
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleCheckInAppointment = async (apptId: number) => {
        setIsActionLoading(true);
        setActionNotice(null);
        setActionError(null);
        try {
            const res = await fetch('/app/queue/tickets', {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: JSON.stringify({ appointment_id: apptId }),
            });
            const parsed = await safeJson<{ message?: string; ticket?: { queue_code?: string } }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed to check in appointment (${parsed.status})`);
            }
            const ticketNum = parsed.data?.ticket?.queue_code;
            setActionNotice(
                parsed.data?.message || `Patient checked in successfully! Ticket ${ticketNum || 'Issued'}`
            );
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error checking in patient.');
        } finally {
            setIsActionLoading(false);
        }
    };

    const handleCancelSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!cancellingAppt) return;
        setIsCancelling(true);
        setActionError(null);

        try {
            const res = await fetch(`/app/appointments/${cancellingAppt.id}/cancel`, {
                method: 'POST',
                headers: getCsrfHeaders(),
                body: JSON.stringify({
                    cancellation_reason: cancelReason || 'patient_request',
                    notes: cancelNotes || undefined,
                }),
            });
            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.errorMessage || `Failed to cancel appointment (${parsed.status})`);
            }
            setActionNotice(parsed.data?.message || 'Appointment cancelled successfully.');
            setCancellingAppt(null);
            setCancelReason('');
            setCancelNotes('');
            onRefreshPatient?.();
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'Error cancelling appointment.');
        } finally {
            setIsCancelling(false);
        }
    };

    const columns: DataTableColumn<PatientProfileAppointment>[] = [
        {
            key: 'date',
            header: 'Date & Day',
            kind: 'date',
            render: (appt) => (
                <div>
                    <span className="font-bold text-slate-800 text-xs block">
                        {appt.appointment_day}
                    </span>
                    <span className="text-[11px] text-slate-500 capitalize">
                        {appt.scheduling_type.replace('_', ' ')}
                    </span>
                </div>
            ),
        },
        {
            key: 'time',
            header: 'Time / Slot',
            kind: 'datetime',
            render: (appt) => (
                <span className="font-medium text-slate-700 text-xs">
                    {appt.time_label}
                </span>
            ),
        },
        {
            key: 'doctor',
            header: 'Dentist / Clinician',
            kind: 'text',
            render: (appt) => (
                <div className="flex items-center gap-1.5">
                    <i className="bi bi-person-fill text-slate-400 text-xs" />
                    <span className="font-semibold text-slate-800 text-xs">
                        {appt.dentist_name}
                    </span>
                </div>
            ),
        },
        {
            key: 'branch',
            header: 'Branch',
            kind: 'text',
            render: (appt) => (
                <span className="text-xs text-slate-600">
                    {appt.branch_name}
                </span>
            ),
        },
        {
            key: 'status',
            header: 'Status',
            kind: 'status',
            render: (appt) => (
                <StatusBadge
                    status={
                        appt.status === 'confirmed' || appt.status === 'completed' || appt.status === 'seated'
                            ? 'active'
                            : ['scheduled', 'pending_confirmation', 'checked_in', 'needs_reschedule'].includes(appt.status)
                                ? 'pending'
                                : 'archived'
                    }
                >
                    {appt.status.toUpperCase()}
                </StatusBadge>
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            render: (appt) => {
                const todayStr = new Date().toLocaleDateString('en-CA');
                const isToday = appt.appointment_day === todayStr;
                const canCheckIn = isToday && (appt.status === 'confirmed' || appt.status === 'pending_confirmation' || appt.status === 'needs_reschedule');
                const canConfirm = appt.status === 'pending_confirmation' || appt.status === 'needs_reschedule';
                const canCancel = appt.status === 'pending_confirmation' || appt.status === 'confirmed' || appt.status === 'needs_reschedule';

                return (
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                            type="button"
                            onClick={() => setSelectedQuickViewAppt(mapToCalendarEvent(appt))}
                            className="p-1 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#354a78] text-xs font-semibold"
                            title="Quick View Details"
                        >
                            <i className="bi bi-eye" />
                        </button>

                        {!isReadOnly && (
                            <>
                                {canConfirm && (
                                    <button
                                        type="button"
                                        disabled={isActionLoading}
                                        onClick={() => handleConfirmAppointment(appt.id)}
                                        className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 text-[11px] font-bold transition cursor-pointer"
                                    >
                                        Confirm
                                    </button>
                                )}

                                {canCheckIn && (
                                    <button
                                        type="button"
                                        disabled={isActionLoading}
                                        onClick={() => handleCheckInAppointment(appt.id)}
                                        className="px-2 py-0.5 rounded-full bg-emerald-600 text-white hover:bg-emerald-700 text-[11px] font-bold shadow-2xs transition cursor-pointer"
                                    >
                                        Check In
                                    </button>
                                )}

                                {['no_show', 'cancelled'].includes(appt.status) && appt.scheduling_type !== 'walk_in' && (
                                    <Link
                                        href={`/app/calendar?reschedule_id=${appt.id}`}
                                        data-testid={`patient-appt-reschedule-${appt.id}`}
                                        className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 text-[11px] font-bold transition"
                                    >
                                        Reschedule
                                    </Link>
                                )}

                                {canCancel && (
                                    <button
                                        type="button"
                                        disabled={isActionLoading}
                                        onClick={() => setCancellingAppt(appt)}
                                        className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 hover:text-rose-700 text-xs"
                                        title="Cancel Appointment"
                                    >
                                        <i className="bi bi-x-circle" />
                                    </button>
                                )}
                            </>
                        )}
                    </div>
                );
            },
        },
    ];

    return (
        <div className="space-y-4" data-testid="profile-appointments-tab">
            {/* Feedback Notifications */}
            {actionNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center justify-between">
                    <span>{actionNotice}</span>
                    <button
                        type="button"
                        onClick={() => setActionNotice(null)}
                        className="text-emerald-700 hover:text-emerald-900"
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}
            {actionError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center justify-between">
                    <span>{actionError}</span>
                    <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="text-rose-700 hover:text-rose-900"
                    >
                        <i className="bi bi-x" />
                    </button>
                </div>
            )}

            {/* Filter Bar & Top Actions */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 sm:p-4 rounded-2xl bg-white border border-slate-200 shadow-2xs">
                {/* Segmented Filter Pills */}
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs w-full sm:w-auto">
                    {(
                        [
                            { id: 'upcoming', label: 'Upcoming' },
                            { id: 'past', label: 'Past' },
                            { id: 'cancelled', label: 'Cancelled' },
                            { id: 'all', label: `All (${appointments.length})` },
                        ] as Array<{ id: AppointmentFilter; label: string }>
                    ).map((filter) => (
                        <button
                            key={filter.id}
                            type="button"
                            onClick={() => setActiveFilter(filter.id)}
                            className={`flex-1 sm:flex-none text-center px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer min-h-[36px] flex items-center justify-center ${activeFilter === filter.id
                                ? 'bg-white text-[#122a50] shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                                }`}
                        >
                            {filter.label}
                        </button>
                    ))}
                </div>

                {/* Book Appointment CTA */}
                {!isReadOnly && (
                    <div className="w-full sm:w-auto flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onBookAppointment}
                            data-testid="appointments-tab-book-btn"
                            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 min-h-[38px] px-4 py-2 rounded-xl bg-[#354a78] hover:bg-[#122a50] active:bg-[#0a1a36] text-white font-semibold text-xs shadow-2xs transition cursor-pointer"
                        >
                            <i className="bi bi-calendar-plus" />
                            <span>Book New Appointment</span>
                        </button>
                    </div>
                )}
            </div>

            {/* Appointments Section Container */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
                {/* Desktop view: 100% preserved DataTable */}
                <div className="hidden md:block">
                    <DataTable
                        caption="Patient Appointments"
                        density="compact"
                        data={filteredAppointments}
                        getRowKey={(appt) => String(appt.id)}
                        columns={columns}
                        emptyState={{
                            title: `No ${activeFilter} appointments found`,
                            description: `There are no ${activeFilter} appointments recorded for this patient.`,
                        }}
                    />
                </div>

                {/* Mobile view: responsive, compact appointment cards */}
                <div className="md:hidden divide-y divide-slate-100" data-testid="cw-appointments-mobile-records">
                    {filteredAppointments.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 text-xs" data-testid="cw-appointments-empty-state">
                            <i className="bi bi-calendar2-x text-2xl text-slate-300 block mb-1" />
                            <p className="font-semibold text-slate-600 mb-0.5">No {activeFilter} appointments found</p>
                            <p className="text-[11px] text-slate-400">There are no {activeFilter} appointments recorded for this patient.</p>
                        </div>
                    ) : (
                        filteredAppointments.map((appt) => {
                            const todayStr = new Date().toISOString().slice(0, 10);
                            const isToday = appt.appointment_day === todayStr;
                            const canCheckIn = isToday && (appt.status === 'scheduled' || appt.status === 'confirmed');
                            const canConfirm = appt.status === 'scheduled';
                            const canCancel = appt.status === 'scheduled' || appt.status === 'confirmed';

                            return (
                                <div
                                    key={appt.id}
                                    className="p-3.5 space-y-2.5"
                                    data-testid={`cw-appointment-record-${appt.id}`}
                                >
                                    {/* Header line: Date, Time & Status */}
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="flex items-center gap-1.5">
                                                <i className="bi bi-calendar3 text-xs text-slate-400" />
                                                <span className="font-bold text-xs text-slate-900 font-mono">
                                                    {appt.appointment_day}
                                                </span>
                                                <span className="text-slate-300">•</span>
                                                <span className="text-xs font-semibold text-slate-600 font-mono">
                                                    {appt.time_label}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 mt-1 text-xs text-slate-700">
                                                <i className="bi bi-person-fill text-slate-400 text-xs" />
                                                <span className="font-semibold">{appt.dentist_name}</span>
                                                {appt.branch_name && (
                                                    <>
                                                        <span className="text-slate-300">•</span>
                                                        <span className="text-slate-500 text-[11px]">{appt.branch_name}</span>
                                                    </>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex flex-col items-end gap-1 shrink-0">
                                            <StatusBadge
                                                status={
                                                    appt.status === 'confirmed'
                                                        ? 'active'
                                                        : appt.status === 'scheduled'
                                                            ? 'pending'
                                                            : appt.status === 'completed'
                                                                ? 'active'
                                                                : 'archived'
                                                }
                                            >
                                                {appt.status.toUpperCase()}
                                            </StatusBadge>
                                            {appt.scheduling_type && (
                                                <span className="text-[10px] uppercase font-bold text-slate-400">
                                                    {appt.scheduling_type === 'walk_in' ? 'Walk-in' : 'Fixed'}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Mobile Actions Row */}
                                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                                        <button
                                            type="button"
                                            onClick={() => setSelectedQuickViewAppt(mapToCalendarEvent(appt))}
                                            data-testid={`btn-view-appointment-mobile-${appt.id}`}
                                            className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 active:bg-slate-300 text-slate-700 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                        >
                                            View
                                        </button>

                                        {!isReadOnly && (
                                            <>
                                                {canConfirm && (
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => handleConfirmAppointment(appt.id)}
                                                        data-testid={`btn-confirm-appointment-mobile-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                                    >
                                                        Confirm
                                                    </button>
                                                )}

                                                {canCheckIn && (
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => handleCheckInAppointment(appt.id)}
                                                        data-testid={`btn-checkin-appointment-mobile-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                                    >
                                                        Check In
                                                    </button>
                                                )}

                                                {['no_show', 'cancelled'].includes(appt.status) && appt.scheduling_type !== 'walk_in' && (
                                                    <Link
                                                        href={`/app/calendar?reschedule_id=${appt.id}`}
                                                        data-testid={`patient-appt-reschedule-${appt.id}`}
                                                        className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 text-[11px] font-bold transition"
                                                    >
                                                        Reschedule
                                                    </Link>
                                                )}

                                                {canCancel && (
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => setCancellingAppt(appt)}
                                                        data-testid={`btn-cancel-appointment-mobile-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 active:bg-rose-200 text-rose-700 border border-rose-200 text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                                                    >
                                                        Cancel
                                                    </button>
                                                )}
                                            </>
                                        )}
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>

            {/* Quick View Slide-Over */}
            {selectedQuickViewAppt && (
                <AppointmentQuickView
                    isOpen={Boolean(selectedQuickViewAppt)}
                    appointment={selectedQuickViewAppt}
                    branchName={patient.primary_branch?.name || 'Main Clinic'}
                    isReadOnly={isReadOnly}
                    onClose={() => setSelectedQuickViewAppt(null)}
                    onReschedule={(event) => {
                        setSelectedQuickViewAppt(null);
                        router.visit(`/app/calendar?reschedule_id=${event.id}`);
                    }}
                    onStatusChanged={() => onRefreshPatient?.()}
                />
            )}

            {/* Cancel Appointment Reason Modal */}
            <Modal
                isOpen={Boolean(cancellingAppt)}
                onClose={() => setCancellingAppt(null)}
                title="Cancel Appointment"
                subtitle={`Appointment #${cancellingAppt?.id} on ${cancellingAppt?.appointment_day}`}
                size="md"
            >
                <form id="cancel-appointment-form" onSubmit={handleCancelSubmit} className="space-y-4">
                    <p className="text-xs text-slate-600">
                        Please indicate the reason for cancelling this appointment. This action will be recorded in the audit trail.
                    </p>

                    <div>
                        <label htmlFor="cancel-reason" className="block text-xs font-bold text-slate-700 mb-1">
                            Cancellation Reason *
                        </label>
                        <select
                            id="cancel-reason"
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            required
                            className="w-full rounded-xl border border-slate-300 p-2 text-xs text-slate-800 focus:border-[#354a78] focus:ring-[#354a78]"
                        >
                            <option value="patient_request">Patient Requested Cancellation</option>
                            <option value="doctor_unavailable">Dentist Unavailable / Emergency</option>
                            <option value="patient_no_show">Patient No-Show</option>
                            <option value="rescheduled">Rescheduled to Another Date</option>
                            <option value="clinic_closure">Clinic Closure / Weather</option>
                            <option value="other">Other</option>
                        </select>
                    </div>

                    <InputField
                        id="cancel-notes"
                        label="Additional Notes (Optional)"
                        placeholder="Provide additional context regarding the cancellation"
                        value={cancelNotes}
                        onChange={(e) => setCancelNotes(e.target.value)}
                    />

                    <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                        <button
                            type="button"
                            onClick={() => setCancellingAppt(null)}
                            disabled={isCancelling}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                            Go Back
                        </button>
                        <button
                            type="submit"
                            disabled={isCancelling}
                            className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition cursor-pointer"
                        >
                            {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                        </button>
                    </div>
                </form>
            </Modal>
        </div>
    );
};
