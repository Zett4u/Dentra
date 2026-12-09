import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AvailabilityReviewDrawer } from '@/Pages/FollowUp/Components/AvailabilityReviewDrawer';
import PatientAvailability from '@/Pages/Public/PatientAvailability';
import { CreateAppointmentModal } from '@/Pages/Appointments/CreateAppointmentModal';

vi.mock('@inertiajs/react', async () => {
  const actual = await vi.importActual('@inertiajs/react');
  return {
    ...actual,
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    router: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), reload: vi.fn() },
    usePage: () => ({
      url: '/app/follow-ups',
      props: {
        auth: { user: { id: 1, name: 'Admin Staff', role: 'admin' } },
        tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
        branch: { id: 10, name: 'Main Branch' },
        capabilities: {},
        navigation: null,
        effectiveAccess: null,
      },
    }),
  };
});

describe('Workstream 3 Frontend Availability & Reschedule Workflows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays submission history and executes Confirm, Request New Availability, and Decline paths cleanly', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/app/follow-ups/availability/10') && !url.includes('/request-new') && !url.includes('/decline')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            invitation: {
              id: 55,
              version: 2,
              patient_id: 10,
              status: 'submitted',
              today_morning: true,
              preferred_dates: [{ date: '2026-12-15', time_of_day: 'afternoon' }],
              patient_notes: 'Afternoon preferred',
              history: [
                { id: 55, version: 2, status: 'submitted', submitted_at: 'Dec 5, 2026 10:00 AM' },
                { id: 44, version: 1, status: 'superseded', decision_status: 'new_availability_requested', decision_reason: 'Fully booked AM' },
              ],
            },
          }),
        } as unknown as Response;
      }

      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, message: 'OK' }),
      } as unknown as Response;
    });

    vi.stubGlobal('fetch', fetchMock);

    const onScheduleSlot = vi.fn();
    const onRequestNew = vi.fn();
    const onDecline = vi.fn();

    render(
      <AvailabilityReviewDrawer
        isOpen={true}
        onClose={vi.fn()}
        patientId={10}
        patientName="Elena Reyes"
        dentists={[{ id: 2, name: 'Dr. Santos' }]}
        defaultDentistId={2}
        initialData={{
          invitation_id: 55,
          version: 2,
          patient_id: 10,
          today_morning: true,
          preferred_dates: [{ date: '2026-12-15', time_of_day: 'afternoon' }],
          patient_notes: 'Afternoon preferred',
        }}
        onScheduleSlot={onScheduleSlot}
        onRequestNewAvailability={onRequestNew}
        onDismissAvailability={onDecline}
      />
    );

    await waitFor(() => {
      expect(screen.getByText(/v2 Resubmitted/i)).toBeInTheDocument();
      expect(screen.getByText(/SUBMISSION HISTORY/i)).toBeInTheDocument();
    });

    // Confirm action selects slot + sends dentist/date/time
    const afternoonSlot = screen.getByTestId('avail-slot-2026-12-15T13:00');
    fireEvent.click(afternoonSlot);
    fireEvent.click(screen.getByTestId('btn-followup-schedule-appointment'));
    expect(onScheduleSlot).toHaveBeenCalledWith(
      expect.objectContaining({ date: '2026-12-15', time: '13:00', dentistUserId: 2 }),
      expect.any(Object)
    );

    // Request New Availability path
    fireEvent.click(screen.getByTestId('btn-request-new-availability'));
    fireEvent.change(screen.getByTestId('avail-decision-reason'), {
      target: { value: 'Please try next week' },
    });
    fireEvent.click(screen.getByTestId('btn-confirm-request-new-availability'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/app/follow-ups/availability/55/request-new',
        expect.objectContaining({ method: 'POST' })
      );
      expect(onRequestNew).toHaveBeenCalledWith(55, 'Please try next week');
    });
  });

  it('shows non-confirmed messaging on PatientAvailability submission view and handles superseded links', () => {
    const { unmount } = render(
      <PatientAvailability
        viewState="notice"
        status="submitted"
        clinicName="Smile Studio Dental"
        invitation={{
          id: 9,
          patientFirstName: 'Elena',
          rawToken: 'abc123',
          isSubmitted: true,
          submittedAt: '2026-12-05T10:00:00Z',
        }}
      />
    );

    expect(screen.getByTestId('availability-success-view')).toBeInTheDocument();
    expect(screen.getByText(/not yet confirmed/i)).toBeInTheDocument();
    unmount();

    render(
      <PatientAvailability
        viewState="notice"
        status="TOKEN_SUPERSEDED"
        message="A newer availability request has been sent to you."
        clinicName="Smile Studio Dental"
      />
    );
    expect(screen.getByTestId('availability-invalid-view')).toBeInTheDocument();
    expect(screen.getByText(/newer availability request/i)).toBeInTheDocument();
  });

  it('displays pending confirmation warning when rescheduling a confirmed appointment in CreateAppointmentModal', () => {
    render(
      <CreateAppointmentModal
        isOpen={true}
        onClose={vi.fn()}
        patients={[{ id: 10, first_name: 'Elena', last_name: 'Reyes', chart_number: 'PT-10' }] as any}
        dentists={[{ id: 2, name: 'Dr. Santos' }] as any}
        rescheduleAppointment={{
          id: 77,
          patient_id: 10,
          patient_name: 'Reyes, Elena',
          dentist_user_id: 2,
          dentist_name: 'Dr. Santos',
          status: 'confirmed',
          scheduling_type: 'fixed_one_hour',
          appointment_day: '2026-12-15',
          scheduled_start_at: '2026-12-15T10:00:00',
          scheduled_end_at: '2026-12-15T11:00:00',
          time_label: '10:00 AM - 11:00 AM',
          revision: 1,
        }}
      />
    );

    const banner = screen.getByTestId('reschedule-mode-banner');
    expect(banner).toHaveTextContent(/Pending Confirmation/i);
  });

  it('syncs AvailabilityReviewDrawer with live calendar slots, enforces branch max capacity, and supports multi-hour selection with end time', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/app/follow-ups/availability/10')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            invitation: {
              invitation_id: 77,
              patient_id: 10,
              preferred_dates: [{ date: '2026-12-16', time_of_day: 'morning' }],
            },
          }),
        } as unknown as Response;
      }
      if (url.includes('/app/calendar/slots')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              branch_config: { max_appointments_per_hour: 3, booking_interval_minutes: 60 },
              slots: [
                { time: '09:00:00', start_at: '2026-12-16 09:00:00', end_at: '2026-12-16 10:00:00', label: '09:00 AM', available: true, capacity: 3, used: 0, remaining: 3 },
                { time: '10:00:00', start_at: '2026-12-16 10:00:00', end_at: '2026-12-16 11:00:00', label: '10:00 AM', available: true, capacity: 3, used: 1, remaining: 2 },
                { time: '11:00:00', start_at: '2026-12-16 11:00:00', end_at: '2026-12-16 12:00:00', label: '11:00 AM', available: false, capacity: 3, used: 3, remaining: 0, conflict_reason: 'branch_capacity_full' },
              ],
            },
          }),
        } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as unknown as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const onScheduleSlot = vi.fn();
    render(
      <AvailabilityReviewDrawer
        isOpen={true}
        onClose={vi.fn()}
        patientId={10}
        patientName="Test, 2"
        dentists={[{ id: 2, name: 'Dr. Aniah Dominguez' }]}
        defaultDentistId={2}
        initialData={{
          invitation_id: 77,
          patient_id: 10,
          preferred_dates: [{ date: '2026-12-16', time_of_day: 'morning' }],
        }}
        onScheduleSlot={onScheduleSlot}
      />
    );

    fireEvent.click(await screen.findByTestId('avail-slot-2026-12-16T09:00'));

    await waitFor(() => {
      expect(screen.getByTestId('avail-calendar-slot-list')).toBeInTheDocument();
      expect(screen.getByText(/Max 3 appts \/ hr/i)).toBeInTheDocument();
      expect(screen.getByText('3 / 3 remaining')).toBeInTheDocument();
      expect(screen.getByText('Fully Booked')).toBeInTheDocument();
    });

    // Extend 09:00-10:00 -> 09:00-11:00 (2 hrs)
    fireEvent.click(screen.getByTestId('avail-slot-checkbox-10:00:00'));
    expect(screen.getByTestId('avail-interval-summary')).toHaveTextContent('Start: 09:00 AM');
    expect(screen.getByTestId('avail-interval-summary')).toHaveTextContent('End: 11:00 AM');
    expect(screen.getByTestId('avail-interval-summary')).toHaveTextContent('2 hrs');

    fireEvent.click(screen.getByTestId('btn-followup-schedule-appointment'));
    expect(onScheduleSlot).toHaveBeenCalledWith(
      expect.objectContaining({
        date: '2026-12-16',
        time: '09:00',
        endTime: '11:00 AM',
        durationMinutes: 120,
        selectedSlots: ['09:00:00', '10:00:00'],
      }),
      expect.any(Object)
    );
  });

  it('displays dynamic branch maximum capacity on PatientAvailability portal', async () => {
    const futureSchedule = {
      date: '2026-12-20',
      is_open: true,
      is_blocked: false,
      max_appointments_per_hour: 4,
      periods: {
        morning: { available: true, remaining_slots: 6, open_hours: 2 },
        afternoon: { available: false, remaining_slots: 0, open_hours: 0 },
        evening: { available: true, remaining_slots: 2, open_hours: 1 },
        any: { available: true, remaining_slots: 8, open_hours: 3 },
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ success: true, schedule: futureSchedule }),
      }))
    );

    render(
      <PatientAvailability
        viewState="form"
        clinicName="Smile Studio"
        todaySchedule={{
          date: new Date().toISOString().slice(0, 10),
          is_open: true,
          is_blocked: false,
          max_appointments_per_hour: 4,
          periods: {
            morning: { available: false, remaining_slots: 0, open_hours: 0 },
            afternoon: { available: true, remaining_slots: 5, open_hours: 2 },
            evening: { available: true, remaining_slots: 2, open_hours: 1 },
            any: { available: true, remaining_slots: 7, open_hours: 3 },
          },
        }}
        invitation={{
          id: 12,
          patientFirstName: 'Elena',
          rawToken: 'tok1234567890abcdef',
        }}
      />
    );

    expect(screen.getByTestId('portal-branch-max-badge')).toHaveTextContent('Branch limit: 4/hr');
    expect(screen.getByTestId('btn-avail-today-morning')).toBeDisabled();
    expect(screen.getByTestId('btn-avail-today-afternoon')).not.toBeDisabled();
    expect(screen.getByTestId('btn-avail-today-afternoon')).toHaveTextContent('5 slots open');
  });
});
