import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import Workspace, { type WorkspacePageProps as WorkspaceProps } from '@/Pages/Patients/Workspace';
import type { PatientProfileRecord } from '@/types/inertia';

const mockUsePage = vi.fn();

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode; className?: string }) => (
        <a href={href} {...rest}>{children}</a>
    ),
    router: {
        post: vi.fn(),
        visit: vi.fn(),
        reload: vi.fn(),
    },
    usePage: () => mockUsePage(),
}));

vi.mock('@/Components/ui/AppShellLayout', () => ({
    AppShellLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="app-shell">{children}</div>,
}));

vi.mock('@/Pages/Patients/Components/PersistentPatientHeader', () => ({
    PersistentPatientHeader: ({ isReadOnly }: { isReadOnly: boolean }) => (
        <div data-testid="persistent-header" data-readonly={String(isReadOnly)} />
    ),
}));

vi.mock('@/Pages/Patients/Components/Tabs/OverviewTab', () => ({
    OverviewTab: ({ isReadOnly }: { isReadOnly: boolean }) => (
        <div data-testid="overview-tab" data-readonly={String(isReadOnly)} />
    ),
}));

vi.mock('@/Pages/Patients/Components/Tabs/TimelineTab', () => ({
    TimelineTab: () => <div data-testid="timeline-tab" />,
}));

const samplePatient = {
    id: 101,
    chart_number: '2026-00101',
    full_name_formatted: 'Santos, Maria',
    first_name: 'Maria',
    last_name: 'Santos',
    date_of_birth: '1992-05-12',
    gender: 'female',
    appointments: [],
    index_card: [],
    billing: [],
    documents: [],
    packages: [],
    timeline: [],
    medical_alerts: [],
} as unknown as PatientProfileRecord;

describe('Module 3 — Patient Workspace 7-Tab Parity & Read-Only Entitlement Alignment', () => {
    beforeEach(() => {
        cleanup();
        vi.clearAllMocks();
        mockUsePage.mockReturnValue({
            props: {
                auth: { user: { id: 1, name: 'Dr. Test', role: 'doctor' } },
                tenant: { id: 1, name: 'Clinic A', slug: 'clinic-a', role: 'doctor', available_tenants: [] },
                branch: { id: 1, name: 'Main', slug: 'main', role: 'doctor', available_branches: [] },
                subscriptionSummary: { status: 'active', plan_name: 'Pro' },
                effectiveAccess: {
                    is_operational: true,
                    is_read_only: false,
                },
                flash: {},
            },
        });
    });

    it('exposes all 6 canonical patient profile tabs (with unified Clinical Notes & Files) and renders TimelineTab on selection', () => {
        render(<Workspace {...({ patient: samplePatient } as unknown as WorkspaceProps)} />);

        const expectedTabs = ['overview', 'appointments', 'ledger', 'package', 'billing', 'timeline'];
        for (const tabId of expectedTabs) {
            expect(screen.getByTestId(`workspace-tab-${tabId}`)).toBeInTheDocument();
        }
        expect(screen.queryByTestId('workspace-tab-documents')).not.toBeInTheDocument();

        fireEvent.click(screen.getByTestId('workspace-tab-timeline'));
        expect(screen.getByTestId('timeline-tab')).toBeInTheDocument();
    });

    it('enforces read-only mode from effectiveAccess.is_read_only and cancelled subscription status (redirecting legacy documents tab to timeline)', () => {
        mockUsePage.mockReturnValue({
            props: {
                auth: { user: { id: 1, name: 'Dr. Test', role: 'doctor' } },
                tenant: { id: 1, name: 'Clinic A', slug: 'clinic-a', role: 'doctor', available_tenants: [] },
                branch: { id: 1, name: 'Main', slug: 'main', role: 'doctor', available_branches: [] },
                subscriptionSummary: { status: 'cancelled', plan_name: 'Starter' },
                effectiveAccess: {
                    is_operational: false,
                    is_read_only: true,
                },
                flash: {},
            },
        });

        render(<Workspace {...({ patient: samplePatient, activeTab: 'documents' } as unknown as WorkspaceProps)} />);

        expect(screen.getByTestId('persistent-header')).toHaveAttribute('data-readonly', 'true');
        expect(screen.getByTestId('timeline-tab')).toBeInTheDocument();
    });
});
