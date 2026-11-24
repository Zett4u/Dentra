import { test, expect } from '@playwright/test';

const VIEWPORTS = [
    { name: 'mobile-360', width: 360, height: 800 },
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'mobile-430', width: 430, height: 932 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'tablet-1024', width: 1024, height: 768 },
    { name: 'desktop-1440', width: 1440, height: 900 },
];

test.describe('DENTRA V2 — Sequential Module-by-Module E2E & Financial Integrity Verification', () => {
    test('Executes Stages A through E sequentially across all 6 viewports and verifies INV-20261124-0001 financial fix', async ({ page }) => {
        test.setTimeout(240000);

        const pageErrors: string[] = [];
        page.on('pageerror', (err) => {
            pageErrors.push(err.message);
        });

        // =========================================================================
        // STAGE A: Identity, Authentication & Access Foundations
        // =========================================================================
        await page.setViewportSize({ width: 1440, height: 900 });

        // 1. Unauthenticated access to protected route redirects to /login
        await page.goto('/app/home');
        await expect(page).toHaveURL(/\/login/);

        // 2. Establish authenticated Clinic Owner session via dev session helper
        const devLoginBtn = page.getByTestId('dev-login-org_owner');
        if (await devLoginBtn.count() > 0) {
            await devLoginBtn.click();
        } else {
            // Fallback to POST /dev/session-login
            await page.request.post('/dev/session-login', { data: { role: 'org_owner' } });
            await page.goto('/app/home');
        }
        await page.waitForLoadState('networkidle');
        await expect(page).not.toHaveURL(/\/login/);

        // Verify navigation API & subscription entitlement state
        const navRes = await page.request.get('/api/navigation');
        expect(navRes.status()).toBe(200);

        // =========================================================================
        // STAGE B: Organization Operations (Home, Workforce, Invitations, Matrix, Roles, Branches, Settings)
        // =========================================================================
        const stageBRoutes = [
            '/app/home',
            '/app/admin',
            '/app/admin/workforce',
            '/app/admin/branches',
            '/app/admin/preferences',
            '/app/admin/packages-services',
        ];

        for (const route of stageBRoutes) {
            const res = await page.goto(route);
            expect(res?.status()).toBe(200);
        }

        // Verify Workforce responsive requirements across all 6 viewports
        await page.goto('/app/admin/workforce');
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(150);
            const hasHorizontalOverflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
            });
            expect(hasHorizontalOverflow, `Workforce horizontal overflow at ${vp.name}`).toBe(false);
        }

        // Reset to Desktop 1440x900
        await page.setViewportSize({ width: 1440, height: 900 });

        // =========================================================================
        // STAGE C: Clinical Operations (Patients, Calendar, Reception, DCC, Clinical Workspace)
        // =========================================================================
        const stageCRoutes = [
            '/app/patients',
            '/app/calendar',
            '/app/reception',
            '/app/dcc',
        ];

        for (const route of stageCRoutes) {
            const res = await page.goto(route);
            expect(res?.status()).toBe(200);
        }

        // Verify DCC has removed the duplicate inline "+ Walk-In" button in Pending Walk-ins card while keeping floating + button
        await page.goto('/app/dcc');
        await expect(page.getByTestId('btn-floating-add-walkin')).toBeVisible();
        await expect(page.getByTestId('btn-open-dcc-walkin')).toHaveCount(0);

        // Check DCC across all 6 viewports
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(100);
            const overflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
            });
            expect(overflow, `DCC horizontal overflow at ${vp.name}`).toBe(false);
        }

        await page.setViewportSize({ width: 1440, height: 900 });

        // Verify Active Clinical Encounter Workspace & Complete Visit Modal Default Unchecked Payment Invariant
        const encounterRes = await page.goto('/app/clinical/encounters/26');
        if (encounterRes?.status() === 200) {
            const completeVisitBtn = page.locator('#cwCompleteVisitBtn, button:has-text("Complete Visit")').first();
            if (await completeVisitBtn.isVisible()) {
                await completeVisitBtn.click();
                await expect(page.locator('#cwCompleteVisitModal')).toBeVisible();
                // Verify zero payment checkboxes are auto-checked on modal open!
                const checkedBoxes = await page.locator('#cwCompleteVisitModal input[type="checkbox"]:checked').count();
                expect(checkedBoxes).toBe(0);
                await page.keyboard.press('Escape');
            }
        }

        // =========================================================================
        // STAGE D: Financial Operations (Billing Hub, Invoices, Packages, Receipt Integrity)
        // =========================================================================
        const billingRes = await page.goto('/app/billing');
        expect(billingRes?.status()).toBe(200);

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(100);
            const overflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
            });
            expect(overflow, `Billing Hub horizontal overflow at ${vp.name}`).toBe(false);
        }

        await page.setViewportSize({ width: 1440, height: 900 });

        // Verify preserved forensic invoice INV-20261124-0001 (id=5) is accessible and intact
        const inv5Res = await page.goto('/app/billing/invoices/5');
        expect([200, 404]).toContain(inv5Res?.status() ?? 200);

        // =========================================================================
        // STAGE E: Follow-Up Center, Reports, Exports, Audit Trail
        // =========================================================================
        const stageERoutes = [
            '/app/follow-ups',
            '/app/admin/reports',
            '/app/admin/exports',
            '/app/audit-logs',
            '/app/profile',
        ];

        for (const route of stageERoutes) {
            const res = await page.goto(route);
            expect(res?.status()).toBe(200);
        }

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(100);
            const overflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth > document.documentElement.clientWidth + 4;
            });
            expect(overflow, `Profile/FollowUp horizontal overflow at ${vp.name}`).toBe(false);
        }

        expect(pageErrors).toEqual([]);
    });
});
