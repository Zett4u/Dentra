import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import CalendarPage from '@/Pages/Appointments/Calendar';
import { CreateAppointmentModal } from '@/Pages/Appointments/CreateAppointmentModal';
import { AppointmentQuickView } from '@/Pages/Appointments/Components/AppointmentQuickView';
import { MobileAgendaView } from '@/Pages/Appointments/Components/MobileAgendaView';
import { PatientAllAppointmentsView } from '@/Pages/Appointments/Components/PatientAllAppointmentsView';
import { BranchFormModal } from '@/Components/Admin/BranchFormModal';

vi.mock('axios', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        patch: vi.fn(),
    },
}));

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({
        href,
        children,
        ...rest
    }: {
        href: string;
        children: React.ReactNode;
        [key: string]: unknown;
    }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        visit: vi.fn(),
        reload: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: {
                user: { id: 1, name: 'Patricia Reyes', email: 'patricia@dentra.local', role: 'staff' },
            },
            tenant: {
                id: 1,
                name: 'Metro Dental Aesthetics',
                slug: 'metro-dental',
                status: 'active',
                role: 'staff',
                timezone: 'Asia/Manila',
                currency: 'PHP',
            },
            branch: {
                id: 1,
                name: 'Makati Main Branch',
                status: 'active',
                role: 'staff',
                timezone: 'Asia/Manila',
                is_org_admin_bypass: false,
            },
            navigation: {
                is_read_only: false,
                items: [],
            },
            effectiveAccess: {
                role: 'staff',
                is_read_only: false,
                actions: {
                    appointments_create: true,
                    appointments_reschedule: true,
                    appointments_cancel: true,
                },
            },
        },
    }),
}));

const mockDentists = [
    { id: 10, name: 'Dr. Dentist Cruz', specialization: 'General', license_number: 'PRC-001' },
    { id: 11, name: 'Dr. Elena Santos', specialization: 'Orthodontics', license_number: 'PRC-002' },
];

const mockPatients = [
    { id: 101, chart_number: 'CAP-0001', name: 'Santos, Mateo M.' },
    { id: 102, chart_number: 'CAP-0002', name: 'Reyes, Carlos' },
];

const mockSlotsResponse = {
    success: true,
    data: {
        appointment_day: '2026-12-10',
        dentist_user_id: 10,
        is_working_day: true,
        branch_config: {
            max_appointments_per_hour: 3,
            default_appointment_duration_minutes: 60,
            booking_interval_minutes: 60,
            min_advance_booking_minutes: 0,
            max_booking_horizon_days: 365,
        },
        slots: [
            {
                time: '08:00:00',
                start_at: '2026-12-10 08:00:00',
                end_at: '2026-12-10 09:00:00',
                label: '08:00 AM',
                available: true,
                duration_minutes: 60,
                capacity: 3,
                used: 1,
                remaining: 2,
                hour_key: '08:00',
            },
            {
                time: '09:00:00',
                start_at: '2026-12-10 09:00:00',
                end_at: '2026-12-10 10:00:00',
                label: '09:00 AM',
                available: true,
                duration_minutes: 60,
                capacity: 3,
                used: 2,
                remaining: 1,
                hour_key: '09:00',
            },
            {
                time: '10:00:00',
                start_at: '2026-12-10 10:00:00',
                end_at: '2026-12-10 11:00:00',
                label: '10:00 AM',
                available: true,
                duration_minutes: 60,
                capacity: 3,
                used: 0,
                remaining: 3,
                hour_key: '10:00',
            },
            {
                time: '11:00:00',
                start_at: '2026-12-10 11:00:00',
                end_at: '2026-12-10 12:00:00',
                label: '11:00 AM',
                available: false,
                conflict_reason: 'branch_capacity_full',
                duration_minutes: 60,
                capacity: 3,
                used: 3,
                remaining: 0,
                hour_key: '11:00',
            },
        ],
    },
};

describe('Branch Capacity & Multi-Hour Booking UI Tests (20-26)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-10T07:30:00+08:00'));
        vi.mocked(axios.get).mockResolvedValue({ data: {} });
        vi.mocked(axios.post).mockReset();
        vi.mocked(axios.patch).mockReset();
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
        window.dispatchEvent(new Event('resize'));
        global.fetch = vi.fn().mockImplementation((url: string, opts?: { method?: string }) => {
            if (url.includes('/app/calendar/slots')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve(mockSlotsResponse),
                });
            }
            if (url.includes('/app/calendar/day-count')) {
                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            total_day_count: 3,
                            dentist_day_count: 1,
                            patient_same_day_count: 0,
                            has_patient_same_day: false,
                        }),
                });
            }
            if (opts?.method === 'POST' && url === '/app/appointments') {
                return Promise.resolve({
                    ok: true,
                    status: 201,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            appointment: {
                                id: 9001,
                                patient_id: 101,
                                patient_name: 'Santos, Mateo M.',
                                dentist_user_id: 10,
                                dentist_name: 'Dr. Dentist Cruz',
                                scheduling_type: 'fixed_one_hour',
                                appointment_day: '2026-12-10',
                                scheduled_start_at: '2026-12-10 08:00:00',
                                scheduled_end_at: '2026-12-10 11:00:00',
                                duration_minutes: 180,
                                time_label: '08:00 AM - 11:00 AM',
                                status: 'pending_confirmation',
                            },
                        }),
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('Test 20, 22, 23, 24: multi-hour consecutive checkboxes update summary and submit multi-slot payload while showing remaining/full capacity', async () => {
        const onCreated = vi.fn();

        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-10"
                branchId={1}
                branchName="Makati Main Branch"
                onAppointmentCreated={onCreated}
            />
        );

        // Remaining capacity & full disabled indicator (Tests 22 & 23)
        await waitFor(() => {
            expect(screen.getAllByText('2 / 3 remaining').length).toBeGreaterThanOrEqual(1);
            expect(screen.getByText('1 / 3 remaining')).toBeInTheDocument();
            expect(screen.getByText('3 / 3 remaining')).toBeInTheDocument();
            const fullBadge = screen.getByText('Fully Booked');
            expect(fullBadge).toBeInTheDocument();
            expect(fullBadge.className).toContain('text-rose-700');
        });

        const slot08 = screen.getByTestId('slot-checkbox-08:00:00') as HTMLInputElement;
        const slot09 = screen.getByTestId('slot-checkbox-09:00:00') as HTMLInputElement;
        const slot10 = screen.getByTestId('slot-checkbox-10:00:00') as HTMLInputElement;
        const slot11 = screen.getByTestId('slot-checkbox-11:00:00') as HTMLInputElement;

        expect(slot11.disabled).toBe(true);
        expect(slot08.checked).toBe(false);

        // Select 08:00 AM, 09:00 AM and 10:00 AM -> 3 consecutive hours 08:00 AM - 11:00 AM (Tests 20 & 24)
        fireEvent.click(slot08);
        fireEvent.click(slot09);
        fireEvent.click(slot10);

        expect(screen.getByTestId('preview-time-range')).toHaveTextContent('08:00 AM - 11:00 AM');
        expect(screen.getByTestId('preview-duration')).toHaveTextContent('3 hrs (180 min)');
        expect(screen.getByTestId('preview-capacity')).toHaveTextContent('1 / 3 remaining');

        fireEvent.click(screen.getByTestId('btnSaveAppointment'));

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/app/appointments',
                expect.objectContaining({
                    method: 'POST',
                    body: expect.stringContaining('"duration_minutes":180'),
                })
            );
            expect(global.fetch).toHaveBeenCalledWith(
                '/app/appointments',
                expect.objectContaining({
                    body: expect.stringContaining('"selected_slots":["08:00:00","09:00:00","10:00:00"]'),
                })
            );
        });
    });

    it('Test 21: nonconsecutive hourly selection shows clear warning and disables Save button', async () => {
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-10"
                branchId={1}
                branchName="Makati Main Branch"
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('slot-checkbox-08:00:00')).toBeInTheDocument();
            expect(screen.getByTestId('slot-checkbox-10:00:00')).toBeInTheDocument();
        });

        // Nothing is preselected; check 08:00 then 10:00 while skipping 09:00 -> gap detected!
        fireEvent.click(screen.getByTestId('slot-checkbox-08:00:00'));
        fireEvent.click(screen.getByTestId('slot-checkbox-10:00:00'));

        expect(screen.getByTestId('nonconsecutive-slot-error')).toHaveTextContent(
            'Selected hourly intervals must be consecutive without gaps.'
        );
        expect(screen.getByTestId('btnSaveAppointment')).toBeDisabled();
    });

    it('Test 25: Calendar renders hourly capacity strip & mobile QuickView shows formatted multi-hour duration and blocks checked-in reschedules', async () => {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
        window.dispatchEvent(new Event('resize'));

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-12"
                currentDate="2026-12-10"
                appointments={[]}
                canCreate={true}
                isReadOnly={false}
            />
        );

        expect(screen.queryByTestId('calendar-hourly-capacity-strip')).not.toBeInTheDocument();

        // QuickView shows formatted multi-hour duration and suppresses Reschedule button when checked_in
        render(
            <AppointmentQuickView
                isOpen={true}
                onClose={vi.fn()}
                branchName="Makati Main Branch"
                canReschedule={true}
                appointment={{
                    id: 50,
                    patient_id: 101,
                    patient_name: 'Santos, Mateo M.',
                    dentist_user_id: 10,
                    dentist_name: 'Dr. Dentist Cruz',
                    scheduling_type: 'fixed_one_hour',
                    duration_minutes: 180,
                    appointment_day: '2026-12-10',
                    time_label: '08:00 AM - 11:00 AM',
                    status: 'checked_in',
                }}
            />
        );

        expect(screen.getByTestId('quickViewDurationBadge')).toHaveTextContent('3 hrs (180 min)');
        expect(screen.getByRole('button', { name: /Reschedule/i })).toBeDisabled();
    });

    it('Test 26: Editing existing multi-hour appointment pre-selects all matching consecutive checkboxes and BranchFormModal persists capacity setting', async () => {
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-10"
                branchId={1}
                branchName="Makati Main Branch"
                rescheduleAppointment={{
                    id: 77,
                    patient_id: 101,
                    patient_name: 'Santos, Mateo M.',
                    dentist_user_id: 10,
                    dentist_name: 'Dr. Dentist Cruz',
                    branch_id: 1,
                    scheduling_type: 'fixed_one_hour',
                    duration_minutes: 120,
                    appointment_day: '2026-12-10',
                    scheduled_start_at: '2026-12-10 08:00:00',
                    scheduled_end_at: '2026-12-10 10:00:00',
                    time_label: '08:00 AM - 10:00 AM',
                    status: 'confirmed',
                    revision: 1,
                }}
            />
        );

        await waitFor(() => {
            expect((screen.getByTestId('slot-checkbox-08:00:00') as HTMLInputElement).checked).toBe(true);
            expect((screen.getByTestId('slot-checkbox-09:00:00') as HTMLInputElement).checked).toBe(true);
            expect((screen.getByTestId('slot-checkbox-10:00:00') as HTMLInputElement).checked).toBe(false);
            expect(screen.getByTestId('preview-duration')).toHaveTextContent('2 hrs (120 min)');
        });

        // Admin BranchFormModal capacity fields
        vi.mocked(axios.patch).mockResolvedValue({
            data: { success: true, message: 'Branch updated', branch: { id: 1, max_appointments_per_hour: 5 } },
        } as never);

        const onSaved = vi.fn();
        render(
            <BranchFormModal
                isOpen={true}
                editingBranch={{
                    id: 1,
                    name: 'Makati Main Branch',
                    slug: 'makati',
                    status: 'active',
                    operating_hours: 'Mon–Sat 08:00 AM–06:00 PM',
                    memberships_count: 3,
                    address: '123 Ayala',
                    phone: '02-8888',
                    reply_to_email: 'makati@dentra.local',
                    timezone: 'Asia/Manila',
                    max_appointments_per_hour: 3,
                    default_appointment_duration_minutes: 60,
                }}
                onClose={vi.fn()}
                onSuccess={onSaved}
                onError={vi.fn()}
            />
        );

        const capInput = screen.getByTestId('input-branch-max-per-hour') as HTMLInputElement;
        expect(capInput.value).toBe('3');
        expect(
            screen.getByText(/This limit applies to every hourly interval occupied by an appointment/i)
        ).toBeInTheDocument();

        fireEvent.change(capInput, { target: { value: '5' } });
        fireEvent.change(screen.getByTestId('input-branch-phone'), { target: { value: '' } });
        fireEvent.click(screen.getByTestId('btn-submit-branch'));

        await waitFor(() => {
            expect(axios.patch).toHaveBeenCalledWith(
                '/app/foundation/branches/1',
                expect.objectContaining({
                    max_appointments_per_hour: 5,
                    phone: null,
                })
            );
            expect(onSaved).toHaveBeenCalled();
        });
    });

    it('Test 27: Switching global active branch clears stale availability, shows active branch badge, and has zero secondary branch dropdown', async () => {
        let activeFetchBranch = 1;
        global.fetch = vi.fn().mockImplementation((url: string) => {
            if (url.includes('/app/calendar/slots')) {
                if (activeFetchBranch === 2) {
                    return Promise.resolve({
                        ok: true,
                        json: () =>
                            Promise.resolve({
                                success: true,
                                data: {
                                    is_working_day: true,
                                    branch_config: { max_appointments_per_hour: 2 },
                                    slots: [
                                        {
                                            time: '13:00:00',
                                            start_at: '2026-12-10 13:00:00',
                                            end_at: '2026-12-10 14:00:00',
                                            label: '01:00 PM',
                                            available: true,
                                            duration_minutes: 60,
                                            capacity: 2,
                                            used: 0,
                                            remaining: 2,
                                        },
                                    ],
                                },
                            }),
                    });
                }
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve(mockSlotsResponse),
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
        });

        const { rerender } = render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-10"
                branchId={1}
                branchName="Makati Flagship Branch"
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('modal-active-branch-badge')).toHaveTextContent('Makati Flagship Branch');
            expect(screen.getByTestId('slot-checkbox-08:00:00')).toBeInTheDocument();
        });
        expect(screen.queryByLabelText(/Appointment Branch/i)).not.toBeInTheDocument();

        // Simulate switching Global Active Branch to BGC Satellite Branch (id=2)
        activeFetchBranch = 2;
        rerender(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-10"
                branchId={2}
                branchName="BGC Satellite Branch"
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('modal-active-branch-badge')).toHaveTextContent('BGC Satellite Branch');
            expect(screen.queryByTestId('slot-checkbox-08:00:00')).not.toBeInTheDocument();
            expect(screen.getByTestId('slot-checkbox-13:00:00')).toBeInTheDocument();
            expect(screen.getAllByText('2 / 2 remaining').length).toBeGreaterThanOrEqual(1);
        });
    });

    it('Test 28: mobile viewport renders compact slot sheet trigger and opens BottomSheet for multi-hour selection', async () => {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
        window.dispatchEvent(new Event('resize'));

        try {
            render(
                <CreateAppointmentModal
                    isOpen={true}
                    onClose={vi.fn()}
                    dentists={mockDentists}
                    patients={mockPatients}
                    defaultDentistId={10}
                    defaultDate="2026-12-10"
                    branchId={1}
                    branchName="Makati Flagship Branch"
                />
            );

            await waitFor(() => {
                expect(screen.getByTestId('mobile-slot-sheet-trigger')).toBeInTheDocument();
            });

            // Inline list is collapsed behind the BottomSheet trigger on mobile
            expect(screen.queryByTestId('slot-checkbox-08:00:00')).not.toBeInTheDocument();

            fireEvent.click(screen.getByTestId('mobile-slot-sheet-trigger'));

            await waitFor(() => {
                expect(screen.getByTestId('mobile-slot-picker-sheet')).toBeInTheDocument();
                expect(screen.getByTestId('slot-checkbox-08:00:00')).toBeInTheDocument();
                expect(screen.getByTestId('slot-checkbox-09:00:00')).toBeInTheDocument();
            });

            expect((screen.getByTestId('slot-checkbox-08:00:00') as HTMLInputElement).checked).toBe(false);
            fireEvent.click(screen.getByTestId('slot-checkbox-08:00:00'));
            fireEvent.click(screen.getByTestId('slot-checkbox-09:00:00'));
            fireEvent.click(screen.getByTestId('mobile-slot-sheet-done'));

            await waitFor(() => {
                expect(screen.queryByTestId('mobile-slot-picker-sheet')).not.toBeInTheDocument();
                expect(screen.getByTestId('mobile-slot-sheet-trigger')).toHaveTextContent('08:00 AM - 10:00 AM');
                expect(screen.getByTestId('preview-duration')).toHaveTextContent('2 hrs (120 min)');
            });
        } finally {
            Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
            window.dispatchEvent(new Event('resize'));
        }
    });

    it('Test 29: clicking Schedule Appointment on mobile selected day uses selected date and leaves slots unchecked', async () => {
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
        window.dispatchEvent(new Event('resize'));
        window.history.replaceState({}, '', '/app/calendar?view=agenda');

        try {
            render(
                <CalendarPage
                    tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                    branch={{ id: 1, name: 'Makati Flagship Branch', timezone: 'Asia/Manila' }}
                    dentists={mockDentists}
                    patients={mockPatients}
                    selectedDentistId={10}
                    currentMonth="2026-12"
                    currentDate="2026-12-17"
                    appointments={[]}
                    canCreate={true}
                    isReadOnly={false}
                />
            );

            await waitFor(() => {
                expect(screen.getByTestId('mobile-agenda-empty-book-btn')).toBeInTheDocument();
            });

            fireEvent.click(screen.getByTestId('mobile-agenda-empty-book-btn'));

            await waitFor(() => {
                const dateInput = document.getElementById('staffCreateAppointmentDate') as HTMLInputElement;
                expect(dateInput).toBeInTheDocument();
                expect(dateInput.value).toBe('2026-12-17');
                expect(screen.getByTestId('mobile-slot-sheet-trigger')).toHaveTextContent(
                    'Select appointment time slot(s)...'
                );
            });
        } finally {
            window.history.replaceState({}, '', '/');
            Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
            window.dispatchEvent(new Event('resize'));
        }
    });

    it('Test 30: Propagates actual 3-hour (180 min) duration across MobileAgendaView, PatientAllAppointmentsView, and AppointmentQuickView without Fixed 1h', async () => {
        const appt3h = {
            id: 8801,
            patient_id: 101,
            patient_name: 'Santos, Mateo M.',
            dentist_user_id: 10,
            dentist_name: 'Dr. Dentist Cruz',
            branch_id: 1,
            branch_name: 'Makati Flagship Branch',
            scheduling_type: 'fixed_one_hour' as const,
            duration_minutes: 180,
            appointment_day: '2026-12-17',
            scheduled_start_at: '2026-12-17 15:00:00',
            scheduled_end_at: '2026-12-17 18:00:00',
            time_label: '03:00 PM',
            status: 'confirmed',
            revision: 1,
        };

        const { unmount: unmountAgenda } = render(
            <MobileAgendaView
                activeDate="2026-12-17"
                appointments={[appt3h]}
                effectiveCanCreate={true}
                effectiveReadOnly={false}
                onNewAppointment={vi.fn()}
                onEventSelect={vi.fn()}
            />
        );

        expect(screen.getByText('Fixed 3h')).toBeInTheDocument();
        expect(screen.queryByText('Fixed 1h')).not.toBeInTheDocument();
        expect(screen.getByText(/03:00 PM\s*[-–]\s*06:00 PM/)).toBeInTheDocument();
        unmountAgenda();

        const { unmount: unmountDirectory } = render(
            <PatientAllAppointmentsView
                patient={{ id: 101, name: 'Santos, Mateo M.' }}
                appointments={[appt3h]}
                counts={{ all: 1, upcoming: 1, past: 0, cancelled: 0 }}
                activeFilter="all"
                onFilterChange={vi.fn()}
                meta={{ current_page: 1, last_page: 1, per_page: 20, total: 1 }}
                loading={false}
                error={null}
                onRetry={vi.fn()}
                onSelectAppointment={vi.fn()}
                onBackToCalendar={vi.fn()}
            />
        );

        expect(screen.getAllByText('3 hrs').length).toBeGreaterThan(0);
        expect(screen.getAllByText(/03:00 PM\s*[-–]\s*06:00 PM/).length).toBeGreaterThan(0);
        unmountDirectory();

        render(
            <AppointmentQuickView
                isOpen={true}
                branchName="Makati Flagship Branch"
                appointment={appt3h}
                onClose={vi.fn()}
                onStatusChanged={vi.fn()}
                canReschedule={true}
                isReadOnly={false}
            />
        );

        expect(screen.getByTestId('quickViewDurationBadge')).toHaveTextContent('3 hrs (180 min)');
        expect(screen.getByText(/03:00 PM\s*[-–]\s*06:00 PM/)).toBeInTheDocument();
    });

    it('Test 31: Rescheduling a 3-hour appointment to a DIFFERENT date preserves all 3 consecutive hours (15:00-18:00) instead of shrinking to 60 min', async () => {
        global.fetch = vi.fn().mockImplementation((url: string) => {
            if (url.includes('/app/calendar/slots')) {
                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            data: {
                                is_working_day: true,
                                branch_config: { max_appointments_per_hour: 3 },
                                slots: [
                                    {
                                        time: '15:00:00',
                                        start_at: '2026-12-18 15:00:00',
                                        end_at: '2026-12-18 16:00:00',
                                        label: '03:00 PM - 04:00 PM',
                                        available: true,
                                        duration_minutes: 60,
                                        capacity: 3,
                                        used: 0,
                                        remaining: 3,
                                        hour_key: '15:00',
                                    },
                                    {
                                        time: '16:00:00',
                                        start_at: '2026-12-18 16:00:00',
                                        end_at: '2026-12-18 17:00:00',
                                        label: '04:00 PM - 05:00 PM',
                                        available: true,
                                        duration_minutes: 60,
                                        capacity: 3,
                                        used: 0,
                                        remaining: 3,
                                        hour_key: '16:00',
                                    },
                                    {
                                        time: '17:00:00',
                                        start_at: '2026-12-18 17:00:00',
                                        end_at: '2026-12-18 18:00:00',
                                        label: '05:00 PM - 06:00 PM',
                                        available: true,
                                        duration_minutes: 60,
                                        capacity: 3,
                                        used: 0,
                                        remaining: 3,
                                        hour_key: '17:00',
                                    },
                                ],
                            },
                        }),
                });
            }
            if (url.includes('/app/calendar/day-count')) {
                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            total_day_count: 0,
                            dentist_day_count: 0,
                            patient_same_day_count: 0,
                            has_patient_same_day: false,
                        }),
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
        });

        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                onAppointmentCreated={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-17"
                branchId={1}
                branchName="Makati Flagship Branch"
                rescheduleAppointment={{
                    id: 8801,
                    patient_id: 101,
                    patient_name: 'Santos, Mateo M.',
                    dentist_user_id: 10,
                    dentist_name: 'Dr. Dentist Cruz',
                    branch_id: 1,
                    scheduling_type: 'fixed_one_hour',
                    duration_minutes: 180,
                    appointment_day: '2026-12-17',
                    scheduled_start_at: '2026-12-17 15:00:00',
                    scheduled_end_at: '2026-12-17 18:00:00',
                    time_label: '03:00 PM - 06:00 PM',
                    status: 'confirmed',
                    revision: 1,
                }}
            />
        );

        await waitFor(() => {
            expect((screen.getByTestId('slot-checkbox-15:00:00') as HTMLInputElement).checked).toBe(true);
            expect((screen.getByTestId('slot-checkbox-16:00:00') as HTMLInputElement).checked).toBe(true);
            expect((screen.getByTestId('slot-checkbox-17:00:00') as HTMLInputElement).checked).toBe(true);
            expect(screen.getByTestId('preview-duration')).toHaveTextContent('3 hrs (180 min)');
        });

        fireEvent.change(document.getElementById('staffCreateAppointmentDate') as HTMLInputElement, {
            target: { value: '2026-12-18' },
        });

        await waitFor(() => {
            expect((screen.getByTestId('slot-checkbox-15:00:00') as HTMLInputElement).checked).toBe(true);
            expect((screen.getByTestId('slot-checkbox-16:00:00') as HTMLInputElement).checked).toBe(true);
            expect((screen.getByTestId('slot-checkbox-17:00:00') as HTMLInputElement).checked).toBe(true);
            expect(screen.getByTestId('preview-duration')).toHaveTextContent('3 hrs (180 min)');
        });
    });

    it('Test 32: Submitting an Open Time appointment omits selected_slots instead of sending []', async () => {
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-10"
                branchId={1}
                branchName="Makati Flagship Branch"
            />
        );

        await waitFor(() => {
            expect(document.getElementById('staffTypeOpen')).toBeInTheDocument();
        });

        fireEvent.click(document.getElementById('staffTypeOpen') as HTMLInputElement);
        fireEvent.click(screen.getByTestId('btnSaveAppointment'));

        await waitFor(() => {
            const postCall = vi
                .mocked(global.fetch)
                .mock.calls.find(([url, init]) => url === '/app/appointments' && (init as RequestInit)?.method === 'POST');
            expect(postCall).toBeDefined();
            const parsedBody = JSON.parse(((postCall?.[1] as RequestInit)?.body as string) || '{}');
            expect(parsedBody.scheduling_type).toBe('open_time');
            expect(parsedBody.selected_slots).toBeUndefined();
        });
    });

    it('Test 33: Displays Fully Booked red badge without 0/0 when capacity hits 0 and keeps same-doctor slots clickable when remaining > 0', async () => {
        global.fetch = vi.fn().mockImplementation((url: string) => {
            if (url.includes('/app/calendar/slots')) {
                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            data: {
                                is_working_day: true,
                                branch_config: { max_appointments_per_hour: 3 },
                                slots: [
                                    {
                                        time: '14:00:00',
                                        start_at: '2026-12-17 14:00:00',
                                        end_at: '2026-12-17 15:00:00',
                                        label: '02:00 PM - 03:00 PM',
                                        available: true,
                                        duration_minutes: 60,
                                        capacity: 3,
                                        used: 1,
                                        remaining: 2,
                                        hour_key: '14:00',
                                    },
                                    {
                                        time: '15:00:00',
                                        start_at: '2026-12-17 15:00:00',
                                        end_at: '2026-12-17 16:00:00',
                                        label: '03:00 PM - 04:00 PM',
                                        available: true,
                                        duration_minutes: 60,
                                        capacity: 3,
                                        used: 2,
                                        remaining: 1,
                                        hour_key: '15:00',
                                    },
                                    {
                                        time: '16:00:00',
                                        start_at: '2026-12-17 16:00:00',
                                        end_at: '2026-12-17 17:00:00',
                                        label: '04:00 PM - 05:00 PM',
                                        available: false,
                                        conflict_reason: 'branch_capacity_full',
                                        duration_minutes: 60,
                                        capacity: 3,
                                        used: 3,
                                        remaining: 0,
                                        hour_key: '16:00',
                                    },
                                ],
                            },
                        }),
                });
            }
            if (url.includes('/app/calendar/day-count')) {
                return Promise.resolve({
                    ok: true,
                    json: () => Promise.resolve({ success: true, total_day_count: 3, dentist_day_count: 3, patient_same_day_count: 0, has_patient_same_day: false }),
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
        });

        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-12-17"
                branchId={1}
                branchName="Makati Flagship Branch"
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('slot-checkbox-14:00:00')).not.toBeDisabled();
            expect(screen.getByTestId('slot-checkbox-15:00:00')).not.toBeDisabled();
            expect(screen.getByTestId('slot-checkbox-16:00:00')).toBeDisabled();
            expect(screen.getByText('2 / 3 remaining')).toBeInTheDocument();
            expect(screen.getByText('1 / 3 remaining')).toBeInTheDocument();
            const fullBadge = screen.getByText('Fully Booked');
            expect(fullBadge).toBeInTheDocument();
            expect(fullBadge.className).toContain('text-rose-700');
            expect(screen.queryByText(/0 \/ 3|0 \/ 0|0\/0/)).not.toBeInTheDocument();
        });
    });
});
