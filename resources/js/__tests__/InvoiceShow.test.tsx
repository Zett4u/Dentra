import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import InvoiceShow, { type InvoiceData } from '@/Pages/Billing/InvoiceShow';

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
