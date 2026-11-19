import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import InvoiceShow, { type InvoiceData } from '@/Pages/Billing/InvoiceShow';
import { VisitReceiptModal } from '@/Components/Clinical/VisitReceiptModal';
import { ThermalTicketSlip } from '@/Components/Queue/ThermalTicketSlip';
import AdminReports from '@/Pages/Admin/Reports';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({
        href,
        children,
        ...rest
    }: {
        href: string;
        children: React.ReactNode;
        className?: string;
    }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        visit: vi.fn(),
        reload: vi.fn(),
    },
    usePage: () => ({
        url: '/app/billing/invoices/42',
        props: {
            auth: { user: { id: 1, name: 'Dr. Elena Reyes', role: 'org_owner' } },
            tenant: {
                id: 1,
                name: 'Dominguez Dental Studio',
                slug: 'dominguez-dental',
                role: 'org_owner',
                currency: 'PHP',
                timezone: 'Asia/Manila',
                available_tenants: [],
            },
            branch: {
                id: 1,
                name: 'Makati Main Branch',
                slug: 'makati-main',
                role: 'branch_admin',
                available_branches: [],
            },
            capabilities: { 'billing.view': true, 'billing.write': true, 'billing.process_payment': true },
            navigation: { is_read_only: false },
            effectiveAccess: {
                role: 'org_owner',
                is_admin: true,
                is_read_only: false,
                actions: { canRecordPayment: true, canVoid: true },
                modules: { billing: true },
            },
            flash: {},
        },
    }),
}));

const sampleInvoice: InvoiceData = {
    id: 42,
    invoice_number: 'INV-20261119-0042',
    patient_id: 99,
    patient_chart_number: 'CHT-00099',
    patient_name: 'Juan Dela Cruz',
    patient_email: 'juan@example.test',
    patient_phone: '+63 917 555 0142',
    patient_address: '123 Ayala Ave, Makati City',
    patient_tin: '123-456-789-000',
    senior_pwd_id: 'SC-2026-8812',
    doctor_id: 5,
    doctor_name: 'Dr. Mateo Cruz',
    branch_id: 1,
    branch_name: 'Makati Main Branch',
    branch_address: 'Unit 402 Salcedo Village, Makati City',
    branch_phone: '(02) 8812-3456',
    clinic_tin: '234-567-890-001',
    tax_status: 'non_vat',
    subtotal: 5000,
    discount_amount: 1000,
    tax: 0,
    total: 4000,
    total_paid: 4000,
    balance_due: 0,
    payment_status: 'paid',
    invoice_status: 'finalized',
    issued_at: '2026-11-19T10:30:00+08:00',
    due_date: '2026-11-19',
    items: [
        {
            id: 1,
            item_type: 'service',
            description: 'Oral Prophylaxis & Scaling',
            tooth_number: null,
            quantity: 1,
            unit_price: 2000,
            discount_amount: 400,
            line_total: 1600,
        },
        {
            id: 2,
            item_type: 'service',
            description: 'Composite Resin Restoration',
            tooth_number: '14',
            quantity: 1,
            unit_price: 3000,
            discount_amount: 600,
            line_total: 2400,
        },
    ],
    payments: [
        {
            id: 10,
            receipt_number: 'OR-20261119-0010',
            amount: 4000,
            payment_method: 'gcash',
            reference_number: 'GC-998877',
            status: 'completed',
            payment_date: '2026-11-19T10:35:00+08:00',
            recorded_by: 'Anna Cashier',
        },
    ],
};

describe('DENTRA V2 Print Engine & BIR Sales Invoice Reconstruction', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders complete Philippine BIR RR 18-2012 / R.A. 11976 Sales Invoice details and triggers window.print()', () => {
        const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

        render(<InvoiceShow invoice={sampleInvoice} />);

        const birDoc = screen.getByTestId('bir-official-receipt-document');
        expect(birDoc).toBeInTheDocument();
        expect(birDoc).toHaveTextContent('Dominguez Dental Studio');
        expect(birDoc).toHaveTextContent('Makati Main Branch');
        expect(birDoc).toHaveTextContent('Unit 402 Salcedo Village, Makati City');
        expect(birDoc).toHaveTextContent('Non-VAT Reg. TIN: 234-567-890-001');
        expect(screen.getByTestId('bir-tax-status')).toHaveTextContent('Non-VAT Registered');

        // Buyer details including address, TIN, and Senior Citizen / PWD ID
        expect(birDoc).toHaveTextContent('Juan Dela Cruz');
        expect(birDoc).toHaveTextContent('123 Ayala Ave, Makati City');
        expect(birDoc).toHaveTextContent('123-456-789-000');
        expect(birDoc).toHaveTextContent('SC-2026-8812');

        // Line items, VAT-exempt breakdown, discounts, and signature block
        expect(screen.getByTestId('bir-line-items-table')).toHaveTextContent('Oral Prophylaxis & Scaling');
        expect(screen.getByTestId('bir-line-items-table')).toHaveTextContent('Composite Resin Restoration');
        expect(screen.getByTestId('bir-tax-summary-section')).toHaveTextContent('VAT-Exempt Sales');
        expect(screen.getByTestId('bir-tax-summary-section')).toHaveTextContent('₱4,000.00');
        expect(screen.getByTestId('bir-tax-summary-section')).toHaveTextContent('-₱1,000.00');
        expect(screen.getByTestId('bir-signature-block')).toHaveTextContent('Authorized Cashier / Representative');
        expect(screen.getByTestId('bir-signature-block')).toHaveTextContent('Patient / Authorized Representative');

        // Print button triggers window.print()
        const printBtn = screen.getByTestId('btn-print-invoice');
        fireEvent.click(printBtn);
        expect(printSpy).toHaveBeenCalledTimes(1);

        // BIR Preview toggle works
        const previewBtn = screen.getByTestId('btn-toggle-bir-preview');
        fireEvent.click(previewBtn);
        expect(previewBtn).toHaveTextContent('Ledger View');

        printSpy.mockRestore();
    });

    it('renders 12% VAT breakdown accurately for VAT-registered invoices', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...sampleInvoice,
                    tax_status: 'vat',
                    subtotal: 1000,
                    discount_amount: 0,
                    tax: 120,
                    total: 1120,
                    total_paid: 1120,
                    balance_due: 0,
                }}
            />
        );

        expect(screen.getByTestId('bir-tax-status')).toHaveTextContent('VAT Registered');
        expect(screen.getByTestId('bir-official-receipt-document')).toHaveTextContent('VAT Reg. TIN:');
        expect(screen.getByTestId('bir-tax-summary-section')).toHaveTextContent('₱1,000.00');
        expect(screen.getByTestId('bir-tax-summary-section')).toHaveTextContent('₱120.00');
    });

    it('isolates VisitReceiptModal for print and invokes window.print()', () => {
        const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

        render(
            <VisitReceiptModal
                isOpen={true}
                onClose={vi.fn()}
                clinicName="Dominguez Dental Studio"
                receipt={{
                    receipt_number: 'OR-2026-0091',
                    receipt_date: 'Nov 19, 2026',
                    patient_name: 'Maria Clara',
                    doctor_name: 'Dr. Santos',
                    total_billed: 1500,
                    total_paid: 1500,
                    balance_due: 0,
                    payment_status: 'PAID IN FULL',
                    items: [
                        {
                            tooth_number: '11',
                            procedure_name: 'Dental Consultation',
                            base_fee: 1500,
                            discount_amount: 0,
                            net_fee: 1500,
                            paid_amount: 1500,
                            balance: 0,
                        },
                    ],
                }}
            />
        );

        const dialog = screen.getByRole('dialog');
        expect(dialog.className).toContain('dentra-print-modal');
        fireEvent.click(screen.getByText('Print Receipt'));
        expect(printSpy).toHaveBeenCalledTimes(1);

        printSpy.mockRestore();
    });

    it('renders ThermalTicketSlip without visibility:hidden inline style tag', () => {
        const { container } = render(
            <ThermalTicketSlip
                clinicName="Dominguez Dental Studio"
                subtitle="Makati Main Branch"
                queueCode="Q-014"
                queueNumber={14}
                arrivalTime="10:30 AM"
                doctorName="Dr. Mateo Cruz"
            />
        );

        const slip = container.querySelector('#thermal-ticket-print');
        expect(slip).not.toBeNull();
        expect(container.querySelector('style')).toBeNull();
        expect(slip).toHaveTextContent('Q-014');
        expect(slip).toHaveTextContent(/Dominguez Dental Studio/i);
    });

    it('renders AdminReports in landscape print mode with Print Report trigger', () => {
        const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

        const { container } = render(
            <AdminReports
                auth={{ user: { id: 1, name: 'Dr. Elena Reyes', email: 'elena@example.test', role: 'org_owner' } }}
                tenant={{
                    id: 1,
                    name: 'Dominguez Dental Studio',
                    slug: 'dominguez-dental',
                    status: 'active',
                    role: 'org_owner',
                    timezone: 'Asia/Manila',
                    currency: 'PHP',
                }}
                branch={{
                    id: 1,
                    name: 'Makati Main Branch',
                    status: 'active',
                    role: 'branch_admin',
                    is_org_admin_bypass: true,
                }}
                capabilities={{}}
                navigation={null}
                scope={{
                    mode: 'tenant',
                    branch_id: null,
                    branch_name: 'All Clinic Branches',
                    can_toggle_tenant_scope: true,
                }}
                reports={{
                    generated_at: '2026-11-19T10:00:00+08:00',
                    currency: 'PHP',
                    entitlements: { has_billing: true, has_queue: true },
                    overview: {
                        appointments: { today_total: 18, completed: 9, upcoming_7_days: 42 },
                        collections: { month_collected: 125000, outstanding_balance: 12000, open_invoices_count: 3 },
                        follow_ups: { pending_total: 7, overdue: 2, due_today: 5 },
                    },
                    notification_health: { sent_30d: 140, failed_30d: 0 },
                    branch_breakdown: [
                        {
                            branch_id: 1,
                            branch_name: 'Makati Main Branch',
                            active_workforce: 8,
                            today_appointments: 18,
                            active_queue: 4,
                            pending_follow_ups: 7,
                            month_collected: 125000,
                            outstanding_balance: 12000,
                        },
                    ],
                } as any}
            />
        );

        expect(container.querySelector('.print-landscape')).not.toBeNull();
        expect(screen.getByTestId('printable-reports-header')).toHaveTextContent('Authorized Clinic Management Report');

        fireEvent.click(screen.getByTestId('btn-print-report'));
        expect(printSpy).toHaveBeenCalledTimes(1);

        printSpy.mockRestore();
    });
});
