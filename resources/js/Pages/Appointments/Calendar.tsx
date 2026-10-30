import { useRef, useState } from 'react';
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

    const [currentView, setCurrentView] = useState<CalendarViewType>('dayGridMonth');
    const [title, setTitle] = useState<string>('Calendar');
    const [dentistFilter, setDentistFilter] = useState<number>(selectedDentistId);
    const [selectedAppointment, setSelectedAppointment] = useState<CalendarEventProps | null>(null);
    const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
    const [modalDefaultDate, setModalDefaultDate] = useState<string>(currentDate);
    const [modalDefaultDentistId, setModalDefaultDentistId] = useState<number>(
        selectedDentistId || dentists[0]?.id || 0
    );
    const [successBanner, setSuccessBanner] = useState<string | null>(
        flash?.message || null
    );

    // View Switching
    const handleViewChange = (newView: CalendarViewType) => {
        setCurrentView(newView);
        calendarRef.current?.changeView(newView);
    };

    // Navigation
    const handlePrev = () => {
        calendarRef.current?.prev();
    };

    const handleNext = () => {
        calendarRef.current?.next();
    };

    const handleToday = () => {
        calendarRef.current?.today();
    };

    // Dentist Filter: update state and request updated appointments through Inertia
    const handleDentistChange = (dentistId: number) => {
        setDentistFilter(dentistId);
        setModalDefaultDentistId(dentistId > 0 ? dentistId : (dentists[0]?.id || 0));
        router.reload({
            data: { dentist_id: dentistId },
            only: ['appointments', 'selectedDentistId'],
        });
    };

    // Click-to-book on date/slot
    const handleDateSelect = (dateStr: string) => {
        if (!canCreate || isReadOnly) {
            return;
        }

        // If dateStr has ISO time (e.g., 2026-11-05T10:00:00), extract YYYY-MM-DD
        const targetDate = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
        if (targetDate) {
            setModalDefaultDate(targetDate);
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

        // Reload events smoothly
        router.reload({
            only: ['appointments'],
        });
    };

    // Filter appointments client-side as well for immediate responsiveness
    const visibleAppointments = dentistFilter > 0
        ? appointments.filter((a) => a.dentist_user_id === dentistFilter)
        : appointments;

    return (
        <AppShellLayout activeSection="calendar">
            <Head title={`Clinic Calendar - ${branch.name} | ${tenant.name}`} />

            <div className="flex-1 flex flex-col min-h-0 bg-[#f4f7fb] overflow-x-hidden">
                {/* Read-Only Subscription Warning Banner */}
                {isReadOnly && (
                    <div
                        data-testid="calendarReadOnlyBanner"
                        className="bg-amber-500 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-between shadow-xs"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-shield-exclamation text-base" aria-hidden="true" />
                            <span>
                                Subscription in Read-Only Mode. Appointment booking is disabled.
                            </span>
                        </div>
                    </div>
                )}

                {/* Booking Success Banner */}
                {successBanner && (
                    <div
                        id="calendarBookingSuccessBanner"
                        data-testid="calendarBookingSuccessBanner"
                        className="bg-emerald-600 text-white px-4 py-3 text-xs font-semibold flex items-center justify-between shadow-sm animate-in fade-in duration-200"
                    >
                        <div className="flex items-center gap-2">
                            <i className="bi bi-check-circle-fill text-base" aria-hidden="true" />
                            <span>{successBanner}</span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setSuccessBanner(null)}
                            className="text-emerald-100 hover:text-white transition"
                            aria-label="Dismiss success message"
                        >
                            <i className="bi bi-x-lg text-sm" />
                        </button>
                    </div>
                )}

                {/* Main Calendar Card */}
                <div className="flex-1 p-3 sm:p-5 flex flex-col min-h-0">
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
                            onNewAppointment={() => setIsCreateModalOpen(true)}
                        />

                        {/* FullCalendar React v7 Engine */}
                        <div className="flex-1 p-2 sm:p-4 min-h-[550px] flex flex-col">
                            <ClinicCalendar
                                ref={calendarRef}
                                initialDate={currentDate}
                                initialView={currentView}
                                events={visibleAppointments}
                                onDateSelect={handleDateSelect}
                                onEventSelect={handleEventSelect}
                                onDatesSet={(viewTitle) => setTitle(viewTitle)}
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
                        branchName={branch.name}
                        onAppointmentCreated={handleAppointmentCreated}
                    />
                )}
            </div>
        </AppShellLayout>
    );
}
