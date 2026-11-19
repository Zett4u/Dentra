import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, router, usePage } from '@inertiajs/react';
import { CalendarEventProps, getStatusColorClasses } from './AppointmentEvent';
import type { SharedInertiaProps } from '@/types/inertia';
import { getCsrfToken } from '@/lib/csrf';
import { extractAxiosError, safeJson } from '@/lib/httpErrors';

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

    // Tab & More Menu State
    const [activeTab, setActiveTab] = useState<'details' | 'billing'>('details');
    const [showMoreMenu, setShowMoreMenu] = useState(false);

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
        setShowMoreMenu(false);
    }, [appointment?.id]);

    useEffect(() => {
        if (!isOpen) {
            setActionError(null);
            setActionSuccess(null);
            setShowCancelModal(false);
            setShowNoShowModal(false);
            setShowMoreMenu(false);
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
        appointment.scheduling_type !== 'open_time' &&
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

    const handleCopyLink = async () => {
        setShowMoreMenu(false);
        if (typeof window === 'undefined') return;
        const url = `${window.location.origin}/app/calendar?appointment_id=${appointment.id}${scheduleDate ? `&date=${encodeURIComponent(scheduleDate)}` : ''}`;
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(url);
                setActionSuccess('Appointment deep link copied to clipboard.');
            } else {
                setActionSuccess(`Appointment URL: ${url}`);
            }
        } catch {
            setActionSuccess(`Appointment URL: ${url}`);
        }
    };

    return (
        <div
            data-testid="appointmentQuickViewModal"
            className="fixed inset-0 z-[1100] flex items-end justify-center sm:items-stretch sm:justify-end bg-slate-900/50 backdrop-blur-[2px] transition-opacity"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickViewTitle"
            onClick={onClose}
        >
            {/* Right-Hand Slide-Over Details Drawer (Mobile: max-h-[90dvh] Bottom Sheet, Desktop: 480-540px slide-over) */}
            <div
                className="relative flex w-full max-w-full flex-col overflow-hidden bg-white shadow-[-10px_0_40px_rgba(15,23,42,0.18)] max-h-[90dvh] rounded-t-3xl border-t border-slate-200 sm:rounded-none sm:border-t-0 sm:border-l sm:h-dvh sm:max-h-none sm:w-[480px] md:w-[540px]"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Mobile Drag Handle Indicator */}
                <div className="flex justify-center pt-2.5 pb-1 sm:hidden cursor-grab active:cursor-grabbing bg-[#0e2238] rounded-t-3xl">
                    <div className="h-1.5 w-12 rounded-full bg-slate-400/60" aria-hidden="true" />
                </div>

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
                                aria-label="Dismiss error"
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

                    {/* Tab Switcher: Visit Details vs Billing & Payments */}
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
                                'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition',
                                activeTab === 'details'
                                    ? 'bg-white text-[#122a50] shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                        >
                            <i className="bi bi-card-text text-[12px]" aria-hidden="true" />
                            <span>Details</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'billing'}
                            data-testid="quickViewTabBilling"
                            onClick={() => setActiveTab('billing')}
                            className={[
                                'flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition',
                                activeTab === 'billing'
                                    ? 'bg-white text-[#122a50] shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                        >
                            <i className="bi bi-receipt text-[12px]" aria-hidden="true" />
                            <span>Billing & Payments</span>
                        </button>
                    </div>

                    {activeTab === 'details' ? (
                        /* Schedule & Visit Metadata Grid */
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

                            {/* Purpose of Visit */}
                            {appointment.purpose && (
                                <div className="flex items-start gap-3 p-3.5 text-slate-700">
                                    <i className="bi bi-clipboard2-pulse mt-0.5 shrink-0 text-base text-[#2897b3]" aria-hidden="true" />
                                    <div className="min-w-0 flex-1">
                                        <div className="text-xs font-semibold uppercase text-slate-500">Purpose of Visit</div>
                                        <div className="mt-0.5 text-sm font-semibold text-slate-900">
                                            {appointment.purpose}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Dentist */}
                            <div className="flex items-start gap-3 p-3.5 text-slate-700">
                                <i className="bi bi-person-badge mt-0.5 shrink-0 text-base text-[#122a50]" aria-hidden="true" />
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold uppercase text-slate-500">Practitioner</div>
                                    <div className="mt-0.5 text-sm font-semibold text-slate-900">
                                        {appointment.dentist_name}
                                    </div>
                                    {appointment.dentist_specialization && (
                                        <div className="text-xs text-slate-500">
                                            {appointment.dentist_specialization}
                                        </div>
                                    )}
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
                    ) : (
                        /* Billing & Payments Tab Panel */
                        <div data-testid="quickViewBillingPanel" className="space-y-3">
                            {billingLoading && (
                                <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-center text-xs font-semibold text-slate-500">
                                    Loading appointment billing ledger...
                                </div>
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
                                            <div className="mt-1 text-base font-bold text-slate-900">
                                                {formatPhp(billingData.summary?.treatment_total ?? 0)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Amount Paid
                                            </div>
                                            <div className="mt-1 text-base font-bold text-emerald-700">
                                                {formatPhp(billingData.summary?.paid_amount ?? 0)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Visit Balance Due
                                            </div>
                                            <div className="mt-1 text-base font-bold text-rose-700">
                                                {formatPhp(billingData.summary?.balance_due ?? 0)}
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                                            <div className="text-[11px] font-semibold uppercase text-slate-500">
                                                Patient Total Balance
                                            </div>
                                            <div className="mt-1 text-base font-bold text-[#122a50]">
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
                                                        <div className="text-right">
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

                {/* Sticky Footer Actions (Safe-area aware with >= 44px touch targets on mobile) */}
                <div className="sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50/95 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3 sm:px-6">
                    <div className="flex items-center gap-2">
                        {appointment.patient_id ? (
                            <Link
                                href={`/app/patients?patient_id=${appointment.patient_id}`}
                                className="inline-flex min-h-[44px] sm:min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#122a50] transition hover:bg-slate-200/60"
                            >
                                <i className="bi bi-folder2-open" aria-hidden="true" />
                                <span>View Patient Record</span>
                            </Link>
                        ) : null}

                        {effectiveReadOnly && (
                            <span
                                data-testid="quickViewReadOnlyBadge"
                                className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800"
                            >
                                Read-Only
                            </span>
                        )}
                    </div>

                    <div className="ml-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
                        {/* Start Visit (Verified Assigned Doctor only, Active Subscription) */}
                        {canOpenStartVisit && (
                            <button
                                type="button"
                                data-testid="btnQuickViewStartVisit"
                                disabled={isSubmitting}
                                onClick={handleStartVisit}
                                className="inline-flex min-h-[44px] sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[#2897b3] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#1f7d95] disabled:opacity-50"
                            >
                                <i className="bi bi-play-circle-fill text-[12px]" aria-hidden="true" />
                                <span>{isSubmitting ? 'Opening...' : 'Start Visit'}</span>
                            </button>
                        )}

                        {/* Check In to Reception Queue */}
                        {canQueueCheckIn && (
                            <button
                                type="button"
                                data-testid="btnQuickViewCheckIn"
                                disabled={isSubmitting}
                                onClick={handleCheckIn}
                                className="inline-flex min-h-[44px] sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-indigo-700 disabled:opacity-50"
                            >
                                <i className="bi bi-person-check-fill text-[12px]" aria-hidden="true" />
                                <span>{isSubmitting ? 'Checking In...' : 'Check In'}</span>
                            </button>
                        )}

                        {/* Confirm Appointment Button (for pending_confirmation) */}
                        {canConfirm && (
                            <button
                                type="button"
                                data-testid="btnQuickViewConfirm"
                                disabled={isSubmitting}
                                onClick={handleConfirm}
                                className="inline-flex min-h-[44px] sm:min-h-8 items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-teal-700 disabled:opacity-50"
                            >
                                <i className="bi bi-check2-circle text-[12px]" aria-hidden="true" />
                                <span>{isSubmitting ? 'Confirming...' : 'Confirm'}</span>
                            </button>
                        )}

                        {/* Send Reminder Email */}
                        {canRemind && (
                            <button
                                type="button"
                                data-testid="btnQuickViewSendReminder"
                                disabled={isSubmitting}
                                onClick={handleSendReminder}
                                className="inline-flex min-h-[44px] sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-sky-800 shadow-2xs transition hover:border-sky-400 hover:bg-sky-50 disabled:opacity-50"
                            >
                                <i className="bi bi-envelope-paper text-[11px]" aria-hidden="true" />
                                <span>Send Reminder</span>
                            </button>
                        )}

                        {/* Cancel Appointment Button (for non-terminal appointments) */}
                        {canCancel && (
                            <button
                                type="button"
                                data-testid="btnQuickViewCancel"
                                disabled={isSubmitting}
                                onClick={() => {
                                    if (isSubmitting) return;
                                    setShowCancelModal(true);
                                }}
                                className="inline-flex min-h-[44px] sm:min-h-8 items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 shadow-2xs transition hover:border-rose-400 hover:bg-rose-50 disabled:opacity-50"
                            >
                                <i className="bi bi-x-circle text-[11px]" aria-hidden="true" />
                                <span>Cancel</span>
                            </button>
                        )}

                        {/* Mark No-Show Button (for past confirmed appointments) */}
                        {canMarkNoShow && (
                            <button
                                type="button"
                                data-testid="btnQuickViewNoShow"
                                disabled={isSubmitting}
                                onClick={() => {
                                    if (isSubmitting) return;
                                    setShowNoShowModal(true);
                                }}
                                className="inline-flex min-h-[44px] sm:min-h-8 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-800 shadow-2xs transition hover:border-amber-400 hover:bg-amber-50 disabled:opacity-50"
                            >
                                <i className="bi bi-person-x text-[11px]" aria-hidden="true" />
                                <span>No-Show</span>
                            </button>
                        )}

                        {/* Reschedule Button */}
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
                                    : appointment.scheduling_type === 'open_time'
                                    ? 'Open-time appointments cannot be rescheduled; cancel and rebook instead'
                                    : `Cannot reschedule ${styling.label.toLowerCase()} appointments`
                            }
                            className={[
                                'inline-flex min-h-[44px] sm:min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition',
                                isEligibleForReschedule && !isSubmitting
                                    ? 'cursor-pointer border-slate-300 bg-white text-[#122a50] shadow-2xs hover:border-[#122a50] hover:bg-slate-100'
                                    : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                            ].join(' ')}
                        >
                            <i className="bi bi-calendar-range text-[11px]" aria-hidden="true" />
                            <span>Reschedule</span>
                        </button>

                        {/* More Actions Dropdown (Copy Link & Duplicate) */}
                        <div className="relative">
                            <button
                                type="button"
                                data-testid="btnQuickViewMore"
                                onClick={() => setShowMoreMenu((prev) => !prev)}
                                className="inline-flex min-h-[44px] sm:min-h-8 cursor-pointer items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-100"
                                aria-expanded={showMoreMenu}
                                aria-label="More Options"
                            >
                                <i className="bi bi-three-dots-vertical text-[11px]" aria-hidden="true" />
                                <span>More Options</span>
                            </button>

                            {showMoreMenu && (
                                <div
                                    data-testid="quickViewMoreMenu"
                                    className="absolute right-0 bottom-12 sm:bottom-10 z-20 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
                                >
                                    <button
                                        type="button"
                                        data-testid="btnQuickViewCopyLink"
                                        onClick={handleCopyLink}
                                        className="flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] sm:min-h-8"
                                    >
                                        <i className="bi bi-link-45deg text-sm text-[#122a50]" aria-hidden="true" />
                                        <span>Copy Link</span>
                                    </button>
                                    {effectiveCanDuplicate && onDuplicate && (
                                        <button
                                            type="button"
                                            data-testid="btnQuickViewDuplicate"
                                            onClick={() => {
                                                setShowMoreMenu(false);
                                                onDuplicate(appointment);
                                            }}
                                            className="flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50 min-h-[44px] sm:min-h-8"
                                        >
                                            <i className="bi bi-copy text-xs text-[#c5a059]" aria-hidden="true" />
                                            <span>Duplicate</span>
                                        </button>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Close Button */}
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            className="min-h-[44px] sm:min-h-8 cursor-pointer rounded-lg bg-[#122a50] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#0e2238]"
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
                    className="fixed inset-0 z-[1120] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[2px]"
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
                                        {appointment.patient_name} — {appointment.time_label} ({scheduleDate})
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
                        setShowNoShowModal(false);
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
                                        {appointment.patient_name} — {appointment.time_label} ({scheduleDate})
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
