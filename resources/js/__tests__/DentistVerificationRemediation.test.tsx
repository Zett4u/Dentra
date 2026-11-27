import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import { DentistCredentialsModal } from '@/Components/Admin/DentistCredentialsModal';
import { WorkforceStaffCard } from '@/Components/Workforce/WorkforceStaffCard';
import Workforce from '@/Pages/Admin/Workforce';
import type { FoundationDentist, FoundationMember } from '@/Components/Admin/types';

vi.mock('axios');

const mockReload = vi.fn();

vi.mock('@inertiajs/react', async () => {
    const actual = await vi.importActual<any>('@inertiajs/react');
    return {
        ...actual,
        Head: ({ title }: { title?: string }) => <title>{title}</title>,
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
            reload: (...args: any[]) => mockReload(...args),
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

const branches = [
    {
        id: 101,
        name: 'Makati Flagship Branch',
        slug: 'mnl-main',
        status: 'active' as const,
        address: 'Makati',
        phone: '09170000001',
        operating_hours: '09:00-18:00',
        memberships_count: 3,
    },
];

const unverifiedDentist: FoundationDentist = {
    id: 11,
    user_id: 21,
    name: 'Dr. Elena Reyes',
    email: 'elena@dentra.ph',
    license_number: 'PRC-2026-001',
    specialization: 'General Dentistry',
    primary_branch_id: 101,
    chair_assignment: 'Chair 1',
    verification_status: 'unverified',
    is_verified: false,
    verified_at: null,
    can_prescribe: true,
    can_supervise: false,
    can_collect_payments: false,
    schedules: [],
};

const missingLicenseDentist: FoundationDentist = {
    ...unverifiedDentist,
    id: 12,
    user_id: 22,
    name: 'Dr. Marco Santos',
    email: 'marco@dentra.ph',
    license_number: '',
};

const revokedDentist: FoundationDentist = {
    ...unverifiedDentist,
    id: 13,
    user_id: 23,
    name: 'Dr. Carlo Cruz',
    email: 'carlo@dentra.ph',
    license_number: 'PRC-REV-999',
    verification_status: 'revoked',
    is_verified: false,
};

const verifiedDentist: FoundationDentist = {
    ...unverifiedDentist,
    id: 14,
    user_id: 24,
    name: 'Dr. Sofia Lim',
    email: 'sofia@dentra.ph',
    license_number: 'PRC-VER-777',
    verification_status: 'verified',
    is_verified: true,
    verified_at: '2026-11-20T09:00:00Z',
};

const workforceMembers: FoundationMember[] = [
    {
        user_id: 21,
        name: 'Dr. Elena Reyes',
        email: 'elena@dentra.ph',
        tenant_role: 'doctor',
        staff_category: 'dentist',
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101],
        schedules: [],
    },
    {
        user_id: 22,
        name: 'Dr. Marco Santos',
        email: 'marco@dentra.ph',
        tenant_role: 'doctor',
        staff_category: 'dentist',
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101],
        schedules: [],
    },
    {
        user_id: 24,
        name: 'Dr. Sofia Lim',
        email: 'sofia@dentra.ph',
        tenant_role: 'doctor',
        staff_category: 'dentist',
        status: 'active',
        primary_branch_id: 101,
        assigned_branch_ids: [101],
        schedules: [],
    },
];

const revokedDentistMember: FoundationMember = {
    user_id: 23,
    name: 'Dr. Carlo Cruz',
    email: 'carlo@dentra.ph',
    tenant_role: 'doctor',
    staff_category: 'dentist',
    status: 'active',
    primary_branch_id: 101,
    assigned_branch_ids: [101],
    schedules: [],
};

const workforceMembersWithRevoked: FoundationMember[] = [
    ...workforceMembers,
    revokedDentistMember,
];

describe('REM-MOD02-06: Dentist Verification UI Remediation Coverage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1280 });
    });

    describe('A. DentistCredentialsModal (REM-MOD02-01 & REM-MOD02-03)', () => {
        it('defaults canVerify=false (fail-closed) and hides verification controls when unauthorized', () => {
            const { rerender } = render(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    onClose={vi.fn()}
                    onSuccess={vi.fn()}
                    onError={vi.fn()}
                />
            );
            expect(screen.queryByTestId('btn-verify-dentist-credentials')).toBeNull();
            expect(screen.getByTestId('btn-submit-dentist-credentials')).toHaveTextContent('Save Credentials');

            rerender(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    canVerify={false}
                    onClose={vi.fn()}
                    onSuccess={vi.fn()}
                    onError={vi.fn()}
                />
            );
            expect(screen.queryByTestId('btn-verify-dentist-credentials')).toBeNull();

            rerender(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    canVerify={true}
                    onClose={vi.fn()}
                    onSuccess={vi.fn()}
                    onError={vi.fn()}
                />
            );
            expect(screen.getByTestId('btn-verify-dentist-credentials')).toHaveTextContent('Save & Verify Doctor');
            expect(screen.getByTestId('btn-submit-dentist-credentials')).toHaveTextContent('Save Info Only');
        });

        it('handles Save Info Only success, HTTP failure, and HTTP 200 success:false safely', async () => {
            const onSuccess = vi.fn();
            const onError = vi.fn();
            const onClose = vi.fn();

            // 1. HTTP 200 { success: false } does not close modal or trigger onSuccess
            (axios.post as any).mockResolvedValueOnce({ data: { success: false, message: 'Invalid PRC pattern' } });
            render(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    canVerify={true}
                    onClose={onClose}
                    onSuccess={onSuccess}
                    onError={onError}
                />
            );
            fireEvent.click(screen.getByTestId('btn-submit-dentist-credentials'));
            await waitFor(() => expect(onError).toHaveBeenCalledWith('Invalid PRC pattern'));
            expect(onSuccess).not.toHaveBeenCalled();
            expect(onClose).not.toHaveBeenCalled();

            // 2. HTTP error retains modal and reports error
            (axios.post as any).mockRejectedValueOnce({ response: { status: 422, data: { message: 'License invalid' } } });
            fireEvent.click(screen.getByTestId('btn-submit-dentist-credentials'));
            await waitFor(() => expect(onError).toHaveBeenCalledWith('License invalid'));
            expect(onClose).not.toHaveBeenCalled();

            // 3. Success closes modal and calls onSuccess
            (axios.post as any).mockResolvedValueOnce({ data: { success: true, message: 'Saved OK' } });
            fireEvent.click(screen.getByTestId('btn-submit-dentist-credentials'));
            await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Saved OK'));
            expect(onClose).toHaveBeenCalledTimes(1);
        });

        it('executes Save & Verify sequentially when both succeed and prevents verification call if save fails', async () => {
            const onSuccess = vi.fn();
            const onError = vi.fn();
            const onClose = vi.fn();
            const onRefresh = vi.fn();

            // 1. Save fails -> verify never called
            (axios.post as any).mockRejectedValueOnce({ response: { status: 422, data: { message: 'Save failed' } } });
            const { rerender } = render(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    canVerify={true}
                    onClose={onClose}
                    onSuccess={onSuccess}
                    onError={onError}
                    onRefresh={onRefresh}
                />
            );

            fireEvent.click(screen.getByTestId('btn-verify-dentist-credentials'));
            await waitFor(() => expect(onError).toHaveBeenCalledWith('Save failed'));
            expect(axios.post).toHaveBeenCalledTimes(1);
            expect(onRefresh).not.toHaveBeenCalled();

            // 2. Both succeed
            vi.clearAllMocks();
            (axios.post as any)
                .mockResolvedValueOnce({ data: { success: true, profile: { verification_status: 'unverified' } } })
                .mockResolvedValueOnce({ data: { success: true, message: 'Doctor Dr. Elena Reyes credentials verified.' } });

            rerender(
                <DentistCredentialsModal
                    dentist={{ ...unverifiedDentist }}
                    branches={branches}
                    canVerify={true}
                    onClose={onClose}
                    onSuccess={onSuccess}
                    onError={onError}
                    onRefresh={onRefresh}
                />
            );

            fireEvent.click(screen.getByTestId('btn-verify-dentist-credentials'));
            await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Doctor Dr. Elena Reyes credentials verified.'));
            expect(axios.post).toHaveBeenNthCalledWith(
                1,
                '/app/foundation/dentists/21/credentials',
                expect.objectContaining({ license_number: 'PRC-2026-001' })
            );
            expect(axios.post).toHaveBeenNthCalledWith(2, '/app/foundation/dentists/21/verify', { can_prescribe: true });
            expect(onRefresh).toHaveBeenCalledTimes(1);
            expect(onClose).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['HTTP 403', { response: { status: 403, data: { message: 'Clinic Admin standing required.' } } }],
            ['HTTP 422', { response: { status: 422, data: { message: 'License expired.' } } }],
            ['HTTP 500', { response: { status: 500, data: { message: 'Internal server error' } } }],
        ])('reports partial success, refreshes parent, keeps modal open, and allows clean retry when verify fails with %s', async (_label, verifyErr) => {
            const onSuccess = vi.fn();
            const onError = vi.fn();
            const onClose = vi.fn();
            const onRefresh = vi.fn();

            (axios.post as any)
                .mockResolvedValueOnce({ data: { success: true, profile: { verification_status: 'unverified' } } })
                .mockRejectedValueOnce(verifyErr);

            render(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    canVerify={true}
                    onClose={onClose}
                    onSuccess={onSuccess}
                    onError={onError}
                    onRefresh={onRefresh}
                />
            );

            fireEvent.click(screen.getByTestId('btn-verify-dentist-credentials'));

            await waitFor(() => expect(screen.getByTestId('modal-partial-save-notice')).toBeInTheDocument());
            expect(screen.getByTestId('modal-partial-save-notice')).toHaveTextContent(/Credentials were saved, but doctor verification failed/i);
            expect(onRefresh).toHaveBeenCalledTimes(1);
            expect(onSuccess).not.toHaveBeenCalled();
            expect(onClose).not.toHaveBeenCalled();
            expect(screen.getByTestId('btn-verify-dentist-credentials')).toHaveTextContent('Retry Verification');

            // Retry Verification without editing form skips redundant credentials POST and verifies directly
            (axios.post as any).mockResolvedValueOnce({ data: { success: true, message: 'Verified on retry' } });
            fireEvent.click(screen.getByTestId('btn-verify-dentist-credentials'));
            await waitFor(() => expect(onSuccess).toHaveBeenCalledWith('Verified on retry'));
            expect(axios.post).toHaveBeenCalledTimes(3);
            expect(axios.post).toHaveBeenNthCalledWith(3, '/app/foundation/dentists/21/verify', { can_prescribe: true });
        });

        it('handles Save succeeds + Verify returns HTTP 200 {success:false} without claiming verification', async () => {
            const onSuccess = vi.fn();
            const onError = vi.fn();
            const onClose = vi.fn();
            const onRefresh = vi.fn();

            (axios.post as any)
                .mockResolvedValueOnce({ data: { success: true } })
                .mockResolvedValueOnce({ data: { success: false, message: 'Standing blocked' } });

            render(
                <DentistCredentialsModal
                    dentist={unverifiedDentist}
                    branches={branches}
                    canVerify={true}
                    onClose={onClose}
                    onSuccess={onSuccess}
                    onError={onError}
                    onRefresh={onRefresh}
                />
            );

            fireEvent.click(screen.getByTestId('btn-verify-dentist-credentials'));
            await waitFor(() => expect(screen.getByTestId('modal-partial-save-notice')).toHaveTextContent('Standing blocked'));
            expect(onRefresh).toHaveBeenCalledTimes(1);
            expect(onSuccess).not.toHaveBeenCalled();
            expect(onClose).not.toHaveBeenCalled();
        });

        it('prevents duplicate submission, blocks closing during submission, and handles nullable license safely', async () => {
            let resolveSave!: (value: any) => void;
            (axios.post as any).mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        resolveSave = resolve;
                    })
            );

            const onClose = vi.fn();
            render(
                <DentistCredentialsModal
                    dentist={{ ...missingLicenseDentist, license_number: null as any }}
                    branches={branches}
                    canVerify={true}
                    onClose={onClose}
                    onSuccess={vi.fn()}
                    onError={vi.fn()}
                />
            );

            // Empty/null license disables both Save & Verify and Save Info Only
            expect(screen.getByTestId('btn-verify-dentist-credentials')).toBeDisabled();
            expect(screen.getByTestId('btn-submit-dentist-credentials')).toBeDisabled();

            // Entering whitespace keeps disabled
            fireEvent.change(screen.getByTestId('input-dentist-prc'), { target: { value: '   ' } });
            expect(screen.getByTestId('btn-verify-dentist-credentials')).toBeDisabled();

            // Entering valid license enables and locks during inflight request
            fireEvent.change(screen.getByTestId('input-dentist-prc'), { target: { value: 'PRC-NEW-111' } });
            const verifyBtn = screen.getByTestId('btn-verify-dentist-credentials');
            fireEvent.click(verifyBtn);
            fireEvent.click(verifyBtn);
            expect(axios.post).toHaveBeenCalledTimes(1);
            expect(verifyBtn).toBeDisabled();

            // Escape cannot close while submitting
            fireEvent.keyDown(window, { key: 'Escape' });
            expect(onClose).not.toHaveBeenCalled();

            resolveSave({ data: { success: false, message: 'done' } });
            await waitFor(() => expect(screen.getByTestId('btn-verify-dentist-credentials')).not.toBeDisabled());
        });
    });

    describe('B & C. Workforce Desktop + Mobile + WorkforceStaffCard (REM-MOD02-02, 03, 04)', () => {
        it('renders 4 consolidated tabs (no Doctors tab), excludes revoked dentists from Pending Review filter, and handles empty-license vs valid verification in Staff Directory', async () => {
            const { container } = render(
                <Workforce
                    auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                    tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                    branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                    capabilities={{} as any}
                    navigation={{} as any}
                    adminPermissions={{ can_verify_doctors: true, can_invite_staff: true, can_manage_team: true, can_manage_schedules: true } as any}
                    members={workforceMembersWithRevoked}
                    dentists={[unverifiedDentist, missingLicenseDentist, revokedDentist, verifiedDentist]}
                    invitations={[]}
                    branches={branches as any}
                    initialTab="directory"
                />
            );

            // Four canonical tabs exist inside a non-wrapping tablist (separate Doctors tab removed)
            const tablist = screen.getByRole('tablist', { name: /Workforce management sections/i });
            expect(tablist.className).toContain('flex-nowrap');
            expect(screen.getByTestId('tab-staff-directory')).toBeInTheDocument();
            expect(screen.queryByTestId('tab-doctors-verification')).toBeNull();
            expect(screen.getByTestId('tab-invitations-queue')).toBeInTheDocument();
            expect(screen.getByTestId('tab-branch-matrix')).toBeInTheDocument();
            expect(screen.getByTestId('tab-roles-matrix')).toBeInTheDocument();

            // Filter Pending Review directly inside unified Staff Directory (excludes revoked Dr. Carlo Cruz)
            expect(screen.getByTestId('section-staff-directory')).toBeInTheDocument();
            const standingSelect = screen.getByLabelText('Doctor Standing');
            fireEvent.change(standingSelect, { target: { value: 'pending' } });
            expect(screen.getByText('Dr. Elena Reyes')).toBeInTheDocument();
            expect(screen.getByText('Dr. Marco Santos')).toBeInTheDocument();
            expect(screen.queryByText('Dr. Carlo Cruz')).toBeNull();
            expect(screen.queryByText('Dr. Sofia Lim')).toBeNull();

            // Revoked filter shows revoked doctor cleanly
            fireEvent.change(standingSelect, { target: { value: 'revoked' } });
            expect(screen.getByText('Dr. Carlo Cruz')).toBeInTheDocument();
            fireEvent.change(standingSelect, { target: { value: 'all' } });

            // Missing license doctor opens DentistCredentialsModal instead of firing /verify
            const marcoRow = screen.getByText('Dr. Marco Santos').closest('tr')!;
            fireEvent.click(marcoRow.querySelector('button[title="Verify Credentials"]')!);
            expect(axios.post).not.toHaveBeenCalled();
            expect(screen.getByTestId('dentist-credentials-modal')).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

            // Valid license doctor fires POST /verify once (duplicate click blocked while inflight)
            let resolveVerify!: (v: any) => void;
            (axios.post as any).mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        resolveVerify = resolve;
                    })
            );
            const elenaRow = screen.getByText('Dr. Elena Reyes').closest('tr')!;
            const verifyTrigger = elenaRow.querySelector('button[title="Verify Credentials"]') as HTMLButtonElement;
            fireEvent.click(verifyTrigger);
            expect(axios.post).toHaveBeenCalledTimes(1);
            expect(axios.post).toHaveBeenCalledWith('/app/foundation/dentists/21/verify');
            // Button disabled during loading prevents duplicate submission
            expect(elenaRow.querySelector('button[title="Verify Credentials"]')).toBeDisabled();

            resolveVerify({ data: { success: true, message: 'Verified Elena' } });
            await waitFor(() => expect(container).toHaveTextContent('Verified Elena'));
            expect(mockReload).toHaveBeenCalled();
        });

        it('displays conditional doctor credentials & standing filters on mobile Staff directory (390px)', () => {
            Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 390 });
            fireEvent(window, new Event('resize'));

            render(
                <Workforce
                    auth={{ user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                    tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                    branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                    capabilities={{} as any}
                    navigation={{} as any}
                    adminPermissions={{ can_verify_doctors: true, can_invite_staff: true, can_manage_team: true, can_manage_schedules: true } as any}
                    members={workforceMembersWithRevoked}
                    dentists={[unverifiedDentist, missingLicenseDentist, revokedDentist, verifiedDentist]}
                    invitations={[]}
                    branches={branches as any}
                    initialTab="directory"
                />
            );

            expect(screen.getByTestId('mobile-doctor-credentials-21')).toBeInTheDocument();
            expect(screen.getByTestId('mobile-doctor-credentials-24')).toHaveTextContent('PRC-VER-777');
            fireEvent.click(screen.getByTestId('btn-open-staff-filters'));
            expect(screen.getByText('Doctor PRC Standing')).toBeInTheDocument();
        });

        it('hides Verify Credentials in Workforce when can_verify_doctors is false', () => {
            render(
                <Workforce
                    auth={{ user: { id: 2, name: 'Branch Manager', email: 'bm@dentra.ph', role: 'branch_admin' } } as any}
                    tenant={{ id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' } as any}
                    branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                    capabilities={{} as any}
                    navigation={{} as any}
                    adminPermissions={{ can_verify_doctors: false, can_invite_staff: true, can_manage_team: true, can_manage_schedules: true } as any}
                    members={workforceMembers}
                    dentists={[unverifiedDentist]}
                    invitations={[]}
                    branches={branches as any}
                    initialTab="directory"
                />
            );

            const elenaRow = screen.getByText('Dr. Elena Reyes').closest('tr')!;
            expect(elenaRow.querySelector('button[title="Verify Credentials"]')).toBeNull();
        });

        it('WorkforceStaffCard shows Verify Credentials only for unverified doctors when authorized and not read-only', () => {
            const onVerify = vi.fn();
            const branchMap = new Map([[101, 'Makati Flagship Branch']]);
            const doctorMember = workforceMembers[0]!;

            const { container, rerender } = render(
                <WorkforceStaffCard
                    member={doctorMember}
                    branchNameById={branchMap}
                    canManageTeam={true}
                    canManageSchedules={true}
                    canVerifyDoctors={true}
                    isDoctorVerified={false}
                    isReadOnly={false}
                    isSubmitting={false}
                    isDoctor={true}
                    onViewProfile={vi.fn()}
                    onEditProfile={vi.fn()}
                    onConfigureSchedule={vi.fn()}
                    onDoctorCredentials={vi.fn()}
                    onVerifyDoctor={onVerify}
                    onSuspend={vi.fn()}
                    onRestore={vi.fn()}
                />
            );

            expect(screen.getByRole('button', { name: 'More actions for Dr. Elena Reyes' })).toBeInTheDocument();
            const verifyBtn = container.querySelector('button[title="Verify Credentials"]') as HTMLButtonElement;
            expect(verifyBtn).not.toBeNull();
            expect(verifyBtn).not.toBeDisabled();
            fireEvent.click(verifyBtn);
            expect(onVerify).toHaveBeenCalledTimes(1);

            // Hidden when already verified
            rerender(
                <WorkforceStaffCard
                    member={doctorMember}
                    branchNameById={branchMap}
                    canManageTeam={true}
                    canManageSchedules={true}
                    canVerifyDoctors={true}
                    isDoctorVerified={true}
                    isReadOnly={false}
                    isDoctor={true}
                    onViewProfile={vi.fn()}
                    onEditProfile={vi.fn()}
                    onConfigureSchedule={vi.fn()}
                    onDoctorCredentials={vi.fn()}
                    onVerifyDoctor={onVerify}
                    onSuspend={vi.fn()}
                    onRestore={vi.fn()}
                />
            );
            expect(container.querySelector('button[title="Verify Credentials"]')).toBeNull();

            // Hidden when unauthorized
            rerender(
                <WorkforceStaffCard
                    member={doctorMember}
                    branchNameById={branchMap}
                    canManageTeam={true}
                    canManageSchedules={true}
                    canVerifyDoctors={false}
                    isDoctorVerified={false}
                    isReadOnly={false}
                    isDoctor={true}
                    onViewProfile={vi.fn()}
                    onEditProfile={vi.fn()}
                    onConfigureSchedule={vi.fn()}
                    onDoctorCredentials={vi.fn()}
                    onVerifyDoctor={onVerify}
                    onSuspend={vi.fn()}
                    onRestore={vi.fn()}
                />
            );
            expect(container.querySelector('button[title="Verify Credentials"]')).toBeNull();

            // Disabled when read-only or submitting
            rerender(
                <WorkforceStaffCard
                    member={doctorMember}
                    branchNameById={branchMap}
                    canManageTeam={true}
                    canManageSchedules={true}
                    canVerifyDoctors={true}
                    isDoctorVerified={false}
                    isReadOnly={true}
                    isSubmitting={true}
                    isDoctor={true}
                    onViewProfile={vi.fn()}
                    onEditProfile={vi.fn()}
                    onConfigureSchedule={vi.fn()}
                    onDoctorCredentials={vi.fn()}
                    onVerifyDoctor={onVerify}
                    onSuspend={vi.fn()}
                    onRestore={vi.fn()}
                />
            );
            expect(container.querySelector('button[title="Verify Credentials"]')).toBeDisabled();
        });
    });
});
