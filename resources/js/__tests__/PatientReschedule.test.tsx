import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import PatientReschedule, { type PatientRescheduleProps } from '@/Pages/Appointments/PatientReschedule';
import PatientConfirmation from '@/Pages/Appointments/PatientConfirmation';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ children, href, ...rest }: any) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
}));

vi.mock('@/Layouts/PublicSiteLayout', () => ({
    default: ({ children }: { children: React.ReactNode }) => <div data-testid="public-layout">{children}</div>,
}));

vi.mock('axios', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        isAxiosError: (err: any) => Boolean(err?.isAxiosError),
    },
}));

const mockedAxios = axios as unknown as {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
};

const decemberDates = [
    { date: '2026-11-29', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-11-30', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-01', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-02', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-03', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-04', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-05', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-06', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-07', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-08', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-09', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-10', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-11', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-12', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-13', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-14', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-15', status: 'unavailable' as const, is_current_date: true },
    { date: '2026-12-16', status: 'available' as const, is_current_date: false },
    { date: '2026-12-17', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-18', status: 'available' as const, is_current_date: false },
    { date: '2026-12-19', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-20', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-21', status: 'available' as const, is_current_date: false },
    { date: '2026-12-22', status: 'available' as const, is_current_date: false },
    { date: '2026-12-23', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-24', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-25', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-26', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-27', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-28', status: 'available' as const, is_current_date: false },
    { date: '2026-12-29', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-30', status: 'unavailable' as const, is_current_date: false },
    { date: '2026-12-31', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-01', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-02', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-03', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-04', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-05', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-06', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-07', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-08', status: 'unavailable' as const, is_current_date: false },
    { date: '2027-01-09', status: 'unavailable' as const, is_current_date: false },
];

const baseProps: PatientRescheduleProps = {
    viewState: 'reschedule',
    status: 'ACTIVE',
    message: 'Your appointment time and duration will remain the same. Choose another available date.',
    clinicName: 'Dominguez Dental Aesthetics',
    branchName: 'Silang Flagship Branch',
    clinicPhone: '0917-000-0000',
    clinicEmail: 'care@clinic.local',
    appointment: {
        id: 55,
        patientFirstName: 'Marco',
        doctorName: 'Dr. Victoria Dominguez',
        clinicName: 'Dominguez Dental Aesthetics',
        branchName: 'Silang Flagship Branch',
        branchAddress: 'Silang, Cavite',
        purpose: 'Root Canal Therapy',
        appointmentDay: '2026-12-15',
        dateOnlyLabel: 'Tuesday, December 15, 2026',
        timeLabel: '10:30 AM - 1:30 PM',
        dateLabel: 'Tuesday, December 15, 2026 • 10:30 AM - 1:30 PM',
        durationMinutes: 180,
        status: 'confirmed',
        statusLabel: 'Confirmed',
        revision: 2,
        rawToken: 'valid-reschedule-token',
    },
    bounds: {
        minDate: '2026-12-15',
        maxDate: '2027-02-28',
        initialDate: '2026-12-15',
        initialMonth: '2026-12',
        branchTimezone: 'Asia/Manila',
        maxHorizonDays: 75,
        minAdvanceBookingMinutes: 0,
    },
    initialAvailability: {
        month: '2026-12',
        dates: decemberDates,
    },
    pendingRequest: null,
};

describe('PatientReschedule Two-Color Date-Only Calendar UI', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders expired or already-used token notice without querying calendar availability', () => {
        render(
            <PatientReschedule
                viewState="notice"
                status="TOKEN_ALREADY_USED"
                message="This reschedule link has already been used for a reschedule request."
                clinicName="Dominguez Dental Aesthetics"
                branchName="Silang Flagship Branch"
                clinicPhone="0917-000-0000"
                appointment={null}
                bounds={null}
                pendingRequest={{
                    requestedDay: '2026-12-21',
                    requestedDateLabel: 'Monday, December 21, 2026',
                    status: 'pending',
                    statusLabel: 'Pending Clinic Approval',
                }}
            />
        );

        expect(screen.getByText('Reschedule Request Already Submitted')).toBeInTheDocument();
        expect(screen.getByText(/Pending Clinic Approval/i)).toBeInTheDocument();
        expect(screen.getByText(/Monday, December 21, 2026/i)).toBeInTheDocument();
        expect(mockedAxios.get).not.toHaveBeenCalled();
    });

    it('shows unchanged appointment summary, strict green/gray legend, and disabled unavailable dates', () => {
        render(<PatientReschedule {...baseProps} />);

        expect(
            screen.getByText('Your appointment time and duration will remain the same. Choose another available date.')
        ).toBeInTheDocument();
        expect(screen.getByText('10:30 AM - 1:30 PM')).toBeInTheDocument();
        expect(screen.getByText('3 hours')).toBeInTheDocument();
        expect(screen.getByText('Root Canal Therapy')).toBeInTheDocument();
        expect(screen.getByText('Available')).toBeInTheDocument();
        expect(screen.getByText('Unavailable')).toBeInTheDocument();

        // Zero time-slot pickers or capacity counters rendered
        expect(screen.queryByText(/remaining/i)).not.toBeInTheDocument();
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

        const currentDayBtn = screen.getByRole('button', {
            name: /December 15, 2026 — Unavailable \(Current appointment date\)/i,
        });
        const fullDayBtn = screen.getByRole('button', {
            name: /December 17, 2026 — Unavailable/i,
        });
        const greenDayBtn = screen.getByRole('button', {
            name: /December 16, 2026 — Available/i,
        });

        expect(currentDayBtn).toBeDisabled();
        expect(currentDayBtn).toHaveAttribute('data-availability', 'unavailable');
        expect(fullDayBtn).toBeDisabled();
        expect(fullDayBtn).toHaveAttribute('data-availability', 'unavailable');
        expect(greenDayBtn).not.toBeDisabled();
        expect(greenDayBtn).toHaveAttribute('data-availability', 'available');

        // Clicking gray button does not open summary or enable submit
        fireEvent.click(fullDayBtn);
        expect(screen.queryByTestId('selectedDateSummaryCard')).not.toBeInTheDocument();
    });

    it('selects an available green date, supports keyboard navigation, and submits date-only payload', async () => {
        mockedAxios.post.mockResolvedValueOnce({
            data: {
                success: true,
                message: 'Your reschedule request has been submitted and is awaiting clinic approval.',
                request: {
                    id: 901,
                    status: 'pending',
                    statusLabel: 'Pending Clinic Approval',
                    originalDay: '2026-12-15',
                    originalDateLabel: 'Tuesday, December 15, 2026',
                    requestedDay: '2026-12-18',
                    requestedDateLabel: 'Friday, December 18, 2026',
                    timeLabel: '10:30 AM - 1:30 PM',
                    durationMinutes: 180,
                    purpose: 'Root Canal Therapy',
                    doctorName: 'Dr. Victoria Dominguez',
                    clinicName: 'Dominguez Dental Aesthetics',
                    branchName: 'Silang Flagship Branch',
                },
            },
        });

        render(<PatientReschedule {...baseProps} />);

        const dec16 = screen.getByRole('button', { name: /December 16, 2026 — Available/i });
        const dec18 = screen.getByRole('button', { name: /December 18, 2026 — Available/i });

        dec16.focus();
        fireEvent.keyDown(dec16, { key: 'ArrowRight' });
        expect(document.activeElement).toBe(dec18);

        fireEvent.click(dec18);

        expect(screen.getByTestId('summaryNewDate')).toHaveTextContent('Friday, December 18, 2026');
        expect(screen.getByTestId('summaryPreservedTime')).toHaveTextContent('10:30 AM - 1:30 PM');
        expect(screen.getByTestId('summaryPreservedDuration')).toHaveTextContent('3 hours');

        fireEvent.change(screen.getByLabelText(/Note for Clinic/i), {
            target: { value: 'Available all day Friday' },
        });

        fireEvent.click(screen.getByTestId('btnSubmitRescheduleDate'));

        await waitFor(() => {
            expect(mockedAxios.post).toHaveBeenCalledWith('/reschedule-appointment', {
                token: 'valid-reschedule-token',
                requested_day: '2026-12-18',
                expected_revision: 2,
                reason: 'Available all day Friday',
            });
            expect(screen.getByTestId('rescheduleRequestSubmittedCard')).toBeInTheDocument();
            expect(screen.getByText(/Pending Clinic Approval/i)).toBeInTheDocument();
        });
    });

    it('loads next month availability on navigation and refreshes calendar on 409 conflict', async () => {
        const janDates = decemberDates.map((_d, idx) => ({
            date: `2027-01-${String((idx % 28) + 1).padStart(2, '0')}`,
            status: idx === 10 ? ('available' as const) : ('unavailable' as const),
            is_current_date: false,
        }));

        const refreshedDecDates = decemberDates.map((d) =>
            d.date === '2026-12-18' ? { ...d, status: 'unavailable' as const } : d
        );

        mockedAxios.get
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    month: '2027-01',
                    branch_timezone: 'Asia/Manila',
                    min_date: '2026-12-15',
                    max_date: '2027-02-28',
                    expected_revision: 2,
                    dates: janDates,
                },
            })
            .mockResolvedValueOnce({
                data: {
                    success: true,
                    month: '2026-12',
                    branch_timezone: 'Asia/Manila',
                    min_date: '2026-12-15',
                    max_date: '2027-02-28',
                    expected_revision: 3,
                    dates: refreshedDecDates,
                },
            });

        mockedAxios.post.mockRejectedValueOnce({
            isAxiosError: true,
            response: {
                status: 409,
                data: {
                    message: 'That date is no longer available. Please choose another green date.',
                },
            },
        });

        render(<PatientReschedule {...baseProps} />);

        // Navigate next month then back to initial month
        fireEvent.click(screen.getByRole('button', { name: /Next month/i }));
        await waitFor(() => {
            expect(mockedAxios.get).toHaveBeenCalledWith('/reschedule-appointment/availability', {
                params: { token: 'valid-reschedule-token', month: '2027-01' },
            });
        });

        fireEvent.click(screen.getByRole('button', { name: /Previous month/i }));
        expect(screen.getByTestId('calendarMonthHeading')).toHaveTextContent('December 2026');

        // Attempt to submit Dec 18, encounter 409 race conflict, verify live refresh disables Dec 18
        fireEvent.click(screen.getByRole('button', { name: /December 18, 2026 — Available/i }));
        fireEvent.click(screen.getByTestId('btnSubmitRescheduleDate'));

        await waitFor(() => {
            expect(
                screen.getByText('That date is no longer available. Please choose another green date.')
            ).toBeInTheDocument();
        });

        await waitFor(() => {
            expect(mockedAxios.get).toHaveBeenCalledTimes(2);
            expect(
                screen.getByRole('button', { name: /December 18, 2026 — Unavailable/i })
            ).toBeDisabled();
        });
    });

    it('renders Reschedule button on PatientConfirmation and triggers session request', async () => {
        const originalLocation = window.location;
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...originalLocation, href: 'http://localhost/confirm-appointment' },
        });

        mockedAxios.post.mockResolvedValueOnce({
            data: {
                success: true,
                reschedule_url: '/reschedule-appointment?token=fresh-resched',
            },
        });

        render(
            <PatientConfirmation
                viewState="confirm"
                status="ACTIVE"
                message="Please confirm"
                clinicName="Dominguez Dental Aesthetics"
                appointment={{
                    id: 55,
                    patientFirstName: 'Marco',
                    doctorName: 'Dr. Victoria Dominguez',
                    clinicName: 'Dominguez Dental Aesthetics',
                    branchName: 'Silang Flagship Branch',
                    branchAddress: 'Silang',
                    dateLabel: 'Tuesday, December 15, 2026 • 10:30 AM - 1:30 PM',
                    purpose: 'Root Canal Therapy',
                    schedulingType: 'fixed_one_hour',
                    canReschedule: true,
                    rawToken: 'confirm-token-123',
                }}
            />
        );

        const rescheduleBtn = screen.getByRole('button', { name: /Need a different date\? Reschedule Appointment/i });
        expect(rescheduleBtn).toBeInTheDocument();
        fireEvent.click(rescheduleBtn);

        await waitFor(() => {
            expect(mockedAxios.post).toHaveBeenCalledWith('/confirm-appointment/reschedule-session', {
                token: 'confirm-token-123',
            });
            expect(window.location.href).toBe('/reschedule-appointment?token=fresh-resched');
        });

        Object.defineProperty(window, 'location', {
            configurable: true,
            value: originalLocation,
        });
    });

    it('checks an unavailable date, explains why original time is unavailable, and allows explicit alternative slot selection', async () => {
        mockedAxios.get.mockResolvedValueOnce({
            data: {
                success: true,
                date: '2026-12-17',
                original_time: '10:30:00',
                original_time_label: '10:30 AM - 1:30 PM',
                duration_minutes: 180,
                original_time_available: false,
                reason_code: 'OUTSIDE_BRANCH_OPERATING_HOURS',
                reason: 'Your original appointment time (10:30 AM) is outside clinic operating hours (13:00 - 18:00) on this date.',
                alternative_slots: [
                    { time: '13:00:00', label: '1:00 PM - 4:00 PM', end_time: '16:00:00' },
                    { time: '14:00:00', label: '2:00 PM - 5:00 PM', end_time: '17:00:00' },
                ],
            },
        });
        mockedAxios.post.mockResolvedValueOnce({
            data: {
                success: true,
                message: 'Submitted',
                request: {
                    id: 99,
                    status: 'pending',
                    statusLabel: 'Pending Clinic Approval',
                    originalDay: '2026-12-15',
                    originalDateLabel: 'Tuesday, December 15, 2026',
                    requestedDay: '2026-12-17',
                    requestedDateLabel: 'Thursday, December 17, 2026',
                    timeLabel: '1:00 PM - 4:00 PM',
                    durationMinutes: 180,
                    purpose: 'Root Canal Therapy',
                    doctorName: 'Dr. Jane Cruz',
                    clinicName: 'Dominguez Dental Aesthetics',
                    branchName: 'Silang Flagship Branch',
                },
            },
        });

        render(<PatientReschedule {...baseProps} />);

        fireEvent.change(screen.getByTestId('checkAlternativeDateInput'), { target: { value: '2026-12-17' } });
        fireEvent.click(screen.getByTestId('btnCheckAlternativeTimes'));

        await waitFor(() => {
            expect(screen.getByTestId('dateOptionsReason')).toHaveTextContent(
                'Your original appointment time (10:30 AM) is outside clinic operating hours'
            );
        });

        const altButtons = screen.getAllByTestId('alternativeSlotButton');
        expect(altButtons).toHaveLength(2);
        fireEvent.click(altButtons[0]!);

        expect(screen.getByTestId('summaryPreservedTime')).toHaveTextContent('1:00 PM - 4:00 PM');
        fireEvent.click(screen.getByTestId('btnSubmitRescheduleDate'));

        await waitFor(() => {
            expect(mockedAxios.post).toHaveBeenCalledWith('/reschedule-appointment', {
                token: 'valid-reschedule-token',
                requested_day: '2026-12-17',
                alternative_slot: '13:00:00',
                expected_revision: 2,
                reason: null,
            });
            expect(screen.getByTestId('rescheduleRequestSubmittedCard')).toBeInTheDocument();
        });
    });

    it('renders Reschedule button on PatientConfirmation for open_time appointments and triggers session request', async () => {
        const originalLocation = window.location;
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...originalLocation, href: 'http://localhost/confirm-appointment' },
        });

        mockedAxios.post.mockResolvedValueOnce({
            data: {
                success: true,
                reschedule_url: '/reschedule-appointment?token=open-time-token',
            },
        });

        render(
            <PatientConfirmation
                viewState="confirm"
                status="ACTIVE"
                message="Please confirm"
                clinicName="Dominguez Dental Aesthetics"
                appointment={{
                    id: 88,
                    patientFirstName: 'Marco',
                    doctorName: 'Dr. Victoria Dominguez',
                    clinicName: 'Dominguez Dental Aesthetics',
                    branchName: 'Silang Flagship Branch',
                    branchAddress: 'Silang',
                    dateLabel: 'Tuesday, December 15, 2026 • Open Time (Visit Anytime)',
                    purpose: 'Walk-in Checkup',
                    schedulingType: 'open_time',
                    canReschedule: true,
                    rawToken: 'confirm-open-token',
                }}
            />
        );

        const btn = screen.getByRole('button', { name: /Need a different date\? Reschedule Appointment/i });
        expect(btn).toBeInTheDocument();
        fireEvent.click(btn);

        await waitFor(() => {
            expect(mockedAxios.post).toHaveBeenCalledWith('/confirm-appointment/reschedule-session', {
                token: 'confirm-open-token',
            });
            expect(window.location.href).toBe('/reschedule-appointment?token=open-time-token');
        });

        Object.defineProperty(window, 'location', {
            configurable: true,
            value: originalLocation,
        });
    });

    it('renders Open Time mode clearly, hides fixed-time alternative lookup, and submits date-only payload', async () => {
        mockedAxios.post.mockResolvedValueOnce({
            data: {
                success: true,
                message: 'Submitted',
                request: {
                    id: 101,
                    schedulingType: 'open_time',
                    status: 'pending',
                    statusLabel: 'Pending Clinic Approval',
                    originalDay: '2026-12-15',
                    originalDateLabel: 'Tuesday, December 15, 2026',
                    requestedDay: '2026-12-18',
                    requestedDateLabel: 'Friday, December 18, 2026',
                    timeLabel: 'Open Time — Visit Anytime',
                    durationMinutes: null,
                    purpose: 'Walk-in Checkup',
                    doctorName: 'Dr. Victoria Dominguez',
                    clinicName: 'Dominguez Dental Aesthetics',
                    branchName: 'Silang Flagship Branch',
                },
            },
        });

        render(
            <PatientReschedule
                {...baseProps}
                message="This is an Open Time appointment — visit anytime during clinic hours. Choose another open clinic date."
                appointment={{
                    ...baseProps.appointment!,
                    schedulingType: 'open_time',
                    timeLabel: 'Open Time — Visit Anytime',
                    dateLabel: 'Tuesday, December 15, 2026 • Open Time — Visit Anytime',
                    durationMinutes: null,
                    rawToken: 'open-time-resched-token',
                }}
            />
        );

        expect(screen.getByText('Open Time — Visit Anytime')).toBeInTheDocument();
        expect(screen.getByText('Open Time (Visit Anytime)')).toBeInTheDocument();
        expect(screen.queryByTestId('btnCheckAlternativeTimes')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /December 18, 2026 — Available/i }));
        fireEvent.click(screen.getByTestId('btnSubmitRescheduleDate'));

        await waitFor(() => {
            expect(mockedAxios.post).toHaveBeenCalledWith('/reschedule-appointment', {
                token: 'open-time-resched-token',
                requested_day: '2026-12-18',
                expected_revision: 2,
                reason: null,
            });
            expect(screen.getByTestId('rescheduleRequestSubmittedCard')).toBeInTheDocument();
        });
    });
});
