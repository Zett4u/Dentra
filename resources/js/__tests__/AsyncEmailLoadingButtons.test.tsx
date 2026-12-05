import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import axios from 'axios';
import { InviteTeamModal } from '@/Components/Admin/InviteTeamModal';
import { MemberDetailDrawer } from '@/Components/Admin/MemberDetailDrawer';
import Invitations from '@/Pages/Admin/Invitations';
import FollowUpCenterIndex from '@/Pages/FollowUp/Index';
import { AppointmentQuickView } from '@/Pages/Appointments/Components/AppointmentQuickView';
import type { FoundationBranch, FoundationInvitation, FoundationMember } from '@/Components/Admin/types';

vi.mock('axios');
const mockedAxios = vi.mocked(axios, true);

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
            patch: vi.fn(),
            reload: vi.fn(),
        },
        usePage: () => ({
            url: '/app/admin/invitations',
            props: {
                auth: { user: { id: 1, name: 'Dr. Victoria Owner', email: 'owner@dentra.ph', role: 'org_owner' } },
                tenant: { id: 10, name: 'Dentra Manila Dental Clinic', slug: 'dentra-manila' },
                branch: { id: 101, name: 'Makati Flagship Branch', timezone: 'Asia/Manila' },
                capabilities: {},
                navigation: { is_read_only: false, effective_access: { is_read_only: false, is_admin: true } },
                effectiveAccess: { is_read_only: false, is_admin: true },
            },
        }),
    };
});

function createDeferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe('Asynchronous Email Loading-Button Lifecycle', () => {
    const branches: FoundationBranch[] = [
        { id: 101, name: 'Makati Flagship', code: 'MKT', is_active: true } as unknown as FoundationBranch,
    ];

    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('InviteTeamModal disables submit while in-flight, prevents duplicates, and clears loading immediately on API resolve or error', async () => {
        const deferred = createDeferred<any>();
        mockedAxios.post.mockReturnValueOnce(deferred.promise);

        const onSuccess = vi.fn();
        const onError = vi.fn();
        const onClose = vi.fn();

        render(
            <InviteTeamModal
                isOpen={true}
                onClose={onClose}
                branches={branches}
                onSuccess={onSuccess}
                onError={onError}
            />
        );

        fireEvent.change(screen.getByTestId('input-invite-first-name'), { target: { value: 'Camille' } });
        fireEvent.change(screen.getByTestId('input-invite-last-name'), { target: { value: 'Mendoza' } });
        fireEvent.change(screen.getByTestId('input-invite-email'), { target: { value: 'camille@clinic.test' } });

        const submitBtn = screen.getByTestId('btn-submit-invitation') as HTMLButtonElement;
        expect(submitBtn.disabled).toBe(false);

        fireEvent.click(submitBtn);
        await waitFor(() => {
            expect(submitBtn.disabled).toBe(true);
            expect(submitBtn.textContent).toContain('Sending Invitation...');
        });
        expect(mockedAxios.post).toHaveBeenCalledTimes(1);

        deferred.resolve({ data: { success: true, message: 'Invitation queued.' } });
        await waitFor(() => {
            expect(onSuccess).toHaveBeenCalledWith('Invitation queued.', null);
            expect(onClose).toHaveBeenCalledTimes(1);
            expect(submitBtn.disabled).toBe(false);
        });

        const failedDeferred = createDeferred<any>();
        mockedAxios.post.mockReturnValueOnce(failedDeferred.promise);
        fireEvent.change(screen.getByTestId('input-invite-first-name'), { target: { value: 'Ana' } });
        fireEvent.change(screen.getByTestId('input-invite-last-name'), { target: { value: 'Cruz' } });
        fireEvent.change(screen.getByTestId('input-invite-email'), { target: { value: 'ana@clinic.test' } });
        fireEvent.click(submitBtn);

        await waitFor(() => expect(submitBtn.disabled).toBe(true));
        failedDeferred.reject({ response: { data: { message: 'Validation failed' } } });

        await waitFor(() => {
            expect(submitBtn.disabled).toBe(false);
            expect(screen.getByTestId('invite-modal-error').textContent).toContain('Validation failed');
        });
    });

    it('MemberDetailDrawer password reset disables while pending and clears loading on API response', async () => {
        const member: FoundationMember = {
            user_id: 42,
            name: 'Dr. Marco Reyes',
            email: 'marco@clinic.test',
            tenant_role: 'doctor',
            status: 'active',
            auth_origin: 'clinic',
            primary_branch_id: 101,
            assigned_branch_ids: [101],
        } as FoundationMember;

        const deferred = createDeferred<any>();
        mockedAxios.post.mockReturnValueOnce(deferred.promise);

        render(
            <MemberDetailDrawer
                onClose={vi.fn()}
                member={member}
                branches={branches}
                onSuccess={vi.fn()}
                onError={vi.fn()}
            />
        );

        const resetBtn = screen.getByTestId('btn-reset-password-42') as HTMLButtonElement;
        fireEvent.click(resetBtn);

        await waitFor(() => {
            expect(resetBtn.disabled).toBe(true);
            expect(resetBtn.textContent).toContain('Sending...');
        });

        deferred.resolve({ data: { success: true, message: 'Password reset queued.' } });
        await waitFor(() => {
            expect(resetBtn.disabled).toBe(false);
            expect(screen.getByTestId('password-reset-success').textContent).toContain('Password reset queued.');
        });
    });

    it('Invitations page resend button clears loading immediately on API resolve', async () => {
        const deferred = createDeferred<any>();
        mockedAxios.post.mockReturnValueOnce(deferred.promise);

        const invitation: FoundationInvitation = {
            id: 9,
            first_name: 'Lia',
            last_name: 'Santos',
            full_name: 'Lia Santos',
            email: 'lia@clinic.test',
            role: 'staff',
            status: 'pending',
            expires_at: '2026-12-12',
            invited_by_name: 'Owner',
            branch_names: ['Makati Flagship'],
        } as unknown as FoundationInvitation;

        render(
            <Invitations
                auth={{ user: { id: 1, name: 'Owner', email: 'owner@dentra.ph', role: 'org_owner' } } as any}
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                capabilities={{} as any}
                navigation={{} as any}
                invitations={[invitation]}
                branches={branches}
                seatGovernance={{ active_seats: 1, max_seats: 10, pending_invitations: 1 } as any}
            />
        );

        const resendBtn = screen.getByTestId('btn-resend-invitation-9') as HTMLButtonElement;
        fireEvent.click(resendBtn);
        await waitFor(() => {
            expect(mockedAxios.post).toHaveBeenCalledWith('/app/foundation/invitations/9/resend');
            expect((screen.getByTestId('btn-resend-invitation-9') as HTMLButtonElement).disabled).toBe(true);
        });

        deferred.resolve({ data: { success: true, message: 'Invitation email queued.' } });
        await waitFor(() => {
            expect((screen.getByTestId('btn-resend-invitation-9') as HTMLButtonElement).disabled).toBe(false);
        });
    });

    it('AppointmentQuickView Send Reminder clears loading immediately on API resolve without waiting for SMTP', async () => {
        const deferred = createDeferred<Response>();
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
            const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
            if (url.includes('/remind')) {
                return deferred.promise;
            }
            return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
        });

        const appointment: any = {
            id: 77,
            patient_id: 1,
            patient_name: 'Maria Clara',
            patient_chart_number: 'CH-77',
            patient_email: 'maria@clinic.test',
            dentist_user_id: 2,
            dentist_name: 'Dr. Santos',
            branch_id: 101,
            branch_name: 'Makati Flagship',
            appointment_date: '2026-12-10',
            start_time: '10:00',
            end_time: '10:30',
            status: 'confirmed',
            purpose: 'Cleaning',
            can_reschedule: true,
        };

        render(
            <AppointmentQuickView
                isOpen={true}
                onClose={vi.fn()}
                appointment={appointment}
                branchName="Makati Flagship"
                canSendReminder={true}
                onReschedule={vi.fn()}
            />
        );

        const remindBtn = screen.getByText('Send Reminder').closest('button') as HTMLButtonElement;
        fireEvent.click(remindBtn);
        await waitFor(() => expect(remindBtn.disabled).toBe(true));

        deferred.resolve(
            new Response(JSON.stringify({ message: 'Appointment reminder email queued successfully.' }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );

        await waitFor(() => {
            expect(remindBtn.disabled).toBe(false);
            expect(screen.getByText('Appointment reminder email queued successfully.')).toBeTruthy();
        });
        expect(fetchSpy).toHaveBeenCalled();
    });

    it('FollowUpCenter bulk reminder clears busy state immediately on API resolve and reports queued result', async () => {
        const deferred = createDeferred<Response>();
        vi.spyOn(globalThis, 'fetch').mockReturnValueOnce(deferred.promise);

        render(
            <FollowUpCenterIndex
                tenant={{ id: 10, name: 'Dentra Manila Dental Clinic' } as any}
                branch={{ id: 101, name: 'Makati Flagship Branch' } as any}
                appointmentFollowUps={[
                    {
                        id: 101,
                        patient_id: 1,
                        patient_name: 'Confirmed Patient',
                        patient_chart_number: 'CH-101',
                        patient_email: 'p1@example.com',
                        patient_phone: '09171111111',
                        dentist_user_id: 2,
                        dentist_name: 'Dr. Santos',
                        scheduling_type: 'fixed_slot',
                        appointment_date: '2026-12-10',
                        start_time: '09:00',
                        end_time: '09:30',
                        status: 'confirmed',
                        reminder_count: 0,
                        has_valid_email: true,
                        is_email_eligible: true,
                    } as any,
                ]}
                clinicalFollowUps={[]}
                dentists={[]}
                patients={[]}
                tabCounts={{ all: 1, confirmed: 1, unconfirmed: 0, inactive: 0, with_balance: 0, clinical: 0, email_log: 0 } as any}
                clinicalCounts={{ all: 0, overdue: 0, today: 0, upcoming: 0, completed: 0 } as any}
                emailDeliveries={[]}
                clinicalFilter="all"
                dentistFilter=""
                searchQuery=""
                emailStatusFilter="all"
                dateFilter="all"
                lastUpdated=""
                {...({} as any)}
                activeTab="confirmed"
            />
        );

        fireEvent.click(screen.getByTestId('followup-select-row-101'));

        const bulkBtn = screen.getByTestId('btn-bulk-resend-confirmations') as HTMLButtonElement;
        fireEvent.click(bulkBtn);
        await waitFor(() => expect(bulkBtn.disabled).toBe(true));

        deferred.resolve(
            new Response(JSON.stringify({ message: '1 reminder queued.', sent: 1 }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );

        await waitFor(() => {
            expect(bulkBtn.disabled).toBe(false);
            expect(screen.getByText('1 reminder queued.')).toBeTruthy();
        });
    });
});
