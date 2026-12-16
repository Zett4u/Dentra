import React from 'react';
import {
    formatAppointmentTimeRange,
    formatDurationShort,
    resolveAppointmentDurationMinutes,
} from '@/lib/appointmentDuration';

export interface CalendarEventProps {
    id: number;
    patient_id: number;
    patient_name: string;
    patient_chart_number?: string;
    dentist_user_id: number;
    dentist_name: string;
    attending_doctor_name?: string | null;
    dentist_specialization?: string;
    dentist_queue_status?: string;
    branch_id?: number;
    branch_name?: string;
    scheduling_type: string;
    duration_minutes?: number;
    purpose?: string | null;
    time_label: string;
    status: string;
    revision?: number;
    appointment_day?: string;
    notes?: string;
    cancellation_reason?: string | null;
    scheduled_start_at?: string;
    scheduled_end_at?: string;
    pending_reschedule_request?: {
        id: number;
        requested_day: string;
        requested_date_label?: string | null;
        patient_reason?: string | null;
        status: string;
    } | null;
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
    isShort?: boolean;
    isDenseDay?: boolean;
    onOpenConcurrentPopover?: (
        e: React.MouseEvent<HTMLElement>,
        appointments: CalendarEventProps[],
        slotLabel: string
    ) => void;
}

export const getStatusColorClasses = (status: string) => {
    switch (status) {
        case 'pending_confirmation':
        case 'pending':
            return {
                bg: 'bg-[#fef9c3]',
                hexBg: '#fef9c3',
                border: 'border-l-[3.5px] border-[#f59e0b]',
                text: 'text-[#92400e]',
                dot: 'bg-[#f59e0b]',
                label: 'Pending Confirmation',
            };
        case 'confirmed':
            return {
                bg: 'bg-[#ecfdf5]',
                hexBg: '#ecfdf5',
                border: 'border-l-[3.5px] border-[#10b981]',
                text: 'text-[#065f46]',
                dot: 'bg-[#10b981]',
                label: 'Confirmed',
            };
        case 'checked_in':
        case 'waiting':
        case 'arrived':
        case 'seated':
            return {
                bg: 'bg-[#e0f2fe]',
                hexBg: '#e0f2fe',
                border: 'border-l-[3.5px] border-[#0284c7]',
                text: 'text-[#0369a1]',
                dot: 'bg-[#0284c7]',
                label: 'Checked In',
            };
        case 'in_progress':
        case 'in_treatment':
        case 'in_chair':
        case 'started':
            return {
                bg: 'bg-[#f5f3ff]',
                hexBg: '#f5f3ff',
                border: 'border-l-[3.5px] border-[#8b5cf6]',
                text: 'text-[#6b21a8]',
                dot: 'bg-[#8b5cf6]',
                label: 'In Treatment',
            };
        case 'needs_reschedule':
        case 'reschedule':
            return {
                bg: 'bg-[#fff7ed]',
                hexBg: '#fff7ed',
                border: 'border-l-[3.5px] border-[#f97316]',
                text: 'text-[#9a3412]',
                dot: 'bg-[#f97316]',
                label: 'Needs Reschedule',
            };
        case 'completed':
            return {
                bg: 'bg-[#ecfeff]',
                hexBg: '#ecfeff',
                border: 'border-l-[3.5px] border-[#06b6d4]',
                text: 'text-[#0e7490]',
                dot: 'bg-[#06b6d4]',
                label: 'Completed',
            };
        case 'cancelled':
            return {
                bg: 'bg-[#f8fafc]',
                hexBg: '#f8fafc',
                border: 'border-l-[3.5px] border-[#94a3b8]',
                text: 'text-[#64748b] line-through',
                dot: 'bg-[#94a3b8]',
                label: 'Cancelled',
            };
        case 'no_show':
            return {
                bg: 'bg-[#fef2f2]',
                hexBg: '#fef2f2',
                border: 'border-l-[3.5px] border-[#ef4444]',
                text: 'text-[#991b1b]',
                dot: 'bg-[#ef4444]',
                label: 'No-Show',
            };
        case 'scheduled':
        default:
            return {
                bg: 'bg-[#fef9c3]',
                hexBg: '#fef9c3',
                border: 'border-l-[3.5px] border-[#f59e0b]',
                text: 'text-[#92400e]',
                dot: 'bg-[#f59e0b]',
                label: 'Pending Confirmation',
            };
    }
};

export const getStatusHexColor = (status?: string): string => {
    switch (status) {
        case 'pending_confirmation':
        case 'pending':
        case 'scheduled':
            return '#f59e0b';
        case 'confirmed':
            return '#10b981';
        case 'checked_in':
        case 'waiting':
        case 'arrived':
        case 'seated':
            return '#0284c7';
        case 'in_progress':
        case 'in_treatment':
        case 'in_chair':
        case 'started':
            return '#8b5cf6';
        case 'needs_reschedule':
        case 'reschedule':
            return '#f97316';
        case 'completed':
            return '#06b6d4';
        case 'cancelled':
        case 'transferred':
            return '#94a3b8';
        case 'no_show':
            return '#ef4444';
        default:
            return '#f59e0b';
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
    isShort = false,
    isDenseDay = false,
    onOpenConcurrentPopover,
}) => {
    const ext = event.extendedProps;
    const status = ext?.status || 'scheduled';
    const styling = getStatusColorClasses(status);
    const statusColor = getStatusHexColor(status);
    const timeLabel = formatAppointmentTimeRange(ext) || ext?.time_label || '';
    const durationMinutes = resolveAppointmentDurationMinutes(ext);
    const durationShort = formatDurationShort(durationMinutes);
    const isCompactBlock = isShort || (durationMinutes !== null && durationMinutes <= 45);
    const patientName = ext?.patient_name || event.title;
    const dentistName = ext?.dentist_name || '';
    const chartNumber = ext?.patient_chart_number;
    const remainingCount = ext?._remainingCount ?? 0;
    const allConcurrent = ext?._allAppointments ?? [];

    const parsedName = React.useMemo(() => {
        if (!patientName) return { lastName: '', firstName: '' };
        if (patientName.includes(',')) {
            const [last, first] = patientName.split(',').map((s) => s.trim());
            return { lastName: last || '', firstName: first || '' };
        }
        const parts = patientName.trim().split(/\s+/);
        if (parts.length > 1) {
            return {
                lastName: parts[parts.length - 1],
                firstName: parts.slice(0, parts.length - 1).join(' '),
            };
        }
        return { lastName: patientName, firstName: '' };
    }, [patientName]);

    // 1. Month View (dayGridMonth): Google-like clean name-only compact chips/rows
    // Shows patient name only with colored status left border. No bullet dot or extra badges.
    if (viewType === 'dayGridMonth') {
        return (
            <div
                data-testid="calendar-event-chip"
                data-appointment-id={ext?.id}
                data-view-type="dayGridMonth"
                className="flex w-full cursor-pointer items-center overflow-hidden py-0.5 select-none"
                title={`${patientName} (${dentistName}) - ${styling.label}`}
            >
                {/* Clean, compact chip row with status accent left border and patient name only */}
                <div
                    className={`flex w-full items-center overflow-hidden rounded px-1.5 py-0.5 text-left text-xs transition-opacity hover:opacity-90 shadow-2xs ${styling.bg} ${styling.border}`}
                    style={{ backgroundColor: styling.hexBg, borderLeftColor: statusColor }}
                >
                    <span className="truncate text-[11px] font-semibold leading-tight text-slate-800">
                        {patientName}
                    </span>
                    {timeLabel && <span className="sr-only">{timeLabel}</span>}
                </div>
            </div>
        );
    }

    // 2. Agenda / List View (listWeek): Exact Legacy V1 Parity
    // Clean hospital/clinic list row: 108px Time range on left + white content card with status left stripe
    if (viewType === 'listWeek') {
        const isOpenTime = ext?.scheduling_type === 'open_time';
        const statusColor = getStatusHexColor(status);
        const procedureLabel = ext?.purpose || ext?.notes || '';
        const procedureIcon = getProcedureIconClass(procedureLabel || dentistName);
        const purposeText = procedureLabel || (dentistName ? `Dr. ${dentistName.replace(/^(?:dr\.?\s+)+/i, '').trim()}` : 'Dental Visit');

        return (
            <div
                data-testid="calendar-event-chip"
                data-appointment-id={ext?.id}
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
                        {dentistName && procedureLabel && (
                            <span className="hidden text-[11px] text-slate-400 sm:inline">
                                • {dentistName}
                            </span>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // 3. TimeGrid Week / Day View: Clean Google Calendar format
    // On Desktop: Full-height cards with Patient Name, Time/Procedure subtitle, and status.
    // On Mobile: Clean vertical Google Calendar blocks displaying LastName (prominent) and
    // FirstName/Time (secondary), with concurrent counter badge and tap-to-bottom-sheet.
    const isOpenTime = ext?.scheduling_type === 'open_time';

    // Open-Time Lane Appointments in TimeGrid (All-Day row)
    if (isOpenTime) {
        return (
            <div
                data-testid="calendar-open-time-chip"
                data-appointment-id={ext?.id}
                data-view-type={viewType || 'timeGrid'}
                className="flex h-full w-full items-center overflow-hidden select-none"
                title={`${patientName} (${dentistName}) - Open Time`}
                onClick={(e) => {
                    if (
                        typeof window !== 'undefined' &&
                        window.innerWidth < 768 &&
                        (viewType === 'timeGridWeek' || viewType === 'timeGrid')
                    ) {
                        e.stopPropagation();
                        e.preventDefault();
                        if (onOpenConcurrentPopover) {
                            const appts = ext ? [ext as CalendarEventProps] : [];
                            const dateStr = ext?.appointment_day
                                ? new Date(`${ext.appointment_day}T00:00:00`).toLocaleDateString(
                                    'en-US',
                                    { weekday: 'short', month: 'short', day: 'numeric' }
                                )
                                : '';
                            onOpenConcurrentPopover(e, appts, dateStr ? `${dateStr} • Open Time` : 'Open Time');
                        }
                    }
                }}
            >
                <div
                    className={`flex h-full w-full items-center justify-between gap-1 overflow-hidden rounded-[4px] md:rounded-md px-1 md:px-1.5 py-0.5 shadow-2xs border-l-[3px] md:border-l-[3.5px] transition-all hover:shadow-xs cursor-pointer ${styling.bg} ${styling.border}`}
                    style={{ backgroundColor: styling.hexBg, borderLeftColor: statusColor }}
                >
                    {/* Desktop: OPEN badge + full patient name */}
                    <div className="hidden md:flex items-center gap-1.5 min-w-0">
                        <span className="shrink-0 rounded bg-sky-200/90 px-1 py-0.2 text-[8px] font-black uppercase text-sky-800 leading-none">
                            Open
                        </span>
                        <span className="truncate text-xs font-bold leading-tight text-slate-900 min-w-0">
                            {patientName}
                        </span>
                    </div>

                    {/* Mobile: Clean compact patient last name */}
                    <div className="flex md:hidden items-center gap-0.5 min-w-0 w-full">
                        <span className="truncate text-[8.5px] min-[360px]:text-[9px] font-extrabold tracking-tight text-slate-900 min-w-0">
                            {parsedName.lastName || patientName}
                        </span>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div
            data-testid="calendar-event-chip"
            data-appointment-id={ext?.id}
            data-view-type={viewType || 'timeGrid'}
            className="flex h-full w-full flex-col justify-between gap-0.5 overflow-hidden select-none"
            title={`${patientName} (${dentistName}) - ${styling.label}${remainingCount > 0 ? ` (+${remainingCount} more at this slot)` : ''}`}
        >
            {/* Primary Appointment Card: Clean, modern Google Calendar block */}
            <div
                onClick={(e) => {
                    if (
                        typeof window !== 'undefined' &&
                        window.innerWidth < 768 &&
                        viewType === 'timeGridWeek' &&
                        remainingCount > 0 &&
                        onOpenConcurrentPopover
                    ) {
                        e.stopPropagation();
                        e.preventDefault();
                        const appts =
                            allConcurrent.length > 0
                                ? allConcurrent
                                : ext
                                    ? [ext as CalendarEventProps]
                                    : [];
                        const dateStr = ext?.appointment_day
                            ? new Date(`${ext.appointment_day}T00:00:00`).toLocaleDateString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                            })
                            : '';
                        const timeStr = isOpenTime ? 'Open Time' : timeLabel || 'Scheduled';
                        onOpenConcurrentPopover(e, appts, dateStr ? `${dateStr} • ${timeStr}` : timeStr);
                    }
                }}
                className={`flex min-h-0 flex-1 flex-col overflow-hidden rounded-[5px] md:rounded-md ${isCompactBlock || isDenseDay ? 'px-1 py-0.5 md:px-1.5' : 'p-1 md:p-1.5'
                    } border-[1.5px] border-white ring-1 ring-slate-900/12 shadow-[0_1px_2px_rgba(15,23,42,0.08)] border-l-[3.5px] transition-all hover:shadow-sm cursor-pointer ${styling.bg} ${styling.border}`}
                style={{ backgroundColor: styling.hexBg, borderLeftColor: statusColor }}
            >
                {/* Desktop / Tablet Layout (>= 768px): Google Calendar Full Card Format */}
                <div className="hidden md:flex flex-col h-full justify-between min-w-0 w-full">
                    {isCompactBlock ? (
                        <div className="flex items-center gap-1.5 min-w-0 w-full leading-tight">
                            <span className="truncate shrink-0 max-w-[65%] text-[11px] font-bold text-slate-900">
                                {patientName}
                            </span>
                            <span className="truncate min-w-0 text-[10px] font-medium text-slate-600 tabular-nums">
                                {timeLabel || 'Scheduled'}
                            </span>
                        </div>
                    ) : (
                        <>
                            <div className="flex flex-col min-w-0 w-full">
                                <div className="flex w-full items-center justify-between gap-1 leading-tight min-w-0">
                                    <span className="truncate text-xs font-bold leading-snug text-slate-900 min-w-0">
                                        {patientName}
                                    </span>
                                    {remainingCount > 0 && (
                                        <span
                                            data-testid="concurrent-slot-badge-desktop"
                                            className="shrink-0 rounded-full bg-[#122a50] px-1.5 py-0.2 text-[8.5px] font-black text-white leading-none shadow-2xs"
                                            aria-label={`+${remainingCount} more`}
                                        >
                                            +{remainingCount}
                                        </span>
                                    )}
                                </div>
                                {/* Google Calendar Time & Procedure Subtitle */}
                                <div className="flex items-center gap-1 text-[10.5px] text-slate-600 font-medium truncate mt-0.5 leading-tight">
                                    <span>{timeLabel || 'Scheduled'}</span>
                                    {durationShort && <span className="shrink-0 font-semibold text-[#0d9488]">({durationShort})</span>}
                                    {(ext?.purpose || ext?.notes) && <span className="truncate text-slate-400">• {ext?.purpose || ext?.notes}</span>}
                                </div>
                            </div>

                            {/* Footer Row: Dentist and Status Tag */}
                            <div className="mt-auto hidden min-[1100px]:flex items-center justify-between pt-0.5 text-[9.5px] leading-none">
                                <span className="truncate text-slate-500 font-medium">{dentistName}</span>
                                <span className={`rounded-full px-1.5 py-0.2 text-[8px] font-extrabold uppercase tracking-tight ${styling.bg} ${styling.text}`}>
                                    {styling.label}
                                </span>
                            </div>
                        </>
                    )}
                </div>

                {/* Mobile Layout (< 768px): Readable Day View TimeGrid vs Dense Multi-Col vs Compact Week View */}
                {viewType === 'timeGridDay' ? (
                    <div className="flex md:hidden flex-col justify-between h-full w-full min-w-0 overflow-hidden leading-tight">
                        {isCompactBlock || isDenseDay ? (
                            <div className="flex flex-col justify-start min-w-0 w-full leading-tight">
                                <span className="truncate text-[10px] font-bold text-slate-900 block leading-tight">
                                    {parsedName.lastName || patientName}
                                </span>
                                <span className="truncate text-[8.5px] font-semibold text-slate-600 tabular-nums block leading-tight mt-0.5">
                                    {timeLabel
                                        ? timeLabel
                                            .replace(/:00\s?/g, '')
                                            .replace(/\s?([AP]M)/g, (_m, p: string) => p.charAt(0).toLowerCase())
                                        : ''}
                                    {isDenseDay && durationShort ? ` (${durationShort})` : ''}
                                </span>
                            </div>
                        ) : (
                            <>
                                <div className="flex flex-col min-w-0 w-full overflow-hidden">
                                    <span className="truncate text-[11px] font-bold text-slate-900 leading-tight block">
                                        {patientName}
                                    </span>
                                    <span className="truncate text-[9.5px] font-medium text-slate-600 leading-tight block mt-0.5 tabular-nums">
                                        {timeLabel ? timeLabel.replace(/:00/g, '') : 'Scheduled'}
                                        {durationShort ? ` (${durationShort})` : ''}
                                    </span>
                                </div>
                                {dentistName && (
                                    <div className="mt-auto flex items-center justify-between gap-1 pt-0.5 text-[9px] leading-none">
                                        <span className="truncate text-slate-500 font-medium">{dentistName}</span>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                ) : (
                    <div className="flex md:hidden flex-col justify-between h-full w-full min-w-0 overflow-hidden leading-tight">
                        <div className="flex flex-col min-w-0 w-full overflow-hidden">
                            {/* Last Name (Primary / Bold) */}
                            <span className="truncate text-[8.5px] min-[360px]:text-[9px] font-extrabold tracking-tight text-slate-900 leading-[1.1] block">
                                {parsedName.lastName || patientName}
                            </span>
                            {/* Time or Procedure (Secondary) */}
                            <span className="truncate text-[7.5px] min-[360px]:text-[8px] font-bold text-slate-500 leading-[1.1] block mt-0.5">
                                {timeLabel ? timeLabel.replace(':00', '') : (isOpenTime ? 'Open' : '')}
                            </span>
                        </div>

                        {/* Concurrent Indicator Badge on Mobile */}
                        {remainingCount > 0 && (
                            <div className="flex w-full items-center justify-end mt-auto pt-0.5">
                                <span
                                    data-testid="concurrent-slot-badge"
                                    className="shrink-0 rounded-full bg-[#122a50] px-1 py-0.2 text-[7px] font-black text-white leading-none shadow-2xs"
                                    aria-label={`+${remainingCount} more`}
                                >
                                    +{remainingCount}
                                </span>
                            </div>
                        )}
                    </div>
                )}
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
