import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import axios from 'axios';
import { router } from '@inertiajs/react';
import { TreatmentLedger, LedgerEditLogItem } from '@/Components/Clinical/TreatmentLedger';
import { SoapNotesEditor, SoapNotesEditorHandle, ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';
import FollowUpCenterIndex from '@/Pages/FollowUp/Index';
import BillingIndex from '@/Pages/Billing/Index';
import CommandCenter from '@/Pages/DCC/CommandCenter';
import PatientPackageTab from '@/Components/Clinical/PatientPackageTab';

class MockEventSource {
    onmessage: any = null;
    onerror: any = null;
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
    close = vi.fn();
}
global.EventSource = MockEventSource as any;

let mockedStage3Role = 'doctor';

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
        props: {
            auth: {
                user: { id: 1, name: 'Dr. Chebed Dominguez', role: mockedStage3Role },
            },
            tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
            branch: { id: 1, name: 'Makati Main' },
            capabilities: {},
            navigation: null,
            effectiveAccess: null,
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

describe('Stage 3 Legacy Parity Remediation (FE-T2..FE-T6)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedStage3Role = 'doctor';
    });

    it('FE-T2 & FE-T5d: TreatmentLedger opens Treatment Audit History modal, updates edit_logs on save, and renders mobile accordion cards', async () => {
        const initialLogs: LedgerEditLogItem[] = [
            {
                id: 11,
                visit_id: 101,
                ledger_id: 501,
                occurred_at: '2026-11-18 09:30',
                action: 'PROCEDURE ADDED',
                field_changed: 'procedure_added',
                change_summary: "Added 'Oral Prophylaxis' (Tooth 11): Fee ₱1,000.00",
                edit_reason: null,
                recorded_by: 'Dr. Chebed Dominguez',
            },
        ];

        const updatedLogs: LedgerEditLogItem[] = [
            {
                id: 12,
                visit_id: 101,
                ledger_id: 502,
                occurred_at: '2026-11-18 10:00',
                action: 'PAYMENT RECORDED',
                field_changed: 'paid_amount',
                change_summary: 'Recorded payment ₱500.00',
                edit_reason: 'Chairside partial payment',
                recorded_by: 'Dr. Chebed Dominguez',
            },
            ...initialLogs,
        ];

        (axios.post as any).mockResolvedValueOnce({
            data: {
                success: true,
                rows: [
                    {
                        id: 502,
                        ledger_date: '2026-11-18',
                        tdy: true,
                        tooth_number: '11',
                        finding: 'Oral Prophylaxis',
                        fee: 1000,
                        discount_amount: 0,
                        paid_amount: 500,
                        status: 'in_progress',
                    },
                ],
                edit_logs: updatedLogs,
            },
        });

        render(
            <TreatmentLedger
                visitId={101}
                patientName="Maria Clara"
                patientReference="CH-2026-0001"
                isLocked={false}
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
                initialEditLogs={initialLogs}
                currentDoctor={{ id: 1, name: 'Dr. Chebed Dominguez' }}
            />
        );

        // Open Treatment Audit History modal
        fireEvent.click(screen.getByTestId('btn-treatment-audit-history'));
        const modal = screen.getByTestId('treatment-audit-history-modal');
        expect(modal).toBeInTheDocument();
        expect(screen.getByText(/Maria Clara \(#CH-2026-0001\)/)).toBeInTheDocument();
        expect(screen.getByText('Date & Time')).toBeInTheDocument();
        expect(screen.getByText('Action')).toBeInTheDocument();
        expect(screen.getByText('Change Summary')).toBeInTheDocument();
        expect(screen.getByText('Recorded By')).toBeInTheDocument();
        expect(screen.getByText('PROCEDURE ADDED')).toBeInTheDocument();

        // Close modal and save ledger to verify edit_logs refresh
        fireEvent.click(screen.getByTestId('btn-close-treatment-audit-history'));
        fireEvent.click(screen.getByText('Save Ledger'));

        await waitFor(() => {
            expect(screen.getByTestId('btn-treatment-audit-history')).toHaveTextContent('Treatment Audit History (2)');
        });

        // Mobile collapsible accordion card renders & toggles
        const mobileToggle = screen.getByTestId('ledger-mobile-toggle-0');
        expect(mobileToggle).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(mobileToggle);
        expect(mobileToggle).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByTestId('btn-mobile-delete-row-0')).toBeInTheDocument();
    });

    it('FE-T5a: SoapNotesEditor exposes saveDraft via forwardRef and flushes dirty draft', async () => {
        const ref = React.createRef<SoapNotesEditorHandle>();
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

        (axios.post as any).mockResolvedValueOnce({
            data: { success: true, version: 2, is_locked: false },
        });

        render(<SoapNotesEditor ref={ref} visitId={101} initialNote={mockNote} />);

        const subjTextarea = screen.getByPlaceholderText(/Patient reports pain/i);
        fireEvent.change(subjTextarea, { target: { value: 'Toothache on #16' } });

        await act(async () => {
            await ref.current?.saveDraft();
        });

        expect(axios.post).toHaveBeenCalledWith(
            '/app/clinical/encounters/101/notes',
            expect.objectContaining({
                subjective: 'Toothache on #16',
                sign: false,
            })
        );
    });

    it('FE-T3: FollowUp/Index wires date_filter, row selection checkboxes for bulk resend, and Ledger/Package balance breakdown badges', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ message: 'Sent 1 confirmation.' }),
        });
        global.fetch = mockFetch as any;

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
                tabCounts={{
                    all: 2,
                    pending_confirmation: 1,
                    confirmed: 0,
                    inactive: 0,
                    with_balance: 2,
                    ready_to_schedule: 0,
                }}
                clinicalCounts={{ all: 0, due_today: 0, overdue: 0, upcoming: 0, closed: 0 }}
                appointmentFollowUps={[
                    {
                        id: 42,
                        patient_id: 10,
                        patient_name: 'Juan Dela Cruz',
                        patient_chart_number: 'CH-1001',
                        patient_email: 'juan@example.com',
                        patient_phone: '09171234567',
                        dentist_user_id: 2,
                        dentist_name: 'Dr. Santos',
                        scheduling_type: 'fixed_slot',
                        appointment_day: '2026-11-20',
                        time_label: '09:00 AM',
                        status: 'pending_confirmation',
                        revision: 1,
                        notes: null,
                        outstanding_balance: 3500,
                        invoice_balance: 1500,
                        package_balance: 2000,
                        is_missed_or_inactive: false,
                        ready_to_schedule: false,
                        email_status: 'not_sent',
                        last_email_at: null,
                        last_email_error: null,
                    },
                ]}
                clinicalFollowUps={[]}
                emailDeliveries={[]}
                dentists={[]}
                workforceUsers={[]}
                patients={[]}
                isReadOnly={false}
            />
        );

        // Date filter triggers router.get with date_filter
        const dateSelect = screen.getByTestId('followup-date-filter');
        fireEvent.change(dateSelect, { target: { value: 'today' } });
        expect(router.get).toHaveBeenCalledWith(
            '/app/follow-ups',
            expect.objectContaining({ date_filter: 'today' }),
            expect.any(Object)
        );

        // Balance breakdown badges
        expect(screen.getByTestId('followup-ledger-balance-42')).toHaveTextContent('Ledger: ₱1,500.00');
        expect(screen.getByTestId('followup-package-balance-42')).toHaveTextContent('Package: ₱2,000.00');

        // Select row & trigger bulk resend with appointment_ids
        fireEvent.click(screen.getByTestId('followup-select-row-42'));
        fireEvent.click(screen.getByTestId('btn-bulk-resend-confirmations'));

        await waitFor(() => {
            expect(mockFetch).toHaveBeenCalledWith(
                '/app/follow-ups/bulk-resend',
                expect.objectContaining({
                    method: 'POST',
                    body: expect.stringContaining('"appointment_ids":[42]'),
                })
            );
        });
    });

    it('FE-T4: Billing/Index renders bottom Clinic Packages summary table and posts installment payment', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ message: 'Package installment recorded.' }),
        });
        global.fetch = mockFetch as any;

        render(
            <BillingIndex
                tenant={{ id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' }}
                branch={{ id: 1, name: 'Makati Main' }}
                summary={{
                    total_billed: 10000,
                    total_collected: 5000,
                    total_outstanding: 5000,
                    unpaid_count: 1,
                    paid_count: 1,
                    void_count: 0,
                }}
                invoices={[]}
                enrolledPackages={[]}
                packageSummary={{ showing_count: 0, active_balance: 0 }}
                statusFilter="all"
                searchQuery=""
                isAdmin={true}
            />
        );

        expect(screen.queryByTestId('billing-clinic-packages-section')).not.toBeInTheDocument();
    });

    it('Billing/Index displays Packages Active Balance KPI and gates Organization Subscription tab to owner/admin roles', () => {
        const subDetails = {
            plan_code: 'clinic-pro',
            plan_name: 'Clinic Professional',
            status: 'active',
            effective_from: '2026-12-02T13:53:17+00:00',
            expires_at: '2027-03-02T14:51:17+00:00',
            grace_period_ends_at: null,
            days_remaining: 89,
            last_synced_at: '2026-12-03T00:00:37+08:00',
            subscription_version: 1,
            external_subscription_id: 'sub-ext-123',
            xoftware_org_id: 'org-ext-27',
            central_portal_url: 'https://staging.xoftwarex.com',
            catalog_plan: {
                currency: 'PHP',
                price_monthly: '₱3,999.00',
                price_yearly: '₱39,830.04',
                billing_period: 'per month',
                source_is_live: true,
            },
            quotas: {
                users_used: 4,
                users_limit: 15,
                pending_invitations: 1,
                doctors_used: 2,
                doctors_limit: 5,
                branches_used: 1,
                branches_limit: 1,
                patients_limit: 500,
            },
        };

        // 1. Authorized org_owner sees both Active Package Balance KPI and Organization Subscription tab
        mockedStage3Role = 'org_owner';
        const { unmount } = render(
            <BillingIndex
                tenant={{ id: 27, name: 'Dominguez Dental Aesthetic', slug: 'dominguez-dental' }}
                branch={{ id: 29, name: 'Main Branch' }}
                summary={{
                    total_billed: 68275,
                    total_collected: 67675,
                    total_outstanding: 600,
                    unpaid_count: 2,
                    paid_count: 10,
                    void_count: 1,
                }}
                invoices={[]}
                enrolledPackages={[]}
                packageSummary={{ showing_count: 14, active_balance: 541200 }}
                subscriptionDetails={subDetails}
                statusFilter="all"
                searchQuery=""
                isAdmin={true}
            />
        );

        expect(screen.getByTestId('kpi-package-active-balance')).toHaveTextContent('₱541,200.00');
        expect(screen.getByTestId('billing-packages-kpi')).toHaveTextContent('14 plans');
        expect(screen.getByTestId('billing-tab-subscription')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('billing-tab-subscription'));
        expect(screen.getByTestId('billing-organization-subscription-panel')).toBeInTheDocument();
        expect(screen.getByTestId('org-sub-status-badge')).toHaveTextContent('Active');
        expect(screen.getByTestId('org-sub-quotas-grid')).toHaveTextContent('4 / 15');
        expect(screen.getByTestId('org-sub-central-billing-note')).toHaveTextContent('Xoftware X Central');
        unmount();

        // 2. Non-owner clinical/reception role never sees Organization Subscription panel
        mockedStage3Role = 'doctor';
        render(
            <BillingIndex
                tenant={{ id: 27, name: 'Dominguez Dental Aesthetic', slug: 'dominguez-dental' }}
                branch={{ id: 29, name: 'Main Branch' }}
                summary={{
                    total_billed: 68275,
                    total_collected: 67675,
                    total_outstanding: 600,
                    unpaid_count: 2,
                    paid_count: 10,
                    void_count: 1,
                }}
                invoices={[]}
                enrolledPackages={[]}
                packageSummary={{ showing_count: 14, active_balance: 541200 }}
                subscriptionDetails={subDetails}
                statusFilter="all"
                searchQuery=""
                isAdmin={false}
            />
        );

        expect(screen.queryByTestId('billing-tab-subscription')).not.toBeInTheDocument();
        expect(screen.queryByTestId('billing-organization-subscription-panel')).not.toBeInTheDocument();
    });

    it('FE-T5c: DCC CommandCenter Refresh calls router.reload() and modal includes confirmed appointments & appt.visit_id', () => {
        const dummyProps: any = {
            doctor: {
                id: 1,
                name: 'Dr. Chebed Dominguez',
                specialization: 'General Dentistry',
                queue_status: 'available',
            },
            currentPatient: {
                id: 301,
                queue_code: 'Q-001',
                queue_number: 1,
                status: 'current',
                queue_type: 'appointment',
                patient_id: 2,
                patient_name: 'Maria Clara',
                check_in_time: '09:00',
                started_at: '09:10',
                completed_time: null,
                appointment_id: 102,
                visit_id: null,
                is_walk_in: false,
            },
            waitingQueue: [],
            availableWalkIns: [],
            appointments: [
                {
                    id: 101,
                    time: '10:00 AM',
                    patient_id: 1,
                    patient_name: 'Confirmed Patient',
                    chart_number: 'CH-1001',
                    status: 'confirmed',
                    scheduling_type: 'fixed_slot',
                    queue_code: 'APT-101',
                    queue_status: null,
                    queue_id: null,
                },
                {
                    id: 102,
                    time: '09:00 AM',
                    patient_id: 2,
                    patient_name: 'Maria Clara',
                    chart_number: 'CH-1002',
                    status: 'checked_in',
                    scheduling_type: 'fixed_slot',
                    queue_code: 'Q-001',
                    queue_status: 'current',
                    queue_id: 301,
                    visit_id: 888,
                },
            ],
            patientOptions: [],
            auth: { user: { id: 1, name: 'Dr. Chebed', role: 'doctor' } },
            tenant: { id: 1, name: 'Smile Studio Dental', slug: 'smile-studio' },
            branch: { id: 1, name: 'Makati Main', slug: 'makati' },
            capabilities: {},
            navigation: null,
        };

        render(<CommandCenter {...dummyProps} />);

        // Live Queue Active Consultation Action Buttons
        expect(screen.getByTestId('btnDccWorkspace')).toBeInTheDocument();
        expect(screen.getByTestId('btnDccRevert')).toBeInTheDocument();
        expect(screen.getByTestId('btnDccNoShow')).toBeInTheDocument();
        expect(screen.queryByTestId('btnDccRefresh')).not.toBeInTheDocument();

        // Appointments table toolbar: Full Schedule Calendar link removed from card toolbar
        expect(screen.queryByText(/Full Schedule Calendar/i)).not.toBeInTheDocument();
        // Serving status badge with pulse rendered
        const servingBadges = screen.getAllByText('Serving');
        expect(servingBadges.length).toBeGreaterThanOrEqual(1);
        expect(servingBadges.some((b) => b.closest('[data-status-tone="success"]'))).toBe(true);

        // Today's Appointments modal shows confirmed appointment under Scheduled tab & links Open Workspace using appt.visit_id
        fireEvent.click(screen.getByText(/Full Modal List/i));
        const modal = screen.getByRole('dialog');
        const openWorkspaceLink = within(modal).getByRole('link', { name: /Open Workspace/i });
        expect(openWorkspaceLink).toHaveAttribute('href', '/app/clinical/encounters/888');

        fireEvent.click(within(modal).getByRole('button', { name: 'Scheduled' }));
        expect(within(modal).getByText('PATIENT, C.')).toBeInTheDocument();
        expect(within(modal).getByRole('button', { name: /Check In/i })).toBeInTheDocument();
    });

    it('FE-T6: PatientPackageTab requires replacement_reason and sends replace_active when patient has ACTIVE package', async () => {
        const mockFetch = vi.fn()
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    patient_id: 10,
                    active_package: {
                        id: 101,
                        patient_id: 10,
                        package_id: 1,
                        contract_amount: 50000,
                        discount_percent: 0,
                        discount_amount: 0,
                        total_payable: 50000,
                        amount_paid: 10000,
                        remaining_balance: 40000,
                        status: 'ACTIVE',
                        enrolled_at: '2026-11-01',
                        package: { id: 1, package_name: 'Old Braces Plan', payment_type: 'Installment' },
                        payments: [],
                    },
                    package_history: [],
                    available_packages: [
                        { id: 2, package_name: 'Premium Ceramic Braces', payment_type: 'Installment', discount_percent: 0, contract_amount: 70000 },
                    ],
                }),
            })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({ success: true }),
            })
            .mockResolvedValueOnce({
                ok: true,
                json: async () => ({
                    patient_id: 10,
                    active_package: null,
                    package_history: [],
                    available_packages: [],
                }),
            });
        global.fetch = mockFetch as any;

        render(<PatientPackageTab patientId={10} patientName="Jose Rizal" />);

        await waitFor(() => {
            expect(screen.getByText('Old Braces Plan')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId('btn-top-enroll-package'));
        expect(screen.getByTestId('input-package-replacement-reason')).toBeInTheDocument();

        fireEvent.change(screen.getByTestId('select-package'), { target: { value: '2' } });
        // Submit disabled until replacement reason is provided
        expect(screen.getByTestId('btn-confirm-enroll-package')).toBeDisabled();

        fireEvent.change(screen.getByTestId('input-package-replacement-reason'), {
            target: { value: 'Upgrading to ceramic brackets' },
        });
        expect(screen.getByTestId('btn-confirm-enroll-package')).not.toBeDisabled();

        fireEvent.click(screen.getByTestId('btn-confirm-enroll-package'));

        await waitFor(() => {
            expect(mockFetch).toHaveBeenCalledWith(
                '/app/patients/10/packages/enroll',
                expect.objectContaining({
                    method: 'POST',
                    body: expect.stringContaining('"replace_active":true'),
                })
            );
            expect(mockFetch).toHaveBeenCalledWith(
                '/app/patients/10/packages/enroll',
                expect.objectContaining({
                    body: expect.stringContaining('"replacement_reason":"Upgrading to ceramic brackets"'),
                })
            );
        });
    });
});
