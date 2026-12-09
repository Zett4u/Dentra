import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShellLayout, PersistentAppShell } from '@/Components/ui/AppShellLayout';
import { Drawer } from '@/Components/ui/Drawer';
import { NotificationBell } from '@/Components/ui/NotificationBell';
import { useClinicRealtime } from '@/hooks/useClinicRealtime';
import { isWithinQuietHours, shouldPlayNotificationSound } from '@/lib/notificationSound';
import NotificationAndActionCenter from '@/Pages/Notifications/Center';
import type { NotificationPreferences } from '@/types/inertia';

const mockRouterVisit = vi.fn();
const mockRouterReload = vi.fn();
const mockUsePage = vi.fn();

const mockJsonResponse = (data: unknown, ok = true, status = 200) => ({
    ok,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
});

vi.mock('@inertiajs/react', () => ({
    Head: ({ title }: { title: string }) => <title>{title}</title>,
    Link: ({ children, href, className, onClick, ...rest }: any) => (
        <a href={href} className={className} onClick={onClick} {...rest}>
            {children}
        </a>
    ),
    router: {
        visit: (...args: any[]) => mockRouterVisit(...args),
        reload: (...args: any[]) => mockRouterReload(...args),
    },
    usePage: () => mockUsePage(),
}));

describe('Notification & Action Center UI + Sound Preferences', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUsePage.mockReturnValue({
            url: '/app/notifications',
            props: {
                auth: { user: { id: 10, name: 'Clinic Owner', role: 'org_owner' } },
                tenant: { id: 1, name: 'Dental Clinic' },
                branch: { id: 11, name: 'Makati' },
                effectiveAccess: { is_read_only: false },
                unreadNotificationsCount: 2,
            },
        });
    });

    it('renders patient context and action center links in NotificationBell and resolves /open before navigating', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(mockJsonResponse({
                unread_count: 1,
                items: [
                    {
                        id: 77,
                        type: 'appointment.rescheduled',
                        title: 'Appointment Rescheduled',
                        body: 'Patient moved to next week.',
                        severity: 'warning',
                        category: 'appointments',
                        priority: 'high',
                        patient_name: 'Maria Santos',
                        schedule_label: 'Jan 18, 2027 at 2:00 PM',
                        action_label: 'View New Schedule',
                        action_url: '/app/calendar?date=2027-01-18&appointment_id=501',
                        read_at: null,
                        created_at: new Date().toISOString(),
                    },
                    {
                        id: 78,
                        type: 'appointment.confirmed',
                        title: 'Already Read',
                        body: 'Confirmed earlier.',
                        severity: 'info',
                        category: 'appointments',
                        priority: 'normal',
                        action_url: '/app/calendar?appointment_id=502',
                        read_at: new Date().toISOString(),
                        created_at: new Date().toISOString(),
                    },
                ],
            }))
            .mockResolvedValueOnce(mockJsonResponse({
                available: true,
                action_url: '/app/calendar?date=2027-01-18&appointment_id=501&source=notification',
                notice: null,
            }));

        vi.stubGlobal('fetch', fetchMock);

        render(<NotificationBell initialUnreadCount={1} />);

        const bellBtn = screen.getByTestId('notification-bell-button');
        fireEvent.click(bellBtn);

        await waitFor(() => {
            expect(screen.getByText('Appointment Rescheduled')).toBeInTheDocument();
        });

        expect(screen.getByText('Maria Santos • Jan 18, 2027 at 2:00 PM')).toBeInTheDocument();
        expect(screen.getByTestId('notification-center-link')).toHaveAttribute('href', '/app/notifications');
        expect(screen.getByTestId('action-center-link')).toHaveAttribute('href', '/app/notifications?tab=actions');

        fireEvent.click(screen.getByRole('tab', { name: 'Unread' }));
        expect(screen.queryByText('Already Read')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('tab', { name: 'All' }));
        expect(screen.getByText('Already Read')).toBeInTheDocument();

        fireEvent.click(screen.getByTestId('notification-item-77'));

        await waitFor(() => {
            expect(mockRouterVisit).toHaveBeenCalledWith('/app/calendar?date=2027-01-18&appointment_id=501&source=notification');
        });
    });

    it('enforces personal sound modes, midnight quiet hours (h23), and catch-up suppression without blocking counts', () => {
        const importantOnlyPrefs: NotificationPreferences = {
            sound_mode: 'important_only',
            quiet_hours_enabled: true,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'UTC',
            category_preferences: {},
        };

        expect(shouldPlayNotificationSound('urgent', importantOnlyPrefs, true)).toBe(false);

        expect(isWithinQuietHours(importantOnlyPrefs, new Date('2026-12-06T23:00:00Z'))).toBe(true);
        expect(
            isWithinQuietHours(
                { ...importantOnlyPrefs, quiet_hours_start: '00:00', quiet_hours_end: '02:00' },
                new Date('2026-12-06T00:30:00Z')
            )
        ).toBe(true);
        expect(isWithinQuietHours(importantOnlyPrefs, new Date('2026-12-06T12:00:00Z'))).toBe(false);

        const daytimePrefs: NotificationPreferences = { ...importantOnlyPrefs, quiet_hours_enabled: false };
        expect(shouldPlayNotificationSound('normal', daytimePrefs, false)).toBe(false);
        expect(shouldPlayNotificationSound('urgent', daytimePrefs, false)).toBe(true);
        expect(shouldPlayNotificationSound('urgent', { ...daytimePrefs, sound_mode: 'muted' }, false)).toBe(false);
    });

    it('preserves SSE cursor on reconnect, filters wrong-branch events, and keeps stream alive on patient.access_revoked', async () => {
        const instances: Array<{
            url: string;
            listeners: Record<string, (e: any) => void>;
            onopen: (() => void) | null;
            onerror: (() => void) | null;
            readyState: number;
            close: ReturnType<typeof vi.fn>;
        }> = [];

        class MockEventSource {
            url: string;
            listeners: Record<string, (e: any) => void> = {};
            onopen: (() => void) | null = null;
            onerror: (() => void) | null = null;
            readyState = 1;
            close = vi.fn(() => {
                this.readyState = 2;
            });
            static CLOSED = 2;
            constructor(url: string) {
                this.url = url;
                instances.push(this);
            }
            addEventListener(name: string, fn: (e: any) => void) {
                this.listeners[name] = fn;
            }
            removeEventListener(name: string) {
                delete this.listeners[name];
            }
        }

        vi.stubGlobal('EventSource', MockEventSource as any);
        vi.useFakeTimers();

        function Harness({ branchId }: { branchId: number }) {
            const state = useClinicRealtime({ tenantId: 1, branchId });
            return <div data-testid="sse-status">{state.isConnected ? 'open' : 'closed'}</div>;
        }

        const { rerender } = render(<Harness branchId={11} />);
        expect(instances[0]?.url).toBe('/api/v1/sse?branch_id=11');

        const createdSpy = vi.fn();
        window.addEventListener('dentra:notification-created', createdSpy);

        act(() => {
            instances[0]!.onopen?.();
            instances[0]!.listeners['notification.created']?.({
                lastEventId: '41',
                data: JSON.stringify({ notification_id: 9, branch_id: 99, priority: 'high' }),
            });
            instances[0]!.listeners['patient.access_revoked']?.({
                lastEventId: '42',
                data: JSON.stringify({ patient_id: 500 }),
            });
        });

        expect(createdSpy).not.toHaveBeenCalled();
        expect(instances[0]!.close).not.toHaveBeenCalled();
        expect(mockRouterReload).toHaveBeenCalled();

        act(() => {
            instances[0]!.onerror?.();
            vi.advanceTimersByTime(4500);
        });

        expect(instances.length).toBeGreaterThanOrEqual(2);
        expect(instances[1]?.url).toContain('branch_id=11');
        expect(instances[1]?.url).toContain('last_event_id=42');

        rerender(<Harness branchId={12} />);
        expect(instances[instances.length - 1]?.url).toBe('/api/v1/sse?branch_id=12');

        window.removeEventListener('dentra:notification-created', createdSpy);
        vi.useRealTimers();
    });

    it('synchronizes Center.tsx initialTab, delivery_recovery queue, and 409 conflict banner', async () => {
        const fetchMock = vi.fn().mockImplementation(async (url: string) => {
            if (url.includes('/app/notifications/feed')) {
                return mockJsonResponse({ unread_count: 1, items: [], has_more: false });
            }
            if (url.includes('/app/action-items?')) {
                return mockJsonResponse({
                    has_more: true,
                    next_offset: 25,
                    items: [
                        {
                            id: 301,
                            branch_id: 11,
                            queue_key: 'delivery_recovery',
                            item_type: 'delivery_terminal_followup',
                            resource_type: 'notification_delivery',
                            resource_id: 88,
                            required_capability: 'reminders.manage',
                            priority: 'urgent',
                            status: 'overdue',
                            ownership_mode: 'hybrid',
                            title: 'Email delivery failed',
                            summary: 'SMTP rejected address',
                            destination_url: '/app/follow-ups?section=email_log',
                            version: 2,
                        },
                    ],
                });
            }
            if (url.includes('/app/action-items/301/claim')) {
                return mockJsonResponse({
                    error: 'OPTIMISTIC_LOCK_CONFLICT',
                    message: 'Colleague already claimed this task.',
                    item: {
                        id: 301,
                        branch_id: 11,
                        queue_key: 'delivery_recovery',
                        item_type: 'delivery_terminal_followup',
                        resource_type: 'notification_delivery',
                        resource_id: 88,
                        required_capability: 'reminders.manage',
                        priority: 'urgent',
                        status: 'claimed',
                        ownership_mode: 'hybrid',
                        claimed_by_user_id: 99,
                        claimed_by_user_name: 'Other Staff',
                        title: 'Email delivery failed',
                        destination_url: '/app/follow-ups?section=email_log',
                        version: 3,
                    },
                }, false, 409);
            }
            return mockJsonResponse({});
        });

        vi.stubGlobal('fetch', fetchMock);

        const defaultPrefs: NotificationPreferences = {
            sound_mode: 'all',
            quiet_hours_enabled: false,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'Asia/Manila',
            category_preferences: {},
        };

        const { rerender } = render(
            <NotificationAndActionCenter initialTab="inbox" preferences={defaultPrefs} />
        );

        expect(screen.getByTestId('tab-notification-inbox')).toHaveAttribute('aria-selected', 'true');

        rerender(<NotificationAndActionCenter initialTab="actions" preferences={defaultPrefs} />);

        await waitFor(() => {
            expect(screen.getByText('Email delivery failed')).toBeInTheDocument();
        });

        expect(screen.getByRole('option', { name: 'Email Delivery Recovery' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Load More Tasks' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Claim' }));

        await waitFor(() => {
            expect(screen.getByRole('alert')).toHaveTextContent('Colleague already claimed this task.');
        });
    });

    it('supports filter-reset empty states and Retry recovery on Action Center errors', async () => {
        mockUsePage.mockReturnValue({
            props: {
                auth: { user: { id: 6 } },
                tenant: { subscription_status: 'active' },
                activeBranch: { id: 1, name: 'Main' },
                unreadNotificationsCount: 0,
            },
        });

        let actionFetchCount = 0;
        const fetchMock = vi.fn(async (url: string) => {
            if (url.includes('/app/notifications/feed')) {
                return mockJsonResponse({
                    items: [],
                    unread_count: 0,
                    has_more: false,
                    next_before_id: null,
                });
            }
            if (url.includes('/app/action-items?')) {
                actionFetchCount += 1;
                if (actionFetchCount === 1) {
                    return mockJsonResponse({ message: 'Temporary action queue error.' }, false, 500);
                }
                return mockJsonResponse({ items: [], has_more: false, next_offset: null });
            }
            return mockJsonResponse({});
        });
        vi.stubGlobal('fetch', fetchMock);

        const defaultPrefs: NotificationPreferences = {
            sound_mode: 'all',
            quiet_hours_enabled: false,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'Asia/Manila',
            category_preferences: {},
        };

        render(<NotificationAndActionCenter initialTab="inbox" preferences={defaultPrefs} />);

        await waitFor(() => {
            expect(screen.getByText('Your notification inbox is clear')).toBeInTheDocument();
        });

        fireEvent.change(screen.getByLabelText('Filter by category'), { target: { value: 'billing' } });
        await waitFor(() => {
            expect(screen.getByText('No notifications match this filter')).toBeInTheDocument();
        });
        fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
        await waitFor(() => {
            expect(screen.getByText('Your notification inbox is clear')).toBeInTheDocument();
        });

        fireEvent.click(screen.getByTestId('tab-action-center'));
        await waitFor(() => {
            expect(screen.getByRole('alert')).toHaveTextContent('Temporary action queue error.');
        });
        fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
        await waitFor(() => {
            expect(screen.getByText('No operational tasks in this queue')).toBeInTheDocument();
        });
        expect(actionFetchCount).toBe(2);
    });

    it('renders mobile Bell dropdown with dynamic viewport constraint above bottom nav', async () => {
        mockUsePage.mockReturnValue({
            props: {
                unreadNotificationsCount: 1,
            },
        });
        vi.stubGlobal(
            'fetch',
            vi.fn(async () =>
                mockJsonResponse({
                    items: [
                        {
                            id: 91,
                            title: 'Mobile appointment check-in',
                            body: 'Patient arrived at front desk.',
                            category: 'appointments',
                            priority: 'high',
                            read_at: null,
                            created_at: new Date().toISOString(),
                            action_url: '/app/calendar',
                            action_label: 'View Calendar',
                        },
                    ],
                    unread_count: 1,
                })
            )
        );

        render(<NotificationBell />);
        fireEvent.click(screen.getByTestId('notification-bell-button'));

        const panel = await screen.findByTestId('notification-panel');
        const backdrop = screen.getByTestId('notification-backdrop');
        expect(backdrop).toBeInTheDocument();
        expect(backdrop.className).toContain('bg-transparent');
        expect(backdrop.className).not.toContain('backdrop-blur');
        expect(panel.className).toContain('left-3');
        expect(panel.className).toContain('right-3');
        expect(panel.className).toContain('100dvh');
        expect(panel.className).toContain('isolate');
        expect(screen.getByTestId('notification-center-link')).toBeInTheDocument();
        expect(screen.getByTestId('action-center-link')).toBeInTheDocument();
    });

    it('renders human-readable Action Center task status labels (no raw in_progress underscores) in list and Task Detail Drawer', async () => {
        const defaultPrefs: NotificationPreferences = {
            sound_mode: 'all',
            quiet_hours_enabled: false,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'Asia/Manila',
            category_preferences: {},
        };
        const fetchMock = vi.fn(async (url: string) => {
            if (url.includes('/app/notifications/feed')) {
                return mockJsonResponse({ unread_count: 0, items: [], has_more: false });
            }
            if (url.includes('/app/action-items/501')) {
                return mockJsonResponse({
                    item: {
                        id: 501,
                        branch_id: 11,
                        queue_key: 'availability_followup',
                        item_type: 'availability_pending',
                        resource_type: 'patient_availability',
                        resource_id: 90,
                        required_capability: 'reminders.manage',
                        priority: 'high',
                        status: 'in_progress',
                        ownership_mode: 'hybrid',
                        title: 'Follow up with patient',
                        summary: 'Call back requested.',
                        destination_url: '/app/follow-ups?section=clinical_recalls',
                        version: 1,
                    },
                    events: [],
                });
            }
            if (url.includes('/app/action-items?')) {
                return mockJsonResponse({
                    has_more: false,
                    next_offset: null,
                    items: [
                        {
                            id: 501,
                            branch_id: 11,
                            queue_key: 'availability_followup',
                            item_type: 'availability_pending',
                            resource_type: 'patient_availability',
                            resource_id: 90,
                            required_capability: 'reminders.manage',
                            priority: 'high',
                            status: 'in_progress',
                            ownership_mode: 'hybrid',
                            title: 'Follow up with patient',
                            summary: 'Call back requested.',
                            destination_url: '/app/follow-ups?section=clinical_recalls',
                            version: 1,
                        },
                    ],
                });
            }
            return mockJsonResponse({});
        });
        vi.stubGlobal('fetch', fetchMock);

        render(<NotificationAndActionCenter initialTab="actions" preferences={defaultPrefs} />);
        await waitFor(() => {
            expect(screen.getByText('Follow up with patient')).toBeInTheDocument();
        });
        expect(screen.getByText('In progress')).toBeInTheDocument();
        expect(screen.queryByText('in_progress')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'History' }));
        await waitFor(() => {
            expect(screen.getByRole('dialog')).toBeInTheDocument();
        });
        expect(screen.queryByText('in_progress')).not.toBeInTheDocument();
        expect(screen.getAllByText('In progress').length).toBeGreaterThanOrEqual(2);
    });

    it('testNotificationSound reports muted state, audio unavailability, and plays preview chime on click without creating notifications', async () => {
        const { testNotificationSound } = await import('@/lib/notificationSound');

        const mutedRes = await testNotificationSound('muted');
        expect(mutedRes.ok).toBe(true);
        expect(mutedRes.message).toContain('Muted');

        const origAudio = window.AudioContext;
        // @ts-expect-error deliberate unavailability simulation
        delete window.AudioContext;
        const unavailableRes = await testNotificationSound('all');
        expect(unavailableRes.ok).toBe(false);
        expect(unavailableRes.message).toContain('unavailable');

        const startSpy = vi.fn();
        const resumeSpy = vi.fn().mockResolvedValue(undefined);
        class FakeAudioContext {
            state: AudioContextState = 'running';
            currentTime = 0;
            destination = {} as AudioDestinationNode;
            resume = resumeSpy;
            createOscillator = () => ({
                type: 'sine' as OscillatorType,
                frequency: { setValueAtTime: vi.fn() },
                connect: vi.fn(),
                start: startSpy,
                stop: vi.fn(),
            });
            createGain = () => ({
                gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
                connect: vi.fn(),
            });
        }
        Object.defineProperty(window, 'AudioContext', { configurable: true, value: FakeAudioContext });

        const okRes = await testNotificationSound('important_only');
        expect(okRes.ok).toBe(true);
        expect(okRes.message).toContain('High/Urgent');
        expect(startSpy).toHaveBeenCalledTimes(2);

        Object.defineProperty(window, 'AudioContext', { configurable: true, writable: true, value: origAudio });
    });

    it('clears calendar overflow-hidden lock inside PersistentAppShell when returning to Notification & Action Center or plain routes', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                if (url.includes('/app/notifications/feed')) {
                    return mockJsonResponse({ unread_count: 0, items: [], has_more: false });
                }
                if (url.includes('/app/action-items?')) {
                    return mockJsonResponse({ items: [], has_more: false, next_offset: null });
                }
                return mockJsonResponse({});
            })
        );

        const defaultPrefs: NotificationPreferences = {
            sound_mode: 'all',
            quiet_hours_enabled: false,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'Asia/Manila',
            category_preferences: {},
        };

        const { container, rerender } = render(
            <PersistentAppShell>
                <AppShellLayout activeSection="calendar" title="Calendar">
                    <div>Calendar View</div>
                </AppShellLayout>
            </PersistentAppShell>
        );

        const shellRoot = container.firstElementChild as HTMLElement;
        expect(shellRoot.classList.contains('h-screen')).toBe(true);
        expect(shellRoot.classList.contains('overflow-hidden')).toBe(true);
        expect(screen.getByRole('main').classList.contains('overflow-hidden')).toBe(true);

        // Returning to Notification & Action Center must unlock scrolling and restore header visibility
        rerender(
            <PersistentAppShell>
                <NotificationAndActionCenter initialTab="inbox" preferences={defaultPrefs} />
            </PersistentAppShell>
        );

        await waitFor(() => {
            expect(shellRoot.classList.contains('h-screen')).toBe(false);
            expect(shellRoot.classList.contains('overflow-hidden')).toBe(false);
        });
        expect(screen.getByRole('main').classList.contains('overflow-hidden')).toBe(false);
        expect(screen.getByRole('banner').className).not.toContain('hidden lg:flex');

        // Also switching back from calendar to a component without AppShellLayout resets overrides on unmount
        rerender(
            <PersistentAppShell>
                <AppShellLayout activeSection="calendar" title="Calendar">
                    <div>Calendar View</div>
                </AppShellLayout>
            </PersistentAppShell>
        );
        expect(shellRoot.classList.contains('overflow-hidden')).toBe(true);

        rerender(
            <PersistentAppShell>
                <div>Plain Route</div>
            </PersistentAppShell>
        );
        expect(shellRoot.classList.contains('overflow-hidden')).toBe(false);
    });

    it('restores document.body.style.overflow cleanly when Drawer unmounts or Bell sees popstate, and strips ?open= before deep-link nav', async () => {
        document.body.style.overflow = '';
        const { unmount } = render(
            <Drawer isOpen onClose={() => {}} title="Task Drawer">
                <div>Drawer Body</div>
            </Drawer>
        );
        expect(document.body.style.overflow).toBe('hidden');
        unmount();
        expect(document.body.style.overflow).toBe('');

        const fetchMock = vi.fn(async (url: string) => {
            if (url === '/app/notifications') {
                return mockJsonResponse({ items: [], unread_count: 0 });
            }
            if (url === '/app/notifications/99/open') {
                return mockJsonResponse({ available: true, action_url: '/app/calendar?appointment_id=5' });
            }
            if (url.includes('/app/notifications/feed')) {
                return mockJsonResponse({ unread_count: 0, items: [], has_more: false });
            }
            return mockJsonResponse({});
        });
        vi.stubGlobal('fetch', fetchMock);

        render(<NotificationBell />);
        fireEvent.click(screen.getByTestId('notification-bell-button'));
        expect(await screen.findByTestId('notification-panel')).toBeInTheDocument();

        act(() => {
            window.dispatchEvent(new PopStateEvent('popstate'));
        });
        await waitFor(() => {
            expect(screen.queryByTestId('notification-panel')).not.toBeInTheDocument();
        });

        window.history.replaceState(
            {
                page: {
                    component: 'Notifications/Center',
                    url: '/app/notifications?open=99',
                    props: { initialOpenNotificationId: 99, foo: 'bar' },
                },
            },
            '',
            '/app/notifications?open=99'
        );
        const replaceSpy = vi.spyOn(window.history, 'replaceState');
        const defaultPrefs: NotificationPreferences = {
            sound_mode: 'all',
            quiet_hours_enabled: false,
            quiet_hours_start: '22:00',
            quiet_hours_end: '07:00',
            timezone: 'Asia/Manila',
            category_preferences: {},
        };
        render(<NotificationAndActionCenter initialOpenNotificationId={99} preferences={defaultPrefs} />);
        await waitFor(() => {
            expect(mockRouterVisit).toHaveBeenCalledWith('/app/calendar?appointment_id=5');
        });
        expect(replaceSpy).toHaveBeenCalledTimes(1);
        expect(replaceSpy.mock.calls[0]?.[0]).toMatchObject({
            page: {
                url: '/app/notifications',
                props: { initialOpenNotificationId: null, foo: 'bar' },
            },
        });
        expect(replaceSpy.mock.calls[0]?.[2]).toBe('/app/notifications');
        replaceSpy.mockRestore();
    });
});
