import { describe, expect, it, vi } from 'vitest';
import React from 'react';
import axios from 'axios';
import { fireEvent, render, screen } from '@testing-library/react';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { SoapNotesEditor } from '@/Components/Clinical/SoapNotesEditor';
import ClinicalWorkspace from '@/Pages/Clinical/Workspace';
import type { FoundationDentist } from '@/Components/Admin/types';

vi.mock('axios');

vi.mock('@inertiajs/react', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@inertiajs/react');
    return {
        ...actual,
        Head: ({ title }: { title?: string }) => <title>{title}</title>,
        Link: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
            <a href={href} {...props}>
                {children}
            </a>
        ),
        router: {
            get: vi.fn(),
            post: vi.fn(),
            visit: vi.fn(),
            reload: vi.fn(),
            on: vi.fn(() => () => undefined),
        },
        usePage: () => ({
            url: '/app/clinical/encounters/1',
            props: {
                auth: { user: { id: 10, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } },
                tenant: { id: 1, name: 'Clinic Alpha', slug: 'clinic-alpha', role: 'org_owner' },
                branch: { id: 1, name: 'Main Branch', timezone: 'Asia/Manila' },
                capabilities: { 'clinical_records.read': true, 'clinical_records.write': true },
                navigation: { is_read_only: false, effective_access: { is_read_only: false } },
                effectiveAccess: { is_read_only: false, modules: { packages: false } },
            },
        }),
    };
});

describe('Clinical Identity, Verification & Prescribing UI Safeguards (Task 3)', () => {
    it('renders unverified and restricted prescribing status instead of fabricated SOLO-PRACTICE license markers', () => {
        (axios.get as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
            data: { success: true, templates: [] },
        });
        const encounter: React.ComponentProps<typeof ClinicalWorkspace>['encounter'] = {
            visit: {
                id: 1,
                tenant_id: 1,
                branch_id: 1,
                status: 'open',
                visit_type: 'consultation',
                started_at: '2026-12-07T08:00:00Z',
                completed_at: null,
                chief_complaint: 'Routine consult',
                clinical_summary: null,
                notes: null,
                follow_up_decision: 'none',
                follow_up_date: null,
                follow_up_notes: null,
                receipt_number: null,
                total_billed: 0,
                total_paid: 0,
                balance_due: 0,
            } as React.ComponentProps<typeof ClinicalWorkspace>['encounter']['visit'],
            patient: {
                id: 50,
                name: 'Juan Dela Cruz',
                first_name: 'Juan',
                last_name: 'Dela Cruz',
                chart_number: 'CHT-001',
                date_of_birth: '1990-01-01',
                gender: 'male',
                contact_number: '09171234567',
                emergency_contact: null,
                emergency_contact_phone: null,
                allergies: [],
                medical_alerts: [],
                allergies_text: '',
                medical_alerts_text: '',
                medical_alerts_updated_at: null,
            } as unknown as React.ComponentProps<typeof ClinicalWorkspace>['encounter']['patient'],
            treating_doctor: {
                id: 10,
                name: 'Dr. Owner Only',
                email: 'owner@dentra.ph',
                license_number: 'SOLO-PRACTICE',
                specialization: 'General Clinical Dentistry',
                can_prescribe: false,
                verification_status: 'unverified',
                is_verified: false,
            },
            scheduled_doctor: { id: 10, name: 'Dr. Owner Only', email: 'owner@dentra.ph' },
            queue_ticket: null,
            appointment: null,
            clinical_note: {
                id: 5,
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
                rows: [],
                visit_totals: { fee: 0, discount: 0, net: 0, paid: 0, balance: 0 },
                patient_history: [],
                patient_balance_summary: { lifetime_fee: 0, lifetime_discount: 0, lifetime_net: 0, lifetime_paid: 0, running_balance: 0 },
                edit_logs: [],
                procedure_templates: [],
            },
            patient_history: { past_visits: [], pending_treatment_plans: [], follow_ups: [], historical_attachments: [] },
        };

        render(<ClinicalWorkspace encounter={encounter} />);
        fireEvent.click(screen.getByTestId('cw-tab-overview'));

        expect(screen.queryByText(/SOLO-PRACTICE/i)).toBeNull();
        expect(screen.getAllByText('Pending Verification').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Restricted').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Not on file').length).toBeGreaterThan(0);
    });

    it('never formats synthetic SOLO-PRACTICE marker as PRC license on locked SOAP notes while rendering real PRC licenses', () => {
        const baseNote = {
            id: 1,
            subjective: 'Pain',
            objective: 'Caries #16',
            assessment: 'Pulpitis',
            plan: 'Restoration',
            is_locked: true,
            locked_at: '2026-12-07T09:00:00Z',
            signed_by_name: 'Dr. Clinic Owner',
            version: 2,
            amendments: [],
        };

        const { unmount } = render(
            <SoapNotesEditor
                visitId={1}
                initialNote={{ ...baseNote, signed_by_license: 'SOLO-PRACTICE' }}
                isLocked={true}
            />
        );

        expect(screen.getByText(/Finalized & Locked · Dr\. Clinic Owner/)).toBeInTheDocument();
        expect(screen.queryByText(/SOLO-PRACTICE/i)).toBeNull();

        unmount();

        render(
            <SoapNotesEditor
                visitId={2}
                initialNote={{ ...baseNote, id: 2, signed_by_name: 'Dr. Real Dentist', signed_by_license: 'PRC-889900' }}
                isLocked={true}
            />
        );
        expect(screen.getByText(/Finalized & Locked/)).toHaveTextContent('PRC-889900');
    });

    it('defaults DentistCredentialsModal canVerify=false and reflects unverified doctor can_prescribe=false fail-closed', () => {
        const unverifiedDoctor: FoundationDentist = {
            id: 21,
            user_id: 21,
            name: 'Dr. Pending',
            email: 'pending@dentra.ph',
            license_number: 'PRC-123456',
            specialization: 'General Dentistry',
            primary_branch_id: 1,
            chair_assignment: 'Chair 1',
            verification_status: 'unverified',
            is_verified: false,
            verified_at: null,
            can_prescribe: false,
            can_supervise: false,
            can_collect_payments: false,
            schedules: [],
        };

        render(
            <DentistCredentialsModal
                dentist={unverifiedDoctor}
                branches={[]}
                onClose={vi.fn()}
                onSuccess={vi.fn()}
                onError={vi.fn()}
            />
        );

        expect(screen.getByText('Pending Admin Review')).toBeInTheDocument();
        expect(screen.queryByTestId('btn-verify-dentist-credentials')).toBeNull();
        const prescribeCheckbox = screen.getByLabelText(/Prescribing Authority/i) as HTMLInputElement;
        expect(prescribeCheckbox.checked).toBe(false);
    });
});
