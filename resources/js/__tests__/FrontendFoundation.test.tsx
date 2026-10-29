import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

// Mock @inertiajs/react Head, Link, and router for isolated component tests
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
            'Tenant: Dentra Manila Dental Center'
        );
        expect(screen.getByTestId('branch-context-badge')).toHaveTextContent(
            'Branch: Makati Flagship Branch'
        );
        expect(screen.getByTestId('role-context-badge')).toHaveTextContent('Role: dentist');
        expect(screen.getByTestId('permitted-capabilities-list')).toHaveTextContent('patients.view');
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

