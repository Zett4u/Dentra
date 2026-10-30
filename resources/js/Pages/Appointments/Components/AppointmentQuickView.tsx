import React, { useEffect, useRef } from 'react';
import { Link } from '@inertiajs/react';
import { CalendarEventProps, getStatusColorClasses } from './AppointmentEvent';

interface AppointmentQuickViewProps {
    isOpen: boolean;
    appointment: CalendarEventProps | null;
    branchName: string;
    onClose: () => void;
}

export const AppointmentQuickView: React.FC<AppointmentQuickViewProps> = ({
    isOpen,
    appointment,
    branchName,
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

    return (
        <div
            data-testid="appointmentQuickViewModal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickViewTitle"
            onClick={onClose}
        >
            <div
                className="relative w-full max-w-md max-h-[calc(100dvh-1.5rem)] bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header with Deep Navy Background */}
                <div className="bg-[#0e2238] px-4 sm:px-5 py-3.5 text-white flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                        <i className="bi bi-calendar-check text-[#c5a059] text-lg shrink-0" aria-hidden="true" />
                        <h3 id="quickViewTitle" className="font-bold text-sm sm:text-base truncate">
                            Appointment Details
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="w-8 h-8 flex items-center justify-center text-slate-300 hover:text-white transition rounded-lg hover:bg-white/10 shrink-0 cursor-pointer"
                        aria-label="Close appointment details"
                    >
                        <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto flex-1 min-h-0">
                    {/* Status Pill & Type */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${styling.bg} ${styling.text} border border-current`}
                        >
                            <span className={`w-2 h-2 rounded-full ${styling.dot}`} aria-hidden="true" />
                            {styling.label}
                        </span>
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded border border-slate-200">
                            {appointment.scheduling_type === 'fixed_one_hour' ? 'Fixed 1-Hour' : 'Open Time'}
                        </span>
                    </div>

                    {/* Date & Time */}
                    <div className="flex items-start gap-3 text-slate-700 min-w-0">
                        <i className="bi bi-clock text-[#122a50] text-base shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                            <div className="text-xs text-slate-500 font-semibold uppercase">Schedule</div>
                            <div className="text-sm font-bold text-slate-900 break-words">
                                {appointment.time_label}
                                {scheduleDate && (
                                    <span className="font-medium text-slate-600 block text-xs mt-0.5">
                                        {scheduleDate}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Patient */}
                    <div className="flex items-start gap-3 text-slate-700 min-w-0">
                        <i className="bi bi-person text-[#122a50] text-base shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                            <div className="text-xs text-slate-500 font-semibold uppercase">Patient</div>
                            <div className="text-sm font-bold text-slate-900 break-words">
                                {appointment.patient_name}
                            </div>
                            {appointment.patient_chart_number && (
                                <div className="text-xs text-slate-600 break-all mt-0.5">
                                    Chart: #{appointment.patient_chart_number}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Dentist */}
                    <div className="flex items-start gap-3 text-slate-700 min-w-0">
                        <i className="bi bi-person-badge text-[#122a50] text-base shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                            <div className="text-xs text-slate-500 font-semibold uppercase">Practitioner</div>
                            <div className="text-sm font-semibold text-slate-900 break-words">
                                {appointment.dentist_name}
                            </div>
                        </div>
                    </div>

                    {/* Branch */}
                    <div className="flex items-start gap-3 text-slate-700 min-w-0">
                        <i className="bi bi-geo-alt text-[#c5a059] text-base shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                            <div className="text-xs text-slate-500 font-semibold uppercase">Branch</div>
                            <div className="text-sm text-slate-800 break-words">
                                {branchName}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="bg-slate-50 px-4 sm:px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    {appointment.patient_id ? (
                        <Link
                            href={`/app/patients/${appointment.patient_id}`}
                            className="min-h-8 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#122a50] hover:bg-slate-200/60 transition"
                        >
                            <i className="bi bi-folder2-open" aria-hidden="true" />
                            <span>View Patient Record</span>
                        </Link>
                    ) : <div />}

                    <div className="flex items-center gap-2 ml-auto">
                        <button
                            type="button"
                            disabled
                            title="Rescheduling authorized in subsequent sprint"
                            className="min-h-8 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 bg-slate-100 border border-slate-200 cursor-not-allowed"
                        >
                            Reschedule
                        </button>
                        <button
                            ref={closeBtnRef}
                            type="button"
                            onClick={onClose}
                            className="min-h-8 px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#122a50] hover:bg-[#0e2238] transition shadow-xs cursor-pointer"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
