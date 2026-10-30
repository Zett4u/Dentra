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
                text: 'text-[#0e4b5c]',
                dot: 'bg-[#2897b3]',
                label: 'Confirmed',
            };
        case 'in_progress':
            return {
                bg: 'bg-[#fef9c3]',
                border: 'border-l-[3px] border-[#c5a059]',
                text: 'text-[#785312]',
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
                border: 'border-l-[3px] border-gray-400',
                text: 'text-gray-500 line-through',
                dot: 'bg-gray-400',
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

    // If month view: compact single-line or two-line chip
    if (viewType === 'dayGridMonth') {
        return (
            <div
                className={`flex items-center gap-1 px-1 sm:px-1.5 py-0.5 rounded shadow-2xs ${styling.bg} ${styling.border} overflow-hidden w-full cursor-pointer transition hover:scale-[1.02]`}
                title={`${patientName} (${dentistName}) - ${styling.label}`}
            >
                <span className="text-[10px] sm:text-[11px] font-bold text-slate-800 shrink-0">
                    <span className="sm:hidden">{timeLabel ? timeLabel.split(' ')[0] : ''}</span>
                    <span className="hidden sm:inline">{timeLabel}</span>
                </span>
                <span className={`hidden sm:inline text-[11px] font-semibold truncate ${styling.text}`}>
                    {patientName}
                </span>
            </div>
        );
    }

    // TimeGrid Week / Day view: multi-line clean Google Calendar card
    return (
        <div
            className={`p-1.5 rounded-md shadow-2xs ${styling.bg} ${styling.border} h-full flex flex-col justify-start overflow-hidden`}
            title={`${patientName} - ${dentistName} (${styling.label})`}
        >
            <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-slate-700 truncate">
                    {timeLabel}
                </span>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styling.dot}`} />
            </div>
            <div className={`text-xs font-semibold truncate ${styling.text} mt-0.5`}>
                {patientName}
            </div>
            {dentistName && (
                <div className="text-[10px] text-slate-500 font-medium truncate">
                    {dentistName}
                </div>
            )}
        </div>
    );
};
