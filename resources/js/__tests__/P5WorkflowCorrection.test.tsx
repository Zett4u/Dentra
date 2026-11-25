import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ClinicalActionToolbar } from '@/Components/Clinical/ClinicalActionToolbar';
import { PatientEncounterHeader } from '@/Components/Clinical/PatientEncounterHeader';
import StaffDashboard from '@/Pages/Staff/Dashboard';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ href, children, ...props }: any) => (
        <a href={href} {...props}>
            {children}
        </a>
    ),
    router: {
        reload: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: { user: { id: 1, name: 'Staff Member', role: 'staff' } },
            tenant: { id: 1, name: 'Test Clinic', slug: 'test-clinic' },
            branch: { id: 1, name: 'Main Branch', timezone: 'Asia/Manila' },
            effectiveAccess: {
                is_read_only: false,
                modules: { packages: true },
                actions: { canCheckIn: true },
            },
            navigation: { is_read_only: false, sections: [] },
        },
    }),
}));

vi.mock('@/Components/ui/AppShellLayout', () => ({
    AppShellLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

describe('P5 Workflow & Toolbar Corrections', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('disables Edit instead of calling onAddRow when onEdit is omitted, and gates package/appointment actions on completion', () => {
        const onAddRow = vi.fn();
        const onAppointment = vi.fn();
        const onPackageAction = vi.fn();

        render(
            <ClinicalActionToolbar
                isReadOnly={false}
                isEncounterLocked={true}
                isCompleted={true}
                isSaving={false}
                hasUnsavedChanges={false}
                activePackage={null}
                canUsePackages={true}
                hasQueueTicket={true}
                context="dcc"
                onAddRow={onAddRow}
                onAppointment={onAppointment}
                onPackageAction={onPackageAction}
                onSave={vi.fn()}
                onScrollToNotes={vi.fn()}
                onScrollToDocs={vi.fn()}
                onRevert={vi.fn()}
                onNoShow={vi.fn()}
                onComplete={vi.fn()}
            />
        );

        const editBtn = screen.getByTestId('dock-btn-edit') as HTMLButtonElement;
        expect(editBtn.disabled).toBe(true);
        fireEvent.click(editBtn);
        expect(onAddRow).not.toHaveBeenCalled();

        expect((screen.getByTestId('btnCwAppointment') as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByTestId('btnCwAddPackage') as HTMLButtonElement).disabled).toBe(true);
    });

    it('hides Add Package and Add Payment in PatientEncounterHeader when visit is completed', () => {
        render(
            <PatientEncounterHeader
                patient={{
                    id: 10,
                    name: 'Juan Dela Cruz',
                    first_name: 'Juan',
                    last_name: 'Dela Cruz',
                    chart_number: '2026-00010',
                    date_of_birth: '1990-01-01',
                    gender: 'male',
                    contact_number: '09170000000',
                    emergency_contact: null,
                }}
                visit={{
                    id: 55,
                    tenant_id: 1,
                    branch_id: 1,
                    status: 'completed',
                    visit_type: 'consultation',
                    started_at: '2026-11-25T09:00:00Z',
                    completed_at: '2026-11-25T10:00:00Z',
                    chief_complaint: 'Cleaning',
                    notes: null,
                }}
                treatingDoctor={{ id: 2, name: 'Dr. Dan' }}
                activePackage={null}
                canUsePackages={true}
                onPackageAction={vi.fn()}
            />
        );

        expect(screen.queryByTestId('cw-header-btn-add-package')).toBeNull();
        expect(screen.queryByTestId('cw-header-btn-add-payment')).toBeNull();
    });

    it('renders Pending Walk-in Intakes card on Staff Dashboard with Admit to Queue button', () => {
        render(
            <StaffDashboard
                metrics={{ waiting: 0, current: 0, confirmed: 0, done: 0 }}
                queueTickets={[]}
                appointments={[]}
                pendingWalkIns={{
                    unassignedTickets: [],
                    pendingIntakes: [
                        {
                            id: 77,
                            patient_id: 10,
                            patient_name: 'Dela Cruz, Juan',
                            preferred_dentist_user_id: null,
                            preferred_dentist_name: null,
                            arrived_at: '09:15 AM',
                        },
                    ],
                }}
                dentists={[]}
                patientOptions={[]}
                isReadOnly={false}
                canManageQueue={true}
            />
        );

        expect(screen.getByTestId('staff-pending-walkins-card')).toBeDefined();
        expect(screen.getByTestId('staff-admit-intake-77')).toBeDefined();
    });
});
