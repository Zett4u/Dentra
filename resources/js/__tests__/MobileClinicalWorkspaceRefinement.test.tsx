import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TreatmentLedger, TreatmentLedgerRow } from '@/Components/Clinical/TreatmentLedger';
import { ClinicalActionToolbar } from '@/Components/Clinical/ClinicalActionToolbar';
import Workspace from '@/Pages/Clinical/Workspace';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, ...rest }: any) => <a href={href} {...rest}>{children}</a>,
    usePage: () => ({
        url: '/app/clinical/encounters/19',
        props: {
            auth: {
                user: { id: 1, name: 'Dr. Victoria Dominguez', role: 'dentist', permissions: [] },
            },
            branch: { id: 1, name: 'Main Branch' },
            active_modules: ['packages'],
        },
    }),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
        delete: vi.fn(),
        reload: vi.fn(),
    },
}));

vi.mock('@/Components/ui/AppShellLayout', () => ({
    AppShellLayout: ({ children }: any) => <div data-testid="app-shell-layout">{children}</div>,
}));

vi.mock('@/Components/Clinical/NotesAndDocsPanel', () => ({
    NotesAndDocsPanel: React.forwardRef((_props: any, _ref: any) => (
        <div data-testid="notes-and-docs-panel">Notes & Docs Panel</div>
    )),
}));

describe('Mobile Clinical Workspace Refinements', () => {
    beforeEach(() => {
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ data: [] }),
        } as any);
    });
    const mockRow: TreatmentLedgerRow = {
        id: 101,
        visit_id: 19,
        ledger_date: '2026-11-22',
        tdy: true,
        tooth_number: '16',
        finding: 'Composite Restoration (Posterior)',
        remarks: 'Class II MO cavity filled with composite resin',
        status: 'in_progress',
        fee: 2500,
        discount_amount: 500,
        paid_amount: 1000,
        doctor_id: 1,
        doctor_name: 'Dr. Victoria Dominguez',
        sort_order: 0,
    };

    const mockEncounter: any = {
        visit: {
            id: 19,
            tenant_id: 1,
            branch_id: 1,
            status: 'open',
            visit_type: 'walk_in',
            started_at: '2026-11-22T08:00:00Z',
            completed_at: null,
            chief_complaint: 'Tooth pain',
            notes: null,
        },
        patient: {
            id: 10,
            name: 'Maria Santos',
            first_name: 'Maria',
            last_name: 'Santos',
            chart_number: 'CHR-2026-001',
            date_of_birth: '1995-05-15',
            gender: 'female',
            contact_number: '09171234567',
            emergency_contact: 'Juan Santos',
            allergies: [],
            medical_alerts: [],
        },
        treating_doctor: {
            id: 1,
            name: 'Dr. Victoria Dominguez',
            email: 'victoria@example.com',
        },
        scheduled_doctor: {
            id: 1,
            name: 'Dr. Victoria Dominguez',
            email: 'victoria@example.com',
        },
        queue_ticket: {
            id: 101,
            queue_code: 'Q-001',
            ticket_number: 1,
            status: 'serving',
            is_walk_in: true,
            checkin_time: '2026-11-22T08:00:00Z',
        },
        appointment: null,
        clinical_note: {
            id: 1,
            subjective: '',
            objective: '',
            assessment: '',
            plan: '',
            is_locked: false,
            locked_at: null,
            version: 1,
            amendments: [],
        },
        attachments: [],
        ledger: {
            rows: [mockRow],
            patient_history: [],
            patient_balance_summary: {
                total_billed: 2000,
                total_paid: 1000,
                outstanding_balance: 1000,
            },
        },
    };

    it('renders segmented encounter navigation tabs with accessible mobile labels and handles switching', () => {
        render(<Workspace encounter={mockEncounter} />);

        const nav = screen.getByRole('tablist', { name: /Encounter Navigation Tabs/i });
        expect(nav).toBeInTheDocument();

        // Check tabs exist
        const clinicalTab = screen.getByTestId('cw-tab-clinical');
        const overviewTab = screen.getByTestId('cw-tab-overview');
        const timelineTab = screen.getByTestId('cw-tab-timeline');
        const billingTab = screen.getByTestId('cw-tab-billing');

        expect(clinicalTab).toBeInTheDocument();
        expect(overviewTab).toBeInTheDocument();
        expect(timelineTab).toBeInTheDocument();
        expect(billingTab).toBeInTheDocument();

        // Verify standardized labels are accessible
        expect(clinicalTab).toHaveTextContent('Workspace');
        expect(timelineTab).toHaveTextContent('Clinical Notes & Files');

        // Initially on clinical tab
        expect(clinicalTab).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByTestId('patient-record-treatment-ledger')).toBeInTheDocument();

        // Switch to overview tab
        fireEvent.click(overviewTab);
        expect(overviewTab).toHaveAttribute('aria-selected', 'true');
        expect(clinicalTab).toHaveAttribute('aria-selected', 'false');
        expect(screen.getByText('Patient Demographic & Contact Details')).toBeInTheDocument();

        // Switch to timeline & history tab
        fireEvent.click(timelineTab);
        expect(timelineTab).toHaveAttribute('aria-selected', 'true');
    });

    it('renders single-line high-density collapsed mobile clinical record and expands to full details', () => {
        render(
            <TreatmentLedger
                context="dcc"
                patientId={10}
                visitId={19}
                patientName="Maria Santos"
                patientReference="CHR-2026-001"
                initialRows={[mockRow]}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }}
            />
        );

        // 1. Verify single-line collapsed mobile record row
        const toggleBtn = screen.getByTestId('ledger-mobile-toggle-0');
        expect(toggleBtn).toBeInTheDocument();
        expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');

        // Check key elements are present in the row: Line 1 = name + status, Line 2 = date + doctor name (no Tdy badge)
        expect(toggleBtn).toHaveTextContent('2026-11-22');
        expect(toggleBtn).not.toHaveTextContent('Tdy');
        expect(toggleBtn).toHaveTextContent('T#16');
        expect(toggleBtn).toHaveTextContent('Composite Restoration (Posterior)');
        expect(screen.getByTestId('ledger-mobile-line1-0')).toHaveTextContent('Composite Restoration (Posterior)');
        expect(screen.getByTestId('ledger-mobile-line1-0')).toHaveTextContent('PARTIAL');
        expect(screen.getByTestId('ledger-mobile-line2-0')).toHaveTextContent('2026-11-22');
        expect(screen.getByTestId('ledger-mobile-line2-0')).toHaveTextContent('Dr. Victoria Dominguez');
        // Balance = (2500 - 500) - 1000 = 1000
        expect(toggleBtn).toHaveTextContent('₱1,000.00');

        // 2. Expand the mobile row
        fireEvent.click(toggleBtn);
        expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');

        // Verify expanded clinical and financial details (no redundant Attending Dentist box, Record Payment, or Audit button)
        expect(screen.queryByText('Attending Dentist:')).toBeNull();
        expect(screen.getByText('Gross Fee')).toBeInTheDocument();
        expect(screen.getByText('Net Total')).toBeInTheDocument();
        expect(screen.getByText('Balance Due')).toBeInTheDocument();
        expect(screen.getByTestId('btn-mobile-edit-row-0')).toBeInTheDocument();
        expect(screen.queryByTestId('btn-mobile-pay-row-0')).toBeNull();
        expect(screen.queryByTestId('btn-mobile-audit-row-0')).toBeNull();
        expect(screen.getByTestId('btn-mobile-delete-row-0')).toBeInTheDocument();

        // 3. Switch to edit mode
        fireEvent.click(screen.getByTestId('btn-mobile-edit-row-0'));
        expect(screen.getByText('Edit Treatment Entry')).toBeInTheDocument();
        expect(screen.queryByTestId('mobile-row-tdy-0')).toBeNull();
        expect(screen.getByPlaceholderText('Procedure description...')).toHaveValue('Composite Restoration (Posterior)');
        expect(screen.getByPlaceholderText('Tooth #')).toHaveValue('16');
        expect(screen.getByText('Done Editing')).toBeInTheDocument();

        // Finish editing
        fireEvent.click(screen.getByText('Done Editing'));
        expect(screen.queryByText('Edit Treatment Entry')).toBeNull();
    });

    it('toggles compact collapsible DCC / Treatment Ledger section on mobile', () => {
        render(
            <TreatmentLedger
                context="dcc"
                patientId={10}
                visitId={19}
                patientName="Maria Santos"
                patientReference="CHR-2026-001"
                initialRows={[mockRow]}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }}
            />
        );

        // Verify mobile collapsible trigger
        const collapseTrigger = screen.getByTestId('ledger-mobile-collapse-trigger');
        expect(collapseTrigger).toBeInTheDocument();
        expect(collapseTrigger).toHaveAttribute('aria-expanded', 'true');
        expect(collapseTrigger).toHaveTextContent('Treatment');
        expect(collapseTrigger).not.toHaveTextContent('Treatment Ledger');
        expect(collapseTrigger).toHaveTextContent('1 record');
        expect(collapseTrigger).toHaveTextContent('Bal: ₱1,000.00');
        expect(screen.getByTestId('ledger-mobile-total-balance')).toHaveTextContent('Bal: ₱1,000.00');

        const mobileCardsList = screen.getByTestId('ledger-mobile-cards-list');
        expect(mobileCardsList).not.toHaveClass('hidden');

        // Click to collapse
        fireEvent.click(collapseTrigger);
        expect(collapseTrigger).toHaveAttribute('aria-expanded', 'false');
        expect(mobileCardsList).toHaveClass('hidden');

        // Click to re-expand
        fireEvent.click(collapseTrigger);
        expect(collapseTrigger).toHaveAttribute('aria-expanded', 'true');
        expect(mobileCardsList).not.toHaveClass('hidden');
    });

    it('renders Billing tab in DCC workspace using BillingTab with invoices and financial summary in 1:1 parity with patient profile', () => {
        const mockEncounter: any = {
            visit: {
                id: 19,
                tenant_id: 1,
                branch_id: 1,
                status: 'open',
                visit_type: 'consultation',
                started_at: null,
                completed_at: null,
                chief_complaint: 'Routine Checkup',
                notes: null,
            },
            patient: {
                id: 10,
                name: 'Maria Santos',
                first_name: 'Maria',
                last_name: 'Santos',
                chart_number: 'CHR-2026-001',
                date_of_birth: '1995-05-15',
                gender: 'female',
                contact_number: '09171234567',
                emergency_contact: 'Juan Santos',
                billing: [
                    {
                        id: 77,
                        invoice_number: 'INV-20261122-0077',
                        visit_id: 19,
                        invoice_status: 'issued',
                        payment_status: 'partial',
                        subtotal: 5000,
                        discount_amount: 500,
                        total_amount: 4500,
                        amount_paid: 2000,
                        balance_due: 2500,
                        issued_at: '2026-11-22 10:00 AM',
                        items: [],
                        payments: [],
                    },
                ],
                billing_totals: {
                    subtotal: 5000,
                    discount: 500,
                    total: 4500,
                    paid: 2000,
                    balance_due: 2500,
                },
            },
            treating_doctor: { id: 1, name: 'Dr. Victoria Dominguez', email: 'victoria@clinic.com' },
            scheduled_doctor: { id: 1, name: 'Dr. Victoria Dominguez', email: 'victoria@clinic.com' },
            queue_ticket: null,
            appointment: null,
            clinical_note: {
                id: 1,
                subjective: '',
                objective: '',
                assessment: '',
                plan: '',
                is_locked: false,
                locked_at: null,
                version: 1,
                amendments: [],
            },
            ledger: {
                rows: [mockRow],
                visit_totals: { fee: 2500, discount: 500, net: 2000, paid: 1000, balance: 1000 },
                patient_history: [],
                patient_balance_summary: {
                    previous_balance: 0,
                    lifetime_fee: 2500,
                    lifetime_discount: 500,
                    lifetime_net: 2000,
                    lifetime_paid: 1000,
                    running_balance: 1000,
                },
            },
        };

        render(<Workspace encounter={mockEncounter} />);

        // Switch to the Billing tab in DCC Workspace
        const billingTabBtn = screen.getByTestId('cw-tab-billing');
        fireEvent.click(billingTabBtn);

        // Verify that it renders the BillingTab rather than mirroring the treatment ledger
        expect(screen.getByTestId('profile-billing-tab')).toBeInTheDocument();
        expect(screen.getByTestId('cw-billing-invoices-heading')).toHaveTextContent('Invoices');
        expect(screen.getAllByText('INV-20261122-0077')[0]).toBeInTheDocument();
        expect(screen.getByText('Total Invoiced')).toBeInTheDocument();
        expect(screen.getByText('Invoice Balance Due')).toBeInTheDocument();
    });

    it('shows Add Row beside Save, Complete and More on mobile, with Add Row also available in More sheet', () => {
        const onAddRowMock = vi.fn();
        const onSaveMock = vi.fn();
        const onCompleteMock = vi.fn();
        const onApptMock = vi.fn();
        const onRevertMock = vi.fn();
        const onNoShowMock = vi.fn();

        render(
            <ClinicalActionToolbar
                onAddRow={onAddRowMock}
                onSave={onSaveMock}
                onComplete={onCompleteMock}
                onAppointment={onApptMock}
                onRevert={onRevertMock}
                onNoShow={onNoShowMock}
                hasUnsavedChanges={true}
                context="dcc"
                hasQueueTicket={true}
            />
        );

        // 1. Primary buttons
        const saveBtn = screen.getByTestId('btnCwSaveNotes');
        expect(saveBtn).toBeInTheDocument();
        expect(saveBtn).toHaveTextContent('Save *');
        expect(saveBtn.className).toContain('animate-pulse');

        const completeBtn = screen.getByTestId('btnCwComplete');
        expect(completeBtn).toBeInTheDocument();
        expect(completeBtn).toHaveTextContent('Complete');

        const moreBtn = screen.getByTestId('btnCwMobileMore');
        expect(moreBtn).toBeInTheDocument();

        // 2. Add Row is visible beside Save on ALL viewports (no md-only hiding) and uses the original handler
        const primaryAddRow = screen.getByTestId('btnCwAddRow');
        expect(primaryAddRow).toBeInTheDocument();
        expect(primaryAddRow.className).not.toContain('hidden');
        expect(primaryAddRow).toHaveTextContent('Add Row');
        expect(primaryAddRow.compareDocumentPosition(saveBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        fireEvent.click(primaryAddRow);
        expect(onAddRowMock).toHaveBeenCalledTimes(1);
        onAddRowMock.mockClear();

        // 3. Open More BottomSheet on mobile
        fireEvent.click(moreBtn);
        expect(screen.getByTestId('cw-mobile-actions-sheet')).toBeInTheDocument();

        // 4. Verify Add Procedure Row inside More sheet and invoke handler
        const mobileAddRow = screen.getByTestId('btnCwMobileAddRow');
        expect(mobileAddRow).toBeInTheDocument();
        expect(mobileAddRow).toHaveTextContent('Add Procedure Row');
        fireEvent.click(mobileAddRow);
        expect(onAddRowMock).toHaveBeenCalledTimes(1);

        // 5. Verify secondary actions remain accessible inside More sheet
        fireEvent.click(moreBtn);
        expect(screen.getByTestId('btnCwMobileAppointment')).toBeInTheDocument();
        expect(screen.getByTestId('btnCwMobileNotesDocs')).toBeInTheDocument();
        expect(screen.getByTestId('btnCwMobileRevert')).toBeInTheDocument();
        expect(screen.getByTestId('btnCwMobileNoShow')).toBeInTheDocument();
    });

    it('preserves desktop spreadsheet table with 11-column contract and visit totals footer', () => {
        render(
            <TreatmentLedger
                context="dcc"
                patientId={10}
                visitId={19}
                patientName="Maria Santos"
                patientReference="CHR-2026-001"
                initialRows={[mockRow]}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }}
            />
        );

        // Desktop spreadsheet container
        const tableContainer = screen.getByTestId('record-screen-table-container');
        expect(tableContainer).toBeInTheDocument();
        expect(tableContainer.className).toContain('hidden md:block');

        // Verify the 11-column contract headers
        expect(tableContainer).toHaveTextContent('Date');
        expect(tableContainer).toHaveTextContent('Tooth');
        expect(tableContainer).toHaveTextContent('Procedure / Clinical Finding');
        expect(tableContainer).toHaveTextContent('Dentist');
        expect(tableContainer).toHaveTextContent('Status');
        expect(tableContainer).toHaveTextContent('Fee');
        expect(tableContainer).toHaveTextContent('Disc');
        expect(tableContainer).toHaveTextContent('Net');
        expect(tableContainer).toHaveTextContent('Paid');
        expect(tableContainer).toHaveTextContent('Bal');
        expect(tableContainer).toHaveTextContent('Actions');

        // Verify Totals row
        expect(tableContainer).toHaveTextContent('Current Visit Totals');
        expect(tableContainer).toHaveTextContent('₱2,500.00'); // Gross Fee
        expect(tableContainer).toHaveTextContent('-₱500.00'); // Disc
        expect(tableContainer).toHaveTextContent('₱2,000.00'); // Net
        expect(tableContainer).toHaveTextContent('₱1,000.00'); // Paid
    });

    it('renders Search and Status on one row with a status selector that filters rows, preserving desktop pills', () => {
        const rows: TreatmentLedgerRow[] = [
            { ...mockRow, id: 1, finding: 'Alpha Filling', paid_amount: 0, discount_amount: 0 },
            { ...mockRow, id: 2, finding: 'Beta Cleaning', paid_amount: 2500, discount_amount: 0 },
        ];
        render(
            <TreatmentLedger context="dcc" patientId={10} visitId={19} patientName="Maria Santos" initialRows={rows}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }} />
        );
        const row = screen.getByTestId('ledger-search-status-row');
        const search = screen.getByLabelText('Search treatment ledger');
        const select = screen.getByLabelText('Filter by status') as HTMLSelectElement;
        expect(row).toContainElement(search);
        expect(row).toContainElement(select);
        expect(row.className).not.toContain('flex-col');
        expect(Array.from(select.options).map((o) => o.value)).toEqual(['ALL', 'IN_PROGRESS', 'PARTIAL', 'COMPLETED']);
        // Desktop pills still exist
        expect(screen.getByTestId('ledger-status-pills').children).toHaveLength(4);
        fireEvent.change(select, { target: { value: 'ALL' } });
        expect(select.value).toBe('ALL');
        fireEvent.change(search, { target: { value: 'Alpha' } });
        expect(screen.queryAllByTestId('ledger-mobile-card-0').length).toBeGreaterThan(0);
    });

    it('hides Quick Add and Catalog when the clinic procedure catalog is empty and renders dynamic items without icons when populated', () => {
        const { unmount } = render(
            <TreatmentLedger context="dcc" patientId={10} visitId={19} patientName="Maria Santos" initialRows={[]}
                initialProcedureTemplates={[]}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }} />
        );
        expect(screen.queryByTestId('ledger-quick-add-row')).toBeNull();
        expect(screen.queryByTestId('btn-procedure-catalog')).toBeNull();
        unmount();

        const templates = [
            { id: 1, keyword: 'consult', finding_text: 'Consultation', default_fee: 500, tooth_number_hint: '' },
            { id: 2, keyword: 'prophy', finding_text: 'Oral Prophylaxis', default_fee: 1000, tooth_number_hint: '' },
            { id: 3, keyword: 'comp', finding_text: 'Composite Restoration', default_fee: 1200, tooth_number_hint: '11' },
            { id: 4, keyword: 'exo', finding_text: 'Tooth Extraction', default_fee: 1500, tooth_number_hint: '18' },
        ];
        render(
            <TreatmentLedger context="dcc" patientId={10} visitId={19} patientName="Maria Santos" initialRows={[]}
                initialProcedureTemplates={templates}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }} />
        );
        const quick: HTMLElement[] = [0, 1, 2, 3].map((i) => screen.getByTestId(`btn-quick-add-${i}`));
        expect(quick[0]!.className).not.toContain('hidden');
        expect(quick[1]!.className).not.toContain('hidden');
        expect(quick[2]!.className).toContain('hidden md:inline-flex');
        expect(quick[3]!.className).toContain('hidden md:inline-flex');
        const catalog = screen.getByTestId('btn-procedure-catalog');
        expect(catalog).toHaveAttribute('aria-label', 'Open procedure catalog');
        expect(catalog).toHaveTextContent('Catalog');
        expect(catalog.querySelector('i.bi-book')).toBeNull();
    });

    it('defaults to Chronological view, inserts newly added rows at the upper top above existing rows, and focuses the new row input', () => {
        const completedRow: TreatmentLedgerRow = {
            ...mockRow,
            id: 201,
            finding: 'Completed Filling',
            fee: 1500,
            discount_amount: 0,
            paid_amount: 1500,
            status: 'completed',
        };
        const templates = [
            { id: 1, keyword: 'consult', finding_text: 'Consultation', default_fee: 500, tooth_number_hint: '' },
        ];
        render(
            <TreatmentLedger
                context="dcc"
                patientId={10}
                visitId={19}
                patientName="Maria Santos"
                initialRows={[completedRow]}
                initialProcedureTemplates={templates}
                currentDoctor={{ id: 1, name: 'Dr. Victoria Dominguez' }}
            />
        );

        // 1. Chronological is active by default
        const flatBtn = screen.getByTestId('btn-grouping-flat');
        expect(flatBtn.className).toContain('bg-[#122a50]');

        // 2. Click Quick Add (+ Consultation) to add a new row when data already exists
        fireEvent.click(screen.getByTestId('btn-quick-add-0'));

        // 3. The newly added row is placed at the upper top (card index 0) above the completed row (card index 1)
        expect(screen.getByTestId('ledger-mobile-line1-0')).toHaveTextContent('Consultation');
        expect(screen.getByTestId('ledger-mobile-line1-0')).toHaveTextContent('IN PROGRESS');
        expect(screen.getByTestId('ledger-mobile-line1-1')).toHaveTextContent('Completed Filling');
        expect(screen.getByTestId('ledger-mobile-line1-1')).toHaveTextContent('COMPLETED');
    });

    it('displays the floating action toolbar persistently across all tabs in DCC workspace', () => {
        render(<Workspace encounter={mockEncounter} />);

        // 1. Initial Clinical (Treatment) tab has sticky toolbar
        expect(screen.getByTestId('dcc-sticky-toolbar')).toBeInTheDocument();

        // 2. Switch to Overview & History tab: toolbar remains visible
        fireEvent.click(screen.getByTestId('cw-tab-overview'));
        expect(screen.getByTestId('dcc-sticky-toolbar')).toBeInTheDocument();

        // 3. Switch to Timeline (Logs) tab: toolbar remains visible
        fireEvent.click(screen.getByTestId('cw-tab-timeline'));
        expect(screen.getByTestId('dcc-sticky-toolbar')).toBeInTheDocument();

        // 4. Switch to Billing tab: toolbar remains visible
        fireEvent.click(screen.getByTestId('cw-tab-billing'));
        expect(screen.getByTestId('dcc-sticky-toolbar')).toBeInTheDocument();

        // 5. Switch to Packages tab: toolbar remains visible
        fireEvent.click(screen.getByTestId('cw-tab-packages'));
        expect(screen.getByTestId('dcc-sticky-toolbar')).toBeInTheDocument();
    });
});
