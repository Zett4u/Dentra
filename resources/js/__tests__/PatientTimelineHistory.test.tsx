import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TimelineTab } from '@/Pages/Patients/Components/Tabs/TimelineTab';
import type { PatientProfileRecord } from '@/types/inertia';

describe('TimelineTab (Consultation History & Documents History Parity)', () => {
    const mockPatient: PatientProfileRecord = {
        id: 1,
        chart_number: 'DEV-0001',
        first_name: 'Juan',
        middle_name: null,
        last_name: 'Dela Cruz',
        suffix: null,
        full_name_formatted: 'Juan Dela Cruz',
        date_of_birth: '1990-05-15',
        age_years: 34,
        gender: 'male',
        phone: '09171234567',
        email: 'juan@example.com',
        address: 'Manila, Philippines',
        emergency_contact_name: null,
        emergency_contact_phone: null,
        intake_source: 'walk_in',
        status: 'active',
        is_pediatric: false,
        allergies_summary: null,
        medical_alerts_summary: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        primary_branch: {
            id: 1,
            name: 'Downtown Dental Clinic',
            slug: 'downtown',
        },
        branches: [],
        assigned_doctor: null,
        visit_count: 2,
        encounters: [
            {
                id: 101,
                visit_date: 'Nov 23, 2026',
                visit_type: 'consultation',
                status: 'completed',
                chief_complaint: 'Severe toothache on molar',
                clinical_summary: 'Root canal evaluated and completed',
                dentist_name: 'Dr. Jose Rizal',
                total_billed: 3500,
                total_paid: 3500,
                balance_due: 0,
                workspace_url: '/app/clinical/encounters/101',
                clinical_note: {
                    is_locked: true,
                    version: 1,
                    subjective: 'Patient reports lingering pain to cold stimuli.',
                    objective: 'Deep caries on tooth #16 with periapical lucency.',
                    assessment: 'Irreversible pulpitis #16.',
                    plan: 'Perform endodontic therapy and restore with composite.',
                },
            },
            {
                id: 100,
                visit_date: 'Oct 12, 2026',
                visit_type: 'cleaning',
                status: 'completed',
                chief_complaint: 'Routine prophylaxis',
                clinical_summary: 'Scaling and polishing performed',
                dentist_name: 'Dr. Emilio Aguinaldo',
                total_billed: 1500,
                total_paid: 1500,
                balance_due: 0,
                workspace_url: '/app/clinical/encounters/100',
                clinical_note: null,
            },
        ],
        documents: [
            {
                id: 1,
                visit_id: 101,
                visit_date: '2026-11-23',
                attachment_type: 'xray',
                caption: 'Panoramic X-Ray Pre-Op',
                description: null,
                file_name: 'panoramic_xray_101.png',
                file_size: 204800,
                mime_type: 'image/png',
                uploader_name: 'Dr. Jose Rizal',
                uploaded_at: '2026-11-23T08:00:00Z',
                view_url: '/app/patients/1/documents/1',
            },
        ],
        index_card: [
            {
                id: 501,
                visit_id: 101,
                ledger_date: '2026-11-23',
                tooth_number: '16',
                finding: 'Root Canal Treatment',
                fee: 3500,
                discount_amount: 0,
                net_fee: 3500,
                paid_amount: 3500,
                balance: 0,
                doctor_name: 'Dr. Jose Rizal',
                provenance: 'V2 Clinical Ledger',
            },
        ],
    };

    it('renders Consultation History panel with count badge and past encounters', () => {
        render(<TimelineTab patient={mockPatient} />);

        expect(screen.getByTestId('cw-history-heading')).toHaveTextContent('Consultation History');
        expect(screen.getByTestId('cw-history-count-badge')).toHaveTextContent('2');

        const visit101 = screen.getByTestId('cw-history-visit-101');
        expect(visit101).toHaveTextContent('Nov 23, 2026');
        expect(visit101).toHaveTextContent('COMPLETED');
        expect(visit101).toHaveTextContent('Dr. Jose Rizal');
        expect(visit101).toHaveTextContent('Downtown Dental Clinic');
        expect(visit101).toHaveTextContent('Severe toothache on molar');
        expect(visit101).toHaveTextContent('#16 Root Canal Treatment (₱3,500.00)');
    });

    it('toggles mobile SOAP notes accordion when button is tapped', () => {
        render(<TimelineTab patient={mockPatient} />);

        const toggleBtn = screen.getByTestId('cw-history-soap-toggle-101');
        expect(toggleBtn).toHaveTextContent('View SOAP Notes');
        expect(screen.queryByTestId('cw-history-soap-content-101')).not.toBeInTheDocument();

        fireEvent.click(toggleBtn);
        expect(toggleBtn).toHaveTextContent('Hide SOAP Notes');

        const soapContent = screen.getByTestId('cw-history-soap-content-101');
        expect(soapContent).toBeInTheDocument();
        expect(soapContent).toHaveTextContent('Patient reports lingering pain to cold stimuli.');
        expect(soapContent).toHaveTextContent('Deep caries on tooth #16 with periapical lucency.');
        expect(soapContent).toHaveTextContent('Irreversible pulpitis #16.');
        expect(soapContent).toHaveTextContent('Perform endodontic therapy and restore with composite.');
    });

    it('renders Documents History panel with count badge and document rows', () => {
        render(<TimelineTab patient={mockPatient} />);

        expect(screen.getByTestId('cw-docs-history-heading')).toHaveTextContent('Documents History');
        expect(screen.getByTestId('cw-docs-history-count-badge')).toHaveTextContent('1');
        expect(screen.getByText('panoramic_xray_101.png')).toBeInTheDocument();
        expect(screen.getByText(/Panoramic X-Ray Pre-Op/)).toBeInTheDocument();
    });

    it('filters consultations when searching by doctor name', () => {
        render(<TimelineTab patient={mockPatient} />);

        const searchInput = screen.getByTestId('cw-history-search-input');
        fireEvent.change(searchInput, { target: { value: 'Aguinaldo' } });

        expect(screen.getByTestId('cw-history-visit-100')).toBeInTheDocument();
        expect(screen.queryByTestId('cw-history-visit-101')).not.toBeInTheDocument();
    });
});
