import React, { useMemo, useState } from 'react';
import type { CalendarAppointment } from '../Calendar';
import {
    CalendarEventProps,
    getStatusColorClasses,
    getStatusHexColor,
} from './AppointmentEvent';

export interface MobileAgendaViewProps {
    activeDate: string; // "YYYY-MM-DD"
    onSelectDate: (dateStr: string) => void;
    onPrevDay: () => void;
    onNextDay: () => void;
    onToday: () => void;
    appointments: CalendarAppointment[];
    effectiveCanCreate: boolean;
    effectiveReadOnly: boolean;
    onNewAppointment: (slot?: string) => void;
    onEventSelect: (appointment: CalendarEventProps) => void;
    appointmentDates?: string[];
    onSwitchToMonth?: () => void;
}

function addDaysToDateStr(dateStr: string, days: number): string {
    const parts = dateStr.split('-').map(Number);
    const y = parts[0];
    const m = parts[1];
    const d = parts[2];
    if (!y || !m || !d) return dateStr;
    const date = new Date(y, m - 1, d);
    date.setDate(date.getDate() + days);
    const ny = date.getFullYear();
    const nm = String(date.getMonth() + 1).padStart(2, '0');
    const nd = String(date.getDate()).padStart(2, '0');
    return `${ny}-${nm}-${nd}`;
}

function parseDateComponents(dateStr: string) {
    const parts = dateStr.split('-').map(Number);
    const y = parts[0];
    const m = parts[1];
    const d = parts[2];
    if (!y || !m || !d) {
        return {
            weekdayLong: '',
            weekdayShort: '',
            monthShort: '',
            dayNum: 1,
            fullDateLabel: dateStr,
        };
    }
    const dateObj = new Date(y, m - 1, d);
    return {
        weekdayLong: dateObj.toLocaleDateString('en-US', { weekday: 'long' }),
        weekdayShort: dateObj.toLocaleDateString('en-US', { weekday: 'short' }),
        monthShort: dateObj.toLocaleDateString('en-US', { month: 'short' }),
        dayNum: dateObj.getDate(),
        fullDateLabel: dateObj.toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        }),
    };
}

export const MobileAgendaView: React.FC<MobileAgendaViewProps> = ({
    activeDate,
    onSelectDate,
    onPrevDay,
    onNextDay,
    onToday,
    appointments,
    effectiveCanCreate,
    effectiveReadOnly,
    onNewAppointment,
    onEventSelect,
    appointmentDates = [],
    onSwitchToMonth,
}) => {
    const [viewMode, setViewMode] = useState<'agenda' | 'week_list'>('agenda');

    const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

    const appointmentDaysSet = useMemo(() => {
        const set = new Set<string>(appointmentDates);
        for (const a of appointments) {
            const day =
                a.appointment_day ||
                (a.scheduled_start_at ? a.scheduled_start_at.slice(0, 10) : '') ||
                (a.start ? a.start.slice(0, 10) : '');
            if (day) {
                set.add(day);
            }
        }
        return set;
    }, [appointmentDates, appointments]);

    // 7-day strip around activeDate [-3, -2, -1, 0, 1, 2, 3]
    const sevenDayStrip = useMemo(() => {
        const offsets = [-3, -2, -1, 0, 1, 2, 3];
        return offsets.map((offset) => {
            const dateStr = addDaysToDateStr(activeDate, offset);
            const comps = parseDateComponents(dateStr);
            const isToday = dateStr === todayIso;
            const isSelected = dateStr === activeDate;
            const hasAppointments = appointmentDaysSet.has(dateStr);
            return {
                dateStr,
                comps,
                isToday,
                isSelected,
                hasAppointments,
            };
        });
    }, [activeDate, todayIso, appointmentDaysSet]);

    const activeComps = useMemo(() => parseDateComponents(activeDate), [activeDate]);

    // Sorted appointments for a specific day
    const getAppointmentsForDay = (targetDay: string) => {
        return appointments
            .filter((a) => {
                const s =
                    a.appointment_day ||
                    (a.scheduled_start_at ? a.scheduled_start_at.slice(0, 10) : '') ||
                    (a.start ? a.start.slice(0, 10) : '');
                return s === targetDay;
            })
            .sort((a, b) => {
                if (a.scheduling_type === 'open_time' && b.scheduling_type !== 'open_time') return -1;
                if (a.scheduling_type !== 'open_time' && b.scheduling_type === 'open_time') return 1;
                const timeA = a.scheduled_start_at || a.start || `${a.appointment_day}T00:00:00`;
                const timeB = b.scheduled_start_at || b.start || `${b.appointment_day}T00:00:00`;
                return timeA.localeCompare(timeB);
            });
    };

    const dayAppointments = useMemo(
        () => getAppointmentsForDay(activeDate),
        [appointments, activeDate]
    );

    const renderAppointmentCard = (appt: CalendarAppointment) => {
        const styling = getStatusColorClasses(appt.status);
        const statusHex = getStatusHexColor(appt.status);
        const isOpenTime = appt.scheduling_type === 'open_time';
        const isWalkIn = appt.scheduling_type === 'walk_in';

        const openAppt = () => {
            onEventSelect({
                id: appt.id,
                patient_id: appt.patient_id,
                patient_name: appt.patient_name,
                patient_chart_number: appt.patient_chart_number,
                dentist_user_id: appt.dentist_user_id,
                dentist_name: appt.dentist_name,
                dentist_specialization: appt.dentist_specialization,
                dentist_queue_status: appt.dentist_queue_status,
                scheduling_type: appt.scheduling_type,
                purpose: appt.purpose,
                time_label: appt.time_label,
                status: appt.status,
                revision: appt.revision,
                appointment_day: appt.appointment_day,
                notes: appt.notes,
                scheduled_start_at: appt.scheduled_start_at,
                scheduled_end_at: appt.scheduled_end_at,
            });
        };

        return (
            <div
                key={appt.id}
                data-testid={`mobile-agenda-card-${appt.id}`}
                onClick={openAppt}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openAppt();
                    }
                }}
                className="mobile-appt-card group relative flex flex-col gap-2 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs transition-all active:scale-[0.98] cursor-pointer hover:border-slate-300"
                style={{ borderLeft: `4px solid ${statusHex}` }}
                role="button"
                tabIndex={0}
                aria-label={`Appointment for ${appt.patient_name} at ${isOpenTime ? 'Open Time' : appt.time_label}`}
            >
                {/* Secondary backwards-compatible testid wrapper */}
                <span data-testid={`mobile-day-card-${appt.id}`} className="sr-only">
                    {appt.patient_name}
                </span>

                {/* Top Row: Time column + Scheduling pill + Status badge */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800">
                            <i className="bi bi-clock text-[11px] text-[#0d9488]" aria-hidden="true" />
                            <span>{isOpenTime ? 'Open Time' : (appt.time_label || 'Scheduled')}</span>
                        </span>
                        {!isOpenTime && (appt.time_label || '').trim().toLowerCase() !== 'open time' && (
                            <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600 uppercase tracking-tight">
                                {isWalkIn ? 'Walk-In' : 'Fixed 1h'}
                            </span>
                        )}
                    </div>

                    <span
                        className={`inline-flex items-center justify-center rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-tight text-center ${styling.bg} ${styling.text}`}
                    >
                        {styling.label}
                    </span>
                </div>

                {/* Middle: Full Patient Name (Never truncated to 2 letters!) */}
                <div className="space-y-0.5 text-left">
                    <div className="flex items-baseline gap-2 flex-wrap">
                        <h4 className="text-sm font-bold text-[#122a50] leading-snug break-words">
                            {appt.patient_name}
                        </h4>
                        {appt.patient_chart_number && (
                            <span className="font-mono text-[11px] text-slate-500 bg-slate-100 border border-slate-200 rounded px-1.5 py-0.2">
                                #{appt.patient_chart_number}
                            </span>
                        )}
                    </div>
                    {(appt.purpose || appt.notes) && (
                        <p className="text-xs text-slate-600 line-clamp-2">
                            {appt.purpose || appt.notes}
                        </p>
                    )}
                </div>

                {/* Bottom Row: Doctor & Details hint */}
                <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs text-slate-600">
                    <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <i className="bi bi-person-badge text-slate-400" aria-hidden="true" />
                        <span className="truncate font-medium">{appt.dentist_name || 'Assigned Doctor'}</span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0d9488] shrink-0">
                        <span>Details</span>
                        <i className="bi bi-chevron-right text-[10px]" aria-hidden="true" />
                    </span>
                </div>
            </div>
        );
    };

    return (
        <div
            data-testid="mobile-calendar-agenda"
            className="flex min-w-0 min-h-0 flex-1 flex-col overflow-y-auto bg-slate-50 md:hidden"
        >
            {/* Top Compact Date Bar */}
            <div className="sticky top-0 z-20 flex shrink-0 flex-col border-b border-slate-200 bg-white/95 backdrop-blur-xs shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-1.5 px-3 py-2">
                    {/* Previous / Today / Next Date Navigation Controls */}
                    <div className="flex items-center gap-1 shrink-0">
                        <button
                            type="button"
                            onClick={onPrevDay}
                            aria-label="Previous day"
                            title="Previous Day"
                            className="inline-flex min-h-[44px] min-w-[34px] sm:min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95 transition-all shadow-2xs"
                        >
                            <i className="bi bi-chevron-left text-base" aria-hidden="true" />
                        </button>
                        <button
                            type="button"
                            onClick={onToday}
                            aria-label="Jump to today"
                            title="Today"
                            className="inline-flex min-h-[44px] whitespace-nowrap cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 sm:px-3 text-xs font-bold text-[#122a50] hover:bg-slate-50 active:scale-95 transition-all shadow-2xs"
                        >
                            Today
                        </button>
                        <button
                            type="button"
                            onClick={onNextDay}
                            aria-label="Next day"
                            title="Next Day"
                            className="inline-flex min-h-[44px] min-w-[34px] sm:min-w-[44px] cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 active:scale-95 transition-all shadow-2xs"
                        >
                            <i className="bi bi-chevron-right text-base" aria-hidden="true" />
                        </button>
                    </div>

                    {/* View switcher pill (Day | Agenda | Month) */}
                    <div className="flex items-center shrink-0 rounded-xl bg-slate-100 p-0.5 sm:p-1 border border-slate-200">
                        <button
                            type="button"
                            onClick={() => setViewMode('agenda')}
                            className={[
                                'min-h-[34px] px-2 sm:px-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer',
                                viewMode === 'agenda'
                                    ? 'bg-white text-[#122a50] shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                        >
                            Day
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('week_list')}
                            className={[
                                'min-h-[34px] px-2 sm:px-2.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer',
                                viewMode === 'week_list'
                                    ? 'bg-white text-[#122a50] shadow-2xs'
                                    : 'text-slate-600 hover:text-slate-900',
                            ].join(' ')}
                        >
                            Agenda
                        </button>
                        {onSwitchToMonth && (
                            <button
                                type="button"
                                onClick={onSwitchToMonth}
                                className="min-h-[34px] px-2 sm:px-2.5 rounded-lg text-xs font-bold whitespace-nowrap text-slate-600 hover:text-slate-900 transition-all cursor-pointer"
                                aria-label="Switch to Month View"
                            >
                                Month
                            </button>
                        )}
                    </div>

                    {/* Book CTA (Single plus icon + Book text, never clipped) */}
                    {effectiveCanCreate && !effectiveReadOnly && (
                        <button
                            type="button"
                            data-testid="mobile-agenda-book-btn"
                            onClick={() => onNewAppointment(`${activeDate}T09:00:00`)}
                            className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap cursor-pointer items-center gap-1 rounded-xl bg-[#122a50] px-2.5 sm:px-3 text-xs font-bold text-[#c5a059] shadow-xs hover:bg-[#0e2238] active:scale-95 transition-all"
                            aria-label="Book new appointment"
                        >
                            <i className="bi bi-plus-lg text-xs" aria-hidden="true" />
                            <span>Book</span>
                        </button>
                    )}
                </div>

                {/* Horizontally scrollable 7-day date strip */}
                <div
                    data-testid="mobile-agenda-day-strip"
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar px-3 py-2 bg-slate-50 border-t border-slate-100"
                >
                    {sevenDayStrip.map((item) => (
                        <button
                            key={item.dateStr}
                            type="button"
                            data-testid={`mobile-agenda-day-${item.dateStr}`}
                            onClick={() => onSelectDate(item.dateStr)}
                            className={[
                                'relative flex min-w-[50px] min-h-[58px] shrink-0 cursor-pointer flex-col items-center justify-center rounded-2xl p-1.5 transition-all active:scale-95',
                                item.isSelected
                                    ? 'bg-[#122a50] text-white shadow-md ring-2 ring-[#0d9488]/40 scale-105'
                                    : item.isToday
                                    ? 'bg-white text-[#122a50] border-2 border-[#c5a059]'
                                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100',
                            ].join(' ')}
                            aria-label={`Select ${item.comps.fullDateLabel}`}
                        >
                            <span
                                className={[
                                    'text-[10px] font-bold uppercase tracking-wider',
                                    item.isSelected
                                        ? 'text-[#c5a059]'
                                        : item.isToday
                                        ? 'text-amber-700'
                                        : 'text-slate-500',
                                ].join(' ')}
                            >
                                {item.comps.weekdayShort}
                            </span>
                            <span className="text-base font-extrabold leading-tight">
                                {item.comps.dayNum}
                            </span>
                            {/* Dot indicator when day has appointments */}
                            {item.hasAppointments && (
                                <span
                                    className={[
                                        'mt-0.5 h-1.5 w-1.5 rounded-full',
                                        item.isSelected
                                            ? 'bg-[#c5a059]'
                                            : item.isToday
                                            ? 'bg-amber-600'
                                            : 'bg-[#0d9488]',
                                    ].join(' ')}
                                    aria-hidden="true"
                                />
                            )}
                        </button>
                    ))}
                </div>
            </div>

            {/* Content Area */}
            <div className="flex flex-col gap-3 p-3 pb-24">
                {viewMode === 'agenda' ? (
                    <>
                        {/* Day Header & Appointment Count Subheader */}
                        <div
                            data-testid="mobileDaySubheader"
                            id="mobileDaySubheader"
                            className="flex shrink-0 items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs"
                        >
                            <div className="flex flex-col">
                                <h3
                                    data-testid="mobileSelectedDayTitle"
                                    id="mobileSelectedDayTitle"
                                    className="text-base font-extrabold text-[#122a50] leading-tight"
                                >
                                    {activeDate === todayIso ? 'Today' : activeComps.weekdayLong}
                                </h3>
                                <span
                                    id="mobileSelectedDateSub"
                                    className="text-xs font-medium text-slate-500 mt-0.5"
                                >
                                    {activeComps.fullDateLabel}
                                </span>
                            </div>

                            <span
                                data-testid="mobileApptCountBadge"
                                id="mobileApptCountBadge"
                                className="inline-flex items-center rounded-full bg-[#122a50] px-3 py-1 text-xs font-bold text-white shadow-2xs"
                            >
                                {dayAppointments.length} {dayAppointments.length === 1 ? 'Appointment' : 'Appointments'}
                            </span>
                        </div>

                        {/* Stacked Appointment Cards or Empty State */}
                        {dayAppointments.length === 0 ? (
                            <div
                                data-testid="mobile-agenda-empty"
                                className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-2xs"
                            >
                                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-400 mb-3">
                                    <i className="bi bi-calendar-x text-2xl" aria-hidden="true" />
                                </div>
                                <h4 className="text-sm font-bold text-slate-800">
                                    No appointments scheduled for this day
                                </h4>
                                <p className="text-xs text-slate-500 mt-1 max-w-[240px]">
                                    No patients booked for {activeComps.fullDateLabel}.
                                </p>
                                {effectiveCanCreate && !effectiveReadOnly && (
                                    <button
                                        type="button"
                                        data-testid="mobile-agenda-empty-book-btn"
                                        onClick={() => onNewAppointment(`${activeDate}T09:00:00`)}
                                        className="mt-4 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl bg-[#122a50] px-4 text-xs font-bold text-white shadow-xs hover:bg-[#0e2238] active:scale-95 transition-all"
                                    >
                                        <i className="bi bi-plus-lg text-[#c5a059]" aria-hidden="true" />
                                        <span>Schedule Appointment</span>
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="flex flex-col gap-2.5">
                                {dayAppointments.map(renderAppointmentCard)}
                            </div>
                        )}
                    </>
                ) : (
                    /* Week List Mode: Grouped by day */
                    <div className="flex flex-col gap-4">
                        {sevenDayStrip.map((dayItem) => {
                            const appts = getAppointmentsForDay(dayItem.dateStr);
                            return (
                                <div
                                    key={dayItem.dateStr}
                                    className="flex flex-col gap-2 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xs"
                                >
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                onSelectDate(dayItem.dateStr);
                                                setViewMode('agenda');
                                            }}
                                            className="text-left font-bold text-xs text-[#122a50] hover:underline cursor-pointer"
                                        >
                                            {dayItem.isToday ? 'Today · ' : ''}
                                            {dayItem.comps.fullDateLabel}
                                        </button>
                                        <span className="text-[11px] font-semibold text-slate-500">
                                            {appts.length} {appts.length === 1 ? 'appt' : 'appts'}
                                        </span>
                                    </div>
                                    {appts.length === 0 ? (
                                        <p className="text-xs text-slate-400 py-1 italic">
                                            No appointments scheduled
                                        </p>
                                    ) : (
                                        <div className="flex flex-col gap-2">
                                            {appts.map(renderAppointmentCard)}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};
