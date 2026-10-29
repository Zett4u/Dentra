import { test, expect } from '@playwright/test';

test.describe('DENTRA V2 S1-05 Frontend Foundation & S1-06 Patient Registry Shell', () => {
    test('renders public login gateway without exposing authenticated props, signs in via local harness, and renders Foundation PoC & Patient Registry Shell', async ({
        page,
    }) => {
        // 1. Visit unauthenticated /login page and verify public Inertia props do not leak auth/tenant state
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();
        await expect(page.getByTestId('public-auth-prop-state')).toContainText(
            'null (verified unexposed)'
        );
        await expect(page.getByTestId('public-tenant-prop-state')).toContainText(
            'null (verified unexposed)'
        );

        // 2. Verify zero tokens exist in browser localStorage or sessionStorage
        const storageCounts = await page.evaluate(() => ({
            local: window.localStorage.length,
            session: window.sessionStorage.length,
        }));
        expect(storageCounts.local).toBe(0);
        expect(storageCounts.session).toBe(0);

        // 3. Sign in via local/testing session harness to inspect /app/foundation
        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        await expect(
            page.getByRole('heading', {
                name: 'DENTRA V2 Frontend Foundation & Design System',
            })
        ).toBeVisible();
        await expect(page.getByTestId('tenant-context-badge')).toContainText(
            'Tenant: Dentra Manila Dental Center (Dev)'
        );
        await expect(page.getByTestId('branch-context-badge')).toContainText(
            'Branch: Makati Flagship Branch'
        );
        await expect(page.getByTestId('role-context-badge')).toContainText('Role: staff');

        // Capture real browser screenshot of S1-05 Frontend Foundation PoC
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-05-foundation-poc.png',
            fullPage: true,
        });

        // 4. Navigate via Inertia Link to S1-06 Patient Registry UI Shell (/app/patients-shell)
        await page.getByRole('link', { name: 'Open S1-06 Patient Registry Shell' }).click();
        await page.waitForURL('**/app/patients-shell');

        await expect(page.getByRole('heading', { name: 'Patient Registry' })).toBeVisible();
        await expect(page.getByTestId('synthetic-shell-badge')).toContainText(
            'SYNTHETIC UI SHELL — NON-PERSISTENT'
        );
        await expect(page.getByText('SANTOS-DELA CRUZ, Elena M. [SYNTHETIC]')).toBeVisible();

        // 5. Open Registration Drawer and verify POTENTIAL_DUPLICATE_PATIENT warning presentation
        await page.getByTestId('add-patient-button').click();
        await expect(page.getByTestId('duplicate-warning-banner')).toBeVisible();
        await expect(page.getByTestId('duplicate-warning-banner')).toContainText(
            'POTENTIAL_DUPLICATE_PATIENT'
        );

        // Capture real browser screenshot of S1-06 Patient Registry Shell with Registration Drawer & Duplicate Warning
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-05-patient-registry-shell.png',
            fullPage: true,
        });

        // 6. Re-verify zero tokens in localStorage or sessionStorage after authenticated navigation
        const postAuthStorageCounts = await page.evaluate(() => ({
            local: window.localStorage.length,
            session: window.sessionStorage.length,
        }));
        expect(postAuthStorageCounts.local).toBe(0);
        expect(postAuthStorageCounts.session).toBe(0);
    });
});

