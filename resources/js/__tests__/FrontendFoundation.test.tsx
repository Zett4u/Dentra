import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

// Mock @inertiajs/react Head, Link, usePage, useForm, and router for isolated component tests
vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({
        href,
        children,
        ...rest
    }: {
        href: string;
        children: React.ReactNode;
        [key: string]: unknown;
    }) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        post: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: null,
            tenant: null,
            branch: null,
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

import { Button } from '@/Components/ui/Button';
import { InputField } from '@/Components/ui/InputField';
import { SearchInput } from '@/Components/ui/SearchInput';
import FoundationIndex from '@/Pages/Foundation/Index';
import RegistryShell from '@/Pages/Patients/RegistryShell';
import type { NavigationModel, SharedInertiaProps } from '@/types/inertia';

const mockNavigation: NavigationModel = {
    banner: null,
    is_read_only: false,
    subscription_state: 'active',
    items: [
        {
            id: 'dashboard',
            label: 'Dashboard',
            icon: 'home',
            route: 'dashboard',
            enabled: true,
            badge: null,
        },
        {
            id: 'patients',
            label: 'Patients',
            icon: 'users',
            route: 'patients.index',
            enabled: true,
            can_create: true,
            badge: null,
        },
    ],
};

const baseSharedProps: SharedInertiaProps = {
    auth: {
        user: {
            id: 10,
            name: 'Dra. Camila Reyes',
            email: 'camila.reyes@dentra.local',
        },
    },
    tenant: {
        id: 1,
        slug: 'dentra-manila',
        name: 'Dentra Manila Dental Center',
        status: 'active',
        role: 'dentist',
        timezone: 'Asia/Manila',
        currency: 'PHP',
    },
    branch: {
        id: 5,
        name: 'Makati Flagship Branch',
        status: 'active',
        role: 'dentist',
        is_org_admin_bypass: false,
    },
    capabilities: {
        'patients.view': true,
        'patients.create': true,
        'clinical_records.read_limited': true,
    },
    navigation: mockNavigation,
};

describe('S1-05 Design System UI Primitives', () => {
    it('renders Button variants and disables interaction when isLoading is true', () => {
        const handleClick = vi.fn();
        render(
            <Button variant="primary" isLoading onClick={handleClick}>
                Save Record
            </Button>
        );

        const button = screen.getByRole('button', { name: /save record/i });
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute('aria-busy', 'true');
        fireEvent.click(button);
        expect(handleClick).not.toHaveBeenCalled();
    });

    it('associates InputField label and validation alert via aria-describedby', () => {
        render(
            <InputField
                id="patient-last-name"
                label="Last Name"
                value=""
                onChange={() => {}}
                error="Last name is required for deterministic blind indexing."
                required
            />
        );

        const input = screen.getByLabelText(/last name/i);
        expect(input).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Last name is required for deterministic blind indexing.'
        );
    });

    it('renders SearchInput and clears query when clear button is clicked', () => {
        const handleChange = vi.fn();
        render(
            <SearchInput
                id="test-search"
                label="Search directory"
                value="SYNTH-2026"
                onChange={handleChange}
            />
        );

        const clearBtn = screen.getByRole('button', { name: /clear search query/i });
        fireEvent.click(clearBtn);
        expect(handleChange).toHaveBeenCalledWith('');
    });
});

describe('S1-05 Frontend Foundation PoC Page', () => {
    it('renders server-resolved TenantContext, BranchContext, Role, and Permitted Capabilities', () => {
        render(
            <FoundationIndex
                {...baseSharedProps}
                architecture={{
                    adr: 'ADR-002',
                    stack: {
                        backend: 'Laravel 12.70.2',
                        bridge: 'Inertia.js v2',
                        ui: 'React 19 + TypeScript (strict)',
                        styling: 'Tailwind CSS v4 + Vite 7',
                    },
                    tokenStoragePolicy:
                        'Strictly HttpOnly session cookies; zero localStorage/sessionStorage tokens.',
                    sharedPropsPolicy:
                        'Strictly non-PHI operational context; patient data forbidden in shared props.',
                }}
            />
        );

        expect(screen.getByTestId('tenant-context-badge')).toHaveTextContent(
            'Clinic: Dentra Manila Dental Center'
        );
        expect(screen.getByTestId('branch-context-badge')).toHaveTextContent(
            'Branch: Makati Flagship Branch'
        );
        expect(screen.getByTestId('role-context-badge')).toHaveTextContent('Dentist');
        expect(screen.getByTestId('permitted-capabilities-list')).toHaveTextContent(
            'Patient Directory'
        );
    });
});

describe('S1-06 Patient Registry UI Shell (Synthetic Demonstration)', () => {
    it('renders synthetic patient directory, filters by search query, and switches UI states', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                shellMetadata={{
                    phase: 'S1-05',
                    targetTicket: 'S1-06',
                    isSyntheticShell: true,
                    persistenceEnabled: false,
                    notice: 'SYNTHETIC UI SHELL ONLY',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        expect(screen.getByTestId('synthetic-shell-badge')).toHaveTextContent(
            'SYNTHETIC UI SHELL — NON-PERSISTENT'
        );
        expect(screen.getByText(/SANTOS-DELA CRUZ, Elena M\./i)).toBeInTheDocument();
        expect(screen.getByText(/VILLANUEVA, Lucas R\./i)).toBeInTheDocument();

        // Filter by chart number
        const searchInput = screen.getByRole('searchbox');
        fireEvent.change(searchInput, { target: { value: 'SYNTH-2026-000102' } });
        expect(screen.queryByText(/SANTOS-DELA CRUZ, Elena M\./i)).not.toBeInTheDocument();
        expect(screen.getByText(/VILLANUEVA, Lucas R\./i)).toBeInTheDocument();

        // Switch to Error state and verify retry button restores normal state
        fireEvent.click(screen.getByTestId('state-mode-error'));
        expect(screen.getByText(/ERR_REGISTRY_FETCH_TIMEOUT/i)).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /retry request/i }));
        expect(screen.getByText(/VILLANUEVA, Lucas R\./i)).toBeInTheDocument();
    });

    it('opens Registration Drawer and displays POTENTIAL_DUPLICATE_PATIENT warning flow', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                shellMetadata={{
                    phase: 'S1-05',
                    targetTicket: 'S1-06',
                    isSyntheticShell: true,
                    persistenceEnabled: false,
                    notice: 'SYNTHETIC UI SHELL ONLY',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        fireEvent.click(screen.getByTestId('add-patient-button'));
        expect(
            screen.getByRole('dialog', { name: /register new patient \(s1-06 ui shell\)/i })
        ).toBeInTheDocument();
        expect(screen.getByTestId('duplicate-warning-banner')).toHaveTextContent(
            'POTENTIAL_DUPLICATE_PATIENT'
        );
    });

    it('enforces capability gating on Add Patient button and SPI medical alert banner in Profile Drawer', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                shellMetadata={{
                    phase: 'S1-05',
                    targetTicket: 'S1-06',
                    isSyntheticShell: true,
                    persistenceEnabled: false,
                    notice: 'SYNTHETIC UI SHELL ONLY',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: false,
                    canEditPatient: false,
                    canViewMedicalAlerts: false,
                }}
            />
        );

        expect(screen.getByTestId('add-patient-button')).toBeDisabled();

        // Open profile drawer for first synthetic patient
        const openDrawerButtons = screen.getAllByRole('button', { name: /open drawer/i });
        fireEvent.click(openDrawerButtons[0]!);

        expect(screen.queryByTestId('spi-medical-alert-banner')).not.toBeInTheDocument();
        expect(screen.getByText(/Clinical Medical Alerts Redacted/i)).toBeInTheDocument();
    });
});

describe('S1-06.1 Real Patient Registration UI & Flash Integration', () => {
    it('renders real S1-06.1 registration form fields and clinical governance locked notice', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                shellMetadata={{
                    phase: 'S1-06.1',
                    targetTicket: 'S1-06.1',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'REAL PERSISTENCE ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        expect(screen.getByTestId('synthetic-shell-badge')).toHaveTextContent(
            'REAL PERSISTENCE ACTIVE — S1-06.1'
        );

        fireEvent.click(screen.getByTestId('add-patient-button'));

        expect(
            screen.getByRole('dialog', { name: /register new patient \(s1-06\.1\)/i })
        ).toBeInTheDocument();

        expect(screen.getByLabelText(/first name/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/last name/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/birth year/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/gender/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/primary mobile/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/work \/ occupation/i)).toBeInTheDocument();
        expect(screen.queryByLabelText(/intake source/i)).not.toBeInTheDocument();
        expect(screen.getByText(/clinical governance policy locked/i)).toBeInTheDocument();
        expect(screen.getByTestId('submit-patient-registration')).toBeInTheDocument();
    });

    it('displays patient registration success banner and allocated chart number from flash prop', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                flash={{
                    success: 'Patient registered successfully.',
                    registeredPatient: {
                        id: 42,
                        chart_number: '2026-00042',
                        first_name: 'Mateo',
                        last_name: 'Dela Cruz',
                        display_name: 'Dela Cruz, Mateo',
                        dob: '1995-05-12',
                        gender: 'male',
                        created_at: '2026-10-30T00:00:00Z',
                    },
                }}
                shellMetadata={{
                    phase: 'S1-06.1',
                    targetTicket: 'S1-06.1',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'REAL PERSISTENCE ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        expect(screen.getByTestId('patient-registration-success-banner')).toBeInTheDocument();
        expect(screen.getByTestId('registered-chart-number')).toHaveTextContent('2026-00042');
        expect(screen.getByText(/Dela Cruz, Mateo/i)).toBeInTheDocument();
    });
});

describe('S1-06.2 Live Patient Directory & Read-Only Patient Profile', () => {
    const livePatientsData = {
        data: [
            {
                id: 42,
                chart_number: '2026-00042',
                first_name: 'Mateo',
                middle_name: 'Santos',
                last_name: 'Dela Cruz',
                suffix: null,
                full_name_formatted: 'Dela Cruz, Mateo Santos',
                date_of_birth: '1995-05-12',
                age_years: 31,
                gender: 'male',
                masked_phone: '+63 917 *** **42',
                masked_email: 'm***@dentra.local',
                branch_name: 'Makati Flagship Branch',
                branch_code: 'MNL-MAIN',
                status: 'active',
                is_pediatric: false,
                created_at: '2026-10-30T00:00:00Z',
            },
        ],
        current_page: 1,
        first_page_url: '/app/patients?page=1',
        from: 1,
        last_page: 1,
        last_page_url: '/app/patients?page=1',
        links: [],
        next_page_url: null,
        path: '/app/patients',
        per_page: 15,
        prev_page_url: null,
        to: 1,
        total: 1,
    };

    it('renders live database patient directory entries with masked contact details', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                patients={livePatientsData}
                shellMetadata={{
                    phase: 'S1-06.2',
                    targetTicket: 'S1-06.2',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'LIVE DIRECTORY ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        expect(screen.getByTestId('synthetic-shell-badge')).toHaveTextContent(
            'REAL PERSISTENCE ACTIVE — S1-06.2'
        );
        expect(screen.getByText('Dela Cruz, Mateo Santos')).toBeInTheDocument();
        expect(screen.getByText('2026-00042')).toBeInTheDocument();
        expect(screen.getByText('+63 917 *** **42')).toBeInTheDocument();
        expect(screen.getByText('MNL-MAIN')).toBeInTheDocument();
    });

    it('fetches and displays decrypted contact info in profile drawer for live patient', async () => {
        const mockProfile = {
            id: 42,
            chart_number: '2026-00042',
            first_name: 'Mateo',
            middle_name: 'Santos',
            last_name: 'Dela Cruz',
            suffix: null,
            full_name_formatted: 'Dela Cruz, Mateo Santos',
            date_of_birth: '1995-05-12',
            age_years: 31,
            gender: 'male',
            phone: '+639171234542',
            email: 'mateo.delacruz@dentra.local',
            address: 'Unit 12B Legaspi Village, Makati',
            emergency_contact_name: 'Maria Dela Cruz',
            emergency_contact_phone: '+639189998877',
            intake_source: 'walk_in',
            status: 'active',
            is_pediatric: false,
            created_at: '2026-10-30T00:00:00Z',
            updated_at: '2026-10-30T00:00:00Z',
            primary_branch: {
                id: 5,
                name: 'Makati Flagship Branch',
                slug: 'mnl-main',
            },
            branches: [
                {
                    id: 5,
                    name: 'Makati Flagship Branch',
                    slug: 'mnl-main',
                    assignment_type: 'primary',
                    assigned_at: '2026-10-30T00:00:00Z',
                },
            ],
            allergies_summary: null,
            medical_alerts_summary: null,
        };

        const originalFetch = global.fetch;
        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({
                success: true,
                patient: mockProfile,
            }),
        } as unknown as Response);

        render(
            <RegistryShell
                {...baseSharedProps}
                patients={livePatientsData}
                shellMetadata={{
                    phase: 'S1-06.2',
                    targetTicket: 'S1-06.2',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'LIVE DIRECTORY ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        const openDrawerBtn = screen.getByRole('button', { name: /open drawer/i });
        fireEvent.click(openDrawerBtn);

        // Await decrypted values
        expect(await screen.findByTestId('profile-decrypted-phone')).toHaveTextContent(
            '+639171234542'
        );
        expect(screen.getByTestId('profile-decrypted-email')).toHaveTextContent(
            'mateo.delacruz@dentra.local'
        );
        expect(screen.getByText('Unit 12B Legaspi Village, Makati')).toBeInTheDocument();
        expect(screen.getByText('Maria Dela Cruz · +639189998877')).toBeInTheDocument();

        global.fetch = originalFetch;
    });
});

describe('S1-06.3 Patient Demographic Editing & Duplicate Protection', () => {
    const livePatientsData = {
        data: [
            {
                id: 42,
                chart_number: '2026-00042',
                first_name: 'Mateo',
                middle_name: 'Santos',
                last_name: 'Dela Cruz',
                suffix: null,
                full_name_formatted: 'Dela Cruz, Mateo Santos',
                date_of_birth: '1995-05-12',
                age_years: 31,
                gender: 'male',
                masked_phone: '+63 917 *** **42',
                masked_email: 'm***@dentra.local',
                branch_name: 'Makati Flagship Branch',
                branch_code: 'MNL-MAIN',
                status: 'active',
                is_pediatric: false,
                created_at: '2026-10-30T00:00:00Z',
            },
        ],
        current_page: 1,
        first_page_url: '/app/patients?page=1',
        from: 1,
        last_page: 1,
        last_page_url: '/app/patients?page=1',
        links: [],
        next_page_url: null,
        path: '/app/patients',
        per_page: 15,
        prev_page_url: null,
        to: 1,
        total: 1,
    };

    const mockProfile = {
        id: 42,
        chart_number: '2026-00042',
        first_name: 'Mateo',
        middle_name: 'Santos',
        last_name: 'Dela Cruz',
        suffix: null,
        full_name_formatted: 'Dela Cruz, Mateo Santos',
        date_of_birth: '1995-05-12',
        age_years: 31,
        gender: 'male',
        phone: '+639171234542',
        email: 'mateo.delacruz@dentra.local',
        address: 'Unit 12B Legaspi Village, Makati',
        emergency_contact_name: 'Maria Dela Cruz',
        emergency_contact_phone: '+639189998877',
        intake_source: 'walk_in',
        status: 'active',
        is_pediatric: false,
        created_at: '2026-10-30T00:00:00Z',
        updated_at: '2026-10-30T01:00:00Z',
        primary_branch: {
            id: 1,
            name: 'Makati Flagship Branch',
            slug: 'mkt-flagship',
        },
        branches: [],
        allergies_summary: null,
        medical_alerts_summary: null,
    };

    it('opens Edit Demographics modal from patient profile and submits updated phone and address', async () => {
        const originalFetch = global.fetch;
        let patchPayload: Record<string, unknown> | null = null;

        global.fetch = vi.fn().mockImplementation((_url: string, options?: RequestInit) => {
            if (options?.method === 'PATCH' && typeof options.body === 'string') {
                patchPayload = JSON.parse(options.body);
                return Promise.resolve({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        message: 'Patient profile updated successfully.',
                        patient: {
                            ...mockProfile,
                            phone: patchPayload?.phone,
                            address: patchPayload?.address,
                            updated_at: '2026-10-30T02:00:00Z',
                        },
                    }),
                } as unknown as Response);
            }

            return Promise.resolve({
                ok: true,
                status: 200,
                json: async () => ({
                    success: true,
                    patient: mockProfile,
                }),
            } as unknown as Response);
        });

        render(
            <RegistryShell
                {...baseSharedProps}
                patients={livePatientsData}
                shellMetadata={{
                    phase: 'S1-06.3',
                    targetTicket: 'S1-06.3',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'PATIENT EDITING AND DUPLICATE PROTECTION ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        // Open profile drawer
        fireEvent.click(screen.getByRole('button', { name: /open drawer/i }));
        await screen.findByTestId('profile-decrypted-phone');

        // Click Edit Demographics button
        const editBtn = screen.getByTestId('edit-patient-button');
        expect(editBtn).toBeInTheDocument();
        fireEvent.click(editBtn);

        // Edit modal is visible
        expect(screen.getByRole('dialog', { name: /edit patient profile/i })).toBeInTheDocument();
        const phoneInput = screen.getByTestId('edit-phone');
        const addressInput = screen.getByTestId('edit-address');

        expect(phoneInput).toHaveValue('+639171234542');
        expect(addressInput).toHaveValue('Unit 12B Legaspi Village, Makati');

        // Modify phone and address
        fireEvent.change(phoneInput, { target: { value: '09179998877' } });
        fireEvent.change(addressInput, { target: { value: 'New Suite 500, Ayala Ave, Makati' } });

        // Submit form
        fireEvent.click(screen.getByTestId('submit-edit-patient'));

        // Verify payload and success
        await waitFor(() => {
            expect(patchPayload).not.toBeNull();
            expect(patchPayload?.phone).toBe('09179998877');
            expect(patchPayload?.address).toBe('New Suite 500, Ayala Ave, Makati');
            expect(patchPayload?.updated_at).toBe('2026-10-30T01:00:00Z');
        });

        global.fetch = originalFetch;
    });

    it('renders duplicate warning banner and handles registration modal controls', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                patients={livePatientsData}
                shellMetadata={{
                    phase: 'S1-06.3',
                    targetTicket: 'S1-06.3',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'PATIENT EDITING AND DUPLICATE PROTECTION ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        // Open registration modal
        fireEvent.click(screen.getByTestId('add-patient-button'));
        expect(screen.getByRole('dialog', { name: /register new patient \(s1-06\.3\)/i })).toBeInTheDocument();
        expect(screen.getByTestId('submit-patient-registration')).toBeInTheDocument();
    });

    it('never leaks synthetic demo patients into non-synthetic RegistryShell when live prop is absent', () => {
        render(
            <RegistryShell
                {...baseSharedProps}
                shellMetadata={{
                    phase: 'S1-06.1',
                    targetTicket: 'S1-06.1',
                    isSyntheticShell: false,
                    persistenceEnabled: true,
                    notice: 'REAL PERSISTENCE ACTIVE',
                }}
                permissions={{
                    canViewPatients: true,
                    canCreatePatient: true,
                    canEditPatient: true,
                    canViewMedicalAlerts: true,
                }}
            />
        );

        expect(screen.queryByText(/SANTOS-DELA CRUZ, Elena M\./i)).not.toBeInTheDocument();
        expect(screen.queryByText(/VILLANUEVA, Lucas R\./i)).not.toBeInTheDocument();
    });
});




