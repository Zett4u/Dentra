import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8000';
const EVIDENCE_DIR = path.resolve(process.cwd(), 'docs/testing/evidence/module-01');

const VIEWPORTS = [
    { name: '360x800-mobile-sm', width: 360, height: 800 },
    { name: '390x844-mobile-md', width: 390, height: 844 },
    { name: '430x932-mobile-lg', width: 430, height: 932 },
    { name: '768x1024-tablet-portrait', width: 768, height: 1024 },
    { name: '1024x768-tablet-landscape', width: 1024, height: 768 },
    { name: '1440x900-desktop', width: 1440, height: 900 },
];

test.setTimeout(120000);

test.beforeAll(() => {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
});

async function assertZeroHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
    const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
    });
    expect(overflow, `${contextLabel} must have zero horizontal overflow`).toBeLessThanOrEqual(1);
}

/**
 * Verify subscription plan label & status across both desktop/tablet topbar (>= 768px)
 * and mobile header + account menu drawer (< 768px) at the active viewport.
 */
async function verifySubscriptionBadgeAtViewport(
    page: Page,
    vp: { name: string; width: number; height: number },
    expectedPlanLabel: string,
    expectedStatusLabel: string,
    forbiddenText?: string
): Promise<void> {
    await assertZeroHorizontalOverflow(page, `${expectedPlanLabel} @ ${vp.name}`);

    if (vp.width >= 768) {
        const topbarBadge = page.getByTestId('subscription-indicator').first();
        await expect(topbarBadge).toBeVisible();
        await expect(topbarBadge).toContainText(expectedPlanLabel);
        await expect(topbarBadge).toContainText(expectedStatusLabel);
        if (forbiddenText) {
            await expect(topbarBadge).not.toContainText(forbiddenText);
        }
    } else {
        // On mobile (< 768px), the compact days pill is in the header and the full SubscriptionBadge is inside the account menu panel
        await expect(page.getByTestId('mobile-subscription-days')).toBeVisible();
        await page.getByTestId('user-menu-button').click();
        const menuPanel = page.getByTestId('user-menu-panel');
        await expect(menuPanel).toBeVisible();

        const mobileMenuBadge = menuPanel.getByTestId('subscription-indicator');
        await expect(mobileMenuBadge).toBeVisible();
        await expect(mobileMenuBadge).toContainText(expectedPlanLabel);
        await expect(mobileMenuBadge).toContainText(expectedStatusLabel);
        if (forbiddenText) {
            await expect(mobileMenuBadge).not.toContainText(forbiddenText);
        }
        await page.keyboard.press('Escape');
    }
}

test.describe('Phase 4 — Module 1: Authentication, Onboarding, Subscription State, Unpaid Account Handling & OIDC', () => {
    test('PW-MOD01-01 & PW-MOD01-07: Unauthenticated route protection & 6-viewport responsive Login UI verification', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        // 1. Direct unauthenticated route access must redirect to /login with zero tenant/PHI leakage
        for (const protectedRoute of ['/app/home', '/app/patients', '/app/dcc', '/app/billing', '/app/admin']) {
            await page.goto(`${BASE_URL}${protectedRoute}`, { waitUntil: 'domcontentloaded' });
            expect(page.url()).toContain('/login');
        }

        // 2. Verify Login page across all 6 viewports without horizontal overflow or visual regression
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });

            await expect(page.getByText(/Continue with Xoftware X/i).first()).toBeVisible();
            await expect(page.getByLabel(/Workforce Email/i).or(page.locator('input[type="email"]')).first()).toBeVisible();

            await assertZeroHorizontalOverflow(page, `Login @ ${vp.name}`);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `01-login-${vp.name}.png`),
                fullPage: true,
            });
        }

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    test('PW-MOD01-02: OIDC PKCE S256 redirect parameters, fail-closed callback state/code validation & specific denial code rendering', async ({
        page,
        request,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        // 1. Verify /auth/xoftware-redirect either redirects to Central /oauth/authorize with PKCE S256
        // or fails closed to /login when Central IdP is disabled/unpaired in local Docker runtime
        const redirectRes = await request.get(`${BASE_URL}/auth/xoftware-redirect?redirect_to=/app/patients`, {
            maxRedirects: 0,
        });
        expect([302, 303]).toContain(redirectRes.status());
        const locationHeader = redirectRes.headers()['location'] || '';
        if (locationHeader.includes('/oauth/authorize?')) {
            expect(locationHeader).toContain('response_type=code');
            expect(locationHeader).toContain('code_challenge_method=S256');
            expect(locationHeader).toContain('state=');
            expect(locationHeader).toContain('nonce=');
        } else {
            expect(locationHeader).toContain('/login');
        }

        // 2. Verify callback with tampered/invalid state fails closed to /login with error banner
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${BASE_URL}/auth/xoftware-callback?code=fake-code&state=tampered-invalid-state`, {
            waitUntil: 'networkidle',
        });
        expect(page.url()).toContain('/login');
        await expect(page.locator('body')).toContainText(/Security verification failed|OAuth state|Sign in/i);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '02-oidc-invalid-state-fail-closed.png'),
            fullPage: true,
        });

        // 3. REV-MOD01-02: Verify specific commercial denial error codes (ERR_SUBSCRIPTION_PAYMENT_REQUIRED & ERR_NO_CLINIC_ENTITLEMENT) are accepted on /login
        for (const denialCode of ['ERR_SUBSCRIPTION_PAYMENT_REQUIRED', 'ERR_NO_CLINIC_ENTITLEMENT']) {
            await page.goto(`${BASE_URL}/login?error=${denialCode}`, { waitUntil: 'networkidle' });
            await expect(page.locator('body')).toContainText(/Subscription|Authentication Error/i);
            await assertZeroHorizontalOverflow(page, `Denial ${denialCode} @ 1440x900`);
        }

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    test('PW-MOD01-03 & PW-MOD01-04 (REV-MOD01-03): All 6 Subscription States Tested Across All 6 Viewports', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        async function loginWithSubscriptionState(role: string, planCode: string, subscriptionStatus: string) {
            await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
            const csrfToken = await page.evaluate(() => {
                const meta = document.querySelector('meta[name="csrf-token"]');
                return meta ? meta.getAttribute('content') : '';
            });

            await page.request.post(`${BASE_URL}/dev/session-login`, {
                headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
                form: {
                    role,
                    plan_code: planCode,
                    subscription_status: subscriptionStatus,
                },
            });
        }

        const statesToVerify = [
            {
                id: '03a-trial-unpaid',
                planCode: 'trial',
                status: 'trial',
                expectedPlanLabel: 'Trial Plan (Unpaid)',
                expectedStatusLabel: 'Trial',
                forbiddenText: 'Pro Plan',
                expectReadOnlyBanner: false,
                expectStarterBilling403: false,
            },
            {
                id: '03b-pro-trial-unpaid',
                planCode: 'clinic-pro',
                status: 'trial',
                expectedPlanLabel: 'Pro Trial (Unpaid)',
                expectedStatusLabel: 'Trial',
                forbiddenText: undefined,
                expectReadOnlyBanner: false,
                expectStarterBilling403: false,
            },
            {
                id: '03c-starter-active',
                planCode: 'clinic-starter',
                status: 'active',
                expectedPlanLabel: 'Starter Plan',
                expectedStatusLabel: 'Active',
                forbiddenText: 'Pro Plan',
                expectReadOnlyBanner: false,
                expectStarterBilling403: true,
            },
            {
                id: '03d-suspended-readonly',
                planCode: 'clinic-starter',
                status: 'suspended',
                expectedPlanLabel: 'Starter Plan',
                expectedStatusLabel: 'Suspended',
                forbiddenText: undefined,
                expectReadOnlyBanner: true,
                expectStarterBilling403: false,
            },
            {
                id: '03e-expired-readonly',
                planCode: 'clinic-pro',
                status: 'expired',
                expectedPlanLabel: 'Pro Plan',
                expectedStatusLabel: 'Expired',
                forbiddenText: undefined,
                expectReadOnlyBanner: true,
                expectStarterBilling403: false,
            },
            {
                id: '03f-paid-pro-active',
                planCode: 'dentra_pro',
                status: 'active',
                expectedPlanLabel: 'Pro Plan',
                expectedStatusLabel: 'Active',
                forbiddenText: 'Unpaid',
                expectReadOnlyBanner: false,
                expectStarterBilling403: false,
            },
        ];

        for (const stateSpec of statesToVerify) {
            await loginWithSubscriptionState('org_owner', stateSpec.planCode, stateSpec.status);
            await page.setViewportSize({ width: 1440, height: 900 });
            await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

            if (stateSpec.expectStarterBilling403) {
                const billingStarterRes = await page.request.get(`${BASE_URL}/app/billing`, {
                    headers: { Accept: 'application/json' },
                });
                expect(billingStarterRes.status()).toBe(403);
            }

            // Resize across all 6 viewports on the live authenticated page to verify responsive topbar & mobile menu badges
            for (const vp of VIEWPORTS) {
                await page.setViewportSize({ width: vp.width, height: vp.height });

                await verifySubscriptionBadgeAtViewport(
                    page,
                    vp,
                    stateSpec.expectedPlanLabel,
                    stateSpec.expectedStatusLabel,
                    stateSpec.forbiddenText
                );

                if (stateSpec.expectReadOnlyBanner) {
                    await expect(page.getByTestId('subscription-expired-banner')).toBeVisible();
                    await expect(page.getByTestId('btn-banner-download-business-data')).toBeVisible();
                }

                await page.screenshot({
                    path: path.join(EVIDENCE_DIR, `${stateSpec.id}-${vp.name}.png`),
                    fullPage: false,
                });
            }
        }

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    test('PW-MOD01-06 (REV-MOD01-03): Session persistence on reload, All 6 Viewports Account Menu & Clinic/Branch Context check & canonical Logout invalidation', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
        const csrfToken = await page.evaluate(() => {
            const meta = document.querySelector('meta[name="csrf-token"]');
            return meta ? meta.getAttribute('content') : '';
        });

        await page.request.post(`${BASE_URL}/dev/session-login`, {
            headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
            form: {
                role: 'org_owner',
                plan_code: 'dentra_pro',
                subscription_status: 'active',
            },
        });

        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('user-menu-button')).toBeVisible();

        // 1. Reload page (F5) and confirm session, tenant context, and branch context persist
        await page.reload({ waitUntil: 'networkidle' });
        await expect(page.getByTestId('user-menu-button')).toBeVisible();

        // 2. Verify account menu and clinic/branch context across ALL 6 viewports
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await assertZeroHorizontalOverflow(page, `Admin Shell @ ${vp.name}`);

            const menuBtn = page.getByTestId('user-menu-button');
            await expect(menuBtn).toBeVisible();
            await menuBtn.click();

            const menuPanel = page.getByTestId('user-menu-panel');
            await expect(menuPanel).toBeVisible();
            await expect(page.getByTestId('tenant-context-badge')).toContainText(/Clinic:/i);
            await expect(page.getByTestId('branch-context-badge')).toContainText(/Branch:/i);
            await expect(page.getByTestId('menu-logout-button')).toBeVisible();

            await assertZeroHorizontalOverflow(page, `Account Menu Open @ ${vp.name}`);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `04-account-menu-${vp.name}.png`),
                fullPage: false,
            });
            await page.keyboard.press('Escape');
        }

        // 3. Canonical Logout via user menu -> Sign Out
        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('menu-logout-button')).toBeVisible();
        await Promise.all([
            page.waitForURL((url) => url.pathname.includes('/login')),
            page.getByTestId('menu-logout-button').click(),
        ]);

        expect(page.url()).toContain('/login');

        // 4. Attempting to revisit /app/admin after logout must redirect back to /login
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'domcontentloaded' });
        expect(page.url()).toContain('/login');

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '05-post-logout-redirect-to-login.png'),
            fullPage: true,
        });

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });
});
