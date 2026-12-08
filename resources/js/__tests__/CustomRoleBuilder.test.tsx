import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import { CustomRoleBuilderModal } from '@/Components/Workforce/CustomRoleBuilderModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import AdminWorkforce from '@/Pages/Admin/Workforce';
import type {
    CapabilityGroup,
    CustomRoleSummary,
    FoundationBranch,
    FoundationMember,
    ProtectedCapabilityItem,
    SeatGovernanceProps,
} from '@/Components/Admin/types';
import type { EffectiveAccessProjection } from '@/types/inertia';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    router: { reload: vi.fn(), get: vi.fn() },
}));

vi.mock('@/Components/ui/AppShellLayout', () => ({
    AppShellLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('axios', () => ({
    default: {
        post: vi.fn(),
        patch: vi.fn(),
    },
}));

const capabilityGroups: CapabilityGroup[] = [
    {
        id: 'scheduling',
        label: 'Appointments & Queue',
        clinical_workflow: false,
        capabilities: [
            { key: 'queue.manage', label: 'Manage Clinic Queue' },
            { key: 'appointments.cancel', label: 'Cancel Appointments' },
        ],
    },
    {
        id: 'clinical_prep',
        label: 'Clinical Workflow Preparation (Non-Signing)',
        clinical_workflow: true,
        capabilities: [
            { key: 'clinical_records.read', label: 'View Clinical Records', custom_role_only: true },
            { key: 'odontogram.write', label: 'Chart Odontogram Drafts', custom_role_only: true },
        ],
    },
];

const protectedCapabilities: ProtectedCapabilityItem[] = [
    { key: 'users.manage', label: 'Manage Workforce & Roles', category: 'owner_governance' },
    { key: 'billing.void_invoice', label: 'Void Invoices', category: 'owner_governance' },
    { key: 'clinical_records.sign', label: 'Sign Clinical Records', category: 'professional_authority' },
    { key: 'can_prescribe', label: 'Issue & Sign Prescriptions (PRC)', category: 'professional_authority' },
];

const branches: FoundationBranch[] = [
    {
        id: 20,
        name: 'Makati Flagship',
        slug: 'makati',
        status: 'active',
        address: null,
        phone: null,
        operating_hours: '09:00-18:00',
        memberships_count: 3,
    },
];

const customRoles: CustomRoleSummary[] = [
    {
        id: 101,
        name: 'Head Receptionist',
        slug: 'head-receptionist',
        description: 'Queue and reports coordinator',
        permissions: ['queue.manage', 'reports.view'],
        status: 'active',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        assigned_members_count: 1,
    },
];

const seatGovernance: SeatGovernanceProps = {
    plan_code: 'clinic-pro',
    subscription_state: 'active',
    grace_period_ends_at: null,
    max_users: 25,
    used_users: 3,
    pending_invitations: 0,
    reserved_seats: 3,
    max_doctors: 10,
    used_doctors: 1,
    pending_doctor_invitations: 0,
    reserved_doctor_seats: 1,
    max_branches: 5,
    used_branches: 1,
    delegable_capabilities: [
        { key: 'queue.manage', label: 'Manage Clinic Queue', group: 'Appointments & Queue' },
        { key: 'reports.view', label: 'View Clinic Reports', group: 'Follow-Ups & Reports' },
    ],
    capability_groups: capabilityGroups,
    protected_capabilities: protectedCapabilities,
    role_permission_matrix: [],
};

const baseMember: FoundationMember = {
    user_id: 42,
    name: 'Clara Reyes',
    first_name: 'Clara',
    last_name: 'Reyes',
    email: 'clara@clinic.test',
    tenant_role: 'staff',
    staff_category: 'receptionist',
    custom_role_id: 101,
    custom_role_name: 'Head Receptionist',
    custom_role_status: 'active',
    operational_preset: 'team_based',
    status: 'active',
    assigned_branch_ids: [20],
    primary_branch_id: 20,
    capability_overrides: { 'reports.view': false },
    effective_capabilities: ['queue.manage'],
};

describe('Task 4: CustomRoleBuilderModal & Permission Composition UI', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders grouped checklist controls, protected explainer, and submits create payload', async () => {
        const postMock = vi.mocked(axios.post).mockResolvedValueOnce({
            data: { success: true, message: 'Created custom role.' },
        });
        const onSuccess = vi.fn();
        const onClose = vi.fn();

        render(
            <CustomRoleBuilderModal
                isOpen
                mode="create"
                capabilityGroups={capabilityGroups}
                protectedCapabilities={protectedCapabilities}
                onClose={onClose}
                onSuccess={onSuccess}
            />
        );

        expect(screen.getByTestId('protected-capabilities-explainer')).toBeInTheDocument();
        expect(screen.getByText('Sign Clinical Records')).toBeInTheDocument();
        expect(screen.getByText('Void Invoices')).toBeInTheDocument();

        fireEvent.change(screen.getByTestId('input-custom-role-name'), {
            target: { value: 'Senior Dental Assistant' },
        });

        // Select all in clinical_prep group
        fireEvent.click(screen.getByTestId('btn-select-all-clinical_prep'));
        expect(screen.getByTestId('custom-role-selected-count')).toHaveTextContent('2');

        // Also select queue.manage individually
        fireEvent.click(screen.getByTestId('role-perm-checkbox-queue.manage'));
        expect(screen.getByTestId('custom-role-selected-count')).toHaveTextContent('3');

        // Submit form
        fireEvent.click(screen.getByTestId('btn-save-custom-role'));

        await waitFor(() => {
            expect(postMock).toHaveBeenCalledWith('/app/foundation/custom-roles', {
                name: 'Senior Dental Assistant',
                description: null,
                permissions: ['clinical_records.read', 'odontogram.write', 'queue.manage'],
            });
            expect(onSuccess).toHaveBeenCalled();
            expect(onClose).toHaveBeenCalled();
        });
    });

    it('preserves individual capability restrictions across custom role edits in MemberDetailDrawer', async () => {
        const patchMock = vi.mocked(axios.patch).mockResolvedValueOnce({
            data: { success: true, message: 'Team member updated.' },
        });
        const onSuccess = vi.fn();
        const onClose = vi.fn();

        render(
            <MemberDetailDrawer
                member={baseMember}
                currentUserId={1}
                branches={branches}
                seatGovernance={seatGovernance}
                customRoles={customRoles}
                canManageTeam
                canManageRoles
                isCurrentUserOwner
                onClose={onClose}
                onSuccess={onSuccess}
                onError={vi.fn()}
            />
        );

        expect(screen.getByTestId('member-effective-permissions-summary')).toHaveTextContent('Head Receptionist');
        expect(screen.getByTestId('member-effective-permissions-summary')).toHaveTextContent('−1 restricted');

        // Unassign custom role while keeping existing individual restriction intact
        fireEvent.change(screen.getByTestId('select-custom-role'), { target: { value: '' } });

        fireEvent.click(screen.getByTestId('btn-save-member-drawer'));

        await waitFor(() => {
            expect(patchMock).toHaveBeenCalledWith(
                '/app/foundation/members/42',
                expect.objectContaining({
                    custom_role_id: null,
                    capability_overrides: { 'reports.view': false },
                })
            );
            expect(onSuccess).toHaveBeenCalled();
        });
    });

    it('passes optional custom_role_id when sending workforce invitation', async () => {
        const postMock = vi.mocked(axios.post).mockResolvedValueOnce({
            data: { success: true, message: 'Workforce invitation sent.' },
        });
        const onSuccess = vi.fn();

        render(
            <InviteTeamModal
                isOpen
                branches={branches}
                customRoles={customRoles}
                onClose={vi.fn()}
                onSuccess={onSuccess}
                onError={vi.fn()}
            />
        );

        fireEvent.change(screen.getByTestId('input-invite-first-name'), { target: { value: 'Maya' } });
        fireEvent.change(screen.getByTestId('input-invite-last-name'), { target: { value: 'Tan' } });
        fireEvent.change(screen.getByTestId('input-invite-email'), { target: { value: 'maya@clinic.test' } });
        fireEvent.change(screen.getByTestId('select-invite-custom-role'), { target: { value: '101' } });

        fireEvent.click(screen.getByTestId('btn-submit-invitation'));

        await waitFor(() => {
            expect(postMock).toHaveBeenCalledWith(
                '/app/foundation/invitations',
                expect.objectContaining({
                    email: 'maya@clinic.test',
                    custom_role_id: 101,
                })
            );
            expect(onSuccess).toHaveBeenCalled();
        });
    });

    it('renders Custom Checklist Roles in Workforce Roles tab for Owner and locks creation for non-Owners', () => {
        const sharedNavigation = {
            banner: null,
            is_read_only: false,
            subscription_state: 'active',
            items: [],
        };
        const sharedEffectiveAccess: EffectiveAccessProjection = {
            subscription_state: 'active',
            plan_code: 'clinic-pro',
            entitlements: ['emr', 'queue', 'clinic_billing', 'reports'],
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
        };

        const { rerender } = render(
            <AdminWorkforce
                auth={{ user: { id: 1, name: 'Owner', email: 'o@clinic.test', role: 'org_owner' } }}
                tenant={{ id: 1, name: 'Clinic A', slug: 'clinic-a', status: 'active', role: 'org_owner', timezone: 'Asia/Manila', currency: 'PHP' }}
                branch={{ id: 20, name: 'Makati Flagship', status: 'active', role: 'branch_admin', is_org_admin_bypass: true }}
                capabilities={{}}
                navigation={sharedNavigation}
                effectiveAccess={sharedEffectiveAccess}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: true,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_custom_roles: true,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                branches={branches}
                members={[baseMember]}
                customRoles={customRoles}
                seatGovernance={seatGovernance}
                initialTab="roles"
            />
        );

        expect(screen.getByTestId('custom-roles-section')).toBeInTheDocument();
        expect(screen.getByTestId('btn-create-custom-role')).toBeInTheDocument();
        expect(screen.getByTestId('custom-role-card-101')).toBeInTheDocument();
        expect(screen.getByTestId('btn-archive-custom-role-101')).toBeInTheDocument();

        rerender(
            <AdminWorkforce
                auth={{ user: { id: 2, name: 'Admin', email: 'a@clinic.test', role: 'admin' } }}
                tenant={{ id: 1, name: 'Clinic A', slug: 'clinic-a', status: 'active', role: 'admin', timezone: 'Asia/Manila', currency: 'PHP' }}
                branch={{ id: 20, name: 'Makati Flagship', status: 'active', role: 'branch_admin', is_org_admin_bypass: true }}
                capabilities={{}}
                navigation={sharedNavigation}
                effectiveAccess={{ ...sharedEffectiveAccess, role: 'admin' }}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: true,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_custom_roles: false,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                branches={branches}
                members={[baseMember]}
                customRoles={customRoles}
                seatGovernance={seatGovernance}
                initialTab="roles"
            />
        );

        expect(screen.queryByTestId('btn-create-custom-role')).not.toBeInTheDocument();
        expect(screen.getByText(/Clinic Owner governance required/i)).toBeInTheDocument();
    });
});
