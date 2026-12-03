import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const routerGetMock = vi.fn();
const routerVisitMock = vi.fn();
const useIsMobileMock = vi.fn(() => false);

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ href, children, ...rest }: any) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: (...args: unknown[]) => routerGetMock(...args),
        visit: (...args: unknown[]) => routerVisitMock(...args),
        post: vi.fn(),
        reload: vi.fn(),
    },
    usePage: () => ({
        url: '/app/patients',
        props: {
            auth: { user: { id: 10, name: 'Dr. Camila Reyes', email: 'camila@dentra.local' } },
            tenant: {
                id: 1,
                slug: 'dentra-manila',
                name: 'Dentra Manila Clinic',
                status: 'active',
                role: 'doctor',
                timezone: 'Asia/Manila',
                currency: 'PHP',
            },
            branch: { id: 1, name: 'Makati Main', code: 'MNL-MAIN' } as any,
            capabilities: {},
            navigation: null,
            flash: {},
        },
    }),
    useForm: (initialValues: Record<string, unknown> = {}) => ({
        data: initialValues,
        setData: vi.fn(),
        post: vi.fn(),
        processing: false,
        errors: {},
        reset: vi.fn(),
        clearErrors: vi.fn(),
        wasSuccessful: false,
    }),
}));

vi.mock('@/Components/ui/AppShellLayout', () => ({
    AppShellLayout: ({ children }: { children: React.ReactNode }) => (
        <div data-testid="app-shell-layout">{children}</div>
    ),
}));

vi.mock('@/hooks/useIsMobile', () => ({
    useIsMobile: () => useIsMobileMock(),
}));

import RegistryShell from '@/Pages/Patients/RegistryShell';
import type { DirectoryPatientRecord, PaginatedResponse, SharedInertiaProps } from '@/types/inertia';

const basePatients: DirectoryPatientRecord[] = [
    {
        id: 101,
        chart_number: 'DEV-0001',
        first_name: 'Juan',
        middle_name: null,
        last_name: 'Dela Cruz',
        suffix: null,
        full_name_formatted: 'Dela Cruz, Juan',
        date_of_birth: '1990-01-01',
        age_years: 36,
        gender: 'male',
        masked_phone: '+63 917 *** **01',
        masked_email: 'j***@dentra.local',
        branch_name: 'Makati Main',
        branch_code: 'MNL-MAIN',
        status: 'active',
        is_pediatric: false,
        assigned_doctor_id: null,
        assigned_doctor_name: null,
        visits_count: 3,
        last_visit_at: '2026-11-20T08:00:00Z',
        created_at: '2026-10-01T00:00:00Z',
    },
    {
        id: 102,
        chart_number: '#DEV-0005',
        first_name: 'Maria',
        middle_name: null,
        last_name: 'Santos-Villanueva-Delos-Reyes',
        suffix: null,
        full_name_formatted: 'Santos-Villanueva-Delos-Reyes, Maria Clara Isabel',
        date_of_birth: '1992-05-10',
        age_years: 34,
        gender: 'female',
        masked_phone: '+63 918 *** **05',
        masked_email: 'm***@dentra.local',
        branch_name: 'Makati Main',
        branch_code: 'MNL-MAIN',
        status: 'active',
        is_pediatric: false,
        assigned_doctor_id: 10,
        assigned_doctor_name: 'Dr. Camila Reyes',
        visits_count: 7,
        last_visit_at: '2026-11-28T09:00:00Z',
        created_at: '2026-10-02T00:00:00Z',
    },
];

const paginatedPatients: PaginatedResponse<DirectoryPatientRecord> = {
    data: basePatients,
    current_page: 1,
    first_page_url: '/app/patients?page=1',
    from: 1,
    last_page: 2,
    last_page_url: '/app/patients?page=2',
    links: [
        { url: null, label: '&laquo; Previous', active: false },
        { url: '/app/patients?page=1', label: '1', active: true },
        { url: '/app/patients?page=2', label: '2', active: false },
        { url: '/app/patients?page=2', label: 'Next &raquo;', active: false },
    ],
    next_page_url: '/app/patients?page=2',
    path: '/app/patients',
    per_page: 15,
    prev_page_url: null,
    to: 2,
    total: 20,
};

const baseProps: SharedInertiaProps & Record<string, unknown> = {
    auth: { user: { id: 10, name: 'Dr. Camila Reyes', email: 'camila@dentra.local', role: 'doctor' } },
    tenant: {
        id: 1,
        slug: 'dentra-manila',
        name: 'Dentra Manila Clinic',
        status: 'active',
        role: 'doctor',
        timezone: 'Asia/Manila',
        currency: 'PHP',
    },
    branch: { id: 1, name: 'Makati Main', code: 'MNL-MAIN' } as any,
    capabilities: { 'patients.list': true, 'patients.create': true, 'patients.edit': true },
    navigation: { banner: null, is_read_only: false, subscription_state: 'active', items: [] },
    shellMetadata: {
        phase: 'S1-06.2',
        targetTicket: 'S1-06.2',
        isSyntheticShell: false,
        persistenceEnabled: true,
        notice: 'LIVE',
    },
    permissions: {
        canViewPatients: true,
        canCreatePatient: true,
        canEditPatient: true,
        canViewMedicalAlerts: true,
        canEditMedicalAlerts: true,
    },
    patients: paginatedPatients,
    filters: { search: '', assignment: 'all', doctor_id: null },
    tabCounts: { all: 20, assigned: 8, unassigned: 12, my_patients: 5 },
    eligibleDoctors: [{ id: 10, name: 'Dr. Camila Reyes', specialty: 'General' }],
    actorRole: 'doctor',
};

describe('Patient Directory Filter Simplification & Compact Single-Row List View', () => {
    beforeEach(() => {
        routerGetMock.mockReset();
        routerVisitMock.mockReset();
        useIsMobileMock.mockReturnValue(false);
        window.localStorage.clear();
    });

    it('renders exactly three filter tabs (All, Assign, Unassign) and hides My Patients even for doctors', () => {
        render(<RegistryShell {...(baseProps as any)} />);

        const tabs = screen.getAllByRole('tab');
        expect(tabs).toHaveLength(3);
        expect(screen.getByTestId('directory-tab-all')).toHaveTextContent('All20');
        expect(screen.getByTestId('directory-tab-assigned')).toHaveTextContent('Assign8');
        expect(screen.getByTestId('directory-tab-unassigned')).toHaveTextContent('Unassign12');

        expect(screen.queryByTestId('directory-tab-my_patients')).toBeNull();
        expect(screen.queryByRole('tab', { name: /my patients/i })).toBeNull();
    });

    it('defaults to Card View preserving detailed actions and switches cleanly to single-row List View', () => {
        render(<RegistryShell {...(baseProps as any)} />);

        // Card View is active by default
        expect(screen.getByTestId('patients-view-mode-card')).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByTestId('patients-view-mode-list')).toHaveAttribute('aria-pressed', 'false');
        expect(screen.getByTestId('patients-registry-table')).toBeInTheDocument();
        expect(screen.getAllByText('Appointment').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Transfer').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Release').length).toBeGreaterThan(0);

        // Switch to List View without firing duplicate router.get requests
        fireEvent.click(screen.getByTestId('patients-view-mode-list'));
        expect(routerGetMock).not.toHaveBeenCalled();

        expect(screen.getByTestId('patients-view-mode-list')).toHaveAttribute('aria-pressed', 'true');
        expect(window.localStorage.getItem('dentra.patients.directory.displayMode')).toBe('list');
        expect(screen.queryByTestId('patients-registry-table')).toBeNull();

        const listTable = screen.getByTestId('patients-directory-list-table');
        expect(listTable).toBeInTheDocument();

        // Exactly 4 columns in List View with centered Action header & button
        const headers = within(listTable).getAllByRole('columnheader');
        expect(headers).toHaveLength(4);
        expect(headers[0]).toHaveTextContent('Patient');
        expect(headers[1]).toHaveTextContent('Chart Number');
        expect(headers[2]).toHaveTextContent('Assignment Status');
        expect(headers[3]).toHaveTextContent('Action');
        expect(headers[3]!.className).toContain('text-center');

        // One horizontal row per patient; only Open Record action and no detailed metadata
        const row101 = screen.getByTestId('list-patient-row-101');
        const row102 = screen.getByTestId('list-patient-row-102');

        expect(within(row101).getByText('Dela Cruz, Juan')).toHaveClass('truncate');
        expect(within(row101).getByText('#DEV-0001')).toBeInTheDocument();
        expect(within(row101).getByTestId('list-assignment-status-101')).toHaveTextContent('Unassigned');
        expect(within(row101).getByTestId('patient-record-btn-101')).toHaveTextContent('Open Record');

        expect(within(row102).getByText('Santos-Villanueva-Delos-Reyes, Maria Clara Isabel')).toHaveClass('truncate');
        expect(within(row102).getByText('#DEV-0005')).toBeInTheDocument();
        expect(within(row102).getByTestId('list-assignment-status-102')).toHaveTextContent('Assigned');
        expect(within(row102).getByTestId('patient-record-btn-102')).toHaveTextContent('Open Record');

        // Detailed actions and extra metadata are absent from List View
        expect(within(listTable).queryByText('Appointment')).toBeNull();
        expect(within(listTable).queryByText('Transfer')).toBeNull();
        expect(within(listTable).queryByText('Release')).toBeNull();
        expect(within(listTable).queryByText('+63 917 *** **01')).toBeNull();
        expect(within(listTable).queryByText(/3 visits/i)).toBeNull();
        expect(within(row102).queryByText('Dr. Camila Reyes')).toBeNull();

        // Clicking Open Record navigates directly to canonical patient record route
        fireEvent.click(within(row102).getByTestId('patient-record-btn-102'));
        expect(routerVisitMock).toHaveBeenCalledWith('/app/patients/102?tab=overview');
    });

    it('preserves search query, selected filter, and shared sorting when switching between Card View and List View', () => {
        render(
            <RegistryShell
                {...(baseProps as any)}
                filters={{ search: 'DEV-000', assignment: 'assigned', doctor_id: null }}
            />
        );

        const searchInput = screen.getByTestId('patient-search-input') as HTMLInputElement;
        expect(searchInput.value).toBe('DEV-000');
        expect(screen.getByTestId('directory-tab-assigned')).toHaveAttribute('aria-selected', 'true');

        // Sort descending by Name in Card View
        fireEvent.click(screen.getByRole('button', { name: /Name/i }));
        // Switch to List View — filters, search, and sorting stay intact
        fireEvent.click(screen.getByTestId('patients-view-mode-list'));

        expect((screen.getByTestId('patient-search-input') as HTMLInputElement).value).toBe('DEV-000');
        expect(screen.getByTestId('directory-tab-assigned')).toHaveAttribute('aria-selected', 'true');

        const patientHeader = within(screen.getByTestId('patients-directory-list-table')).getAllByRole('columnheader')[0];
        expect(patientHeader).toHaveAttribute('aria-sort', 'ascending');

        // Switch back to Card View — everything preserved without duplicate fetches
        fireEvent.click(screen.getByTestId('patients-view-mode-card'));
        expect((screen.getByTestId('patient-search-input') as HTMLInputElement).value).toBe('DEV-000');
        expect(screen.getByTestId('directory-tab-assigned')).toHaveAttribute('aria-selected', 'true');
        expect(routerGetMock).not.toHaveBeenCalled();
    });

    it('keeps List View as a compact table on mobile viewports instead of falling back to patient cards', () => {
        useIsMobileMock.mockReturnValue(true);
        render(<RegistryShell {...(baseProps as any)} />);

        // Card View on mobile shows MobilePatientCard list
        expect(screen.getByTestId('mobile-patient-cards-list')).toBeInTheDocument();

        // Switch to List View on mobile -> compact table stays active, NOT MobilePatientCard
        fireEvent.click(screen.getByTestId('patients-view-mode-list'));
        expect(screen.queryByTestId('mobile-patient-cards-list')).toBeNull();
        expect(screen.getByTestId('patients-directory-list-table')).toBeInTheDocument();

        // Chart Number column uses hidden sm:table-cell on small viewports
        const chartHeader = within(screen.getByTestId('patients-directory-list-table')).getAllByRole('columnheader')[1]!;
        expect(chartHeader.className).toContain('hidden sm:table-cell');
        expect(screen.getByTestId('patient-record-btn-101')).toBeVisible();
    });
});
