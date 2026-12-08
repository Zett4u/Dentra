import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import Workforce from '../Pages/Admin/Workforce';
import { MemberDetailDrawer } from '../Components/Admin/MemberDetailDrawer';
import type { FoundationInvitation, FoundationMember, SeatGovernanceProps } from '../Components/Admin/types';
import type { TenantSharedContext } from '../types/inertia';

vi.mock('axios', () => ({
    default: {
        post: vi.fn(),
        patch: vi.fn(),
    },
}));

vi.mock('@inertiajs/react', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('@inertiajs/react');
    return {
        ...actual,
        Head: ({ title }: { title: string }) => <title>{title}</title>,
        Link: ({ href, children, ...props }: Record<string, unknown> & { href?: string; children?: ReactNode }) => (
            <a href={href} {...props}>
                {children}
            </a>
        ),
        router: {
            get: vi.fn(),
            post: vi.fn(),
            put: vi.fn(),
            delete: vi.fn(),
            reload: vi.fn(),
        },
        usePage: () => ({
            url: '/app/admin/workforce',
            props: {
                auth: { user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } },
                tenant: { id: 10, name: 'Dentra Manila', slug: 'dentra-manila', role: 'org_owner' },
                branch: { id: 101, name: 'Makati Main', timezone: 'Asia/Manila' },
                navigation: { is_read_only: false, effective_access: { is_read_only: false, is_admin: true } },
                effectiveAccess: { is_read_only: false, is_admin: true },
            },
        }),
    };
});

describe('Workforce Security Guards & PDF DOM XSS Protection (Task 2)', () => {
    const mockedAxios = axios as unknown as {
        post: ReturnType<typeof vi.fn>;
        patch: ReturnType<typeof vi.fn>;
    };

    const branches = [
        { id: 101, name: 'Makati Main', slug: 'makati-main', status: 'active' as const, address: null, phone: null, operating_hours: null, memberships_count: 2 },
        { id: 102, name: 'BGC Branch', slug: 'bgc-branch', status: 'active' as const, address: null, phone: null, operating_hours: null, memberships_count: 1 },
    ];

    const ownerMember: FoundationMember = {
        user_id: 1,
        name: 'Dr. Victoria Owner',
        first_name: 'Victoria',
        last_name: 'Owner',
        email: 'owner@dentra.ph',
        phone: '+639171234567',
        tenant_role: 'org_owner',
        staff_category: 'clinic_owner',
        operational_preset: null,
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101, 102],
        schedules: [],
    };

    const adminMember: FoundationMember = {
        user_id: 2,
        name: 'Carlos Admin',
        first_name: 'Carlos',
        last_name: 'Admin',
        email: 'carlos@dentra.ph',
        tenant_role: 'admin',
        staff_category: 'clinic_manager',
        operational_preset: 'team_based',
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101],
        schedules: [],
    };

    const branchManagerMember: FoundationMember = {
        user_id: 3,
        name: 'Bianca BranchAdmin',
        first_name: 'Bianca',
        last_name: 'Manager',
        email: 'bianca@dentra.ph',
        tenant_role: 'branch_admin',
        staff_category: 'clinic_manager',
        operational_preset: 'team_based',
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101],
        schedules: [],
    };

    const staffMember: FoundationMember = {
        user_id: 4,
        name: 'Maria Receptionist',
        first_name: 'Maria',
        last_name: 'Reyes',
        email: 'maria@dentra.ph',
        tenant_role: 'staff',
        staff_category: 'receptionist',
        operational_preset: 'team_based',
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101],
        schedules: [],
    };

    const suspendedStaffMember: FoundationMember = {
        ...staffMember,
        user_id: 5,
        name: 'Paused Staff',
        email: 'paused@dentra.ph',
        status: 'suspended',
    };

    const invitations: FoundationInvitation[] = [
        {
            id: 20,
            email: 'admin.invite@dentra.ph',
            first_name: 'Admin',
            last_name: 'Invitee',
            full_name: 'Admin Invitee',
            role: 'admin',
            staff_category: 'clinic_manager',
            branch_ids: [101],
            primary_branch_id: 101,
            primary_branch_name: 'Makati Main',
            license_number: null,
            specialization: null,
            status: 'pending',
            sent_count: 1,
            last_sent_at: null,
            expires_at: '2026-12-30T00:00:00Z',
            accepted_at: null,
            revoked_at: null,
            invited_by_name: 'Dr. Victoria Owner',
        },
        {
            id: 21,
            email: 'staff.makati@dentra.ph',
            first_name: 'Ana',
            last_name: 'Frontdesk',
            full_name: 'Ana Frontdesk',
            role: 'staff',
            staff_category: 'receptionist',
            branch_ids: [101],
            primary_branch_id: 101,
            primary_branch_name: 'Makati Main',
            license_number: null,
            specialization: null,
            status: 'pending',
            sent_count: 1,
            last_sent_at: null,
            expires_at: '2026-12-30T00:00:00Z',
            accepted_at: null,
            revoked_at: null,
            invited_by_name: 'Dr. Victoria Owner',
        },
        {
            id: 22,
            email: 'staff.bgc@dentra.ph',
            first_name: 'Ben',
            last_name: 'BGC',
            full_name: 'Ben BGC',
            role: 'staff',
            staff_category: 'receptionist',
            branch_ids: [102],
            primary_branch_id: 102,
            primary_branch_name: 'BGC Branch',
            license_number: null,
            specialization: null,
            status: 'pending',
            sent_count: 1,
            last_sent_at: null,
            expires_at: '2026-12-30T00:00:00Z',
            accepted_at: null,
            revoked_at: null,
            invited_by_name: 'Dr. Victoria Owner',
        },
    ];

    const seatGovernance: SeatGovernanceProps = {
        plan_code: 'dentra_pro',
        subscription_state: 'active',
        grace_period_ends_at: null,
        max_users: 25,
        used_users: 4,
        pending_invitations: 3,
        reserved_seats: 7,
        max_doctors: 10,
        used_doctors: 0,
        pending_doctor_invitations: 0,
        reserved_doctor_seats: 0,
        max_branches: 5,
        used_branches: 2,
        delegable_capabilities: [
            { key: 'patients.create', label: 'Register Patients', group: 'Patients' },
        ],
        role_permission_matrix: [
            {
                category: '<script>window.__xssCat=1</script>Billing & <POS>',
                org_owner: 'Full',
                admin: 'Full',
                branch_admin: 'Branch Scoped',
                doctor_verified: 'View Only',
                doctor_unverified: 'None',
                receptionist: '<img src=x onerror="window.__xssCell=1">',
            },
        ],
    };

    beforeEach(() => {
        vi.clearAllMocks();
        delete (window as unknown as Record<string, unknown>).__xssCat;
        delete (window as unknown as Record<string, unknown>).__xssCell;
    });

    const makeTenant = (name: string, slug: string, role: string): TenantSharedContext => ({
        id: 10,
        name,
        slug,
        status: 'active',
        role,
        timezone: 'Asia/Manila',
        currency: 'PHP',
    });

    it('renders malicious HTML-like tenant names and matrix values safely as text without document.write or XSS nodes', () => {
        const maliciousTenantName = '<img src=x onerror="window.__xssTenant=1"> & <script>alert(1)</script>';
        const { container } = render(
            <Workforce
                auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } }}
                tenant={makeTenant(maliciousTenantName, 'malicious', 'org_owner')}
                branch={null}
                capabilities={{}}
                navigation={null}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: true,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                members={[ownerMember, staffMember]}
                invitations={invitations}
                branches={branches}
                seatGovernance={seatGovernance}
                initialTab="roles"
            />
        );

        expect(container.ownerDocument).toBeDefined();
        fireEvent.click(screen.getByTestId('btn-download-roles-pdf'));

        const iframe = document.body.querySelector('iframe') as HTMLIFrameElement;
        expect(iframe).not.toBeNull();
        const iframeDoc = iframe.contentDocument ?? iframe.contentWindow?.document;
        expect(iframeDoc).toBeTruthy();

        const h1 = iframeDoc!.querySelector('h1');
        expect(h1?.textContent).toBe(maliciousTenantName);
        expect(iframeDoc!.querySelector('h1 img')).toBeNull();
        expect(iframeDoc!.querySelector('body script')).toBeNull();
        expect(iframeDoc!.querySelector('td img')).toBeNull();
        expect(iframeDoc!.querySelector('td.category-cell')?.textContent).toBe(
            '<script>window.__xssCat=1</script>Billing & <POS>'
        );
        expect(iframeDoc!.querySelectorAll('span.badge')[5]?.textContent).toBe(
            '<img src=x onerror="window.__xssCell=1">'
        );
        iframe.remove();
    });

    it('hides and disables unauthorized controls fail-closed when management permissions are missing or false', () => {
        render(
            <Workforce
                auth={{ user: { id: 4, name: 'Maria Receptionist', email: 'maria@dentra.ph', role: 'staff' } }}
                tenant={makeTenant('Dentra Manila', 'dentra-manila', 'staff')}
                branch={null}
                capabilities={{}}
                navigation={null}
                members={[ownerMember, staffMember, suspendedStaffMember]}
                invitations={invitations}
                branches={branches}
                seatGovernance={seatGovernance}
                initialTab="invitations"
            />
        );

        expect(screen.queryByTestId('btn-hero-invite-staff')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Resend' })).toBeNull();
        expect(screen.queryByRole('button', { name: 'Revoke' })).toBeNull();

        fireEvent.click(screen.getByTestId('tab-branch-matrix'));
        const matrixButtons = screen.getByTestId('section-branch-matrix').querySelectorAll('button');
        expect(matrixButtons.length).toBeGreaterThan(0);
        matrixButtons.forEach((btn) => {
            expect(btn).toBeDisabled();
        });
    });

    it('enforces branch-admin scope on Invitations, Matrix, and Suspend/Restore while blocking self-suspension/self-restoration', () => {
        render(
            <Workforce
                auth={{ user: { id: 3, name: 'Bianca BranchAdmin', email: 'bianca@dentra.ph', role: 'admin' } }}
                tenant={makeTenant('Dentra Manila', 'dentra-manila', 'branch_admin')}
                branch={null}
                capabilities={{}}
                navigation={null}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: false,
                    can_create_branches: false,
                    can_edit_branches: true,
                    can_toggle_branches: false,
                    can_manage_preferences: false,
                    can_manage_roles: false,
                    can_manage_schedules: true,
                    can_export_data: false,
                }}
                members={[ownerMember, adminMember, branchManagerMember, staffMember, suspendedStaffMember]}
                invitations={invitations}
                branches={branches}
                seatGovernance={seatGovernance}
                initialTab="invitations"
            />
        );

        // Branch admin sees Resend/Revoke ONLY for in-branch staff invitation (Ben BGC & Admin Invitee hidden)
        const resendButtons = screen.getAllByRole('button', { name: 'Resend' });
        expect(resendButtons).toHaveLength(1);
        const anaRow = screen.getByText('staff.makati@dentra.ph').closest('tr')!;
        expect(anaRow.querySelector('button')).not.toBeDisabled();
        expect(screen.getByText('admin.invite@dentra.ph').closest('tr')!.querySelector('button')).toBeNull();
        expect(screen.getByText('staff.bgc@dentra.ph').closest('tr')!.querySelector('button')).toBeNull();

        // Matrix: branch_admin cannot toggle Owner, Admin, self (branch_admin), or BGC Branch for staff
        fireEvent.click(screen.getByTestId('tab-branch-matrix'));
        const ownerMatrixRow = screen.getByTestId('section-branch-matrix').querySelectorAll('tbody tr')[0]!;
        ownerMatrixRow.querySelectorAll('button').forEach((btn) => expect(btn).toBeDisabled());
        const staffMatrixRow = screen.getByTestId('section-branch-matrix').querySelectorAll('tbody tr')[3]!;
        const staffMatrixButtons = staffMatrixRow.querySelectorAll('button');
        expect(staffMatrixButtons[0]).not.toBeDisabled(); // Makati Main (own branch + staff target)
        expect(staffMatrixButtons[1]).toBeDisabled(); // BGC Branch (unauthorized branch)

        // Directory: branch_admin has NO Suspend Account or Restore Account actions on any member
        fireEvent.click(screen.getByTestId('tab-staff-directory'));
        const pausedRow = screen.getByText('paused@dentra.ph').closest('tr')!;
        expect(pausedRow.querySelector('button[title="Restore Account"]')).toBeNull();
        const staffRow = screen.getByText('maria@dentra.ph').closest('tr')!;
        expect(staffRow.querySelector('button[title="Suspend Account"]')).toBeNull();
    });

    it('prevents self-suspension/self-restoration for Owner and omits operational_preset/role from MemberDetailDrawer self-edit payload', async () => {
        mockedAxios.patch.mockResolvedValueOnce({ data: { success: true, message: 'Updated.' } });

        const { rerender } = render(
            <MemberDetailDrawer
                member={ownerMember}
                currentUserId={1}
                branches={branches}
                seatGovernance={seatGovernance}
                isReadOnly={false}
                canManageTeam={true}
                canManageLifecycle={false}
                canManageRoles={true}
                isCurrentUserOwner={true}
                canVerifyDoctors={true}
                canManageSchedules={true}
                onClose={vi.fn()}
                onSuccess={vi.fn()}
                onError={vi.fn()}
            />
        );

        expect(screen.queryByTestId('btn-suspend-member-1')).toBeNull();
        expect(screen.queryByTestId('btn-restore-member-1')).toBeNull();
        expect(screen.queryByTestId('btn-revoke-member-1')).toBeNull();
        expect(screen.getByTestId('select-operational-preset')).toBeDisabled();
        expect(screen.queryByTestId('cap-toggle-patients.create')).toBeNull();

        fireEvent.change(screen.getByTestId('input-member-phone'), { target: { value: '+639179999999' } });
        fireEvent.click(screen.getByTestId('btn-save-member-drawer'));

        await waitFor(() => {
            expect(mockedAxios.patch).toHaveBeenCalledTimes(1);
        });
        const [, selfPayload] = mockedAxios.patch.mock.calls[0]!;
        expect(selfPayload).toEqual({
            first_name: 'Victoria',
            last_name: 'Owner',
            email: 'owner@dentra.ph',
            phone: '+639179999999',
            workforce_code: null,
        });
        expect(selfPayload).not.toHaveProperty('operational_preset');
        expect(selfPayload).not.toHaveProperty('role');
        expect(selfPayload).not.toHaveProperty('capability_overrides');
        expect(selfPayload).not.toHaveProperty('branch_ids');

        // Preserves full administrative editing and lifecycle actions when Owner edits another member
        mockedAxios.patch.mockResolvedValueOnce({ data: { success: true, message: 'Staff updated.' } });
        rerender(
            <MemberDetailDrawer
                member={staffMember}
                currentUserId={1}
                branches={branches}
                seatGovernance={seatGovernance}
                isReadOnly={false}
                canManageTeam={true}
                canManageLifecycle={true}
                canManageRoles={true}
                isCurrentUserOwner={true}
                canVerifyDoctors={true}
                canManageSchedules={true}
                onClose={vi.fn()}
                onSuccess={vi.fn()}
                onError={vi.fn()}
            />
        );

        expect(screen.getByTestId('btn-suspend-member-4')).toBeInTheDocument();
        expect(screen.getByTestId('select-operational-preset')).not.toBeDisabled();
        fireEvent.click(screen.getByTestId('btn-save-member-drawer'));

        await waitFor(() => {
            expect(mockedAxios.patch).toHaveBeenCalledTimes(2);
        });
        const [, adminPayload] = mockedAxios.patch.mock.calls[1]!;
        expect(adminPayload).toMatchObject({
            role: 'staff',
            staff_category: 'receptionist',
            operational_preset: 'team_based',
            branch_ids: [101],
            primary_branch_id: 101,
        });
    });
});
