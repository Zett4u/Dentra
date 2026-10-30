import { test, expect } from '@playwright/test';

test.describe('DENTRA V2 Legacy V1 Exact Visual Mirror Verification', () => {
    test('renders mirrored Legacy V1 application shell and patient registry across desktop, tablet, and mobile viewports', async ({
        page,
    }) => {
        // 1. Authenticate via local development harness as front-desk receptionist
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Navigate to Patient Directory (/app/patients)
        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');

        // Verify primary header toolbar
        await expect(page.getByRole('heading', { name: 'Assigned Patients' })).toBeVisible();

        // ═══════════════════════════════════════════
        // A. DESKTOP VIEWPORT: 1440 × 900
        // ═══════════════════════════════════════════
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(500);

        // Capture Desktop 1440x900 Directory View
        await page.screenshot({
            path: 'docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1440x900.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-ui-mirror-desktop-1440x900.png',
            fullPage: true,
        });

        // ═══════════════════════════════════════════
        // B. DESKTOP VIEWPORT: 1366 × 768
        // ═══════════════════════════════════════════
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.waitForTimeout(500);

        await page.screenshot({
            path: 'docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-desktop-1366x768.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-ui-mirror-desktop-1366x768.png',
            fullPage: true,
        });

        // ═══════════════════════════════════════════
        // C. TABLET VIEWPORT: 768 × 1024
        // ═══════════════════════════════════════════
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.waitForTimeout(500);

        await page.screenshot({
            path: 'docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-tablet-768x1024.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-ui-mirror-tablet-768x1024.png',
            fullPage: true,
        });

        // ═══════════════════════════════════════════
        // D. MOBILE VIEWPORT: 390 × 844
        // ═══════════════════════════════════════════
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);

        await page.screenshot({
            path: 'docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-mobile-390x844.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-ui-mirror-mobile-390x844.png',
            fullPage: true,
        });

        // ═══════════════════════════════════════════
        // E. MODAL EVIDENCE: Registration & Profile Modals
        // ═══════════════════════════════════════════
        await page.setViewportSize({ width: 1440, height: 900 });

        // Open Registration Modal
        await page.getByTestId('add-patient-button').click();
        const regModal = page.getByRole('dialog', { name: /register new patient/i });
        await expect(regModal).toBeVisible();

        const uniqueSuffix = Date.now().toString().slice(-4);
        const testLastName = `Dominguez${uniqueSuffix}`;
        const testEmail = `reina.dominguez.${uniqueSuffix}@synthetic-demo.local`;
        const testPhone = `0917654${uniqueSuffix}`;

        await page.getByLabel(/^First Name/i).fill('Reina');
        await page.getByLabel(/^Middle Name/i).fill('Sofia');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1995-11-14');
        await page.getByLabel(/^Sex \/ Gender at Birth/i).selectOption('female');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(testPhone);
        await page.getByLabel(/^Email Address/i).fill(testEmail);
        await page.getByLabel(/^Intake Source/i).selectOption('walk_in');
        await page.getByLabel(/^Residential Address/i).fill('456 Ayala Avenue, Bel-Air, Makati City');
        await page.getByLabel(/^Emergency Contact Name/i).fill('Carlos Dominguez');
        await page.getByLabel(/^Emergency Contact Phone/i).fill('09181112233');

        // Capture Registration Modal Screenshot
        await page.screenshot({
            path: 'docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-registration-modal.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-ui-mirror-registration-modal.png',
            fullPage: true,
        });

        // Submit form
        await page.getByTestId('submit-patient-registration').click();

        // Wait for success banner
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });

        // Filter by registered patient
        const chartNumber = (await page.getByTestId('registered-chart-number').innerText()).trim();
        expect(chartNumber).toMatch(/^[0-9]{4}-[0-9]{5}$/);
        await page.getByTestId('search-registered-patient-button').click();

        // Confirm patient row is visible
        const row = page.getByRole('row', { name: new RegExp(testLastName, 'i') });
        await expect(row).toBeVisible({ timeout: 10000 });

        // Open Profile Modal
        await row.getByRole('button', { name: 'Open Drawer' }).click();
        const profileModal = page.getByRole('dialog', { name: new RegExp(testLastName, 'i') });
        await expect(profileModal).toBeVisible({ timeout: 10000 });

        // Capture Profile Modal Screenshot
        await page.screenshot({
            path: 'docs/phases/S1-UI-LEGACY-V1-MIRROR/s1-ui-mirror-patient-profile.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-ui-mirror-patient-profile.png',
            fullPage: true,
        });
    });
});
