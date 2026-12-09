import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import FollowUpCenterIndex from '@/Pages/FollowUp/Index';
import { AvailabilityReviewDrawer } from '@/Pages/FollowUp/Components/AvailabilityReviewDrawer';
import PatientAvailability from '@/Pages/Public/PatientAvailability';

vi.mock('@inertiajs/react', async () => {
  const actual = await vi.importActual('@inertiajs/react');
  return {
    ...actual,
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    router: {
      get: vi.fn(),
      post: vi.fn(),
      patch: vi.fn(),
      reload: vi.fn(),
    },
    usePage: () => ({
      url: '/app/follow-ups',
      props: {
        auth: {
          user: { id: 1, name: 'Admin Staff', role: 'admin' },
        },
        tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
        branch: { id: 10, name: 'Main Branch' },
        capabilities: {},
        navigation: null,
        effectiveAccess: null,
      },
    }),
  };
});

describe('Follow-Up Center Phase 4 Parity & Frontend Tests', () => {
  const baseFollowUps = [
    {
      id: 101,
      patient_id: 1,
      patient_name: 'Confirmed Patient',
      patient_chart_number: 'CH-101',
      patient_email: 'p1@example.com',
      patient_phone: '09171111111',
      dentist_user_id: 2,
      dentist_name: 'Dr. Santos',
      scheduling_type: 'fixed_slot',
      appointment_day: '2026-11-20',
      time_label: '10:00 AM',
      status: 'confirmed',
      revision: 1,
      notes: 'Post-op checkup',
      outstanding_balance: 0,
      invoice_balance: 0,
      package_balance: 0,
      is_missed_or_inactive: false,
      ready_to_schedule: false,
      email_status: 'sent',
      last_email_at: null,
      last_email_error: null,
    },
    {
      id: -55, // Debtor row with negative ID
      patient_id: 55,
      patient_name: 'Debtor Patient',
      patient_chart_number: 'CH-055',
      patient_email: 'debtor@example.com',
      patient_phone: '09175555555',
      dentist_user_id: 2,
      dentist_name: 'Dr. Santos',
      scheduling_type: 'fixed_slot',
      appointment_day: 'No Upcoming Appt',
      time_label: '—',
      status: 'scheduled',
      revision: 1,
      notes: 'Ledger liability',
      outstanding_balance: 4500,
      invoice_balance: 4500,
      package_balance: 0,
      is_missed_or_inactive: false,
      ready_to_schedule: false,
      email_status: 'not_sent',
      last_email_at: null,
      last_email_error: null,
    },
    {
      id: 103,
      patient_id: 3,
      patient_name: 'Inactive Patient',
      patient_chart_number: 'CH-103',
      patient_email: 'inactive@example.com',
      patient_phone: '09173333333',
      dentist_user_id: 2,
      dentist_name: 'Dr. Santos',
      scheduling_type: 'fixed_slot',
      appointment_day: '2026-10-15',
      time_label: '02:00 PM',
      status: 'no_show',
      revision: 1,
      notes: 'Missed root canal',
      outstanding_balance: 0,
      invoice_balance: 0,
      package_balance: 0,
      is_missed_or_inactive: true,
      ready_to_schedule: false,
      email_status: 'not_sent',
      last_email_at: null,
      last_email_error: null,
    },
  ];

  const defaultProps = {
    tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
    branch: { id: 10, name: 'Main Branch', timezone: 'Asia/Manila' },
    activeTab: 'all',
    clinicalFilter: 'all',
    dentistFilter: 0,
    searchQuery: '',
    emailStatusFilter: 'all',
    tabCounts: {
      all: 3,
      pending_confirmation: 0,
      confirmed: 1,
      inactive: 1,
      with_balance: 1,
      ready_to_schedule: 0,
    },
    clinicalCounts: {
      all: 0,
      due_today: 0,
      overdue: 0,
      upcoming: 0,
      closed: 0,
    },
    appointmentFollowUps: baseFollowUps,
    clinicalFollowUps: [],
    emailDeliveries: [],
    dentists: [{ id: 2, name: 'Dr. Santos', specialization: 'Orthodontics' }],
    workforceUsers: [],
    patients: [],
    isReadOnly: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('suppresses Date Filter dropdown on with_balance and inactive tabs, but keeps it on all', () => {
    // 1. On "all" tab, Date Filter should be rendered
    const { unmount } = render(<FollowUpCenterIndex {...defaultProps} activeTab="all" />);
    expect(screen.getByTestId('followup-date-filter')).toBeInTheDocument();
    unmount();

    // 2. On "with_balance" tab, Date Filter must be suppressed
    const { unmount: unmountBalance } = render(<FollowUpCenterIndex {...defaultProps} activeTab="with_balance" />);
    expect(screen.queryByTestId('followup-date-filter')).not.toBeInTheDocument();
    unmountBalance();

    // 3. On "inactive" tab, Date Filter must be suppressed
    render(<FollowUpCenterIndex {...defaultProps} activeTab="inactive" />);
    expect(screen.queryByTestId('followup-date-filter')).not.toBeInTheDocument();
  });

  it('wires Remind action on confirmed appointment to /app/appointments/{id}/remind', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, message: 'Appointment reminder email queued.' }),
    });
    global.fetch = mockFetch;

    render(<FollowUpCenterIndex {...defaultProps} activeTab="confirmed" />);

    const remindBtn = screen.getByTestId('btn-remind-appt-101');
    fireEvent.click(remindBtn);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/app/appointments/101/remind',
        expect.objectContaining({ method: 'POST' })
      );
    });
  });

  it('allows send balance for debtor rows with negative IDs and posts to /app/follow-ups/payment-remind', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, message: 'Payment reminder queued.' }),
    });
    global.fetch = mockFetch;

    render(<FollowUpCenterIndex {...defaultProps} activeTab="with_balance" />);

    const sendBalanceBtn = screen.getByTestId('btn-send-balance--55');
    fireEvent.click(sendBalanceBtn);

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/app/follow-ups/payment-remind',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ patient_id: 55 }),
        })
      );
    });
  });

  it('updates bulk action bar dynamically across confirmed, inactive, and with_balance tabs', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, sent: 1 }),
    });
    global.fetch = mockFetch;

    // 1. Confirmed tab -> Bulk Remind
    const { unmount } = render(<FollowUpCenterIndex {...defaultProps} activeTab="confirmed" />);
    const bulkBtnConfirmed = screen.getByTestId('btn-bulk-resend-confirmations');
    expect(bulkBtnConfirmed).toHaveTextContent(/Bulk Send Appointment Reminders/);

    fireEvent.click(screen.getByTestId('followup-select-row-101'));
    expect(bulkBtnConfirmed).toHaveTextContent(/Bulk Remind \(1\)/);

    fireEvent.click(bulkBtnConfirmed);
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/app/follow-ups/bulk-remind',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"appointment_ids":[101]'),
        })
      );
    });
    unmount();

    // 2. With Balance tab -> Bulk Send Payment Reminders
    render(<FollowUpCenterIndex {...defaultProps} activeTab="with_balance" />);
    const bulkBtnBalance = screen.getByTestId('btn-bulk-resend-confirmations');
    expect(bulkBtnBalance).toHaveTextContent(/Bulk Send Payment Reminders/);

    fireEvent.click(screen.getByTestId('followup-select-row--55'));
    expect(bulkBtnBalance).toHaveTextContent(/Bulk Send Balance \(1\)/);

    fireEvent.click(bulkBtnBalance);
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/app/follow-ups/bulk-payment-reminders',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"patient_ids":[55]'),
        })
      );
    });
  });

  it('renders AvailabilityReviewDrawer with Apple/iOS style slots and enables scheduling on selection', () => {
    const onScheduleSlot = vi.fn();
    const onClose = vi.fn();

    render(
      <AvailabilityReviewDrawer
        isOpen={true}
        onClose={onClose}
        patientId={10}
        patientName="Maria Santos"
        patientEmail="maria@example.com"
        patientPhone="09171234567"
        doctorName="Dr. Santos"
        initialData={{
          patient_id: 10,
          patient_name: 'Maria Santos',
          today_morning: true,
          today_afternoon: false,
          today_evening: false,
          preferred_dates: [{ date: '2026-11-28', time_of_day: 'morning' }],
          patient_notes: 'Prefers morning cleaning',
        }}
        onScheduleSlot={onScheduleSlot}
      />
    );

    expect(screen.getByTestId('followup-availability-modal')).toBeInTheDocument();
    expect(screen.getAllByText('Maria Santos').length).toBeGreaterThan(0);
    expect(screen.getByText(/Prefers morning cleaning/)).toBeInTheDocument();

    const scheduleBtn = screen.getByTestId('btn-followup-schedule-appointment');
    expect(scheduleBtn).toBeDisabled();

    // Select the morning slot
    const slotMorning = screen.getAllByTestId(/avail-slot-.*T09:00/)[0]!;
    fireEvent.click(slotMorning);

    expect(screen.getByTestId('avail-selected-slot-text')).toHaveTextContent(/Today · Morning/);
    expect(scheduleBtn).not.toBeDisabled();

    fireEvent.click(scheduleBtn);
    expect(onScheduleSlot).toHaveBeenCalledWith(
      expect.objectContaining({ timeOfDay: 'morning' }),
      expect.any(Object)
    );
  });

  it('renders PatientAvailability notice view when token is expired or invalid', () => {
    const { unmount } = render(
      <PatientAvailability
        viewState="notice"
        status="TOKEN_EXPIRED"
        message="This link has expired."
        clinicName="Smile Studio"
      />
    );
    expect(screen.getByTestId('availability-expired-view')).toBeInTheDocument();
    expect(screen.getByText('Link Expired')).toBeInTheDocument();
    unmount();

    render(
      <PatientAvailability
        viewState="notice"
        status="TOKEN_NOT_FOUND"
        message="Link not found."
        clinicName="Smile Studio"
      />
    );
    expect(screen.getByTestId('availability-invalid-view')).toBeInTheDocument();
    expect(screen.getByText('Invalid Link')).toBeInTheDocument();
  });

  it('renders Send Reminder invite action on inactive tab even if row has outstanding balance', () => {
    const inactiveWithBalance = [
      {
        ...baseFollowUps[2]!,
        outstanding_balance: 1500,
      },
    ];

    render(
      <FollowUpCenterIndex
        {...defaultProps}
        activeTab="inactive"
        appointmentFollowUps={inactiveWithBalance}
      />
    );

    expect(screen.getByTestId('btn-invite-appt-103')).toBeInTheDocument();
  });

  it('renders dynamic balance badges for Ledger Only, Subscription Only, and Both liabilities', () => {
    const variedBalanceRows = [
      {
        ...baseFollowUps[1]!,
        id: -55,
        outstanding_balance: 4500,
        invoice_balance: 4500,
        package_balance: 0,
      },
      {
        ...baseFollowUps[0]!,
        id: 102,
        patient_id: 2,
        patient_name: 'Sub Patient',
        outstanding_balance: 3000,
        invoice_balance: 0,
        package_balance: 3000,
      },
      {
        ...baseFollowUps[0]!,
        id: 104,
        patient_id: 4,
        patient_name: 'Both Patient',
        outstanding_balance: 7500,
        invoice_balance: 5000,
        package_balance: 2500,
      },
    ];

    render(
      <FollowUpCenterIndex
        {...defaultProps}
        activeTab="with_balance"
        appointmentFollowUps={variedBalanceRows}
      />
    );

    // 1. Ledger Only badge
    const ledgerOnlyBadge = screen.getByTestId('followup-ledger-balance--55');
    expect(ledgerOnlyBadge).toHaveTextContent(/Ledger Only/);
    expect(ledgerOnlyBadge).toHaveTextContent(/4,500/);

    // 2. Subscription Only badge
    const subOnlyBadge = screen.getByTestId('followup-package-balance-102');
    expect(subOnlyBadge).toHaveTextContent(/Subscription Only/);
    expect(subOnlyBadge).toHaveTextContent(/3,000/);

    // 3. Both liabilities
    const bothLedger = screen.getByTestId('followup-ledger-balance-104');
    const bothPkg = screen.getByTestId('followup-package-balance-104');
    expect(bothLedger).toHaveTextContent(/Ledger:.*5,000/);
    expect(bothPkg).toHaveTextContent(/Subscription:.*2,500/);
  });

  it('repairs Recall overflow status updates in-place, preserves URL/tab/filters, guards failed/duplicate requests, and removes underscores', async () => {
    const { router } = await import('@inertiajs/react');
    const recallRows = [
      {
        id: 21,
        patient_id: 1,
        patient_name: 'Elena Reyes',
        patient_chart_number: 'CH-210',
        patient_email: 'elena@example.com',
        patient_phone: '09170000001',
        source_visit_id: null,
        source_appointment_id: null,
        linked_appointment_id: null,
        responsible_user_id: 2,
        responsible_user_name: 'Dr. Santos',
        followup_type: 'post_treatment',
        recommended_due_date: '2026-12-07',
        interval_label: '1 week',
        status: 'awaiting_response',
        urgency: 'due_today' as const,
        notes: 'Check healing',
        outcome_notes: null,
        cancellation_reason: null,
        reminder_count: 1,
        last_reminded_at: null,
        last_contacted_at: null,
        logs: [],
      },
      {
        id: 22,
        patient_id: 2,
        patient_name: 'Marco Cruz',
        patient_chart_number: 'CH-220',
        patient_email: null,
        patient_phone: null,
        source_visit_id: null,
        source_appointment_id: null,
        linked_appointment_id: null,
        responsible_user_id: 2,
        responsible_user_name: 'Dr. Santos',
        followup_type: 'recall',
        recommended_due_date: '2026-12-01',
        interval_label: '6 months',
        status: 'scheduled',
        urgency: 'overdue' as const,
        notes: null,
        outcome_notes: null,
        cancellation_reason: null,
        reminder_count: 0,
        last_reminded_at: null,
        last_contacted_at: null,
        logs: [],
      },
    ];

    let failNext = true;
    const mockFetch = vi.fn(async () => {
      if (failNext) {
        return {
          ok: false,
          status: 500,
          headers: { get: () => 'application/json' },
          json: async () => ({ message: 'Server error updating recall' }),
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          success: true,
          status: 'contacted',
          follow_up: { status: 'contacted', outcome_notes: 'Spoke with patient' },
        }),
      };
    });
    global.fetch = mockFetch as unknown as typeof fetch;

    render(
      <FollowUpCenterIndex
        {...defaultProps}
        initialSection="clinical_recalls"
        clinicalFilter="due_today"
        dentistFilter={2}
        searchQuery="Elena"
        clinicalCounts={{ all: 2, due_today: 1, overdue: 1, upcoming: 0, closed: 0 }}
        clinicalFollowUps={recallRows}
      />
    );

    expect(screen.getByTestId('clinical-recalls-section')).toBeInTheDocument();
    // Raw awaiting_response status renders without underscores
    expect(screen.getByText('Awaiting response')).toBeInTheDocument();
    expect(screen.queryByText('awaiting_response')).not.toBeInTheDocument();

    // Failed request does NOT falsely update UI status and surfaces Retry recovery
    fireEvent.click(screen.getByTestId('btn-cf-contacted-21'));
    await waitFor(() => {
      expect(screen.getByTestId('followup-toast')).toHaveTextContent(/Server error updating recall/);
    });
    expect(screen.getByText('Awaiting response')).toBeInTheDocument();

    // Recover via toast Retry button -> updates record in-place and stays on Recalls without full-page navigation
    failNext = false;
    fireEvent.click(screen.getByTestId('btn-followup-toast-retry'));
    await waitFor(() => {
      expect(screen.getByText('Contacted')).toBeInTheDocument();
    });
    expect(screen.getByTestId('clinical-recalls-section')).toBeInTheDocument();
    expect(screen.getByTestId('followup-search-input')).toHaveValue('Elena');
    expect(router.get).not.toHaveBeenCalled();

    // Filter badge click passes section: 'clinical_recalls' and switching back to Follow-Ups passes section: 'legacy_tabs'
    fireEvent.click(screen.getByTestId('clinical-filter-overdue'));
    expect(router.get).toHaveBeenCalledWith(
      '/app/follow-ups',
      expect.objectContaining({ section: 'clinical_recalls', clinical_filter: 'overdue' }),
      expect.any(Object)
    );

    fireEvent.click(screen.getByTestId('mode-legacy-tabs'));
    fireEvent.click(screen.getByTestId('followup-tab-all'));
    expect(router.get).toHaveBeenLastCalledWith(
      '/app/follow-ups',
      expect.objectContaining({ section: 'legacy_tabs', tab: 'all' }),
      expect.any(Object)
    );
  });

  it('switches Card/List view cleanly without losing tab, selection, or filters and strips Email Log banner & underscores', () => {
    const deliveries = [
      {
        id: 77,
        event_type: 'followup.reminder_sent',
        recipient_reference: 'p1@example.com',
        subject_summary: 'Follow-up reminder check',
        resource_type: 'clinical_follow_up',
        resource_id: 21,
        status: 'failed_retryable',
        delivery_outcome: 'confirmed_failed',
        provider_message_id: null,
        attempt_count: 2,
        last_error: 'Temporary SMTP error',
        updated_at: 'Dec 7, 2026 3:00 AM',
      },
    ];

    render(
      <FollowUpCenterIndex
        {...defaultProps}
        activeTab="all"
        searchQuery="Patient"
        emailDeliveries={deliveries}
      />
    );

    // Select one row (partial selection) in List View -> table header checkbox is indeterminate & no duplicate bulk button
    fireEvent.click(screen.getByTestId('followup-select-row-101'));
    expect(screen.getByTestId('toolbar-selected-count')).toHaveTextContent('1 of 3 selected');
    const tableSelectAll = screen.getByTestId('followup-select-all') as HTMLInputElement;
    expect(tableSelectAll.indeterminate).toBe(true);
    expect(screen.queryByTestId('toolbar-bulk-action')).not.toBeInTheDocument();
    expect(screen.getByTestId('btn-bulk-action-floating')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-view-card'));
    expect(screen.getByTestId('followup-card-grid')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-selected-count')).toHaveTextContent('1 of 3 selected');
    expect((screen.getByTestId('toolbar-select-all') as HTMLInputElement).indeterminate).toBe(true);
    expect(screen.getByTestId('followup-search-input')).toHaveValue('Patient');

    fireEvent.click(screen.getByTestId('btn-view-list'));
    expect(screen.getByTestId('legacy-followup-table')).toBeInTheDocument();
    expect(screen.getByTestId('toolbar-selected-count')).toHaveTextContent('1 of 3 selected');

    // Switch to Email Log: confirm banner copy removed and zero underscores displayed
    fireEvent.click(screen.getByTestId('mode-email-log'));
    expect(screen.getByTestId('email-delivery-log-section')).toBeInTheDocument();
    expect(screen.queryByText(/Transactional Outbound Email & Delivery History/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Real-time post-commit dispatch log/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Confirmed failed').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/Failed retryable/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('confirmed_failed')).not.toBeInTheDocument();
    expect(screen.queryByText('failed_retryable')).not.toBeInTheDocument();
  });

  it('opens Calendar Reschedule Sheet/Drawer (CreateAppointmentModal) from Follow-Up Center row action', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ slots: [], counts: { total_day_count: 0, dentist_day_count: 0, patient_same_day_count: 0, has_patient_same_day: false } }),
      text: async () => JSON.stringify({ slots: [] }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <FollowUpCenterIndex
        {...defaultProps}
        activeTab="confirmed"
        appointmentFollowUps={[baseFollowUps[0]!]}
      />
    );

    fireEvent.click(screen.getByTestId('btn-followup-reschedule-101'));

    expect(await screen.findByTestId('appointment-editor-drawer')).toBeInTheDocument();
    expect(screen.getByTestId('reschedule-mode-banner')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Reschedule Appointment' })).toBeInTheDocument();
    expect(screen.queryByTestId('followup-reschedule-modal')).not.toBeInTheDocument();
  });
});
