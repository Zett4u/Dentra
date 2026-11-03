import { test, expect } from '@playwright/test';

test.describe('Root URL Navigation & Role-Based Entry Routing', () => {
    test('unauthenticated visitor navigating to / is cleanly redirected to /login with branded DENTRA UI', async ({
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

        // 3. Branded DENTRA V2 Heading and Gateway copy must be rendered
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();
        await expect(
            page.getByText('Central Identity & Tenant Context Gateway')
        ).toBeVisible();

        // 4. Verify no PHI/tenant leak in public props
        await expect(page.getByTestId('public-auth-prop-state')).toContainText(
            'null (verified unexposed)'
        );
        await expect(page.getByTestId('public-tenant-prop-state')).toContainText(
            'null (verified unexposed)'
        );

        // 5. Verify no console errors
        expect(consoleErrors).toEqual([]);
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
});

