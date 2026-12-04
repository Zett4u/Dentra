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
import {
    formatAppointmentStatusLabel,
    formatAppointmentTimeRange,
    formatDoctorTitle,
    formatDurationShort,
    formatSchedulingTypeLabel,
    resolveAppointmentDurationMinutes,
} from '@/lib/appointmentDuration';

export interface AppointmentsTabProps {
    patient: PatientProfileRecord;
    isReadOnly?: boolean;
    onBookAppointment: () => void;
    onRefreshPatient?: () => void;
}

type AppointmentFilter = 'upcoming' | 'past' | 'cancelled' | 'all';

const getManilaTodayDateString = (): string => {
    try {
        return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    } catch {
        return new Date().toLocaleDateString('en-CA');
    }
};

const formatReadableDay = (dayStr: string): string => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dayStr || '').trim());
    if (!match) return dayStr || 'N/A';
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return d.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
    });
};

const formatSchedulingLabel = formatSchedulingTypeLabel;

const formatStatusLabel = formatAppointmentStatusLabel;

const resolveBadgeStatus = (status: string): 'active' | 'pending' | 'archived' => {
    if (['confirmed', 'completed', 'fulfilled', 'seated', 'checked_in'].includes(status)) {
        return 'active';
    }
    if (['scheduled', 'pending_confirmation', 'needs_reschedule'].includes(status)) {
        return 'pending';
    }
    return 'archived';
};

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
    const [expandedMobileActionsId, setExpandedMobileActionsId] = useState<number | null>(null);

    const appointments = patient.appointments || [];

    // Filter appointments
    const filteredAppointments = useMemo(() => {
        const todayStr = getManilaTodayDateString();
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
        dentist_user_id: appt.dentist_user_id || patient.assigned_doctor?.id || 0,
        dentist_name: appt.dentist_name,
        branch_id: appt.branch_id ?? undefined,
        branch_name: appt.branch_name,
        scheduling_type: appt.scheduling_type,
        duration_minutes: resolveAppointmentDurationMinutes(appt) ?? undefined,
        scheduled_start_at: appt.scheduled_start_at ?? undefined,
        scheduled_end_at: appt.scheduled_end_at ?? undefined,
        purpose: appt.purpose ?? undefined,
        notes: appt.notes ?? undefined,
        revision: appt.revision,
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
            header: 'Date & Type',
            kind: 'date',
            className: 'min-w-[148px]',
            render: (appt) => (
                <div>
                    <span className="font-bold text-slate-900 text-xs block whitespace-nowrap">
                        {formatReadableDay(appt.appointment_day)}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                        {formatSchedulingLabel(appt.scheduling_type)}
                    </span>
                </div>
            ),
        },
        {
            key: 'time',
            header: 'Time / Slot',
            kind: 'datetime',
            className: 'min-w-[138px]',
            render: (appt) => {
                const durShort = formatDurationShort(resolveAppointmentDurationMinutes(appt));
                return (
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="font-semibold text-slate-700 text-xs font-mono tabular-nums">
                            {formatAppointmentTimeRange(appt)}
                        </span>
                        {durShort && (
                            <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600">
                                {durShort}
                            </span>
                        )}
                    </div>
                );
            },
        },
        {
            key: 'doctor',
            header: 'Dentist / Clinician',
            kind: 'text',
            className: 'min-w-[155px]',
            render: (appt) => (
                <div className="flex items-center gap-1.5 min-w-0">
                    <i className="bi bi-person-fill text-slate-400 text-xs shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-slate-800 text-xs truncate max-w-[180px]" title={formatDoctorTitle(appt.dentist_name)}>
                        {formatDoctorTitle(appt.dentist_name)}
                    </span>
                </div>
            ),
        },
        {
            key: 'branch',
            header: 'Branch',
            kind: 'text',
            className: 'min-w-[135px]',
            render: (appt) => (
                <span className="text-xs text-slate-600 block truncate max-w-[180px]" title={appt.branch_name}>
                    {appt.branch_name}
                </span>
            ),
        },
        {
            key: 'status',
            header: 'Status',
            kind: 'status',
            className: 'min-w-[150px]',
            render: (appt) => (
                <StatusBadge status={resolveBadgeStatus(appt.status)}>
                    <span className="whitespace-nowrap">{formatStatusLabel(appt.status)}</span>
                </StatusBadge>
            ),
        },
        {
            key: 'actions',
            header: 'Actions',
            kind: 'actions',
            className: 'min-w-[175px]',
            render: (appt) => {
                const todayStr = getManilaTodayDateString();
                const isToday = appt.appointment_day === todayStr;
                const canCheckIn = isToday && ['confirmed', 'pending_confirmation', 'needs_reschedule'].includes(appt.status);
                const canConfirm = ['pending_confirmation', 'needs_reschedule'].includes(appt.status);
                const canReschedule = ['no_show', 'cancelled', 'needs_reschedule'].includes(appt.status) && appt.scheduling_type !== 'walk_in';
                const canCancel = ['pending_confirmation', 'confirmed', 'needs_reschedule'].includes(appt.status);

                return (
                    <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <button
                            type="button"
                            onClick={() => setSelectedQuickViewAppt(mapToCalendarEvent(appt))}
                            className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-[#122a50] text-xs transition cursor-pointer"
                            title="Quick View Details"
                            aria-label="Quick View Details"
                        >
                            <i className="bi bi-eye" aria-hidden="true" />
                        </button>

                        {!isReadOnly && (
                            <>
                                {canConfirm && (
                                    <button
                                        type="button"
                                        disabled={isActionLoading}
                                        onClick={() => handleConfirmAppointment(appt.id)}
                                        className="px-2.5 h-7.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold transition cursor-pointer"
                                    >
                                        Confirm
                                    </button>
                                )}

                                {canCheckIn && (
                                    <button
                                        type="button"
                                        disabled={isActionLoading}
                                        onClick={() => handleCheckInAppointment(appt.id)}
                                        className="px-2.5 h-7.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 text-[11px] font-bold shadow-2xs transition cursor-pointer"
                                    >
                                        Check In
                                    </button>
                                )}

                                {canReschedule && (
                                    <Link
                                        href={`/app/calendar?reschedule_id=${appt.id}`}
                                        data-testid={`patient-appt-reschedule-${appt.id}`}
                                        className="inline-flex items-center px-2.5 h-7.5 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 text-[11px] font-bold transition"
                                    >
                                        Reschedule
                                    </Link>
                                )}

                                {canCancel && (
                                    <button
                                        type="button"
                                        disabled={isActionLoading}
                                        onClick={() => setCancellingAppt(appt)}
                                        className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 text-rose-600 hover:bg-rose-100 hover:text-rose-700 text-xs transition cursor-pointer"
                                        title="Cancel Appointment"
                                        aria-label="Cancel Appointment"
                                    >
                                        <i className="bi bi-x-circle" aria-hidden="true" />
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
                            { id: 'all', label: 'All' },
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

                {/* Mobile view: responsive, compact appointment cards (360px - 767px) */}
                <div className="md:hidden divide-y divide-slate-100" data-testid="cw-appointments-mobile-records">
                    {filteredAppointments.length === 0 ? (
                        <div className="p-6 text-center text-slate-400 text-xs" data-testid="cw-appointments-empty-state">
                            <i className="bi bi-calendar2-x text-2xl text-slate-300 block mb-1" />
                            <p className="font-semibold text-slate-600 mb-0.5">No {activeFilter} appointments found</p>
                            <p className="text-[11px] text-slate-400">There are no {activeFilter} appointments recorded for this patient.</p>
                        </div>
                    ) : (
                        filteredAppointments.map((appt) => {
                            const todayStr = getManilaTodayDateString();
                            const isToday = appt.appointment_day === todayStr;
                            const canCheckIn = isToday && ['confirmed', 'pending_confirmation', 'needs_reschedule'].includes(appt.status);
                            const canConfirm = ['pending_confirmation', 'needs_reschedule'].includes(appt.status);
                            const canReschedule = ['no_show', 'cancelled', 'needs_reschedule'].includes(appt.status) && appt.scheduling_type !== 'walk_in';
                            const canCancel = ['pending_confirmation', 'confirmed', 'needs_reschedule'].includes(appt.status);
                            const hasSecondary = !isReadOnly && (canReschedule || canCancel || (canConfirm && canCheckIn));
                            const isMoreOpen = expandedMobileActionsId === appt.id;

                            return (
                                <div
                                    key={appt.id}
                                    className="p-3.5 space-y-2.5"
                                    data-testid={`cw-appointment-record-${appt.id}`}
                                >
                                    {/* Top Metadata: Date, Time, Status */}
                                    <div className="space-y-1.5">
                                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                                <i className="bi bi-calendar3 text-xs text-slate-400 shrink-0" aria-hidden="true" />
                                                <span className="font-bold text-xs text-slate-900 whitespace-nowrap">
                                                    {formatReadableDay(appt.appointment_day)}
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <StatusBadge status={resolveBadgeStatus(appt.status)}>
                                                    <span className="whitespace-nowrap">{formatStatusLabel(appt.status)}</span>
                                                </StatusBadge>
                                            </div>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                                <i className="bi bi-clock text-xs text-slate-400 shrink-0" aria-hidden="true" />
                                                <span className="text-xs font-semibold text-slate-700 font-mono tabular-nums">
                                                    {formatAppointmentTimeRange(appt)}
                                                </span>
                                                {formatDurationShort(resolveAppointmentDurationMinutes(appt)) && (
                                                    <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.2 text-[10px] font-semibold text-slate-600 whitespace-nowrap">
                                                        {formatDurationShort(resolveAppointmentDurationMinutes(appt))}
                                                    </span>
                                                )}
                                            </div>
                                            <span className="text-[10px] uppercase font-bold text-slate-400 whitespace-nowrap">
                                                {formatSchedulingLabel(appt.scheduling_type)}
                                            </span>
                                        </div>

                                        <div className="pt-0.5 space-y-0.5 text-xs text-slate-700">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <i className="bi bi-person-fill text-slate-400 text-xs shrink-0" aria-hidden="true" />
                                                <span className="font-semibold truncate">{formatDoctorTitle(appt.dentist_name)}</span>
                                            </div>
                                            {appt.branch_name && (
                                                <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-slate-500">
                                                    <i className="bi bi-geo-alt text-slate-400 text-[11px] shrink-0" aria-hidden="true" />
                                                    <span className="truncate">{appt.branch_name}</span>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {/* Mobile Actions Row: Primary + View + Accessible Secondary Actions */}
                                    <div className="pt-2 border-t border-slate-100 space-y-2">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <button
                                                type="button"
                                                onClick={() => setSelectedQuickViewAppt(mapToCalendarEvent(appt))}
                                                data-testid={`btn-view-appointment-mobile-${appt.id}`}
                                                className="inline-flex items-center justify-center min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                                            >
                                                View Details
                                            </button>

                                            <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                                {!isReadOnly && canCheckIn && (
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => handleCheckInAppointment(appt.id)}
                                                        data-testid={`btn-checkin-appointment-mobile-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                                    >
                                                        Check In
                                                    </button>
                                                )}

                                                {!isReadOnly && !canCheckIn && canConfirm && (
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => handleConfirmAppointment(appt.id)}
                                                        data-testid={`btn-confirm-appointment-mobile-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[36px] px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                                                    >
                                                        Confirm
                                                    </button>
                                                )}

                                                {!isReadOnly && !canCheckIn && !canConfirm && canReschedule && (
                                                    <Link
                                                        href={`/app/calendar?reschedule_id=${appt.id}`}
                                                        data-testid={`patient-appt-reschedule-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[36px] px-3.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 text-xs font-bold transition"
                                                    >
                                                        Reschedule
                                                    </Link>
                                                )}

                                                {hasSecondary && (
                                                    <button
                                                        type="button"
                                                        aria-expanded={isMoreOpen}
                                                        aria-label={`More actions for appointment ${appt.id}`}
                                                        onClick={() => setExpandedMobileActionsId(isMoreOpen ? null : appt.id)}
                                                        className="inline-flex items-center justify-center min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 text-xs font-semibold cursor-pointer"
                                                    >
                                                        <i className={`bi ${isMoreOpen ? 'bi-chevron-up' : 'bi-three-dots'}`} aria-hidden="true" />
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        {isMoreOpen && !isReadOnly && (
                                            <div className="flex flex-wrap items-center justify-end gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200/80">
                                                {canConfirm && canCheckIn && (
                                                    <button
                                                        type="button"
                                                        disabled={isActionLoading}
                                                        onClick={() => handleConfirmAppointment(appt.id)}
                                                        data-testid={`btn-confirm-appointment-mobile-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[34px] px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                                                    >
                                                        Confirm
                                                    </button>
                                                )}
                                                {canReschedule && (canCheckIn || canConfirm) && (
                                                    <Link
                                                        href={`/app/calendar?reschedule_id=${appt.id}`}
                                                        data-testid={`patient-appt-reschedule-secondary-${appt.id}`}
                                                        className="inline-flex items-center justify-center min-h-[34px] px-3 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold"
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
                                                        className="inline-flex items-center justify-center min-h-[34px] px-3 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
                                                    >
                                                        Cancel Appointment
                                                    </button>
                                                )}
                                            </div>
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
