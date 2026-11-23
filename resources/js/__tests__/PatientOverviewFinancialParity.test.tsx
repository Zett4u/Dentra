import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { OverviewTab } from '@/Pages/Patients/Components/Tabs/OverviewTab';
import type { PatientProfileRecord } from '@/types/inertia';

const createMockPatient = (overrides: Partial<PatientProfileRecord> = {}): PatientProfileRecord => ({
    id: 1,
    chart_number: 'P-001',
    first_name: 'Juan',
    middle_name: null,
    last_name: 'Dela Cruz',
    suffix: null,
    full_name_formatted: 'Juan Dela Cruz',
    date_of_birth: '1990-01-01',
    age_years: 36,
    gender: 'male',
    phone: '09171234567',
    email: 'juan@example.com',
    address: 'Manila',
    emergency_contact_name: null,
    emergency_contact_phone: null,
    intake_source: 'walk_in',
    status: 'active',
    is_pediatric: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    primary_branch: { id: 1, name: 'Main Branch', slug: 'main' },
    branches: [],
    index_card_totals: { fee: 5000, discount: 500, net: 4500, paid: 2000, balance: 2500 },
    billing_totals: { subtotal: 5000, discount: 500, total: 4500, paid: 2000, balance_due: 2500 },
    treatment_balance_due: 2500,
    package_remaining_balance: 0,
    total_outstanding: 2500,
    balance_breakdown: 'ledger_only',
    balance_breakdown_label: 'Ledger Only',
    allergies_summary: null,
    medical_alerts_summary: null,
    ...overrides,
});

describe('OverviewTab Financial Calculation & Breakdown Parity', () => {
    it('displays Ledger Only when patient owes only on clinical ledger', () => {
        const patient = createMockPatient({
            treatment_balance_due: 2500,
            package_remaining_balance: 0,
            total_outstanding: 2500,
            balance_breakdown_label: 'Ledger Only',
        });

        render(<OverviewTab patient={patient} onNavigateTab={vi.fn()} />);

        expect(screen.getAllByText('Ledger Balance').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Subscription Due').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Ledger Only').length).toBeGreaterThan(0);
        expect(screen.queryByText('Canonical Deduplicated Total')).not.toBeInTheDocument();
    });

    it('displays Subscription Only when patient owes only on treatment package', () => {
        const patient = createMockPatient({
            treatment_balance_due: 0,
            package_remaining_balance: 3500,
            total_outstanding: 3500,
            balance_breakdown_label: 'Subscription Only',
        });

        render(<OverviewTab patient={patient} onNavigateTab={vi.fn()} />);

        expect(screen.getAllByText('Subscription Only').length).toBeGreaterThan(0);
    });

    it('displays Ledger & Subscription when patient owes on both', () => {
        const patient = createMockPatient({
            treatment_balance_due: 2500,
            package_remaining_balance: 3500,
            total_outstanding: 6000,
            balance_breakdown_label: 'Ledger & Subscription',
        });

        render(<OverviewTab patient={patient} onNavigateTab={vi.fn()} />);

        expect(screen.getAllByText('Ledger & Subscription').length).toBeGreaterThan(0);
        expect(screen.getAllByText('₱6,000.00').length).toBeGreaterThan(0);
    });

    it('displays No Balance Due when all liabilities are cleared', () => {
        const patient = createMockPatient({
            treatment_balance_due: 0,
            package_remaining_balance: 0,
            total_outstanding: 0,
            balance_breakdown_label: 'No Balance Due',
        });

        render(<OverviewTab patient={patient} onNavigateTab={vi.fn()} />);

        expect(screen.getAllByText('No Balance Due').length).toBeGreaterThan(0);
        expect(screen.getAllByText('₱0.00').length).toBeGreaterThan(0);
    });
});
