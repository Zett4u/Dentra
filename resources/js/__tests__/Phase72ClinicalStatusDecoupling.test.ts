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

describe('Phase 7.2 — Independent Clinical Statuses', () => {
    it('does not derive COMPLETED from payment status when clinically pending', () => {
        const res = computeRowStatus({ ...baseRow, status: 'pending', paid_amount: 1500 });
        expect(res.displayStatus).toBe('PENDING');
    });

    it('shows COMPLETED even when unpaid (paid_amount = 0)', () => {
        const res = computeRowStatus({ ...baseRow, status: 'completed', paid_amount: 0 });
        expect(res.displayStatus).toBe('COMPLETED');
    });

    it('supports IN_PROGRESS, PARTIAL, and CANCELLED clinical statuses independently', () => {
        expect(computeRowStatus({ ...baseRow, status: 'in_progress' }).displayStatus).toBe('IN_PROGRESS');
        expect(computeRowStatus({ ...baseRow, status: 'partial' }).displayStatus).toBe('PARTIAL');
        expect(computeRowStatus({ ...baseRow, status: 'cancelled' }).displayStatus).toBe('CANCELLED');
        expect(computeRowStatus({ ...baseRow, status: 'cancelled' }).isRowLocked).toBe(true);
    });
});
