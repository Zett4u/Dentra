import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CommandCenter from '../Pages/DCC/CommandCenter';
import { AppShellLayout } from '../Components/ui/AppShellLayout';
import { WorkspaceHeader } from '../Components/Clinical/WorkspaceHeader';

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
    Link: ({ children, href, className, onClick, ...props }: any) => (
        <a href={href} className={className} onClick={onClick} {...props}>
            {children}
        </a>
    ),
    router: {
        reload: vi.fn(),
        post: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        url: '/app/dcc',
        props: {
            auth: {
                user: { id: 1, name: 'Dr. Mateo Cruz', role: 'doctor' },
            },
        },
    }),
}));

describe('DENTRA V2 — Doctor Account Parity & Clinical Workspace Tests', () => {
    const dummyDoctor = {
        id: 1,
        name: 'Dr. Mateo Cruz',
        license_number: 'PRC-09876',
        specialization: 'General Dentistry',
        queue_status: 'busy' as const,
    };

    const dummyAppointments = [
        {
            id: 101,
            time: '09:00 AM',
            patient_id: 1,
            patient_name: 'Alpha Completed',
            chart_number: 'CH-1001',
            status: 'completed',
            scheduling_type: 'fixed',
            queue_code: 'APT-101',
            queue_status: 'completed',
            queue_id: 201,
        },
        {
            id: 102,
            time: '11:00 AM',
            patient_id: 2,
            patient_name: 'Beta InConsultation',
            chart_number: 'CH-1002',
            status: 'in_consultation',
            scheduling_type: 'walk_in',
            queue_code: 'APT-102',
            queue_status: 'current',
            queue_id: 202,
        },
        {
            id: 103,
            time: '10:00 AM',
            patient_id: 3,
            patient_name: 'Gamma Waiting',
            chart_number: 'CH-1003',
            status: 'scheduled',
            scheduling_type: 'fixed',
            queue_code: 'APT-103',
            queue_status: 'waiting',
            queue_id: null,
        },
    ];

    const baseProps: any = {
        doctor: dummyDoctor,
        currentPatient: null,
        waitingQueue: [],
        availableWalkIns: [],
        appointments: dummyAppointments,
        stats: {
            totalScheduled: 3,
            waiting: 1,
            inConsultation: 1,
            completed: 1,
            availableWalkInsCount: 0,
        },
        patientOptions: [],
        dentistOptions: [],
        recentActivities: [],
        recentVisits: [],
        auth: { user: { id: 1, name: 'Dr. Mateo Cruz', role: 'doctor' } },
        tenant: { id: 1, name: 'Dentra Clinic', slug: 'dentra' },
        branch: { id: 1, name: 'Makati Main', slug: 'makati' },
        capabilities: {},
        navigation: null,
    };

    it('enforces 3-tier appointment sort (Serving first, Waiting/Upcoming middle, Completed last) and highlights serving row', () => {
        render(<CommandCenter {...baseProps} />);

        // Verify patient rows use LAST NAME, F. display format
        const servingPatient = screen.getByText('INCONSULTATION, B.');
        const waitingPatient = screen.getByText('WAITING, G.');
        const completedPatient = screen.getByText('COMPLETED, A.');

        expect(servingPatient).toBeDefined();
        expect(waitingPatient).toBeDefined();
        expect(completedPatient).toBeDefined();
        expect(screen.getByText('Type · Time')).toBeInTheDocument();
        expect(screen.getByTestId('dcc-appointments-column').className).toContain('lg:col-span-8');
        expect(screen.getByTestId('dcc-walkins-column').className).toContain('lg:col-span-4');

        // Check DOM ordering of rows in the table
        const row102 = screen.getByTestId('dcc-appointment-row-102');
        const row103 = screen.getByTestId('dcc-appointment-row-103');
        const row101 = screen.getByTestId('dcc-appointment-row-101');

        // Check serving row has the emerald highlight classes
        expect(row102.className).toContain('bg-emerald-50/70');
        expect(row102.className).toContain('border-l-emerald-500');

        // Verify relative document position: row102 (serving) before row103 (waiting) before row101 (completed)
        expect(row102.compareDocumentPosition(row103) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(row103.compareDocumentPosition(row101) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('removes Reception-specific panels and redundant cards from Doctor Command Center', () => {
        render(<CommandCenter {...baseProps} />);

        // Reception-specific panels should not exist
        expect(screen.queryByText(/Incomplete Clinical Notes/i)).toBeNull();
        expect(screen.queryByText(/Pending Treatment Plans/i)).toBeNull();
        expect(screen.queryByText(/Follow-Up Cases/i)).toBeNull();

        // Redundant Public TV Display button should not exist
        expect(screen.queryByText(/Open Public TV Display/i)).toBeNull();

        // The 3-card bottom container should not be rendered
        expect(screen.queryByTestId('dcc-clinical-action-center')).toBeNull();
    });

    it('opens reschedule calendar drawer when clicking reschedule action', () => {
        render(<CommandCenter {...baseProps} />);

        const rescheduleBtn = screen.getByTestId('dcc-appt-reschedule-103');
        expect(rescheduleBtn).toBeDefined();

        fireEvent.click(rescheduleBtn);

        // Slide-over drawer should appear
        expect(screen.getByTestId('dcc-reschedule-drawer')).toBeDefined();
        expect(screen.getByText('Reschedule Appointment')).toBeDefined();
        expect(screen.getByTestId('dcc-reschedule-drawer')).toHaveTextContent('WAITING, G.');
    });

    it('omits Reception navigation for doctor role in AppShellLayout', () => {
        const authUser = {
            id: 1,
            name: 'Dr. Mateo Cruz',
            role: 'doctor',
            permissions: [],
            is_admin: false,
        };

        render(
            <AppShellLayout
                user={authUser as any}
                tenant={{ id: 1, name: 'Dentra Clinic', slug: 'dentra' } as any}
                branch={{ id: 1, name: 'Makati Main' } as any}
            >
                <div>Doctor Content</div>
            </AppShellLayout>
        );

        // Reception sidebar link should NOT be rendered for doctor
        expect(screen.queryByTestId('nav-reception')).toBeNull();
        expect(document.querySelector('a[href="/app/staff/dashboard"]')).toBeNull();
    });

    it('renders Add Package button in WorkspaceHeader when patient has no active package', () => {
        const handlePackageAction = vi.fn();
        const mockPatient: any = {
            id: 1,
            name: 'Juan Dela Cruz',
            first_name: 'Juan',
            last_name: 'Dela Cruz',
            chart_number: 'CH-2026',
        };
        const mockVisit: any = {
            id: 10,
            tenant_id: 1,
            branch_id: 1,
            status: 'open',
            visit_type: 'consultation',
        };

        render(
            <WorkspaceHeader
                patient={mockPatient}
                visit={mockVisit}
                treatingDoctor={{ id: 1, name: 'Dr. Mateo Cruz', email: 'mateo@dentra.test' }}
                scheduledDoctor={{ id: 1, name: 'Dr. Mateo Cruz', email: 'mateo@dentra.test' }}
                queueTicket={null}
                activePackage={null}
                onPackageAction={handlePackageAction}
            />
        );

        const addPkgBtn = screen.getByTestId('cw-header-btn-add-package');
        expect(addPkgBtn).toBeDefined();
        expect(screen.getByText('Add Package')).toBeDefined();

        fireEvent.click(addPkgBtn);
        expect(handlePackageAction).toHaveBeenCalledTimes(1);
    });

    it('renders active package summary and Add Payment button in WorkspaceHeader when package exists', () => {
        const handlePackageAction = vi.fn();
        const mockPatient: any = {
            id: 1,
            name: 'Juan Dela Cruz',
            first_name: 'Juan',
            last_name: 'Dela Cruz',
            chart_number: 'CH-2026',
        };
        const mockVisit: any = {
            id: 10,
            tenant_id: 1,
            branch_id: 1,
            status: 'open',
            visit_type: 'consultation',
        };
        const activePkg = {
            id: 5,
            package_name: 'Comprehensive Braces Package',
            payment_type: 'installment',
            total_payable: 50000,
            amount_paid: 20000,
            remaining_balance: 30000,
            status: 'ACTIVE',
        };

        render(
            <WorkspaceHeader
                patient={mockPatient}
                visit={mockVisit}
                treatingDoctor={{ id: 1, name: 'Dr. Mateo Cruz', email: 'mateo@dentra.test' }}
                scheduledDoctor={{ id: 1, name: 'Dr. Mateo Cruz', email: 'mateo@dentra.test' }}
                queueTicket={null}
                activePackage={activePkg}
                onPackageAction={handlePackageAction}
            />
        );

        const activePkgCard = screen.getByTestId('cw-header-active-package');
        expect(activePkgCard).toBeDefined();
        expect(screen.getByText('Comprehensive Braces Package')).toBeDefined();
        expect(activePkgCard.textContent).toContain('Bal: ₱30,000.00');

        const addPayBtn = screen.getByTestId('cw-header-btn-add-payment');
        expect(addPayBtn).toBeDefined();

        fireEvent.click(addPayBtn);
        expect(handlePackageAction).toHaveBeenCalledTimes(1);
    });

    it('renders Reception-parity searchable patient selector inside DCC Add Walk-In Patient modal', () => {
        const propsWithPatients: any = {
            ...baseProps,
            patientOptions: [
                { id: 10, name: 'Synthetic Walkin One', chart_number: 'SYN-00159' },
                { id: 11, name: 'Synthetic Walkin Two', chart_number: 'SYN-00105' },
                { id: 12, name: 'Synthetic Walkin Three', chart_number: 'SYN-00210' },
            ],
        };

        render(<CommandCenter {...propsWithPatients} />);

        fireEvent.click(screen.getByTestId('btn-floating-add-walkin'));

        expect(screen.getByText('Add Walk-In Patient')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: '+ Register / Directory' })).toHaveAttribute('href', '/app/patients');
        expect(screen.getByTestId('btn-submit-dcc-walkin')).toBeDisabled();

        const searchInput = screen.getByTestId('walkin-patient-search-input');
        fireEvent.focus(searchInput);
        fireEvent.change(searchInput, { target: { value: 'SYN-00159' } });

        const matchBtn = screen.getByTestId('walkin-patient-option-10');
        expect(matchBtn).toHaveTextContent('Synthetic Walkin One');
        expect(screen.queryByTestId('walkin-patient-option-11')).toBeNull();

        fireEvent.click(matchBtn);
        expect(screen.getByTestId('walkin-selected-patient-card')).toHaveTextContent('Synthetic Walkin One');
        expect((screen.getByTestId('walkin-patient-select') as HTMLSelectElement).value).toBe('10');
        expect(screen.getByTestId('btn-submit-dcc-walkin')).not.toBeDisabled();

        fireEvent.click(screen.getByTestId('btn-change-walkin-patient'));
        expect(screen.getByTestId('walkin-patient-search-input')).toBeInTheDocument();
        expect(screen.getByTestId('btn-submit-dcc-walkin')).toBeDisabled();
    });
});
