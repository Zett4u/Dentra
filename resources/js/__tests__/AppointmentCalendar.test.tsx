import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import CalendarPage from '@/Pages/Appointments/Calendar';
import { CreateAppointmentModal } from '@/Pages/Appointments/CreateAppointmentModal';
import { AppointmentQuickView } from '@/Pages/Appointments/Components/AppointmentQuickView';

const defaultMockBranch = {
    id: 1,
    name: 'Makati Main Branch',
    status: 'active',
    role: 'staff',
    timezone: 'Asia/Manila',
    is_org_admin_bypass: false,
    structured_hours: undefined as Record<string, { open: boolean; start: string | null; end: string | null }> | undefined,
};

let currentMockBranch = { ...defaultMockBranch };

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
            branch: currentMockBranch,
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
        vi.useFakeTimers({ shouldAdvanceTime: true });
        vi.setSystemTime(new Date('2026-11-01T08:00:00+08:00'));
        currentMockBranch = { ...defaultMockBranch };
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

    afterEach(() => {
        vi.useRealTimers();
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
        expect(screen.getByText(/09:00 AM/)).toBeInTheDocument();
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

        // Slot 10:00 AM checkbox should be available
        const checkbox = screen.getByTestId('slot-checkbox-10:00:00') as HTMLInputElement;
        expect(checkbox).toBeInTheDocument();
        expect(checkbox.disabled).toBe(false);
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

        const slotCheckbox = screen.getByTestId('slot-checkbox-09:00:00') as HTMLInputElement;
        expect(slotCheckbox.checked).toBe(false);
        fireEvent.click(slotCheckbox);
        expect(slotCheckbox.checked).toBe(true);

        const submitBtn = screen.getByTestId('btnSaveAppointment');
        expect(submitBtn).toHaveTextContent('Save Appointment');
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
            expect(screen.getByTestId('btnSaveAppointment')).toHaveTextContent('Save Appointment');
        });
    });

    it('renders 3 concurrent appointments at the same hour individually in Week and Day views without hiding behind "+2 more" and opens QuickView on click', async () => {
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

        // Switch to Week view -> all 3 render individually as overlapping Google Calendar events (no +2 more collapsing)
        fireEvent.click(screen.getByRole('tab', { name: /Week/i }));

        await waitFor(() => {
            expect(screen.queryByTestId('concurrent-slot-more-btn')).not.toBeInTheDocument();
            expect(screen.getAllByText('Santos, Mateo M.').length).toBeGreaterThanOrEqual(1);
            expect(screen.getAllByText('Reyes, Clara O.').length).toBeGreaterThanOrEqual(1);
            expect(screen.getAllByText('Dela Cruz, Lorenzo').length).toBeGreaterThanOrEqual(1);
        });

        // Switch to Day view -> all 3 remain individually rendered and clickable to open QuickView
        fireEvent.click(screen.getByRole('tab', { name: /Day/i }));

        await waitFor(() => {
            expect(screen.queryByTestId('concurrent-slot-more-btn')).not.toBeInTheDocument();
            expect(screen.getByTestId('dentra-calendar')).toHaveAttribute('data-max-overlap', '3');
        });

        fireEvent.click(screen.getAllByText('Reyes, Clara O.')[0]!);

        await waitFor(() => {
            expect(screen.getByTestId('appointmentQuickViewModal')).toBeInTheDocument();
            expect(screen.getByTestId('appointmentQuickViewModal')).toHaveTextContent('Reyes, Clara O.');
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
            const slotCheckbox = screen.getByTestId('slot-checkbox-10:00:00') as HTMLInputElement;
            expect(slotCheckbox.checked).toBe(true);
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

    it('submits purpose and requires_confirmation in CreateAppointmentModal and renders day volume badge', async () => {
        global.fetch = vi.fn().mockImplementation((url: string, opts?: { method?: string }) => {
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
                                slots: [{ time: '10:00:00', label: '10:00 AM', available: true }],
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
                            total_day_count: 3,
                            dentist_day_count: 2,
                            patient_same_day_count: 1,
                            has_patient_same_day: true,
                        }),
                });
            }
            if (opts?.method === 'POST' && url === '/app/appointments') {
                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            appointment: {
                                id: 777,
                                patient_id: 101,
                                patient_name: 'Santos, Mateo M.',
                                dentist_user_id: 10,
                                dentist_name: 'Dr. Dentist Cruz',
                                scheduling_type: 'fixed_one_hour',
                                purpose: 'Root Canal Therapy',
                                appointment_day: '2026-11-04',
                                scheduled_start_at: '2026-11-04 10:00:00',
                                time_label: '10:00 AM',
                                status: 'pending_confirmation',
                            },
                        }),
                });
            }
            return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
        });

        const onCreatedMock = vi.fn();
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
                onAppointmentCreated={onCreatedMock}
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('dayBookedCountBadge')).toHaveTextContent('2 doctor • 3 branch total');
            expect(screen.getByTestId('sameDayPatientWarning')).toBeInTheDocument();
        });

        fireEvent.change(screen.getByTestId('appointment-purpose-input'), {
            target: { value: 'Root Canal Therapy' },
        });
        expect(screen.getByTestId('requires-confirmation-toggle')).toBeChecked();
        const slotCheckbox = screen.getByTestId('slot-checkbox-10:00:00') as HTMLInputElement;
        expect(slotCheckbox.checked).toBe(false);
        fireEvent.click(slotCheckbox);
        expect(slotCheckbox.checked).toBe(true);

        fireEvent.click(screen.getByTestId('btnSaveAppointment'));

        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/app/appointments',
                expect.objectContaining({
                    method: 'POST',
                    body: expect.stringContaining('"purpose":"Root Canal Therapy"'),
                })
            );
            expect(global.fetch).toHaveBeenCalledWith(
                '/app/appointments',
                expect.objectContaining({
                    body: expect.stringContaining('"requires_confirmation":true'),
                })
            );
            expect(onCreatedMock).toHaveBeenCalledTimes(1);
        });
    });

    it('lazy-loads Billing & Payments tab summary and handles Starter plan restriction notice in AppointmentQuickView', async () => {
        global.fetch = vi
            .fn()
            .mockResolvedValueOnce({
                ok: true,
                json: () =>
                    Promise.resolve({
                        success: true,
                        can_view_billing: true,
                        visit_id: 91,
                        summary: { treatment_total: 4500, paid_amount: 1500, balance_due: 3000 },
                        patient_running_balance: 3000,
                        invoices: [
                            {
                                id: 301,
                                invoice_number: 'INV-2026-0301',
                                invoice_status: 'issued',
                                payment_status: 'partial',
                                total_amount: 4500,
                                amount_paid: 1500,
                                balance_due: 3000,
                                issued_at: '2026-11-04',
                            },
                        ],
                    }),
            })
            .mockResolvedValueOnce({
                ok: true,
                json: () =>
                    Promise.resolve({
                        success: true,
                        can_view_billing: false,
                        restriction_reason: 'PLAN_UPGRADE_REQUIRED',
                        message: 'Billing ledger details require Clinic Pro.',
                    }),
            });

        const { rerender } = render(
            <AppointmentQuickView
                isOpen={true}
                appointment={mockAppointments[0]!}
                branchName="Makati Main Branch"
                onClose={vi.fn()}
            />
        );

        fireEvent.click(screen.getByTestId('quickViewTabBilling'));

        await waitFor(() => {
            expect(screen.getByText('INV-2026-0301')).toBeInTheDocument();
            expect(screen.getAllByText(/4,500\.00/).length).toBeGreaterThanOrEqual(2);
        });

        rerender(
            <AppointmentQuickView
                isOpen={true}
                appointment={{ ...mockAppointments[0]!, id: 502 }}
                branchName="Makati Main Branch"
                onClose={vi.fn()}
            />
        );

        fireEvent.click(screen.getByTestId('quickViewTabBilling'));

        await waitFor(() => {
            expect(screen.getByTestId('quickViewBillingRestricted')).toHaveTextContent(
                'Billing ledger details require Clinic Pro.'
            );
        });
    });

    it('renders Send Reminder, Check In, Start Visit, and Duplicate controls per role and hides writes in read-only mode', async () => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ success: true, message: 'Reminder queued.' }),
        });

        const onDuplicateMock = vi.fn();
        const { rerender } = render(
            <AppointmentQuickView
                isOpen={true}
                appointment={{ ...mockAppointments[0]!, purpose: 'Dental Prophylaxis' }}
                branchName="Makati Main Branch"
                isReadOnly={false}
                canManageStatus={true}
                canSendReminder={true}
                canCheckIn={true}
                canStartVisit={true}
                isDoctor={true}
                currentUserId={10}
                onDuplicate={onDuplicateMock}
                onClose={vi.fn()}
            />
        );

        expect(screen.getByTestId('btnQuickViewStartVisit')).toBeInTheDocument();
        expect(screen.getByTestId('btnQuickViewCheckIn')).toBeInTheDocument();
        expect(screen.getByTestId('btnQuickViewSendReminder')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('btnQuickViewSendReminder'));
        await waitFor(() => {
            expect(global.fetch).toHaveBeenCalledWith(
                '/app/appointments/501/remind',
                expect.objectContaining({ method: 'POST' })
            );
            expect(screen.getByTestId('quickViewSuccessAlert')).toHaveTextContent('Reminder queued.');
        });

        fireEvent.click(screen.getByTestId('btnQuickViewDuplicate'));
        expect(onDuplicateMock).toHaveBeenCalledTimes(1);

        // Read-only mode hides operational actions
        rerender(
            <AppointmentQuickView
                isOpen={true}
                appointment={{ ...mockAppointments[0]!, purpose: 'Dental Prophylaxis' }}
                branchName="Makati Main Branch"
                isReadOnly={true}
                canManageStatus={true}
                canSendReminder={true}
                canCheckIn={true}
                canStartVisit={true}
                isDoctor={true}
                currentUserId={10}
                onDuplicate={onDuplicateMock}
                onClose={vi.fn()}
            />
        );

        expect(screen.getByTestId('quickViewReadOnlyBadge')).toBeInTheDocument();
        expect(screen.queryByTestId('btnQuickViewStartVisit')).not.toBeInTheDocument();
        expect(screen.queryByTestId('btnQuickViewCheckIn')).not.toBeInTheDocument();
        expect(screen.queryByTestId('btnQuickViewSendReminder')).not.toBeInTheDocument();
        expect(screen.getByTestId('btnQuickViewReschedule')).toBeDisabled();
    });

    it('wires QuickView Duplicate action in CalendarPage to open CreateAppointmentModal prefilled with purpose and disables creation when isReadOnly is true', async () => {
        const apptWithPurpose = [
            {
                ...mockAppointments[0]!,
                purpose: 'Dental Prophylaxis',
            },
        ];

        const { rerender } = render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={apptWithPurpose}
                canCreate={true}
                isReadOnly={false}
            />
        );

        fireEvent.click(screen.getByText('Santos, Mateo M.'));

        await waitFor(() => {
            expect(screen.getByText('Dental Prophylaxis')).toBeInTheDocument();
            expect(screen.getByTestId('btnQuickViewDuplicate')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId('btnQuickViewDuplicate'));

        await waitFor(() => {
            expect(screen.getByRole('heading', { name: 'Create Appointment' })).toBeInTheDocument();
            const purposeInput = screen.getByTestId('appointment-purpose-input') as HTMLInputElement;
            expect(purposeInput.value).toBe('Dental Prophylaxis');
        });

        rerender(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Makati Main Branch', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={apptWithPurpose}
                canCreate={false}
                isReadOnly={true}
            />
        );

        expect(screen.getByTestId('calendarReadOnlyBanner')).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Create Appointment' })).not.toBeInTheDocument();
    });

    it('derives Week view time bounds directly from the active branch structured_hours', async () => {
        // Branch A: 10:00 AM - 6:00 PM
        currentMockBranch = {
            ...defaultMockBranch,
            id: 1,
            name: 'Branch A (10-6)',
            structured_hours: {
                mon: { open: true, start: '10:00', end: '18:00' },
                tue: { open: true, start: '10:00', end: '18:00' },
                wed: { open: true, start: '10:00', end: '18:00' },
                thu: { open: true, start: '10:00', end: '18:00' },
                fri: { open: true, start: '10:00', end: '18:00' },
                sat: { open: true, start: '10:00', end: '18:00' },
                sun: { open: false, start: null, end: null },
            },
        };

        const { unmount } = render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 1, name: 'Branch A (10-6)', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={[]}
                canCreate={true}
                isReadOnly={false}
            />
        );

        fireEvent.click(screen.getByRole('tab', { name: /Week/i }));
        await waitFor(() => {
            expect(screen.getByText('10am')).toBeInTheDocument();
        });
        expect(screen.queryByText('8am')).not.toBeInTheDocument();
        unmount();

        // Branch B: 8:00 AM - 5:00 PM
        currentMockBranch = {
            ...defaultMockBranch,
            id: 2,
            name: 'Branch B (8-5)',
            structured_hours: {
                mon: { open: true, start: '08:00', end: '17:00' },
                tue: { open: true, start: '08:00', end: '17:00' },
                wed: { open: true, start: '08:00', end: '17:00' },
                thu: { open: true, start: '08:00', end: '17:00' },
                fri: { open: true, start: '08:00', end: '17:00' },
                sat: { open: false, start: null, end: null },
                sun: { open: false, start: null, end: null },
            },
        };

        render(
            <CalendarPage
                tenant={{ id: 1, name: 'Metro Dental Aesthetics' }}
                branch={{ id: 2, name: 'Branch B (8-5)', timezone: 'Asia/Manila' }}
                dentists={mockDentists}
                patients={mockPatients}
                selectedDentistId={10}
                currentMonth="2026-11"
                currentDate="2026-11-04"
                appointments={[]}
                canCreate={true}
                isReadOnly={false}
            />
        );

        fireEvent.click(screen.getByRole('tab', { name: /Week/i }));
        await waitFor(() => {
            expect(screen.getByText('8am')).toBeInTheDocument();
        });
        expect(screen.queryByText('6pm')).not.toBeInTheDocument();
    });

    it('surfaces closed-day/off-duty availability reason, disables booking, and re-fetches slots when active branch changes', async () => {
        global.fetch = vi.fn().mockImplementation((url: string) => {
            if (url.includes('/app/calendar/slots')) {
                if (currentMockBranch.id === 2) {
                    return Promise.resolve({
                        ok: true,
                        json: () =>
                            Promise.resolve({
                                success: true,
                                data: {
                                    is_working_day: false,
                                    reason: 'branch_closed',
                                    slots: [],
                                },
                            }),
                    });
                }

                return Promise.resolve({
                    ok: true,
                    json: () =>
                        Promise.resolve({
                            success: true,
                            data: {
                                is_working_day: true,
                                reason: null,
                                slots: [
                                    {
                                        time: '10:00:00',
                                        label: '10:00 AM - 11:00 AM',
                                        available: true,
                                    },
                                ],
                            },
                        }),
                });
            }

            return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
        });

        currentMockBranch = { ...defaultMockBranch, id: 1, name: 'Branch A (10-6)' };
        const { rerender } = render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
                branchName="Branch A (10-6)"
            />
        );

        await waitFor(() => {
            expect(screen.getAllByText(/10:00 AM - 11:00 AM/i).length).toBeGreaterThanOrEqual(1);
        });

        // Switch active branch context to Branch B where the selected day is closed
        currentMockBranch = { ...defaultMockBranch, id: 2, name: 'Branch B (Closed)' };
        rerender(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-11-04"
                branchName="Branch B (Closed)"
            />
        );

        await waitFor(() => {
            expect(screen.getByText(/This branch is closed on the selected date/i)).toBeInTheDocument();
        });
        expect(screen.getByTestId('btnSaveAppointment')).toBeDisabled();
    });

    it('blocks submitting past dates in CreateAppointmentModal with clear validation message', async () => {
        render(
            <CreateAppointmentModal
                isOpen={true}
                onClose={vi.fn()}
                dentists={mockDentists}
                patients={mockPatients}
                defaultDentistId={10}
                defaultDate="2026-10-31"
                defaultSlot="09:00:00"
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('btnSaveAppointment')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId('btnSaveAppointment'));

        await waitFor(() => {
            expect(screen.getByText(/Please select a future appointment date and time\./i)).toBeInTheDocument();
        });
        expect(global.fetch).not.toHaveBeenCalledWith('/app/appointments', expect.anything());
    });
});
