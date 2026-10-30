import React from 'react';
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
    if (!isOpen || !appointment) {
        return null;
    }

    const styling = getStatusColorClasses(appointment.status);

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quickViewTitle"
        >
            <div
                className="relative w-full max-w-md bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header with Deep Navy Background */}
                <div className="bg-[#0e2238] px-5 py-4 text-white flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <i className="bi bi-calendar-check text-[#c5a059] text-lg" aria-hidden="true" />
                        <h3 id="quickViewTitle" className="font-bold text-base">
                            Appointment Details
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="text-slate-300 hover:text-white transition rounded-lg p-1 hover:bg-white/10"
                        aria-label="Close appointment details"
                    >
                        <i className="bi bi-x-lg text-sm" />
                    </button>
                </div>

                {/* Body */}
                <div className="p-5 space-y-4">
                    {/* Status Pill & Type */}
                    <div className="flex items-center justify-between">
                        <span
                            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${styling.bg} ${styling.text} border border-current`}
                        >
                            <span className={`w-2 h-2 rounded-full ${styling.dot}`} />
                            {styling.label}
                        </span>
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                            {appointment.scheduling_type === 'fixed_one_hour' ? 'Fixed 1-Hour' : 'Open Time'}
                        </span>
                    </div>

                    {/* Date & Time */}
                    <div className="flex items-start gap-3 text-slate-700">
                        <i className="bi bi-clock text-[#122a50] text-base shrink-0 mt-0.5" />
                        <div>
                            <div className="text-xs text-slate-500 font-semibold uppercase">Schedule</div>
                            <div className="text-sm font-bold text-slate-900">
                                {appointment.time_label}
                                {appointment.scheduled_start_at && (
                                    <span className="font-normal text-slate-600 block text-xs mt-0.5">
                                        {appointment.scheduled_start_at.substring(0, 10)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Patient */}
                    <div className="flex items-start gap-3 text-slate-700">
                        <i className="bi bi-person text-[#122a50] text-base shrink-0 mt-0.5" />
                        <div className="flex-1">
                            <div className="text-xs text-slate-500 font-semibold uppercase">Patient</div>
                            <div className="text-sm font-bold text-slate-900">
                                {appointment.patient_name}
                            </div>
                            {appointment.patient_chart_number && (
                                <div className="text-xs text-slate-500">
                                    Chart: #{appointment.patient_chart_number}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Dentist */}
                    <div className="flex items-start gap-3 text-slate-700">
                        <i className="bi bi-person-badge text-[#122a50] text-base shrink-0 mt-0.5" />
                        <div>
                            <div className="text-xs text-slate-500 font-semibold uppercase">Practitioner</div>
                            <div className="text-sm font-semibold text-slate-900">
                                {appointment.dentist_name}
                            </div>
                        </div>
                    </div>

                    {/* Branch */}
                    <div className="flex items-start gap-3 text-slate-700">
                        <i className="bi bi-geo-alt text-[#c5a059] text-base shrink-0 mt-0.5" />
                        <div>
                            <div className="text-xs text-slate-500 font-semibold uppercase">Branch</div>
                            <div className="text-sm text-slate-800">
                                {branchName}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Footer Actions */}
                <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    {appointment.patient_id ? (
                        <Link
                            href={`/app/patients/${appointment.patient_id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#122a50] hover:bg-slate-200/60 transition"
                        >
                            <i className="bi bi-folder2-open" />
                            <span>View Patient Record</span>
                        </Link>
                    ) : <div />}

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled
                            title="Rescheduling authorized in subsequent sprint"
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 bg-slate-100 cursor-not-allowed"
                        >
                            Reschedule
                        </button>
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#122a50] hover:bg-[#0e2238] transition shadow-xs"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
