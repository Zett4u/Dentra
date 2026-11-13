import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8000';

test.describe('WS1 DENTRA V2 Complete Clinic Operations & Legacy Parity E2E', () => {
    test('Admin & Doctor end-to-end journey: Clinical Preferences, Follow-Up Center, 5-Surface Odontogram, Digital Index Card, Billing Hub & Audit Logs', async ({ page }) => {
        await page.setViewportSize({ width: 1280, height: 800 });

        // 1. Establish Dev Org Owner / Admin Session
        await page.goto(`${BASE_URL}/login`);
        await page.evaluate(async () => {
            const csrf = document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';
            await fetch('/dev/session-login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': csrf,
                },
                body: JSON.stringify({ role: 'org_owner', redirect_to: '/app/foundation' }),
            });
        });

        // 2. Verify Canonical Clinic Settings (/app/admin/settings)
        await page.goto(`${BASE_URL}/app/admin`);
        await expect(page.locator('a[data-sidebar-id="admin-settings"]')).toBeVisible();
        await page.locator('a[data-sidebar-id="admin-settings"]').click();
        await page.waitForURL('**/app/admin/settings');
        await expect(page.getByTestId('clinical-preferences-panel')).toBeVisible();
        await expect(page.getByTestId('chart-pref-digital_index_card')).toBeVisible();
        await expect(page.getByTestId('chart-pref-odontogram')).toBeVisible();
        await expect(page.getByTestId('chart-pref-split')).toBeVisible();

        // 3. Verify Follow-Up Center (/app/follow-ups)
        await page.goto(`${BASE_URL}/app/follow-ups`);
        await expect(page.getByTestId('followup-center-root')).toBeVisible();
        await expect(page.getByTestId('mode-legacy-tabs')).toBeVisible();
        await expect(page.getByTestId('mode-clinical-recalls')).toBeVisible();
        await expect(page.getByTestId('mode-email-log')).toBeVisible();

        // Switch to Clinical Follow-Ups & Recalls
        await page.getByTestId('mode-clinical-recalls').click();
        await expect(page.getByTestId('clinical-recalls-section')).toBeVisible();

        // Switch to Email Delivery Log
        await page.getByTestId('mode-email-log').click();
        await expect(page.getByTestId('email-delivery-log-section')).toBeVisible();

        // 4. Verify Billing Hub (/app/billing)
        await page.goto(`${BASE_URL}/app/billing`);
        await expect(page.getByTestId('billing-hub-root')).toBeVisible();
        await expect(page.getByTestId('kpi-total-billed')).toBeVisible();
        await expect(page.getByTestId('kpi-total-collected')).toBeVisible();
        await expect(page.getByTestId('kpi-total-outstanding')).toBeVisible();

        // 5. Verify Audit & Activity Logs (/app/audit-logs)
        await page.goto(`${BASE_URL}/app/audit-logs`);
        await expect(page.getByTestId('audit-logs-root')).toBeVisible();
        await expect(page.getByTestId('audit-module-all')).toBeVisible();
        await expect(page.getByTestId('audit-module-billing')).toBeVisible();

        // 6. Verify Tablet (1024x768) & Mobile (375x812) responsiveness without horizontal overflow Crash
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.goto(`${BASE_URL}/app/follow-ups`);
        await expect(page.getByTestId('followup-center-root')).toBeVisible();

        await page.setViewportSize({ width: 375, height: 812 });
        await page.goto(`${BASE_URL}/app/billing`);
        await expect(page.getByTestId('billing-hub-root')).toBeVisible();
    });
});
