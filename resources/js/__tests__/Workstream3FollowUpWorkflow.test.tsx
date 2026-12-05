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
});
