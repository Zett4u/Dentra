import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BillingTab } from '../Pages/Patients/Components/Tabs/BillingTab';
import type { PatientProfileRecord, PatientProfileBillingRow } from '@/types/inertia';

// Mock Inertia router and usePage
vi.mock('@inertiajs/react', () => ({
    Head: () => null,
    usePage: () => ({
        props: {
            auth: { user: { id: 1, name: 'Dr. Victoria Dominguez', role: 'doctor' } },
            flash: {},
            tenant: { id: 1, name: 'Dentra Main Clinic' },
        },
    }),
    router: { visit: vi.fn(), reload: vi.fn() },
    Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));

const mockInvoiceWithBalance: PatientProfileBillingRow = {
    id: 501,
    invoice_number: 'INV-20261123-0501',
    visit_id: 24,
    invoice_status: 'issued',
    payment_status: 'partial',
    subtotal: 7500,
    discount_amount: 500,
    total_amount: 7000,
    amount_paid: 3000,
    balance_due: 4000,
    issued_at: '2026-11-23 09:30 AM',
    invoice_url: 'http://127.0.0.1:8000/app/billing/invoices/501/print',
};

const mockPaidInvoice: PatientProfileBillingRow = {
    id: 502,
    invoice_number: 'INV-20261123-0502',
    visit_id: 18,
    invoice_status: 'issued',
    payment_status: 'paid',
    subtotal: 2500,
    discount_amount: 0,
    total_amount: 2500,
    amount_paid: 2500,
    balance_due: 0,
    issued_at: '2026-11-22 03:15 PM',
    invoice_url: 'http://127.0.0.1:8000/app/billing/invoices/502/print',
};

const mockPatientWithBilling: PatientProfileRecord = {
    id: 4,
    name: 'Antonio Luna',
    chart_number: 'CH-4001',
    date_of_birth: '1988-04-12',
    gender: 'male',
    contact_number: '09171234567',
    allergies: [],
    medical_alerts: [],
    billing: [mockInvoiceWithBalance, mockPaidInvoice],
    billing_totals: {
        subtotal: 10000,
        discount: 500,
        total: 9500,
        paid: 5500,
        balance_due: 4000,
    },
} as unknown as PatientProfileRecord;

const mockPatientWithoutBilling: PatientProfileRecord = {
    id: 6,
    name: 'Veni Downut',
    chart_number: 'CH-6001',
    date_of_birth: '2000-01-01',
    gender: 'female',
    contact_number: '09181234567',
    allergies: [],
    medical_alerts: [],
    billing: [],
    billing_totals: {
        subtotal: 0,
        discount: 0,
        total: 0,
        paid: 0,
        balance_due: 0,
    },
} as unknown as PatientProfileRecord;

describe('DENTRA V2 — Phase 2: Billing Mobile Redesign Parity Tests', () => {
    it('Scenario A: Complete Billing Data — renders compact mobile summary, responsive billing records, and accessible payment controls', () => {
        render(<BillingTab patient={mockPatientWithBilling} />);

        // 1. Mobile Financial Summary
        const mobileSummary = screen.getByTestId('cw-billing-mobile-summary');
        expect(mobileSummary).toBeInTheDocument();
        expect(mobileSummary).toHaveTextContent('Total Outstanding');
        expect(mobileSummary).toHaveTextContent('₱4,000.00');
        expect(mobileSummary).toHaveTextContent('Billed');
        expect(mobileSummary).toHaveTextContent('₱9,500.00');
        expect(mobileSummary).toHaveTextContent('Paid');
        expect(mobileSummary).toHaveTextContent('₱5,500.00');
        expect(mobileSummary).toHaveTextContent('Balance');

        // 2. Desktop Financial Summary (preserved)
        expect(screen.getByText('Total Invoiced')).toBeInTheDocument();
        expect(screen.getByText('Invoice Balance Due')).toBeInTheDocument();

        // 3. Mobile Invoices Section & Records
        expect(screen.getByTestId('cw-billing-invoices-heading')).toHaveTextContent('Invoices');
        expect(screen.getByTestId('cw-billing-invoices-count-badge')).toHaveTextContent('2');
        const mobileRecordsContainer = screen.getByTestId('cw-billing-mobile-records');
        expect(mobileRecordsContainer).toBeInTheDocument();

        // Record 1: INV-20261123-0501 (with balance)
        const record1 = screen.getByTestId('cw-billing-record-501');
        expect(record1).toBeInTheDocument();
        expect(record1).toHaveTextContent('INV-20261123-0501');
        expect(record1).toHaveTextContent('Linked: Visit #24');
        expect(record1).toHaveTextContent('PARTIAL');
        expect(record1).toHaveTextContent('₱7,000.00'); // total
        expect(record1).toHaveTextContent('₱3,000.00'); // paid
        expect(record1).toHaveTextContent('₱4,000.00'); // balance

        // Primary Record Payment mobile button (visible when balance > 0)
        const payBtn = screen.getByTestId('btn-record-payment-mobile-501');
        expect(payBtn).toBeInTheDocument();
        expect(payBtn).toHaveTextContent('Record Payment');

        // Open POS Payment Modal from mobile button
        fireEvent.click(payBtn);
        expect(screen.getByText('Record POS Payment')).toBeInTheDocument();
        expect(screen.getByLabelText(/Payment Amount/)).toBeInTheDocument();
        // Close modal
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        // Record 2: INV-20261123-0502 (paid)
        const record2 = screen.getByTestId('cw-billing-record-502');
        expect(record2).toBeInTheDocument();
        expect(record2).toHaveTextContent('INV-20261123-0502');
        expect(record2).toHaveTextContent('PAID');
        expect(record2).toHaveTextContent('₱2,500.00');
        // Record payment button should NOT appear for fully paid invoice
        expect(screen.queryByTestId('btn-record-payment-mobile-502')).not.toBeInTheDocument();

        // Mobile Receipt button opens Detail modal
        const receiptBtn = screen.getByTestId('btn-view-receipt-mobile-502');
        expect(receiptBtn).toBeInTheDocument();
        fireEvent.click(receiptBtn);
        expect(screen.getByText('Invoice Details')).toBeInTheDocument();
        const closeButtons = screen.getAllByRole('button', { name: 'Close' });
        expect(closeButtons.length).toBeGreaterThan(0);
        fireEvent.click(closeButtons[0]!);
    });

    it('Scenario B: Without Billing Data (Empty State) — renders clean zero state without crash', () => {
        render(<BillingTab patient={mockPatientWithoutBilling} />);

        // Mobile summary shows 0 balance and Fully Settled
        const mobileSummary = screen.getByTestId('cw-billing-mobile-summary');
        expect(mobileSummary).toHaveTextContent('₱0.00');
        expect(mobileSummary).toHaveTextContent('Fully Settled');

        // Heading shows Invoices and (0)
        expect(screen.getByTestId('cw-billing-invoices-heading')).toHaveTextContent('Invoices');
        expect(screen.getByTestId('cw-billing-invoices-count-badge')).toHaveTextContent('0');

        // Mobile empty state is rendered
        const emptyState = screen.getByTestId('cw-billing-empty-state');
        expect(emptyState).toBeInTheDocument();
        expect(emptyState).toHaveTextContent('No invoices on file');
        expect(emptyState).toHaveTextContent('No billing invoices have been issued for this patient yet.');
    });
});
