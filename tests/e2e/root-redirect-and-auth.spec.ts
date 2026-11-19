import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('Root URL Navigation & Real SSO Login Gateway', () => {
    test('unauthenticated visitor navigating to / is cleanly redirected to /login with professional DENTRA SSO UI', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text());
            }
        });

        // 1. Navigate to root /
        const response = await page.goto('/');
        expect(response?.status()).toBe(200);

        // 2. URL must have redirected to /login
        await page.waitForURL('**/login');
        expect(page.url()).toContain('/login');

        // 3. Branded DENTRA V2 Heading and Platform description must be rendered
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();
        await expect(
            page.getByText('Enterprise Dental Operations, Clinical Records & Queue Management')
        ).toBeVisible();

        // 4. Primary SSO Action Button must be visible and accessible
        const ssoButton = page.getByRole('button', { name: 'Sign in with Xoftware X' });
        await expect(ssoButton).toBeVisible();

        // 5. Sovereign Clinic Isolation & Security Reassurance must be visible
        await expect(
            page.getByText('Single Sign-On protected by PKCE S256 & Ed25519')
        ).toBeVisible();
        await expect(
            page.getByText('Sovereign Clinic Isolation:')
        ).toBeVisible();

        // 6. Verify zero PHI/tenant leak in public props
        await expect(page.getByTestId('public-auth-prop-state')).toContainText(
            'null (verified unexposed)'
        );
        await expect(page.getByTestId('public-tenant-prop-state')).toContainText(
            'null (verified unexposed)'
        );

        // 7. Capture screenshot of new professional login gateway
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 'dentra-v2-professional-login-gateway.png'),
            fullPage: true,
        });

        // 8. Verify no console errors
        expect(consoleErrors).toEqual([]);
    });

    test('error state displays user-friendly alert banner', async ({ page }) => {
        await page.goto('/login?error=UNAUTHORIZED_TENANT');

        await expect(page.getByText('Clinic Access Denied')).toBeVisible();
        await expect(
            page.getByText('Your Xoftware X account does not hold an active membership in an authorized clinic organization.')
        ).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 'dentra-v2-login-access-denied-state.png'),
            fullPage: true,
        });
    });

    test('authenticated staff visiting / is redirected to staff dashboard', async ({
        page,
    }) => {
        // Sign in as staff via local harness
        await page.goto('/login');
        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // Visiting / while authenticated as staff redirects to /app/staff/dashboard
        await page.goto('/');
        await page.waitForURL('**/app/staff/dashboard');
        expect(page.url()).toContain('/app/staff/dashboard');
    });

    test('authenticated doctor visiting / is redirected to doctor command center', async ({
        page,
    }) => {
        // Sign in as doctor via local harness
        await page.goto('/login');
        await page.getByRole('button', { name: 'Sign In as Doctor (PoC)' }).click();
        await page.waitForURL('**/app/dcc');

        // Visiting / while authenticated as doctor redirects to /app/dcc
        await page.goto('/');
        await page.waitForURL('**/app/dcc');
        expect(page.url()).toContain('/app/dcc');
    });

    test('logout invalidates session and redirects to login with notice banner', async ({
        page,
    }) => {
        // Sign in as staff
        await page.goto('/login');
        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // Verify GET /logout never terminates session (CSRF defense)
        await page.goto('/logout');
        await page.waitForURL('**/app/staff/dashboard');

        // Trigger real POST /logout via authenticated shell user menu
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login**');

        await expect(page.getByText('Successfully Signed Out')).toBeVisible();
        await expect(page.getByText('Your clinic session has been securely invalidated and terminated.')).toBeVisible();
    });
});
