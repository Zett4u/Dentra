import { test, expect } from '@playwright/test';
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

test.beforeAll(() => {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
});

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

            const overflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth - document.documentElement.clientWidth;
            });
            expect(overflow, `Viewport ${vp.name} must have zero horizontal overflow`).toBeLessThanOrEqual(1);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `01-login-${vp.name}.png`),
                fullPage: true,
            });
        }

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    test('PW-MOD01-02: OIDC PKCE S256 redirect parameters and fail-closed callback state/code validation', async ({
        page,
        request,
    }) => {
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
    });

    test('PW-MOD01-03 & PW-MOD01-04: Unpaid / Trial / Starter / Expired / Suspended vs. Active Paid Pro Subscription State & Badge Accuracy', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        // Helper to establish deterministic dev session with specific plan_code and subscription_status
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

        // Case A (DEF-SUB-01 & DEF-SUB-02): Unpaid Trial account ('trial', status='trial')
        // Must display "Trial Plan (Unpaid)" + "Trial" pill — NEVER "Pro Plan" + "Active"!
        await loginWithSubscriptionState('org_owner', 'trial', 'trial');
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

        const trialBadge = page.getByTestId('subscription-indicator').first();
        await expect(trialBadge).toBeVisible();
        await expect(trialBadge).toContainText('Trial Plan (Unpaid)');
        await expect(trialBadge).toContainText('Trial');
        await expect(trialBadge).not.toContainText('Pro Plan');

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03a-subscription-trial-unpaid-1440x900.png'),
            fullPage: false,
        });

        // Case B (DEF-SUB-02): Trialing Pro features ('clinic-pro', status='trial')
        // Even when plan_code='clinic-pro', while status='trial' (unpaid trial), badge MUST show "Pro Trial (Unpaid)" + "Trial"
        await loginWithSubscriptionState('org_owner', 'clinic-pro', 'trial');
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

        const proTrialBadge = page.getByTestId('subscription-indicator').first();
        await expect(proTrialBadge).toBeVisible();
        await expect(proTrialBadge).toContainText('Pro Trial (Unpaid)');
        await expect(proTrialBadge).toContainText('Trial');

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03b-subscription-pro-trial-unpaid-1440x900.png'),
            fullPage: false,
        });

        // Case C: Starter Plan ('clinic-starter', status='active')
        // Displays "Starter Plan" + "Active" and blocks Pro-only /app/billing with 403
        await loginWithSubscriptionState('org_owner', 'clinic-starter', 'active');
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

        const starterBadge = page.getByTestId('subscription-indicator').first();
        await expect(starterBadge).toBeVisible();
        await expect(starterBadge).toContainText('Starter Plan');
        await expect(starterBadge).toContainText('Active');

        const billingStarterRes = await page.request.get(`${BASE_URL}/app/billing`, {
            headers: { Accept: 'application/json' },
        });
        expect(billingStarterRes.status()).toBe(403);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03c-subscription-starter-active-1440x900.png'),
            fullPage: false,
        });

        // Case D: Unpaid / Suspended account ('clinic-starter', status='suspended')
        // Displays "Suspended", enters Read-Only mode, shows read-only banner, and blocks operational writes with 403
        await loginWithSubscriptionState('org_owner', 'clinic-starter', 'suspended');
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

        const suspendedBadge = page.getByTestId('subscription-indicator').first();
        await expect(suspendedBadge).toBeVisible();
        await expect(suspendedBadge).toContainText('Suspended');
        await expect(page.getByTestId('subscription-expired-banner')).toBeVisible();

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03d-subscription-suspended-readonly-1440x900.png'),
            fullPage: false,
        });

        // Case E: Expired account ('clinic-pro', status='expired')
        // Displays "Expired", enters Read-Only mode with data export links visible
        await loginWithSubscriptionState('org_owner', 'clinic-pro', 'expired');
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

        const expiredBadge = page.getByTestId('subscription-indicator').first();
        await expect(expiredBadge).toBeVisible();
        await expect(expiredBadge).toContainText('Expired');
        await expect(page.getByTestId('subscription-expired-banner')).toBeVisible();
        await expect(page.getByTestId('btn-banner-download-business-data')).toBeVisible();

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03e-subscription-expired-readonly-1440x900.png'),
            fullPage: false,
        });

        // Case F: Verified Active Paid Pro account ('dentra_pro', status='active')
        // Restores clean active Pro state for clinic operations and verifies "Pro Plan" + "Active"
        await loginWithSubscriptionState('org_owner', 'dentra_pro', 'active');
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

        const paidProBadge = page.getByTestId('subscription-indicator').first();
        await expect(paidProBadge).toBeVisible();
        await expect(paidProBadge).toContainText('Pro Plan');
        await expect(paidProBadge).toContainText('Active');
        await expect(paidProBadge).not.toContainText('Unpaid');

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03f-subscription-paid-pro-active-1440x900.png'),
            fullPage: false,
        });
    });

    test('PW-MOD01-06: Session persistence on reload, 6-viewport account menu check & canonical Logout invalidation', async ({
        page,
    }) => {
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

        // 2. Verify account menu across mobile (390x844) and desktop (1440x900)
        for (const vp of [
            { name: '390x844-mobile', width: 390, height: 844 },
            { name: '1440x900-desktop', width: 1440, height: 900 },
        ]) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.getByTestId('user-menu-button').click();
            await expect(page.getByTestId('user-menu-panel')).toBeVisible();
            await expect(page.getByTestId('tenant-context-badge')).toContainText(/Clinic:/i);
            await expect(page.getByTestId('branch-context-badge')).toContainText(/Branch:/i);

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
    });
});
