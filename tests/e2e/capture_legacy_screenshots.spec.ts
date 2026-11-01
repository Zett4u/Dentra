import { test } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('Capture Legacy V1 Staff Dashboard and Doctor Command Center Screenshots', () => {
    test.setTimeout(60000);

    test('capture legacy V1 staff dashboard and DCC', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        // 1. Staff Dashboard
        console.log('Navigating to Legacy Staff Dashboard...');
        await page.goto('http://127.0.0.1:8095/mock-login-staff', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(3000);

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 'legacy-v1-staff-dashboard.png'),
            fullPage: true,
        });
        console.log('Saved legacy-v1-staff-dashboard.png');

        // Check if there are modals or buttons to interact with on staff dashboard
        const addWalkInBtn = page.locator('button:has-text("Add Walk-In"), a:has-text("Add Walk-In"), button[data-bs-target*="Walkin"], button[data-bs-target*="walkin"]').first();
        if (await addWalkInBtn.isVisible()) {
            await addWalkInBtn.click();
            await page.waitForTimeout(1000);
            await page.screenshot({
                path: path.join(ARTIFACT_DIR, 'legacy-v1-staff-add-walkin-modal.png'),
            });
            console.log('Saved legacy-v1-staff-add-walkin-modal.png');
            // Close modal by pressing Escape
            await page.keyboard.press('Escape');
            await page.waitForTimeout(500);
        }

        // 2. Doctor Command Center (DCC)
        console.log('Navigating to Legacy Doctor Command Center...');
        await page.goto('http://127.0.0.1:8095/mock-login-doctor', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(3000);

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 'legacy-v1-dcc-command-center.png'),
            fullPage: true,
        });
        console.log('Saved legacy-v1-dcc-command-center.png');

        // Check doctor status toggle or active workspace in DCC
        const statusDropdown = page.locator('#doctorStatusDropdown, .dcc-status-dropdown, select[name="status"]').first();
        if (await statusDropdown.isVisible()) {
            await statusDropdown.click();
            await page.waitForTimeout(500);
            await page.screenshot({
                path: path.join(ARTIFACT_DIR, 'legacy-v1-dcc-status-dropdown.png'),
            });
            console.log('Saved legacy-v1-dcc-status-dropdown.png');
        }
    });
});
