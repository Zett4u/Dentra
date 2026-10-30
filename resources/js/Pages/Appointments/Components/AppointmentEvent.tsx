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
    /** Legacy V1 concurrent slot bucketing props (used in timeGridWeek / timeGridDay) */
    _remainingCount?: number;
    _allAppointments?: CalendarEventProps[];
}

interface AppointmentEventComponentProps {
    event: {
        title: string;
        extendedProps?: CalendarEventProps;
    };
    viewType?: string;
    onOpenConcurrentPopover?: (
        e: React.MouseEvent<HTMLElement>,
        appointments: CalendarEventProps[],
        slotLabel: string
    ) => void;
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

export const AppointmentEvent: React.FC<AppointmentEventComponentProps> = ({
    event,
    viewType,
    onOpenConcurrentPopover,
}) => {
    const ext = event.extendedProps;
    const status = ext?.status || 'scheduled';
    const styling = getStatusColorClasses(status);
    const timeLabel = ext?.time_label || '';
    const patientName = ext?.patient_name || event.title;
    const dentistName = ext?.dentist_name || '';
    const chartNumber = ext?.patient_chart_number;
    const compactTime = timeLabel ? timeLabel.split(' ')[0] : '';
    const remainingCount = ext?._remainingCount ?? 0;
    const allConcurrent = ext?._allAppointments ?? [];

    // 1. Month View (dayGridMonth): Google Calendar mobile dot + truncated surname on mobile (< 768px),
    // and full pastel card with left status border on desktop (>= 768px)
    if (viewType === 'dayGridMonth') {
        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="dayGridMonth"
                className="flex w-full cursor-pointer items-center overflow-hidden py-0.5 select-none"
                title={`${patientName} (${dentistName}) - ${styling.label}`}
            >
                {/* Mobile View (< 768px): Google Calendar dot indicator + truncated surname (Screenshot 4) */}
                <div className="flex w-full items-center gap-1 overflow-hidden md:hidden">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${styling.dot}`} />
                    <span className="truncate text-[11px] font-medium leading-tight text-slate-800">
                        {patientName.split(',')[0] || patientName}
                    </span>
                </div>

                {/* Desktop View (>= 768px): Pastel card with status left border */}
                <div
                    className={`hidden w-full items-center gap-1 overflow-hidden rounded px-1.5 py-0.5 shadow-2xs md:flex ${styling.bg} ${styling.border}`}
                >
                    <span className="shrink-0 truncate text-[11px] font-bold leading-tight text-slate-800">
                        {timeLabel}
                    </span>
                    <span className={`truncate text-[11px] font-semibold leading-tight ${styling.text}`}>
                        {patientName}
                    </span>
                </div>
            </div>
        );
    }

    // 2. Agenda / List View (listWeek): full-width horizontal clinical row
    if (viewType === 'listWeek') {
        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="listWeek"
                className={`flex w-full cursor-pointer flex-col justify-between gap-1.5 rounded-lg px-3 py-2 shadow-2xs transition sm:flex-row sm:items-center sm:gap-4 ${styling.bg} ${styling.border}`}
                title={`${patientName} - ${dentistName} (${styling.label})`}
            >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:gap-3">
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-slate-200 bg-white/80 px-2 py-0.5 text-xs font-bold text-[#122a50]">
                        <i className="bi bi-clock text-[11px]" aria-hidden="true" />
                        <span>{timeLabel}</span>
                    </span>

                    <div className="min-w-0 flex-1">
                        <div className="flex min-w-0 items-center gap-2">
                            <span className={`truncate text-xs font-bold sm:text-sm ${styling.text}`}>
                                {patientName}
                            </span>
                            {chartNumber && (
                                <span className="hidden shrink-0 text-[11px] font-medium text-slate-600 md:inline-block">
                                    #{chartNumber}
                                </span>
                            )}
                        </div>
                        {dentistName && (
                            <div className="truncate text-xs font-medium text-slate-600">
                                {dentistName}
                            </div>
                        )}
                    </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
                    <span className="rounded border border-slate-200/80 bg-white/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                        {ext?.scheduling_type === 'fixed_one_hour' ? 'Fixed 1-Hr' : 'Open Time'}
                    </span>
                    <span
                        className={`inline-flex items-center gap-1 rounded-full border border-current bg-white/90 px-2.5 py-0.5 text-[11px] font-bold ${styling.text}`}
                    >
                        <span className={`h-1.5 w-1.5 rounded-full ${styling.dot}`} aria-hidden="true" />
                        <span>{styling.label}</span>
                    </span>
                </div>
            </div>
        );
    }

    // 3. TimeGrid Week / Day View: Legacy V1 hourly slot card + concurrent "+N more" slot overflow pill
    return (
        <div
            data-testid="calendar-event-chip"
            data-view-type={viewType || 'timeGrid'}
            className="flex h-full w-full flex-col justify-between gap-0.5 overflow-hidden"
            title={`${patientName} - ${dentistName} (${styling.label})${remainingCount > 0 ? ` (+${remainingCount} more at this time)` : ''}`}
        >
            {/* Primary Appointment Card */}
            <div
                className={`flex min-h-0 flex-1 flex-col justify-start overflow-hidden rounded-md px-1.5 py-1 sm:px-2 shadow-2xs ${styling.bg} ${styling.border}`}
            >
                <div className="flex items-center justify-between gap-0.5 leading-tight">
                    {/* On mobile week view, show the patient name prominently instead of truncated time text */}
                    <span className={`truncate text-[10px] font-bold sm:hidden ${styling.text}`}>
                        {patientName.split(',')[0] || patientName}
                    </span>
                    <span className="hidden truncate text-[10px] font-bold text-slate-800 sm:inline sm:text-[11px]">
                        {timeLabel}
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                        {remainingCount > 0 && (
                            <button
                                type="button"
                                data-testid="concurrent-slot-badge"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    if (onOpenConcurrentPopover) {
                                        onOpenConcurrentPopover(e, allConcurrent, timeLabel);
                                    }
                                }}
                                className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#122a50] px-1 py-px text-[9px] font-extrabold leading-tight text-white shadow-2xs transition hover:bg-[#0e2238] md:hidden"
                                aria-label={`Show all ${allConcurrent.length} appointments at ${timeLabel}`}
                            >
                                +{remainingCount}
                            </button>
                        )}
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full sm:h-2 sm:w-2 ${styling.dot}`} aria-hidden="true" />
                    </div>
                </div>
                <div className={`mt-0.5 hidden truncate text-xs font-bold leading-tight ${styling.text} sm:block`}>
                    {patientName}
                </div>
                {/* On mobile screens, show compact time */}
                <div className="truncate text-[9px] font-medium leading-tight text-slate-500 sm:hidden">
                    {compactTime || timeLabel}
                </div>
                {dentistName && remainingCount === 0 && (
                    <div className="mt-0.5 hidden truncate text-[11px] font-medium leading-tight text-slate-600 sm:block">
                        {dentistName}
                    </div>
                )}
            </div>

            {/* Legacy V1 Desktop/Tablet "+N more" link directly below the primary card inside the 72px slot */}
            {remainingCount > 0 && (
                <button
                    type="button"
                    data-testid="concurrent-slot-more-btn"
                    onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        if (onOpenConcurrentPopover) {
                            onOpenConcurrentPopover(e, allConcurrent, timeLabel);
                        }
                    }}
                    className="hidden w-full shrink-0 cursor-pointer items-center justify-between rounded border border-slate-200/90 bg-white/95 px-2 py-0.5 text-left text-[10px] font-bold text-[#122a50] shadow-2xs transition hover:border-[#122a50]/40 hover:bg-[#e9effd] md:inline-flex"
                    aria-label={`View all ${allConcurrent.length} concurrent appointments at ${timeLabel}`}
                >
                    <span>+{remainingCount} more</span>
                    <i className="bi bi-layers-fill text-[9px] text-[#c5a059]" aria-hidden="true" />
                </button>
            )}
        </div>
    );
};
