import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import axios from 'axios';
import { router } from '@inertiajs/react';
import CommandCenter from '@/Pages/DCC/CommandCenter';

class MockEventSource {
    onmessage: ((event: any) => void) | null = null;
    onerror: ((event: any) => void) | null = null;
    addEventListener = vi.fn();
    close = vi.fn();
}

global.EventSource = MockEventSource as any;

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: any) => <title>{title}</title>,
    Link: ({ children, href, className, ...rest }: any) => (
        <a href={href} className={className} {...rest}>
            {children}
        </a>
    ),
    router: {
        reload: vi.fn(),
        post: vi.fn(),
        visit: vi.fn(),
    },
    usePage: () => ({
        props: {
            auth: {
                user: { id: 10, name: 'Dr. David Dominguez', role: 'doctor' },
            },
            navigation: {
                is_read_only: false,
            },
        },
    }),
}));

vi.mock('axios', () => ({
    default: {
        post: vi.fn(),
        patch: vi.fn(),
        get: vi.fn().mockResolvedValue({ data: { success: true } }),
        isAxiosError: (err: any) => Boolean(err && err.response),
    },
}));

const baseDoctor = {
    id: 10,
    name: 'Dr. David Dominguez',
    specialization: 'General Dentistry',
    license_number: 'PRC-1001',
    verification_status: 'verified',
    can_prescribe: true,
    queue_status: 'available' as const,
};

const waitingWalkIn = {
    id: 42,
    queue_code: 'WI-20261203-042',
    queue_number: 42,
    status: 'waiting' as const,
    queue_type: 'walk_in',
    patient_id: 201,
    patient_name: 'Carlos Reyes',
    patient_first_name: 'Carlos',
    patient_last_name: 'Reyes',
    check_in_time: '01:51 PM',
    started_at: null,
    completed_time: null,
    appointment_id: null,
    visit_id: null,
    is_walk_in: true,
};

const waitingScheduled = {
    id: 43,
    queue_code: 'DR1-20261203-002',
    queue_number: 2,
    status: 'waiting' as const,
    queue_type: 'fixed_one_hour',
    patient_id: 202,
    patient_name: 'Maria Santos',
    patient_first_name: 'Maria',
    patient_last_name: 'Santos',
    check_in_time: '02:00 PM',
    started_at: null,
    completed_time: null,
    appointment_id: 301,
    visit_id: null,
    is_walk_in: false,
};

describe('DCC Direct Call-to-Now-Serving Workflow', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        Object.defineProperty(window, 'matchMedia', {
            writable: true,
            value: vi.fn().mockImplementation((query: string) => ({
                matches: false,
                media: query,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                addListener: vi.fn(),
                removeListener: vi.fn(),
                dispatchEvent: vi.fn(),
            })),
        });
    });

    it('promotes directly to NOW SERVING, clears waiting row, and opens workspace on Next Patient click', async () => {
        (axios.post as any).mockResolvedValueOnce({
            data: {
                success: true,
                visit_id: 501,
                patient_id: 201,
                ticket: {
                    ...waitingWalkIn,
                    status: 'current',
                    visit_id: 501,
                    patient: {
                        id: 201,
                        first_name: 'Carlos',
                        last_name: 'Reyes',
                    },
                },
            },
        });

        render(
            <CommandCenter
                doctor={baseDoctor}
                currentPatient={null}
                waitingQueue={[waitingWalkIn, waitingScheduled]}
                availableWalkIns={[]}
                appointments={[]}
            />
        );

        expect(screen.queryByText('Seat Patient')).toBeNull();
        expect(screen.queryByText('Start Consultation')).toBeNull();

        fireEvent.click(screen.getByTestId('btnDccCallNext'));

        await waitFor(() => {
            expect(axios.post).toHaveBeenCalledWith('/app/queue/call-next');
            expect(router.visit).toHaveBeenCalledWith('/app/clinical/encounters/501');
        });

        expect(screen.getByTestId('btnDccWorkspace')).toHaveAttribute('href', '/app/clinical/encounters/501');
        expect(screen.getByText(/is now being served/i)).toBeInTheDocument();
        expect(screen.queryByTestId('btn-dcc-unassign-walkin-queue-42')).toBeNull();
    });

    it('promotes directly to NOW SERVING and opens workspace on specific Call click without intermediate called state', async () => {
        (axios.post as any).mockResolvedValueOnce({
            data: {
                success: true,
                visit_id: 502,
                patient_id: 202,
                ticket: {
                    ...waitingScheduled,
                    status: 'current',
                    visit_id: 502,
                    patient: {
                        id: 202,
                        first_name: 'Maria',
                        last_name: 'Santos',
                    },
                },
            },
        });

        render(
            <CommandCenter
                doctor={baseDoctor}
                currentPatient={null}
                waitingQueue={[waitingScheduled]}
                availableWalkIns={[]}
                appointments={[]}
            />
        );

        const callButtons = screen.getAllByRole('button', { name: 'Call' });
        fireEvent.click(callButtons[0]);

        await waitFor(() => {
            expect(axios.post).toHaveBeenCalledWith('/app/queue/tickets/43/call');
            expect(router.visit).toHaveBeenCalledWith('/app/clinical/encounters/502');
        });

        expect(screen.getByTestId('btnDccWorkspace')).toHaveAttribute('href', '/app/clinical/encounters/502');
        expect(screen.queryByText('Seat Patient')).toBeNull();
        expect(screen.queryByText('Start Consultation')).toBeNull();
    });

    it('shows error banner and preserves queue without navigating when Call returns HTTP 422', async () => {
        (axios.post as any).mockRejectedValueOnce({
            response: {
                status: 422,
                data: {
                    error: 'Patient is already seated in an active consultation today.',
                },
            },
        });

        render(
            <CommandCenter
                doctor={baseDoctor}
                currentPatient={null}
                waitingQueue={[waitingWalkIn]}
                availableWalkIns={[]}
                appointments={[]}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Call' }));

        await waitFor(() => {
            expect(screen.getByText(/Patient is already seated in an active consultation today/i)).toBeInTheDocument();
        });

        expect(router.visit).not.toHaveBeenCalled();
        expect(screen.getByText(/No Active Patient in Consultation/i)).toBeInTheDocument();
        expect(screen.getByText('REYES, C.')).toBeInTheDocument();
    });

    it('requires confirmation before calling another waiting ticket while a patient is already in consultation', async () => {
        (axios.post as any).mockResolvedValueOnce({
            data: {
                success: true,
                visit_id: 503,
                patient_id: 202,
                ticket: {
                    ...waitingScheduled,
                    status: 'current',
                    visit_id: 503,
                    patient: {
                        id: 202,
                        first_name: 'Maria',
                        last_name: 'Santos',
                    },
                },
            },
        });

        render(
            <CommandCenter
                doctor={baseDoctor}
                currentPatient={{
                    ...waitingWalkIn,
                    status: 'current',
                    visit_id: 501,
                    started_at: '01:55 PM',
                }}
                waitingQueue={[waitingScheduled]}
                availableWalkIns={[]}
                appointments={[]}
            />
        );

        expect(screen.getByTestId('btnDccWorkspace')).toHaveAttribute('href', '/app/clinical/encounters/501');

        fireEvent.click(screen.getByRole('button', { name: 'Call' }));

        expect(screen.getByText(/Call Patient Over Active Consultation/i)).toBeInTheDocument();
        expect(axios.post).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Call & Serve Patient' }));

        await waitFor(() => {
            expect(axios.post).toHaveBeenCalledWith('/app/queue/tickets/43/call');
            expect(router.visit).toHaveBeenCalledWith('/app/clinical/encounters/503');
        });
    });
});
