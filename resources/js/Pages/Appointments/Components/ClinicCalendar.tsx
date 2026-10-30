import { forwardRef, useImperativeHandle, useRef } from 'react';
import FullCalendar from '@fullcalendar/react';
import classicThemePlugin from '@fullcalendar/react/themes/classic';
import dayGridPlugin from '@fullcalendar/react/daygrid';
import timeGridPlugin from '@fullcalendar/react/timegrid';
import listPlugin from '@fullcalendar/react/list';
import interactionPlugin from '@fullcalendar/react/interaction';
import { CalendarEventProps, AppointmentEvent } from './AppointmentEvent';
import { CalendarViewType } from './CalendarToolbar';

export interface CalendarHandle {
    today: () => void;
    prev: () => void;
    next: () => void;
    changeView: (view: CalendarViewType) => void;
    getDate: () => Date;
    getTitle: () => string;
}

interface ClinicCalendarProps {
    initialDate?: string;
    initialView: CalendarViewType;
    events: CalendarEventProps[];
    onDateSelect: (dateStr: string) => void;
    onEventSelect: (event: CalendarEventProps) => void;
    onDatesSet?: (title: string) => void;
}

export const ClinicCalendar = forwardRef<CalendarHandle, ClinicCalendarProps>(
    (
        {
            initialDate,
            initialView,
            events,
            onDateSelect,
            onEventSelect,
            onDatesSet,
        },
        ref
    ) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const calendarRef = useRef<any>(null);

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
                calendarRef.current?.getApi().changeView(view);
            },
            getDate: () => {
                return calendarRef.current?.getApi().getDate() ?? new Date();
            },
            getTitle: () => {
                return calendarRef.current?.getApi().view.title ?? '';
            },
        }));

        // Transform backend appointments to FullCalendar event format
        const formattedEvents = events.map((appt) => {
            const startStr = appt.scheduled_start_at
                ? appt.scheduled_start_at.replace(' ', 'T')
                : `${appt.appointment_day}T09:00:00`;
            const endStr = appt.scheduled_end_at
                ? appt.scheduled_end_at.replace(' ', 'T')
                : `${appt.appointment_day}T10:00:00`;

            return {
                id: String(appt.id),
                title: `${appt.patient_name} (${appt.dentist_name})`,
                start: startStr,
                end: endStr,
                extendedProps: appt,
            };
        });

        return (
            <div data-testid="dentra-calendar" className="dentra-calendar-container flex-1 min-h-[550px]">
                <FullCalendar
                    ref={calendarRef}
                    plugins={[classicThemePlugin, dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
                    initialView={initialView}
                    initialDate={initialDate}
                    headerToolbar={false}
                    events={formattedEvents}
                    height="auto"
                    dayMaxEvents={3}
                    allDaySlot={false}
                    slotMinTime="08:00:00"
                    slotMaxTime="18:00:00"
                    slotDuration="01:00:00"
                    nowIndicator={true}
                    businessHours={{
                        daysOfWeek: [1, 2, 3, 4, 5, 6], // Mon - Sat
                        startTime: '09:00',
                        endTime: '17:00',
                    }}
                    // Strict Security: All Client Editing / Drag-and-drop / Resizing Disabled
                    editable={false}
                    droppable={false}
                    eventStartEditable={false}
                    eventDurationEditable={false}
                    eventResizableFromStart={false}
                    // Interactive Click Handlers
                    dateClick={(arg) => {
                        onDateSelect(arg.dateStr);
                    }}
                    eventClick={(info) => {
                        info.jsEvent.preventDefault();
                        const ext = info.event.extendedProps as CalendarEventProps;
                        onEventSelect(ext);
                    }}
                    datesSet={(dateInfo) => {
                        if (onDatesSet) {
                            onDatesSet(dateInfo.view.title);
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
                            />
                        );
                    }}
                />
            </div>
        );
    }
);

ClinicCalendar.displayName = 'ClinicCalendar';
