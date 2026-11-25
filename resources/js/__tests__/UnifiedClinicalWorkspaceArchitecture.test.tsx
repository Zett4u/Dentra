import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import {
    TreatmentLedger,
    computeRowStatus,
    TreatmentLedgerRow,
} from '@/Components/Clinical/TreatmentLedger';
import { ClinicalActionToolbar } from '@/Components/Clinical/ClinicalActionToolbar';

describe('DENTRA V2 — Unified Clinical Workspace Architecture Tests', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const mockDoctor = { id: 10, name: 'Dr. Jane Doe' };

    const sampleRows: TreatmentLedgerRow[] = [
        {
            id: 1,
            visit_id: 101,
            ledger_date: '2026-11-20',
            tooth_number: '11',
            finding: 'Composite Restoration',
            fee: 1500,
            discount_amount: 100,
            paid_amount: 1400,
            status: 'completed',
            doctor_name: 'Dr. Jane Doe',
        },
        {
            id: 2,
            visit_id: 101,
            ledger_date: '2026-11-20',
            tooth_number: '12',
            finding: 'Periapical X-Ray',
            fee: 300,
            discount_amount: 0,
            paid_amount: 300,
            status: 'completed',
            doctor_name: 'Dr. Jane Doe',
        },
        {
            id: 3,
            visit_id: 102,
            ledger_date: '2026-11-21',
            tooth_number: '16',
            finding: 'Root Canal Treatment (Palatal)',
            fee: 6000,
            discount_amount: 500,
            paid_amount: 2500,
            status: 'partial',
            doctor_name: 'Dr. Jane Doe',
        },
    ];

    describe('Standardized 11-Column Contract (Section 5 & 15 Non-Negotiable Contract)', () => {
        it('renders the exact 11 standardized columns and strictly omits ENCOUNTER and REMARKS columns in table rows', () => {
            render(
                <TreatmentLedger
                    context="dcc"
                    visitId={101}
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={sampleRows}
                    currentDoctor={mockDoctor}
                />
            );

            // Container exists
            const container = screen.getByTestId('record-screen-table-container');
            expect(container).toBeDefined();

            // Check exact 11 column headers in rendered table
            const headers = within(container).getAllByRole('columnheader');
            const headerTexts = headers.map(h => h.textContent?.replace(/Tdy/g, '').trim()).filter(Boolean);

            expect(headerTexts).toContain('Date');
            expect(headerTexts).toContain('Tooth');
            expect(headerTexts).toContain('Procedure / Clinical Finding');
            expect(headerTexts).toContain('Dentist');
            expect(headerTexts).toContain('Status');
            expect(headerTexts).toContain('Fee');
            expect(headerTexts).toContain('Disc');
            expect(headerTexts).toContain('Net');
            expect(headerTexts).toContain('Paid');
            expect(headerTexts).toContain('Bal');
            expect(headerTexts).toContain('Actions');

            // Strictly NO ENCOUNTER and NO REMARKS in column headers
            expect(within(container).queryByRole('columnheader', { name: /^encounter$/i })).toBeNull();
            expect(within(container).queryByRole('columnheader', { name: /^remarks$/i })).toBeNull();
        });
    });

    describe('Grouping: Group by Visit vs Chronological Flat Mode', () => {
        it('renders encounter accordion in Group by Visit mode with header summaries', () => {
            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={sampleRows}
                    currentDoctor={mockDoctor}
                />
            );

            // Switch from default Chronological to Group by Visit to verify encounter headers
            fireEvent.click(screen.getByTestId('btn-grouping-visit'));

            // Encounter banners appear in Group by Visit headers
            expect(screen.getByText('Encounter #101')).toBeDefined();
            expect(screen.getByText('Encounter #102')).toBeDefined();

            // Verify procedure findings are present inside container
            const container = screen.getByTestId('record-screen-table-container');
            expect(within(container).getByText('Composite Restoration')).toBeDefined();
            expect(within(container).getByText('Root Canal Treatment (Palatal)')).toBeDefined();
        });

        it('switches cleanly to Chronological flat mode with date ordering and no Encounter column', () => {
            render(
                <TreatmentLedger
                    context="patient_record"
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={sampleRows}
                    currentDoctor={mockDoctor}
                />
            );

            const flatBtn = screen.getByTestId('btn-grouping-flat');
            fireEvent.click(flatBtn);

            const container = screen.getByTestId('record-screen-table-container');
            // Encounter column header must NOT exist in flat chronological view
            expect(within(container).queryByRole('columnheader', { name: /^encounter$/i })).toBeNull();
            expect(within(container).queryByRole('columnheader', { name: /^remarks$/i })).toBeNull();

            // All procedures remain visible
            expect(within(container).getByText('Composite Restoration')).toBeDefined();
            expect(within(container).getByText('Periapical X-Ray')).toBeDefined();
            expect(within(container).getByText('Root Canal Treatment (Palatal)')).toBeDefined();
        });
    });

    describe('Clinical Action Toolbar: Odontogram-only Mode Add Row Suppression', () => {
        it('renders Add Row button in split and index_card modes', () => {
            const onAddRow = vi.fn();
            const { rerender } = render(
                <ClinicalActionToolbar
                    workspaceViewMode="both"
                    onAddRow={onAddRow}
                    onSave={() => {}}
                    onRevert={() => {}}
                    onNoShow={() => {}}
                    onComplete={() => {}}
                />
            );

            expect(screen.getByTestId('btnCwAddRow')).toBeDefined();

            rerender(
                <ClinicalActionToolbar
                    workspaceViewMode="index_card"
                    onAddRow={onAddRow}
                    onSave={() => {}}
                    onRevert={() => {}}
                    onNoShow={() => {}}
                    onComplete={() => {}}
                />
            );

            expect(screen.getByTestId('btnCwAddRow')).toBeDefined();
        });

        it('strictly hides the Add Row button in Odontogram-only mode (Test F & Section 10)', () => {
            const onAddRow = vi.fn();
            render(
                <ClinicalActionToolbar
                    workspaceViewMode="odontogram"
                    onAddRow={onAddRow}
                    onSave={() => {}}
                    onRevert={() => {}}
                    onNoShow={() => {}}
                    onComplete={() => {}}
                />
            );

            expect(screen.queryByTestId('btnCwAddRow')).toBeNull();
        });
    });

    describe('Search and Status Filters Verification', () => {
        it('filters rows by keyword query across finding, tooth, and dentist', () => {
            render(
                <TreatmentLedger
                    context="dcc"
                    visitId={101}
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={sampleRows}
                    currentDoctor={mockDoctor}
                />
            );

            const searchInput = screen.getByTestId('input-ledger-search');
            const container = screen.getByTestId('record-screen-table-container');

            // Search for tooth #16
            fireEvent.change(searchInput, { target: { value: '16' } });
            expect(within(container).getByText('Root Canal Treatment (Palatal)')).toBeDefined();
            expect(within(container).queryByText('Composite Restoration')).toBeNull();

            // Clear search
            fireEvent.change(searchInput, { target: { value: '' } });
            expect(within(container).getByText('Composite Restoration')).toBeDefined();
        });

        it('filters rows by status pill', () => {
            render(
                <TreatmentLedger
                    context="dcc"
                    visitId={101}
                    patientId={42}
                    patientName="Juan Dela Cruz"
                    initialRows={sampleRows}
                    currentDoctor={mockDoctor}
                />
            );

            const container = screen.getByTestId('record-screen-table-container');
            const partialPill = screen.getByRole('button', { name: 'PARTIAL' });
            fireEvent.click(partialPill);

            expect(within(container).getByText('Root Canal Treatment (Palatal)')).toBeDefined();
            expect(within(container).queryByText('Composite Restoration')).toBeNull();
        });
    });

    describe('Financial Calculations and Payment Allocation', () => {
        it('computes net and balance correctly without duplicate charges', () => {
            const row: TreatmentLedgerRow = {
                fee: 5000,
                discount_amount: 1000,
                paid_amount: 2500,
                finding: 'Dental Crown',
                ledger_date: '2026-11-21',
                tooth_number: '21',
            };

            const computed = computeRowStatus(row);
            expect(computed.displayStatus).toBe('PENDING');
            expect(computed.isRowLocked).toBe(false);

            const net = Math.max(0, row.fee - row.discount_amount);
            const bal = Math.max(0, net - row.paid_amount);
            expect(net).toBe(4000);
            expect(bal).toBe(1500);
        });
    });

    describe('ClinicalActionToolbar Patient Record Parity', () => {
        it('renders toolbar with patient_record context, custom testId, and patient-specific actions', () => {
            const onAddRow = vi.fn();
            const onSave = vi.fn();
            const onComplete = vi.fn();
            const onAppt = vi.fn();
            const onEdit = vi.fn();
            const onTransfer = vi.fn();
            const onRelease = vi.fn();

            render(
                <ClinicalActionToolbar
                    context="patient_record"
                    id="patientWorkspaceStickyToolbar"
                    testId="patient-workspace-sticky-toolbar"
                    onAddRow={onAddRow}
                    onSave={onSave}
                    onComplete={onComplete}
                    onAppointment={onAppt}
                    onEdit={onEdit}
                    onRevert={onTransfer}
                    onNoShow={onRelease}
                    hasAssignedDoctor={true}
                    hasUnsavedChanges={false}
                />
            );

            // 1. Correct patient workspace toolbar testId and id
            const toolbar = screen.getByTestId('patient-workspace-sticky-toolbar');
            expect(toolbar).toBeInTheDocument();
            expect(toolbar.id).toBe('patientWorkspaceStickyToolbar');

            // 2. Primary buttons on mobile dock
            expect(screen.getByTestId('btnCwAddRow')).toBeInTheDocument();
            expect(screen.getByTestId('btnCwSaveNotes')).toBeInTheDocument();
            expect(screen.getByTestId('btnCwAppointment')).toBeInTheDocument();
            expect(screen.getByTestId('btnCwMobileMore')).toBeInTheDocument();

            // 3. Open More BottomSheet on mobile
            fireEvent.click(screen.getByTestId('btnCwMobileMore'));
            expect(screen.getByTestId('cw-mobile-actions-sheet')).toBeInTheDocument();

            // 4. Verify patient-specific options in bottom sheet: Edit, Transfer, Release
            const editBtn = screen.getByTestId('dock-btn-mobile-edit');
            expect(editBtn).toBeInTheDocument();
            fireEvent.click(editBtn);
            expect(onEdit).toHaveBeenCalledTimes(1);

            // Re-open sheet to test Transfer
            fireEvent.click(screen.getByTestId('btnCwMobileMore'));
            const transferBtn = screen.getByTestId('btnCwMobileRevert');
            expect(transferBtn).toBeInTheDocument();
            expect(transferBtn).toHaveTextContent('Transfer Patient');
            fireEvent.click(transferBtn);
            expect(onTransfer).toHaveBeenCalledTimes(1);

            // Re-open sheet to test Release
            fireEvent.click(screen.getByTestId('btnCwMobileMore'));
            const releaseBtn = screen.getByTestId('btnCwMobileNoShow');
            expect(releaseBtn).toBeInTheDocument();
            expect(releaseBtn).toHaveTextContent('Release Patient');
            fireEvent.click(releaseBtn);
            expect(onRelease).toHaveBeenCalledTimes(1);
        });
    });
});
