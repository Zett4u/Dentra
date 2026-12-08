import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WebPushSettingsCard } from '@/Components/ui/WebPushSettingsCard';

const mockJsonResponse = (data: unknown, ok = true, status = 200) => ({
    ok,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
});

describe('WebPushSettingsCard & browser capability states', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        Object.defineProperty(window, 'isSecureContext', {
            configurable: true,
            value: true,
        });
    });

    it('renders unsupported browser message honestly when Notification/PushManager APIs are unavailable', async () => {
        const origNotification = window.Notification;
        // @ts-expect-error deliberate test override
        delete window.Notification;

        const fetchMock = vi.fn().mockResolvedValueOnce(
            mockJsonResponse({
                enabled: true,
                vapid_public_key: 'BPublicKeyTestValue',
                push_enabled: true,
                devices: [],
            })
        );
        vi.stubGlobal('fetch', fetchMock);

        render(
            <WebPushSettingsCard
                pushEnabled={true}
                onPushEnabledChange={vi.fn()}
                categoryPreferences={{}}
                onCategoryPreferenceChange={vi.fn()}
                isOpen={true}
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('push-unsupported-message')).toBeInTheDocument();
        });
        expect(screen.getByTestId('push-device-status-badge')).toHaveTextContent('Browser Unsupported');
        expect(screen.queryByTestId('btn-enable-push-device')).not.toBeInTheDocument();

        window.Notification = origNotification;
    });

    it('never calls requestPermission automatically on mount and shows Permission Blocked when denied', async () => {
        const requestPermissionSpy = vi.fn();
        Object.defineProperty(window, 'Notification', {
            configurable: true,
            value: {
                permission: 'denied',
                requestPermission: requestPermissionSpy,
            },
        });
        Object.defineProperty(window, 'PushManager', {
            configurable: true,
            value: function PushManager() {},
        });
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {
                getRegistration: vi.fn().mockResolvedValue(null),
                register: vi.fn(),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            },
        });

        const fetchMock = vi.fn().mockResolvedValueOnce(
            mockJsonResponse({
                enabled: true,
                vapid_public_key: 'BPublicKeyTestValue',
                push_enabled: true,
                devices: [],
            })
        );
        vi.stubGlobal('fetch', fetchMock);

        render(
            <WebPushSettingsCard
                pushEnabled={true}
                onPushEnabledChange={vi.fn()}
                categoryPreferences={{}}
                onCategoryPreferenceChange={vi.fn()}
                isOpen={true}
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('push-denied-message')).toBeInTheDocument();
        });

        expect(requestPermissionSpy).not.toHaveBeenCalled();
        expect(screen.getByTestId('push-device-status-badge')).toHaveTextContent('Permission Blocked');
        expect(screen.getByTestId('btn-enable-push-device')).toBeDisabled();
    });

    it('subscribes explicitly on button click after permission granted and handles unsubscribe cleanly', async () => {
        const requestPermissionSpy = vi.fn().mockResolvedValue('granted');
        const unsubscribeBrowserSpy = vi.fn().mockResolvedValue(true);
        interface MockPushSubscription {
            endpoint: string;
            toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
            unsubscribe: () => Promise<boolean>;
        }
        let activeBrowserSub: MockPushSubscription | null = null;

        const fakeEndpoint = 'https://fcm.googleapis.com/fcm/send/vitest-device-1';
        const subscribeBrowserSpy = vi.fn().mockImplementation(async () => {
            activeBrowserSub = {
                endpoint: fakeEndpoint,
                toJSON: () => ({
                    endpoint: fakeEndpoint,
                    keys: {
                        p256dh: 'BN4GvZtEZiZuq1vK7q1eI4uQ5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x5x4',
                        auth: '1234567890abcdef123456',
                    },
                }),
                unsubscribe: unsubscribeBrowserSpy,
            };
            return activeBrowserSub;
        });

        let currentPermission: NotificationPermission = 'default';
        Object.defineProperty(window, 'Notification', {
            configurable: true,
            value: {
                get permission() {
                    return currentPermission;
                },
                requestPermission: async () => {
                    const next = await requestPermissionSpy();
                    currentPermission = next as NotificationPermission;
                    return next;
                },
            },
        });
        Object.defineProperty(window, 'PushManager', {
            configurable: true,
            value: function PushManager() {},
        });

        const fakeReg = {
            pushManager: {
                getSubscription: vi.fn().mockImplementation(async () => activeBrowserSub),
                subscribe: subscribeBrowserSpy,
            },
        };
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {
                getRegistration: vi.fn().mockResolvedValue(fakeReg),
                register: vi.fn().mockResolvedValue(fakeReg),
                ready: Promise.resolve(fakeReg),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            },
        });

        const fetchMock = vi.fn()
            // Initial status (not subscribed)
            .mockResolvedValueOnce(
                mockJsonResponse({
                    enabled: true,
                    vapid_public_key: 'BPublicKeyTestValue',
                    push_enabled: true,
                    devices: [],
                })
            )
            // POST subscribe
            .mockResolvedValueOnce(
                mockJsonResponse({
                    success: true,
                    subscription: {
                        id: 42,
                        branch_id: 1,
                        device_name: 'Chrome on Linux',
                        status: 'active',
                        content_encoding: 'aes128gcm',
                        endpoint_hash: 'a'.repeat(64),
                        is_current_device: true,
                        last_seen_at: new Date().toISOString(),
                        last_success_at: null,
                        last_failure_at: null,
                    },
                }, true, 201)
            )
            // Refresh status after subscribe
            .mockResolvedValueOnce(
                mockJsonResponse({
                    enabled: true,
                    vapid_public_key: 'BPublicKeyTestValue',
                    push_enabled: true,
                    devices: [
                        {
                            id: 42,
                            branch_id: 1,
                            device_name: 'Chrome on Linux',
                            status: 'active',
                            content_encoding: 'aes128gcm',
                            endpoint_hash: 'a'.repeat(64),
                            is_current_device: true,
                            last_seen_at: new Date().toISOString(),
                            last_success_at: null,
                            last_failure_at: null,
                        },
                    ],
                })
            )
            // POST unsubscribe
            .mockResolvedValueOnce(mockJsonResponse({ success: true, revoked_count: 1 }))
            // Refresh status after unsubscribe
            .mockResolvedValueOnce(
                mockJsonResponse({
                    enabled: true,
                    vapid_public_key: 'BPublicKeyTestValue',
                    push_enabled: true,
                    devices: [],
                })
            );

        vi.stubGlobal('fetch', fetchMock);

        render(
            <WebPushSettingsCard
                pushEnabled={true}
                onPushEnabledChange={vi.fn()}
                categoryPreferences={{}}
                onCategoryPreferenceChange={vi.fn()}
                isOpen={true}
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('btn-enable-push-device')).not.toBeDisabled();
        });

        expect(requestPermissionSpy).not.toHaveBeenCalled();

        fireEvent.click(screen.getByTestId('btn-enable-push-device'));

        await waitFor(() => {
            expect(requestPermissionSpy).toHaveBeenCalledTimes(1);
            expect(subscribeBrowserSpy).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('push-device-status-badge')).toHaveTextContent('Active on This Device');
        });

        fireEvent.click(screen.getByTestId('btn-disable-push-device'));

        await waitFor(() => {
            expect(unsubscribeBrowserSpy).toHaveBeenCalledTimes(1);
            expect(screen.getByTestId('push-no-devices-message')).toBeInTheDocument();
        });
    });

    it('shows iOS Add-to-Home-Screen guidance on iPhone Safari tab and rejects insecure HTTP contexts', async () => {
        const origUa = navigator.userAgent;
        const origNotification = window.Notification;
        // @ts-expect-error deliberate test override
        delete window.Notification;
        Object.defineProperty(window.navigator, 'userAgent', {
            configurable: true,
            value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
        });
        Object.defineProperty(window, 'matchMedia', {
            configurable: true,
            value: vi.fn().mockReturnValue({ matches: false }),
        });
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(mockJsonResponse({ enabled: true, vapid_public_key: 'BPublic', push_enabled: true, devices: [] }))
        );

        const { unmount } = render(
            <WebPushSettingsCard pushEnabled={true} onPushEnabledChange={vi.fn()} categoryPreferences={{}} onCategoryPreferenceChange={vi.fn()} isOpen={true} />
        );
        await waitFor(() => {
            expect(screen.getByTestId('push-ios-home-screen-message')).toBeInTheDocument();
        });
        expect(screen.getByTestId('push-device-status-badge')).toHaveTextContent('Install First (iOS)');
        expect(screen.queryByTestId('btn-enable-push-device')).not.toBeInTheDocument();
        unmount();

        Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
        render(
            <WebPushSettingsCard pushEnabled={true} onPushEnabledChange={vi.fn()} categoryPreferences={{}} onCategoryPreferenceChange={vi.fn()} isOpen={true} />
        );
        await waitFor(() => {
            expect(screen.getByTestId('push-insecure-context-message')).toBeInTheDocument();
        });
        expect(screen.getByTestId('push-device-status-badge')).toHaveTextContent('HTTPS Required');

        Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: origUa });
        window.Notification = origNotification;
    });

    it('waits for installing service worker activation and replaces mismatched VAPID subscriptions', async () => {
        const { subscribeCurrentDevice } = await import('@/lib/webPush');
        const stateListeners: Array<() => void> = [];
        const swWorker = {
            state: 'installing',
            addEventListener: (_ev: string, fn: () => void) => stateListeners.push(fn),
            removeEventListener: vi.fn(),
        };
        const staleUnsub = vi.fn().mockResolvedValue(true);
        const oldServerKey = new Uint8Array(65).fill(9).buffer;
        let currentSub: {
            endpoint: string;
            options?: { applicationServerKey?: ArrayBuffer };
            toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
            unsubscribe: () => Promise<boolean>;
        } = {
            endpoint: 'https://fcm.googleapis.com/fcm/send/old',
            options: { applicationServerKey: oldServerKey },
            toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/old', keys: { p256dh: 'old', auth: 'old' } }),
            unsubscribe: staleUnsub,
        };
        const subscribeMock = vi.fn().mockImplementation(async () => {
            expect(reg.active).not.toBeNull();
            currentSub = {
                endpoint: 'https://fcm.googleapis.com/fcm/send/fresh',
                toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/fresh', keys: { p256dh: 'freshP256dhKeyValue', auth: 'freshAuthKeyValue' } }),
                unsubscribe: vi.fn().mockResolvedValue(true),
            };
            return currentSub;
        });
        const reg: { active: null | { state: string }; installing: typeof swWorker | null; pushManager: { getSubscription: () => Promise<typeof currentSub>; subscribe: typeof subscribeMock } } = {
            active: null,
            installing: swWorker,
            pushManager: {
                getSubscription: vi.fn().mockImplementation(async () => currentSub),
                subscribe: subscribeMock,
            },
        };
        Object.defineProperty(window, 'Notification', {
            configurable: true,
            value: { permission: 'granted', requestPermission: vi.fn().mockResolvedValue('granted') },
        });
        Object.defineProperty(window, 'PushManager', { configurable: true, value: function PushManager() {} });
        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {
                register: vi.fn().mockResolvedValue(reg),
                getRegistration: vi.fn().mockResolvedValue(reg),
                ready: new Promise((resolve) => {
                    window.setTimeout(() => {
                        swWorker.state = 'activated';
                        reg.active = { state: 'activated' };
                        reg.installing = null;
                        stateListeners.forEach((fn) => fn());
                        resolve(reg);
                    }, 15);
                }),
            },
        });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(mockJsonResponse({ subscription: { id: 77 } }, true, 201)));

        const res = await subscribeCurrentDevice('BAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4fICEiIyQlJicoKSorLC0uLzAxMjM0NTY3ODk');
        expect(res.ok).toBe(true);
        expect(staleUnsub).toHaveBeenCalledTimes(1);
        expect(subscribeMock).toHaveBeenCalledTimes(1);
    });

    it('runs sw.js push & notificationclick handlers safely with generic fallbacks and URL validation', async () => {
        const swSource = fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8');
        type SwEvent = Record<string, unknown>;
        const listeners: Record<string, (e: SwEvent) => void> = {};
        const showNotification = vi.fn().mockResolvedValue(undefined);
        const postMessage = vi.fn();
        const focus = vi.fn().mockResolvedValue(undefined);
        const openWindow = vi.fn().mockResolvedValue(undefined);

        const matchAll = vi.fn().mockResolvedValue([
            { url: 'https://clinic.test/app/home', focus, postMessage },
        ]);

        interface SwSandbox {
            URL: typeof URL;
            self: {
                location: { origin: string };
                skipWaiting: ReturnType<typeof vi.fn>;
                clients: {
                    claim: ReturnType<typeof vi.fn>;
                    matchAll: typeof matchAll;
                    openWindow: typeof openWindow;
                };
                registration: { showNotification: typeof showNotification };
                addEventListener: (name: string, fn: (e: SwEvent) => void) => void;
                self?: SwSandbox['self'];
            };
        }

        const sandbox: SwSandbox = {
            URL,
            self: {
                location: { origin: 'https://clinic.test' },
                skipWaiting: vi.fn().mockResolvedValue(undefined),
                clients: {
                    claim: vi.fn().mockResolvedValue(undefined),
                    matchAll,
                    openWindow,
                },
                registration: {
                    showNotification,
                },
                addEventListener: (name: string, fn: (e: SwEvent) => void) => {
                    listeners[name] = fn;
                },
            },
        };
        sandbox.self.self = sandbox.self;
        vm.runInNewContext(swSource, sandbox);

        // Push event with valid JSON containing attempted malicious external URL & custom PHI title
        let pushWaitPromise: Promise<unknown> = Promise.resolve();
        listeners.push?.({
            data: {
                json: () => ({
                    title: 'Patient Juan Dela Cruz Diagnosis',
                    body: 'Root canal scheduled',
                    notification_id: 99,
                    click_url: 'https://evil.example/steal',
                }),
            },
            waitUntil: (p: Promise<unknown>) => {
                pushWaitPromise = p;
            },
        });
        await pushWaitPromise;

        // SW enforces generic PHI-free copy, omits icon/badge when no clinic logo exists, strips unsafe external icon/URL, and notifies open clients
        expect(showNotification).toHaveBeenCalledWith('Clinic Notification', {
            body: 'You have a new notification in your clinic.',
            tag: 'dentra-notification-99',
            renotify: true,
            silent: false,
            vibrate: [180, 80, 180],
            data: {
                url: '/app/notifications',
                notification_id: 99,
                tenant_id: null,
            },
        });
        expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
            type: 'dentra:push-received',
            notification_id: 99,
            title: 'Clinic Notification',
        }));

        // Privacy-safe multi-tenant event-specific payload preserves clinic-specific icon while keeping badge omitted
        listeners.push?.({
            data: {
                json: () => ({
                    title: 'Appointment Confirmed',
                    body: 'An appointment has been confirmed in Alpha Smile Clinic.',
                    category: 'appointments',
                    tenant_id: 7,
                    priority: 'urgent',
                    icon: '/storage/tenant_branding/7/pwa_192_12345.png',
                    notification_id: 105,
                    click_url: '/app/notifications?open=105',
                }),
            },
            waitUntil: (p: Promise<unknown>) => {
                pushWaitPromise = p;
            },
        });
        await pushWaitPromise;
        expect(showNotification).toHaveBeenLastCalledWith('Appointment Confirmed', expect.objectContaining({
            body: 'An appointment has been confirmed in Alpha Smile Clinic.',
            icon: '/storage/tenant_branding/7/pwa_192_12345.png',
            silent: false,
            renotify: true,
            vibrate: [220, 100, 220, 100, 220],
        }));
        const secondCallOpts = showNotification.mock.calls[1]?.[1] as Record<string, unknown>;
        expect(secondCallOpts).not.toHaveProperty('badge');

        // External / untrusted icon URL is rejected cleanly without falling back to any DENTRA logo
        listeners.push?.({
            data: {
                json: () => ({
                    title: 'Billing Update',
                    body: 'You have a billing update in Beta Dental.',
                    icon: 'https://evil.example/logo.png',
                    badge: '//evil.example/badge.png',
                }),
            },
            waitUntil: (p: Promise<unknown>) => {
                pushWaitPromise = p;
            },
        });
        await pushWaitPromise;
        const thirdCallOpts = showNotification.mock.calls[2]?.[1] as Record<string, unknown>;
        expect(thirdCallOpts).not.toHaveProperty('icon');
        expect(thirdCallOpts).not.toHaveProperty('badge');

        // Push event with malformed payload falls back safely without any default DENTRA icon
        listeners.push?.({
            data: {
                json: () => {
                    throw new Error('Malformed JSON');
                },
            },
            waitUntil: (p: Promise<unknown>) => {
                pushWaitPromise = p;
            },
        });
        await pushWaitPromise;
        expect(showNotification).toHaveBeenCalledTimes(4);

        // Notification click reuses open authenticated /app/ client window via postMessage
        let clickWaitPromise: Promise<unknown> = Promise.resolve();
        const close = vi.fn();
        listeners.notificationclick?.({
            notification: {
                close,
                data: { url: '/app/notifications?open=99', notification_id: 99 },
            },
            waitUntil: (p: Promise<unknown>) => {
                clickWaitPromise = p;
            },
        });
        await clickWaitPromise;

        expect(close).toHaveBeenCalledTimes(1);
        expect(postMessage).toHaveBeenCalledWith({
            type: 'dentra:push-navigate',
            url: '/app/notifications?open=99',
            notification_id: 99,
        });
        expect(focus).toHaveBeenCalledTimes(1);
        expect(openWindow).not.toHaveBeenCalled();

        // When no client open, opens safe window URL
        matchAll.mockResolvedValueOnce([]);
        listeners.notificationclick?.({
            notification: {
                close,
                data: { url: '//evil.example/phish', notification_id: null },
            },
            waitUntil: (p: Promise<unknown>) => {
                clickWaitPromise = p;
            },
        });
        await clickWaitPromise;
        expect(openWindow).toHaveBeenCalledWith('https://clinic.test/app/notifications');
    });

    it('retries cleanly on AbortError push service error and surfaces actionable browser guidance if push service still rejects', async () => {
        Object.defineProperty(window, 'Notification', {
            configurable: true,
            value: {
                permission: 'granted',
                requestPermission: vi.fn().mockResolvedValue('granted'),
            },
        });
        Object.defineProperty(window, 'PushManager', {
            configurable: true,
            value: function PushManager() {},
        });

        const subscribeMock = vi.fn().mockRejectedValue(
            Object.assign(new Error('Registration failed - push service error'), { name: 'AbortError' })
        );
        const unregisterMock = vi.fn().mockResolvedValue(true);
        const reg = {
            active: { state: 'activated' },
            unregister: unregisterMock,
            pushManager: {
                getSubscription: vi.fn().mockResolvedValue(null),
                subscribe: subscribeMock,
            },
        };

        Object.defineProperty(navigator, 'serviceWorker', {
            configurable: true,
            value: {
                register: vi.fn().mockResolvedValue(reg),
                getRegistrations: vi.fn().mockResolvedValue([reg]),
                getRegistration: vi.fn().mockResolvedValue(reg),
                ready: Promise.resolve(reg),
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            },
        });
        Object.defineProperty(navigator, 'brave', {
            configurable: true,
            value: { isBrave: vi.fn().mockResolvedValue(true) },
        });

        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue(
                mockJsonResponse({
                    enabled: true,
                    vapid_public_key: 'BNrLoZSRr2ysVsp42INRSCXANsxH00cTswsTdKTTKlKb5kFg25DhdDXiQD1r2pFaOD3TT6drjT0zAJvvS2lcMm4',
                    push_enabled: true,
                    devices: [],
                })
            )
        );

        render(
            <WebPushSettingsCard
                pushEnabled={true}
                onPushEnabledChange={vi.fn()}
                categoryPreferences={{}}
                onCategoryPreferenceChange={vi.fn()}
                isOpen={true}
            />
        );

        await waitFor(() => {
            expect(screen.getByTestId('btn-enable-push-device')).not.toBeDisabled();
        });

        fireEvent.click(screen.getByTestId('btn-enable-push-device'));

        await waitFor(() => {
            expect(screen.getByTestId('push-status-error')).toHaveTextContent(/brave:\/\/settings\/privacy/i);
        });
        expect(unregisterMock).toHaveBeenCalledTimes(1);
        expect(subscribeMock).toHaveBeenCalledTimes(2);
    });
});
