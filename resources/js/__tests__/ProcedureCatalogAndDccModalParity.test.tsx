import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CommandCenter from '../Pages/DCC/CommandCenter';
import { TreatmentLedger } from '../Components/Clinical/TreatmentLedger';

// Mock global EventSource for JSDOM
class MockEventSource {
    onmessage: any = null;
    onerror: any = null;
    close = vi.fn();
}
global.EventSource = MockEventSource as any;

// Mock Inertia router and Link
vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, className, onClick }: any) => (
        <a href={href} className={className} onClick={onClick}>
            {children}
        </a>
    ),
    router: {
        reload: vi.fn(),
        post: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: {
                user: { id: 1, name: 'Dr. Chebed Dominguez', role: 'doctor' },
            },
        },
    }),
}));

// Mock axios
vi.mock('axios', () => ({
    default: {
        get: vi.fn().mockImplementation((url) => {
            if (url.includes('procedure-templates')) {
                return Promise.resolve({
                    data: {
                        success: true,
                        templates: [
                            {
                                id: 1,
                                keyword: 'ext',
                                finding_text: 'Tooth extraction performed successfully.',
                                default_fee: 1500,
                                clinical_summary: 'Post-op instructions given.',
                                tooth_number_hint: '18',
                                is_personal: false,
                            },
                            {
                                id: 2,
                                keyword: 'clean',
                                finding_text: 'Oral prophylaxis performed.',
                                default_fee: 1000,
                                clinical_summary: 'Supragingival scaling.',
                                tooth_number_hint: null,
                                is_personal: false,
                            },
                        ],
                    },
                });
            }
            return Promise.resolve({ data: { success: true } });
        }),
        post: vi.fn().mockResolvedValue({
            data: {
                success: true,
                queue_code: 'WI-20261103-001',
                queue_number: 1,
            },
        }),
    },
}));

describe('DCC & Treatment Ledger Parity Tests', () => {
    it('renders Today\'s Appointments Full Modal List button and opens modal in DCC', async () => {
        const dummyDoctor = {
            id: 1,
            name: 'Dr. Chebed Dominguez',
            license_number: 'DENT-1001',
            specialization: 'General Dentistry',
            queue_status: 'available' as const,
        };

        const dummyAppointments = [
            {
                id: 101,
                time: '10:00 AM',
                patient_id: 1,
                patient_name: 'Juan Luna',
                chart_number: 'CH-1001',
                status: 'scheduled',
                scheduling_type: 'fixed',
                queue_code: 'APT-101',
                queue_status: null,
                queue_id: null,
            },
            {
                id: 102,
                time: '11:15 AM',
                patient_id: 2,
                patient_name: 'Maria Clara',
                chart_number: 'CH-1002',
                status: 'checked_in',
                scheduling_type: 'walk_in',
                queue_code: 'WI-002',
                queue_status: 'current',
                queue_id: 202,
            },
        ];

        const dummyProps: any = {
            doctor: dummyDoctor,
            currentPatient: null,
            waitingQueue: [],
            availableWalkIns: [],
            appointments: dummyAppointments,
            stats: {
                totalScheduled: 2,
                waiting: 0,
                inConsultation: 0,
                completed: 0,
                availableWalkInsCount: 0,
            },
            patientOptions: [],
            dentistOptions: [],
            recentActivities: [],
            recentVisits: [],
            auth: { user: { id: 1, name: 'Dr. Chebed', role: 'doctor' } },
            tenant: { id: 1, name: 'Dominguez Dental', slug: 'dominguez' },
            branch: { id: 1, name: 'Makati Hub', slug: 'makati' },
            capabilities: {},
            navigation: null,
        };

        render(<CommandCenter {...dummyProps} />);

        // Verify "Full Modal List" button is present
        const fullModalListBtn = screen.getByText(/Full Modal List/i);
        expect(fullModalListBtn).toBeDefined();

        // Click to open Today's Appointments modal
        fireEvent.click(fullModalListBtn);

        // Modal should now be open
        expect(screen.getAllByText("Today's Appointments").length).toBeGreaterThan(0);
        expect(screen.getByText('Quick overview and direct chair check-in for today\'s scheduled roster')).toBeDefined();

        // Verify appointment entries are displayed in LAST NAME, F. format
        expect(screen.getAllByText('LUNA, J.').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('CLARA, M.').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('Total items: 2')).toBeDefined();
    });

    it('renders Procedure Catalog button and allows opening catalog modal in Treatment Ledger', async () => {
        const currentDoctor = { id: 1, name: 'Dr. Chebed Dominguez' };

        const templates = [
            { id: 1, keyword: 'consult', finding_text: 'Consultation', default_fee: 500, tooth_number_hint: '' },
        ];

        render(
            <TreatmentLedger
                visitId={1}
                patientName="Juan Luna"
                isLocked={false}
                initialRows={[]}
                initialProcedureTemplates={templates}
                currentDoctor={currentDoctor}
            />
        );

        // Verify Procedure Catalog button exists (without icon)
        const catalogBtn = screen.getByTestId('btn-procedure-catalog');
        expect(catalogBtn).toHaveTextContent('Procedure Catalog');
        expect(catalogBtn.querySelector('i.bi-book')).toBeNull();

        // Click to open Procedure Catalog Modal
        fireEvent.click(catalogBtn);

        // Expect Modal Header (without icon)
        const modal = screen.getByTestId('modal-procedure-catalog');
        expect(screen.getByText('Procedure Catalog & Templates')).toBeDefined();
        expect(modal.querySelector('i.bi-book')).toBeNull();
    });
});
