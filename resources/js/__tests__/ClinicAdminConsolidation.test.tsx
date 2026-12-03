import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import PackagesServices from '@/Pages/Admin/PackagesServices';
import AdminPreferences from '@/Pages/Admin/Preferences';
import AdminDoctors from '@/Pages/Admin/Doctors';
import AdminSchedules from '@/Pages/Admin/Schedules';
import RestrictedAccess from '@/Pages/Errors/RestrictedAccess';
import { formatUserErrorMessage } from '@/lib/httpErrors';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { DentistScheduleModal } from '@/Components/Admin/DentistScheduleModal';
import { DEFAULT_SCHEDULE, type FoundationDentist } from '@/Components/Admin/types';
import { formatClinicDate, formatClinicDateTime, formatClinicTime, resolveClinicTimezone } from '@/lib/clinicTimezone';

vi.mock('axios');

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title?: string }) => <title>{title}</title>,
    Link: ({ href, children, ...rest }: any) => (
        <a href={href} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: vi.fn(),
        reload: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        url: '/app/admin',
        props: {},
    }),
}));

const baseTenant = {
    id: 1,
    name: 'Dentra Manila Dental Center',
    slug: 'dentra-manila',
    status: 'active',
    role: 'org_owner',
    timezone: 'Asia/Manila',
    currency: 'PHP',
};

const baseBranch = {
    id: 1,
    name: 'Makati Flagship Branch',
    status: 'active',
    role: 'branch_admin',
    timezone: 'Asia/Manila',
};

const adminPermissions = {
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

describe('DENTRA V2 — Clinic Admin Consolidation, Role-Based Navigation, Doctors Cleanup & Timezone', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        document.cookie = 'dentra_sidebar_open=; path=/; max-age=0';
        document.cookie = 'dentra_sidebar_open_u1=; path=/; max-age=0';
        document.cookie = 'dentra_sidebar_open_u2=; path=/; max-age=0';
        document.cookie = 'dentra_sidebar_open_u3=; path=/; max-age=0';
    });

    it('restores Admin Overview in the Clinic Admin sidebar and shows Clinic Packages & Services to administrators only', () => {
        const adminEffectiveAccess: any = {
            subscription_state: 'active',
            plan_code: 'dentra_pro',
            role: 'org_owner',
            branch_role: 'branch_admin',
            is_workforce: true,
            is_admin: true,
            is_operational: true,
            is_read_only: false,
            actions: { packages_manage: true, package_catalog_manage: true },
            modules: {
                dashboard: true,
                reception: true,
                dcc: true,
                calendar: true,
                follow_up: true,
                patients: true,
                packages: true,
                package_management: true,
                billing: true,
                admin: true,
                audit: true,
            },
        };

        const { unmount } = render(
            <AppShellLayout
                user={{ id: 1, name: 'Admin Owner', email: 'owner@clinic.ph', role: 'org_owner' }}
                tenant={baseTenant as any}
                branch={baseBranch as any}
                effectiveAccess={adminEffectiveAccess}
                activeSection="admin-dashboard"
                title="Clinic Admin Dashboard"
            >
                <div>Admin Content</div>
            </AppShellLayout>
        );

        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        expect(screen.getAllByText('Admin Overview').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Clinic Packages & Services').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Clinic Settings').length).toBeGreaterThanOrEqual(1);
        unmount();
    });

    it('hides Admin Overview, Clinic Packages & Services, and Clinic Settings from Reception and Doctor sidebars', () => {
        const receptionAccess: any = {
            subscription_state: 'active',
            plan_code: 'dentra_pro',
            role: 'staff',
            branch_role: 'staff',
            is_workforce: true,
            is_admin: false,
            is_operational: true,
            is_read_only: false,
            actions: { packages_manage: false, package_catalog_manage: false },
            modules: {
                dashboard: true,
                reception: true,
                dcc: false,
                calendar: true,
                follow_up: true,
                patients: true,
                packages: true,
                package_management: false,
                billing: true,
                admin: false,
                audit: false,
            },
        };

        const { unmount: unmountReception } = render(
            <AppShellLayout
                user={{ id: 2, name: 'Diana Reception', email: 'staff@clinic.ph', role: 'staff' }}
                tenant={{ ...baseTenant, role: 'staff' } as any}
                branch={{ ...baseBranch, role: 'staff' } as any}
                effectiveAccess={receptionAccess}
                activeSection="reception"
                title="Reception & Queue"
            >
                <div>Reception Content</div>
            </AppShellLayout>
        );

        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        expect(screen.queryByText('Admin Overview')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Packages & Services')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Packages')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Settings')).not.toBeInTheDocument();
        expect(screen.getAllByText('Billing').length).toBeGreaterThanOrEqual(1);
        unmountReception();

        const doctorAccess: any = {
            ...receptionAccess,
            role: 'doctor',
            branch_role: 'doctor',
            modules: {
                ...receptionAccess.modules,
                reception: false,
                dcc: true,
                billing: false,
            },
        };

        const { unmount: unmountDoctor } = render(
            <AppShellLayout
                user={{ id: 3, name: 'Dr. David Domingo', email: 'doctor@clinic.ph', role: 'doctor' }}
                tenant={{ ...baseTenant, role: 'doctor' } as any}
                branch={{ ...baseBranch, role: 'doctor' } as any}
                effectiveAccess={doctorAccess}
                activeSection="dcc"
                title="Doctor Command Center"
            >
                <div>Doctor Content</div>
            </AppShellLayout>
        );

        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        expect(screen.queryByText('Admin Overview')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Packages & Services')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Packages')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Settings')).not.toBeInTheDocument();
        unmountDoctor();
    });

    it('renders unified Clinic Packages & Services console with both Package Management and Service & Procedure Fee Catalog sections', async () => {
        (axios.post as any).mockResolvedValueOnce({
            data: {
                success: true,
                message: "Service 'Panoramic X-Ray' added to the fee catalog.",
            },
        });

        render(
            <PackagesServices
                auth={{ user: { id: 1, name: 'Admin Owner', email: 'owner@clinic.ph', role: 'org_owner' } } as any}
                capabilities={{}}
                navigation={null as any}
                tenant={baseTenant as any}
                branch={baseBranch as any}
                adminPermissions={adminPermissions}
                activeTab="packages"
                canManagePackages={true}
                canManageCatalog={true}
                packages={{
                    data: [
                        {
                            id: 10,
                            tenant_id: 1,
                            package_name: 'Comprehensive Orthodontic Braces Package',
                            payment_type: 'Installment',
                            discount_percent: 10,
                            contract_amount: 45000,
                            status: 'ACTIVE',
                            patient_packages_count: 2,
                            created_at: '2026-11-21T04:00:00+08:00',
                        },
                    ],
                    current_page: 1,
                    last_page: 1,
                    total: 1,
                    per_page: 15,
                }}
                procedureTemplates={[
                    {
                        id: 101,
                        trigger_keyword: 'prophy',
                        finding_text: 'Oral Prophylaxis',
                        default_fee: 1000,
                        clinical_summary: null,
                        tooth_number_hint: null,
                        is_active: true,
                    },
                ]}
            />
        );

        expect(screen.getByTestId('packages-services-console')).toBeInTheDocument();
        expect(screen.getByText('Comprehensive Orthodontic Braces Package')).toBeInTheDocument();

        // Create Package button is now neatly placed in the filter/table toolbar
        expect(screen.getByTestId('packages-toolbar')).toContainElement(screen.getByTestId('btn-create-clinic-package'));
        // Redundant header card and inner banners are completely removed
        expect(screen.queryByText('Billing & Financial Operations')).not.toBeInTheDocument();
        expect(screen.queryByText('Multi-Visit Treatment Contracts')).not.toBeInTheDocument();
        expect(screen.queryByText('Packages, installment plans & service fees')).not.toBeInTheDocument();

        // Switch to Clinic Services tab inside the same page
        expect(screen.getByTestId('tab-services')).toHaveTextContent('Clinic Services');
        expect(screen.getByTestId('tab-services')).toHaveTextContent('1');
        fireEvent.click(screen.getByTestId('tab-services'));
        expect(screen.getByTestId('service-catalog-panel')).toBeInTheDocument();
        // Redundant catalog header is completely removed
        expect(screen.queryByText('Powers Digital Index Card Quick Add and the Procedure Catalog.')).not.toBeInTheDocument();
        expect(screen.getAllByText('Oral Prophylaxis')[0]).toBeInTheDocument();

        // Add service form is now integrated directly in the procedure-templates-toolbar next to search
        expect(screen.getByTestId('procedure-templates-toolbar')).toContainElement(screen.getByTestId('btn-save-procedure-template'));

        // Add new service (Create)
        fireEvent.change(screen.getByTestId('input-tpl-keyword'), { target: { value: 'pano' } });
        fireEvent.change(screen.getByTestId('input-tpl-finding'), { target: { value: 'Panoramic X-Ray' } });
        fireEvent.change(screen.getByTestId('input-tpl-fee'), { target: { value: '1800' } });
        fireEvent.click(screen.getByTestId('btn-save-procedure-template'));

        await waitFor(() => {
            expect(axios.post).toHaveBeenCalledWith('/app/admin/service-catalog', {
                trigger_keyword: 'pano',
                finding_text: 'Panoramic X-Ray',
                default_fee: 1800,
                clinical_summary: null,
                tooth_number_hint: null,
            });
        });

        // Delete service (Delete cycle with confirmation dialog)
        (axios.delete as any).mockResolvedValueOnce({
            data: {
                success: true,
                message: "Service 'Oral Prophylaxis' deleted from the fee catalog.",
            },
        });

        // Open row action menu for Oral Prophylaxis (id: 101)
        const rowActionBtn = screen.getByLabelText(/Open actions for service Oral Prophylaxis/i);
        fireEvent.click(rowActionBtn);

        const deleteAction = screen.getByTestId('btn-delete-service-101');
        expect(deleteAction).toBeInTheDocument();
        fireEvent.click(deleteAction);

        // Confirmation dialog is shown
        expect(screen.getByTestId('confirm-delete-service-dialog')).toBeInTheDocument();
        const confirmBtn = screen.getByRole('button', { name: 'Delete Service' });
        fireEvent.click(confirmBtn);

        await waitFor(() => {
            expect(axios.delete).toHaveBeenCalledWith('/app/admin/service-catalog/101');
        });
    });

    it('removes Default Clinical Chart View selector and duplicate catalog table from Clinic Settings', () => {
        render(
            <AdminPreferences
                auth={{ user: { id: 1, name: 'Admin Owner', email: 'owner@clinic.ph', role: 'org_owner' } } as any}
                capabilities={{}}
                navigation={null as any}
                tenant={baseTenant as any}
                branch={baseBranch as any}
                adminPermissions={adminPermissions}
                clinicSettings={{
                    name: 'Dentra Manila Dental Center',
                    timezone: 'Asia/Manila',
                    currency: 'PHP',
                    operations_mode: 'team_based',
                    reply_to_email: 'reception@dentra.ph',
                }}
            />
        );

        expect(screen.queryByText('Default Clinical Chart View')).not.toBeInTheDocument();
        expect(screen.queryByTestId('chart-pref-digital_index_card')).not.toBeInTheDocument();
        expect(screen.queryByTestId('chart-pref-odontogram')).not.toBeInTheDocument();
        expect(screen.queryByTestId('chart-pref-split')).not.toBeInTheDocument();
        expect(screen.queryByTestId('procedure-templates-table')).not.toBeInTheDocument();
        expect(screen.queryByTestId('catalog-moved-card')).not.toBeInTheDocument();
        expect(screen.queryByTestId('link-open-packages-services')).not.toBeInTheDocument();
    });

    it('removes Leaves & Verification Standing columns and scheduling fields from Doctors management while retaining them in Workforce Schedules', () => {
        const sampleDentist: FoundationDentist = {
            id: 7,
            user_id: 7,
            name: 'Dr. David Domingo',
            email: 'david@clinic.ph',
            license_number: 'PRC-0045123',
            specialization: 'General Dentistry',
            primary_branch_id: 1,
            chair_assignment: 'Room 01',
            verification_status: 'verified',
            is_verified: true,
            verified_at: '2026-11-15T08:00:00+08:00',
            verified_by_name: 'Admin Owner',
            can_prescribe: true,
            can_supervise: false,
            can_collect_payments: false,
            leave_dates: ['2026-12-24', '2026-12-25'],
            schedules: [DEFAULT_SCHEDULE(1)],
        };

        const branches = [
            {
                id: 1,
                name: 'Makati Flagship Branch',
                slug: 'makati',
                status: 'active' as const,
                address: 'Makati',
                phone: '09170000000',
                operating_hours: '09:00-18:00',
                memberships_count: 5,
            },
        ];

        const { unmount: unmountDoctors } = render(
            <AdminDoctors
                auth={{ user: { id: 1, name: 'Admin Owner', email: 'owner@clinic.ph', role: 'org_owner' } } as any}
                capabilities={{}}
                navigation={null as any}
                tenant={baseTenant as any}
                branch={baseBranch as any}
                adminPermissions={adminPermissions}
                branches={branches}
                dentists={[sampleDentist]}
            />
        );

        expect(screen.getByTestId('doctor-row-7')).toHaveTextContent('Dr. David Domingo');
        expect(screen.queryByText('Leave / Appts')).not.toBeInTheDocument();
        expect(screen.queryByText('Verification Standing')).not.toBeInTheDocument();
        expect(screen.queryByText('Slot Duration (Minutes)')).not.toBeInTheDocument();
        expect(screen.queryByText('Buffer (Min)')).not.toBeInTheDocument();
        expect(screen.queryByText(/Planned Leave \/ Unavailable Dates/i)).not.toBeInTheDocument();
        unmountDoctors();

        // DentistCredentialsModal should also omit leave dates while showing verification record details
        const { unmount: unmountCreds } = render(
            <DentistCredentialsModal
                dentist={sampleDentist}
                branches={branches}
                onClose={() => { }}
                onSuccess={() => { }}
                onError={() => { }}
            />
        );
        expect(screen.getByTestId('modal-dentist-verification-details')).toHaveTextContent('Verified (Admin Review)');
        expect(screen.queryByTestId('input-dentist-leave-dates')).not.toBeInTheDocument();
        unmountCreds();

        // Workforce Schedules retains full scheduling controls
        const { unmount: unmountSchedules } = render(
            <AdminSchedules
                auth={{ user: { id: 1, name: 'Admin Owner', email: 'owner@clinic.ph', role: 'org_owner' } } as any}
                capabilities={{}}
                navigation={null as any}
                tenant={baseTenant as any}
                branch={baseBranch as any}
                adminPermissions={adminPermissions}
                branches={branches}
                dentists={[sampleDentist]}
            />
        );
        expect(screen.getByTestId('workforce-schedules-table')).toHaveTextContent('Dr. David Domingo');
        unmountSchedules();

        render(
            <DentistScheduleModal
                dentist={sampleDentist}
                branches={branches}
                onClose={() => { }}
                onSuccess={() => { }}
                onError={() => { }}
            />
        );
        expect(screen.getByTestId('schedule-slot-duration')).toBeInTheDocument();
        expect(screen.getByTestId('schedule-buffer-minutes')).toBeInTheDocument();
        expect(screen.queryByTestId('schedule-leave-dates')).not.toBeInTheDocument();
        expect(screen.queryByText(/Planned Leave \/ Unavailable Dates/i)).not.toBeInTheDocument();
    });

    it('formats timestamps deterministically in the configured branch IANA timezone without double conversion', () => {
        expect(resolveClinicTimezone({ branch: { timezone: 'Asia/Manila' }, tenant: { timezone: 'UTC' } })).toBe(
            'Asia/Manila'
        );

        // 2026-11-21T04:50:00Z == 12:50 PM in Asia/Manila (UTC+8)
        const utcIso = '2026-11-21T04:50:00Z';
        expect(formatClinicTime(utcIso, 'Asia/Manila')).toBe('12:50 PM');

        // Same instant expressed with +08:00 offset must NOT be shifted a second time
        const manilaIso = '2026-11-21T12:50:00+08:00';
        expect(formatClinicTime(manilaIso, 'Asia/Manila')).toBe('12:50 PM');

        // Midnight boundary: 2026-11-20T16:30:00Z is 2026-11-21 12:30 AM in Asia/Manila
        expect(formatClinicDateTime('2026-11-20T16:30:00Z', 'Asia/Manila')).toContain('Nov 21, 2026');

        // DST-aware zone: America/New_York (EDT UTC-4 in July vs EST UTC-5 in November)
        expect(formatClinicTime('2026-07-15T14:00:00Z', 'America/New_York')).toBe('10:00 AM');
        expect(formatClinicTime('2026-11-21T14:00:00Z', 'America/New_York')).toBe('09:00 AM');

        // Date-only values stay intact and never shift across midnight
        expect(formatClinicDate('2026-11-21', 'America/New_York')).toBe('Nov 21, 2026');
    });

    it('initializes new doctor schedules from the selected branch structured_hours instead of hardcoded 09:00-17:00', () => {
        const branchAWithStructuredHours = {
            id: 1,
            name: 'Branch A (10-6)',
            slug: 'branch-a-10-6',
            status: 'active' as const,
            address: null,
            phone: null,
            operating_hours: null,
            timezone: 'Asia/Manila',
            memberships_count: 1,
            structured_hours: {
                mon: { open: true, start: '10:00', end: '18:00' },
                tue: { open: true, start: '10:00', end: '18:00' },
                wed: { open: true, start: '10:00', end: '18:00' },
                thu: { open: true, start: '10:00', end: '18:00' },
                fri: { open: true, start: '10:00', end: '18:00' },
                sat: { open: false, start: '10:00', end: '18:00' },
                sun: { open: false, start: '10:00', end: '18:00' },
            },
        };

        render(
            <DentistScheduleModal
                dentist={{
                    user_id: 42,
                    first_name: 'Elena',
                    last_name: 'Santos',
                    name: 'Dr. Elena Santos',
                    email: 'elena@dentra.local',
                    tenant_role: 'doctor',
                    status: 'active',
                    assigned_branch_ids: [1],
                    schedules: [],
                }}
                branches={[branchAWithStructuredHours]}
                onClose={() => {}}
                onSuccess={() => {}}
                onError={() => {}}
            />
        );

        expect((screen.getByLabelText('Monday shift start') as HTMLInputElement).value).toBe('10:00');
        expect((screen.getByLabelText('Monday shift end') as HTMLInputElement).value).toBe('18:00');

        const satCheckbox = screen
            .getByText('Saturday')
            .closest('label')
            ?.querySelector('input[type="checkbox"]') as HTMLInputElement;
        expect(satCheckbox).not.toBeNull();
        expect(satCheckbox.checked).toBe(false);
    });

    it('hides Clinic Data, Reports, Packages, and DCC in Starter plan sidebar and formats plan errors without underscores or sparkle icons', () => {
        const starterAccess: any = {
            subscription_state: 'active',
            plan_code: 'clinic-starter',
            operations_mode: 'solo_practice',
            role: 'org_owner',
            branch_role: 'branch_admin',
            is_workforce: true,
            is_admin: true,
            is_operational: true,
            is_read_only: false,
            modules: {
                dashboard: true,
                reception: false,
                dcc: false,
                calendar: true,
                follow_up: true,
                patients: true,
                packages: false,
                package_management: false,
                billing: false,
                admin: true,
                reports: false,
                exports: false,
                audit: true,
            },
        };

        const { unmount } = render(
            <AppShellLayout
                user={{ id: 1, name: 'Starter Owner', email: 'owner@clinic.ph', role: 'org_owner' }}
                tenant={baseTenant as any}
                branch={baseBranch as any}
                effectiveAccess={starterAccess}
                activeSection="admin-dashboard"
                title="Admin Overview"
            >
                <div>Starter Overview</div>
            </AppShellLayout>
        );

        fireEvent.click(screen.getByTestId('sidebar-collapse-toggle'));
        expect(screen.queryByText('Clinic Data')).not.toBeInTheDocument();
        expect(screen.queryByText('Management Reports')).not.toBeInTheDocument();
        expect(screen.queryByText('Clinic Packages & Services')).not.toBeInTheDocument();
        expect(screen.queryByText('Doctor Command Center')).not.toBeInTheDocument();
        expect(screen.getAllByText('Calendar').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('Patient Records').length).toBeGreaterThanOrEqual(1);
        unmount();

        const { container } = render(
            <RestrictedAccess
                status={403}
                reasonCode="PLAN_UPGRADE_REQUIRED"
                isPlanUpgradeRequired={true}
                planCode="clinic-starter"
                message="PLAN_UPGRADE_REQUIRED: Clinical workspace and EMR operations require a Pro subscription."
            />
        );

        expect(container.querySelector('.bi-stars')).toBeNull();
        expect(screen.queryByText(/PLAN_UPGRADE_REQUIRED/)).not.toBeInTheDocument();
        expect(screen.queryByText(/clinic-starter/i)).not.toBeInTheDocument();
        expect(screen.getByText('Plan Upgrade Required')).toBeInTheDocument();
        expect(screen.getByText('Current: Starter Plan')).toBeInTheDocument();
        expect(
            formatUserErrorMessage(
                'BRANCH_QUOTA_EXCEEDED: Your current plan (clinic-starter) allows up to 1 active branch(es).'
            )
        ).toBe('Your current plan (Starter Plan) allows up to 1 active branch(es).');
    });
});
