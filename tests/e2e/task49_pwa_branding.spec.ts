import { test, expect, type Page } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:18090';

interface PwaTestWindow extends Window {
    __notifPermCalls?: number;
}

async function devLogin(page: Page, role: string): Promise<void> {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    const csrfToken = await page.evaluate(
        () => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
    );
    const res = await page.request.post(`${BASE_URL}/dev/session-login`, {
        headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
        form: {
            role,
            plan_code: 'pro',
            subscription_status: 'active',
            operations_mode: 'team_based',
        },
    });
    expect([200, 302]).toContain(res.status());
}

test.describe('Task 4.9 — PWA Branding, Manifest, Icons & Install Experience', () => {
    test.setTimeout(120000);

    test('serves valid manifest/icons, preserves WS1-022 push behavior, and renders dismissible install UX', async ({
        page,
    }) => {
        // 1. Validate /manifest.webmanifest, /manifest.json, /favicon.ico, and all icon assets
        const manifestRes = await page.request.get(`${BASE_URL}/manifest.webmanifest`);
        expect(manifestRes.status()).toBe(200);
        expect(manifestRes.headers()['content-type'] || '').toContain('application/manifest+json');
        const manifestJson = (await manifestRes.json()) as {
            name: string;
            short_name: string;
            start_url: string;
            scope: string;
            display: string;
            icons: Array<{ src: string; sizes: string; purpose?: string }>;
            shortcuts?: Array<{ url: string }>;
        };
        expect(manifestJson.name).toBe('DENTRA Clinical Platform');
        expect(manifestJson.short_name).toBe('DENTRA');
        expect(manifestJson.start_url).toBe('/app');
        expect(manifestJson.scope).toBe('/');
        expect(manifestJson.display).toBe('standalone');
        expect(JSON.stringify(manifestJson)).not.toContain('Dominguez');

        for (const icon of manifestJson.icons) {
            const iconRes = await page.request.get(`${BASE_URL}${icon.src}`);
            expect(iconRes.status()).toBe(200);
            expect(iconRes.headers()['content-type'] || '').toContain('image/png');
        }

        for (const extraPath of [
            '/manifest.json',
            '/favicon.ico',
            '/images/pwa/apple-touch-icon.png',
            '/images/pwa/favicon-32x32.png',
            '/images/pwa/favicon-16x16.png',
            '/images/pwa/dentra-icon.svg',
            '/sw.js',
        ]) {
            const assetRes = await page.request.get(`${BASE_URL}${extraPath}`);
            expect(assetRes.status(), `Failed loading ${extraPath}`).toBe(200);
        }

        // 2. Verify head links, boot splash auto-dismissal, and passive SW registration with 0 permission prompts
        await page.addInitScript(() => {
            const win = window as PwaTestWindow;
            win.__notifPermCalls = 0;
            if ('Notification' in window) {
                Object.defineProperty(window.Notification, 'requestPermission', {
                    configurable: true,
                    value: async () => {
                        win.__notifPermCalls = (win.__notifPermCalls ?? 0) + 1;
                        return 'default';
                    },
                });
            }
        });

        await devLogin(page, 'org_owner');
        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(800);

        const headMeta = await page.evaluate(() => ({
            manifestHref: document.querySelector('link[rel="manifest"]')?.getAttribute('href'),
            themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
            appleTouch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href'),
            appleTitle: document.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content'),
            splashRemaining: Boolean(document.getElementById('dentra-boot-splash')),
            notifCalls: (window as PwaTestWindow).__notifPermCalls ?? 0,
        }));

        expect(headMeta.manifestHref).toBe('/manifest.webmanifest');
        expect(headMeta.themeColor).toBe('#122a50');
        expect(headMeta.appleTouch).toBe('/images/pwa/apple-touch-icon.png');
        expect(headMeta.appleTitle).toBe('DENTRA');
        expect(headMeta.splashRemaining).toBe(false);
        expect(headMeta.notifCalls).toBe(0);

        const swScope = await page.evaluate(async () => {
            const reg = await navigator.serviceWorker.getRegistration('/');
            return reg?.scope ?? null;
        });
        expect(swScope).toContain(BASE_URL);

        // 3. Visible Installation Entry Points: Settings -> App & Installation, Profile/More menu, and Dashboard banner
        await page.goto(`${BASE_URL}/app/settings/app`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('app-install-settings-page')).toBeVisible();
        await expect(page.getByTestId('pwa-install-settings-card')).toBeVisible();
        await expect(page.getByTestId('pwa-install-status-badge')).toHaveText('Instructions');

        // User Profile dropdown exposes visible Install DENTRA App entry point
        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('menu-install-pwa')).toBeVisible();
        await page.getByTestId('user-menu-button').click();

        // Profile page exposes App & Installation
        await page.goto(`${BASE_URL}/app/profile`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('profile-app-installation')).toBeVisible();

        // Admin Settings exposes App & Installation
        await page.goto(`${BASE_URL}/app/admin/settings`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('admin-app-installation-section')).toBeVisible();

        // Clinical workflow (/app/patients) never shows obstructive dashboard banner
        await page.goto(`${BASE_URL}/app/patients`, { waitUntil: 'domcontentloaded' });
        await page.evaluate(() => {
            const ev = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
                platforms?: string[];
                prompt?: () => Promise<void>;
                userChoice?: Promise<{ outcome: string; platform: string }>;
            };
            ev.platforms = ['web'];
            ev.prompt = async () => {};
            ev.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });
            window.dispatchEvent(ev);
        });
        await expect(page.getByTestId('pwa-install-banner')).not.toBeVisible();

        // Mobile More menu + Dashboard banner when beforeinstallprompt fires
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto(`${BASE_URL}/app/more`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('pwa-install-contextual')).toBeVisible();

        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('user-menu-button')).toBeVisible();
        await page.evaluate(() => {
            const ev = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
                platforms?: string[];
                prompt?: () => Promise<void>;
                userChoice?: Promise<{ outcome: string; platform: string }>;
            };
            ev.platforms = ['web'];
            ev.prompt = async () => {};
            ev.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });
            window.dispatchEvent(ev);
        });

        await expect(page.getByTestId('pwa-install-banner')).toBeVisible();
        await expect(page.getByTestId('btn-pwa-install')).toHaveText('Install now');
        await page.getByTestId('btn-pwa-dismiss').click();
        await expect(page.getByTestId('pwa-install-banner')).not.toBeVisible();
    });
});
