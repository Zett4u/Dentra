import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Packages, { ClinicPackageItem } from '../Pages/Billing/Packages';
import PatientPackageTab from '../Components/Clinical/PatientPackageTab';
import { ClinicalActionToolbar } from '../Components/Clinical/ClinicalActionToolbar';

// Mock Inertia router
vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, className, onClick }: any) => (
        <a href={href} className={className} onClick={onClick}>
            {children}
        </a>
    ),
    usePage: () => ({
        props: {
            auth: null,
            tenant: null,
            branch: null,
            capabilities: {},
            navigation: null,
            effectiveAccess: null,
        },
    }),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        reload: vi.fn(),
    },
}));

describe('Milestone S1-11.2: Clinic Packages & Installments Parity (Feature G3)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const mockPackages: ClinicPackageItem[] = [
        {
            id: 1,
            tenant_id: 1,
            package_name: 'Orthodontic Metal Braces Comprehensive',
            payment_type: 'Installment',
            discount_percent: 10,
            contract_amount: 50000.0,
            status: 'ACTIVE',
            patient_packages_count: 3, // Enrolled -> triggers Page 119 Edit-Lock
            created_at: '2026-11-01',
        },
        {
            id: 2,
            tenant_id: 1,
            package_name: 'Laser Teeth Whitening Express',
            payment_type: 'Full Payment',
            discount_percent: 0,
            contract_amount: 12000.0,
            status: 'ACTIVE',
            patient_packages_count: 0, // Unenrolled -> editable
            created_at: '2026-11-01',
        },
    ];

    it('renders Clinic Packages management page with contract terms and Page 119 lock indicators', () => {
        render(
            <Packages
                packages={{
                    data: mockPackages,
                    current_page: 1,
                    last_page: 1,
                    total: 2,
                    per_page: 15,
                }}
            />
        );

        // Header and titles
        expect(screen.getAllByText('Clinic Packages & Installment Plans').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByTestId('btn-create-clinic-package')).toHaveTextContent('Create Package');

        // Package Rows
        expect(screen.getByText('Orthodontic Metal Braces Comprehensive')).toBeInTheDocument();
        expect(screen.getByText('Laser Teeth Whitening Express')).toBeInTheDocument();
        expect(screen.getByText('₱50,000.00')).toBeInTheDocument();
        expect(screen.getByText('10% OFF')).toBeInTheDocument();

        // Enrolled lock badge on Package 1
        expect(screen.getByText(/3 Enrolled/i)).toBeInTheDocument();
    });

    it('enforces Manual Page 119 edit-lock notice and field disabling when editing an enrolled package', () => {
        render(
            <Packages
                packages={{
                    data: mockPackages,
                    current_page: 1,
                    last_page: 1,
                    total: 2,
                    per_page: 15,
                }}
            />
        );

        // Click edit on the first package (which has 3 enrolled patients)
        const editButtons = screen.getAllByTitle('Edit Package');
        expect(editButtons[0]).toBeDefined();
        fireEvent.click(editButtons[0]!);

        // Expect Active Patient Contract Protection Alert
        expect(screen.getByText(/Active Patient Contract Protection \(Edit-Lock Active\)/i)).toBeInTheDocument();
        expect(screen.getByText(/applied to 3 patient\(s\)/i)).toBeInTheDocument();

        // Contract amount input must be disabled
        const contractAmountInput = screen.getByDisplayValue('50000');
        expect(contractAmountInput).toBeDisabled();
    });

    it('renders PatientPackageTab with active package, remaining balance, and payment ledger', async () => {
        // Mock fetch response for patient packages
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                patient_id: 10,
                active_package: {
                    id: 101,
                    patient_id: 10,
                    package_id: 1,
                    contract_amount: 50000.0,
                    discount_percent: 10.0,
                    discount_amount: 5000.0,
                    total_payable: 45000.0,
                    amount_paid: 10000.0,
                    remaining_balance: 35000.0,
                    status: 'ACTIVE',
                    enrolled_at: '2026-11-01',
                    package: {
                        id: 1,
                        package_name: 'Orthodontic Metal Braces Comprehensive',
                        payment_type: 'Installment',
                    },
                    enrolled_by: {
                        id: 2,
                        first_name: 'Maria',
                        last_name: 'Clara',
                    },
                    payments: [
                        {
                            id: 501,
                            patient_package_id: 101,
                            amount_paid: 10000.0,
                            payment_date: '2026-11-02',
                            remarks: 'Downpayment',
                            previous_balance: 45000.0,
                            new_balance: 35000.0,
                            payment_method: 'gcash',
                            status: 'completed',
                            invoice: {
                                id: 201,
                                invoice_number: 'INV-20261102-0001',
                            },
                        },
                    ],
                },
                package_history: [],
                available_packages: [],
            }),
        });
        global.fetch = mockFetch;

        render(
            <PatientPackageTab
                patientId={10}
                patientName="Jose Rizal"
                visitId={5}
            />
        );

        await waitFor(() => {
            expect(screen.getByText('Orthodontic Metal Braces Comprehensive')).toBeInTheDocument();
        });

        // Balance & Financial details
        expect(screen.getAllByText('₱35,000.00').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('₱45,000.00').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText(/Downpayment/i).length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('INV-20261102-0001').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByTestId('btn-enter-package-payment')).toHaveTextContent('Record Payment');
        expect(screen.getByTestId('btn-top-enroll-package')).toHaveTextContent('Change Package');
        // Top banner Treatment Packages & Amortization card must be removed
        expect(screen.queryByText('Treatment Packages & Amortization')).not.toBeInTheDocument();

        // Click Record Payment
        fireEvent.click(screen.getByTestId('btn-enter-package-payment'));
        expect(screen.getByText('Record Package Installment')).toBeInTheDocument();
        expect(screen.getByText('Month Covered')).toBeInTheDocument();
    });

    it('renders ClinicalActionToolbar with Add Package when no active package and Enter Payment when active package exists', () => {
        const onPackageAction = vi.fn();

        // 1. Without active package
        const { unmount } = render(
            <ClinicalActionToolbar
                canUsePackages={true}
                activePackage={null}
                onPackageAction={onPackageAction}
                onSave={vi.fn()}
                onAddRow={vi.fn()}
                onComplete={vi.fn()}
                onRevert={vi.fn()}
                onNoShow={vi.fn()}
            />
        );

        expect(screen.getByTestId('btnCwAddPackage')).toHaveTextContent('Add Package');
        expect(screen.queryByTestId('btnCwEnterPayment')).not.toBeInTheDocument();

        unmount();

        // 2. With active package
        render(
            <ClinicalActionToolbar
                canUsePackages={true}
                activePackage={{
                    id: 101,
                    patient_id: 10,
                    package_id: 1,
                    package_name: 'Orthodontic Metal Braces Comprehensive',
                    contract_amount: 50000.0,
                    remaining_balance: 35000.0,
                    status: 'ACTIVE',
                    enrolled_at: '2026-11-01',
                } as any}
                onPackageAction={onPackageAction}
                onSave={vi.fn()}
                onAddRow={vi.fn()}
                onComplete={vi.fn()}
                onRevert={vi.fn()}
                onNoShow={vi.fn()}
            />
        );

        expect(screen.getByTestId('btnCwEnterPayment')).toHaveTextContent('Enter Payment');
        expect(screen.queryByTestId('btnCwAddPackage')).not.toBeInTheDocument();

        // Trigger payment action
        fireEvent.click(screen.getByTestId('btnCwEnterPayment'));
        expect(onPackageAction).toHaveBeenCalledWith('payment');
    });

    it('renders empty state when patient has no active package', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                patient_id: 12,
                active_package: null,
                package_history: [],
                available_packages: mockPackages,
            }),
        });
        global.fetch = mockFetch;

        render(
            <PatientPackageTab
                patientId={12}
                patientName="Andres Bonifacio"
            />
        );

        await waitFor(() => {
            expect(screen.getByText('No Active Treatment Package')).toBeInTheDocument();
        });

        expect(screen.getByTestId('btn-enroll-patient-package')).toHaveTextContent('Add Package Now');
    });

    it('enforces read-only mode by disabling package enrollment in empty state (DEF-S5-01)', async () => {
        const mockFetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                patient_id: 13,
                active_package: null,
                package_history: [],
                available_packages: mockPackages,
            }),
        });
        global.fetch = mockFetch;

        render(
            <PatientPackageTab
                patientId={13}
                patientName="Apolinario Mabini"
                isReadOnly={true}
            />
        );

        await waitFor(() => {
            expect(screen.getByText('No Active Treatment Package')).toBeInTheDocument();
        });

        // Add Package Now button must NOT be rendered
        expect(screen.queryByTestId('btn-enroll-patient-package')).not.toBeInTheDocument();
        // Read-only indicator badge must be displayed
        expect(screen.getByText('Enrollment Disabled (Read-Only Mode)')).toBeInTheDocument();
    });
});
