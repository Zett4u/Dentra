import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PatientPackageTab, ActivePackageData } from '../Components/Clinical/PatientPackageTab';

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

const mockActivePackageWithPayments: ActivePackageData = {
    id: 101,
    patient_id: 1,
    package_id: 1,
    contract_amount: 50000,
    discount_percent: 10,
    discount_amount: 5000,
    total_payable: 45000,
    amount_paid: 20000,
    remaining_balance: 25000,
    status: 'ACTIVE',
    enrolled_at: '2026-11-01T08:00:00Z',
    notes: '12-month installment schedule\nDownpayment posted upon bracket bonding.',
    package: {
        id: 1,
        package_name: 'Orthodontic Metal Braces Comprehensive',
        payment_type: 'Installment',
    },
    enrolled_by: {
        id: 1,
        first_name: 'Victoria',
        last_name: 'Dominguez',
    },
    payments: [
        {
            id: 201,
            patient_package_id: 101,
            amount_paid: 10000,
            payment_date: '2026-11-15',
            remarks: 'November Installment',
            previous_balance: 35000,
            new_balance: 25000,
            payment_method: 'gcash',
            status: 'completed',
            invoice: {
                id: 401,
                invoice_number: 'INV-20261115-0401',
            },
            recorded_by: {
                id: 1,
                first_name: 'Victoria',
                last_name: 'Dominguez',
            },
        },
        {
            id: 200,
            patient_package_id: 101,
            amount_paid: 10000,
            payment_date: '2026-11-01',
            remarks: 'Downpayment',
            previous_balance: 45000,
            new_balance: 35000,
            payment_method: 'cash',
            status: 'completed',
            invoice: {
                id: 400,
                invoice_number: 'INV-20261101-0400',
            },
            recorded_by: {
                id: 1,
                first_name: 'Victoria',
                last_name: 'Dominguez',
            },
        },
    ],
};

const mockActivePackageNoPayments: ActivePackageData = {
    id: 102,
    patient_id: 3,
    package_id: 2,
    contract_amount: 15000,
    discount_percent: 0,
    discount_amount: 0,
    total_payable: 15000,
    amount_paid: 0,
    remaining_balance: 15000,
    status: 'ACTIVE',
    enrolled_at: '2026-11-20T10:00:00Z',
    notes: 'Laser Teeth Whitening Package',
    package: {
        id: 2,
        package_name: 'Laser Teeth Whitening Express',
        payment_type: 'Full Payment',
    },
    enrolled_by: {
        id: 1,
        first_name: 'Victoria',
        last_name: 'Dominguez',
    },
    payments: [],
};

describe('DENTRA V2 — Phase 3: Packages Mobile Redesign Parity Tests', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('Scenario A: Active Package with Installments — renders compact mobile summary, progress bar, responsive records, and action buttons', () => {
        render(
            <PatientPackageTab
                patientId={1}
                patientName="Juan Dela Cruz"
                initialActivePackage={mockActivePackageWithPayments}
                initialPackageHistory={[]}
                initialAvailablePackages={[]}
            />
        );

        // 1. Package Identity
        expect(screen.getByText('Orthodontic Metal Braces Comprehensive')).toBeInTheDocument();
        expect(screen.getByText('Installment')).toBeInTheDocument();
        expect(screen.getByText('ACTIVE')).toBeInTheDocument();

        // 2. Mobile Financial Summary & Progress
        const mobileSummary = screen.getByTestId('cw-package-mobile-summary');
        expect(mobileSummary).toBeInTheDocument();
        expect(mobileSummary).toHaveTextContent('Remaining Balance');
        expect(mobileSummary).toHaveTextContent('₱25,000.00');
        expect(mobileSummary).toHaveTextContent('44% Paid'); // 20000 / 45000 = 44%
        expect(mobileSummary).toHaveTextContent('₱50,000.00'); // contract
        expect(mobileSummary).toHaveTextContent('₱20,000.00'); // paid
        expect(mobileSummary).toHaveTextContent('₱45,000.00'); // payable

        // Progress bar element
        const progressBar = screen.getByTestId('cw-package-progress-bar');
        expect(progressBar).toBeInTheDocument();

        // 3. Desktop metrics preserved
        const desktopMetrics = screen.getByTestId('cw-package-desktop-metrics');
        expect(desktopMetrics).toBeInTheDocument();

        // 4. Contract Notes rendered cleanly
        const notesBox = screen.getByTestId('package-contract-notes');
        expect(notesBox).toBeInTheDocument();
        expect(notesBox).toHaveTextContent('12-month installment schedule');

        // 5. Standardized Mobile Action Buttons
        const recordPaymentBtn = screen.getByTestId('btn-enter-package-payment');
        expect(recordPaymentBtn).toBeInTheDocument();
        expect(recordPaymentBtn).toHaveTextContent('Record Payment');

        const changePkgBtn = screen.getByTestId('btn-top-enroll-package');
        expect(changePkgBtn).toBeInTheDocument();
        expect(changePkgBtn).toHaveTextContent('Change Package');

        // 6. Mobile Installment Cards (2 payments)
        const mobilePayments = screen.getByTestId('cw-package-mobile-payments');
        expect(mobilePayments).toBeInTheDocument();
        expect(screen.getByTestId('cw-package-payment-card-201')).toHaveTextContent('November Installment');
        expect(screen.getByTestId('cw-package-payment-card-201')).toHaveTextContent('₱10,000.00');
        expect(screen.getByTestId('cw-package-payment-card-201')).toHaveTextContent('INV-20261115-0401');

        expect(screen.getByTestId('cw-package-payment-card-200')).toHaveTextContent('Downpayment');
        expect(screen.getByTestId('cw-package-payment-card-200')).toHaveTextContent('INV-20261101-0400');

        // 7. Desktop Table preserved
        expect(screen.getByTestId('cw-package-desktop-table')).toBeInTheDocument();

        // 8. Open Payment Modal
        fireEvent.click(recordPaymentBtn);
        expect(screen.getByTestId('modal-package-payment')).toBeInTheDocument();
        expect(screen.getByText('Record Package Installment')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Close modal' }));
    });

    it('Scenario B: Active Package with Zero Payments — renders clean zero-installment mobile empty fallback', () => {
        render(
            <PatientPackageTab
                patientId={3}
                patientName="Clara Luna"
                initialActivePackage={mockActivePackageNoPayments}
                initialPackageHistory={[]}
                initialAvailablePackages={[]}
            />
        );

        // Utilization shows 0% Paid
        const mobileSummary = screen.getByTestId('cw-package-mobile-summary');
        expect(mobileSummary).toHaveTextContent('0% Paid');

        // Mobile payments empty state rendered
        const emptyPayments = screen.getByTestId('cw-package-empty-payments');
        expect(emptyPayments).toBeInTheDocument();
        expect(emptyPayments).toHaveTextContent('No installment payments recorded yet');
    });

    it('Scenario C: No Active Package (Empty State) — renders standardized full-width mobile button and opens enrollment modal', () => {
        render(
            <PatientPackageTab
                patientId={6}
                patientName="Veni Downut"
                initialActivePackage={null}
                initialPackageHistory={[]}
                initialAvailablePackages={[
                    {
                        id: 1,
                        package_name: 'Orthodontic Metal Braces Comprehensive',
                        payment_type: 'Installment',
                        discount_percent: 10,
                        contract_amount: 50000,
                    },
                ]}
            />
        );

        // Empty state container
        const emptyState = screen.getByTestId('package-empty-state');
        expect(emptyState).toBeInTheDocument();
        expect(emptyState).toHaveTextContent('No Active Treatment Package');

        // Add Package Now button
        const addPkgBtn = screen.getByTestId('btn-enroll-patient-package');
        expect(addPkgBtn).toBeInTheDocument();
        expect(addPkgBtn).toHaveTextContent('Add Package Now');

        // Click Add Package Now -> opens modal
        fireEvent.click(addPkgBtn);
        expect(screen.getByTestId('modal-enroll-package')).toBeInTheDocument();
        expect(screen.getByText('Enroll in Clinic Package')).toBeInTheDocument();
    });

    it('Scenario D: Read-Only Mode — disables enrollment controls in empty state', () => {
        render(
            <PatientPackageTab
                patientId={6}
                patientName="Veni Downut"
                isReadOnly={true}
                initialActivePackage={null}
                initialPackageHistory={[]}
                initialAvailablePackages={[]}
            />
        );

        expect(screen.queryByTestId('btn-enroll-patient-package')).not.toBeInTheDocument();
        expect(screen.getByTestId('package-enroll-readonly-badge')).toHaveTextContent('Enrollment Disabled (Read-Only Mode)');
    });
});
