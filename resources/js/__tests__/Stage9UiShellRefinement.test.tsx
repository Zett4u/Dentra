import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { formatRoleLabel, formatCapabilityLabel } from '@/lib/roleLabels';
import { NotificationBell } from '@/Components/ui/NotificationBell';
import { SubscriptionBadge } from '@/Components/ui/SubscriptionBadge';
import { AppShellLayout } from '@/Components/ui/AppShellLayout';
import HomeIndex, { type HomeData } from '@/Pages/Home/Index';
import type { SubscriptionSummary } from '@/types/inertia';

let mockPageProps: Record<string, any> = {};
const mockRouterVisit = vi.fn();
const mockRouterPost = vi.fn();

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({
        children,
        href,
        className,
        onClick,
        ...rest
    }: {
        children: React.ReactNode;
        href: string;
        className?: string;
        onClick?: (e: React.MouseEvent) => void;
        [key: string]: unknown;
    }) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        get: vi.fn(),
        post: (...args: unknown[]) => mockRouterPost(...args),
        put: vi.fn(),
        reload: vi.fn(),
        visit: (...args: unknown[]) => mockRouterVisit(...args),
        on: vi.fn(() => () => {}),
    },
    usePage: () => ({
        url: mockPageProps.__url ?? '/app/home',
        props: mockPageProps,
    }),
}));

const baseSubscription: SubscriptionSummary = {
    plan_code: 'dentra_pro',
    plan_label: 'Pro Plan',
    status: 'active',
    days_remaining: 20,
    expires_at: '2026-12-09T00:00:00+08:00',
    renewal_date_label: 'Dec 9, 2026',
    used_seats: 6,
    reserved_seats: 7,
    max_seats: 15,
    can_renew: true,
    upgrade_route: '/app/admin/preferences',
};

const baseHomeData: HomeData = {
    greetingContext: {
        dateLabel: 'Thursday, November 19, 2026',
        isoDate: '2026-11-19',
        timezone: 'Asia/Manila',
        role: 'org_owner',
        branchName: 'Makati Flagship',
        tenantName: 'Apex Dental Manila',
        workspaceRoute: '/app/admin',
        workspaceLabel: 'Admin Dashboard',
    },
    summaryCards: [
        {
            id: 'today_appointments',
            label: "Today's Appointments",
            value: 12,
            icon: 'bi-calendar2-check',
            color: 'blue',
            route: '/app/calendar',
        },
        {
            id: 'waiting_queue',
            label: 'Waiting Queue',
            value: 3,
            icon: 'bi-people',
            color: 'teal',
            route: '/app/staff/dashboard',
        },
        {
            id: 'completed_visits',
            label: 'Completed Visits',
            value: 8,
            icon: 'bi-check2-circle',
            color: 'emerald',
            route: '/app/admin',
        },
        {
            id: 'today_collected',
            label: "Today's Collections",
            value: 24500,
            formattedValue: 'PHP 24,500.00',
            icon: 'bi-cash-stack',
            color: 'indigo',
            route: '/app/billing',
        },
    ],
    metrics: {
        todayAppointments: 12,
        waitingQueue: 3,
        completedVisits: 8,
        todayCollected: 24500,
    },
    upcomingAppointments: [],
    reminders: [],
    recentActivity: [],
};

describe('Stage 9 UI Shell Refinement, Role Labels, Notifications & Subscription Suite', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        vi.clearAllMocks();
        document.cookie = 'dentra_sidebar_open=; path=/; max-age=0';
        document.cookie = 'dentra_sidebar_open_u1=; path=/; max-age=0';
        mockPageProps = {
            __url: '/app/home',
            auth: {
                user: {
                    id: 1,
                    name: 'Victoria Dominguez',
                    first_name: 'Victoria',
                    email: '',
                    is_platform_operator: false,
                },
            },
            tenant: {
                id: 10,
                slug: 'apex-dental',
                name: 'Apex Dental Manila',
                status: 'active',
                role: 'org_owner',
                staff_category: null,
                timezone: 'Asia/Manila',
                currency: 'PHP',
            },
            branch: {
                id: 101,
                name: 'Makati Flagship',
                status: 'active',
                role: 'branch_admin',
                is_org_admin_bypass: true,
                available_branches: [
                    { id: 101, name: 'Makati Flagship', slug: 'makati-flagship' },
                    { id: 102, name: 'BGC Satellite', slug: 'bgc-satellite' },
                ],
            },
            effectiveAccess: {
                role: 'org_owner',
                branch_role: 'branch_admin',
                is_admin: true,
                is_verified_dentist: false,
                modules: {
                    dashboard: true,
                    reception: true,
                    dcc: false,
                    calendar: true,
                    follow_up: true,
                    patients: true,
                    packages: true,
                    billing: true,
                    admin: true,
                    audit: true,
                },
                actions: {
                    billing_view: true,
                    packages_view: true,
                },
            },
            capabilities: {
                'patients.view': true,
                'appointments.view': true,
                'appointments.create': true,
                'queue.manage': true,
                'billing.view': true,
                'reports.view': true,
                'users.manage': true,
                'settings.manage': true,
            },
            subscriptionSummary: baseSubscription,
            unreadNotificationsCount: 0,
        };
    });

    afterEach(() => {
        global.fetch = originalFetch;
    });

    // =========================================================================
    // 1. roleLabels.ts
    // =========================================================================
    describe('roleLabels.ts human-readable label mapping', () => {
        it('maps all internal role slugs cleanly with zero raw snake_case output', () => {
            expect(formatRoleLabel('org_owner')).toBe('Owner');
            expect(formatRoleLabel('clinic_owner')).toBe('Owner');
            expect(formatRoleLabel('staff')).toBe('Reception');
            expect(formatRoleLabel('doctor')).toBe('Dentist');
            expect(formatRoleLabel('user')).toBe('User');
            expect(formatRoleLabel('super_admin')).toBe('Platform Admin');
            expect(formatRoleLabel('platform_super_admin')).toBe('Platform Admin');
            expect(formatRoleLabel('dental_assistant')).toBe('Dental Assistant');
            expect(formatRoleLabel('branch_admin')).toBe('Branch Admin');
            expect(formatRoleLabel('admin')).toBe('Clinic Admin');
            expect(formatRoleLabel('org_owner', 'clinic_owner')).toBe('Owner');
            expect(formatRoleLabel('staff', 'dental_assistant')).toBe('Dental Assistant');

            // Fallback never leaks raw snake_case
            const unknownLabel = formatRoleLabel('custom_clinical_coordinator');
            expect(unknownLabel).toBe('Custom Clinical Coordinator');
            expect(unknownLabel).not.toContain('_');
        });

        it('maps dot/snake capability slugs cleanly with zero raw slug leakage', () => {
            expect(formatCapabilityLabel('patients.view')).toBe('Patient Directory');
            expect(formatCapabilityLabel('billing.view')).toBe('Billing & POS');
            expect(formatCapabilityLabel('clinical_records.write')).toBe('Clinical Notes');
            expect(formatCapabilityLabel('reminders.sms')).toBe('SMS Reminders');
            expect(formatCapabilityLabel('reports.view')).toBe('Practice Reports');

            const fallbackCap = formatCapabilityLabel('custom_audit.export_id');
            expect(fallbackCap).toBe('Custom Audit Export ID');
            expect(fallbackCap).not.toContain('.');
            expect(fallbackCap).not.toContain('_');
        });
    });

    // =========================================================================
    // 2. NotificationBell.tsx
    // =========================================================================
    describe('NotificationBell.tsx real notification workflow', () => {
        it('renders zero badge when unread is 0, fetches /app/notifications, shows empty state, and closes on Escape', async () => {
            const fetchMock = vi.fn().mockResolvedValue({
                ok: true,
                status: 200,
                json: async () => ({ unread_count: 0, items: [], has_more: false }),
            } as unknown as Response);
            global.fetch = fetchMock;

            render(<NotificationBell initialUnreadCount={0} />);

            expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument();

            fireEvent.click(screen.getByTestId('notification-bell-button'));
            expect(screen.getByTestId('notification-panel')).toBeInTheDocument();

            await waitFor(() => {
                expect(screen.getByTestId('notification-empty-state')).toBeInTheDocument();
            });
            expect(fetchMock).toHaveBeenCalledWith(
                '/app/notifications',
                expect.objectContaining({ method: 'GET', credentials: 'same-origin' })
            );
            expect(screen.getByText(/You're all caught up/i)).toBeInTheDocument();

            // Escape closes panel
            fireEvent.keyDown(document, { key: 'Escape' });
            expect(screen.queryByTestId('notification-panel')).not.toBeInTheDocument();
        });

        it('shows unread badge when > 0, marks single item read, and marks all read via API', async () => {
            const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
                if (url === '/app/notifications' && (!init?.method || init.method === 'GET')) {
                    return Promise.resolve({
                        ok: true,
                        status: 200,
                        json: async () => ({
                            unread_count: 2,
                            has_more: false,
                            items: [
                                {
                                    id: 501,
                                    type: 'appointment.confirmed',
                                    title: 'Appointment Confirmed',
                                    body: 'Juan Dela Cruz confirmed 10:00 AM.',
                                    severity: 'success',
                                    category: 'appointment',
                                    action_url: null,
                                    read_at: null,
                                    created_at: new Date().toISOString(),
                                },
                                {
                                    id: 502,
                                    type: 'billing.due',
                                    title: 'Invoice Settled',
                                    body: 'INV-1001 paid in full.',
                                    severity: 'info',
                                    category: 'billing',
                                    action_url: null,
                                    read_at: null,
                                    created_at: new Date().toISOString(),
                                },
                            ],
                        }),
                    } as unknown as Response);
                }

                if (url === '/app/notifications/501/read' && init?.method === 'POST') {
                    return Promise.resolve({
                        ok: true,
                        status: 200,
                        json: async () => ({
                            id: 501,
                            read_at: new Date().toISOString(),
                            unread_count: 1,
                        }),
                    } as unknown as Response);
                }

                if (url === '/app/notifications/read-all' && init?.method === 'POST') {
                    return Promise.resolve({
                        ok: true,
                        status: 200,
                        json: async () => ({ unread_count: 0, updated: 1 }),
                    } as unknown as Response);
                }

                return Promise.reject(new Error(`Unexpected fetch URL: ${url}`));
            });
            global.fetch = fetchMock;

            render(<NotificationBell initialUnreadCount={2} />);

            expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('2');

            fireEvent.click(screen.getByTestId('notification-bell-button'));
            await waitFor(() => {
                expect(screen.getByTestId('notification-item-501')).toBeInTheDocument();
            });

            // Mark single notification read
            fireEvent.click(screen.getByTestId('notification-item-501'));
            await waitFor(() => {
                expect(screen.getByTestId('notification-unread-badge')).toHaveTextContent('1');
            });

            // Mark all read
            fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
            await waitFor(() => {
                expect(screen.queryByTestId('notification-unread-badge')).not.toBeInTheDocument();
            });
        });
    });

    // =========================================================================
    // 3. SubscriptionBadge.tsx
    // =========================================================================
    describe('SubscriptionBadge.tsx authoritative rendering', () => {
        it('returns null when subscription is null or undefined', () => {
            const { container } = render(<SubscriptionBadge subscription={null} />);
            expect(container.firstChild).toBeNull();
        });

        it('renders real plan/status/days/seats and never invents days when days_remaining is null', () => {
            const { rerender } = render(
                <SubscriptionBadge subscription={baseSubscription} variant="card" />
            );
            const card = screen.getByTestId('subscription-indicator');
            expect(card).toHaveTextContent('Pro Plan');
            expect(card).toHaveTextContent('Active');
            expect(card).toHaveTextContent('20 days left');
            expect(card).toHaveTextContent('6 / 15 seats');
            expect(card).toHaveTextContent('(1 pending)');

            // Null days_remaining -> never invents hardcoded days
            rerender(
                <SubscriptionBadge
                    subscription={{
                        ...baseSubscription,
                        days_remaining: null,
                        expires_at: null,
                        renewal_date_label: null,
                    }}
                    variant="card"
                />
            );
            expect(screen.getByTestId('subscription-indicator')).not.toHaveTextContent(/days left/i);

            // Distinguishes trial, expired, suspended
            rerender(
                <SubscriptionBadge
                    subscription={{ ...baseSubscription, plan_label: 'Trial Plan', status: 'trial', days_remaining: 7 }}
                    variant="compact"
                />
            );
            expect(screen.getByTestId('subscription-indicator')).toHaveTextContent('Trial');
            expect(screen.getByTestId('subscription-indicator')).toHaveTextContent('7 days left');

            rerender(
                <SubscriptionBadge
                    subscription={{ ...baseSubscription, status: 'expired', days_remaining: 0 }}
                    variant="compact"
                />
            );
            expect(screen.getByTestId('subscription-indicator')).toHaveTextContent('Expired');
            expect(screen.getByTestId('subscription-indicator')).toHaveTextContent('Renew');

            rerender(
                <SubscriptionBadge
                    subscription={{ ...baseSubscription, status: 'suspended', days_remaining: null }}
                    variant="compact"
                />
            );
            expect(screen.getByTestId('subscription-indicator')).toHaveTextContent('Suspended');
            expect(screen.getByTestId('subscription-indicator')).toHaveTextContent('Renew');
        });
    });

    // =========================================================================
    // 4. AppShellLayout.tsx
    // =========================================================================
    describe('AppShellLayout.tsx persistent desktop sidebar, mobile drawer, header refinement & account context', () => {
        it('renders persistent collapsible desktop sidebar, mobile off-canvas drawer with Escape close, removes header branch pill, shows bell & human-readable role, preserves branch switcher inside user-menu-panel', () => {
            const { container } = render(
                <AppShellLayout activeSection="home" title="Home">
                    <div>Workspace Content</div>
                </AppShellLayout>
            );

            // Persistent desktop sidebar defaults to collapsed (data-open="false")
            const sidebar = container.querySelector('#clinic-sidebar-nav') as HTMLElement;
            expect(sidebar).not.toBeNull();
            expect(sidebar).toHaveAttribute('data-open', 'false');
            expect(sidebar).toHaveAttribute('data-mobile-open', 'false');

            // Desktop collapse/expand toggle expands and re-collapses sidebar manually
            const collapseToggle = screen.getByTestId('sidebar-collapse-toggle');
            fireEvent.click(collapseToggle);
            expect(sidebar).toHaveAttribute('data-open', 'true');

            // Home link in sidebar is hidden on desktop (>= lg) and visible only on mobile (< lg)
            const homeLink = container.querySelector('a[data-sidebar-id="home"]') as HTMLElement;
            expect(homeLink).not.toBeNull();
            expect(homeLink.className).toContain('lg:hidden');

            // Header mobile brand link points to /app/home; desktop sidebar brand link points to /app/admin
            expect(screen.getByTestId('header-brand-link')).toHaveAttribute('href', '/app/home');
            expect(sidebar.querySelector('a')).toHaveAttribute('href', '/app/admin');

            fireEvent.click(collapseToggle);
            expect(sidebar).toHaveAttribute('data-open', 'false');
            fireEvent.click(collapseToggle);
            expect(sidebar).toHaveAttribute('data-open', 'true');

            // Mobile hamburger toggle opens off-canvas drawer; Escape closes it
            const mobileToggle = screen.getByTestId('nav-drawer-toggle');
            fireEvent.click(mobileToggle);
            expect(sidebar).toHaveAttribute('data-mobile-open', 'true');
            fireEvent.keyDown(window, { key: 'Escape' });
            expect(sidebar).toHaveAttribute('data-mobile-open', 'false');

            // Zero header-active-branch-pill; real NotificationBell present
            expect(screen.queryByTestId('header-active-branch-pill')).not.toBeInTheDocument();
            expect(screen.getByTestId('notification-bell-button')).toBeInTheDocument();

            // Open Account Menu -> human-readable role + preserved branch badge & switcher
            fireEvent.click(screen.getByTestId('user-menu-button'));
            const menuPanel = screen.getByTestId('user-menu-panel');
            expect(menuPanel).not.toHaveAttribute('hidden');
            expect(screen.getByTestId('role-context-badge')).toHaveTextContent('Owner');
            expect(screen.getByTestId('role-context-badge')).not.toHaveTextContent('org_owner');
            expect(screen.getByTestId('branch-context-badge')).toHaveTextContent(
                'Branch: Makati Flagship'
            );
            expect(screen.getByTestId('switch-branch-select')).toBeInTheDocument();
        });
    });

    // =========================================================================
    // 5. Home/Index.tsx
    // =========================================================================
    describe('Home/Index.tsx KPI grid, full readable Quick Actions & owner-gated subscription card', () => {
        it('renders KPI grid, all readable Quick Actions, and subscription card for Org Owner', () => {
            render(<HomeIndex homeData={baseHomeData} />);

            expect(screen.getByTestId('home-summary-grid')).toBeInTheDocument();
            expect(screen.getByTestId('home-kpi-today_collected')).toHaveTextContent(
                'PHP 24,500.00'
            );

            const quickActions = screen.getByTestId('home-quick-actions');
            expect(quickActions).toHaveTextContent('Admin Dashboard');
            expect(quickActions).toHaveTextContent('Appointments');
            expect(quickActions).toHaveTextContent('Patient Records');
            expect(quickActions).toHaveTextContent('Follow-up Center');
            expect(quickActions).toHaveTextContent('Billing & POS');
            expect(quickActions).toHaveTextContent('Clinic Packages');
            expect(quickActions).toHaveTextContent('Practice Reports');

            // Owner sees subscription card inside Home
            const indicators = screen.getAllByTestId('subscription-indicator');
            expect(indicators.some((el) => el.getAttribute('data-variant') === 'card')).toBe(true);
        });

        it('hides subscription indicator completely for non-billing roles (staff/doctor)', () => {
            mockPageProps = {
                ...mockPageProps,
                tenant: { ...mockPageProps.tenant, role: 'staff' },
                effectiveAccess: { ...mockPageProps.effectiveAccess, role: 'staff', is_admin: false },
                subscriptionSummary: null,
            };

            render(
                <HomeIndex
                    homeData={{
                        ...baseHomeData,
                        greetingContext: {
                            ...baseHomeData.greetingContext,
                            role: 'staff',
                            workspaceRoute: '/app/staff/dashboard',
                            workspaceLabel: 'Reception Desk',
                        },
                    }}
                />
            );

            expect(screen.queryByTestId('subscription-indicator')).not.toBeInTheDocument();
        });
    });
});
