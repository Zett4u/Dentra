import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { router } from '@inertiajs/react';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import {
    RouteTransitionSkeleton,
    SlotChipsSkeleton,
    NotificationDrawerSkeleton,
    MobileCardsSkeleton,
} from '@/Components/ui/ModuleSkeletons';
import { AvailabilityReviewDrawer } from '@/Pages/FollowUp/Components/AvailabilityReviewDrawer';
import { PatientAllAppointmentsView } from '@/Pages/Appointments/Components/PatientAllAppointmentsView';

type RouterEventHandler = (event: any) => void;
const routerListeners: Record<string, RouterEventHandler[]> = {};

vi.mock('@inertiajs/react', async () => {
    const actual = await vi.importActual<any>('@inertiajs/react');
    return {
        ...actual,
        Link: ({ href, children, ...props }: any) => (
            <a href={href} {...props}>
                {children}
            </a>
        ),
        router: {
            on: vi.fn((eventName: string, handler: RouterEventHandler) => {
                if (!routerListeners[eventName]) {
                    routerListeners[eventName] = [];
                }
                routerListeners[eventName].push(handler);
                return () => {
                    routerListeners[eventName] = (routerListeners[eventName] ?? []).filter(
                        (fn) => fn !== handler
                    );
                };
            }),
            post: vi.fn(),
            get: vi.fn(),
            reload: vi.fn(),
        },
        usePage: () => ({
            url: '/app/home',
            props: {
                auth: { user: { id: 1, name: 'Dr. Owner', email: 'owner@clinic.test', role: 'org_owner' } },
                tenant: { id: 10, name: 'Dental Clinic', slug: 'dental-clinic' },
                branch: { id: 101, name: 'Main Branch', timezone: 'Asia/Manila' },
                capabilities: {},
                navigation: { is_read_only: false, effective_access: { is_read_only: false, is_admin: true } },
                effectiveAccess: { is_read_only: false, is_admin: true },
            },
        }),
    };
});

function emitRouterEvent(eventName: string, payload: any) {
    (routerListeners[eventName] ?? []).forEach((fn) => fn(payload));
}

describe('Workstream 2 — Professional Loading & Skeleton System', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        Object.keys(routerListeners).forEach((k) => {
            routerListeners[k] = [];
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('renders layout-matched skeletons for all clinical routes with desktop and mobile structures', () => {
        const cases: Array<[string, string]> = [
            ['/app/home', 'skeleton-dashboard'],
            ['/app/patients', 'skeleton-patients'],
            ['/app/patients/42?tab=overview', 'skeleton-patient-profile'],
            ['/app/calendar', 'skeleton-calendar'],
            ['/app/clinical', 'skeleton-clinical'],
            ['/app/billing', 'skeleton-billing'],
            ['/app/admin/workforce', 'skeleton-workforce'],
            ['/app/admin/reports', 'skeleton-reports'],
            ['/app/follow-ups', 'skeleton-followup'],
        ];

        for (const [path, testId] of cases) {
            const { unmount } = render(<RouteTransitionSkeleton path={path} />);
            const node = screen.getByTestId(testId);
            expect(node).toHaveAttribute('role', 'status');
            expect(node).toHaveAttribute('aria-busy', 'true');
            unmount();
        }

        const { unmount: unmountSlots } = render(<SlotChipsSkeleton />);
        expect(screen.getByTestId('slot-chips-skeleton')).toHaveAttribute('aria-busy', 'true');
        unmountSlots();

        const { unmount: unmountDrawer } = render(<NotificationDrawerSkeleton />);
        expect(screen.getByTestId('skeleton-notification-drawer')).toHaveAttribute('aria-busy', 'true');
        unmountDrawer();

        render(<MobileCardsSkeleton count={3} />);
        expect(screen.getByTestId('mobile-cards-skeleton')).toHaveAttribute('aria-busy', 'true');
    });

    it('delays AppShellLayout route skeleton by 150ms to avoid fast-navigation flicker and clears on finish', () => {
        render(
            <AppShellLayout activeSection="home">
                <div data-testid="active-page-content">Loaded Home Content</div>
            </AppShellLayout>
        );

        expect(router.on).toHaveBeenCalled();
        expect(screen.getByTestId('active-page-content')).toBeInTheDocument();

        // Trigger full navigation start
        act(() => {
            emitRouterEvent('start', { detail: { visit: { url: '/app/patients/99', only: [] } } });
        });

        // Fast navigation (<150ms): skeleton must NOT flicker before 150ms
        act(() => {
            vi.advanceTimersByTime(100);
        });
        expect(screen.getByTestId('active-page-content')).toBeInTheDocument();
        expect(screen.queryByTestId('skeleton-patient-profile')).toBeNull();

        // Advance past 150ms threshold -> renders PatientProfileSkeleton inside main while chrome stays usable
        act(() => {
            vi.advanceTimersByTime(60);
        });
        expect(screen.getByTestId('skeleton-patient-profile')).toBeInTheDocument();

        // Finish restores page children cleanly
        act(() => {
            emitRouterEvent('finish', {});
        });
        expect(screen.queryByTestId('skeleton-patient-profile')).toBeNull();
        expect(screen.getByTestId('active-page-content')).toBeInTheDocument();

        // Partial reloads (visit.only non-empty) must NOT wipe the current screen with a full-page skeleton
        act(() => {
            emitRouterEvent('start', { detail: { visit: { url: '/app/home', only: ['summaryCards'] } } });
        });
        act(() => {
            vi.advanceTimersByTime(300);
        });
        expect(screen.getByTestId('active-page-content')).toBeInTheDocument();
    });

    it('renders accessible skeleton states in PatientAllAppointmentsView and AvailabilityReviewDrawer', () => {
        render(
            <PatientAllAppointmentsView
                patient={{ id: 1, name: 'Maria Clara', chartNumber: 'CH-1' } as any}
                appointments={[]}
                loading={true}
                error={null}
                activeFilter="all"
                onFilterChange={vi.fn()}
                counts={{ upcoming: 0, completed: 0, cancelled: 0, no_show: 0, all: 0 } as any}
                meta={{ total: 0, per_page: 25, current_page: 1, last_page: 1 } as any}
                onRetry={vi.fn()}
                onSelectAppointment={vi.fn()}
                onBackToCalendar={vi.fn()}
            />
        );
        expect(screen.getByTestId('patient-appts-loading')).toBeInTheDocument();
        expect(screen.getByTestId('mobile-cards-skeleton')).toBeInTheDocument();

        render(
            <AvailabilityReviewDrawer
                isOpen={true}
                patientId={5}
                patientName="Ana"
                onClose={vi.fn()}
                onScheduleSlot={vi.fn()}
            />
        );
        expect(screen.getByTestId('skeleton-notification-drawer')).toBeInTheDocument();
    });
});
