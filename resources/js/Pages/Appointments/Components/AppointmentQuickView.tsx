import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@inertiajs/react';
import { CalendarEventProps, getStatusColorClasses } from './AppointmentEvent';

interface AppointmentQuickViewProps {
    isOpen: boolean;
    appointment: CalendarEventProps | null;
    branchName: string;
    canReschedule?: boolean;
    onReschedule?: (appointment: CalendarEventProps) => void;
    onStatusChanged?: (updatedAppointment: CalendarEventProps) => void;
    onClose: () => void;
}

const NON_RESCHEDULABLE_STATUSES = ['completed', 'cancelled', 'checked_in', 'seated', 'in_progress', 'no_show'];

const CANCELLATION_REASONS = [
    { value: 'patient_request', label: 'Patient Requested Cancellation' },
    { value: 'patient_illness', label: 'Patient Illness / Medical Conflict' },
    { value: 'scheduling_conflict', label: 'Schedule / Personal Conflict' },
    { value: 'clinic_rescheduled', label: 'Clinic / Doctor Schedule Adjustment' },
    { value: 'emergency', label: 'Personal / Family Emergency' },
    { value: 'other', label: 'Other Reason' },
];

export const AppointmentQuickView: React.FC<AppointmentQuickViewProps> = ({
    isOpen,
    appointment,
    branchName,
    canReschedule = true,
    onReschedule,
    onStatusChanged,
    onClose,
}) => {
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);

    // Lifecycle Action State
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);
    const [actionSuccess, setActionSuccess] = useState<string | null>(null);

    // Modals
    const [showCancelModal, setShowCancelModal] = useState(false);
    const [cancellationReason, setCancellationReason] = useState('patient_request');
    const [cancellationNotes, setCancellationNotes] = useState('');

    const [showNoShowModal, setShowNoShowModal] = useState(false);
    const [noShowNotes, setNoShowNotes] = useState('');

    useEffect(() => {
        if (!isOpen) {
            setActionError(null);
            setActionSuccess(null);
            setShowCancelModal(false);
            setShowNoShowModal(false);
            return;
        }

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        const focusTimer = window.setTimeout(() => {
            closeBtnRef.current?.focus();
        }, 10);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (showCancelModal) {
                    e.preventDefault();
                    setShowCancelModal(false);
                    return;
                }
                if (showNoShowModal) {
                    e.preventDefault();
                    setShowNoShowModal(false);
                    return;
                }
                e.preventDefault();
                onClose();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.clearTimeout(focusTimer);
            window.removeEventListener('keydown', handleKeyDown);
            if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
                previousFocusRef.current.focus();
            }
        };
    }, [isOpen, showCancelModal, showNoShowModal, onClose]);

    // Check if appointment is in the past for No-Show eligibility
    const isPastAppointment = useMemo(() => {
        if (!appointment) return false;
        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;

        const apptDate =
            appointment.appointment_day ||
            (appointment.scheduled_start_at ? appointment.scheduled_start_at.substring(0, 10) : '');

        if (!apptDate) return false;
        if (apptDate < todayStr) return true;
        if (apptDate === todayStr) {
            if (appointment.scheduled_start_at) {
                const startTime = new Date(appointment.scheduled_start_at);
                return startTime <= now;
            }
            // For Open-Time appointments on the same day: past clinic hours (5:00 PM)
            return now.getHours() >= 17;
        }
        return false;
    }, [appointment]);

    if (!isOpen || !appointment) {
        return null;
    }

    const styling = getStatusColorClasses(appointment.status);
    const scheduleDate =
        appointment.appointment_day ||
        (appointment.scheduled_start_at ? appointment.scheduled_start_at.substring(0, 10) : '');

    const currentStatus = (appointment.status || '').toLowerCase();
    const isEligibleForReschedule =
        canReschedule && !NON_RESCHEDULABLE_STATUSES.includes(currentStatus);

    const canConfirm = currentStatus === 'pending_confirmation';
    const canCancel = !['cancelled', 'no_show', 'completed'].includes(currentStatus);
    const canMarkNoShow = ['confirmed', 'pending_confirmation'].includes(currentStatus) && isPastAppointment;

    const patientInitials = (appointment.patient_name || 'P')
        .split(/[\s,]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join('');

    const getCsrfToken = (): string => {
        const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
        if (meta?.content) return meta.content;
        const match = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
        return match && match[1] ? decodeURIComponent(match[1]) : '';
    };

    // Action Handlers
    const handleConfirm = async () => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch(`/app/appointments/${appointment.id}/confirm`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    expected_revision: appointment.revision ?? 1,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                if (res.status === 409) {
                    throw new Error('Appointment was modified by another staff member. Please refresh.');
                }
                throw new Error(data.message || 'Failed to confirm appointment.');
            }

            setActionSuccess('Appointment confirmed successfully.');
            if (onStatusChanged && data.appointment) {
                onStatusChanged(data.appointment);
            }
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'An unexpected error occurred.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleConfirmCancellation = async () => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch(`/app/appointments/${appointment.id}/cancel`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    expected_revision: appointment.revision ?? 1,
                    cancellation_reason: cancellationReason,
                    notes: cancellationNotes ? cancellationNotes.trim() : null,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                if (res.status === 409) {
                    throw new Error('Appointment was modified by another staff member. Please refresh.');
                }
                throw new Error(data.message || 'Failed to cancel appointment.');
            }

            setShowCancelModal(false);
            setActionSuccess('Appointment cancelled successfully.');
            if (onStatusChanged && data.appointment) {
                onStatusChanged(data.appointment);
            }
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'An unexpected error occurred.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleConfirmNoShow = async () => {
        if (isSubmitting) return;
        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch(`/app/appointments/${appointment.id}/no-show`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    expected_revision: appointment.revision ?? 1,
                    notes: noShowNotes ? noShowNotes.trim() : null,
                }),
            });

            const data = await res.json();
            if (!res.ok) {
                if (res.status === 409) {
                    throw new Error('Appointment was modified by another staff member. Please refresh.');
                }
                throw new Error(data.message || 'Failed to mark appointment as no-show.');
            }

            setShowNoShowModal(false);
            setActionSuccess('Appointment marked as no-show.');
            if (onStatusChanged && data.appointment) {
                onStatusChanged(data.appointment);
            }
        } catch (err: unknown) {
            setActionError(err instanceof Error ? err.message : 'An unexpected error occurred.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div
            data-testid="appointmentQuickViewModal"
            className="fixed inset-0 z-[1050] flex justify-end bg-slate-900/50 backdrop-blur-[2px] transition-opacity"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickViewTitle"
            onClick={onClose}
        >
            {/* Right-Hand Slide-Over Details Drawer (Legacy V1 #detailsDrawer: 520px on desktop, 100vw on mobile) */}
            <div
                className="relative flex h-dvh w-full max-w-full flex-col overflow-hidden border-l border-slate-200 bg-white shadow-[-10px_0_40px_rgba(15,23,42,0.18)] sm:w-[480px] md:w-[540px]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header with Deep Navy Background */}
                <div className="flex shrink-0 items-center justify-between bg-[#0e2238] px-4 py-3.5 text-white sm:px-6">
                    <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#c5a059]">
                            <i className="bi bi-calendar-check text-base" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                            <h3 id="quickViewTitle" className="truncate text-sm font-bold sm:text-base">
                                Appointment Details
                            </h3>
                            <p className="truncate text-xs font-medium text-slate-300">{branchName}</p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-300 transition hover:bg-white/10 hover:text-white"
                        aria-label="Close appointment details"
                    >
                        <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                    </button>
                </div>

                {/* Body */}
                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
                    {/* Status Alerts */}
                    {actionError && (
                        <div
                            data-testid="quickViewErrorAlert"
                            className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800"
                            role="alert"
                        >
                            <i className="bi bi-exclamation-triangle-fill text-rose-500" aria-hidden="true" />
                            <span className="flex-1">{actionError}</span>
                            <button
                                type="button"
                                onClick={() => setActionError(null)}
                                className="text-rose-500 hover:text-rose-700"
                            >
                                <i className="bi bi-x" aria-hidden="true" />
                            </button>
                        </div>
                    )}
                    {actionSuccess && (
                        <div
                            data-testid="quickViewSuccessAlert"
                            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800"
                            role="alert"
                        >
                            <i className="bi bi-check-circle-fill text-emerald-500" aria-hidden="true" />
                            <span className="flex-1">{actionSuccess}</span>
                        </div>
                    )}

                    {/* Patient Identity Hero Card */}
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                        <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#122a50] text-sm font-bold text-[#c5a059] shadow-xs">
                                {patientInitials || 'PT'}
                            </div>
                            <div className="min-w-0">
                                <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    Patient
                                </div>
                                <div className="truncate text-base font-bold text-slate-900">
                                    {appointment.patient_name}
                                </div>
                                {appointment.patient_chart_number && (
                                    <div className="mt-0.5 text-xs font-medium text-slate-600">
                                        Chart: #{appointment.patient_chart_number}
                                    </div>
                                )}
                            </div>
                        </div>
                        <span
                            data-testid="quickViewStatusBadge"
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-current px-3 py-1 text-xs font-bold ${styling.bg} ${styling.text}`}
                        >
                            <span className={`h-2 w-2 rounded-full ${styling.dot}`} aria-hidden="true" />
                            {styling.label}
                        </span>
                    </div>

                    {/* Schedule & Visit Metadata Grid */}
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                        {/* Date & Time */}
                        <div className="flex items-start gap-3 p-3.5 text-slate-700">
                            <i className="bi bi-clock mt-0.5 shrink-0 text-base text-[#122a50]" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <div className="text-xs font-semibold uppercase text-slate-500">Schedule</div>
                                    <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                                        {appointment.scheduling_type === 'fixed_one_hour' ? 'Fixed 1-Hour' : 'Open Time'}
                                    </span>
                                </div>
                                <div className="mt-0.5 text-sm font-bold text-slate-900">
                                    {appointment.time_label}
                                    {scheduleDate && (
                                        <span className="mt-0.5 block text-xs font-medium text-slate-600">
                                            {scheduleDate}
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Dentist */}
                        <div className="flex items-start gap-3 p-3.5 text-slate-700">
                            <i className="bi bi-person-badge mt-0.5 shrink-0 text-base text-[#122a50]" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold uppercase text-slate-500">Practitioner</div>
                                <div className="mt-0.5 text-sm font-semibold text-slate-900">
                                    {appointment.dentist_name}
                                </div>
                            </div>
                        </div>

                        {/* Branch */}
                        <div className="flex items-start gap-3 p-3.5 text-slate-700">
                            <i className="bi bi-geo-alt mt-0.5 shrink-0 text-base text-[#c5a059]" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                <div className="text-xs font-semibold uppercase text-slate-500">Branch</div>
                                <div className="mt-0.5 text-sm text-slate-800">{branchName}</div>
                            </div>
                        </div>

                        {/* Clinical Notes */}
                        {appointment.notes && (
                            <div className="flex items-start gap-3 p-3.5 text-slate-700">
                                <i className="bi bi-journal-text mt-0.5 shrink-0 text-base text-[#122a50]" aria-hidden="true" />
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold uppercase text-slate-500">Clinical Notes</div>
                                    <div className="mt-1 rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700">
                                        {appointment.notes}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Sticky Footer Actions */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6">
                    {appointment.patient_id ? (
                        <Link
                            href={`/app/patients/${appointment.patient_id}`}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#122a50] transition hover:bg-slate-200/60"
                        >
                            <i className="bi bi-folder2-open" aria-hidden="true" />
                            <span>View Patient Record</span>
                        </Link>
                    ) : (
                        <div />
                    )}

                    <div className="ml-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
                        {/* 1. Confirm Appointment Button (for pending_confirmation) */}
                        {canConfirm && (
                            <button
                                type="button"
                                data-testid="btnQuickViewConfirm"
                                disabled={isSubmitting}
                                onClick={handleConfirm}
                                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-teal-700 disabled:opacity-50"
                            >
                                <i className="bi bi-check2-circle text-[12px]" aria-hidden="true" />
                                <span>{isSubmitting ? 'Confirming...' : 'Confirm'}</span>
                            </button>
                        )}

                        {/* 2. Cancel Appointment Button (for non-terminal appointments) */}
                        {canCancel && (
                            <button
                                type="button"
                                data-testid="btnQuickViewCancel"
                                disabled={isSubmitting}
                                onClick={() => setShowCancelModal(true)}
                                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs transition hover:border-rose-400 hover:bg-rose-50 disabled:opacity-50"
                            >
                                <i className="bi bi-x-circle text-[11px]" aria-hidden="true" />
                                <span>Cancel</span>
                            </button>
                        )}

                        {/* 3. Mark No-Show Button (for past confirmed appointments) */}
                        {canMarkNoShow && (
                            <button
                                type="button"
                                data-testid="btnQuickViewNoShow"
                                disabled={isSubmitting}
                                onClick={() => setShowNoShowModal(true)}
                                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 shadow-2xs transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-50"
                            >
                                <i className="bi bi-person-x text-[11px]" aria-hidden="true" />
                                <span>No-Show</span>
                            </button>
                        )}

                        {/* 4. Reschedule Button */}
                        <button
                            type="button"
                            data-testid="btnQuickViewReschedule"
                            disabled={!isEligibleForReschedule || isSubmitting}
                            onClick={() => {
                                if (isEligibleForReschedule && onReschedule) {
                                    onReschedule(appointment);
                                }
                            }}
                            title={
                                isEligibleForReschedule
                                    ? 'Open reschedule drawer for this appointment'
                                    : `Cannot reschedule ${styling.label.toLowerCase()} appointments`
                            }
                            className={[
                                'inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                                isEligibleForReschedule && !isSubmitting
                                    ? 'cursor-pointer border-slate-300 bg-white text-[#122a50] shadow-2xs hover:border-[#122a50] hover:bg-slate-100'
                                    : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                            ].join(' ')}
                        >
                            <i className="bi bi-calendar-range text-[11px]" aria-hidden="true" />
                            <span>Reschedule</span>
                        </button>

                        {/* 5. Close Button */}
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            className="min-h-8 cursor-pointer rounded-lg bg-[#122a50] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#0e2238]"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>

            {/* Cancel Appointment Confirmation Modal */}
            {showCancelModal && (
                <div
                    data-testid="cancelAppointmentModal"
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="cancelModalTitle"
                    onClick={(e) => {
                        e.stopPropagation();
                        setShowCancelModal(false);
                    }}
                >
                    <div
                        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                                <i className="bi bi-exclamation-octagon text-lg" aria-hidden="true" />
                            </span>
                            <div>
                                <h3 id="cancelModalTitle" className="text-base font-bold text-slate-900">
                                    Cancel Appointment
                                </h3>
                                <p className="text-xs text-slate-500">
                                    {appointment.patient_name} — {appointment.time_label} ({scheduleDate})
                                </p>
                            </div>
                        </div>

                        <div className="mt-4 space-y-3">
                            <div>
                                <label
                                    htmlFor="cancellationReasonSelect"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Cancellation Reason <span className="text-rose-500">*</span>
                                </label>
                                <select
                                    id="cancellationReasonSelect"
                                    data-testid="selectCancellationReason"
                                    value={cancellationReason}
                                    onChange={(e) => setCancellationReason(e.target.value)}
                                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-2xs focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50]"
                                >
                                    {CANCELLATION_REASONS.map((r) => (
                                        <option key={r.value} value={r.value}>
                                            {r.label}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label
                                    htmlFor="cancellationNotesInput"
                                    className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                                >
                                    Additional Context / Notes (Optional)
                                </label>
                                <textarea
                                    id="cancellationNotesInput"
                                    data-testid="inputCancellationNotes"
                                    rows={3}
                                    value={cancellationNotes}
                                    onChange={(e) => setCancellationNotes(e.target.value)}
                                    placeholder="Enter clinic reason details..."
                                    className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-800 shadow-2xs focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50]"
                                />
                            </div>
                        </div>

                        <div className="mt-6 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                data-testid="btnCloseCancelModal"
                                onClick={() => setShowCancelModal(false)}
                                disabled={isSubmitting}
                                className="min-h-8 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                            >
                                Keep Appointment
                            </button>
                            <button
                                type="button"
                                data-testid="btnConfirmCancelModal"
                                onClick={handleConfirmCancellation}
                                disabled={isSubmitting}
                                className="min-h-8 rounded-lg bg-rose-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-rose-700 disabled:opacity-50"
                            >
                                {isSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Mark No-Show Confirmation Modal */}
            {showNoShowModal && (
                <div
                    data-testid="markNoShowModal"
                    className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="noShowModalTitle"
                    onClick={(e) => {
                        e.stopPropagation();
                        setShowNoShowModal(false);
                    }}
                >
                    <div
                        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                                <i className="bi bi-person-x text-lg" aria-hidden="true" />
                            </span>
                            <div>
                                <h3 id="noShowModalTitle" className="text-base font-bold text-slate-900">
                                    Mark as No-Show
                                </h3>
                                <p className="text-xs text-slate-500">
                                    {appointment.patient_name} — {appointment.time_label} ({scheduleDate})
                                </p>
                            </div>
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-slate-600">
                            Confirming no-show records that the patient did not present for their scheduled appointment.
                            This will release the reserved time slot and update clinic records.
                        </p>

                        <div className="mt-3">
                            <label
                                htmlFor="noShowNotesInput"
                                className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                            >
                                Notes (Optional)
                            </label>
                            <textarea
                                id="noShowNotesInput"
                                data-testid="inputNoShowNotes"
                                rows={2}
                                value={noShowNotes}
                                onChange={(e) => setNoShowNotes(e.target.value)}
                                placeholder="Optional notes regarding missed arrival..."
                                className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-xs text-slate-800 shadow-2xs focus:border-[#122a50] focus:ring-1 focus:ring-[#122a50]"
                            />
                        </div>

                        <div className="mt-5 flex items-center justify-end gap-2.5">
                            <button
                                type="button"
                                data-testid="btnCloseNoShowModal"
                                onClick={() => setShowNoShowModal(false)}
                                disabled={isSubmitting}
                                className="min-h-8 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                            >
                                Back
                            </button>
                            <button
                                type="button"
                                data-testid="btnConfirmNoShowModal"
                                onClick={handleConfirmNoShow}
                                disabled={isSubmitting}
                                className="min-h-8 rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-700 disabled:opacity-50"
                            >
                                {isSubmitting ? 'Recording...' : 'Mark as No-Show'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
