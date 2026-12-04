import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PatientPackageTab, type ActivePackageData } from '../Components/Clinical/PatientPackageTab';

const mockActivePackage: ActivePackageData = {
    id: 501,
    patient_id: 77,
    package_id: 12,
    contract_amount: 20000,
    discount_percent: 0,
    discount_amount: 0,
    total_payable: 20000,
    amount_paid: 9000,
    remaining_balance: 11000,
    status: 'ACTIVE',
    enrolled_at: '2026-12-01T08:00:00Z',
    package: {
        id: 12,
        package_name: 'Testing package 1',
        payment_type: 'Installment',
    },
    enrolled_by: { id: 1, first_name: 'Victoria', last_name: 'Dominguez' },
    payments: [
        {
            id: 901,
            patient_package_id: 501,
            amount_paid: 9000,
            payment_date: '2026-12-02',
            remarks: 'Downpayment',
            previous_balance: 20000,
            new_balance: 11000,
            payment_method: 'cash',
            status: 'completed',
            invoice: { id: 300, invoice_number: 'INV-2026-0091' },
        },
    ],
};

describe('PatientPackageTab Void / Cancel / Membership History Lifecycle', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('cancels an active package with mandatory reason and preserves payment history', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    patient_id: 77,
                    active_package: mockActivePackage,
                    package_history: [],
                    available_packages: [],
                    permissions: { can_cancel: true, can_void: true },
                }),
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({ message: 'Cancelled' }),
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    patient_id: 77,
                    active_package: null,
                    package_history: [
                        {
                            ...mockActivePackage,
                            status: 'CANCELLED',
                            cancelled_at: '2026-12-04T10:00:00Z',
                            cancellation_reason: 'Patient relocated abroad',
                        },
                    ],
                    available_packages: [],
                    permissions: { can_cancel: true, can_void: true },
                }),
            });
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        render(<PatientPackageTab patientId={77} patientName="Test, 1" />);

        await screen.findByText('Testing package 1');
        fireEvent.click(screen.getByTestId('btn-package-more-actions'));
        fireEvent.click(screen.getByTestId('menu-cancel-package'));

        const dialog = screen.getByTestId('modal-package-lifecycle-confirm');
        expect(dialog).toHaveTextContent('Cancel Package Membership');
        expect(dialog).toHaveTextContent('₱9,000.00');
        expect(dialog).toHaveTextContent('₱11,000.00');
        expect(screen.getByTestId('btn-confirm-lifecycle-action')).toBeDisabled();

        fireEvent.change(screen.getByTestId('input-package-lifecycle-reason'), {
            target: { value: 'Patient relocated abroad' },
        });
        expect(screen.getByTestId('btn-confirm-lifecycle-action')).not.toBeDisabled();
        fireEvent.click(screen.getByTestId('btn-confirm-lifecycle-action'));

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/app/patients/packages/501/cancel',
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ reason: 'Patient relocated abroad' }),
                })
            );
        });

        await waitFor(() => {
            expect(screen.getByText('CANCELLED')).toBeInTheDocument();
            expect(screen.getByText(/Patient relocated abroad/)).toBeInTheDocument();
        });
    });

    it('voids a mistaken enrollment cleanly and respects permissions.can_void = false', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    patient_id: 77,
                    active_package: mockActivePackage,
                    package_history: [],
                    available_packages: [],
                    permissions: { can_cancel: true, can_void: false },
                }),
            });
        globalThis.fetch = fetchMock as unknown as typeof fetch;

        const { unmount } = render(<PatientPackageTab patientId={77} patientName="Test, 1" />);
        await screen.findByText('Testing package 1');
        fireEvent.click(screen.getByTestId('btn-package-more-actions'));
        expect(screen.queryByTestId('menu-void-package')).not.toBeInTheDocument();
        expect(screen.getByTestId('menu-cancel-package')).toBeInTheDocument();
        unmount();

        // Authorized owner sees Void Membership and submits audit reason
        render(
            <PatientPackageTab
                patientId={77}
                patientName="Test, 1"
                initialActivePackage={mockActivePackage}
                initialPackageHistory={[]}
                initialAvailablePackages={[]}
            />
        );
        fireEvent.click(screen.getByTestId('btn-package-more-actions'));
        fireEvent.click(screen.getByTestId('menu-void-package'));
        expect(screen.getByTestId('modal-package-lifecycle-confirm')).toHaveTextContent('Void Package Membership');
        expect(screen.getByTestId('modal-package-lifecycle-confirm')).toHaveTextContent('preserving all existing payment receipts');

        fireEvent.change(screen.getByTestId('input-package-lifecycle-reason'), {
            target: { value: 'Duplicate QA test package' },
        });
        fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ message: 'Voided' }) })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    patient_id: 77,
                    active_package: null,
                    package_history: [{ ...mockActivePackage, status: 'VOIDED', void_reason: 'Duplicate QA test package' }],
                    available_packages: [],
                    permissions: { can_cancel: true, can_void: true },
                }),
            });

        fireEvent.click(screen.getByTestId('btn-confirm-lifecycle-action'));

        await waitFor(() => {
            expect(fetchMock).toHaveBeenCalledWith(
                '/app/patients/packages/501/void',
                expect.objectContaining({
                    method: 'POST',
                    body: JSON.stringify({ reason: 'Duplicate QA test package' }),
                })
            );
            expect(screen.getByText('VOIDED')).toBeInTheDocument();
        });
    });

    it('opens Membership History audit modal showing enrollment, payments, and termination trail', async () => {
        render(
            <PatientPackageTab
                patientId={77}
                patientName="Test, 1"
                initialActivePackage={mockActivePackage}
                initialPackageHistory={[]}
                initialAvailablePackages={[]}
            />
        );

        fireEvent.click(screen.getByTestId('btn-package-more-actions'));
        fireEvent.click(screen.getByTestId('menu-package-history'));

        const histModal = screen.getByTestId('modal-package-membership-history');
        expect(histModal).toHaveTextContent('Membership Audit History');
        expect(histModal).toHaveTextContent('Enrolled in Testing package 1');
        expect(histModal).toHaveTextContent('INV-2026-0091');

        fireEvent.click(screen.getByTestId('btn-close-package-history'));
        expect(screen.queryByTestId('modal-package-membership-history')).not.toBeInTheDocument();
    });
});
