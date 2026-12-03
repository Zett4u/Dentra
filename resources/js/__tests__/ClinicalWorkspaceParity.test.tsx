import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SoapNotesEditor, ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';
import { VisitAttachments, EncounterAttachment } from '@/Components/Clinical/VisitAttachments';
import { TreatmentLedger } from '@/Components/Clinical/TreatmentLedger';
import { CompleteVisitModal } from '@/Components/Clinical/CompleteVisitModal';
import { VisitReceiptModal } from '@/Components/Clinical/VisitReceiptModal';

vi.mock('@inertiajs/react', () => ({
    router: {
        reload: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        url: '/app/clinical/encounters/101',
        props: {
            auth: { user: { id: 5, role: 'doctor', name: 'Dr. Robert Santos' } },
            branch: { id: 1, name: 'Main Branch', timezone: 'Asia/Manila' },
            effectiveAccess: { role: 'doctor' },
            tenant: { role: 'doctor', name: 'Dominguez Dental' },
        },
    }),
}));

describe('Clinical Workspace S1-09.2 & S1-09.3 Parity Tests', () => {
    const mockInitialNote: ClinicalNoteData = {
        id: 1,
        subjective: 'Initial complaint',
        objective: '',
        assessment: '',
        plan: '',
        is_locked: false,
        locked_at: null,
        version: 1,
        amendments: [],
    };

    it('renders Legacy V1 quick tags in SoapNotesEditor and appends section headings', () => {
        render(<SoapNotesEditor visitId={101} initialNote={mockInitialNote} />);

        // Verify quick tag buttons
        const complaintBtn = screen.getByRole('button', { name: /\+ Complaint/i });
        const findingsBtn = screen.getByRole('button', { name: /\+ Findings/i });
        const assessmentBtn = screen.getByRole('button', { name: /\+ Assessment/i });
        const planBtn = screen.getByRole('button', { name: /\+ Plan/i });

        expect(complaintBtn).toBeDefined();
        expect(findingsBtn).toBeDefined();
        expect(assessmentBtn).toBeDefined();
        expect(planBtn).toBeDefined();

        // Click + Findings
        fireEvent.click(findingsBtn);
        const objectiveTextarea = screen.getByPlaceholderText(/Deep occlusal caries #16/i) as HTMLTextAreaElement;
        expect(objectiveTextarea.value).toContain('Findings: ');
    });

    it('renders VisitAttachments component with 0/5 count and upload form', () => {
        render(
            <VisitAttachments
                visitId={101}
                isLocked={false}
                initialAttachments={[]}
            />
        );

        expect(screen.getByText('Photos & Clinical Attachments')).toBeDefined();
        expect(screen.getByText('0 / 5')).toBeDefined();
        expect(screen.getByText(/No attachments uploaded for this visit/i)).toBeDefined();
        expect(screen.getByRole('button', { name: /Upload Attachment/i })).toBeDefined();
    });

    it('renders existing attachments and opens fullscreen lightbox modal on thumbnail click', () => {
        const mockAttachments: EncounterAttachment[] = [
            {
                id: 1,
                attachment_type: 'xray',
                caption: 'Panoramic X-Ray Pre-Op',
                description: null,
                file_name: 'pano_xray.jpg',
                file_size: 154200,
                mime_type: 'image/jpeg',
                view_url: '/app/clinical/encounters/101/attachments/1',
                uploaded_at: '2026-11-02T10:00:00Z',
                uploader_name: 'Dr. Robert Santos',
            },
        ];

        render(
            <VisitAttachments
                visitId={101}
                isLocked={false}
                initialAttachments={mockAttachments}
            />
        );

        expect(screen.getByText('1 / 5')).toBeDefined();
        expect(screen.getByText('Panoramic X-Ray Pre-Op')).toBeDefined();
        expect(screen.getAllByText('X-Ray').length).toBeGreaterThan(0);

        // Click thumbnail card to open lightbox
        fireEvent.click(screen.getByText('Panoramic X-Ray Pre-Op'));

        // Lightbox modal elements
        expect(screen.getByText('(1 of 1)')).toBeDefined();
        expect(screen.getByRole('button', { name: /Rotate/i })).toBeDefined();
        expect(screen.getByRole('link', { name: /Download/i })).toBeDefined();
    });

    it('renders TreatmentLedger, quick procedure buttons, and calculates row balances and totals', () => {
        const mockDoctor = { id: 5, name: 'Dr. Robert Santos' };

        const templates = [
            { id: 1, keyword: 'prophy', finding_text: 'Oral Prophylaxis', default_fee: 1000, tooth_number_hint: '' },
        ];

        render(
            <TreatmentLedger
                visitId={101}
                patientName="Maria Clara"
                isLocked={false}
                initialRows={[]}
                initialVisitTotals={{ fee: 0, discount: 0, net: 0, paid: 0, balance: 0 }}
                initialProcedureTemplates={templates}
                currentDoctor={mockDoctor}
            />
        );

        expect(screen.getByRole('heading', { level: 2, name: 'Treatment Ledger' })).toBeDefined();

        // Quick add buttons
        const cleanBtn = screen.getByRole('button', { name: /\+ Oral Prophylaxis/i });
        expect(cleanBtn).toBeDefined();

        // Click + Oral Prophylaxis to add row
        fireEvent.click(cleanBtn);

        // Verify row added with fee 1000
        expect(screen.getAllByDisplayValue('Oral Prophylaxis').length).toBeGreaterThan(0);
        expect(screen.getAllByDisplayValue('1000').length).toBeGreaterThan(0);

        // Check footer totals
        expect(screen.getByText('Current Visit Totals')).toBeDefined();
        expect(screen.getAllByText('₱1,000.00').length).toBeGreaterThan(0);
    });

    it('renders CompleteVisitModal with procedure summary and enables scheduling follow-up', () => {
        const mockPatient = { id: 1, name: 'Maria Clara', chart_number: 'CH-1001' };
        const mockDoctor = { id: 5, name: 'Dr. Robert Santos' };
        const mockRows = [
            {
                id: 1,
                tooth_number: '16',
                finding: 'Composite Restoration',
                fee: 1500,
                discount_amount: 0,
                net_fee: 1500,
                paid_amount: 500,
                balance: 1000,
                ledger_date: '2026-11-02',
            },
        ];
        const mockTotals = { fee: 1500, discount: 0, net: 1500, paid: 500, balance: 1000 };

        render(
            <CompleteVisitModal
                isOpen={true}
                onClose={vi.fn()}
                visitId={101}
                patient={mockPatient}
                currentDoctor={mockDoctor}
                ledgerRows={mockRows}
                visitTotals={mockTotals}
                onCompleteSuccess={vi.fn()}
            />
        );

        // Header & Patient
        expect(screen.getByText('Complete Visit & Discharge Patient')).toBeDefined();
        expect(screen.getByText('Maria Clara')).toBeDefined();

        // Treatment Review
        expect(screen.getByText('Composite Restoration')).toBeDefined();
        expect(screen.getByText('T#16')).toBeDefined();
        expect(screen.getByText('Outstanding Balance Notice:')).toBeDefined();

        // Follow-Up Decision Options
        const scheduleRadio = screen.getByText('Schedule Follow-Up');
        expect(scheduleRadio).toBeDefined();

        // Click Schedule Follow-Up -> opens canonical CreateAppointmentModal (no inline separate follow-up time/date form)
        fireEvent.click(scheduleRadio);

        expect(screen.getByTestId('cw-followup-calendar-panel')).toBeDefined();
        expect(screen.getByTestId('appointment-editor-drawer')).toBeDefined();
        expect(screen.getByText('Create Appointment')).toBeDefined();
        expect(screen.getByDisplayValue('Follow-Up Consultation')).toBeDefined();
        expect(document.querySelector('input[type="time"]')).toBeNull();
    });

    it('hides Follow-Up Decision in Patient Records finalize mode (showFollowUpDecision=false)', () => {
        render(
            <CompleteVisitModal
                isOpen={true}
                onClose={vi.fn()}
                visitId={101}
                patient={{ id: 1, name: 'Maria Clara', chart_number: 'CH-1001' }}
                currentDoctor={{ id: 5, name: 'Dr. Robert Santos' }}
                ledgerRows={[
                    {
                        id: 1,
                        visit_id: 99,
                        tooth_number: '16',
                        finding: 'Composite Restoration',
                        fee: 1500,
                        discount_amount: 0,
                        net_fee: 1500,
                        paid_amount: 500,
                        balance: 1000,
                        ledger_date: '2026-11-02',
                    },
                ]}
                visitTotals={{ fee: 1500, discount: 0, net: 1500, paid: 500, balance: 1000 }}
                showFollowUpDecision={false}
                onCompleteSuccess={vi.fn()}
            />
        );

        expect(screen.queryByText(/Follow-Up Decision/i)).toBeNull();
        expect(screen.queryByText('No Follow-Up')).toBeNull();
        expect(screen.getByText('Composite Restoration')).toBeDefined();
    });

    it('renders VisitReceiptModal with official receipt breakdown and payment status', () => {
        const mockReceipt = {
            receipt_number: 'REC-20261102-0101',
            receipt_date: 'Nov 2, 2026, 10:30 AM',
            patient_name: 'Maria Clara',
            doctor_name: 'Dr. Robert Santos',
            total_billed: 1500,
            total_paid: 1500,
            balance_due: 0,
            payment_status: 'PAID IN FULL',
            items: [
                {
                    tooth_number: '16',
                    procedure_name: 'Composite Restoration',
                    base_fee: 1500,
                    discount_amount: 0,
                    net_fee: 1500,
                    paid_amount: 1500,
                    balance: 0,
                },
            ],
        };

        render(
            <VisitReceiptModal
                isOpen={true}
                onClose={vi.fn()}
                receipt={mockReceipt}
            />
        );

        expect(screen.getByText(/Official Payment Receipt/i)).toBeDefined();
        expect(screen.getByText('REC-20261102-0101')).toBeDefined();
        expect(screen.getByText('PAID IN FULL')).toBeDefined();
        expect(screen.getByText('Print Receipt')).toBeDefined();
        expect(screen.getByRole('button', { name: /Close/i })).toBeDefined();
    });
});
