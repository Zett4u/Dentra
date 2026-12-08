import { test, expect, type Page } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:18090';

interface PushAwareWindow extends Window {
    __permCalls?: number;
}

async function devLogin(
    page: Page,
    options: { role: string; planCode?: string; subscriptionStatus?: string; operationsMode?: string }
): Promise<void> {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    const csrfToken = await page.evaluate(
        () => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
    );
    const res = await page.request.post(`${BASE_URL}/dev/session-login`, {
        headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
        form: {
            role: options.role,
            plan_code: options.planCode || 'pro',
            subscription_status: options.subscriptionStatus || 'active',
            operations_mode: options.operationsMode || 'team_based',
        },
    });
    expect([200, 302]).toContain(res.status());
}

test.describe('Task 4.8 — Web Push UI, Service Worker & Security Boundaries', () => {
    test.setTimeout(180000);

    test('serves /sw.js cleanly, never auto-prompts on load, and shows honest denied/subscribed/unsubscribed states', async ({
        page,
    }) => {
        // 1. Verify /sw.js headers and no-cache policy
        const swRes = await page.request.get(`${BASE_URL}/sw.js`);
        expect(swRes.status()).toBe(200);
        expect(swRes.headers()['cache-control'] || '').toContain('no-cache');

        // Track unexpected permission calls & reloads
        await page.addInitScript(() => {
            const win = window as PushAwareWindow;
            win.__permCalls = 0;
            if ('Notification' in window) {
                Object.defineProperty(window.Notification, 'requestPermission', {
                    configurable: true,
                    value: async () => {
                        win.__permCalls = (win.__permCalls ?? 0) + 1;
                        return window.Notification.permission;
                    },
                });
            }
        });

        await devLogin(page, { role: 'org_owner' });
        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1000);
        expect(await page.evaluate(() => (window as PushAwareWindow).__permCalls)).toBe(0);

        // Register real Service Worker in Chromium and assert active state
        const swRegistered = await page.evaluate(async () => {
            if (!('serviceWorker' in navigator)) return false;
            const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
            return Boolean(reg && reg.scope);
        });
        expect(swRegistered).toBe(true);

        // 2. Permission denied state renders Permission Blocked honestly
        await page.addInitScript(() => {
            if ('Notification' in window) {
                Object.defineProperty(window.Notification, 'permission', {
                    configurable: true,
                    get: () => 'denied',
                });
            }
        });

        await page.goto(`${BASE_URL}/app/notifications`, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('btn-notification-preferences').click();
        await expect(page.getByTestId('web-push-settings-card')).toBeVisible();
        await expect(page.getByTestId('push-device-status-badge')).toHaveText('Permission Blocked');
        await expect(page.getByTestId('push-denied-message')).toBeVisible();
        await expect(page.getByTestId('btn-enable-push-device')).toBeDisabled();
        expect(await page.evaluate(() => (window as PushAwareWindow).__permCalls)).toBe(0);

        // 3. Explicit permission grant + browser subscription + DB persistence + unsubscribe
        const browserCtx = await page.context().browser()!.newContext();
        try {
            const ctxPage = await browserCtx.newPage();

            await ctxPage.addInitScript(() => {
                interface MockPushSub {
                    endpoint: string;
                    toJSON: () => { endpoint: string; keys: { p256dh: string; auth: string } };
                    unsubscribe: () => Promise<boolean>;
                }
                const win = window as PushAwareWindow;
                win.__permCalls = 0;
                const endpoint = `https://fcm.googleapis.com/fcm/send/e2e-device-${Date.now()}`;
                const bytesPub = new Uint8Array(65);
                bytesPub[0] = 0x04;
                for (let i = 1; i < 65; i++) bytesPub[i] = (i * 7) % 256;
                const bytesAuth = new Uint8Array(16).fill(0x2a);
                const toB64Url = (arr: Uint8Array) =>
                    btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

                let activeSub: MockPushSub | null = null;
                let perm: NotificationPermission = 'default';

                Object.defineProperty(window, 'Notification', {
                    configurable: true,
                    value: {
                        get permission() {
                            return perm;
                        },
                        requestPermission: async () => {
                            win.__permCalls = (win.__permCalls ?? 0) + 1;
                            perm = 'granted';
                            return 'granted';
                        },
                    },
                });
                Object.defineProperty(window, 'PushManager', {
                    configurable: true,
                    value: function PushManager() {},
                });

                const fakeReg = {
                    scope: '/',
                    pushManager: {
                        getSubscription: async () => activeSub,
                        subscribe: async () => {
                            activeSub = {
                                endpoint,
                                toJSON: () => ({
                                    endpoint,
                                    keys: { p256dh: toB64Url(bytesPub), auth: toB64Url(bytesAuth) },
                                }),
                                unsubscribe: async () => {
                                    activeSub = null;
                                    return true;
                                },
                            };
                            return activeSub;
                        },
                    },
                };

                Object.defineProperty(navigator, 'serviceWorker', {
                    configurable: true,
                    value: {
                        getRegistration: async () => fakeReg,
                        register: async () => fakeReg,
                        ready: Promise.resolve(fakeReg),
                        addEventListener: () => {},
                        removeEventListener: () => {},
                    },
                });
            });

            await devLogin(ctxPage, { role: 'org_owner' });
            await ctxPage.goto(`${BASE_URL}/app/notifications`, { waitUntil: 'domcontentloaded' });
            await ctxPage.getByTestId('btn-notification-preferences').click();

            await expect(ctxPage.getByTestId('push-device-status-badge')).toHaveText('Not Enabled Yet');
            expect(await ctxPage.evaluate(() => (window as PushAwareWindow).__permCalls)).toBe(0);

            // Explicit user click triggers permission prompt & backend subscription save
            const subPromise = ctxPage.waitForResponse(
                (res) => res.url().includes('/app/notifications/push/subscribe') && res.request().method() === 'POST'
            );
            await ctxPage.getByTestId('btn-enable-push-device').click();
            const subRes = await subPromise;
            expect(subRes.status()).toBe(201);
            const subJson = await subRes.json() as { subscription: Record<string, unknown> };
            expect(subJson.subscription.public_key).toBeUndefined();
            expect(subJson.subscription.auth_token).toBeUndefined();

            await expect(ctxPage.getByTestId('push-device-status-badge')).toHaveText('Active on This Device');
            await expect(ctxPage.getByTestId('push-devices-list')).toBeVisible();

            // Unsubscribe explicitly
            const unsubPromise = ctxPage.waitForResponse(
                (res) => res.url().includes('/app/notifications/push/unsubscribe') && res.request().method() === 'POST'
            );
            await ctxPage.getByTestId('btn-disable-push-device').click();
            const unsubRes = await unsubPromise;
            expect(unsubRes.status()).toBe(200);
            await expect(ctxPage.getByTestId('push-no-devices-message')).toBeVisible();

            // Deep-link invalid/unauthorized notification ID renders safe notice without navigating away
            await ctxPage.goto(`${BASE_URL}/app/notifications?open=9999999`, { waitUntil: 'domcontentloaded' });
            await expect(ctxPage.getByTestId('notification-deeplink-notice')).toBeVisible();
            expect(ctxPage.url()).toContain('/app/notifications');
        } finally {
            await browserCtx.close();
        }
    });
});
