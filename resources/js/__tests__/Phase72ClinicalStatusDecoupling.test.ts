import { describe, it, expect } from 'vitest';
import { computeRowStatus, type TreatmentLedgerRow } from '@/Components/Clinical/TreatmentLedger';

const baseRow: TreatmentLedgerRow = {
    id: 1,
    ledger_date: '2026-11-25',
    tooth_number: '16',
    finding: 'Composite Filling',
    fee: 1500,
    discount_amount: 0,
    paid_amount: 0,
    status: 'pending',
};

describe('Financial Settlement & Row Status Rules', () => {
    it('marks billed rows with zero balance as COMPLETED and locked', () => {
        const res = computeRowStatus({ ...baseRow, status: 'in_progress', paid_amount: 1500 });
        expect(res.displayStatus).toBe('COMPLETED');
        expect(res.isRowLocked).toBe(true);
    });

    it('marks billed rows with remaining balance and partial payment as PARTIAL, and zero payment as IN_PROGRESS', () => {
        const partial = computeRowStatus({ ...baseRow, status: 'in_progress', paid_amount: 500 });
        expect(partial.displayStatus).toBe('PARTIAL');
        expect(partial.isRowLocked).toBe(false);

        const unpaid = computeRowStatus({ ...baseRow, status: 'in_progress', paid_amount: 0 });
        expect(unpaid.displayStatus).toBe('IN_PROGRESS');
        expect(unpaid.isRowLocked).toBe(false);
    });

    it('preserves SCHEDULED, PENDING, and LOCKED CANCELLED states correctly', () => {
        expect(computeRowStatus({ ...baseRow, status: 'scheduled', paid_amount: 0 }).displayStatus).toBe('SCHEDULED');
        expect(computeRowStatus({ ...baseRow, status: 'pending', paid_amount: 0 }).displayStatus).toBe('PENDING');
        expect(computeRowStatus({ ...baseRow, status: 'cancelled' }).displayStatus).toBe('CANCELLED');
        expect(computeRowStatus({ ...baseRow, status: 'cancelled' }).isRowLocked).toBe(true);
    });
});
