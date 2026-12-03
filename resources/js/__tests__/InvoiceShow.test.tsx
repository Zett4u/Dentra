import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import InvoiceShow, { resolveInvoiceFinancials, type InvoiceData } from '@/Pages/Billing/InvoiceShow';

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
        post: vi.fn(),
        visit: vi.fn(),
        reload: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: { user: { id: 1, name: 'Clinic Owner', role: 'org_owner' } },
            tenant: { id: 1, name: 'DENTRA QA Clinic A', slug: 'dentra-qa-clinic-a', role: 'org_owner', available_tenants: [] },
            branch: { id: 1, name: 'Main Branch', slug: 'main', role: 'branch_admin', available_branches: [] },
            capabilities: { 'billing.view': true, 'billing.write': true, 'billing.process_payment': true },
            navigation: { is_read_only: false },
            effectiveAccess: {
                role: 'org_owner',
                is_admin: true,
                is_read_only: false,
                actions: { canRecordPayment: true },
                modules: { billing: true },
            },
            flash: {},
        },
    }),
}));

const baseInvoice: InvoiceData = {
    id: 42,
    invoice_number: 'INV-20261111-0042',
    patient_id: 99,
    patient_name: 'Maria Clara',
    patient_email: 'maria@example.test',
    patient_phone: '+639170000042',
    doctor_id: 5,
    doctor_name: 'Dr. Mateo Cruz',
    branch_id: 1,
    branch_name: 'Main Branch',
    subtotal: 3000,
    tax: 0,
    total: 3000,
    total_paid: 0,
    balance_due: 3000,
    payment_status: 'unpaid',
    invoice_status: 'finalized',
    issued_at: '2026-11-11 10:00:00',
    due_date: '2026-11-11',
    items: [],
    payments: [],
};

describe('InvoiceShow payment_status badge rendering', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders Partially Paid badge for backend "partial" status', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    payment_status: 'partial',
                    total_paid: 1200,
                    balance_due: 1800,
                }}
            />
        );

        const badge = screen.getByTestId('invoice-status-badge');
        expect(badge).toHaveTextContent('Partially Paid');
        expect(badge.className).toContain('bg-amber-100');
    });

    it('renders Partially Paid badge for legacy "partially_paid" alias', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    payment_status: 'partially_paid',
                    total_paid: 1200,
                    balance_due: 1800,
                }}
            />
        );

        const badge = screen.getByTestId('invoice-status-badge');
        expect(badge).toHaveTextContent('Partially Paid');
    });

    it('renders Unpaid and Paid badges accurately', () => {
        render(<InvoiceShow invoice={baseInvoice} />);
        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent('Unpaid');
        cleanup();

        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    payment_status: 'paid',
                    total_paid: 3000,
                    balance_due: 0,
                }}
            />
        );
        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent('Paid');
    });
});

describe('InvoiceShow financial totals, aliases, and null-safety (BLK-STG-06)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders zero payment invoice totals accurately', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    total: 3500,
                    total_amount: 3500,
                    total_paid: 0,
                    amount_paid: 0,
                    balance_due: 3500,
                    payment_status: 'unpaid',
                }}
            />
        );

        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent('Unpaid');
        expect(screen.getByTestId('invoice-total')).toHaveTextContent('3,500.00');
        expect(screen.getByTestId('invoice-total-paid')).toHaveTextContent('0.00');
        expect(screen.getByTestId('invoice-balance-due')).toHaveTextContent('3,500.00');
    });

    it('renders partial payment using serializer total_amount and amount_paid fields', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    total: 0,
                    total_amount: 4500,
                    total_paid: 0,
                    amount_paid: 1500,
                    balance_due: 3000,
                    payment_status: 'partial',
                }}
            />
        );

        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent('Partially Paid');
        expect(screen.getByTestId('invoice-total')).toHaveTextContent('4,500.00');
        expect(screen.getByTestId('invoice-total-paid')).toHaveTextContent('1,500.00');
        expect(screen.getByTestId('invoice-balance-due')).toHaveTextContent('3,000.00');
        expect(screen.getByTestId('open-payment-modal-btn')).toBeInTheDocument();
    });

    it('renders full payment accurately and hides record payment button', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    total: 2500,
                    total_amount: 2500,
                    total_paid: 2500,
                    amount_paid: 2500,
                    balance_due: 0,
                    payment_status: 'paid',
                }}
            />
        );

        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent('Paid');
        expect(screen.getByTestId('invoice-total')).toHaveTextContent('2,500.00');
        expect(screen.getByTestId('invoice-total-paid')).toHaveTextContent('2,500.00');
        expect(screen.getByTestId('invoice-balance-due')).toHaveTextContent('0.00');
        expect(screen.queryByTestId('open-payment-modal-btn')).not.toBeInTheDocument();
    });

    it('handles missing and nullable financial fields safely in resolveInvoiceFinancials and UI', () => {
        const resolvedMissing = resolveInvoiceFinancials({
            subtotal: undefined,
            discount_amount: null,
            tax: undefined,
            tax_amount: null,
            total: undefined,
            total_amount: null,
            total_paid: undefined,
            amount_paid: null,
            balance_due: undefined,
            items: [],
        });

        expect(resolvedMissing).toEqual({
            subtotal: 0,
            discountAmount: 0,
            tax: 0,
            total: 0,
            totalPaid: 0,
            balanceDue: 0,
        });

        const resolvedAliasFallback = resolveInvoiceFinancials({
            total_amount: 1200,
            amount_paid: 450,
            tax_amount: 128.57,
            balance_due: null as unknown as number,
        });

        expect(resolvedAliasFallback.total).toBe(1200);
        expect(resolvedAliasFallback.totalPaid).toBe(450);
        expect(resolvedAliasFallback.tax).toBe(128.57);
        expect(resolvedAliasFallback.balanceDue).toBe(750);

        const nullableInvoice = {
            ...baseInvoice,
            subtotal: null as unknown as number,
            discount_amount: null,
            tax: null as unknown as number,
            tax_amount: null,
            total: null as unknown as number,
            total_amount: 1800,
            total_paid: null as unknown as number,
            amount_paid: null,
            balance_due: null as unknown as number,
            payment_status: 'unpaid',
        };

        render(<InvoiceShow invoice={nullableInvoice} />);
        expect(screen.getByTestId('invoice-total')).toHaveTextContent('1,800.00');
        expect(screen.getByTestId('invoice-total-paid')).toHaveTextContent('0.00');
        expect(screen.getByTestId('invoice-balance-due')).toHaveTextContent('1,800.00');
    });

    it('renders Paid badge and hides Record Payment for finalized zero-value invoice', () => {
        render(
            <InvoiceShow
                invoice={{
                    ...baseInvoice,
                    invoice_number: 'INV-20260829-5943',
                    subtotal: 0,
                    tax: 0,
                    total: 0,
                    total_paid: 0,
                    balance_due: 0,
                    payment_status: 'paid',
                    invoice_status: 'finalized',
                }}
            />
        );

        expect(screen.getByTestId('invoice-status-badge')).toHaveTextContent('Paid');
        expect(screen.queryByTestId('open-payment-modal-btn')).not.toBeInTheDocument();
    });
});
