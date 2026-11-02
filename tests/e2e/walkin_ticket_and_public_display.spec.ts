import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 S1-08.3 Walk-In Ticket Printing & Public Waiting Screen Verification', () => {
    test.setTimeout(90000);

    test('receptionist can admit walk-in, preview thermal ticket, and view public waiting TV screen', async ({ page }) => {
        // Set standard 1080p desktop viewport
        await page.setViewportSize({ width: 1440, height: 900 });

        // -------------------------------------------------------------
        // Step 1: Login as Receptionist via Dev Harness
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // Navigate to Reception Dashboard
        await page.goto('/app/staff/dashboard');
        await page.waitForURL('**/app/staff/dashboard');

        // Verify Header and "Open Public TV Display" button
        await expect(page.getByText('Reception & Queue Operations')).toBeVisible({ timeout: 15000 });
        const tvButton = page.getByRole('button', { name: /Open Public TV Display/i });
        await expect(tvButton).toBeVisible();

        // -------------------------------------------------------------
        // Step 2: Admit Walk-In Patient
        // -------------------------------------------------------------
        const patientSelect = page.locator('select').first();
        await expect(patientSelect).toBeVisible();

        // Select the first real patient option
        const options = await patientSelect.locator('option').all();
        if (options.length > 1 && options[1]) {
            const secondVal = await options[1].getAttribute('value');
            if (secondVal) {
                await patientSelect.selectOption(secondVal);
            }
        }

        // Verify "Assign to Primary Doctor" toggle is present
        await expect(page.getByText('Assign to Primary Doctor')).toBeVisible();

        // Submit Walk-in
        const addWalkInButton = page.getByRole('button', { name: /\+ Add Walk-in/i });
        await expect(addWalkInButton).toBeEnabled();
        await addWalkInButton.click();

        // -------------------------------------------------------------
        // Step 3: Verify Walk-In Success Modal & Thermal Print Layout
        // -------------------------------------------------------------
        await expect(page.getByText('Walk-In Ticket Created')).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('Queue Ticket Number')).toBeVisible();

        // Verify modal action buttons
        await expect(page.getByRole('button', { name: /Print Thermal Ticket/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /📺 TV Screen/i })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible();

        // Verify thermal print element is present in DOM
        const thermalPrint = page.locator('#thermal-ticket-print');
        await expect(thermalPrint).toBeAttached();
        await expect(thermalPrint.getByText('QUEUE TICKET')).toBeAttached();

        // Capture screenshot of Walk-In Success Modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-3-walkin-ticket-success-modal.png'),
            fullPage: false,
        });

        // Close modal
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await expect(page.getByText('Walk-In Ticket Created')).not.toBeVisible();

        // -------------------------------------------------------------
        // Step 4: Navigate to Public Waiting TV Screen
        // -------------------------------------------------------------
        await page.goto('/app/queue/public-display');
        await page.waitForURL('**/app/queue/public-display');

        // Verify TV Display Elements
        await expect(page.getByText(/Live Queue/i)).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('NOW SERVING')).toBeVisible();
        await expect(page.getByText('NEXT IN LINE')).toBeVisible();

        // Verify controls: Audio chime toggle & Fullscreen
        await expect(page.getByTitle(/Audio Chime/i)).toBeVisible();
        await expect(page.getByTitle('Toggle Fullscreen')).toBeVisible();

        // Verify Zero-PHI compliance notice in footer
        await expect(page.getByText(/Strict Patient Privacy & Zero PHI Broadcast/i)).toBeVisible();

        // Capture screenshot of Public Waiting Screen
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-3-public-waiting-tv-screen.png'),
            fullPage: true,
        });
    });
});
