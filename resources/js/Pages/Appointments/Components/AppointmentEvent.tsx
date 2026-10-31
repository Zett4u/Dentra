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
                border: 'border-l-[3.5px] border-[#2897b3]',
                text: 'text-[#0b3d4c]',
                dot: 'bg-[#2897b3]',
                label: 'Confirmed',
            };
        case 'in_progress':
        case 'checked_in':
        case 'seated':
            return {
                bg: 'bg-[#fef9c3]',
                border: 'border-l-[3.5px] border-[#c5a059]',
                text: 'text-[#63420b]',
                dot: 'bg-[#c5a059]',
                label: 'In Progress',
            };
        case 'completed':
            return {
                bg: 'bg-[#d1fae5]',
                border: 'border-l-[3.5px] border-[#10b981]',
                text: 'text-[#065f46]',
                dot: 'bg-[#10b981]',
                label: 'Completed',
            };
        case 'cancelled':
            return {
                bg: 'bg-[#f3f4f6]',
                border: 'border-l-[3.5px] border-gray-500',
                text: 'text-gray-700 line-through',
                dot: 'bg-gray-500',
                label: 'Cancelled',
            };
        case 'no_show':
            return {
                bg: 'bg-[#fee2e2]',
                border: 'border-l-[3.5px] border-[#f43f5e]',
                text: 'text-[#9f1239]',
                dot: 'bg-[#f43f5e]',
                label: 'No-Show',
            };
        case 'scheduled':
        default:
            return {
                bg: 'bg-[#f1f5f9]',
                border: 'border-l-[3.5px] border-[#354a78]',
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

    // 1. Month View (dayGridMonth): Google-like clean name-only compact chips/rows
    // Shows patient name only with colored status left border. No bullet dot or extra badges.
    if (viewType === 'dayGridMonth') {
        return (
            <div
                data-testid="calendar-event-chip"
                data-view-type="dayGridMonth"
                className="flex w-full cursor-pointer items-center overflow-hidden py-0.5 select-none"
                title={`${patientName} (${dentistName}) - ${styling.label}`}
            >
                {/* Clean, compact chip row with status accent left border and patient name only */}
                <div
                    className={`flex w-full items-center overflow-hidden rounded px-1.5 py-0.5 text-left text-xs transition-opacity hover:opacity-90 shadow-2xs ${styling.bg} ${styling.border}`}
                >
                    <span className="truncate text-[11px] font-semibold leading-tight text-slate-800">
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

    // 3. TimeGrid Week / Day View: Clean Google-like name-focused cards
    // The slot grid already communicates the time, so redundant hour text is removed.
    // Shows patient name prominently, optional tiny Open badge, subtle status stripe,
    // and concurrent indicator if multiple appointments share the slot.
    const isOpenTime = ext?.scheduling_type === 'open_time';
    const statusColor = getStatusHexColor(status);

    return (
        <div
            data-testid="calendar-event-chip"
            data-view-type={viewType || 'timeGrid'}
            className="flex h-full w-full flex-col justify-between gap-0.5 overflow-hidden select-none"
            title={`${patientName} (${dentistName}) - ${styling.label}${remainingCount > 0 ? ` (+${remainingCount} more at this slot)` : ''}`}
        >
            {/* Primary Appointment Card: Clean, modern card */}
            <div
                onClick={(e) => {
                    if (
                        typeof window !== 'undefined' &&
                        window.innerWidth < 768 &&
                        (viewType === 'timeGridWeek' || viewType === 'timeGrid')
                    ) {
                        e.stopPropagation();
                        e.preventDefault();
                        if (onOpenConcurrentPopover) {
                            const appts =
                                allConcurrent.length > 0
                                    ? allConcurrent
                                    : ext
                                    ? [ext as CalendarEventProps]
                                    : [];
                            const dateStr = ext?.appointment_day
                                ? new Date(`${ext.appointment_day}T00:00:00`).toLocaleDateString(
                                      'en-US',
                                      {
                                          weekday: 'short',
                                          month: 'short',
                                          day: 'numeric',
                                      }
                                  )
                                : '';
                            const timeStr = isOpenTime
                                ? 'Open Time'
                                : timeLabel || 'Scheduled';
                            const label = dateStr ? `${dateStr} • ${timeStr}` : timeStr;
                            onOpenConcurrentPopover(e, appts, label);
                        }
                    }
                }}
                className={`flex min-h-0 flex-1 flex-col justify-center overflow-hidden rounded-md px-1 sm:px-2 py-0.5 sm:py-1 shadow-2xs border-l-[3.5px] transition-all hover:shadow-xs cursor-pointer ${styling.bg} ${styling.border}`}
                style={{ borderLeftColor: statusColor }}
            >
                {/* Desktop/Tablet (>= 768px): Full Patient Name + Concurrent Layer Button */}
                <div className="hidden md:flex items-center justify-between gap-1 leading-tight min-w-0">
                    <span className="truncate text-xs font-bold text-slate-900 leading-tight">
                        {patientName}
                    </span>
                    {remainingCount > 0 && (
                        <span className="shrink-0 rounded-full bg-[#122a50] px-1.5 py-0.2 text-[9px] font-extrabold text-white">
                            +{remainingCount}
                        </span>
                    )}
                </div>

                {/* Mobile (< 768px) in Week View: Compact, intelligible appointment indicators */}
                <div className="flex md:hidden items-center justify-center gap-1 w-full h-full min-h-[22px]">
                    {isOpenTime ? (
                        <div className="flex items-center justify-center gap-0.5">
                            <span className="rounded bg-sky-100 px-1 py-0.5 text-[8px] font-black uppercase tracking-tight text-sky-800 leading-none shadow-2xs">
                                Open
                            </span>
                            {remainingCount > 0 && (
                                <span className="rounded-full bg-[#122a50] px-1 text-[7.5px] font-black text-white leading-none">
                                    +{remainingCount}
                                </span>
                            )}
                        </div>
                    ) : (
                        <div className="flex items-center justify-center gap-1">
                            {/* Person indicator colored by appointment status */}
                            <i
                                className="bi bi-person-fill text-[11px] shrink-0"
                                style={{ color: statusColor }}
                                aria-hidden="true"
                            />
                            {/* Additional concurrent appointments counter */}
                            {remainingCount > 0 && (
                                <button
                                    type="button"
                                    data-testid="concurrent-slot-badge"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        if (onOpenConcurrentPopover) {
                                            const appts =
                                                allConcurrent.length > 0
                                                    ? allConcurrent
                                                    : ext
                                                    ? [ext as CalendarEventProps]
                                                    : [];
                                            const dateStr = ext?.appointment_day
                                                ? new Date(
                                                      `${ext.appointment_day}T00:00:00`
                                                  ).toLocaleDateString('en-US', {
                                                      weekday: 'short',
                                                      month: 'short',
                                                      day: 'numeric',
                                                  })
                                                : '';
                                            const timeStr = isOpenTime
                                                ? 'Open Time'
                                                : timeLabel || 'Scheduled';
                                            const label = dateStr
                                                ? `${dateStr} • ${timeStr}`
                                                : timeStr;
                                            onOpenConcurrentPopover(e, appts, label);
                                        }
                                    }}
                                    className="inline-flex cursor-pointer items-center justify-center rounded-full bg-[#122a50] px-1 py-0.2 text-[8px] font-black text-white leading-none shadow-2xs hover:bg-[#0e2238] transition"
                                    aria-label={`+${remainingCount} more`}
                                >
                                    +{remainingCount}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* Legacy V1 Desktop/Tablet "+N more" link directly below primary card inside concurrent slot */}
            {remainingCount > 0 && (
                <button
                    type="button"
                    data-testid="concurrent-slot-more-btn"
                    onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        if (onOpenConcurrentPopover) {
                            onOpenConcurrentPopover(e, allConcurrent, timeLabel || 'Concurrent');
                        }
                    }}
                    className="hidden w-full shrink-0 cursor-pointer items-center justify-between rounded border border-slate-200/90 bg-white/95 px-2 py-0.5 text-left text-[10px] font-bold text-[#122a50] shadow-2xs transition hover:border-[#122a50]/40 hover:bg-[#e9effd] md:inline-flex"
                    aria-label={`View all ${allConcurrent.length} concurrent appointments at this slot`}
                >
                    <span>+{remainingCount} more</span>
                    <i className="bi bi-layers-fill text-[9px] text-[#c5a059]" aria-hidden="true" />
                </button>
            )}
        </div>
    );
};
