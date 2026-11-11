import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PublicDisplay from '@/Pages/Queue/PublicDisplay';

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
}));

vi.mock('axios', () => ({
    default: {
        get: vi.fn().mockResolvedValue({
            data: {
                servingTickets: [],
                waitingTickets: [],
                stats: { serving_count: 0, waiting_count: 0, completed_count: 0 },
            },
        }),
    },
}));

const FORBIDDEN_EMOJIS = ['🔔', '🔇', '⛶', '👨\u200d⚕️', '🩺', '🛋️'];

describe('PublicDisplay Kiosk Waiting Room Screen (DEF-WS1-012-03)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('renders Bootstrap Icons instead of raw emojis in empty kiosk state and toggles audio icon cleanly', () => {
        const { container } = render(
            <PublicDisplay
                clinicName="DENTRA QA Clinic A"
                branchName="Main Clinic"
                branchTimezone="Asia/Manila"
                todayDate="2026-11-11"
                servingTickets={[]}
                waitingTickets={[]}
                stats={{ serving_count: 0, waiting_count: 0, completed_count: 0 }}
            />
        );

        expect(container.querySelector('i.bi.bi-bell-slash')).not.toBeNull();
        expect(container.querySelector('i.bi.bi-arrows-fullscreen')).not.toBeNull();
        expect(container.querySelector('i.bi.bi-heart-pulse')).not.toBeNull();
        expect(container.querySelector('i.bi.bi-check2-circle')).not.toBeNull();

        for (const emoji of FORBIDDEN_EMOJIS) {
            expect(container.textContent).not.toContain(emoji);
        }

        const audioBtn = screen.getByRole('button', { name: /Muted/i });
        fireEvent.click(audioBtn);

        expect(container.querySelector('i.bi.bi-bell-fill')).not.toBeNull();
        expect(screen.getByRole('button', { name: /Sound On/i })).toBeDefined();
    });

    it('renders serving and waiting queue tickets with clean doctor names and zero patient PHI', () => {
        const { container } = render(
            <PublicDisplay
                clinicName="DENTRA QA Clinic A"
                branchName="Main Clinic"
                branchTimezone="Asia/Manila"
                todayDate="2026-11-11"
                servingTickets={[
                    {
                        id: 1,
                        queue_code: 'Q-001',
                        queue_number: 1,
                        status: 'current',
                        dentist_name: 'Dr. Maria Santos',
                        is_walk_in: false,
                        started_at: '09:05 AM',
                    },
                ]}
                waitingTickets={[
                    {
                        id: 2,
                        queue_code: 'Q-002',
                        queue_number: 2,
                        position: 1,
                        status: 'waiting',
                        dentist_name: 'Dr. Jose Reyes',
                        is_walk_in: true,
                        check_in_time: '09:10 AM',
                    },
                ]}
                stats={{ serving_count: 1, waiting_count: 1, completed_count: 0 }}
            />
        );

        expect(screen.getByText('Q-001')).toBeDefined();
        expect(screen.getByText('Q-002')).toBeDefined();
        expect(screen.getByText('Dr. Maria Santos')).toBeDefined();
        expect(screen.getByText('Dr. Jose Reyes')).toBeDefined();
        expect(container.textContent).not.toContain('Dr. Dr.');
    });
});

