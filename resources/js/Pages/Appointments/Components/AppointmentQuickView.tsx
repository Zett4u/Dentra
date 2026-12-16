import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { CalendarEventProps, getStatusColorClasses } from './AppointmentEvent';
import type { SharedInertiaProps } from '@/types/inertia';
import { getCsrfToken } from '@/lib/csrf';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';
import { LoadingSkeletonCard } from '@/Components/ui/StateFeedback';
import {
    formatAppointmentTimeRange,
    formatDurationReadable,
    resolveAppointmentDurationMinutes,
} from '@/lib/appointmentDuration';

interface AppointmentQuickViewProps {
    isOpen: boolean;
    appointment: CalendarEventProps | null;
    branchName: string;
    isReadOnly?: boolean;
    canReschedule?: boolean;
    canCancel?: boolean;
    canManageStatus?: boolean;
    canSendReminder?: boolean;
    canCheckIn?: boolean;
    canCreateDuplicate?: boolean;
    canStartVisit?: boolean;
    currentUserId?: number;
    isDoctor?: boolean;
    onReschedule?: (appointment: CalendarEventProps) => void;
    onDuplicate?: (appointment: CalendarEventProps) => void;
    onStatusChanged?: (updatedAppointment: CalendarEventProps) => void;
    onCheckedIn?: (ticketData: Record<string, unknown>) => void;
    onClose: () => void;
}

interface BillingSummaryInvoice {
    id: number;
    invoice_number: string;
    invoice_status: string;
    payment_status: string;
    total_amount: number;
    amount_paid: number;
    balance_due: number;
    issued_at?: string | null;
}

interface BillingSummaryResponse {
    success: boolean;
    can_view_billing: boolean;
    restriction_reason?: string;
    message?: string;
    visit_id?: number | null;
    summary?: {
        treatment_total: number;
        paid_amount: number;
        balance_due: number;
    };
    patient_running_balance?: number;
    invoices?: BillingSummaryInvoice[];
}

const NON_RESCHEDULABLE_STATUSES = [
    'completed',
    'checked_in',
    'seated',
    'in_progress',
    'in_treatment',
    'in_chair',
];

function formatDurationBadge(appt: CalendarEventProps): string | null {
    const mins = resolveAppointmentDurationMinutes(appt);
    return mins ? formatDurationReadable(mins) : null;
}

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
    isReadOnly,
    canReschedule,
    canCancel: canCancelProp,
    canManageStatus,
    canSendReminder,
    canCheckIn,
    canCreateDuplicate,
    canStartVisit,
    currentUserId,
    isDoctor,
    onReschedule,
    onDuplicate,
    onStatusChanged,
    onCheckedIn,
    onClose,
}) => {
    const pageProps = usePage<SharedInertiaProps>().props;
    const effectiveAccess = pageProps.effectiveAccess;

    const previousFocusRef = useRef<HTMLElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);

    // Tab State
    const [activeTab, setActiveTab] = useState<'details' | 'billing'>('details');

    // Billing Lazy State
    const [billingLoading, setBillingLoading] = useState(false);
    const [billingError, setBillingError] = useState<string | null>(null);
    const [billingData, setBillingData] = useState<BillingSummaryResponse | null>(null);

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

    const showCancelModalRef = useRef(showCancelModal);
    const showNoShowModalRef = useRef(showNoShowModal);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        showCancelModalRef.current = showCancelModal;
    }, [showCancelModal]);

    useEffect(() => {
        showNoShowModalRef.current = showNoShowModal;
    }, [showNoShowModal]);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => {
        setActiveTab('details');
        setBillingData(null);
        setBillingError(null);
    }, [appointment?.id]);

    useEffect(() => {
        if (!isOpen) {
            setActionError(null);
            setActionSuccess(null);
            setShowCancelModal(false);
            setShowNoShowModal(false);
            setBillingData(null);
            setBillingError(null);
            setActiveTab('details');
            return;
        }

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        const focusTimer = window.setTimeout(() => {
            closeBtnRef.current?.focus();
        }, 10);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                if (showCancelModalRef.current) {
                    e.preventDefault();
                    setShowCancelModal(false);
                    return;
                }
                if (showNoShowModalRef.current) {
                    e.preventDefault();
                    setShowNoShowModal(false);
                    return;
                }
                e.preventDefault();
                onCloseRef.current();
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
    }, [isOpen]);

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

    // Lazy-load Billing Summary when user opens the Billing & Payments tab
    useEffect(() => {
        if (!isOpen || !appointment || activeTab !== 'billing' || billingData !== null) {
            return;
        }

        let isMounted = true;
        setBillingLoading(true);
        setBillingError(null);

        fetch(`/app/appointments/${appointment.id}/billing-summary`, {
            headers: {
                Accept: 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
            },
        })
            .then(async (res) => {
                const parsed = await safeJson<BillingSummaryResponse & { message?: string }>(res);
                if (!parsed.ok) {
                    throw new Error(parsed.data?.message || parsed.errorMessage || 'Unable to load billing summary.');
                }
                if (!parsed.data) {
                    throw new Error('Unable to load billing summary.');
                }
                return parsed.data;
            })
            .then((json) => {
                if (!isMounted) return;
                setBillingLoading(false);
                setBillingData(json);
            })
            .catch((err: unknown) => {
                if (!isMounted) return;
                setBillingLoading(false);
                setBillingError(extractAxiosError(err, 'Unable to load billing summary.'));
            });

        return () => {
            isMounted = false;
        };
    }, [isOpen, appointment, activeTab, billingData]);

    if (!isOpen || !appointment) {
        return null;
    }

    const effectiveReadOnly = isReadOnly ?? Boolean(effectiveAccess?.is_read_only ?? pageProps.navigation?.is_read_only ?? false);
    const effectiveCanReschedule =
        !effectiveReadOnly &&
        (canReschedule ?? (effectiveAccess?.actions?.canRescheduleAppointment ?? effectiveAccess?.actions?.appointments_reschedule ?? true));
    const effectiveCanCancel =
        !effectiveReadOnly &&
        (canCancelProp ?? (effectiveAccess?.actions?.canCancelAppointment ?? effectiveAccess?.actions?.appointments_cancel ?? true));
    const effectiveCanManageStatus =
        !effectiveReadOnly &&
        (canManageStatus ?? (effectiveAccess?.actions?.appointments_manage_status ?? true));
    const effectiveCanSendReminder =
        !effectiveReadOnly &&
        (canSendReminder ??
            (effectiveAccess?.actions?.canSendFollowUp ??
                effectiveAccess?.actions?.followup_send ??
                effectiveAccess?.actions?.canSendTransactionalEmail ??
                effectiveAccess?.actions?.appointments_manage_status ??
                false));
    const effectiveCanCheckIn =
        !effectiveReadOnly &&
        (canCheckIn ?? (effectiveAccess?.actions?.canCheckIn ?? effectiveAccess?.actions?.queue_manage ?? false));
    const effectiveIsDoctor =
        isDoctor ?? ((effectiveAccess?.role ?? pageProps.tenant?.role ?? pageProps.auth?.user?.role) === 'doctor');
    const resolvedUserId = currentUserId ?? pageProps.auth?.user?.id;
    const isAssignedDoctor = resolvedUserId ? Number(appointment.dentist_user_id) === Number(resolvedUserId) : true;
    const effectiveCanStartVisit =
        !effectiveReadOnly &&
        (canStartVisit ?? (effectiveIsDoctor && Boolean(effectiveAccess?.is_verified_dentist ?? false)));
    const effectiveCanDuplicate =
        !effectiveReadOnly &&
        (canCreateDuplicate ?? Boolean(effectiveAccess?.actions?.appointments_create ?? canReschedule ?? true));

    const styling = getStatusColorClasses(appointment.status);
    const scheduleDate =
        appointment.appointment_day ||
        (appointment.scheduled_start_at ? appointment.scheduled_start_at.substring(0, 10) : '');

    const currentStatus = (appointment.status || '').toLowerCase();
    const isTerminalStatus = ['cancelled', 'no_show', 'completed'].includes(currentStatus);

    const isEligibleForReschedule =
        effectiveCanReschedule &&
        !NON_RESCHEDULABLE_STATUSES.includes(currentStatus);

    const canConfirm = effectiveCanManageStatus && currentStatus === 'pending_confirmation';
    const canCancel = effectiveCanCancel && !isTerminalStatus;
    const canMarkNoShow =
        effectiveCanManageStatus &&
        ['confirmed', 'pending_confirmation'].includes(currentStatus) &&
        isPastAppointment;
    const canRemind = effectiveCanSendReminder && !isTerminalStatus;
    const canQueueCheckIn =
        effectiveCanCheckIn && ['confirmed', 'pending_confirmation', 'needs_reschedule'].includes(currentStatus);
    const canOpenStartVisit =
        effectiveCanStartVisit && isAssignedDoctor && !isTerminalStatus;

    const formatPhp = (amount: number): string =>
        `₱${Number(amount || 0).toLocaleString('en-PH', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        })}`;

    const patientInitials = (appointment.patient_name || 'P')
        .split(/[\s,]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join('');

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

            const parsed = await safeJson<{ message?: string; appointment?: CalendarEventProps }>(res);
            if (!parsed.ok) {
                if (parsed.status === 409) {
                    throw new Error('Appointment was modified by another staff member. Please refresh.');
                }
                throw new Error(parsed.data?.message || parsed.errorMessage || 'Failed to confirm appointment.');
            }

            setActionSuccess('Appointment confirmed successfully.');
            if (onStatusChanged && parsed.data?.appointment) {
                onStatusChanged(parsed.data.appointment);
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'An unexpected error occurred.'));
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

            const parsed = await safeJson<{ message?: string; appointment?: CalendarEventProps }>(res);
            if (!parsed.ok) {
                if (parsed.status === 409) {
                    throw new Error('Appointment was modified by another staff member. Please refresh.');
                }
                throw new Error(parsed.data?.message || parsed.errorMessage || 'Failed to cancel appointment.');
            }

            setShowCancelModal(false);
            setActionSuccess('Appointment cancelled successfully.');
            if (onStatusChanged && parsed.data?.appointment) {
                onStatusChanged(parsed.data.appointment);
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'An unexpected error occurred.'));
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

            const parsed = await safeJson<{ message?: string; appointment?: CalendarEventProps }>(res);
            if (!parsed.ok) {
                if (parsed.status === 409) {
                    throw new Error('Appointment was modified by another staff member. Please refresh.');
                }
                throw new Error(parsed.data?.message || parsed.errorMessage || 'Failed to mark appointment as no-show.');
            }

            setShowNoShowModal(false);
            setActionSuccess('Appointment marked as no-show.');
            if (onStatusChanged && parsed.data?.appointment) {
                onStatusChanged(parsed.data.appointment);
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'An unexpected error occurred.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleSendReminder = async () => {
        if (isSubmitting || !canRemind) return;
        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch(`/app/appointments/${appointment.id}/remind`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            const parsed = await safeJson<{ message?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.data?.message || parsed.errorMessage || 'Unable to queue appointment reminder email.');
            }

            setActionSuccess(parsed.data?.message || 'Appointment reminder email queued successfully.');
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Failed to send appointment reminder.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleCheckIn = async () => {
        if (isSubmitting || !canQueueCheckIn) return;
        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        const idempotencyKey =
            typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID()
                : `chk-${appointment.id}-${Date.now()}`;

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch('/app/queue/tickets', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    patient_id: appointment.patient_id,
                    dentist_user_id: appointment.dentist_user_id,
                    appointment_id: appointment.id,
                    is_walk_in: false,
                    queue_type: appointment.scheduling_type === 'open_time' ? 'open_time' : 'fixed_one_hour',
                    idempotency_key: idempotencyKey,
                }),
            });

            const parsed = await safeJson<Record<string, unknown> & { error?: string; message?: string; queue_code?: string }>(res);
            const data = parsed.data ?? {};
            if (!parsed.ok) {
                throw new Error(data.error || data.message || parsed.errorMessage || 'Failed to check patient into queue.');
            }

            setActionSuccess(
                data.queue_code
                    ? `Checked in to live queue (Ticket ${data.queue_code}).`
                    : data.message || 'Patient checked in to live queue.'
            );

            if (onStatusChanged) {
                onStatusChanged({
                    ...appointment,
                    status: 'checked_in',
                    revision: (appointment.revision ?? 1) + 1,
                });
            }
            onCheckedIn?.(data);
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Unable to check in patient.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleStartVisit = async () => {
        if (isSubmitting || !canOpenStartVisit) return;
        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch(`/app/appointments/${appointment.id}/start-visit`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            const parsed = await safeJson<{ message?: string; appointment?: CalendarEventProps; redirect_url?: string }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.data?.message || parsed.errorMessage || 'Failed to start clinical encounter.');
            }

            if (onStatusChanged && parsed.data?.appointment) {
                onStatusChanged(parsed.data.appointment);
            }

            if (typeof parsed.data?.redirect_url === 'string' && parsed.data.redirect_url) {
                router.visit(parsed.data.redirect_url);
                return;
            }
            setActionSuccess('Clinical encounter started.');
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Unable to start clinical encounter.'));
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleReviewRescheduleRequest = async (decision: 'approve' | 'reject') => {
        const reqId = appointment.pending_reschedule_request?.id;
        if (!reqId || isSubmitting) return;

        setIsSubmitting(true);
        setActionError(null);
        setActionSuccess(null);

        try {
            const csrfToken = getCsrfToken();
            const res = await fetch(`/app/appointments/reschedule-requests/${reqId}/${decision}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': csrfToken,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({}),
            });

            const parsed = await safeJson<{ message?: string; appointment?: CalendarEventProps }>(res);
            if (!parsed.ok) {
                throw new Error(parsed.data?.message || parsed.errorMessage || `Unable to ${decision} reschedule request.`);
            }

            setActionSuccess(
                parsed.data?.message ??
                    (decision === 'approve'
                        ? 'Patient reschedule request approved and appointment updated.'
                        : 'Reschedule request declined. Original appointment schedule preserved.')
            );

            if (onStatusChanged && parsed.data?.appointment) {
                onStatusChanged(parsed.data.appointment);
            }
        } catch (err: unknown) {
            setActionError(extractAxiosError(err, 'Unable to process reschedule request.'));
        } finally {
            setIsSubmitting(false);
        }
    };


    const hasSecondaryActions =
        Boolean(appointment.patient_id) ||
        isEligibleForReschedule ||
        canRemind ||
        (effectiveCanDuplicate && Boolean(onDuplicate));
    const hasExceptionalActions = canMarkNoShow || canCancel;

    return (
        <div
            data-testid="appointmentQuickViewModal"
            className="fixed inset-0 z-[1100] flex items-end justify-center sm:items-stretch sm:justify-end bg-slate-900/50 backdrop-blur-[2px] transition-opacity"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickViewTitle"
            onClick={onClose}
        >
            {/* Enterprise Right Drawer (Desktop >=640px: max-w-[496px]) & Native Bottom Sheet (Mobile <640px: 92dvh) */}
            <div
                className="relative flex w-full max-w-full flex-col overflow-hidden bg-white shadow-[-10px_0_40px_rgba(15,23,42,0.18)] max-h-[92dvh] rounded-t-3xl border-t border-slate-200 sm:rounded-none sm:border-t-0 sm:border-l sm:h-dvh sm:max-h-none sm:w-[460px] md:w-[496px]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Unified Clean White Header (Matches Create Appointment Modal, zero subpixel seam line) */}
                <div className="shrink-0 border-b border-slate-100 bg-white px-4 pt-2.5 pb-3 sm:px-5 sm:py-4 rounded-t-3xl sm:rounded-none">
                    <div className="mb-2.5 flex justify-center sm:hidden">
                        <div className="h-1 w-10 rounded-full bg-slate-300/80" aria-hidden="true" />
                    </div>
                    <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                            <div className="flex items-center gap-2">
                                <h3 id="quickViewTitle" className="truncate text-sm font-bold text-slate-900 sm:text-base">
                                    Appointment Details
                                </h3>
                                {effectiveReadOnly && (
                                    <span
                                        data-testid="quickViewReadOnlyBadge"
                                        className="inline-flex items-center rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800"
                                    >
                                        Read-Only
                                    </span>
                                )}
                            </div>
                            <p className="mt-0.5 truncate text-xs font-semibold text-teal-700">
                                Active Branch: {branchName}
                            </p>
                        </div>
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 hover:text-slate-800"
                            aria-label="Close appointment details"
                        >
                            <i className="bi bi-x-lg text-xs" aria-hidden="true" />
                        </button>
                    </div>
                </div>

                {/* Scrollable Body */}
                <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 py-3.5 sm:px-5 sm:py-4">
                    {/* Feedback Alerts */}
                    {actionError && (
                        <div
                            data-testid="quickViewErrorAlert"
                            className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800"
                            role="alert"
                        >
                            <i className="bi bi-exclamation-triangle-fill text-rose-500 shrink-0" aria-hidden="true" />
                            <span className="flex-1">{actionError}</span>
                            <button
                                type="button"
                                onClick={() => setActionError(null)}
                                aria-label="Dismiss error"
                                className="text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                                <i className="bi bi-x" aria-hidden="true" />
                            </button>
                        </div>
                    )}
                    {actionSuccess && (
                        <div
                            data-testid="quickViewSuccessAlert"
                            className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800"
                            role="alert"
                        >
                            <i className="bi bi-check-circle-fill text-emerald-500 shrink-0" aria-hidden="true" />
                            <span className="flex-1">{actionSuccess}</span>
                        </div>
                    )}

                    {/* Patient Summary Header Card */}
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-xs font-bold text-slate-800 shadow-2xs">
                                {patientInitials || 'PT'}
                            </div>
                            <div className="min-w-0">
                                <div className="truncate text-sm sm:text-base font-bold text-slate-900">
                                    {appointment.patient_name}
                                </div>
                                {appointment.patient_chart_number && (
                                    <div className="text-[11px] sm:text-xs font-medium text-slate-500 font-mono">
                                        #{appointment.patient_chart_number}
                                    </div>
                                )}
                            </div>
                        </div>
                        <span
                            data-testid="quickViewStatusBadge"
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-current/25 px-2.5 py-1 text-[11px] font-bold ${styling.bg} ${styling.text}`}
                        >
                            <span className={`h-1.5 w-1.5 rounded-full ${styling.dot}`} aria-hidden="true" />
                            {styling.label}
                        </span>
                    </div>

                    {/* Segmented View Switcher */}
                    <div
                        role="tablist"
                        aria-label="Appointment view tabs"
                        className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'details'}
                            data-testid="quickViewTabDetails"
                            onClick={() => setActiveTab('details')}
                            className={[
                                'flex flex-1 min-h-[36px] sm:min-h-[32px] items-center justify-center rounded-lg px-3 py-1 text-xs font-bold transition cursor-pointer',
                                activeTab === 'details'
                                    ? 'bg-white text-slate-900 shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                        >
                            Details
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'billing'}
                            data-testid="quickViewTabBilling"
                            onClick={() => setActiveTab('billing')}
                            className={[
                                'flex flex-1 min-h-[36px] sm:min-h-[32px] items-center justify-center rounded-lg px-3 py-1 text-xs font-bold transition cursor-pointer',
                                activeTab === 'billing'
                                    ? 'bg-white text-slate-900 shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                        >
                            Billing &amp; Payments
                        </button>
                    </div>

                    {activeTab === 'details' ? (
                        <div className="space-y-3">
                            {appointment.pending_reschedule_request && (
                                <div
                                    data-testid="pendingRescheduleApprovalCard"
                                    className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 space-y-2.5"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div>
                                            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                                                Patient Reschedule Request (Pending Approval)
                                            </div>
                                            <div className="mt-1 text-xs font-semibold text-slate-900">
                                                Requested New Date:{' '}
                                                {appointment.pending_reschedule_request.requested_date_label ||
                                                    appointment.pending_reschedule_request.requested_day}
                                            </div>
                                            {appointment.pending_reschedule_request.patient_reason && (
                                                <div className="mt-0.5 text-[11px] text-slate-600">
                                                    Reason: {appointment.pending_reschedule_request.patient_reason}
                                                </div>
                                            )}
                                            <div className="mt-0.5 text-[11px] text-slate-500">
                                                Original appointment time, duration, dentist, and procedure stay preserved unless approved.
                                            </div>
                                        </div>
                                    </div>
                                    {effectiveCanReschedule && effectiveCanManageStatus && !effectiveReadOnly && (
                                        <div className="flex flex-wrap gap-2 pt-1">
                                            <button
                                                type="button"
                                                data-testid="btnQuickViewApproveReschedule"
                                                disabled={isSubmitting}
                                                onClick={() => void handleReviewRescheduleRequest('approve')}
                                                className="inline-flex min-h-[36px] cursor-pointer items-center justify-center rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50"
                                            >
                                                Approve Reschedule
                                            </button>
                                            <button
                                                type="button"
                                                data-testid="btnQuickViewDeclineReschedule"
                                                disabled={isSubmitting}
                                                onClick={() => void handleReviewRescheduleRequest('reject')}
                                                className="inline-flex min-h-[36px] cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50"
                                            >
                                                Decline Request
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Highlighted Schedule Card */}
                            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                                        Schedule
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                        {formatDurationBadge(appointment) && (
                                            <span
                                                data-testid="quickViewDurationBadge"
                                                className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-800"
                                            >
                                                {formatDurationBadge(appointment)}
                                            </span>
                                        )}
                                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                                            {appointment.scheduling_type === 'open_time' ? 'Open Time' : 'Timed Slot'}
                                        </span>
                                    </div>
                                </div>
                                <div className="mt-2.5 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5">
                                    <div className="text-sm sm:text-base font-bold text-slate-900">
                                        {formatAppointmentTimeRange(appointment)}
                                    </div>
                                    {scheduleDate && (
                                        <div className="text-xs font-semibold text-slate-500">
                                            {scheduleDate}
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Compact Two-Column Practitioner & Branch Cards */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="rounded-xl border border-slate-200 bg-white p-3">
                                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                                        Practitioner
                                    </div>
                                    <div className="mt-1 text-xs sm:text-[13px] font-bold text-slate-900 truncate">
                                        {appointment.dentist_name || 'Assigned Dentist'}
                                    </div>
                                    {appointment.attending_doctor_name && (
                                        <div className="mt-0.5 text-[11px] font-medium text-slate-600 truncate">
                                            Attending: {appointment.attending_doctor_name}
                                        </div>
                                    )}
                                    {appointment.dentist_specialization && (
                                        <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                                            {appointment.dentist_specialization}
                                        </div>
                                    )}
                                </div>

                                <div className="rounded-xl border border-slate-200 bg-white p-3">
                                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                                        Branch
                                    </div>
                                    <div className="mt-1 text-xs sm:text-[13px] font-bold text-slate-900 truncate">
                                        {branchName}
                                    </div>
                                </div>
                            </div>

                            {/* Conditional Purpose & Notes (Hidden cleanly when empty) */}
                            {(appointment.purpose || appointment.notes) && (
                                <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
                                    {appointment.purpose && (
                                        <div>
                                            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                                                Purpose of Visit
                                            </div>
                                            <div className="mt-1 text-xs sm:text-sm font-semibold text-slate-900">
                                                {appointment.purpose}
                                            </div>
                                        </div>
                                    )}
                                    {appointment.notes && (
                                        <div className={appointment.purpose ? 'pt-2.5 border-t border-slate-100' : ''}>
                                            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                                                Clinical Notes
                                            </div>
                                            <p className="mt-1 rounded-lg bg-slate-50 border border-slate-100 px-2.5 py-2 text-xs leading-relaxed text-slate-700 whitespace-pre-line">
                                                {appointment.notes}
                                            </p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Grouped Secondary & Destructive Controls (Clean neutral buttons, zero noisy icons) */}
                            {(hasSecondaryActions || hasExceptionalActions) && (
                                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                                    {hasSecondaryActions && (
                                        <div>
                                            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                                                Appointment Tools
                                            </div>
                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    type="button"
                                                    data-testid="btnQuickViewReschedule"
                                                    disabled={!isEligibleForReschedule || isSubmitting}
                                                    onClick={() => {
                                                        if (isSubmitting) return;
                                                        if (isEligibleForReschedule && onReschedule) {
                                                            onReschedule(appointment);
                                                        }
                                                    }}
                                                    title={
                                                        isEligibleForReschedule
                                                            ? 'Open reschedule drawer for this appointment'
                                                            : effectiveReadOnly
                                                            ? 'Disabled in Read-Only mode'
                                                            : `Cannot reschedule ${styling.label.toLowerCase()} appointments`
                                                    }
                                                    className={[
                                                        'inline-flex min-h-[42px] sm:min-h-[34px] items-center justify-center rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition',
                                                        isEligibleForReschedule && !isSubmitting
                                                            ? 'cursor-pointer border-slate-300 bg-white text-slate-800 shadow-2xs hover:bg-slate-100'
                                                            : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                                                    ].join(' ')}
                                                >
                                                    Reschedule
                                                </button>

                                                {canRemind && (
                                                    <button
                                                        type="button"
                                                        data-testid="btnQuickViewSendReminder"
                                                        disabled={isSubmitting}
                                                        onClick={handleSendReminder}
                                                        className="inline-flex min-h-[42px] sm:min-h-[34px] cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-100 disabled:opacity-50"
                                                    >
                                                        Send Reminder
                                                    </button>
                                                )}

                                                {appointment.patient_id ? (
                                                    <Link
                                                        href={`/app/patients?patient_id=${appointment.patient_id}`}
                                                        className="inline-flex min-h-[42px] sm:min-h-[34px] items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-100 truncate"
                                                    >
                                                        View Patient Record
                                                    </Link>
                                                ) : null}

                                                {effectiveCanDuplicate && onDuplicate && (
                                                    <button
                                                        type="button"
                                                        data-testid="btnQuickViewDuplicate"
                                                        onClick={() => onDuplicate(appointment)}
                                                        title="Duplicate Appointment"
                                                        className="inline-flex min-h-[42px] sm:min-h-[34px] cursor-pointer items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-100"
                                                    >
                                                        Duplicate
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {hasExceptionalActions && (
                                        <div className={hasSecondaryActions ? 'pt-2.5 border-t border-slate-200/70' : ''}>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {canMarkNoShow && (
                                                    <button
                                                        type="button"
                                                        data-testid="btnQuickViewNoShow"
                                                        disabled={isSubmitting}
                                                        onClick={() => {
                                                            if (isSubmitting) return;
                                                            setShowNoShowModal(true);
                                                        }}
                                                        className="flex-1 min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 shadow-2xs transition hover:bg-amber-50 disabled:opacity-50 cursor-pointer"
                                                    >
                                                        No-Show
                                                    </button>
                                                )}
                                                {canCancel && (
                                                    <button
                                                        type="button"
                                                        data-testid="btnQuickViewCancel"
                                                        disabled={isSubmitting}
                                                        onClick={() => {
                                                            if (isSubmitting) return;
                                                            setShowCancelModal(true);
                                                        }}
                                                        className="flex-1 min-h-[40px] sm:min-h-[34px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs transition hover:border-rose-300 hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                                                    >
                                                        Cancel Appointment
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ) : (
                        /* Billing & Payments Tab Panel */
                        <div data-testid="quickViewBillingPanel" className="space-y-3">
                            {billingLoading && (
                                <LoadingSkeletonCard count={2} label="Loading appointment billing ledger..." />
                            )}

                            {billingError && (
                                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-800">
                                    {billingError}
                                </div>
                            )}

                            {!billingLoading && !billingError && billingData && !billingData.can_view_billing && (
                                <div
                                    data-testid="quickViewBillingRestricted"
                                    className="rounded-xl border border-amber-200 bg-amber-50/90 p-4 text-xs text-amber-950"
                                >
                                    <div className="flex items-center gap-2 font-bold">
                                        <i className="bi bi-shield-lock text-amber-700" aria-hidden="true" />
                                        <span>Billing Summary Unavailable on Current Plan / Role</span>
                                    </div>
                                    <p className="mt-1.5 leading-relaxed text-amber-900">
                                        {billingData.message || 'Upgrade to Pro or contact clinic administration to access appointment billing ledgers.'}
                                    </p>
                                </div>
                            )}

                            {!billingLoading && !billingError && billingData && billingData.can_view_billing && (
                                <>
                                    <div className="grid grid-cols-2 gap-2.5">
                                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Visit Charges
                                            </div>
                                            <div className="mt-1 text-base font-bold text-slate-900 font-mono">
                                                {formatPhp(billingData.summary?.treatment_total ?? 0)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Amount Paid
                                            </div>
                                            <div className="mt-1 text-base font-bold text-emerald-700 font-mono">
                                                {formatPhp(billingData.summary?.paid_amount ?? 0)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Visit Balance Due
                                            </div>
                                            <div className="mt-1 text-base font-bold text-rose-700 font-mono">
                                                {formatPhp(billingData.summary?.balance_due ?? 0)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Patient Total Balance
                                            </div>
                                            <div className="mt-1 text-base font-bold text-[#122a50] font-mono">
                                                {formatPhp(billingData.patient_running_balance ?? 0)}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="rounded-xl border border-slate-200 bg-white">
                                        <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                                            <span className="text-xs font-bold uppercase tracking-wide text-slate-600">
                                                Linked Invoices
                                            </span>
                                            <Link
                                                href={`/app/patients?patient_id=${appointment.patient_id}&tab=billing`}
                                                className="text-xs font-semibold text-[#122a50] hover:underline"
                                            >
                                                Open Patient Ledger
                                            </Link>
                                        </div>
                                        {billingData.invoices && billingData.invoices.length > 0 ? (
                                            <div className="divide-y divide-slate-100">
                                                {billingData.invoices.map((inv) => (
                                                    <div
                                                        key={inv.id}
                                                        className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                                                    >
                                                        <div>
                                                            <Link
                                                                href={`/app/billing/invoices/${inv.id}`}
                                                                className="font-bold text-[#122a50] hover:underline"
                                                            >
                                                                {inv.invoice_number}
                                                            </Link>
                                                            <div className="text-[11px] text-slate-500">
                                                                {inv.issued_at || 'Pending'} • {inv.payment_status.toUpperCase()}
                                                            </div>
                                                        </div>
                                                        <div className="text-right font-mono">
                                                            <div className="font-bold text-slate-900">
                                                                {formatPhp(inv.total_amount)}
                                                            </div>
                                                            <div className="text-[11px] text-slate-500">
                                                                Bal: {formatPhp(inv.balance_due)}
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="p-4 text-center text-xs text-slate-500">
                                                No formal invoices issued for this appointment yet.
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                        </div>
                    )}
                </div>

                {/* Focused Sticky Primary Action Dock */}
                <div className="sticky bottom-0 z-10 flex shrink-0 items-center justify-between gap-2.5 border-t border-slate-200 bg-white/95 backdrop-blur-xs px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:px-5 sm:py-3">
                    <button
                        type="button"
                        onClick={onClose}
                        className="min-h-[44px] sm:min-h-[36px] cursor-pointer rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                    >
                        Close
                    </button>

                    <div className="flex flex-1 items-center justify-end gap-2">
                        {canConfirm && (
                            <button
                                type="button"
                                data-testid="btnQuickViewConfirm"
                                disabled={isSubmitting}
                                onClick={handleConfirm}
                                className="flex-1 sm:flex-none inline-flex min-h-[44px] sm:min-h-[36px] cursor-pointer items-center justify-center rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-teal-700 disabled:opacity-50"
                            >
                                {isSubmitting ? 'Confirming...' : 'Confirm'}
                            </button>
                        )}

                        {canQueueCheckIn && (
                            <button
                                type="button"
                                data-testid="btnQuickViewCheckIn"
                                disabled={isSubmitting}
                                onClick={handleCheckIn}
                                className="flex-1 sm:flex-none inline-flex min-h-[44px] sm:min-h-[36px] cursor-pointer items-center justify-center rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#0e2238] disabled:opacity-50"
                            >
                                {isSubmitting ? 'Checking In...' : 'Check In'}
                            </button>
                        )}

                        {canOpenStartVisit && (
                            <button
                                type="button"
                                data-testid="btnQuickViewStartVisit"
                                disabled={isSubmitting}
                                onClick={handleStartVisit}
                                className="flex-1 sm:flex-none inline-flex min-h-[44px] sm:min-h-[36px] cursor-pointer items-center justify-center rounded-xl bg-[#122a50] px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-[#0e2238] disabled:opacity-50"
                            >
                                {isSubmitting ? 'Opening...' : 'Start Visit'}
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Cancel Appointment Confirmation Modal */}
            {showCancelModal && (
                <div
                    data-testid="cancelAppointmentModal"
                    className="fixed inset-0 z-[1120] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="cancelModalTitle"
                    onClick={(e) => {
                        e.stopPropagation();
                        if (!isSubmitting) setShowCancelModal(false);
                    }}
                >
                    <div
                        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                                    <i className="bi bi-exclamation-octagon text-lg" aria-hidden="true" />
                                </span>
                                <div>
                                    <h3 id="cancelModalTitle" className="text-base font-bold text-slate-900">
                                        Cancel Appointment
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        {appointment.patient_name} — {formatAppointmentTimeRange(appointment)} ({scheduleDate})
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowCancelModal(false)}
                                disabled={isSubmitting}
                                aria-label="Close"
                                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                            >
                                <i className="bi bi-x-lg text-xs" aria-hidden="true" />
                            </button>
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
                    className="fixed inset-0 z-[1120] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="noShowModalTitle"
                    onClick={(e) => {
                        e.stopPropagation();
                        if (!isSubmitting) setShowNoShowModal(false);
                    }}
                >
                    <div
                        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                                    <i className="bi bi-person-x text-lg" aria-hidden="true" />
                                </span>
                                <div>
                                    <h3 id="noShowModalTitle" className="text-base font-bold text-slate-900">
                                        Mark as No-Show
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        {appointment.patient_name} — {formatAppointmentTimeRange(appointment)} ({scheduleDate})
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowNoShowModal(false)}
                                disabled={isSubmitting}
                                aria-label="Close"
                                className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                            >
                                <i className="bi bi-x-lg text-xs" aria-hidden="true" />
                            </button>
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
