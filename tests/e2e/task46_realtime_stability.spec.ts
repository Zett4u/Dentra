import { test, expect, type Page } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:18089';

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
            plan_code: options.planCode || 'clinic-pro',
            subscription_status: options.subscriptionStatus || 'active',
            operations_mode: options.operationsMode || 'team_based',
        },
    });
    expect([200, 302]).toContain(res.status());
}

test.describe('Task 4.6 — Global Auto-Refresh Elimination & SSE Stability', () => {
    test.setTimeout(240000);

    test('maintains 0 spurious reloads across 60s idle /app/home, SPA routes, and unsaved input preservation', async ({
        page,
    }) => {
        const docNavs: string[] = [];
        const inertiaReloads: string[] = [];
        const sseHits: string[] = [];
        const server500s: string[] = [];

        page.on('framenavigated', (frame) => {
            if (frame === page.mainFrame()) {
                docNavs.push(frame.url());
            }
        });
        page.on('request', (req) => {
            if (req.headers()['x-inertia']) {
                inertiaReloads.push(new URL(req.url()).pathname);
            }
            if (req.url().includes('/api/v1/sse')) {
                sseHits.push(req.url());
            }
        });
        page.on('response', (res) => {
            if (res.status() >= 500 && !res.url().includes('/api/v1/sse') && !res.url().includes('/app/calendar/stream')) {
                server500s.push(`${res.status()} ${res.url()}`);
            }
        });

        await devLogin(page, { role: 'org_owner' });
        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1000);

        const navCountAtHomeLoad = docNavs.length;
        const reloadCountAtHomeLoad = inertiaReloads.length;

        // Observe /app/home idle for 60 seconds: must NOT reload or reconnect every 5-10s
        await page.waitForTimeout(60000);

        expect(docNavs.length - navCountAtHomeLoad, 'Unexpected document navigation on idle /app/home').toBe(0);
        expect(inertiaReloads.length - reloadCountAtHomeLoad, 'Unexpected Inertia reload loop on idle /app/home').toBe(0);
        // Only initial + 2 planned 25s lifetime rotations max over 60s
        expect(sseHits.length).toBeLessThanOrEqual(4);

        // Verify unsaved user input on /app/patients survives 10s + SSE activity without loss
        await page.goto(`${BASE_URL}/app/patients`, { waitUntil: 'domcontentloaded' });
        const searchInput = page.locator('input[type="search"], input[placeholder*="Search"]').first();
        if (await searchInput.isVisible()) {
            await searchInput.fill('UnsavedPatientDraft46');
            await page.waitForTimeout(10000);
            await expect(searchInput).toHaveValue('UnsavedPatientDraft46');
        }

        // Verify all major workspace routes render cleanly with no 500s or reload storms over 5s each
        for (const route of ['/app/calendar', '/app/admin/workforce', '/app/notifications', '/app/billing', '/app/admin/reports']) {
            const beforeNav = docNavs.length;
            const beforeInertia = inertiaReloads.length;
            await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(5500);
            expect(docNavs.length - beforeNav).toBeLessThanOrEqual(2); // initial goto + optional replaceState only
            expect(inertiaReloads.length - beforeInertia, `Spurious Inertia reload on ${route}`).toBe(0);
        }

        // Doctor DCC route (/app/dcc)
        await devLogin(page, { role: 'doctor' });
        await page.goto(`${BASE_URL}/app/dcc`, { waitUntil: 'domcontentloaded' });
        const dccReloadsBefore = inertiaReloads.length;
        await page.waitForTimeout(6000);
        expect(inertiaReloads.length - dccReloadsBefore).toBe(0);

        // Platform Control Center (/app/platform)
        await devLogin(page, { role: 'platform_operator' });
        await page.goto(`${BASE_URL}/app/platform`, { waitUntil: 'domcontentloaded' });
        const platReloadsBefore = inertiaReloads.length;
        await page.waitForTimeout(6000);
        expect(inertiaReloads.length - platReloadsBefore).toBe(0);

        expect(server500s).toEqual([]);
    });

    test('halts SSE retry loops on 401/403 and limits reconciliation_required reload storms', async ({ page }) => {
        await devLogin(page, { role: 'org_owner' });

        // 1. Simulate HTTP 401 on /api/v1/sse -> must halt immediately after initial connect + probe
        let sseAttemptsOn401 = 0;
        await page.route('**/api/v1/sse**', (route) => {
            sseAttemptsOn401 += 1;
            return route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"UNAUTHENTICATED"}' });
        });

        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(8000);
        expect(sseAttemptsOn401, '401 SSE must stop immediately after initial attempt + probe').toBeLessThanOrEqual(2);

        await page.unroute('**/api/v1/sse**');

        // 2. Simulate repeated reconciliation_required -> throttled to <= 1 Inertia reload in 8s
        let inertiaReloads = 0;
        page.on('request', (req) => {
            if (req.headers()['x-inertia']) inertiaReloads += 1;
        });

        await page.route('**/api/v1/sse**', (route) => {
            if (route.request().headers()['x-sse-probe'] === '1') {
                return route.fulfill({ status: 204 });
            }
            return route.fulfill({
                status: 200,
                contentType: 'text/event-stream',
                body: 'retry: 2000\n\nevent: reconciliation_required\ndata: {"action":"reconciliation_required","last_event_id":999}\n\n',
            });
        });

        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(8000);
        expect(inertiaReloads, 'reconciliation_required must be cooldown-throttled').toBeLessThanOrEqual(1);
    });
});
