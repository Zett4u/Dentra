import React from 'react';

export interface CalendarEventProps {
    id: number;
    patient_id: number;
    patient_name: string;
    patient_chart_number?: string;
    dentist_user_id: number;
    dentist_name: string;
    scheduling_type: string;
    time_label: string;
    status: string;
    appointment_day?: string;
    notes?: string;
    scheduled_start_at?: string;
    scheduled_end_at?: string;
}

interface AppointmentEventComponentProps {
    event: {
        title: string;
        extendedProps?: CalendarEventProps;
    };
    viewType?: string;
}

export const getStatusColorClasses = (status: string) => {
    switch (status) {
        case 'confirmed':
            return {
                bg: 'bg-[#e7f5f9]',
                border: 'border-l-[3px] border-[#2897b3]',
                text: 'text-[#0b3d4c]',
                dot: 'bg-[#2897b3]',
                label: 'Confirmed',
            };
        case 'in_progress':
        case 'checked_in':
        case 'seated':
            return {
                bg: 'bg-[#fef9c3]',
                border: 'border-l-[3px] border-[#c5a059]',
                text: 'text-[#63420b]',
                dot: 'bg-[#c5a059]',
                label: 'In Progress',
            };
        case 'completed':
            return {
                bg: 'bg-[#d1fae5]',
                border: 'border-l-[3px] border-[#10b981]',
                text: 'text-[#065f46]',
                dot: 'bg-[#10b981]',
                label: 'Completed',
            };
        case 'cancelled':
            return {
                bg: 'bg-[#f3f4f6]',
                border: 'border-l-[3px] border-gray-500',
                text: 'text-gray-700 line-through',
                dot: 'bg-gray-500',
                label: 'Cancelled',
            };
        case 'no_show':
            return {
                bg: 'bg-[#fee2e2]',
                border: 'border-l-[3px] border-[#f43f5e]',
                text: 'text-[#9f1239]',
                dot: 'bg-[#f43f5e]',
                label: 'No-Show',
            };
        case 'scheduled':
        default:
            return {
                bg: 'bg-[#f1f5f9]',
                border: 'border-l-[3px] border-[#354a78]',
                text: 'text-[#122a50]',
                dot: 'bg-[#354a78]',
                label: 'Scheduled',
            };
    }
};

export const AppointmentEvent: React.FC<AppointmentEventComponentProps> = ({ event, viewType }) => {
    const ext = event.extendedProps;
    const status = ext?.status || 'scheduled';
    const styling = getStatusColorClasses(status);
    const timeLabel = ext?.time_label || '';
    const patientName = ext?.patient_name || event.title;
    const dentistName = ext?.dentist_name || '';
    const chartNumber = ext?.patient_chart_number;
    const compactTime = timeLabel ? timeLabel.split(' ')[0] : '';

    // 1. Month View (dayGridMonth): compact single-line chip on desktop, ultra-clean time + surname chip on narrow mobile
    if (viewType === 'dayGridMonth') {
        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="dayGridMonth"
                className={`flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-1 px-1 sm:px-1.5 py-0.5 rounded shadow-2xs ${styling.bg} ${styling.border} overflow-hidden w-full cursor-pointer transition`}
                title={`${patientName} (${dentistName}) - ${styling.label}`}
            >
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-800 leading-tight shrink-0 truncate">
                    <span className="sm:hidden">{compactTime}</span>
                    <span className="hidden sm:inline">{timeLabel}</span>
                </span>
                <span className={`text-[10px] sm:text-[11px] font-semibold leading-tight truncate ${styling.text}`}>
                    {patientName}
                </span>
            </div>
        );
    }

    // 2. Agenda / List View (listWeek): full-width horizontal clinical row
    if (viewType === 'listWeek') {
        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="listWeek"
                className={`w-full flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-4 px-3 py-2 rounded-lg shadow-2xs ${styling.bg} ${styling.border} cursor-pointer transition`}
                title={`${patientName} - ${dentistName} (${styling.label})`}
            >
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-white/80 border border-slate-200 text-xs font-bold text-[#122a50] shrink-0">
                        <i className="bi bi-clock text-[11px]" aria-hidden="true" />
                        <span>{timeLabel}</span>
                    </span>

                    <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className={`text-xs sm:text-sm font-bold truncate ${styling.text}`}>
                                {patientName}
                            </span>
                            {chartNumber && (
                                <span className="hidden md:inline-block text-[11px] font-medium text-slate-600 shrink-0">
                                    #{chartNumber}
                                </span>
                            )}
                        </div>
                        {dentistName && (
                            <div className="text-xs text-slate-600 font-medium truncate">
                                {dentistName}
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-600 bg-white/70 px-2 py-0.5 rounded border border-slate-200/80">
                        {ext?.scheduling_type === 'fixed_one_hour' ? 'Fixed 1-Hr' : 'Open Time'}
                    </span>
                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/90 ${styling.text} border border-current`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${styling.dot}`} aria-hidden="true" />
                        <span>{styling.label}</span>
                    </span>
                </div>
            </div>
        );
    }

    // 3. TimeGrid Week / Day View: multi-line structured card sized for >=64px slot height
    return (
        <div
            data-testid="calendar-event-chip"
            data-view-type={viewType || 'timeGrid'}
            className={`px-2 py-1 rounded-md shadow-2xs ${styling.bg} ${styling.border} h-full w-full flex flex-col justify-start overflow-hidden`}
            title={`${patientName} - ${dentistName} (${styling.label})`}
        >
            <div className="flex items-center justify-between gap-1 leading-tight">
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-800 truncate">
                    {timeLabel}
                </span>
                <span className={`w-2 h-2 rounded-full shrink-0 ${styling.dot}`} aria-hidden="true" />
            </div>
            <div className={`text-xs font-bold leading-tight truncate ${styling.text} mt-0.5`}>
                {patientName}
            </div>
            {dentistName && (
                <div className="text-[11px] text-slate-600 font-medium leading-tight truncate mt-0.5">
                    {dentistName}
                </div>
            )}
        </div>
    );
};
