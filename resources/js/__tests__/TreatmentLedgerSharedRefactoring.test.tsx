import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import {
    TreatmentLedger,
    computeRowStatus,
    renderLedgerStatusBadge,
    formatDoctorLastNameInitial,
    TreatmentLedgerRow,
    LedgerEditLogItem,
} from '@/Components/Clinical/TreatmentLedger';
import { PatientPackageTab, ActivePackageData } from '@/Components/Clinical/PatientPackageTab';

describe('TreatmentLedger Shared Refactoring & Parity Tests', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('computeRowStatus() and status badges', () => {
        it('computes COMPLETED and LOCKED rows correctly', () => {
            const completedRow: TreatmentLedgerRow = {
                ledger_date: '2026-11-20',
                tooth_number: '11',
                finding: 'Composite Restoration',
                fee: 1500,
                discount_amount: 0,
                paid_amount: 1500,
                status: 'completed',
            };
            const resCompleted = computeRowStatus(completedRow);
            expect(resCompleted.displayStatus).toBe('COMPLETED');
            expect(resCompleted.isRowLocked).toBe(true);

            const lockedRow: TreatmentLedgerRow = {
                ledger_date: '2026-11-20',
                tooth_number: '12',
                finding: 'Crown Preparation',
                fee: 8000,
                discount_amount: 500,
                paid_amount: 7500,
                status: 'locked',
            };
            const resLocked = computeRowStatus(lockedRow);
            expect(resLocked.displayStatus).toBe('LOCKED');
            expect(resLocked.isRowLocked).toBe(true);
        });

        it('computes PARTIAL, SCHEDULED, and PENDING statuses correctly', () => {
            const partialRow: TreatmentLedgerRow = {
                ledger_date: '2026-11-20',
                tooth_number: '14',
                finding: 'Root Canal Treatment',
                fee: 6000,
                discount_amount: 0,
                paid_amount: 2000,
                status: 'in_progress',
            };
            const resPartial = computeRowStatus(partialRow);
            expect(resPartial.displayStatus).toBe('PARTIAL');
            expect(resPartial.isRowLocked).toBe(false);

            const scheduledRow: TreatmentLedgerRow = {
                ledger_date: '2026-11-25',
                tooth_number: '18',
                finding: 'Impacted Molar Surgery',
                fee: 5000,
                discount_amount: 0,
                paid_amount: 0,
                status: 'scheduled',
            };
            const resSched = computeRowStatus(scheduledRow);
            expect(resSched.displayStatus).toBe('SCHEDULED');

            const pendingRow: TreatmentLedgerRow = {
                ledger_date: '2026-11-20',
                tooth_number: null,
                finding: 'Consultation & Treatment Plan',
                fee: 500,
                discount_amount: 0,
                paid_amount: 0,
                status: 'in_progress',
            };
            const resPending = computeRowStatus(pendingRow);
            expect(resPending.displayStatus).toBe('IN_PROGRESS');
            expect(resPending.isRowLocked).toBe(false);
        });

        it('formats doctor names to Last Name, Initial correctly', () => {
            expect(formatDoctorLastNameInitial('Dr. Robert Santos')).toBe('Santos, R.');
            expect(formatDoctorLastNameInitial('Maria Clara')).toBe('Clara, M.');
            expect(formatDoctorLastNameInitial('Dela Cruz, Juan')).toBe('Dela Cruz, J.');
            expect(formatDoctorLastNameInitial('')).toBe('—');
            expect(formatDoctorLastNameInitial(null)).toBe('—');
        });

        it('renders status badges with renderLedgerStatusBadge()', () => {
            const badge = renderLedgerStatusBadge('COMPLETED');
            expect(badge).toBeDefined();
            const partialBadge = renderLedgerStatusBadge('PARTIAL');
            expect(partialBadge).toBeDefined();
            const schedBadge = renderLedgerStatusBadge('SCHEDULED');
            expect(schedBadge).toBeDefined();
            const lockedBadge = renderLedgerStatusBadge('LOCKED');
            expect(lockedBadge).toBeDefined();
            const pendingBadge = renderLedgerStatusBadge('PENDING');
            expect(pendingBadge).toBeDefined();
        });
    });

    describe('TreatmentLedger in DCC Context (context="dcc" or default)', () => {
        const mockDoctor = { id: 10, name: 'Dr. Jane Doe' };

        it('renders DCC chairside layout with quick add buttons and live visit totals', () => {
            const initialRows: TreatmentLedgerRow[] = [
                {
                    id: 1,
                    ledger_date: '2026-11-20',
                    tooth_number: '11',
                    finding: 'Composite Restoration',
                    fee: 1500,
                    discount_amount: 100,
                    paid_amount: 1400,
                    status: 'completed',
                    tdy: true,
                },
            ];

            const templates = [
                { id: 1, keyword: 'consult', finding_text: 'Consultation', default_fee: 500, tooth_number_hint: '' },
                { id: 2, keyword: 'prophy', finding_text: 'Oral Prophylaxis', default_fee: 1000, tooth_number_hint: '' },
            ];

            render(
                <TreatmentLedger
                    context="dcc"
                    visitId={1001}
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    patientReference="DENTRA-MNL-0042"
                    initialRows={initialRows}
                    initialProcedureTemplates={templates}
                    currentDoctor={mockDoctor}
                />
            );

            // DCC header and container
            expect(screen.getByTestId('heading-digital-index-card')).toBeDefined();
            expect(document.getElementById('cwTreatmentLedgerContainer')).not.toBeNull();

            // Quick add procedures are visible in DCC
            expect(screen.getByText('QUICK ADD:')).toBeDefined();
            expect(screen.getByText('Oral Prophylaxis')).toBeDefined();
            expect(screen.getByText('Consultation')).toBeDefined();

            // Table headers and TDY checkbox column
            expect(screen.getByTestId('col-header-tdy')).toBeDefined();
            expect(screen.getByTestId('row-tdy-0')).toBeDefined();

            // Procedure Catalog button
            expect(screen.getByText('Procedure Catalog')).toBeDefined();
        });

        it('defaults to DCC mode when context prop is omitted for backward compatibility', () => {
            render(
                <TreatmentLedger
                    visitId={1002}
                    patientName="Maria Santos"
                    initialRows={[]}
                    initialProcedureTemplates={[{ id: 1, keyword: 'consult', finding_text: 'Consultation', default_fee: 500 }]}
                    currentDoctor={mockDoctor}
                />
            );

            // Confirms cwTreatmentLedgerContainer is rendered by default
            expect(document.getElementById('cwTreatmentLedgerContainer')).not.toBeNull();
            expect(screen.getByText('QUICK ADD:')).toBeDefined();
        });

        it('renders mobile accordion card with automated dentist display (no input), tdy toggle, paid input, and live calculations', () => {
            const initialRows: TreatmentLedgerRow[] = [
                {
                    id: 501,
                    ledger_date: '2026-11-22',
                    tdy: true,
                    tooth_number: '16',
                    finding: 'Composite Restoration',
                    fee: 2500,
                    discount_amount: 500,
                    paid_amount: 1000,
                    doctor_id: 1,
                    doctor_name: 'Dr. Victoria Dominguez',
                    status: 'pending',
                },
            ];

            render(
                <TreatmentLedger
                    visitId={18}
                    patientName="Carlos Reyes"
                    initialRows={initialRows}
                    currentDoctor={mockDoctor}
                />
            );

            // Verify mobile card header contains Tooth, Status on line 1; Date & Doctor on line 2 (no Tdy badge)
            const mobileToggle = screen.getByTestId('ledger-mobile-toggle-0');
            expect(mobileToggle).toBeInTheDocument();
            expect(mobileToggle).not.toHaveTextContent('Tdy');
            expect(mobileToggle).toHaveTextContent('T#16');
            expect(mobileToggle).toHaveTextContent('Doctor: Dr. Victoria Dominguez');
            expect(mobileToggle).toHaveTextContent('Net: ₱2,000.00');
            expect(mobileToggle).toHaveTextContent('Paid: ₱1,000.00');
            expect(mobileToggle).toHaveTextContent('Bal: ₱1,000.00');

            // Expand mobile card
            fireEvent.click(mobileToggle);
            expect(screen.getByTestId('btn-mobile-edit-row-0')).toBeInTheDocument();

            // Click Edit
            fireEvent.click(screen.getByTestId('btn-mobile-edit-row-0'));

            // Verify NO dentist name <input> or redundant Attending Dentist box exists in mobile card (dentist is shown in card header & visit header)
            expect(screen.queryByPlaceholderText('Dr. Name')).toBeNull();
            expect(screen.queryByText('Attending Dentist')).toBeNull();
            expect(screen.getAllByText(/Victoria Dominguez/).length).toBeGreaterThan(0);

            // Verify Tdy checkbox is removed in mobile edit mode (date defaults to today)
            expect(screen.queryByTestId('mobile-row-tdy-0')).toBeNull();

            // Verify live calculation numbers (Gross: ₱2,500.00, Net Total: ₱2,000.00, Balance: ₱1,000.00)
            expect(screen.getAllByText('₱2,000.00').length).toBeGreaterThan(0);
        });
    });

    describe('TreatmentLedger in Patient Record Context (context="patient_record")', () => {
        const mockDoctor = { id: 10, name: 'Dr. Jane Doe' };
        const mockRows: TreatmentLedgerRow[] = [
            {
                id: 101,
                visit_id: 501,
                ledger_date: '2026-11-10',
                tooth_number: '21',
                finding: 'Root Canal Treatment',
                remarks: 'Completed first session',
                fee: 6000,
                discount_amount: 500,
                paid_amount: 3000,
                status: 'partial',
                doctor_name: 'Dr. Jane Doe',
            },
            {
                id: 102,
                visit_id: 501,
                ledger_date: '2026-11-10',
                tooth_number: '21',
                finding: 'Periapical X-Ray',
                remarks: 'Diagnostic pre-op',
                fee: 500,
                discount_amount: 0,
                paid_amount: 500,
                status: 'completed',
                doctor_name: 'Dr. Jane Doe',
            },
            {
                id: 103,
                visit_id: 502,
                ledger_date: '2026-11-15',
                tooth_number: null,
                finding: 'Oral Prophylaxis',
                remarks: 'Light scaling',
                fee: 1000,
                discount_amount: 100,
                paid_amount: 900,
                status: 'completed',
                doctor_name: 'Dr. Jane Doe',
            },
        ];

        const mockEditLogs: LedgerEditLogItem[] = [
            {
                id: 1,
                visit_id: 501,
                ledger_id: 101,
                occurred_at: '2026-11-10 14:30',
                action: 'UPDATE',
                field_changed: 'paid_amount',
                change_summary: 'Changed paid amount from 0 to 3000',
                edit_reason: 'Deposit received',
                recorded_by: 'Staff Cashier',
            },
        ];

        it('renders full-width Digital Index Card with lifetime financial metrics and encounter groupings', () => {
            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    patientReference="DENTRA-MNL-0042"
                    initialRows={mockRows}
                    initialEditLogs={mockEditLogs}
                    currentDoctor={mockDoctor}
                />
            );

            // Container test ID
            expect(screen.getByTestId('patient-record-treatment-ledger')).toBeDefined();

            // Lifetime financial metrics
            expect(screen.getByTestId('metric-gross-fee')).toBeDefined();
            expect(screen.getByTestId('metric-net-billed')).toBeDefined();
            expect(screen.getByTestId('metric-paid-amount')).toBeDefined();
            expect(screen.getByTestId('metric-balance-due')).toBeDefined();

            // Visit groupings when toggled to Group by Visit
            fireEvent.click(screen.getByTestId('btn-grouping-visit'));
            expect(screen.getByText('Encounter #501')).toBeDefined();
            expect(screen.getByText('Encounter #502')).toBeDefined();

            // Procedures are displayed in on-screen table
            const screenTable = screen.getByTestId('record-screen-table-container');
            expect(within(screenTable).getByText('Root Canal Treatment')).toBeDefined();
            expect(within(screenTable).getByText('Oral Prophylaxis')).toBeDefined();
        });

        it('allows toggling between Group by Visit and Chronological flat view', () => {
            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={mockRows}
                    currentDoctor={mockDoctor}
                />
            );

            // Switch to flat chronological view
            const flatBtn = screen.getByTestId('btn-grouping-flat');
            fireEvent.click(flatBtn);

            // Verify there is NO Encounter column in flat chronological table (Section 5 & 15 contract)
            expect(screen.queryByRole('columnheader', { name: /encounter/i })).toBeNull();

            // Switch back to Group by Visit
            const visitBtn = screen.getByTestId('btn-grouping-visit');
            fireEvent.click(visitBtn);
            expect(screen.getByText('Encounter #501')).toBeDefined();
        });

        it('filters rows dynamically using the search bar and status pills', () => {
            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={mockRows}
                    currentDoctor={mockDoctor}
                />
            );

            const screenTable = screen.getByTestId('record-screen-table-container');
            const searchInput = screen.getByTestId('input-ledger-search');
            fireEvent.change(searchInput, { target: { value: 'Prophylaxis' } });

            // Only Oral Prophylaxis should be visible in on-screen table
            expect(within(screenTable).getByText('Oral Prophylaxis')).toBeDefined();
            expect(within(screenTable).queryByText('Root Canal Treatment')).toBeNull();

            // Clear search
            fireEvent.change(searchInput, { target: { value: '' } });

            // Filter by PARTIAL status pill
            const filterContainer = screen.getByTestId('patient-record-treatment-ledger');
            const partialPill = within(filterContainer).getByRole('button', { name: 'PARTIAL' });
            fireEvent.click(partialPill);

            expect(within(screenTable).getByText('Root Canal Treatment')).toBeDefined();
            expect(within(screenTable).queryByText('Oral Prophylaxis')).toBeNull();
        });

        it('opens procedure payment modal when clicking Pay on an unpaid row and displays receipt on payment', async () => {
            const mockReceipt = {
                receipt_number: 'PAY-20261202-0009',
                receipt_date: '2026-12-02 18:30:00',
                patient_name: 'Juan Dela Cruz',
                doctor_name: 'Dr. Jane Doe',
                total_billed: 5500,
                total_paid: 2500,
                total_collected: 2500,
                balance_due: 0,
                payment_status: 'PAID IN FULL',
                service_allocations: [
                    {
                        tooth_number: '16',
                        procedure_name: 'Root Canal Treatment',
                        net_fee: 5500,
                        paid_amount: 2500,
                        remaining_balance: 0,
                    },
                ],
                items: [],
            };
            const mockOnRecordPayment = vi.fn().mockResolvedValue({ success: true, receipt: mockReceipt });

            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={mockRows}
                    currentDoctor={mockDoctor}
                    onRecordRowPayment={mockOnRecordPayment}
                />
            );

            // Row 101 has balance of 2500 (6000 - 500 discount - 3000 paid)
            const payBtn = screen.getByTestId('ledger-row-payment-btn');
            expect(payBtn).toBeDefined();

            fireEvent.click(payBtn);

            // Payment modal opens
            expect(screen.getByTestId('modal-ledger-row-payment')).toBeDefined();
            expect(screen.getByText('Record Procedure Payment')).toBeDefined();

            // Submit payment
            const confirmBtn = screen.getByText('Confirm Payment');
            fireEvent.click(confirmBtn);

            await waitFor(() => {
                expect(mockOnRecordPayment).toHaveBeenCalled();
            });

            await waitFor(() => {
                expect(document.getElementById('cwReceiptModal')).not.toBeNull();
                expect(screen.getByText('PAY-20261202-0009')).toBeDefined();
            });
        });

        it('allows recording payment on row with outstanding balance in DCC workspace context', async () => {
            const mockOnRecordPayment = vi.fn().mockResolvedValue({ success: true });

            render(
                <TreatmentLedger
                    context="dcc"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={mockRows}
                    currentDoctor={mockDoctor}
                    onRecordRowPayment={mockOnRecordPayment}
                />
            );

            // Row 101 has balance of 2500 in DCC context
            const payBtn = screen.getByTestId('ledger-row-payment-btn');
            expect(payBtn).toBeDefined();

            fireEvent.click(payBtn);
            expect(screen.getByTestId('modal-ledger-row-payment')).toBeDefined();
            expect(screen.getByText('Record Procedure Payment')).toBeDefined();
        });

        it('opens row-specific audit history modal when clicking the audit button', () => {
            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={mockRows}
                    initialEditLogs={mockEditLogs}
                    currentDoctor={mockDoctor}
                />
            );

            const rowAuditBtn = screen.getByTestId('btn-row-audit-log');
            fireEvent.click(rowAuditBtn);

            expect(screen.getByTestId('modal-row-audit-diff')).toBeDefined();
            expect(screen.getByText('Changed paid amount from 0 to 3000')).toBeDefined();
        });
    });

    describe('PatientPackageTab Decoupling & Parity Tests', () => {
        const mockActivePackage: ActivePackageData = {
            id: 201,
            patient_id: 42,
            package_id: 1,
            contract_amount: 45000,
            discount_percent: 10,
            discount_amount: 4500,
            total_payable: 40500,
            amount_paid: 10000,
            remaining_balance: 30500,
            status: 'ACTIVE',
            enrolled_at: '2026-01-15T08:00:00Z',
            package: {
                id: 1,
                package_name: 'Orthodontic Ceramic Braces',
                payment_type: 'Installment',
            },
            payments: [
                {
                    id: 301,
                    patient_package_id: 201,
                    amount_paid: 10000,
                    payment_date: '2026-01-15',
                    remarks: 'Downpayment',
                    previous_balance: 40500,
                    new_balance: 30500,
                    payment_method: 'cash',
                    status: 'completed',
                },
            ],
        };

        it('renders with initial active package without requiring a visitId', () => {
            render(
                <PatientPackageTab
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialActivePackage={mockActivePackage}
                    initialAvailablePackages={[]}
                />
            );

            expect(screen.getByText('Orthodontic Ceramic Braces')).toBeDefined();
            expect(screen.getAllByText('Downpayment').length).toBeGreaterThanOrEqual(1);
            expect(screen.getByTestId('btn-enter-package-payment')).toBeDefined();
        });

        it('opens payment modal and allows recording installment payment', async () => {
            global.fetch = vi.fn().mockResolvedValue({
                ok: true,
                json: async () => ({
                    success: true,
                    message: 'Payment recorded',
                    active_package: {
                        ...mockActivePackage,
                        amount_paid: 15000,
                        remaining_balance: 25500,
                    },
                }),
            });

            const onPaymentRecorded = vi.fn();

            render(
                <PatientPackageTab
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialActivePackage={mockActivePackage}
                    initialAvailablePackages={[]}
                    onPaymentRecorded={onPaymentRecorded}
                />
            );

            const recordPayBtn = screen.getByTestId('btn-enter-package-payment');
            fireEvent.click(recordPayBtn);

            expect(screen.getByTestId('modal-package-payment')).toBeDefined();

            const amountInput = screen.getByTestId('input-package-pay-amount');
            fireEvent.change(amountInput, { target: { value: '5000' } });

            const confirmBtn = screen.getByTestId('btn-confirm-package-payment');
            fireEvent.click(confirmBtn);

            await waitFor(() => {
                expect(global.fetch).toHaveBeenCalledWith(
                    expect.stringContaining('/app/patients/packages/201/payments'),
                    expect.any(Object)
                );
            });
        });
    });
});
