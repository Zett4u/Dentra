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

    it('renders the 5 unified workforce tabs and defaults to Staff Directory', () => {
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
                initialTab="directory"
            />
        );

        // Header & Plan
        expect(screen.getAllByText('Workforce Management').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByTestId('btn-hero-invite-staff')).toBeInTheDocument();

        // 6 Canonical Tabs
        expect(screen.getByTestId('tab-staff-directory')).toBeInTheDocument();
        expect(screen.getByTestId('tab-doctor-profiles')).toBeInTheDocument();
        expect(screen.getByTestId('tab-workforce-schedules')).toBeInTheDocument();
        expect(screen.getByTestId('tab-invitations-queue')).toBeInTheDocument();
        expect(screen.getByTestId('tab-branch-matrix')).toBeInTheDocument();
        expect(screen.getByTestId('tab-roles-matrix')).toBeInTheDocument();

        // Staff Directory Active
        expect(screen.getByTestId('section-staff-directory')).toBeInTheDocument();
        expect(screen.getAllByText('Dr. Victoria Owner').length).toBeGreaterThanOrEqual(1);
        expect(screen.getByText('Maria Receptionist')).toBeInTheDocument();
    });

    it('navigates to Doctor Profiles & Verification tab and displays credentials and PRC status', () => {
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
                initialTab="directory"
            />
        );

        fireEvent.click(screen.getByTestId('tab-doctor-profiles'));

        expect(screen.getByTestId('section-doctor-verification')).toBeInTheDocument();
        expect(screen.getByText('PRC-0987654')).toBeInTheDocument();
        expect(screen.getByText('Orthodontics')).toBeInTheDocument();
        expect(screen.getAllByText('Verified PRC').length).toBeGreaterThanOrEqual(1);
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
