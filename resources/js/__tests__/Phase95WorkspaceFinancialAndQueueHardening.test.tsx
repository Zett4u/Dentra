import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    TreatmentLedger,
    renderPaymentStatusBadge,
    type TreatmentLedgerRow,
} from '@/Components/Clinical/TreatmentLedger';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ href, children, ...rest }: any) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: { reload: vi.fn(), visit: vi.fn(), get: vi.fn(), post: vi.fn() },
    usePage: () => ({
        props: {
            auth: { user: { id: 10, name: 'Dr. Cruz', email: 'cruz@dentra.local', role: 'doctor' } },
            capabilities: { 'billing.process_payment': false, 'billing.void_invoice': false },
            effectiveAccess: { is_read_only: false, modules: {}, actions: {} },
        },
    }),
}));

describe('Phase 9.5 — Treatment Ledger Read-Only Paid, Cancelled Exclusion & View Switching', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: () => Promise.resolve({ success: true, templates: [] }),
        });
    });

    it('never renders manual editable Paid input on mobile and derives UNPAID / PARTIALLY PAID / PAID / CREDIT cleanly', () => {
        const unpaidRow: TreatmentLedgerRow = {
            id: 1,
            ledger_date: '2026-11-26',
            tooth_number: '11',
            finding: 'Composite Filling',
            fee: 1500,
            discount_amount: 0,
            paid_amount: 0,
            status: 'completed',
        };
        const partialRow: TreatmentLedgerRow = { ...unpaidRow, id: 2, paid_amount: 1000 };
        const paidRow: TreatmentLedgerRow = { ...unpaidRow, id: 3, paid_amount: 1500 };
        const creditRow: TreatmentLedgerRow = { ...unpaidRow, id: 4, discount_amount: 500, paid_amount: 1200 };
        const cancelledRow: TreatmentLedgerRow = { ...unpaidRow, id: 5, status: 'cancelled' };

        expect(renderPaymentStatusBadge(unpaidRow)?.props.children).toBe('UNPAID');
        expect(renderPaymentStatusBadge(partialRow)?.props.children).toBe('PARTIALLY PAID');
        expect(renderPaymentStatusBadge(paidRow)?.props.children).toBe('PAID');
        expect(renderPaymentStatusBadge(creditRow)?.props.children).toBe('CREDIT');
        expect(renderPaymentStatusBadge(cancelledRow)).toBeNull();

        render(
            <TreatmentLedger
                context="patient_record"
                patientId={1}
                patientName="Santos, Mateo"
                visitId={10}
                isLocked={false}
                isReadOnly={false}
                canProcessPayment={false}
                viewMode="index_card"
                currentDoctor={{ id: 10, name: 'Dr. Cruz' }}
                initialRows={[
                    { ...unpaidRow, visit_id: 10, status: 'in_progress' },
                    { ...cancelledRow, visit_id: 10, fee: 9999 },
                ]}
                initialPatientHistory={[
                    { ...unpaidRow, visit_id: 10, status: 'in_progress' },
                    { ...cancelledRow, visit_id: 10, fee: 9999 },
                ]}
            />
        );

        // Automated clinical status badge is read-only and single-pill on desktop (no editable status dropdown or duplicate badge)
        expect(screen.queryByLabelText(/Clinical status/i)).not.toBeInTheDocument();
        expect(screen.getByTestId('ledger-desktop-status-0')).toHaveTextContent('IN PROGRESS');
        expect(screen.getByTestId('ledger-desktop-status-0')).not.toHaveTextContent('UNPAID');

        // Mobile card expanded + Edit mode for in_progress row must show read-only Paid, NEVER an <input type="number"> for Paid
        fireEvent.click(screen.getByTestId('ledger-mobile-toggle-0'));
        fireEvent.click(screen.getByTestId('btn-mobile-edit-row-0'));
        expect(screen.getByTestId('mobile-ledger-paid-readonly')).toHaveTextContent('₱0.00');
        expect(screen.queryByLabelText(/Paid \(₱\)/i)).not.toBeInTheDocument();

        // Unauthorized user (canProcessPayment = false) sees no Pay action button
        expect(screen.queryByTestId('ledger-row-payment-btn')).not.toBeInTheDocument();
    });

    it('excludes cancelled procedures from totals and keeps identical totals when switching Chronological vs Group by Visit', () => {
        const rows: TreatmentLedgerRow[] = [
            {
                id: 11,
                visit_id: 100,
                ledger_date: '2026-11-25',
                tooth_number: '14',
                finding: 'Oral Prophylaxis',
                fee: 1500,
                discount_amount: 0,
                paid_amount: 1000,
                status: 'completed',
            },
            {
                id: 12,
                visit_id: 101,
                ledger_date: '2026-11-26',
                tooth_number: '24',
                finding: 'Cancelled Crown',
                fee: 5000,
                discount_amount: 0,
                paid_amount: 0,
                status: 'cancelled',
            },
        ];

        render(
            <TreatmentLedger
                context="patient_record"
                patientId={1}
                patientName="Santos, Mateo"
                visitId={0}
                isLocked={true}
                isReadOnly={false}
                canProcessPayment={true}
                viewMode="index_card"
                currentDoctor={{ id: 10, name: 'Dr. Cruz' }}
                initialRows={[]}
                initialPatientHistory={rows}
            />
        );

        // Cancelled ₱5,000 fee must be excluded; Lifetime balance = ₱500.00, net = ₱1,500.00
        const tfoot = document.querySelector('tfoot')!;
        expect(tfoot).toHaveTextContent('₱1,500.00');
        expect(tfoot).toHaveTextContent('₱1,000.00');
        expect(tfoot).toHaveTextContent('₱500.00');
        expect(tfoot).not.toHaveTextContent('₱6,500.00');

        // Switch to Group by Visit and confirm totals remain unchanged
        fireEvent.click(screen.getByRole('button', { name: /Group by Visit/i }));
        expect(screen.getAllByText(/₱1,500\.00/).length).toBeGreaterThanOrEqual(1);
        expect(screen.queryByText(/₱6,500\.00/)).not.toBeInTheDocument();
    });
});
