import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AdminDashboard from '@/Pages/Admin/Dashboard';
import AdminStaff from '@/Pages/Admin/Staff';
import AdminSchedules from '@/Pages/Admin/Schedules';
import AdminReports from '@/Pages/Admin/Reports';
import FoundationIndex from '@/Pages/Foundation/Index';
import AdminRoles from '@/Pages/Admin/Roles';
import AdminBranches from '@/Pages/Admin/Branches';
import AdminExports from '@/Pages/Admin/Exports';
import AdminPreferences from '@/Pages/Admin/Preferences';
import AdminDoctors from '@/Pages/Admin/Doctors';
import { ClinicOnboardingWizard } from '@/Components/Admin/ClinicOnboardingWizard';
import { DentistScheduleModal } from '@/Components/Admin/DentistScheduleModal';
import {
    DEFAULT_SCHEDULE,
    type DashboardOverviewData,
    type FoundationDentist,
    type OnboardingProgressData,
    type ReportsWorkspaceData,
    type SeatGovernanceProps,
} from '@/Components/Admin/types';
import type { EffectiveAccessProjection } from '@/types/inertia';

const routerGetMock = vi.fn();
const routerReloadMock = vi.fn();

const mockSharedPageProps = {
    auth: {
        user: {
            id: 1,
            name: 'Dr. Victoria Dominguez',
            email: 'owner@apexdental.ph',
            role: 'org_owner',
            status: 'active',
        },
    },
    tenant: {
        id: 10,
        name: 'Apex Dental Group',
        slug: 'apex-dental',
        status: 'active',
        role: 'org_owner',
        timezone: 'Asia/Manila',
        currency: 'PHP',
    },
    branch: {
        id: 20,
        name: 'Makati Flagship',
        status: 'active',
        role: 'branch_admin',
        is_org_admin_bypass: true,
    },
    capabilities: {
        'patients.view': true,
        'billing.view': true,
        'queue.view': true,
        'reports.view': true,
        'team.manage': true,
        'branches.manage': true,
    },
    navigation: {
        banner: null,
        is_read_only: false,
        subscription_state: 'active',
        items: [
            { id: 'dashboard', label: 'Dashboard', route: '/app/foundation', icon: 'bi-speedometer2', enabled: true, badge: null },
            { id: 'admin-team', label: 'Team & Users', route: '/app/admin/team', icon: 'bi-people-fill', enabled: true, badge: null },
            { id: 'admin-doctors', label: 'Doctors & Schedules', route: '/app/admin/doctors', icon: 'bi-person-badge-fill', enabled: true, badge: null },
            { id: 'admin-branches', label: 'Branches', route: '/app/admin/branches', icon: 'bi-building-fill', enabled: true, badge: null },
            { id: 'admin-exports', label: 'Data Exports', route: '/app/admin/exports', icon: 'bi-cloud-arrow-down-fill', enabled: true, badge: null },
        ],
    },
    effectiveAccess: {
        subscription_state: 'active',
        plan_code: 'dentra_pro',
        entitlements: ['standard_operations', 'patient_management', 'appointments', 'billing', 'clinic_billing', 'queue', 'data_export'],
        role: 'org_owner',
        branch_role: 'branch_admin',
        is_workforce: true,
        is_admin: true,
        is_verified_dentist: false,
        is_operational: true,
        is_read_only: false,
        can_export: true,
        can_renew: false,
        canRead: true,
        canCreate: true,
        canUpdate: true,
        canSend: true,
        canVoid: true,
        actions: {} as EffectiveAccessProjection['actions'],
        modules: {
            dashboard: true,
            reception: true,
            dcc: true,
            calendar: true,
            follow_up: true,
            patients: true,
            packages: true,
            billing: true,
            admin: true,
            audit: true,
        },
    },
};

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
        get: (...args: unknown[]) => routerGetMock(...args),
        reload: (...args: unknown[]) => routerReloadMock(...args),
        visit: vi.fn(),
    },
    usePage: () => ({
        props: mockSharedPageProps,
    }),
}));

const sampleSeatGovernance: SeatGovernanceProps = {
    plan_code: 'dentra_pro',
    subscription_state: 'active',
    grace_period_ends_at: null,
    expires_at: '2027-01-13T00:00:00Z',
    subscription_version: 5,
    max_users: 25,
    used_users: 5,
    pending_invitations: 1,
    reserved_seats: 6,
    max_doctors: 10,
    used_doctors: 2,
    pending_doctor_invitations: 0,
    reserved_doctor_seats: 2,
    max_branches: 5,
    used_branches: 2,
    delegable_capabilities: [
        { key: 'patients.create', label: 'Register New Patients', group: 'Patient Registry' },
    ],
    role_permission_matrix: [
        {
            category: 'Patient Registration',
            org_owner: 'Full',
            admin: 'Full',
            branch_admin: 'Branch',
            doctor_verified: 'Branch',
            doctor_unverified: 'View Only',
            receptionist: 'Branch',
            dental_assistant: 'View Only',
            administrative_staff: 'Branch',
        },
    ],
};

const sampleDashboard: DashboardOverviewData = {
    generated_at: '2026-11-11T10:00:00Z',
    today_label: 'Nov 11, 2026',
    timezone: 'Asia/Manila',
    scope: {
        mode: 'branch',
        branch_id: 20,
        branch_name: 'Makati Flagship',
        branch_ids: [20],
        can_toggle_tenant_scope: true,
    },
    appointments: {
        today_total: 8,
        confirmed: 5,
        pending_confirmation: 2,
        in_clinic: 1,
        completed: 0,
        cancelled_or_no_show: 0,
        upcoming_7_days: 14,
    },
    queue: {
        entitled: true,
        waiting: 3,
        in_consultation: 1,
        completed_today: 4,
        cancelled_today: 0,
        walk_ins_today: 2,
        active_tickets: 4,
    },
    doctors_and_staff: {
        active_doctors: 2,
        verified_doctors: 1,
        unverified_doctors: 1,
        available_doctors_now: 1,
        busy_or_on_break_doctors: 0,
        on_leave_today_doctors: 0,
        active_staff: 2,
        active_admins: 1,
        total_active_in_scope: 5,
        preview: [
            {
                user_id: 11,
                name: 'Dr. Elena Lim',
                specialization: 'Orthodontics',
                is_verified: true,
                verification_status: 'verified',
                queue_status: 'available',
                chair_assignment: 'Chair 1',
            },
        ],
    },
    collections: {
        entitled: true,
        currency: 'PHP',
        today_collected: 12500,
        today_transactions_count: 3,
        month_collected: 98400,
        outstanding_balance: 7200,
        open_invoices_count: 2,
    },
    follow_ups: {
        pending_total: 6,
        overdue: 2,
        due_today: 1,
        unconfirmed_appointments: 3,
    },
    alerts: [
        {
            id: 'unverified-doctors',
            severity: 'warning',
            title: '1 Doctor(s) Awaiting PRC Verification',
            description: 'Review credentials before chairside scheduling.',
            action_label: 'Review Credentials',
            href: '/app/admin/doctors',
        },
    ],
    recent_activity: [
        {
            id: 99,
            action: 'branch.created',
            summary: 'New operational branch provisioned',
            actor_name: 'Victoria Dominguez',
            resource_type: 'branch',
            occurred_at: '2026-11-11T09:15:00Z',
        },
    ],
};

describe('Clinic Admin Dashboard & Modular Pages', () => {
    beforeEach(() => {
        routerGetMock.mockClear();
        routerReloadMock.mockClear();
    });

    it('renders dedicated Clinic Admin Dashboard metrics, modular nav links, and removes Foundation POC and UI System', () => {
        render(
            <FoundationIndex
                {...mockSharedPageProps}
                isAdmin={true}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: true,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_export_data: true,
                }}
                dashboard={sampleDashboard}
                branches={[
                    { id: 20, name: 'Makati Flagship', slug: 'makati', status: 'active', address: 'Makati', phone: '123', operating_hours: '9-6', memberships_count: 4 },
                    { id: 21, name: 'BGC Satellite', slug: 'bgc', status: 'active', address: 'BGC', phone: '456', operating_hours: '10-7', memberships_count: 2 },
                ]}
                seatGovernance={sampleSeatGovernance}
            />
        );

        expect(screen.getAllByRole('heading', { name: /(Admin Overview|Clinic Admin Dashboard)/i }).length).toBeGreaterThanOrEqual(1);
        expect(screen.queryByText(/Foundation POC/i)).toBeNull();
        expect(screen.queryByText(/UI System/i)).toBeNull();

        expect(screen.getByTestId('card-appointments-summary')).toHaveTextContent('8');
        expect(screen.getByTestId('card-queue-summary')).toHaveTextContent('4');
        expect(screen.getByTestId('card-collections-summary')).toHaveTextContent('12,500.00');
        expect(screen.getByTestId('card-followups-summary')).toHaveTextContent('6');
        expect(screen.getByTestId('card-doctors-summary')).toHaveTextContent('Dr. Elena Lim');
        expect(screen.getByTestId('card-admin-alerts')).toHaveTextContent('1 Doctor(s) Awaiting PRC Verification');
        expect(screen.getByTestId('card-recent-activity')).toHaveTextContent('New operational branch provisioned');

        // Assert zero horizontal fake tab strip duplicating sidebar
        expect(screen.queryByTestId('tab-team')).toBeNull();
        expect(screen.queryByTestId('tab-dashboard')).toBeNull();

        // Sidebar links point to real independent Admin routes (with unified Workforce Management)
        expect(document.querySelector('a[data-sidebar-id="dashboard"]')?.getAttribute('href')).toBe('/app/admin');
        expect(document.querySelector('a[data-sidebar-id="admin-workforce"]')?.getAttribute('href')).toBe('/app/admin/workforce');
        expect(document.querySelector('a[data-sidebar-id="admin-team"]')).toBeNull();
        expect(document.querySelector('a[data-sidebar-id="admin-doctors"]')).toBeNull();
        expect(document.querySelector('a[data-sidebar-id="admin-schedules"]')).toBeNull();
        expect(document.querySelector('a[data-sidebar-id="admin-branches"]')?.getAttribute('href')).toBe('/app/admin/branches');
        expect(document.querySelector('a[data-sidebar-id="admin-roles"]')).toBeNull();
        expect(document.querySelector('a[data-sidebar-id="admin-reports"]')?.getAttribute('href')).toBe('/app/admin/reports');
        expect(document.querySelector('a[data-sidebar-id="admin-exports"]')?.getAttribute('href')).toBe('/app/admin/exports');
        expect(document.querySelector('a[data-sidebar-id="admin-settings"]')?.getAttribute('href')).toBe('/app/admin/settings');
        expect(document.querySelector('a[data-sidebar-id="audit-logs"]')?.getAttribute('href')).toBe('/app/audit-logs');

        // Scope switcher delegates to canonical /app/admin route with scope=tenant
        fireEvent.click(screen.getByTestId('scope-btn-tenant'));
        expect(routerGetMock).toHaveBeenCalledWith(
            '/app/admin',
            { scope: 'tenant' },
            expect.objectContaining({ preserveState: true, preserveScroll: true })
        );
    });

    it('shows explicit error state instead of fake zeros when dashboard data fails to load', () => {
        render(
            <AdminDashboard
                {...mockSharedPageProps}
                dashboard={null}
                branches={[]}
                seatGovernance={sampleSeatGovernance}
            />
        );
        expect(screen.getByTestId('dashboard-data-error')).toBeInTheDocument();
        expect(screen.queryByTestId('card-collections-summary')).toBeNull();
    });

    it('gates Starter plan queue/collections and hides write actions in expired read-only mode', () => {
        render(
            <AdminDashboard
                {...mockSharedPageProps}
                effectiveAccess={{
                    ...mockSharedPageProps.effectiveAccess,
                    subscription_state: 'expired',
                    plan_code: 'clinic-starter',
                    is_operational: false,
                    is_read_only: true,
                    can_export: true,
                    canCreate: false,
                    canUpdate: false,
                }}
                adminPermissions={{
                    can_manage_team: false,
                    can_invite_staff: false,
                    can_verify_doctors: false,
                    can_create_branches: false,
                    can_edit_branches: false,
                    can_toggle_branches: false,
                    can_manage_preferences: false,
                    can_export_data: true,
                }}
                dashboard={{
                    ...sampleDashboard,
                    scope: { ...sampleDashboard.scope, can_toggle_tenant_scope: false },
                    queue: { ...sampleDashboard.queue, entitled: false },
                    collections: { ...sampleDashboard.collections, entitled: false },
                }}
                branches={[{ id: 20, name: 'Makati Flagship', slug: 'makati', status: 'active', address: null, phone: null, operating_hours: '9-6', memberships_count: 2 }]}
                seatGovernance={{ ...sampleSeatGovernance, plan_code: 'clinic-starter', subscription_state: 'expired' }}
            />
        );

        expect(screen.getByTestId('admin-readonly-banner')).toBeInTheDocument();
        expect(screen.queryByTestId('btn-invite-team-member')).toBeNull();
        expect(screen.queryByTestId('btn-add-branch')).toBeNull();
        expect(screen.queryByTestId('scope-btn-tenant')).toBeNull();
        expect(screen.getAllByText(/Pro Plan Feature/i)).toHaveLength(2);
    });

    it('renders safe capability overview without admin metrics for non-admin staff', () => {
        render(
            <FoundationIndex
                {...mockSharedPageProps}
                tenant={{ ...mockSharedPageProps.tenant, role: 'staff' }}
                branch={{ ...mockSharedPageProps.branch, role: 'staff' }}
                isAdmin={false}
                dashboard={null}
            />
        );

        expect(screen.getAllByRole('heading', { name: 'Practice Workspace & Role Summary' }).length).toBeGreaterThanOrEqual(1);
        expect(screen.queryByTestId('admin-dashboard-overview')).toBeNull();
        expect(screen.queryByTestId('card-collections-summary')).toBeNull();
    });

    it('renders dedicated modular Admin pages (Staff, Schedules, Reports, Roles, Branches, Exports) cleanly', () => {
        const perms = {
            can_manage_team: true,
            can_invite_staff: true,
            can_verify_doctors: true,
            can_create_branches: true,
            can_edit_branches: true,
            can_toggle_branches: true,
            can_manage_preferences: true,
            can_manage_roles: true,
            can_manage_schedules: true,
            can_view_reports: true,
            can_export_data: true,
        };

        const sampleBranches = [
            { id: 20, name: 'Makati Flagship', slug: 'makati', status: 'active' as const, address: 'Makati', phone: '123', operating_hours: '9-6', memberships_count: 4 },
        ];

        const { unmount: unmountStaff } = render(
            <AdminStaff
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                branches={sampleBranches}
                members={[{
                    user_id: 3,
                    name: 'Camille Reception',
                    email: 'camille@clinic.ph',
                    tenant_role: 'staff',
                    staff_category: 'receptionist',
                    status: 'active',
                    assigned_branch_ids: [20],
                }]}
                invitations={[]}
            />
        );
        expect(screen.getByTestId('team-members-table')).toHaveTextContent('Camille Reception');
        fireEvent.click(screen.getByTestId('staff-view-matrix'));
        expect(screen.getByTestId('staff-branch-matrix-table')).toBeInTheDocument();
        unmountStaff();

        const { unmount: unmountSchedules } = render(
            <AdminSchedules
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                branches={sampleBranches}
                dentists={[]}
                scheduleSummary={{
                    today: '2026-11-12',
                    timezone: 'Asia/Manila',
                    total_doctors: 0,
                    configured_branch_schedules: 0,
                    on_leave_today_count: 0,
                    upcoming_appointments_total: 0,
                }}
            />
        );
        expect(screen.getByTestId('empty-schedules-state')).toBeInTheDocument();
        unmountSchedules();

        const sampleReports: ReportsWorkspaceData = {
            generated_at: '2026-11-12T08:00:00+08:00',
            currency: 'PHP',
            overview: sampleDashboard,
            branch_breakdown: [
                {
                    branch_id: 20,
                    branch_name: 'Makati Flagship',
                    status: 'active',
                    today_appointments: 8,
                    active_queue: 4,
                    month_collected: 145000,
                    outstanding_balance: 3200,
                    pending_follow_ups: 6,
                    active_workforce: 5,
                },
            ],
            notification_health: { sent_30d: 18, failed_30d: 0 },
            entitlements: { has_billing: true, has_queue: true, can_export_data: true },
        };
        const { unmount: unmountReports } = render(
            <AdminReports
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                branches={sampleBranches}
                reports={sampleReports}
                exports={[]}
            />
        );
        expect(screen.getByTestId('reports-branch-table')).toHaveTextContent('Makati Flagship');
        unmountReports();

        const { unmount: unmountRoles } = render(
            <AdminRoles {...mockSharedPageProps} adminPermissions={perms} seatGovernance={sampleSeatGovernance} />
        );
        expect(screen.getByTestId('roles-permissions-matrix')).toHaveTextContent('Patient Registration');
        unmountRoles();

        const { unmount: unmountBranches } = render(
            <AdminBranches
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                branches={sampleBranches}
            />
        );
        expect(screen.getByTestId('branches-table')).toHaveTextContent('Makati Flagship');
        unmountBranches();

        render(
            <AdminExports
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                exports={[{ id: 55, status: 'completed', checksum: 'abcdef123456', file_size_bytes: 4096, created_at: '2026-11-11T09:00:00Z', completed_at: '2026-11-11T09:01:00Z', download_url: '/app/foundation/exports/55/download' }]}
            />
        );
        expect(screen.getByTestId('exports-table')).toHaveTextContent(/completed/i);
    });

    it('renders clinic profile editing, logo removal control, wizard readiness separation, staff pagination, doctor review standing, and schedule controls', () => {
        const perms = {
            can_manage_team: true,
            can_invite_staff: true,
            can_verify_doctors: true,
            can_create_branches: true,
            can_edit_branches: true,
            can_toggle_branches: true,
            can_manage_preferences: true,
            can_manage_roles: true,
            can_manage_schedules: true,
            can_view_reports: true,
            can_export_data: true,
        };

        const { unmount: unmountPrefs } = render(
            <AdminPreferences
                {...mockSharedPageProps}
                tenant={{ ...mockSharedPageProps.tenant, logo_url: '/storage/tenants/10/logo.png' } as any}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                clinicSettings={{
                    name: 'Apex Dental Group',
                    reply_to_email: 'hello@apexdental.ph',
                    timezone: 'Asia/Manila',
                    currency: 'PHP',
                    operations_mode: 'team_based' as const,
                }}
            />
        );
        expect(screen.getByTestId('input-clinic-name')).toHaveValue('Apex Dental Group');
        expect(screen.queryByTestId('select-clinic-timezone')).toBeNull();
        expect(screen.getByTestId('select-clinic-currency')).toBeInTheDocument();
        expect(screen.getByTestId('btn-remove-logo')).toBeInTheDocument();
        expect(screen.queryByText('Default Clinical Chart View')).not.toBeInTheDocument();
        unmountPrefs();

        const onboarding: OnboardingProgressData = {
            completed_count: 3,
            total_steps: 7,
            completion_percent: 43,
            is_complete: false,
            admin_setup_complete: false,
            clinical_readiness_complete: false,
            readiness_status_label: 'Setup in progress — verified practitioner schedule required',
            steps: [
                {
                    id: 'profile',
                    title: 'Clinic Profile & Operations',
                    description: 'Save clinic display name, timezone, currency, and clinical preferences.',
                    is_completed: false,
                    is_blocked: false,
                    missing_reason: 'Clinic identity & operations profile has not been saved yet.',
                    cta_href: '/app/admin/preferences',
                    cta_label: 'Configure Preferences',
                },
                {
                    id: 'schedules',
                    title: 'Configure Doctor Schedules',
                    description: 'Set working days, shift hours, lunch breaks, and branch roster.',
                    is_completed: false,
                    is_blocked: true,
                    blocked_reason: 'Blocked: Verify at least one active practitioner first.',
                    cta_href: '/app/admin/schedules',
                    cta_label: 'Configure Schedules',
                },
            ],
        };
        const { unmount: unmountWizard } = render(
            <ClinicOnboardingWizard onboarding={onboarding} clinicName="Apex Dental Group" />
        );
        expect(screen.getByTestId('wizard-admin-setup-badge')).toBeInTheDocument();
        expect(screen.getByTestId('wizard-clinical-readiness-badge')).toBeInTheDocument();
        expect(screen.getByTestId('wizard-step-reason-schedules')).toHaveTextContent(/Verify at least one active practitioner first/i);
        unmountWizard();

        const multiBranches = [
            { id: 20, name: 'Makati Flagship', slug: 'makati', status: 'active' as const, address: 'Makati', phone: '123', operating_hours: '9-6', memberships_count: 12 },
            { id: 21, name: 'BGC Annex', slug: 'bgc', status: 'active' as const, address: 'BGC', phone: '456', operating_hours: '9-6', memberships_count: 4 },
            { id: 22, name: 'Ortigas Hub', slug: 'ortigas', status: 'active' as const, address: 'Ortigas', phone: '789', operating_hours: '9-6', memberships_count: 3 },
        ];
        const manyMembers = Array.from({ length: 12 }, (_, idx) => ({
            user_id: idx + 1,
            name: `Member ${idx + 1}`,
            email: `member${idx + 1}@clinic.ph`,
            tenant_role: idx === 0 ? 'org_owner' : 'staff',
            staff_category: idx === 0 ? null : 'receptionist',
            status: 'active' as const,
            is_oidc_only: idx === 0,
            assigned_branch_ids: idx === 0 ? [20, 21, 22] : [20],
        }));
        const { unmount: unmountPagedStaff } = render(
            <AdminStaff
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                branches={multiBranches}
                members={manyMembers}
                invitations={[]}
            />
        );
        expect(screen.getByTestId('staff-pagination')).toBeInTheDocument();
        const staffTable = screen.getByTestId('team-members-table');
        expect(staffTable).toHaveTextContent('Member 1');
        expect(staffTable).not.toHaveTextContent('Member 12');
        expect(staffTable).toHaveTextContent('Role');
        expect(staffTable).toHaveTextContent('Branch');
        expect(staffTable).toHaveTextContent('+1 more');
        expect(screen.getByTestId('auth-badge-1')).toHaveTextContent('SSO');
        expect(screen.getByTestId('auth-badge-2')).toHaveTextContent('Local');
        unmountPagedStaff();

        const dentistSample: FoundationDentist = {
            id: 99,
            user_id: 99,
            name: 'Dr. Elena Santos',
            email: 'elena@clinic.ph',
            license_number: 'PRC-889900',
            specialization: 'Orthodontics',
            verification_status: 'verified',
            is_verified: true,
            verified_at: '2026-11-12T10:00:00Z',
            verified_by_name: 'Dr. Victoria Dominguez',
            can_prescribe: true,
            can_supervise: true,
            primary_branch_id: 20,
            schedules: [DEFAULT_SCHEDULE(20)],
        };
        const { unmount: unmountDoctors } = render(
            <AdminDoctors
                {...mockSharedPageProps}
                adminPermissions={perms}
                seatGovernance={sampleSeatGovernance}
                branches={[{ id: 20, name: 'Makati Flagship', slug: 'makati', status: 'active', address: 'Makati', phone: '123', operating_hours: '9-6', memberships_count: 4 }]}
                dentists={[dentistSample]}
            />
        );
        expect(screen.getByTestId('doctor-row-99')).toHaveTextContent('Dr. Elena Santos');
        expect(screen.queryByText('Verification Standing')).not.toBeInTheDocument();
        expect(screen.queryByText('Leave / Appts')).not.toBeInTheDocument();
        unmountDoctors();

        render(
            <DentistScheduleModal
                dentist={dentistSample}
                branches={[{ id: 20, name: 'Makati Flagship', slug: 'makati', status: 'active', address: 'Makati', phone: '123', operating_hours: '9-6', memberships_count: 4 }]}
                onClose={() => { }}
                onSuccess={() => { }}
                onError={() => { }}
            />
        );
        expect(screen.getByTestId('schedule-lunch-start')).toBeInTheDocument();
        expect(screen.getByTestId('schedule-lunch-end')).toBeInTheDocument();
        expect(screen.getByTestId('schedule-buffer-minutes')).toBeInTheDocument();
        expect(screen.getByTestId('schedule-max-patients')).toBeInTheDocument();
        expect(screen.queryByTestId('schedule-leave-dates')).not.toBeInTheDocument();
    });
});
