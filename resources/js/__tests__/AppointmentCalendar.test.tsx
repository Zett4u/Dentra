import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import CalendarPage from '@/Pages/Appointments/Calendar';
import { CreateAppointmentModal } from '@/Pages/Appointments/CreateAppointmentModal';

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
                user: { id: 1, name: 'Patricia Reyes', email: 'patricia@dentra.local' },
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
                is_org_admin_bypass: false,
            },
            capabilities: {
                'appointments.view': true,
                'appointments.create': true,
            },
            navigation: null,
            flash: {},
        },
    }),
}));

describe('S1-07.1 Legacy-First Appointment Calendar & Scheduling UI', () => {
    const mockDentists = [
        {
            id: 10,
            name: 'Dr. Dentist Cruz',
            specialization: 'General Dentistry & Orthodontics',
            license_number: 'PRC-DENT-008472',
        },
        {
            id: 11,
            name: 'Dr. Victoria Dominguez',
            specialization: 'Prosthodontics',
            license_number: 'PRC-DENT-001234',
        },
    ];

    const mockPatients = [
        {
            id: 101,
            chart_number: 'SYNTH-1001',
            name: 'Santos, Mateo M.',
            dob: '1995-05-15',
        },
        {
            id: 102,
            chart_number: 'SYNTH-1002',
            name: 'Reyes, Clara O.',
            dob: '1992-08-20',
        },
    ];

    const mockAppointments = [
        {
            id: 501,
            patient_id: 101,
            patient_name: 'Santos, Mateo M.',
            patient_chart_number: 'SYNTH-1001',
            dentist_user_id: 10,
            dentist_name: 'Dr. Dentist Cruz',
            scheduling_type: 'fixed_one_hour',
            appointment_day: '2026-11-04',
            scheduled_start_at: '2026-11-04 09:00:00',
            scheduled_end_at: '2026-11-04 10:00:00',
            time_label: '09:00 AM',
            status: 'confirmed',
            notes: 'Routine cleaning',
        },
    ];

    beforeEach(() => {
        vi.clearAllMocks();
        global.fetch = vi.fn().mockImplementation((url: string) => {
            if (url.includes('/app/calendar/slots')) {
                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            data: {
                                appointment_day: '2026-11-04',
                                dentist_user_id: 10,
                                is_working_day: true,
                                slots: [
                                    {
                                        time: '09:00:00',
                                        start_at: '2026-11-04 09:00:00',
                                        end_at: '2026-11-04 10:00:00',
                                        label: '09:00 AM - 10:00 AM',
                                        available: false,
                                        conflict_reason: 'booked',
                                    },
                                    {
                                        time: '10:00:00',
                                        start_at: '2026-11-04 10:00:00',
                                        end_at: '2026-11-04 11:00:00',
                                        label: '10:00 AM - 11:00 AM',
                                        available: true,
                                    },
                                ],
                            },
                        }),
                });
            }

            return Promise.resolve({
                ok: true,
                json: () => Promise.resolve({ success: true }),
            });
        });
    });

    it('renders the monthly calendar grid and appointment chip', () => {
        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={mockAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        expect(screen.getByTestId('branch-context-badge')).toHaveTextContent('Makati Main Branch');
        expect(screen.getByText('Santos, Mateo M.')).toBeInTheDocument();
        expect(screen.getByText('09:00 AM')).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Month/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Week/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Day/i })).toBeInTheDocument();
        expect(screen.getByRole('tab', { name: /Agenda/i })).toBeInTheDocument();
    });

    it('opens CreateAppointmentModal when New Appointment button is clicked', () => {
        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={mockAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        const newApptBtn = screen.getByRole('button', { name: /New Appointment/i });
        fireEvent.click(newApptBtn);

        expect(screen.getByRole('heading', { name: 'Create Appointment' })).toBeInTheDocument();
        expect(screen.getByLabelText(/^Patient\b(?! Records)/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/Assigned Dentist/i)).toBeInTheDocument();
    });

    it('fetches and populates available slots in CreateAppointmentModal', async () => {
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
                branchName="Makati Main Branch"
            />
        );

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                expect.stringContaining('/app/calendar/slots?dentist_user_id=10&appointment_day=2026-11-04'),
                expect.any(Object)
            );
        });

        // Slot 10:00 AM should be available
        const select = screen.getByLabelText(/Appointment Time Slot/i);
        expect(select).toBeInTheDocument();
    });

    it('displays conflict warning alert when server returns 409 conflict', async () => {
        global.fetch = vi.fn().mockImplementation((_url: string, opts?: { method?: string }) => {
            if (opts?.method === 'POST') {
                return Promise.resolve({
                    ok: false,
                    status: 409,
                    json: () =>
                        Promise.resolve({
                            error: 'overlapping_appointment',
                            message: 'The selected time overlaps an existing appointment. Please choose a different time.',
                        }),
                });
            }

            return Promise.resolve({
                ok: true,
                json: () =>
                    Promise.resolve({
                        success: true,
                        data: { slots: [{ time: '09:00:00', label: '09:00 AM', available: true }] },
                    }),
            });
        });

        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
            />
        );

        await waitFor(() => {
            expect(screen.getAllByText(/09:00 AM/).length).toBeGreaterThanOrEqual(1);
        });

        const slotSelect = screen.getByLabelText(/Appointment Time Slot/i);
        fireEvent.change(slotSelect, { target: { value: '09:00:00' } });

        const submitBtn = screen.getByRole('button', { name: 'Create Appointment' });
        fireEvent.click(submitBtn);

        await waitFor(() => {
            expect(screen.getByText('Scheduling Conflict Detected')).toBeInTheDocument();
            expect(
                screen.getByText('The selected time overlaps an existing appointment. Please choose a different time.')
            ).toBeInTheDocument();
        });
    });

    it('allows switching views between Month, Week, Day, and Agenda', () => {
        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={mockAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        const weekBtn = screen.getByRole('tab', { name: /Week/i });
        fireEvent.click(weekBtn);
        expect(weekBtn).toHaveAttribute('aria-selected', 'true');

        const dayBtn = screen.getByRole('tab', { name: /Day/i });
        fireEvent.click(dayBtn);
        expect(dayBtn).toHaveAttribute('aria-selected', 'true');

        const agendaBtn = screen.getByRole('tab', { name: /Agenda/i });
        fireEvent.click(agendaBtn);
        expect(agendaBtn).toHaveAttribute('aria-selected', 'true');
    });

    it('filters appointments by doctor checkboxes', () => {
        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={0}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={mockAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        const allDoctors = screen.getByTestId('calendarDentistAll');
        expect(allDoctors).toBeChecked();
        const doctorOption = screen.getByTestId('calendarDentistOption-10');
        fireEvent.click(doctorOption);
        expect(doctorOption).toBeChecked();
        expect(allDoctors).not.toBeChecked();
        // Un-ticking the last specific doctor returns to "All Doctors"
        fireEvent.click(doctorOption);
        expect(allDoctors).toBeChecked();
    });

    it('opens appointment quick-view when an appointment event is clicked', async () => {
        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={mockAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        const eventElem = screen.getByText('Santos, Mateo M.');
        fireEvent.click(eventElem);

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Appointment Details' })).toBeInTheDocument();
            expect(screen.getAllByText('Dr. Dentist Cruz').length).toBeGreaterThanOrEqual(2);
            expect(screen.getByText(/View Patient Record/i)).toBeInTheDocument();
            expect(screen.getByTestId('btnQuickViewReschedule')).not.toBeDisabled();
        });

        // Escape key closes quick-view
        fireEvent.keyDown(window, { key: 'Escape' });
        await waitFor(() => {
            expect(screen.queryByRole('heading', { name: 'Appointment Details' })).not.toBeInTheDocument();
        });
    });

    it('opens the editor drawer in Reschedule mode when Reschedule is clicked in AppointmentQuickView', async () => {
        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={mockAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        fireEvent.click(screen.getByText('Santos, Mateo M.'));

        await waitFor(() => {
            expect(screen.getByTestId('btnQuickViewReschedule')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId('btnQuickViewReschedule'));

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Reschedule Appointment' })).toBeInTheDocument();
            expect(screen.getByTestId('reschedule-mode-banner')).toHaveTextContent(/Locked during Reschedule/i);
            expect(screen.getByLabelText(/^Patient\b(?! Records)/i)).toBeDisabled();
            expect(screen.getByLabelText(/Assigned Dentist/i)).toBeDisabled();
            expect(screen.getByRole('button', { name: 'Confirm Reschedule' })).toBeInTheDocument();
        });
    });

    it('buckets 3 concurrent appointments at the same hour in Week view into a primary card + "+2 more" button and opens the slot popover', async () => {
        const threeConcurrentAppointments = [
            {
                id: 601,
                patient_id: 101,
                patient_name: 'Santos, Mateo M.',
                patient_chart_number: 'SYNTH-1001',
                dentist_user_id: 10,
                dentist_name: 'Dr. Dentist Cruz',
                scheduling_type: 'fixed_one_hour',
                appointment_day: '2026-11-04',
                scheduled_start_at: '2026-11-04 10:00:00',
                scheduled_end_at: '2026-11-04 11:00:00',
                time_label: '10:00 AM',
                status: 'confirmed',
                notes: 'Visit 1',
            },
            {
                id: 602,
                patient_id: 102,
                patient_name: 'Reyes, Clara O.',
                patient_chart_number: 'SYNTH-1002',
                dentist_user_id: 11,
                dentist_name: 'Dr. Victoria Dominguez',
                scheduling_type: 'fixed_one_hour',
                appointment_day: '2026-11-04',
                scheduled_start_at: '2026-11-04 10:00:00',
                scheduled_end_at: '2026-11-04 11:00:00',
                time_label: '10:00 AM',
                status: 'in_progress',
                notes: 'Visit 2',
            },
            {
                id: 603,
                patient_id: 103,
                patient_name: 'Dela Cruz, Lorenzo',
                patient_chart_number: 'SYNTH-1003',
                dentist_user_id: 12,
                dentist_name: 'Dr. Marco Reyes',
                scheduling_type: 'fixed_one_hour',
                appointment_day: '2026-11-04',
                scheduled_start_at: '2026-11-04 10:00:00',
                scheduled_end_at: '2026-11-04 11:00:00',
                time_label: '10:00 AM',
                status: 'completed',
                notes: 'Visit 3',
            },
        ];

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={0}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={threeConcurrentAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        // In Month view, all 3 concurrent appointments render as separate stacked chips
        expect(screen.getByText('Santos, Mateo M.')).toBeInTheDocument();
        expect(screen.getByText('Reyes, Clara O.')).toBeInTheDocument();
        expect(screen.getByText('Dela Cruz, Lorenzo')).toBeInTheDocument();

        // Switch to Week view -> hourly bucketing groups all 3 at 10:00 AM into 1 card + "+2 more"
        fireEvent.click(screen.getByRole('tab', { name: /Week/i }));

        await waitFor(() => {
            expect(screen.getByTestId('concurrent-slot-more-btn')).toHaveTextContent('+2 more');
        });

        fireEvent.click(screen.getByTestId('concurrent-slot-more-btn'));

        await waitFor(() => {
            const popover = screen.getByTestId('concurrent-slot-popover');
            expect(popover).toBeInTheDocument();
            expect(screen.getByTestId('concurrent-popover-item-601')).toBeInTheDocument();
            expect(screen.getByTestId('concurrent-popover-item-602')).toBeInTheDocument();
            expect(screen.getByTestId('concurrent-popover-item-603')).toBeInTheDocument();
        });
    });

    it('closes CreateAppointmentModal on Escape key press and pre-selects defaultSlot', async () => {
        const onCloseMock = vi.fn();
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={onCloseMock}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
                defaultSlot="10:00:00"
                branchName="Makati Main Branch"
            />
        );

        await waitFor(() => {
            const slotSelect = screen.getByLabelText(/Appointment Time Slot/i) as HTMLSelectElement;
            expect(slotSelect.value).toBe('10:00:00');
        });

        fireEvent.keyDown(window, { key: 'Escape' });
        expect(onCloseMock).toHaveBeenCalledTimes(1);
    });

    it('renders explicit error alert when slot availability endpoint returns 500', async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: false,
            status: 500,
            json: () => Promise.resolve({}),
        });

        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
                branchName="Makati Main Branch"
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('staffCreateAppointmentModalError')).toBeInTheDocument();
            expect(screen.getByText(/Unable to load practitioner availability/i)).toBeInTheDocument();
        });
    });

    it('renders Confirm and Cancel buttons for pending_confirmation appointment and handles cancellation', async () => {
        const pendingAppointments = [
            {
                id: 999,
                patient_id: 101,
                patient_name: 'Santos, Mateo M.',
                patient_chart_number: 'SYNTH-1001',
                dentist_user_id: 10,
                dentist_name: 'Dr. Dentist Cruz',
                scheduling_type: 'fixed_one_hour',
                appointment_day: '2026-11-04',
                scheduled_start_at: '2026-11-04 10:00:00',
                scheduled_end_at: '2026-11-04 11:00:00',
                time_label: '10:00 AM',
                status: 'pending_confirmation',
                revision: 1,
                notes: 'Pending visit',
            },
        ];

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                currentDate="2026-11-04"
                currentMonth="2026-11"
                selectedDentistId={0}
                appointments={pendingAppointments}
                canCreate={true}
                isReadOnly={false}
            />
        );

        fireEvent.click(screen.getByText('Santos, Mateo M.'));

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Appointment Details' })).toBeInTheDocument();
            expect(screen.getByTestId('btnQuickViewConfirm')).toBeInTheDocument();
            expect(screen.getByTestId('btnQuickViewCancel')).toBeInTheDocument();
        });

        // Click Cancel to open the Cancel Modal
        fireEvent.click(screen.getByTestId('btnQuickViewCancel'));

        await waitFor(() => {
            expect(screen.getByTestId('cancelAppointmentModal')).toBeInTheDocument();
            expect(screen.getByTestId('selectCancellationReason')).toBeInTheDocument();
            expect(screen.getByTestId('btnConfirmCancelModal')).toBeInTheDocument();
        });

        // Select a cancellation reason and submit
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            status: 200,
            json: () => Promise.resolve({
                success: true,
                appointment: {
                    id: 999,
                    status: 'cancelled',
                    revision: 2,
                },
            }),
        });

        fireEvent.change(screen.getByTestId('selectCancellationReason'), {
            target: { value: 'patient_illness' },
        });
        fireEvent.change(screen.getByTestId('inputCancellationNotes'), {
            target: { value: 'Patient has fever' },
        });

        fireEvent.click(screen.getByTestId('btnConfirmCancelModal'));

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/app/appointments/999/cancel',
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({
                        expected_revision: 1,
                        cancellation_reason: 'patient_illness',
                        notes: 'Patient has fever',
                    }),
                })
            );
        });
    });
});
