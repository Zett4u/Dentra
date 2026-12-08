import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import Workforce from '../Pages/Admin/Workforce';
import type { FoundationDentist, FoundationInvitation, FoundationMember } from '../Components/Admin/types';

vi.mock('@inertiajs/react', async () => {
    const actual = await vi.importActual<any>('@inertiajs/react');
    return {
        ...actual,
        Head: ({ title }: { title: string }) => <title>{title}</title>,
        Link: ({ href, children, ...props }: any) => (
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
                tenant: { id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' },
                branch: { id: 101, name: 'Makati Flagship Branch', timezone: 'Asia/Manila' },
                navigation: { is_read_only: false, effective_access: { is_read_only: false, is_admin: true } },
                effectiveAccess: { is_read_only: false, is_admin: true },
            },
        }),
    };
});

describe('DENTRA V2 — Unified Workforce Management Console', () => {
    const mockMembers: FoundationMember[] = [
        {
            user_id: 1,
            name: 'Dr. Victoria Owner',
            email: 'owner@dentra.ph',
            tenant_role: 'org_owner',
            status: 'active',
            primary_branch_id: 101,
            assigned_branch_ids: [101, 102],
            schedules: [
                {
                    branch_id: 101,
                    mon_working: true,
                    mon_start: '09:00:00',
                    mon_end: '18:00:00',
                    tue_working: true,
                    tue_start: '09:00:00',
                    tue_end: '18:00:00',
                    wed_working: false,
                    wed_start: '09:00:00',
                    wed_end: '18:00:00',
                    thu_working: true,
                    thu_start: '09:00:00',
                    thu_end: '18:00:00',
                    fri_working: true,
                    fri_start: '09:00:00',
                    fri_end: '18:00:00',
                    sat_working: false,
                    sat_start: '09:00:00',
                    sat_end: '18:00:00',
                    sun_working: false,
                    sun_start: '09:00:00',
                    sun_end: '18:00:00',
                    lunch_start: '12:00:00',
                    lunch_end: '13:00:00',
                    slot_duration_minutes: 30,
                    appointment_buffer_minutes: 0,
                    max_patients_per_day: 16,
                },
            ],
        },
        {
            user_id: 2,
            name: 'Maria Receptionist',
            email: 'maria@dentra.ph',
            tenant_role: 'staff',
            staff_category: 'receptionist',
            status: 'active',
            primary_branch_id: 101,
            assigned_branch_ids: [101],
            schedules: [
                {
                    branch_id: 101,
                    mon_working: true,
                    mon_start: '08:00:00',
                    mon_end: '17:00:00',
                    tue_working: false,
                    tue_start: '08:00:00',
                    tue_end: '17:00:00',
                    wed_working: true,
                    wed_start: '08:00:00',
                    wed_end: '17:00:00',
                    thu_working: false,
                    thu_start: '08:00:00',
                    thu_end: '17:00:00',
                    fri_working: true,
                    fri_start: '08:00:00',
                    fri_end: '17:00:00',
                    sat_working: false,
                    sat_start: '08:00:00',
                    sat_end: '17:00:00',
                    sun_working: false,
                    sun_start: '08:00:00',
                    sun_end: '17:00:00',
                    lunch_start: '12:00:00',
                    lunch_end: '13:00:00',
                    slot_duration_minutes: 30,
                    appointment_buffer_minutes: 0,
                    max_patients_per_day: 16,
                },
            ],
        },
    ];

    const mockDentists: FoundationDentist[] = [
        {
            id: 5,
            user_id: 1,
            name: 'Dr. Victoria Owner',
            email: 'owner@dentra.ph',
            specialization: 'Orthodontics',
            license_number: 'PRC-0987654',
            is_verified: true,
            verification_status: 'verified',
            verified_at: '2026-01-15T08:00:00Z',
            can_prescribe: true,
            can_supervise: true,
            schedules: mockMembers[0]?.schedules ?? [],
        },
    ];

    const mockInvitations: FoundationInvitation[] = [
        {
            id: 201,
            email: 'newdoc@dentra.ph',
            first_name: 'Dr. Sarah',
            last_name: 'Tan',
            full_name: 'Dr. Sarah Tan',
            role: 'doctor',
            staff_category: null,
            status: 'pending',
            branch_ids: [101],
            primary_branch_id: 101,
            primary_branch_name: 'Makati Flagship Branch',
            license_number: null,
            specialization: null,
            sent_count: 1,
            last_sent_at: '2026-11-20T10:00:00Z',
            expires_at: '2026-11-27T10:00:00Z',
            accepted_at: null,
            revoked_at: null,
            invited_by_name: 'Dr. Victoria Owner',
        },
    ];

    const mockBranches = [
        { id: 101, name: 'Makati Flagship Branch' },
        { id: 102, name: 'BGC Satellite Branch' },
    ];

    const mockSeatGovernance = {
        plan_code: 'pro',
        subscription_status: 'active',
        max_users: 25,
        reserved_seats: 9,
        used_users: 8,
        pending_invitations: 1,
        remaining_seats: 16,
        is_at_capacity: false,
        can_invite_more: true,
        role_permission_matrix: [
            {
                category: 'Patient Registration',
                org_owner: 'Full',
                admin: 'Full',
                branch_admin: 'Full',
                doctor_verified: 'View Only',
                doctor_unverified: 'View Only',
                receptionist: 'Full',
            },
        ],
    };

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders the 4 canonical workforce tabs (no separate Doctors tab) and shows conditional doctor credentials inside Staff Directory', () => {
        const membersWithDoctor: FoundationMember[] = [
            ...mockMembers,
            {
                user_id: 3,
                name: 'Dr. Danilo Cruz',
                email: 'cruz@dentra.ph',
                tenant_role: 'doctor',
                staff_category: 'dentist',
                status: 'active',
                primary_branch_id: 101,
                assigned_branch_ids: [101],
                schedules: mockMembers[0]?.schedules ?? [],
            },
        ];
        const dentistsWithDoctor: FoundationDentist[] = [
            ...mockDentists,
            {
                id: 6,
                user_id: 3,
                name: 'Dr. Danilo Cruz',
                email: 'cruz@dentra.ph',
                specialization: 'Orthodontics',
                license_number: 'PRC-0987654',
                primary_branch_id: 101,
                is_verified: true,
                verification_status: 'verified',
                verified_at: '2026-01-15T08:00:00Z',
                can_prescribe: true,
                can_supervise: true,
                schedules: mockMembers[0]?.schedules ?? [],
            },
        ];

        render(
            <Workforce
                auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                capabilities={{} as any}
                navigation={{} as any}
                members={membersWithDoctor}
                dentists={dentistsWithDoctor}
                invitations={mockInvitations}
                branches={mockBranches as any}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: false,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                initialTab="directory"
            />
        );

        // Header & Plan
        expect(screen.getAllByText('Workforce Management').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByTestId('btn-hero-invite-staff')).toBeInTheDocument();

        // 4 Canonical Tabs (Doctors tab removed cleanly from visible navigation)
        expect(screen.getByTestId('tab-staff-directory')).toBeInTheDocument();
        expect(screen.queryByTestId('tab-doctors-verification')).toBeNull();
        expect(screen.queryByTestId('tab-doctor-profiles')).toBeNull();
        expect(screen.queryByTestId('tab-workforce-schedules')).toBeNull();
        expect(screen.getByTestId('tab-invitations-queue')).toBeInTheDocument();
        expect(screen.getByTestId('tab-branch-matrix')).toBeInTheDocument();
        expect(screen.getByTestId('tab-roles-matrix')).toBeInTheDocument();

        // Staff Directory shows both Doctors (with credentials) and Non-Doctors (without doctor credentials)
        expect(screen.getByTestId('section-staff-directory')).toBeInTheDocument();
        expect(screen.getAllByText('Dr. Victoria Owner').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('Dr. Danilo Cruz')).toBeInTheDocument();
        expect(screen.getByText('Maria Receptionist')).toBeInTheDocument();
        expect(screen.getByText('PRC-0987654')).toBeInTheDocument();
        expect(screen.getByText('Orthodontics')).toBeInTheDocument();
        expect(screen.getAllByText('Verified PRC').length).toBeGreaterThanOrEqual(1);

        // Role filter matches Profile Clinic Role choices cleanly
        const roleFilterSelect = screen.getByLabelText('Role') as HTMLSelectElement;
        expect(Array.from(roleFilterSelect.options).map((o) => o.text)).toEqual([
            'All Roles',
            'Receptionist',
            'Dentist',
            'Branch Manager',
            'Clinic Administrator',
            'Clinic Owner',
        ]);

        // Open Doctor profile drawer -> conditional Professional Credentials & single Clinic Role ("Dentist") shown without redundant Staff Category
        const cruzRow = screen.getByText('Dr. Danilo Cruz').closest('tr')!;
        fireEvent.click(cruzRow.querySelector('button[title="Edit Profile & Roles"]')!);
        expect(screen.getByTestId('drawer-doctor-credentials-section')).toBeInTheDocument();
        expect(screen.getByTestId('drawer-edit-credentials-3')).toBeInTheDocument();
        const roleSelect = screen.getByTestId('select-member-role') as HTMLSelectElement;
        expect(roleSelect.value).toBe('doctor');
        expect(roleSelect.options[roleSelect.selectedIndex]?.text).toBe('Dentist');
        expect(Array.from(roleSelect.options).map((o) => o.text)).toEqual([
            'Receptionist',
            'Dentist',
            'Branch Manager',
            'Clinic Administrator',
            'Clinic Owner',
        ]);
        expect(screen.queryByTestId('select-member-staff-category')).toBeNull();
        expect(screen.queryByText(/Doctor \/ Dentist/i)).toBeNull();

        // Invite modal also uses the synced single Clinic Role dropdown with "Dentist" (admin roles hidden when can_verify_doctors is false)
        fireEvent.click(screen.getByTestId('btn-hero-invite-staff'));
        const inviteSelect = screen.getByTestId('select-invite-role') as HTMLSelectElement;
        expect(Array.from(inviteSelect.options).map((o) => o.text)).toEqual([
            'Receptionist',
            'Dentist',
        ]);
    });

    it('maps legacy initialTab="doctors" gracefully to Staff Directory filtered to Dentist', () => {
        const membersWithDoctor: FoundationMember[] = [
            ...mockMembers,
            {
                user_id: 3,
                name: 'Dr. Danilo Cruz',
                email: 'cruz@dentra.ph',
                tenant_role: 'doctor',
                staff_category: 'dentist',
                status: 'active',
                primary_branch_id: 101,
                assigned_branch_ids: [101],
                schedules: [],
            },
        ];
        render(
            <Workforce
                auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                capabilities={{} as any}
                navigation={{} as any}
                members={membersWithDoctor}
                dentists={mockDentists}
                invitations={mockInvitations}
                branches={mockBranches as any}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: false,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                initialTab="doctors"
            />
        );

        expect(screen.getByTestId('section-staff-directory')).toBeInTheDocument();
        expect(screen.getByText('Dr. Danilo Cruz')).toBeInTheDocument();
        expect(screen.queryByText('Maria Receptionist')).toBeNull();
    });

    it('navigates to Workforce Schedules tab and supports scheduling both Doctors AND Receptionists', () => {
        render(
            <Workforce
                auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                capabilities={{} as any}
                navigation={{} as any}
                members={mockMembers}
                dentists={mockDentists}
                invitations={mockInvitations}
                branches={mockBranches as any}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: false,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                initialTab="schedules"
            />
        );

        expect(screen.getByTestId('section-workforce-schedules')).toBeInTheDocument();

        // Both Doctor and Receptionist appear in Workforce Schedules
        expect(screen.getAllByText('Dr. Victoria Owner').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('Maria Receptionist')).toBeInTheDocument();

        // Schedule Action buttons exist for both
        expect(screen.getByTestId('btn-schedule-1')).toBeInTheDocument();
        expect(screen.getByTestId('btn-schedule-2')).toBeInTheDocument();

        // Open schedule modal for Receptionist
        fireEvent.click(screen.getByTestId('btn-schedule-2'));

        // Modal should open for Receptionist (not Doctor appointment slots)
        expect(screen.getByTestId('dentist-schedule-modal')).toBeInTheDocument();
        expect(screen.getAllByText(/Maria Receptionist/i).length).toBeGreaterThanOrEqual(2);
        expect(screen.queryByTestId('schedule-buffer-minutes')).toBeNull();
        expect(screen.queryByTestId('schedule-max-patients')).toBeNull();
    });

    it('navigates to Invitations Queue, Branch Assignment Matrix, and Roles tabs cleanly', () => {
        render(
            <Workforce
                auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                capabilities={{} as any}
                navigation={{} as any}
                members={mockMembers}
                dentists={mockDentists}
                invitations={mockInvitations}
                branches={mockBranches as any}
                seatGovernance={mockSeatGovernance as any}
                adminPermissions={{
                    can_manage_team: true,
                    can_invite_staff: true,
                    can_verify_doctors: false,
                    can_create_branches: true,
                    can_edit_branches: true,
                    can_toggle_branches: true,
                    can_manage_preferences: true,
                    can_manage_roles: true,
                    can_manage_schedules: true,
                    can_export_data: true,
                }}
                initialTab="invitations"
            />
        );

        // Invitations Queue
        expect(screen.getByTestId('section-invitations-queue')).toBeInTheDocument();
        expect(screen.getByText('newdoc@dentra.ph')).toBeInTheDocument();
        expect(screen.getByText('Dr. Sarah Tan')).toBeInTheDocument();

        // Switch to Matrix
        fireEvent.click(screen.getByTestId('tab-branch-matrix'));
        expect(screen.getByTestId('section-branch-matrix')).toBeInTheDocument();
        expect(screen.getAllByText('Makati Flagship Branch').length).toBeGreaterThanOrEqual(1);
        expect(screen.getAllByText('BGC Satellite Branch').length).toBeGreaterThanOrEqual(1);

        // Switch to Roles Matrix
        fireEvent.click(screen.getByTestId('tab-roles-matrix'));
        expect(screen.getByTestId('section-roles-matrix')).toBeInTheDocument();
        expect(screen.getByTestId('roles-permissions-matrix')).toBeInTheDocument();
        expect(screen.getByText('Patient Registration')).toBeInTheDocument();
    });

    it('disables mutation actions in expired read-only mode', () => {
        render(
            <Workforce
                auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                capabilities={{} as any}
                navigation={{} as any}
                effectiveAccess={{ is_read_only: true, is_admin: true } as any}
                members={mockMembers}
                dentists={mockDentists}
                invitations={mockInvitations}
                branches={mockBranches as any}
                adminPermissions={{
                    can_manage_team: false,
                    can_invite_staff: false,
                    can_verify_doctors: false,
                    can_create_branches: false,
                    can_edit_branches: false,
                    can_toggle_branches: false,
                    can_manage_preferences: false,
                    can_manage_roles: false,
                    can_manage_schedules: false,
                    can_export_data: false,
                }}
                initialTab="schedules"
            />
        );

        // Invite button is hidden when read-only
        expect(screen.queryByTestId('btn-hero-invite-staff')).toBeNull();

        // Shift configuration button is disabled
        expect(screen.getByTestId('btn-schedule-1')).toBeDisabled();
        expect(screen.getByTestId('btn-schedule-2')).toBeDisabled();
    });
});
