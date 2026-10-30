import { useEffect, useRef, useState } from 'react';
import { Head, router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import {
    CreateAppointmentModal,
    DentistOption,
    PatientOption,
} from '@/Pages/Appointments/CreateAppointmentModal';
import {
    ClinicCalendar,
    CalendarHandle,
} from '@/Pages/Appointments/Components/ClinicCalendar';
import {
    CalendarToolbar,
    CalendarViewType,
} from '@/Pages/Appointments/Components/CalendarToolbar';
import {
    AppointmentQuickView,
} from '@/Pages/Appointments/Components/AppointmentQuickView';
import {
    CalendarLegend,
} from '@/Pages/Appointments/Components/CalendarLegend';
import {
    CalendarEventProps,
} from '@/Pages/Appointments/Components/AppointmentEvent';

export interface CalendarAppointment extends CalendarEventProps {
    appointment_day: string;
}

export interface CalendarPageProps {
    tenant: {
        id: number;
        name: string;
    };
    branch: {
        id: number;
        name: string;
        timezone: string;
    };
    dentists: DentistOption[];
    patients: PatientOption[];
    selectedDentistId: number;
    currentMonth: string; // "YYYY-MM"
    currentDate: string; // "YYYY-MM-DD"
    appointments: CalendarAppointment[];
    canCreate: boolean;
    isReadOnly: boolean;
    flash?: {
        type?: string;
        message?: string;
        appointment_id?: number;
    };
}

export default function CalendarPage({
    tenant,
    branch,
    dentists,
    patients,
    selectedDentistId,
    currentDate,
    appointments,
    canCreate,
    isReadOnly,
    flash,
}: CalendarPageProps) {
    const calendarRef = useRef<CalendarHandle>(null);
    const activeRangeRef = useRef<{ start: string; end: string }>({ start: '', end: '' });
    const shouldFetchRangeRef = useRef<boolean>(false);

    const [currentView, setCurrentView] = useState<CalendarViewType>('dayGridMonth');
    const [title, setTitle] = useState<string>('Calendar');
    const [dentistFilter, setDentistFilter] = useState<number>(selectedDentistId);
    const [calendarAppointments, setCalendarAppointments] = useState<CalendarAppointment[]>(appointments);
    const [selectedAppointment, setSelectedAppointment] = useState<CalendarEventProps | null>(null);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
    const [modalDefaultDate, setModalDefaultDate] = useState<string>(currentDate);
    const [modalDefaultSlot, setModalDefaultSlot] = useState<string>('');
    const [modalDefaultDentistId, setModalDefaultDentistId] = useState<number>(
        selectedDentistId || dentists[0]?.id || 0
    );
    const [successBanner, setSuccessBanner] = useState<string | null>(
        flash?.message || null
    );
    const [feedErrorBanner, setFeedErrorBanner] = useState<string | null>(null);

    useEffect(() => {
        setCalendarAppointments(appointments);
    }, [appointments]);

    const fetchRangeEvents = async (startStr: string, endStr: string, dentistId: number) => {
        if (!startStr || !endStr || typeof window === 'undefined' || typeof window.fetch !== 'function') {
            return;
        }
        const startDate = startStr.split('T')[0] || startStr;
        const endDate = endStr.split('T')[0] || endStr;
        setFeedErrorBanner(null);

        try {
            const url = `/app/calendar/events?start=${encodeURIComponent(startDate)}&end=${encodeURIComponent(endDate)}&dentist_id=${encodeURIComponent(String(dentistId))}`;
            const res = await fetch(url, {
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            });

            if (res.status === 401 || res.status === 403) {
                setFeedErrorBanner('Your session or branch access expired while loading appointments. Please refresh or sign in again.');
                return;
            }

            if (!res.ok) {
                setFeedErrorBanner('Unable to load calendar events for this date range. Please try again.');
                return;
            }

            const data = await res.json();
            if (Array.isArray(data)) {
                const mapped: CalendarAppointment[] = data
                    .map((item: { extendedProps?: CalendarAppointment }) => item.extendedProps)
                    .filter((item): item is CalendarAppointment => Boolean(item && typeof item.id === 'number'));
                setCalendarAppointments(mapped);
            }
        } catch {
            setFeedErrorBanner('Network error while loading calendar events. Please check your connection.');
        }
    };

    // View Switching
    const handleViewChange = (newView: CalendarViewType) => {
        setCurrentView(newView);
        calendarRef.current?.changeView(newView);
    };

    // Navigation
    const handlePrev = () => {
        shouldFetchRangeRef.current = true;
        calendarRef.current?.prev();
    };

    const handleNext = () => {
        shouldFetchRangeRef.current = true;
        calendarRef.current?.next();
    };

    const handleToday = () => {
        shouldFetchRangeRef.current = true;
        calendarRef.current?.today();
    };

    const handleDatesSet = (viewTitle: string, startStr?: string, endStr?: string) => {
        setTitle(viewTitle);
        if (startStr && endStr) {
            activeRangeRef.current = { start: startStr, end: endStr };
            if (shouldFetchRangeRef.current) {
                shouldFetchRangeRef.current = false;
                void fetchRangeEvents(startStr, endStr, dentistFilter);
            }
        }
    };

    // Dentist Filter: update state and request updated appointments through Inertia
    const handleDentistChange = (dentistId: number) => {
        setDentistFilter(dentistId);
        setModalDefaultDentistId(dentistId > 0 ? dentistId : (dentists[0]?.id || 0));
        const reloadData: Record<string, string | number> = { dentist_id: dentistId };
        if (activeRangeRef.current.start && activeRangeRef.current.end) {
            reloadData.start = activeRangeRef.current.start.split('T')[0] || activeRangeRef.current.start;
            reloadData.end = activeRangeRef.current.end.split('T')[0] || activeRangeRef.current.end;
        }
        router.reload({
            data: reloadData,
            only: ['appointments', 'selectedDentistId'],
        });
    };

    // Click-to-book on date/slot
    const handleDateSelect = (dateStr: string) => {
        if (!canCreate || isReadOnly) {
            return;
        }

        // If dateStr has ISO time (e.g., 2026-11-05T10:00:00), extract YYYY-MM-DD and HH:mm:ss
        if (dateStr.includes('T')) {
            const [targetDate, timePart] = dateStr.split('T');
            if (targetDate) {
                setModalDefaultDate(targetDate);
            }
            const cleanSlot = (timePart || '').slice(0, 8);
            setModalDefaultSlot(/^\d{2}:\d{2}:\d{2}$/.test(cleanSlot) ? cleanSlot : '');
        } else {
            if (dateStr) {
                setModalDefaultDate(dateStr);
            }
            setModalDefaultSlot('');
        }
        setIsCreateModalOpen(true);
    };

    // Click on existing event to open quick-view
    const handleEventSelect = (appointment: CalendarEventProps) => {
        setSelectedAppointment(appointment);
    };

    // Appointment successfully created
    const handleAppointmentCreated = (newAppt: Record<string, unknown>) => {
        setIsCreateModalOpen(false);
        const patientName = String(newAppt.patient_name || 'Patient');
        const apptDate = String(newAppt.appointment_day || '');
        const timeLabel = String(newAppt.time_label || '');

        setSuccessBanner(
            `Appointment scheduled successfully for ${patientName} on ${apptDate} (${timeLabel}).`
        );

        // Optimistically append if full event payload returned
        if (typeof newAppt.id === 'number' && typeof newAppt.scheduled_start_at === 'string') {
            const createdEvent: CalendarAppointment = {
                id: Number(newAppt.id),
                patient_id: Number(newAppt.patient_id || 0),
                patient_name: patientName,
                patient_chart_number: typeof newAppt.patient_chart_number === 'string' ? newAppt.patient_chart_number : undefined,
                dentist_user_id: Number(newAppt.dentist_user_id || modalDefaultDentistId),
                dentist_name: String(newAppt.dentist_name || 'Assigned Dentist'),
                scheduling_type: String(newAppt.scheduling_type || 'time_slot'),
                appointment_day: apptDate,
                scheduled_start_at: String(newAppt.scheduled_start_at),
                scheduled_end_at: typeof newAppt.scheduled_end_at === 'string' ? newAppt.scheduled_end_at : undefined,
                time_label: timeLabel,
                status: String(newAppt.status || 'confirmed'),
                notes: typeof newAppt.notes === 'string' ? newAppt.notes : undefined,
            };
            setCalendarAppointments((prev) => {
                const filtered = prev.filter((item) => item.id !== createdEvent.id);
                return [...filtered, createdEvent];
            });
        }

        // Reload events smoothly
        router.reload({
            only: ['appointments'],
        });
    };

    // Filter appointments client-side as well for immediate responsiveness
    const visibleAppointments = dentistFilter > 0
        ? calendarAppointments.filter((a) => a.dentist_user_id === dentistFilter)
        : calendarAppointments;

    return (
        <AppShellLayout activeSection="calendar">
            <Head title={`Clinic Calendar - ${branch.name} | ${tenant.name}`} />

            <div className="flex-1 flex flex-col min-h-0 bg-[#f4f7fb]">
                {/* Read-Only Subscription Warning Banner */}
                {isReadOnly && (
                    <div
                        data-testid="calendarReadOnlyBanner"
                        className="bg-amber-600 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between shadow-xs"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-shield-exclamation text-base" aria-hidden="true" />
                            <span>
                                Subscription in Read-Only Mode. Appointment booking is disabled.
                            </span>
                        </div>
                    </div>
                )}

                {/* Calendar Event Feed Error Banner */}
                {feedErrorBanner && (
                    <div
                        id="calendarFeedErrorBanner"
                        data-testid="calendarFeedErrorBanner"
                        role="alert"
                        className="bg-rose-700 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between shadow-xs"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-exclamation-triangle-fill text-base" aria-hidden="true" />
                            <span>{feedErrorBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setFeedErrorBanner(null)}
                            className="text-rose-100 hover:text-white transition p-1"
                            aria-label="Dismiss calendar feed error"
                        >
                            <i className="bi bi-x-lg text-sm" />
                        </button>
                    </div>
                )}

                {/* Booking Success Banner */}
                {successBanner && (
                    <div
                        id="calendarBookingSuccessBanner"
                        data-testid="calendarBookingSuccessBanner"
                        className="bg-emerald-700 text-white px-4 py-3 text-xs font-semibold flex items-center justify-between shadow-sm animate-in fade-in duration-200"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-check-circle-fill text-base" aria-hidden="true" />
                            <span>{successBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setSuccessBanner(null)}
                            className="text-emerald-100 hover:text-white transition p-1"
                            aria-label="Dismiss success message"
                        >
                            <i className="bi bi-x-lg text-sm" />
                        </button>
                    </div>
                )}

                {/* Main Calendar Card */}
                <div className="flex-1 p-1.5 sm:p-3 flex flex-col min-h-0">
                    <div className="flex-1 bg-white rounded-xl shadow-xs border border-[#dfe6e8] flex flex-col overflow-hidden">
                        {/* Google Calendar-Style Toolbar */}
                        <CalendarToolbar
                            title={title}
                            currentView={currentView}
                            onViewChange={handleViewChange}
                            onPrev={handlePrev}
                            onNext={handleNext}
                            onToday={handleToday}
                            dentists={dentists}
                            selectedDentistId={dentistFilter}
                            onDentistChange={handleDentistChange}
                            branchName={branch.name}
                            timezone={branch.timezone}
                            canCreate={canCreate && !isReadOnly}
                            onNewAppointment={() => {
                                setModalDefaultSlot('');
                                setIsCreateModalOpen(true);
                            }}
                        />

                        {/* FullCalendar React v7 Engine */}
                        <div className="flex-1 p-1.5 sm:p-3 min-h-[480px] flex flex-col">
                            <ClinicCalendar
                                ref={calendarRef}
                                initialDate={currentDate}
                                initialView={currentView}
                                events={visibleAppointments}
                                onDateSelect={handleDateSelect}
                                onEventSelect={handleEventSelect}
                                onDatesSet={handleDatesSet}
                            />
                        </div>

                        {/* Status Legend Footer */}
                        <CalendarLegend />
                    </div>
                </div>

                {/* Quick-View Event Popover / Modal */}
                <AppointmentQuickView
                    isOpen={selectedAppointment !== null}
                    appointment={selectedAppointment}
                    branchName={branch.name}
                    onClose={() => setSelectedAppointment(null)}
                />

                {/* Create Appointment Modal */}
                {canCreate && !isReadOnly && (
                    <CreateAppointmentModal
                        isOpen={isCreateModalOpen}
                        onClose={() => setIsCreateModalOpen(false)}
                        dentists={dentists}
                        patients={patients}
                        defaultDentistId={modalDefaultDentistId}
                        defaultDate={modalDefaultDate}
                        defaultSlot={modalDefaultSlot}
                        branchName={branch.name}
                        onAppointmentCreated={handleAppointmentCreated}
                    />
                )}
            </div>
        </AppShellLayout>
    );
}
