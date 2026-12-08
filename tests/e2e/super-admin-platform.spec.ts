import { test, expect } from '@playwright/test';
import * as path from 'path';
import * as fs from 'fs';

test.describe('Super Admin Platform Control Center E2E & Visual Verification', () => {
    test.setTimeout(120000);

    const shotDir = process.env.PLAYWRIGHT_SCREENSHOT_DIR || path.resolve(process.cwd(), 'storage', 'app', 'screenshots');

    test.beforeAll(() => {
        if (!fs.existsSync(shotDir)) {
            fs.mkdirSync(shotDir, { recursive: true });
        }
    });

    test('Super Admin navigates all platform control modules with zero-PHI and responsive layout', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];

        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text());
            }
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1440, height: 900 });
        page.setDefaultTimeout(20000);

        // 1. Authenticate via dev platform operator session
        await page.goto('/login');
        const superAdminBtn = page.getByTestId('dev-login-superadmin');
        await expect(superAdminBtn).toBeVisible();
        await superAdminBtn.click();

        // 2. Platform Overview
        await page.waitForURL('**/app/platform');
        await expect(page.getByRole('heading', { level: 1, name: 'DENTRA Platform Control Center' })).toBeVisible();

        // Zero-PHI assertion: Check that clinical patient records/charts are not present in body
        const overviewText = await page.locator('body').innerText();
        expect(overviewText).not.toContain('Clinical Notes');
        expect(overviewText).not.toContain('Prescriptions');

        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-overview.png'), fullPage: true });

        // 3. Platform Monitoring & Subsystems
        await page.goto('/app/platform/monitoring');
        await expect(page.getByRole('heading', { level: 1, name: 'DENTRA Platform Monitoring' })).toBeVisible();
        await expect(page.getByText(/MySQL read\/write connection healthy/i)).toBeVisible();
        await expect(page.getByText(/cache store.*operational/i)).toBeVisible();

        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-monitoring.png'), fullPage: true });

        // 4. Platform Accounts Management (5 Tiers)
        await page.goto('/app/platform/accounts');
        await expect(page.getByRole('heading', { level: 1, name: 'Account Management — Enterprise Five-Role Authority' })).toBeVisible();
        await expect(page.getByRole('button', { name: /Super Admins/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /Clinic Admins/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /Doctors/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /Receptionists/ })).toBeVisible();
        await expect(page.getByRole('button', { name: /Patients/ })).toBeVisible();

        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-accounts.png'), fullPage: true });

        // 5. Clinics & Multi-Branch Directory
        await page.goto('/app/platform/clinics');
        await expect(page.getByRole('heading', { level: 1, name: /Clinics & Branches/ })).toBeVisible();
        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-clinics.png'), fullPage: true });

        // 5b. Clinic Details Drilldown (click first available clinic rather than assuming ID 1)
        const firstClinicLink = page.locator('[data-testid^="btn-view-clinic-"]').first();
        await expect(firstClinicLink).toBeVisible();
        await firstClinicLink.click();
        await expect(page.getByRole('heading', { level: 1, name: /Clinic Profile/ })).toBeVisible();
        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-clinic-detail.png'), fullPage: true });

        // 6. Platform Support & Helpdesk
        await page.goto('/app/platform/support');
        await expect(page.getByRole('banner').getByRole('heading', { name: 'Support & Messages' })).toBeVisible();
        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-support.png'), fullPage: true });

        // 7. Audit & Security Governance (Redirects to Monitoring tab=audit)
        await page.goto('/app/platform/audit');
        await expect(page).toHaveURL(/.*\/app\/platform\/monitoring\?tab=audit/);
        await expect(page.getByRole('heading', { level: 1, name: 'DENTRA Platform Monitoring' })).toBeVisible();

        // 7b. HTTP Telemetry View
        await page.goto('/app/platform/monitoring?tab=http');
        await expect(page.getByRole('heading', { level: 1, name: 'DENTRA Platform Monitoring' })).toBeVisible();
        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-telemetry.png'), fullPage: true });

        // 8. Platform Settings & Trust Console
        await page.goto('/app/platform/settings?tab=connection');
        await expect(page.getByRole('heading', { level: 1, name: 'Platform Settings & Governance' })).toBeVisible();
        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-settings.png'), fullPage: true });

        // 9. Mobile Responsiveness (Viewport: 375x812)
        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto('/app/platform');
        // At 375px the page title collapses into the banner brand link instead of an h1.
        await expect(page.getByRole('banner').getByRole('link', { name: /DENTRA Platform Control Center/ })).toBeVisible();

        await page.screenshot({ path: path.join(shotDir, 'p1-superadmin-mobile.png'), fullPage: true });
    });
});
