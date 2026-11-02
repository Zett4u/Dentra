import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SoapNotesEditor, ClinicalNoteData } from '@/Components/Clinical/SoapNotesEditor';
import { VisitAttachments, EncounterAttachment } from '@/Components/Clinical/VisitAttachments';
import { TreatmentLedger } from '@/Components/Clinical/TreatmentLedger';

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

        render(
            <TreatmentLedger
                visitId={101}
                patientName="Maria Clara"
                isLocked={false}
                initialRows={[]}
                initialVisitTotals={{ fee: 0, discount: 0, net: 0, paid: 0, balance: 0 }}
                currentDoctor={mockDoctor}
            />
        );

        expect(screen.getByText('Treatment Ledger & Digital Index Card')).toBeDefined();

        // Quick add buttons
        const cleanBtn = screen.getByRole('button', { name: /\+ Oral Prophylaxis/i });
        expect(cleanBtn).toBeDefined();

        // Click + Oral Prophylaxis to add row
        fireEvent.click(cleanBtn);

        // Verify row added with fee 1000
        expect(screen.getByDisplayValue('Oral Prophylaxis')).toBeDefined();
        expect(screen.getByDisplayValue('1000')).toBeDefined();

        // Check footer totals
        expect(screen.getByText('Current Visit Totals')).toBeDefined();
        expect(screen.getAllByText('₱1,000.00').length).toBeGreaterThan(0);
    });
});
