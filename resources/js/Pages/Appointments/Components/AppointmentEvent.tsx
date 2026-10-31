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
    revision?: number;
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

export const getStatusHexColor = (status?: string): string => {
    switch (status) {
        case 'confirmed':
            return '#10b981';
        case 'in_progress':
        case 'checked_in':
        case 'seated':
            return '#f59e0b';
        case 'completed':
            return '#06b6d4';
        case 'cancelled':
            return '#ef4444';
        case 'no_show':
            return '#f43f5e';
        case 'scheduled':
        default:
            return '#64748b';
    }
};

export const getProcedureIconClass = (purpose?: string): string => {
    const p = (purpose || '').toLowerCase();
    if (p.includes('consult') || p.includes('initial')) return 'bi-clipboard2-pulse text-indigo-500';
    if (p.includes('clean') || p.includes('prophy')) return 'bi-stars text-[#2897b3]';
    if (p.includes('root') || p.includes('rct') || p.includes('canal')) return 'bi-activity text-rose-500';
    if (p.includes('crown') || p.includes('bridge') || p.includes('veneer')) return 'bi-gem text-amber-500';
    if (p.includes('extract') || p.includes('surg')) return 'bi-scissors text-rose-500';
    if (p.includes('ortho') || p.includes('brace')) return 'bi-grid-3x3-gap text-cyan-600';
    if (p.includes('whit')) return 'bi-brightness-high text-amber-500';
    return 'bi-hospital text-slate-400';
};

export const getApptCardPalette = (purpose?: string, statusKey?: string) => {
    const p = (purpose || '').toLowerCase();
    const s = (statusKey || '').toLowerCase();

    // 1. Cleaning / Prophylaxis -> Soft Pastel Yellow / Amber
    if (p.includes('clean') || p.includes('proph')) {
        return {
            stripe: '#f59e0b',
            bg: 'bg-[#fef9c3]',
            border: 'border-l-[3.5px] border-[#c5a059]',
            nameColor: 'text-[#78350f]',
            metaColor: 'text-[#92400e]',
        };
    }
    // 2. Filling / Surgery / Extraction / Root Canal / Urgent -> Soft Pastel Pink / Rose
    if (p.includes('fill') || p.includes('surg') || p.includes('extract') || p.includes('root') || p.includes('urgent')) {
        return {
            stripe: '#f43f5e',
            bg: 'bg-[#ffe4e6]',
            border: 'border-l-[3.5px] border-[#f43f5e]',
            nameColor: 'text-[#881337]',
            metaColor: 'text-[#9f1239]',
        };
    }
    // 3. Consultation / Follow-up -> Soft Pastel Green / Emerald
    if (p.includes('consult') || p.includes('follow')) {
        return {
            stripe: '#10b981',
            bg: 'bg-[#d1fae5]',
            border: 'border-l-[3.5px] border-[#10b981]',
            nameColor: 'text-[#065f46]',
            metaColor: 'text-[#047857]',
        };
    }
    // 4. Checkup / Exam / Ortho -> Soft Pastel Blue / Cyan
    if (p.includes('check') || p.includes('exam') || p.includes('ortho') || p.includes('brace')) {
        return {
            stripe: '#2897b3',
            bg: 'bg-[#e7f5f9]',
            border: 'border-l-[3.5px] border-[#2897b3]',
            nameColor: 'text-[#0b3d4c]',
            metaColor: 'text-[#164e63]',
        };
    }
    // Status fallbacks
    const fallback = getStatusColorClasses(s);
    return {
        stripe: getStatusHexColor(s),
        bg: fallback.bg,
        border: fallback.border,
        nameColor: fallback.text,
        metaColor: 'text-slate-600',
    };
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
        const isOpenTime = ext?.scheduling_type === 'open_time';
        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="dayGridMonth"
                className="flex w-full cursor-pointer items-center overflow-hidden py-0.5 select-none"
                title={`${patientName} (${dentistName}) - ${styling.label}${isOpenTime ? ' [Open Time]' : ''}`}
            >
                {/* Mobile View (< 768px): Google Calendar dot indicator + truncated surname (Screenshot 4) */}
                <div className="flex w-full items-center gap-1 overflow-hidden md:hidden">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${styling.dot}`} />
                    <span className="truncate text-[11px] font-medium leading-tight text-slate-800">
                        {patientName.split(',')[0] || patientName}
                    </span>
                    {isOpenTime && (
                        <span className="shrink-0 rounded bg-sky-100 px-1 text-[8px] font-bold text-sky-700">
                            Open
                        </span>
                    )}
                </div>

                {/* Desktop View (>= 768px): Pastel card with status left border */}
                <div
                    className={`hidden w-full items-center gap-1 overflow-hidden rounded px-1.5 py-0.5 shadow-2xs md:flex ${styling.bg} ${styling.border}`}
                >
                    {isOpenTime ? (
                        <span className="shrink-0 rounded bg-sky-100 px-1 py-0.2 text-[9px] font-bold text-sky-700">
                            Open
                        </span>
                    ) : (
                        <span className="shrink-0 truncate text-[11px] font-bold leading-tight text-slate-800">
                            {timeLabel}
                        </span>
                    )}
                    <span className={`truncate text-[11px] font-semibold leading-tight ${styling.text}`}>
                        {patientName}
                    </span>
                </div>
            </div>
        );
    }

    // 2. Agenda / List View (listWeek): Exact Legacy V1 Parity
    // Clean hospital/clinic list row: 108px Time range on left + white content card with status left stripe
    if (viewType === 'listWeek') {
        const isOpenTime = ext?.scheduling_type === 'open_time';
        const statusColor = getStatusHexColor(status);
        const procedureIcon = getProcedureIconClass(ext?.notes || dentistName);
        const purposeText = ext?.notes || (dentistName ? `Dr. ${dentistName.replace(/^Dr\.\s*/i, '')}` : 'Dental Visit');

        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="listWeek"
                className="flex w-full cursor-pointer items-center gap-3 bg-white px-3.5 py-3 transition-colors hover:bg-slate-50 md:px-4"
                title={`${patientName} - ${dentistName} (${styling.label})`}
            >
                {/* Left Column: Formatted Time (Legacy V1 .mobile-agenda-time) */}
                <div className="w-[96px] shrink-0 text-left text-xs font-semibold text-[#475569] sm:w-[112px] sm:text-[13px]">
                    {isOpenTime ? (
                        <span className="text-sky-700">Open Time</span>
                    ) : (
                        timeLabel || 'All Day'
                    )}
                </div>

                {/* Right Column: Status Accent Border & Content (Legacy V1 .mobile-agenda-content) */}
                <div
                    className="flex min-w-0 flex-1 flex-col justify-center rounded-xs pl-2.5"
                    style={{ borderLeft: `3.5px solid ${statusColor}` }}
                >
                    {/* Top Row: Status Dot + Bold Patient Name + Open Time Badge */}
                    <div className="flex items-center flex-wrap gap-1.5 leading-tight">
                        <span
                            className="text-[10px] leading-none select-none"
                            style={{ color: statusColor }}
                            aria-hidden="true"
                        >
                            ●
                        </span>
                        <span className="text-sm font-bold text-[#0f172a] truncate">
                            {patientName}
                        </span>
                        {chartNumber && (
                            <span className="hidden text-[11px] font-medium text-slate-500 sm:inline">
                                #{chartNumber}
                            </span>
                        )}
                        {isOpenTime && (
                            <span className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.2 text-[10px] font-bold text-sky-700">
                                Open Time
                            </span>
                        )}
                        {/* Status Label on right side on desktop screens */}
                        <span className="ml-auto hidden items-center gap-1 text-[11px] font-medium text-slate-400 sm:inline-flex">
                            {styling.label}
                        </span>
                    </div>

                    {/* Bottom Row: Procedure Icon + Purpose / Doctor */}
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-[#64748b]">
                        <i className={`bi ${procedureIcon} text-xs`} aria-hidden="true" />
                        <span className="truncate max-w-[260px] sm:max-w-[400px]">
                            {purposeText}
                        </span>
                        {dentistName && ext?.notes && (
                            <span className="hidden text-[11px] text-slate-400 sm:inline">
                                • {dentistName}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // 3. TimeGrid Week / Day View: Legacy V1 hourly slot card + concurrent "+N more" slot overflow pill
    const isOpenTime = ext?.scheduling_type === 'open_time';
    const effectiveTimeLabel = isOpenTime ? 'Open Time' : timeLabel;
    const weekPalette = getApptCardPalette(ext?.notes, status);

    return (
        <div
            data-testid="calendar-event-chip"
            data-view-type={viewType || 'timeGrid'}
            className="flex h-full w-full flex-col justify-between gap-0.5 overflow-hidden"
            title={`${patientName} - ${dentistName} (${styling.label})${remainingCount > 0 ? ` (+${remainingCount} more at this time)` : ''}`}
        >
            {/* Primary Appointment Card */}
            <div
                className={`flex min-h-0 flex-1 flex-col justify-start overflow-hidden rounded-md px-1.5 py-1 sm:px-2 shadow-2xs border-l-[3.5px] ${styling.bg} ${styling.border} max-sm:${weekPalette.bg}`}
                style={{ borderLeftColor: weekPalette.stripe }}
            >
                <div className="flex items-center justify-between gap-0.5 leading-tight">
                    {/* On mobile week view, show the patient name prominently with procedure-coded aesthetic */}
                    <span className={`truncate text-[10px] font-bold sm:hidden ${weekPalette.nameColor}`}>
                        {patientName.split(',')[0] || patientName}
                    </span>
                    <span className="hidden truncate text-[10px] font-bold text-slate-800 sm:inline sm:text-[11px]">
                        {effectiveTimeLabel}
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
                                        onOpenConcurrentPopover(e, allConcurrent, effectiveTimeLabel);
                                    }
                                }}
                                className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#122a50] px-1 py-px text-[9px] font-extrabold leading-tight text-white shadow-2xs transition hover:bg-[#0e2238] md:hidden"
                                aria-label={`Show all ${allConcurrent.length} appointments at ${effectiveTimeLabel}`}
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
                {/* On mobile week: time and purpose line with rich contrast */}
                <div className="flex items-center gap-1 truncate text-[8.5px] font-semibold leading-tight text-slate-700/90 sm:hidden mt-0.5">
                    <span>{isOpenTime ? 'Open' : (compactTime || timeLabel)}</span>
                    {ext?.notes && (
                        <span className="truncate text-[7.5px] font-medium text-slate-500 opacity-90">
                            • {ext.notes}
                        </span>
                    )}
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
                            onOpenConcurrentPopover(e, allConcurrent, effectiveTimeLabel);
                        }
                    }}
                    className="hidden w-full shrink-0 cursor-pointer items-center justify-between rounded border border-slate-200/90 bg-white/95 px-2 py-0.5 text-left text-[10px] font-bold text-[#122a50] shadow-2xs transition hover:border-[#122a50]/40 hover:bg-[#e9effd] md:inline-flex"
                    aria-label={`View all ${allConcurrent.length} concurrent appointments at ${effectiveTimeLabel}`}
                >
                    <span>+{remainingCount} more</span>
                    <i className="bi bi-layers-fill text-[9px] text-[#c5a059]" aria-hidden="true" />
                </button>
            )}
        </div>
    );
};
