import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Workspace from '../Pages/Clinical/Workspace';

// Mock Inertia router and usePage
vi.mock('@inertiajs/react', () => ({
    Head: () => null,
    usePage: () => ({
        props: {
            auth: {
                user: { id: 1, name: 'Dr. Victoria Dominguez', role: 'doctor' },
            },
            flash: {},
            tenant: { id: 1, name: 'Dentra Main Clinic' },
        },
    }),
    router: {
        visit: vi.fn(),
        reload: vi.fn(),
    },
    Link: ({ children, ...props }: any) => <a {...props}>{children}</a>,
}));

// Sample patient and doctor props
const mockPatient = {
    id: 10,
    name: 'Carlos Mendoza',
    chart_number: 'CH-1002',
    date_of_birth: '1988-04-12',
    gender: 'male',
    contact_number: '09171234567',
    allergies: ['Penicillin'],
    medical_alerts: ['Hypertension'],
};

const mockDoctor = {
    id: 1,
    name: 'Dr. Victoria Dominguez',
    is_verified: true,
};

const mockVisit = {
    id: 100,
    patient_id: 10,
    doctor_id: 1,
    status: 'open',
    started_at: '2026-11-23T08:30:00Z',
    chief_complaint: 'Severe toothache lower left quadrant',
};

const completeHistory = {
    past_visits: [
        {
            id: 88,
            is_current: false,
            visit_type: 'consultation',
            status: 'completed',
            started_at: '2026-10-15T09:00:00Z',
            doctor_name: 'Dr. Victoria Dominguez',
            branch_name: 'Main Clinic',
            chief_complaint: 'Routine scaling and prophylaxis',
            soap_summary: {
                subjective: 'Patient reports mild gingival bleeding when brushing.',
                objective: 'Calculus deposits on lingual surfaces of lower anterior teeth.',
                assessment: 'Mild plaque-induced gingivitis.',
                plan: 'Oral prophylaxis completed. Recommended soft bristle toothbrush.',
            },
            procedures: [
                { id: 1, procedure_name: 'Oral Prophylaxis - Mild', tooth_numbers: null, final_price: 1500 },
                { id: 2, procedure_name: 'Composite Restoration', tooth_numbers: '36', final_price: 2500 },
            ],
        },
    ],
    historical_attachments: [
        {
            id: 201,
            visit_id: 88,
            attachment_type: 'Periapical X-Ray',
            caption: 'Tooth 36 Pre-Op',
            file_name: 'xray_tooth36.png',
            uploaded_at: '2026-10-15T09:15:00Z',
            view_url: 'http://127.0.0.1:8000/storage/xrays/tooth36.png',
        },
    ],
    planned_treatments: [],
    follow_ups: [],
};

const emptyHistory = {
    past_visits: [],
    historical_attachments: [],
    planned_treatments: [],
    follow_ups: [],
};

const mockClinicalNote = {
    id: 1,
    visit_id: 100,
    is_locked: false,
    subjective: '',
    objective: '',
    assessment: '',
    plan: '',
    notes: '',
};

describe('DENTRA V2 — Consultation History Parity Tests', () => {
    it('Scenario A: Complete Test Data — renders Consultation History, procedures, SOAP accordion, and search', () => {
        window.history.pushState({}, '', '?tab=timeline');

        render(
            <Workspace
                encounter={{
                    id: 100,
                    status: 'open',
                    patient: mockPatient,
                    visit: mockVisit,
                    treating_doctor: mockDoctor,
                    clinical_note: mockClinicalNote,
                    patient_history: completeHistory,
                } as any}
            />
        );

        // Verify standard naming "Consultation History"
        const heading = screen.getByTestId('cw-history-heading');
        expect(heading).toHaveTextContent('Consultation History');
        expect(screen.getByTestId('cw-history-count-badge')).toHaveTextContent('1');

        // Verify past consultation card
        const visitCard = screen.getByTestId('cw-history-visit-88');
        expect(visitCard).toBeInTheDocument();
        expect(visitCard).toHaveTextContent('Oral Prophylaxis - Mild');
        expect(visitCard).toHaveTextContent('Composite Restoration');
        expect(visitCard).toHaveTextContent('#36');

        // Verify mobile SOAP accordion button
        const soapToggle = screen.getByTestId('cw-history-soap-toggle-88');
        expect(soapToggle).toHaveTextContent('View SOAP Notes');

        // Toggle SOAP open on mobile
        fireEvent.click(soapToggle);
        expect(soapToggle).toHaveTextContent('Hide SOAP Notes');
        const soapContent = screen.getByTestId('cw-history-soap-content-88');
        expect(soapContent).toHaveTextContent('Mild plaque-induced gingivitis.');

        // Verify Open Encounter button
        const openBtn = screen.getByTestId('cw-history-open-btn-88');
        expect(openBtn).toHaveTextContent('Open Encounter');

        // Verify search input filters results
        const searchInput = screen.getByTestId('cw-history-search-input');
        fireEvent.change(searchInput, { target: { value: 'Nonexistent Procedure' } });
        expect(screen.queryByTestId('cw-history-visit-88')).not.toBeInTheDocument();
        expect(screen.getByText(/No past consultations matching/)).toBeInTheDocument();

        // Clear search
        fireEvent.change(searchInput, { target: { value: '' } });
        expect(screen.getByTestId('cw-history-visit-88')).toBeInTheDocument();

        // Verify Documents History section
        const docHeading = screen.getByTestId('cw-docs-history-heading');
        expect(docHeading).toHaveTextContent('Documents History');
        expect(screen.getByTestId('cw-docs-history-count-badge')).toHaveTextContent('1');
        const docView = screen.getByTestId('cw-history-doc-view-201');
        expect(docView).toHaveTextContent('View');
    });

    it('Scenario B: Without Data (Empty State) — renders clean fallback without crashes', () => {
        window.history.pushState({}, '', '?tab=timeline');

        render(
            <Workspace
                encounter={{
                    id: 100,
                    status: 'open',
                    patient: mockPatient,
                    visit: mockVisit,
                    treating_doctor: mockDoctor,
                    clinical_note: mockClinicalNote,
                    patient_history: emptyHistory,
                } as any}
            />
        );

        // Verify standard naming "Consultation History" with 0 badge
        const heading = screen.getByTestId('cw-history-heading');
        expect(heading).toHaveTextContent('Consultation History');
        expect(screen.getByTestId('cw-history-count-badge')).toHaveTextContent('0');

        // Verify clean empty state
        const emptyState = screen.getByTestId('cw-history-empty-state');
        expect(emptyState).toBeInTheDocument();
        expect(emptyState).toHaveTextContent('No consultation history recorded on file.');
        expect(emptyState).toHaveTextContent('Severe toothache lower left quadrant');
        expect(emptyState).toHaveTextContent('Dr. Victoria Dominguez');

        // Search bar is hidden when 0 visits exist
        expect(screen.queryByTestId('cw-history-search-input')).not.toBeInTheDocument();

        // Documents history empty message
        const docHeadingEmpty = screen.getByTestId('cw-docs-history-heading');
        expect(docHeadingEmpty).toHaveTextContent('Documents History');
        expect(screen.getByTestId('cw-docs-history-count-badge')).toHaveTextContent('0');
        expect(screen.getByText('No documents history recorded on file.')).toBeInTheDocument();
    });
});
