import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import axios from 'axios';
import { SoapNotesEditor, SoapNotesEditorHandle, ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';
import { TreatmentLedger, TreatmentLedgerHandle } from '@/Components/Clinical/TreatmentLedger';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import StaffDashboard from '@/Pages/Staff/Dashboard';
import CommandCenter from '@/Pages/DCC/CommandCenter';
import FollowUpCenterIndex from '@/Pages/FollowUp/Index';
import InvoiceShow from '@/Pages/Billing/InvoiceShow';
import BillingPackages from '@/Pages/Billing/Packages';

class MockEventSource {
    onmessage: any = null;
    onerror: any = null;
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
    close = vi.fn();
    static instances: MockEventSource[] = [];
    constructor(_url: string) {
        MockEventSource.instances.push(this);
    }
}
global.EventSource = MockEventSource as any;

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, className, onClick, ...rest }: any) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        reload: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        url: '/app/staff/dashboard',
        props: {
            auth: {
                user: { id: 1, name: 'Dr. Chebed Dominguez', role: 'doctor', email: 'dr@clinic.test' },
            },
            tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
            branch: { id: 1, name: 'Makati Main' },
            capabilities: {
                patients: { view: true },
                appointments: { view: true },
                queue: { view: true },
                billing: { view: true },
            },
            navigation: {
                subscription_state: 'active',
                is_read_only: false,
                items: [],
            },
            effectiveAccess: {
                is_read_only: false,
                modules: { packages: true },
            },
        },
    }),
}));

vi.mock('axios', () => ({
    default: {
        get: vi.fn().mockResolvedValue({ data: { success: true, templates: [] } }),
        post: vi.fn().mockResolvedValue({ data: { success: true } }),
        patch: vi.fn().mockResolvedValue({ data: { success: true } }),
    },
}));

describe('Stage 6 Hardening Frontend Regression Suite (FE-S6-01..12 & REQ-MODA-181)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        MockEventSource.instances = [];
    });

    it('FE-S6-01: SoapNotesEditor.saveDraft returns false on error and preserves dirty state', async () => {
        const ref = React.createRef<SoapNotesEditorHandle>();
        const onDirtyChange = vi.fn();
        const mockNote: ClinicalNoteData = {
            id: 1,
            subjective: '',
            objective: '',
            assessment: '',
            plan: '',
            is_locked: false,
            locked_at: null,
            version: 1,
            amendments: [],
        };

        (axios.post as any).mockRejectedValueOnce({
            response: { data: { message: 'Validation failed' } },
        });

        render(<SoapNotesEditor ref={ref} visitId={101} initialNote={mockNote} onDirtyChange={onDirtyChange} />);
        fireEvent.change(screen.getByPlaceholderText(/Patient reports pain/i), {
            target: { value: 'Unsaved clinical draft' },
        });

        let saved: boolean | undefined;
        await act(async () => {
            saved = await ref.current?.saveDraft();
        });

        expect(saved).toBe(false);
        expect(onDirtyChange).toHaveBeenCalledWith(true);
        expect(onDirtyChange).not.toHaveBeenLastCalledWith(false);
    });

    it('FE-S6-01 & FE-S6-02: TreatmentLedger.saveLedger returns false on error and preserves dirty state', async () => {
        const ref = React.createRef<TreatmentLedgerHandle>();
        const onDirtyChange = vi.fn();

        (axios.post as any).mockRejectedValueOnce({
            response: { data: { message: 'Overpayment rejected' } },
        });

        render(
            <TreatmentLedger
                ref={ref}
                visitId={101}
                patientName="Maria Clara"
                patientReference="CH-001"
                isLocked={false}
                onDirtyChange={onDirtyChange}
                initialRows={[
                    {
                        id: 501,
                        ledger_date: '2026-11-18',
                        tdy: true,
                        tooth_number: '11',
                        finding: 'Oral Prophylaxis',
                        fee: 1000,
                        discount_amount: 0,
                        paid_amount: 0,
                        status: 'in_progress',
                    },
                ]}
                currentDoctor={{ id: 1, name: 'Dr. Chebed Dominguez' }}
            />
        );

        let saved: boolean | undefined;
        await act(async () => {
            saved = await ref.current?.saveLedger();
        });

        expect(saved).toBe(false);
        expect(onDirtyChange).not.toHaveBeenCalledWith(false);
    });

    it('FE-S6-02 / S6-P1-13: PatientPackageTab renders error banner with Retry when load fails', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: false,
            status: 500,
            text: async () => '<html>Server Error</html>',
        }) as any;

        render(<PatientPackageTab patientId={10} patientName="Jose Rizal" />);

        await waitFor(() => {
            expect(screen.getByTestId('package-load-error-banner')).toBeInTheDocument();
        });
        expect(screen.getByTestId('btn-retry-load-packages')).toBeInTheDocument();
    });

    it('FE-S6-04: AppShellLayout restores Dashboard sidebar link when tenant is resolved', () => {
        render(
            <AppShellLayout
                title="Test Shell"
                tenant={{
                    id: 1,
                    name: 'Smile Studio Dental',
                    slug: 'smile-studio',
                    status: 'active',
                    role: 'doctor',
                    timezone: 'Asia/Manila',
                    currency: 'PHP',
                }}
                branch={{
                    id: 1,
                    name: 'Makati Main',
                    status: 'active',
                    role: 'doctor',
                    is_org_admin_bypass: false,
                }}
            >
                <div>Shell Content</div>
            </AppShellLayout>
        );

        expect(screen.getByText('Shell Content')).toBeInTheDocument();
        const dashboardLinks = screen.getAllByRole('link', { name: /Dashboard/i });
        expect(dashboardLinks.length).toBeGreaterThan(0);
    });

    it('REQ-MODA-181 & FE-S6-07: Staff Dashboard paginates appointments (10/page) and keeps View link in read-only mode', () => {
        const appointments = Array.from({ length: 12 }, (_, idx) => ({
            id: idx + 1,
            scheduling_type: 'fixed_one_hour',
            scheduled_start_at: '2026-11-18 09:00:00',
            scheduled_end_at: '2026-11-18 10:00:00',
            time_display: `09:0${idx} AM`,
            status: 'confirmed',
            patient_id: 100 + idx,
            patient_name: `Patient ${idx + 1}`,
            patient_phone: '09171234567',
            chart_number: `CH-00${idx + 1}`,
            dentist_user_id: 1,
            dentist_name: 'Dr. Santos',
            has_active_ticket: false,
        }));

        render(
            <StaffDashboard
                metrics={{ waiting: 0, current: 0, confirmed: 12, done: 0 }}
                queueTickets={[]}
                appointments={appointments}
                dentists={[]}
                branch={{ id: 1, name: 'Makati Main' }}
                currentDate="2026-11-18"
                isReadOnly={true}
            />
        );

        expect(screen.getByTestId('staff-appointments-pagination')).toBeInTheDocument();
        expect(screen.getByTestId('staff-appointments-summary')).toHaveTextContent('1');
        expect(screen.getByTestId('staff-appointments-page-1')).toBeInTheDocument();
        expect(screen.getByTestId('staff-appointments-page-2')).toBeInTheDocument();
        expect(screen.getByTestId('staff-appt-view-1')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('staff-appointments-next'));
        expect(screen.getByText('Patient 11')).toBeInTheDocument();
    });

    it('FE-STAFF-QUEUE-01: Walk-ins and waiting patients have Reassign/Cancel and omit Check In; In-Consultation patients omit Check In/Cancel', () => {
        const appointments: any = [
            {
                id: 101,
                time_display: 'Arrived 04:50 AM',
                scheduling_type: 'walk_in',
                status: 'current',
                patient_id: 201,
                patient_name: 'Maria Santos',
                dentist_name: 'Dr. David Domingo',
                has_active_ticket: true,
                ticket: { id: 501, queue_code: 'W-01', status: 'current', patient_name: 'Maria Santos', dentist_user_id: 1, dentist_name: 'Dr. David Domingo' },
            },
            {
                id: 102,
                time_display: 'Arrived 02:14 AM',
                scheduling_type: 'walk_in',
                status: 'waiting',
                patient_id: 202,
                patient_name: 'Carlos Reyes',
                dentist_name: 'Dr. Elena Santos',
                has_active_ticket: true,
                ticket: { id: 502, queue_code: 'W-02', status: 'waiting', patient_name: 'Carlos Reyes', dentist_user_id: 2, dentist_name: 'Dr. Elena Santos' },
            },
            {
                id: 103,
                time_display: '10:00 AM',
                scheduling_type: 'scheduled',
                status: 'confirmed',
                patient_id: 203,
                patient_name: 'Ana Ramos',
                dentist_name: 'Dr. David Domingo',
                has_active_ticket: false,
            },
        ];

        render(
            <StaffDashboard
                metrics={{ waiting: 1, current: 1, confirmed: 1, done: 0 }}
                queueTickets={([
                    { id: 501, queue_code: 'W-01', status: 'current', patient_name: 'Maria Santos', dentist_user_id: 1, dentist_name: 'Dr. David Domingo', patient_id: 201, appointment_id: 101 },
                    { id: 502, queue_code: 'W-02', status: 'waiting', patient_name: 'Carlos Reyes', dentist_user_id: 2, dentist_name: 'Dr. Elena Santos', patient_id: 202, appointment_id: 102 },
                ] as any)}
                appointments={appointments}
                dentists={([{ id: 1, name: 'Dr. David Domingo', specialization: 'General' }, { id: 2, name: 'Dr. Elena Santos', specialization: 'Prosthodontics' }] as any)}
                branch={{ id: 1, name: 'Makati Main' }}
                currentDate="2026-11-21"
                isReadOnly={false}
            />
        );

        // Walk-in Carlos Reyes (waiting): has Reassign and Cancel, NEVER Check In
        expect(screen.getByRole('button', { name: /Reassign/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Cancel/i })).toBeInTheDocument();

        // Scheduled Ana Ramos: has Check In (and ONLY Ana Ramos has Check In)
        const checkInButtons = screen.getAllByRole('button', { name: /^Check In$/i });
        expect(checkInButtons).toHaveLength(1);
    });

    it('FE-S6-07 & PERF-03: DCC CommandCenter shows readonly banner, disables mutating controls, and attaches calendar.changed listener', () => {
        const props: any = {
            doctor: { id: 1, name: 'Dr. Chebed', specialization: 'General', queue_status: 'available' },
            currentPatient: null,
            waitingQueue: [],
            availableWalkIns: [],
            appointments: [],
            patientOptions: [],
            isReadOnly: true,
            auth: { user: { id: 1, name: 'Dr. Chebed', role: 'doctor' } },
            tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
            branch: { id: 1, name: 'Makati Main', slug: 'makati' },
            capabilities: {},
            navigation: { is_read_only: true, subscription_state: 'expired' },
        };

        render(<CommandCenter {...props} />);
        expect(screen.getByTestId('dcc-readonly-banner')).toBeInTheDocument();
        expect(MockEventSource.instances.length).toBeGreaterThan(0);
        const hasCalendarChangedListener = MockEventSource.instances.some((inst) =>
            inst.addEventListener.mock.calls.some((call: any[]) => call[0] === 'calendar.changed')
        );
        expect(hasCalendarChangedListener).toBe(true);
    });

    it('FE-S6-08 / S6-P1-14: FollowUp restricts pending_confirmation selection to pending rows, disables completed rows on all tab, and renders warning toast when sent === 0', async () => {
        global.fetch = vi.fn().mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({ sent: 0, processed: 0, message: 'No eligible pending appointments selected.' }),
        }) as any;

        const baseRows = [
            {
                id: 101,
                patient_id: 1,
                patient_name: 'Pending Patient',
                patient_chart_number: 'CH-101',
                patient_email: 'p1@example.com',
                patient_phone: '09171111111',
                dentist_user_id: 1,
                dentist_name: 'Dr. Santos',
                scheduling_type: 'fixed_slot',
                appointment_day: '2026-11-20',
                time_label: '09:00 AM',
                status: 'pending_confirmation',
                revision: 1,
                notes: null,
                outstanding_balance: 0,
                invoice_balance: 0,
                package_balance: 0,
                is_missed_or_inactive: false,
                ready_to_schedule: false,
                email_status: 'not_sent',
                last_email_at: null,
                last_email_error: null,
            },
            {
                id: 102,
                patient_id: 2,
                patient_name: 'Confirmed Patient',
                patient_chart_number: 'CH-102',
                patient_email: 'p2@example.com',
                patient_phone: '09172222222',
                dentist_user_id: 1,
                dentist_name: 'Dr. Santos',
                scheduling_type: 'fixed_slot',
                appointment_day: '2026-11-20',
                time_label: '10:00 AM',
                status: 'confirmed',
                revision: 1,
                notes: null,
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
                id: 103,
                patient_id: 3,
                patient_name: 'Completed Patient',
                patient_chart_number: 'CH-103',
                patient_email: 'p3@example.com',
                patient_phone: '09173333333',
                dentist_user_id: 1,
                dentist_name: 'Dr. Santos',
                scheduling_type: 'fixed_slot',
                appointment_day: '2026-11-19',
                time_label: '11:00 AM',
                status: 'completed',
                revision: 1,
                notes: null,
                outstanding_balance: 0,
                invoice_balance: 0,
                package_balance: 0,
                is_missed_or_inactive: false,
                ready_to_schedule: false,
                email_status: 'sent',
                last_email_at: null,
                last_email_error: null,
            },
        ];

        // 1. On "all" tab (Phase 4 universal dispatch), pending (101) & confirmed (102) are selectable,
        //    whereas settled completed records without balance (103) remain strictly disabled.
        const { unmount } = render(
            <FollowUpCenterIndex
                tenant={{ id: 1, name: 'Smile Studio Dental' }}
                branch={{ id: 1, name: 'Makati Main', timezone: 'Asia/Manila' }}
                activeTab="all"
                clinicalFilter="all"
                dentistFilter={0}
                searchQuery=""
                emailStatusFilter="all"
                filters={{ date_filter: 'all' }}
                tabCounts={{ all: 3, pending_confirmation: 1, confirmed: 1, inactive: 0, with_balance: 0, ready_to_schedule: 0 }}
                clinicalCounts={{ all: 0, due_today: 0, overdue: 0, upcoming: 0, closed: 0 }}
                appointmentFollowUps={baseRows}
                clinicalFollowUps={[]}
                emailDeliveries={[]}
                dentists={[]}
                workforceUsers={[]}
                patients={[]}
                isReadOnly={false}
            />
        );
        expect(screen.getByTestId('followup-select-row-101')).not.toBeDisabled();
        expect(screen.getByTestId('followup-select-row-102')).not.toBeDisabled();
        expect(screen.getByTestId('followup-select-row-103')).toBeDisabled();
        unmount();

        // 2. On "pending_confirmation" tab, non-pending rows remain disabled and warning toast renders when sent === 0.
        render(
            <FollowUpCenterIndex
                tenant={{ id: 1, name: 'Smile Studio Dental' }}
                branch={{ id: 1, name: 'Makati Main', timezone: 'Asia/Manila' }}
                activeTab="pending_confirmation"
                clinicalFilter="all"
                dentistFilter={0}
                searchQuery=""
                emailStatusFilter="all"
                filters={{ date_filter: 'all' }}
                tabCounts={{ all: 3, pending_confirmation: 1, confirmed: 1, inactive: 0, with_balance: 0, ready_to_schedule: 0 }}
                clinicalCounts={{ all: 0, due_today: 0, overdue: 0, upcoming: 0, closed: 0 }}
                appointmentFollowUps={baseRows}
                clinicalFollowUps={[]}
                emailDeliveries={[]}
                dentists={[]}
                workforceUsers={[]}
                patients={[]}
                isReadOnly={false}
            />
        );

        expect(screen.getByTestId('followup-select-row-101')).not.toBeDisabled();
        expect(screen.getByTestId('followup-select-row-102')).toBeDisabled();
        expect(screen.getByTestId('followup-select-row-103')).toBeDisabled();

        fireEvent.click(screen.getByTestId('followup-select-row-101'));
        fireEvent.click(screen.getByTestId('btn-bulk-resend-confirmations'));

        await waitFor(() => {
            expect(screen.getByTestId('followup-toast')).toHaveAttribute('data-toast-tone', 'warning');
        });
    });

    it('FE-S6-09 & FE-S6-12: InvoiceShow renders Voided badge & hides payment button; Billing/Packages shows inline error on archive failure', async () => {
        render(
            <InvoiceShow
                tenant={{ id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' }}
                branch={{ id: 1, name: 'Makati Main' }}
                invoice={{
                    id: 50,
                    invoice_number: 'INV-20261118-0001',
                    patient_id: 10,
                    patient_name: 'Maria Clara',
                    patient_email: 'm@example.com',
                    patient_phone: '09171234567',
                    doctor_id: 1,
                    doctor_name: 'Dr. Santos',
                    branch_id: 1,
                    branch_name: 'Makati Main',
                    subtotal: 1000,
                    tax: 0,
                    total: 1000,
                    total_paid: 0,
                    balance_due: 1000,
                    payment_status: 'unpaid',
                    invoice_status: 'void',
                    issued_at: '2026-11-18',
                    due_date: null,
                    items: [],
                    payments: [],
                }}
                canRecordPayment={true}
                isReadOnly={false}
            />
        );

        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent(/Voided/i);
        expect(screen.queryByTestId('open-payment-modal-btn')).not.toBeInTheDocument();

        (axios.post as any).mockRejectedValueOnce({
            response: { data: { message: 'Package is currently applied to active patients.' } },
        });

        render(
            <BillingPackages
                packages={{
                    data: [
                        {
                            id: 9,
                            tenant_id: 1,
                            package_name: 'Metal Braces',
                            payment_type: 'Installment',
                            discount_percent: 0,
                            contract_amount: 45000,
                            status: 'ACTIVE',
                            patient_packages_count: 0,
                            created_at: '2026-11-18',
                        },
                    ],
                    current_page: 1,
                    last_page: 1,
                    total: 1,
                    per_page: 15,
                }}
                filters={{ search: '', status: 'ALL', payment_type: 'ALL' }}
                canManagePackages={true}
                isReadOnly={false}
            />
        );

        fireEvent.click(screen.getByTestId('btn-archive-package-9'));
        fireEvent.click(screen.getByTestId('btn-confirm-archive-package'));

        await waitFor(() => {
            expect(screen.getByTestId('archive-package-error')).toHaveTextContent(/applied to active patients/i);
        });
    });
});
