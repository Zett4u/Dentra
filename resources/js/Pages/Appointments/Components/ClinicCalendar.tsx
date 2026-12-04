import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import classicThemePlugin from '@fullcalendar/react/themes/classic';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import listPlugin from '@fullcalendar/react/list';
import interactionPlugin from '@fullcalendar/react/interaction';
import {
    CalendarEventProps,
    AppointmentEvent,
    getStatusColorClasses,
    getStatusHexColor,
} from './AppointmentEvent';
import { CalendarViewType } from './CalendarToolbar';
import { useIsMobile } from '@/hooks/useIsMobile';

export interface CalendarHandle {
    today: () => void;
    prev: () => void;
    next: () => void;
    changeView: (view: CalendarViewType) => void;
    getDate: () => Date;
    getTitle: () => string;
    gotoDate: (date: Date | string) => void;
}

export interface CalendarBusinessHoursEntry {
    daysOfWeek: number[];
    startTime: string;
    endTime: string;
}

interface ClinicCalendarProps {
    initialDate?: string;
    selectedDate?: string;
    initialView: CalendarViewType;
    events: CalendarEventProps[];
    branchName?: string;
    slotMinTime?: string;
    slotMaxTime?: string;
    slotDuration?: string;
    businessHoursStart?: string;
    businessHoursEnd?: string;
    businessHours?: CalendarBusinessHoursEntry[] | CalendarBusinessHoursEntry;
    canEdit?: boolean;
    onDateSelect: (dateStr: string) => void;
    onDrillToDay?: (dateStr: string) => void;
    onEventSelect: (event: CalendarEventProps) => void;
    onEventDrop?: (
        event: CalendarEventProps,
        newDateStr: string,
        newSlotStr: string,
        revert: () => void
    ) => void;
    onDatesSet?: (title: string, startStr?: string, endStr?: string, viewType?: string) => void;
}

interface ConcurrentPopoverState {
    x: number;
    y: number;
    slotLabel: string;
    appointments: CalendarEventProps[];
}

interface PendingDropConfirmation {
    appointment: CalendarEventProps;
    newDateStr: string;
    newSlotStr: string;
    formattedNewSchedule: string;
    revert: () => void;
}

const NON_DRAGGABLE_STATUSES = ['completed', 'cancelled'];

interface OverlapClusterSummary {
    maxCols: number;
    peakLabel: string;
    appointments: CalendarEventProps[];
}

function analyzeDayOverlapCluster(events: CalendarEventProps[], targetDate?: string): OverlapClusterSummary {
    if (!targetDate) return { maxCols: 1, peakLabel: '', appointments: [] };
    const entries: Array<{ appt: CalendarEventProps; start: number; end: number }> = [];
    for (const appt of events) {
        if (appt.scheduling_type === 'open_time') continue;
        const day = appt.appointment_day || appt.scheduled_start_at?.slice(0, 10) || '';
        if (day !== targetDate) continue;
        const startRaw = appt.scheduled_start_at || `${day} 09:00:00`;
        const endRaw = appt.scheduled_end_at || `${day} 10:00:00`;
        const startMs = Date.parse(startRaw.replace(' ', 'T'));
        const endMs = Date.parse(endRaw.replace(' ', 'T'));
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            entries.push({ appt, start: startMs, end: endMs });
        }
    }
    if (entries.length <= 1) {
        return {
            maxCols: entries.length || 1,
            peakLabel: '',
            appointments: entries.map((e) => e.appt),
        };
    }

    const points: Array<{ t: number; delta: number }> = [];
    for (const iv of entries) {
        points.push({ t: iv.start, delta: 1 });
        points.push({ t: iv.end, delta: -1 });
    }
    // Boundary-touching intervals (end === start) must close (-1) before opening (+1)
    points.sort((a, b) => (a.t !== b.t ? a.t - b.t : a.delta - b.delta));
    let cur = 0;
    let maxCols = 1;
    let peakTs = entries[0]?.start ?? 0;
    for (const pt of points) {
        cur += pt.delta;
        if (cur > maxCols) {
            maxCols = cur;
            peakTs = pt.t;
        }
    }

    const clusterAppts = entries
        .filter((e) => e.start <= peakTs && e.end > peakTs)
        .sort((a, b) => (a.start !== b.start ? a.start - b.start : b.end - a.end))
        .map((e) => e.appt);

    const fmtHour = (ms: number) =>
        new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(':00 ', ' ');
    const peakLabel = clusterAppts.length > 0 ? `${fmtHour(peakTs)} Overlapping Slots` : '';

    return { maxCols, peakLabel, appointments: clusterAppts };
}

export const ClinicCalendar = forwardRef<CalendarHandle, ClinicCalendarProps>(
    (
        {
            initialDate,
            selectedDate,
            initialView,
            events,
            branchName,
            slotMinTime = '08:00:00',
            slotMaxTime = '18:00:00',
            slotDuration = '01:00:00',
            businessHoursStart = '08:00',
            businessHoursEnd = '18:00',
            businessHours,
            canEdit = true,
            onDateSelect,
            onDrillToDay,
            onEventSelect,
            onEventDrop,
            onDatesSet,
        },
        ref
    ) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const calendarRef = useRef<any>(null);
        const containerRef = useRef<HTMLDivElement | null>(null);
        const gestureGuardRef = useRef({
            active: false,
            startX: 0,
            startY: 0,
            moved: false,
            cancelled: false,
            suppressUntil: 0,
        });
        const [activeViewType, setActiveViewType] = useState<string>(initialView);
        const [concurrentPopover, setConcurrentPopover] = useState<ConcurrentPopoverState | null>(null);
        const [pendingDrop, setPendingDrop] = useState<PendingDropConfirmation | null>(null);

        useImperativeHandle(ref, () => ({
            today: () => {
                calendarRef.current?.getApi().today();
            },
            prev: () => {
                calendarRef.current?.getApi().prev();
            },
            next: () => {
                calendarRef.current?.getApi().next();
            },
            changeView: (view: CalendarViewType) => {
                setActiveViewType(view);
                setConcurrentPopover(null);
                calendarRef.current?.getApi().changeView(view);
            },
            getDate: () => {
                return calendarRef.current?.getApi().getDate() ?? new Date();
            },
            getTitle: () => {
                return calendarRef.current?.getApi().view.title ?? '';
            },
            gotoDate: (date: Date | string) => {
                calendarRef.current?.getApi().gotoDate(date);
            },
        }));

        // Close concurrent popover on Escape or outside click
        useEffect(() => {
            if (!concurrentPopover) return;
            const onKeyDown = (e: KeyboardEvent) => {
                if (e.key === 'Escape') {
                    setConcurrentPopover(null);
                }
            };
            window.addEventListener('keydown', onKeyDown);
            return () => window.removeEventListener('keydown', onKeyDown);
        }, [concurrentPopover]);

        // Differentiate intentional taps from scroll/swipe/cancel gestures so scrolling never triggers dateClick or eventClick
        useEffect(() => {
            const el = containerRef.current;
            if (!el) return;

            const MOVEMENT_THRESHOLD_PX = 10;
            const SUPPRESS_MS = 450;

            const resetGesture = (x = 0, y = 0, active = false) => {
                gestureGuardRef.current = {
                    active,
                    startX: x,
                    startY: y,
                    moved: false,
                    cancelled: false,
                    suppressUntil: 0,
                };
            };

            const markMoved = (x?: number, y?: number) => {
                const g = gestureGuardRef.current;
                if (!g.active || g.moved) return;
                if (x === undefined || y === undefined || Math.hypot(x - g.startX, y - g.startY) > MOVEMENT_THRESHOLD_PX) {
                    g.moved = true;
                }
            };

            const finishGesture = (cancelled: boolean) => {
                const g = gestureGuardRef.current;
                g.active = false;
                if (cancelled) g.cancelled = true;
                if (g.moved || g.cancelled) {
                    g.suppressUntil = Date.now() + SUPPRESS_MS;
                }
            };

            const onPointerDown = (e: PointerEvent) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                resetGesture(e.clientX, e.clientY, true);
            };
            const onPointerMove = (e: PointerEvent) => markMoved(e.clientX, e.clientY);
            const onPointerUp = () => finishGesture(false);
            const onPointerCancel = () => finishGesture(true);

            const onTouchStart = (e: TouchEvent) => {
                if (e.touches.length !== 1) {
                    gestureGuardRef.current.active = false;
                    gestureGuardRef.current.cancelled = true;
                    gestureGuardRef.current.suppressUntil = Date.now() + SUPPRESS_MS;
                    return;
                }
                const t = e.touches[0];
                if (t) resetGesture(t.clientX, t.clientY, true);
            };
            const onTouchMove = (e: TouchEvent) => {
                const t = e.touches[0];
                if (t) markMoved(t.clientX, t.clientY);
            };
            const onTouchEnd = () => finishGesture(false);
            const onTouchCancel = () => finishGesture(true);
            const onScrollCapture = () => {
                gestureGuardRef.current.moved = true;
                gestureGuardRef.current.suppressUntil = Date.now() + SUPPRESS_MS;
            };
            const onKeyDown = () => resetGesture(0, 0, false);

            el.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
            el.addEventListener('pointermove', onPointerMove, { capture: true, passive: true });
            el.addEventListener('pointerup', onPointerUp, { capture: true, passive: true });
            el.addEventListener('pointercancel', onPointerCancel, { capture: true, passive: true });
            el.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
            el.addEventListener('touchmove', onTouchMove, { capture: true, passive: true });
            el.addEventListener('touchend', onTouchEnd, { capture: true, passive: true });
            el.addEventListener('touchcancel', onTouchCancel, { capture: true, passive: true });
            el.addEventListener('scroll', onScrollCapture, { capture: true, passive: true });
            el.addEventListener('keydown', onKeyDown, { capture: true, passive: true });

            return () => {
                el.removeEventListener('pointerdown', onPointerDown, true);
                el.removeEventListener('pointermove', onPointerMove, true);
                el.removeEventListener('pointerup', onPointerUp, true);
                el.removeEventListener('pointercancel', onPointerCancel, true);
                el.removeEventListener('touchstart', onTouchStart, true);
                el.removeEventListener('touchmove', onTouchMove, true);
                el.removeEventListener('touchend', onTouchEnd, true);
                el.removeEventListener('touchcancel', onTouchCancel, true);
                el.removeEventListener('scroll', onScrollCapture, true);
                el.removeEventListener('keydown', onKeyDown, true);
            };
        }, []);

        const isGestureSuppressed = () => {
            const g = gestureGuardRef.current;
            return g.moved || g.cancelled || Date.now() < g.suppressUntil;
        };

        // Auto-contain FullCalendar Month View overflow popover within viewport bounds
        useEffect(() => {
            if (typeof window === 'undefined') return;

            const clampPopover = () => {
                const popover = document.querySelector<HTMLElement>(
                    '.fc-popover, .fc-dentra-popover, div[role="dialog"][data-date]'
                );
                if (!popover) return;
                const rect = popover.getBoundingClientRect();
                const overflowY = rect.bottom - (window.innerHeight - 16);
                if (overflowY > 0) {
                    const currentTop = parseFloat(popover.style.top || '0');
                    if (!isNaN(currentTop)) {
                        popover.style.top = `${Math.max(16, currentTop - overflowY)}px`;
                    }
                }
                const overflowX = rect.right - (window.innerWidth - 16);
                if (overflowX > 0) {
                    const currentLeft = parseFloat(popover.style.left || '0');
                    if (!isNaN(currentLeft)) {
                        popover.style.left = `${Math.max(16, currentLeft - overflowX)}px`;
                    }
                }
            };

            const observer = new MutationObserver(() => {
                clampPopover();
            });

            observer.observe(document.body, { childList: true, subtree: true });
            window.addEventListener('resize', clampPopover);
            return () => {
                observer.disconnect();
                window.removeEventListener('resize', clampPopover);
            };
        }, []);

        const handleOpenConcurrentPopover = (
            e: React.MouseEvent<HTMLElement>,
            appointments: CalendarEventProps[],
            slotLabel: string
        ) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const popoverWidth = 290;
            const estimatedHeight = Math.min(340, 56 + appointments.length * 64);

            let left = rect.left + rect.width / 2 - popoverWidth / 2;
            let top = rect.bottom + 6;

            if (rect && rect.width > 0 && typeof window !== 'undefined') {
                left = rect.left + rect.width / 2 - popoverWidth / 2;
                top = rect.bottom + 6;
                if (left + popoverWidth > window.innerWidth - 12) {
                    left = window.innerWidth - popoverWidth - 12;
                }
                if (left < 12) {
                    left = 12;
                }
                if (top + estimatedHeight > window.innerHeight - 12) {
                    top = Math.max(12, rect.top - estimatedHeight - 6);
                }
            }

            setConcurrentPopover({
                x: left,
                y: top,
                slotLabel,
                appointments,
            });
        };

        // Transform backend appointments directly to FullCalendar events.
        // Every appointment passes individually with authoritative start/end timestamps so FullCalendar v7
        // TimeGrid natively positions simultaneous, nested, and partially overlapping intervals side-by-side / cascading.
        const formattedEvents = useMemo(() => {
            return events.map((appt) => {
                const isOpenTime = appt.scheduling_type === 'open_time';
                const isDraggable =
                    !isOpenTime &&
                    canEdit &&
                    !NON_DRAGGABLE_STATUSES.includes((appt.status || '').toLowerCase());
                const startStr = appt.scheduled_start_at
                    ? appt.scheduled_start_at.replace(' ', 'T')
                    : `${appt.appointment_day}T09:00:00`;
                const endStr = appt.scheduled_end_at
                    ? appt.scheduled_end_at.replace(' ', 'T')
                    : `${appt.appointment_day}T10:00:00`;

                return {
                    id: String(appt.id),
                    title: `${appt.patient_name} (${appt.dentist_name})`,
                    start: isOpenTime ? (appt.appointment_day || startStr.slice(0, 10)) : startStr,
                    end: isOpenTime ? undefined : endStr,
                    allDay: isOpenTime,
                    editable: isDraggable,
                    startEditable: isDraggable,
                    durationEditable: false,
                    extendedProps: {
                        ...appt,
                        _remainingCount: 0,
                        _allAppointments: [appt],
                    },
                };
            });
        }, [events, canEdit]);

        const isMobile = useIsMobile();
        const dayTargetDate = selectedDate || initialDate;
        const overlapCluster = useMemo(
            () => (activeViewType === 'timeGridDay' ? analyzeDayOverlapCluster(events, dayTargetDate) : { maxCols: 1, peakLabel: '', appointments: [] }),
            [events, activeViewType, dayTargetDate]
        );
        const maxDayOverlap = overlapCluster.maxCols;
        // Fit 1-5 simultaneous columns natively inside mobile viewports with zero horizontal panning;
        // only fall back to controlled horizontal scrolling on extreme 6+ concurrency.
        const enableMobileDayHorizontalScroll = activeViewType === 'timeGridDay' && maxDayOverlap >= 6;
        const isDenseMobileDay = isMobile && activeViewType === 'timeGridDay' && maxDayOverlap >= 4;
        const containerStyle = useMemo(
            () =>
                enableMobileDayHorizontalScroll
                    ? ({ '--dentra-day-grid-min-width': `${maxDayOverlap * 68 + 48}px` } as React.CSSProperties)
                    : undefined,
            [enableMobileDayHorizontalScroll, maxDayOverlap]
        );

        return (
            <div
                ref={containerRef}
                data-testid="dentra-calendar"
                data-max-overlap={maxDayOverlap}
                data-mobile-day-scroll={enableMobileDayHorizontalScroll ? 'true' : 'false'}
                style={containerStyle}
                className="dentra-calendar-container relative flex-1 min-h-0 min-w-0 h-full"
            >
                {isDenseMobileDay && overlapCluster.appointments.length >= 4 && (
                    <div
                        data-testid="mobile-overlap-cluster-bar"
                        className="flex md:hidden items-center justify-between gap-2 border-b border-indigo-100 bg-indigo-50/90 px-3 py-1.5 text-[11px] text-indigo-950 shrink-0"
                    >
                        <span className="truncate font-semibold">
                            {overlapCluster.appointments.length} overlapping ({overlapCluster.peakLabel})
                        </span>
                        <button
                            type="button"
                            data-testid="btn-open-overlap-cluster"
                            onClick={() =>
                                setConcurrentPopover({
                                    x: 12,
                                    y: 80,
                                    slotLabel: overlapCluster.peakLabel || 'Overlapping Appointments',
                                    appointments: overlapCluster.appointments,
                                })
                            }
                            className="shrink-0 rounded-md bg-[#122a50] px-2 py-1 text-[10px] font-bold text-white shadow-2xs cursor-pointer"
                        >
                            View List
                        </button>
                    </div>
                )}

                <FullCalendar
                    ref={calendarRef}
                    plugins={[classicThemePlugin, dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
                    initialView={initialView}
                    initialDate={initialDate}
                    headerToolbar={false}
                    events={formattedEvents}
                    height="100%"
                    expandRows={true}
                    fixedWeekCount={false}
                    dayMaxEvents={true}
                    allDaySlot={true}
                    allDayText={isMobile ? 'Open' : 'Open Time'}
                    slotMinTime={slotMinTime}
                    slotMaxTime={slotMaxTime}
                    slotDuration={slotDuration}
                    snapDuration="00:15:00"
                    slotMinHeight={72}
                    eventMinHeight={24}
                    eventShortHeight={40}
                    slotEventOverlap={true}
                    eventOrder="start,-duration,allDay,title"
                    slotHeaderSticky={true}
                    tableHeaderSticky={true}
                    nowIndicator={true}
                    slotHeaderFormat={{
                        hour: 'numeric',
                        minute: '2-digit',
                        omitZeroMinute: true,
                        meridiem: 'short',
                        hour12: true,
                    }}
                    views={{
                        dayGridMonth: {
                            fixedWeekCount: false,
                            dayMaxEvents: true,
                            dayHeaderFormat: { weekday: 'short' },
                        },
                        timeGridWeek: {
                            dayHeaderFormat: { weekday: 'short' },
                            eventConstraint: 'businessHours',
                            selectConstraint: 'businessHours',
                        },
                        timeGridDay: {
                            dayHeaderFormat: { weekday: 'long' },
                            eventConstraint: 'businessHours',
                            selectConstraint: 'businessHours',
                        },
                    }}
                    dayHeaderContent={(arg) => {
                        if (arg.view.type === 'timeGridWeek' || arg.view.type === 'timeGridDay') {
                            const d = arg.date;
                            const isToday = arg.isToday;
                            const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
                            const dayNum = d.getDate();
                            const y = d.getFullYear();
                            const m = String(d.getMonth() + 1).padStart(2, '0');
                            const dayStr = String(dayNum).padStart(2, '0');
                            const dateStr = `${y}-${m}-${dayStr}`;

                            return (
                                <div
                                    className="fc-mobile-week-col-header group flex flex-col items-center justify-center py-1 sm:py-1.5 select-none cursor-pointer transition"
                                    onClick={() => onDrillToDay?.(dateStr)}
                                    title={`Drill to ${weekday}, ${dayNum}`}
                                >
                                    <span
                                        className={`fc-week-day-name text-[9.5px] min-[360px]:text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider transition ${
                                            isToday ? 'text-[#122a50] font-black' : 'text-slate-500 group-hover:text-slate-800'
                                        }`}
                                    >
                                        {weekday}
                                    </span>
                                    <span
                                        className={`fc-week-day-num mt-0.5 inline-flex h-6 w-6 sm:h-7 sm:w-7 items-center justify-center rounded-full text-xs sm:text-sm font-bold transition ${
                                            isToday
                                                ? 'bg-[#122a50] text-white shadow-xs font-black'
                                                : 'text-slate-700 font-semibold group-hover:bg-slate-200/70'
                                        }`}
                                    >
                                        {dayNum}
                                    </span>
                                </div>
                            );
                        }
                        if (arg.view.type === 'dayGridMonth') {
                            const shortName = arg.date.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
                            return (
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 select-none">
                                    {shortName}
                                </span>
                            );
                        }
                        return arg.text;
                    }}
                    // Deterministic FullCalendar v7 Class Hooks
                    className="fc-dentra-v7"
                    viewClass={(info) => `fc-dentra-view fc-dentra-view-${info.view.type}`}
                    tableClass="fc-dentra-table"
                    dayHeaderClass="fc-dentra-day-header"
                    dayHeaderInnerClass="fc-dentra-day-header-inner"
                    dayCellClass={(info) => {
                        const d = info.date;
                        const y = d.getFullYear();
                        const m = String(d.getMonth() + 1).padStart(2, '0');
                        const day = String(d.getDate()).padStart(2, '0');
                        const cellDateStr = `${y}-${m}-${day}`;
                        const isSelected = Boolean(selectedDate && cellDateStr === selectedDate);
                        const classes = ['fc-dentra-day-cell'];
                        if (info.isToday) {
                            classes.push('fc-dentra-day-today');
                        }
                        if (isSelected) {
                            classes.push('fc-dentra-day-selected bg-teal-50/70 ring-1 ring-inset ring-teal-500/40');
                        }
                        return classes.join(' ');
                    }}
                    dayCellTopClass="fc-dentra-day-top"
                    dayCellTopInnerClass="fc-dentra-day-number"
                    slotHeaderClass="fc-dentra-slot-header"
                    slotHeaderInnerClass="fc-dentra-slot-header-inner"
                    slotLaneClass="fc-dentra-slot-lane"
                    eventClass="fc-dentra-event"
                    eventInnerClass="fc-dentra-event-inner"
                    
                    moreLinkClass="fc-dentra-more-link"
                    popoverClass="fc-dentra-popover"
                    popoverCloseClass="fc-dentra-popover-close"
                    listDayHeaderClass="fc-dentra-list-day-header"
                    noEventsClass="fc-dentra-no-events"
                    nowIndicatorLineClass="fc-dentra-now-line"
                    nowIndicatorDotClass="fc-dentra-now-dot"
                    // Legacy V1 Drag-and-Drop Rescheduling (moving enabled, resizing disabled)
                    editable={canEdit}
                    droppable={false}
                    eventStartEditable={canEdit}
                    eventDurationEditable={false}
                    eventResizableFromStart={false}
                    businessHours={
                        businessHours ?? {
                            daysOfWeek: [1, 2, 3, 4, 5, 6],
                            startTime: businessHoursStart,
                            endTime: businessHoursEnd,
                        }
                    }
                    eventAllow={(dropInfo) => {
                        return dropInfo.start.getTime() >= Date.now() - 60000;
                    }}
                    // Navigation links & date/event click handlers
                    navLinks={true}
                    navLinkDayClick={(date) => {
                        const y = date.getFullYear();
                        const m = String(date.getMonth() + 1).padStart(2, '0');
                        const d = String(date.getDate()).padStart(2, '0');
                        const dateStr = `${y}-${m}-${d}`;
                        if (onDrillToDay) {
                            onDrillToDay(dateStr);
                        } else {
                            const cal = calendarRef.current?.getApi();
                            cal?.gotoDate(date);
                            cal?.changeView('timeGridDay');
                        }
                    }}
                    dateClick={(arg) => {
                        if (isGestureSuppressed()) {
                            arg.jsEvent?.preventDefault?.();
                            return;
                        }
                        setConcurrentPopover(null);
                        if (arg.view.type === 'dayGridMonth') {
                            // In Month View: clicking on a day cell or date drills directly into Day View (matches Google Calendar & Legacy V1)
                            const dateStr = arg.dateStr.split('T')[0] || arg.dateStr;
                            if (onDrillToDay) {
                                onDrillToDay(dateStr);
                            } else {
                                const cal = calendarRef.current?.getApi();
                                cal?.gotoDate(arg.date);
                                cal?.changeView('timeGridDay');
                            }
                        } else {
                            // In TimeGrid (Week or Day View): clicking an hourly time slot opens the booking modal for that slot
                            onDateSelect(arg.dateStr);
                        }
                    }}
                    eventClick={(info) => {
                        if (isGestureSuppressed()) {
                            info.jsEvent?.preventDefault?.();
                            return;
                        }
                        const targetEl = info.jsEvent?.target as HTMLElement | null;
                        if (targetEl?.closest('[data-testid="concurrent-slot-more-btn"]')) {
                            info.jsEvent.preventDefault();
                            return;
                        }
                        info.jsEvent.preventDefault();

                        // Legacy V1 Google Calendar Mobile UX: on mobile Month View, clicking any event drills down to Day View
                        if (
                            typeof window !== 'undefined' &&
                            window.innerWidth < 768 &&
                            info.view.type === 'dayGridMonth'
                        ) {
                            const eventStart = info.event.start;
                            if (eventStart) {
                                const y = eventStart.getFullYear();
                                const m = String(eventStart.getMonth() + 1).padStart(2, '0');
                                const d = String(eventStart.getDate()).padStart(2, '0');
                                const dateStr = `${y}-${m}-${d}`;
                                if (onDrillToDay) {
                                    onDrillToDay(dateStr);
                                    return;
                                }
                            }
                        }

                        setConcurrentPopover(null);
                        const ext = info.event.extendedProps as CalendarEventProps;
                        onEventSelect(ext);
                    }}
                    eventDrop={(info) => {
                        const ext = info.event.extendedProps as CalendarEventProps;
                        const statusKey = (ext.status || '').toLowerCase();
                        const isOpenTime = ext.scheduling_type === 'open_time';
                        // In timeGrid, open_time cannot be dropped into an hourly slot; but in dayGridMonth, it can be moved across days
                        if (
                            !canEdit ||
                            (isOpenTime && info.view.type !== 'dayGridMonth') ||
                            NON_DRAGGABLE_STATUSES.includes(statusKey) ||
                            !info.event.start
                        ) {
                            info.revert();
                            return;
                        }

                        const d = info.event.start;
                        const yyyy = d.getFullYear();
                        const mm = String(d.getMonth() + 1).padStart(2, '0');
                        const dd = String(d.getDate()).padStart(2, '0');
                        const hh = String(d.getHours()).padStart(2, '0');
                        const min = String(d.getMinutes()).padStart(2, '0');

                        const newDateStr = `${yyyy}-${mm}-${dd}`;
                        // In dayGridMonth, keep original slot time if dragged across days; for open_time, no slot
                        const origSlot = ext.scheduled_start_at
                            ? ext.scheduled_start_at.slice(11, 19)
                            : (isOpenTime ? '' : '09:00:00');
                        const newSlotStr =
                            isOpenTime
                                ? ''
                                : info.view.type === 'dayGridMonth'
                                ? origSlot
                                : `${hh}:${min}:00`;

                        const formattedNewSchedule = isOpenTime
                            ? `${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} (Open Time)`
                            : d.toLocaleString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                                hour: 'numeric',
                                minute: '2-digit',
                            });

                        setPendingDrop({
                            appointment: ext,
                            newDateStr,
                            newSlotStr,
                            formattedNewSchedule,
                            revert: () => info.revert(),
                        });
                    }}
                    datesSet={(dateInfo) => {
                        setActiveViewType(dateInfo.view.type);
                        setConcurrentPopover(null);
                        if (onDatesSet) {
                            onDatesSet(
                                dateInfo.view.title,
                                dateInfo.startStr,
                                dateInfo.endStr,
                                dateInfo.view.type
                            );
                        }
                    }}
                    eventContent={(eventInfo) => {
                        return (
                            <AppointmentEvent
                                event={{
                                    title: eventInfo.event.title,
                                    extendedProps: eventInfo.event.extendedProps as CalendarEventProps,
                                }}
                                viewType={eventInfo.view.type}
                                isShort={Boolean((eventInfo as { isShort?: boolean }).isShort)}
                                isDenseDay={isDenseMobileDay}
                                onOpenConcurrentPopover={handleOpenConcurrentPopover}
                            />
                        );
                    }}
                />

                {/* Legacy V1 Concurrent Slot Overflow: Desktop Popover / Mobile Bottom Sheet */}
                {concurrentPopover && (
                    <div
                        className="fixed inset-0 z-[1090] bg-slate-900/40 backdrop-blur-xs md:bg-transparent md:backdrop-blur-none"
                        onClick={() => setConcurrentPopover(null)}
                        aria-hidden="true"
                    >
                        <div
                            id="slot-more-popover"
                            data-testid="concurrent-slot-popover"
                            role="dialog"
                            aria-modal="true"
                            aria-label={`Appointments at ${concurrentPopover.slotLabel}`}
                            style={
                                typeof window !== 'undefined' && window.innerWidth >= 768
                                    ? {
                                          top: `${concurrentPopover.y}px`,
                                          left: `${concurrentPopover.x}px`,
                                      }
                                    : undefined
                            }
                            onClick={(e) => e.stopPropagation()}
                            className="fixed z-[1095] max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[85vh] max-md:rounded-t-2xl max-md:border-t md:w-[290px] md:max-w-[calc(100vw-24px)] md:rounded-xl md:border overflow-hidden border-slate-200 bg-white shadow-[0_16px_36px_rgba(18,42,80,0.22),0_2px_6px_rgba(0,0,0,0.08)] animate-in max-md:slide-in-from-bottom md:fade-in duration-200 flex flex-col"
                        >
                            {/* Mobile Grab handle */}
                            <div className="flex justify-center pt-2.5 pb-1 md:hidden">
                                <div className="h-1.5 w-12 rounded-full bg-slate-300" />
                            </div>

                            {/* Header */}
                            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                                <span className="flex items-center gap-1.5 text-xs sm:text-[13px] font-bold text-slate-900">
                                    <i className="bi bi-calendar2-check text-[#122a50]" aria-hidden="true" />
                                    <span className="truncate">
                                        {concurrentPopover.slotLabel} ({concurrentPopover.appointments.length})
                                    </span>
                                </span>
                                <button
                                    type="button"
                                    onClick={() => setConcurrentPopover(null)}
                                    className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                                    aria-label="Close slot appointments popover"
                                >
                                    <i className="bi bi-x-lg text-xs" aria-hidden="true" />
                                </button>
                            </div>

                            {/* Scrollable list of full patient appointment cards */}
                            <div className="flex max-h-[300px] md:max-h-[340px] max-md:max-h-[60vh] flex-col gap-2 overflow-y-auto p-2.5 sm:p-3">
                                {concurrentPopover.appointments.map((appt) => {
                                    const styling = getStatusColorClasses(appt.status);
                                    const statusHex = getStatusHexColor(appt.status);
                                    return (
                                        <button
                                            key={appt.id}
                                            type="button"
                                            data-testid={`concurrent-popover-item-${appt.id}`}
                                            onClick={() => {
                                                setConcurrentPopover(null);
                                                onEventSelect(appt);
                                            }}
                                            className="flex w-full cursor-pointer flex-col rounded-lg border border-slate-200 bg-white p-2.5 text-left shadow-2xs transition hover:-translate-y-px hover:bg-slate-50 active:scale-[0.99]"
                                            style={{ borderLeft: `3.5px solid ${statusHex}` }}
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="truncate text-xs sm:text-[13px] font-bold text-slate-900">
                                                    {appt.patient_name}
                                                </span>
                                                <span
                                                    className={`inline-flex shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-[8.5px] sm:text-[9.5px] font-extrabold uppercase tracking-tight ${styling.bg} ${styling.text}`}
                                                >
                                                    {styling.label}
                                                </span>
                                            </div>
                                            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                                                <span className="truncate flex items-center gap-1">
                                                    <i className="bi bi-person text-slate-400" aria-hidden="true" />
                                                    {appt.dentist_name}
                                                </span>
                                                <span className="shrink-0 font-semibold text-[#122a50]">
                                                    {appt.scheduling_type === 'open_time' ? 'Open Time' : (appt.time_label || 'Scheduled')}
                                                </span>
                                            </div>
                                            {(appt.purpose || appt.notes) && (
                                                <div className="mt-0.5 truncate text-[10px] text-slate-500">
                                                    {appt.purpose || appt.notes}
                                                </div>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* Legacy V1 Drag & Drop Confirm Reschedule Modal (calendar-core.js line 3027) */}
                {pendingDrop && (
                    <div
                        id="clinicConfirmRescheduleOverlay"
                        data-testid="confirm-reschedule-overlay"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="confirmRescheduleTitle"
                        className="fixed inset-0 z-[1100] flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-xs"
                        onClick={() => {
                            pendingDrop.revert();
                            setPendingDrop(null);
                        }}
                    >
                        <div
                            data-testid="drag-reschedule-confirm-modal"
                            className="w-full max-w-[440px] overflow-hidden rounded-2xl bg-white shadow-2xl"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
                                <div
                                    id="confirmRescheduleTitle"
                                    className="flex items-center gap-2.5 text-base font-bold text-slate-900"
                                >
                                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                                        <i className="bi bi-calendar-range-fill text-base" aria-hidden="true" />
                                    </span>
                                    <span>Reschedule Appointment</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        pendingDrop.revert();
                                        setPendingDrop(null);
                                    }}
                                    className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                                    aria-label="Cancel reschedule"
                                >
                                    <i className="bi bi-x-lg text-sm" aria-hidden="true" />
                                </button>
                            </div>

                            <div className="px-6 py-5">
                                <p className="mb-4 text-sm leading-relaxed text-slate-600">
                                    Are you sure you want to move this appointment to the proposed date and time?
                                </p>
                                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                                    <div className="flex justify-between items-center">
                                        <span className="font-semibold text-slate-500">Patient:</span>
                                        <span className="font-bold text-slate-900">{pendingDrop.appointment.patient_name}</span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <span className="font-semibold text-slate-500">Practitioner:</span>
                                        <span className="font-bold text-slate-900">{pendingDrop.appointment.dentist_name}</span>
                                    </div>
                                    {branchName && (
                                        <div className="flex justify-between items-center">
                                            <span className="font-semibold text-slate-500">Branch:</span>
                                            <span className="font-medium text-slate-700">{branchName}</span>
                                        </div>
                                    )}
                                    <div className="flex justify-between items-center">
                                        <span className="font-semibold text-slate-500">Current Time:</span>
                                        <span className="font-medium text-slate-700">
                                            {pendingDrop.appointment.appointment_day} ({pendingDrop.appointment.time_label})
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center pt-2 border-t border-slate-200 text-blue-700">
                                        <span className="font-bold">Proposed Time:</span>
                                        <span className="font-bold flex items-center gap-1.5">
                                            <i className="bi bi-clock-history" aria-hidden="true" />
                                            {pendingDrop.formattedNewSchedule}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center text-[11px] text-slate-400 pt-1">
                                        <span>Reference:</span>
                                        <span className="font-mono">#{pendingDrop.appointment.id} (rev {pendingDrop.appointment.revision || 1})</span>
                                    </div>
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
                                <button
                                    type="button"
                                    data-testid="confirmRescheduleCancelBtn"
                                    onClick={() => {
                                        pendingDrop.revert();
                                        setPendingDrop(null);
                                    }}
                                    className="cursor-pointer rounded-full border border-slate-300 bg-white px-5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="button"
                                    data-testid="confirmRescheduleSubmitBtn"
                                    onClick={() => {
                                        const dropInfo = pendingDrop;
                                        setPendingDrop(null);
                                        if (onEventDrop) {
                                            onEventDrop(
                                                dropInfo.appointment,
                                                dropInfo.newDateStr,
                                                dropInfo.newSlotStr,
                                                dropInfo.revert
                                            );
                                        }
                                    }}
                                    className="cursor-pointer rounded-full bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-700"
                                >
                                    Confirm Move
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    }
);

ClinicCalendar.displayName = 'ClinicCalendar';
