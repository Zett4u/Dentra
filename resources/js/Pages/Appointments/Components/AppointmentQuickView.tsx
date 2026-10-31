import React, { useEffect, useRef } from 'react';
import { Link } from '@inertiajs/react';
import { CalendarEventProps, getStatusColorClasses } from './AppointmentEvent';

interface AppointmentQuickViewProps {
    isOpen: boolean;
    appointment: CalendarEventProps | null;
    branchName: string;
    canReschedule?: boolean;
    onReschedule?: (appointment: CalendarEventProps) => void;
    onClose: () => void;
}

const NON_RESCHEDULABLE_STATUSES = ['completed', 'cancelled', 'checked_in', 'seated', 'in_progress'];

export const AppointmentQuickView: React.FC<AppointmentQuickViewProps> = ({
    isOpen,
    appointment,
    branchName,
    canReschedule = true,
    onReschedule,
    onClose,
}) => {
    const previousFocusRef = useRef<HTMLElement | null>(null);
    const closeBtnRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        if (!isOpen) return;

        previousFocusRef.current = document.activeElement as HTMLElement | null;
        const focusTimer = window.setTimeout(() => {
            closeBtnRef.current?.focus();
        }, 10);

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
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
    }, [isOpen, onClose]);

    if (!isOpen || !appointment) {
        return null;
    }

    const styling = getStatusColorClasses(appointment.status);
    const scheduleDate =
        appointment.appointment_day ||
        (appointment.scheduled_start_at ? appointment.scheduled_start_at.substring(0, 10) : '');

    const isEligibleForReschedule =
        canReschedule && !NON_RESCHEDULABLE_STATUSES.includes((appointment.status || '').toLowerCase());

    const patientInitials = (appointment.patient_name || 'P')
        .split(/[\s,]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part.charAt(0).toUpperCase())
        .join('');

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
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#122a50] transition hover:bg-slate-200/60"
                        >
                            <i className="bi bi-folder2-open" aria-hidden="true" />
                            <span>View Patient Record</span>
                        </Link>
                    ) : (
                        <div />
                    )}

                    <div className="ml-auto flex items-center gap-2">
                        <button
                            type="button"
                            data-testid="btnQuickViewReschedule"
                            disabled={!isEligibleForReschedule}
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
                                isEligibleForReschedule
                                    ? 'cursor-pointer border-slate-300 bg-white text-[#122a50] shadow-2xs hover:border-[#122a50] hover:bg-slate-100'
                                    : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400',
                            ].join(' ')}
                        >
                            <i className="bi bi-calendar-range text-[11px]" aria-hidden="true" />
                            <span>Reschedule</span>
                        </button>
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
        </div>
    );
};
