import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 S1-08 Legacy-First DCC and Reception Queue Workflow Verification', () => {
    test.setTimeout(120000);

    test('receptionist can manage queue and doctor can operate DCC command center', async ({ page }) => {
        // Set standard desktop viewport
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

        // Verify Top KPI Cards (Legacy V1 Parity)
        await expect(page.getByText('Patients Waiting')).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('In Reception')).toBeVisible();
        await expect(page.getByText('With Doctor')).toBeVisible();
        await expect(page.getByText('Done Today')).toBeVisible();
        await expect(page.getByText("Today's Confirmed")).toBeVisible();

        // Verify Appointments Section & Filter Pills (Left Column)
        await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();
        await expect(page.getByRole('button', { name: /^All/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /In Consultation/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /Waiting/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /Walk-in \d+/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /Done/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /Scheduled/i })).toBeVisible();

        // Verify Walk-in Widget (Right Column)
        await expect(page.getByRole('heading', { name: 'Walk-in' })).toBeVisible();
        await expect(page.getByText('Assign to Primary Doctor')).toBeVisible();
        await expect(page.getByRole('button', { name: /\+ Add Walk-in/i })).toBeVisible();

        // Verify Dentist Duty & Availability Card
        await expect(page.getByText('Dentist Duty & Availability')).toBeVisible();

        // Capture Staff Dashboard full-page screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-staff-dashboard.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 2: Switch to Doctor Session (DCC)
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Doctor (PoC)' }).click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });

        // Verify DCC Hero Area: Live Queue Card
        await expect(page.getByText('Live Queue')).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('REAL-TIME')).toBeVisible();
        await expect(page.getByText('NOW SERVING')).toBeVisible();
        await expect(page.getByText('NEXT IN QUEUE')).toBeVisible();

        // Verify Doctor Availability Segmented Toggle (Operational States: Available, Idle, Break Time)
        await expect(page.getByRole('button', { name: 'Available' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Idle' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Break Time' })).toBeVisible();

        // Verify Operations Row: Appointments (Left) & Pending Walk-ins (Right)
        await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Pending Walk-ins' })).toBeVisible();
        await expect(page.getByRole('button', { name: /Add Walk-In/i })).toBeVisible();

        // Capture DCC Command Center full-page screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-dcc-command-center.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 3: Admit Walk-In Patient to Doctor's Queue
        // -------------------------------------------------------------
        await page.getByRole('button', { name: /Add Walk-In/i }).click();
        await expect(page.getByRole('heading', { name: 'Add Walk-In Patient' })).toBeVisible({ timeout: 5000 });
        await expect(page.getByText('Assign Directly to Me')).toBeVisible();

        // Capture Add Walk-in Modal screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-dcc-add-walkin-modal.png'),
        });

        // Select a patient from dropdown and submit to personal queue
        const patientSelect = page.locator('select').first();
        await patientSelect.selectOption({ index: 1 });

        const [addWalkInResponse] = await Promise.all([
            page.waitForResponse(resp => resp.url().includes('/app/queue/tickets') && (resp.status() === 200 || resp.status() === 201)),
            page.getByRole('button', { name: 'Add to Queue' }).click(),
        ]);
        expect([200, 201]).toContain(addWalkInResponse.status());

        // Close Walk-In Success Modal
        const doneButton = page.getByRole('button', { name: 'Done', exact: true });
        await expect(doneButton).toBeVisible({ timeout: 5000 });
        await doneButton.click();
        await expect(doneButton).not.toBeVisible();

        // -------------------------------------------------------------
        // Step 4: Call Next Patient to Operatory & Open Workspace
        // -------------------------------------------------------------
        const callNextBtn = page.getByRole('button', { name: /Call Next/i });
        if (await callNextBtn.isVisible()) {
            await expect(callNextBtn).toBeEnabled({ timeout: 5000 });
            const [callNextResponse] = await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/app/queue/call-next') && resp.status() === 200),
                callNextBtn.click(),
            ]);
            expect(callNextResponse.status()).toBe(200);
        } else {
            // If already in chair or specific ticket in queue, advance using table action
            const callRowBtn = page.locator('tbody tr button', { hasText: 'Call' }).first();
            if (await callRowBtn.isVisible()) {
                await Promise.all([
                    page.waitForResponse(resp => resp.url().includes('/call') && resp.status() === 200),
                    callRowBtn.click(),
                ]);
            }
        }

        // Verify NOW SERVING is active with Workspace action button
        await expect(page.getByRole('button', { name: 'Workspace' })).toBeVisible({ timeout: 5000 });

        // Capture Called Patient screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-dcc-called-patient.png'),
            fullPage: true,
        });

        // Open Consultation Workspace modal
        await page.getByRole('button', { name: 'Workspace' }).click();
        await expect(page.getByRole('heading', { name: 'Consultation Workspace' })).toBeVisible({ timeout: 5000 });
        await expect(page.getByText('Encounter / Visit ID:')).toBeVisible();
        await expect(page.getByText('Dental Chair 1 (Occupied)')).toBeVisible();
        await expect(page.getByText('Clinical Documentation Handoff')).toBeVisible();

        // Capture Workspace Modal screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-dcc-workspace-modal.png'),
        });

        // Close Workspace modal
        await page.getByRole('button', { name: 'Close Workspace' }).click();
        await expect(page.getByRole('heading', { name: 'Consultation Workspace' })).not.toBeVisible();

        // -------------------------------------------------------------
        // Step 5: Interact with Doctor Availability Status Toggle
        // -------------------------------------------------------------
        const [statusResponse] = await Promise.all([
            page.waitForResponse(resp => resp.url().includes('/app/dentists/status')),
            page.getByRole('button', { name: 'Break Time' }).click(),
        ]);
        expect(statusResponse.status()).toBe(200);

        await page.waitForTimeout(1000);

        // Capture status toggle screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-dcc-status-toggle.png'),
        });

        // Switch back to Available
        await page.getByRole('button', { name: 'Available' }).click();
        await page.waitForTimeout(1000);

        // -------------------------------------------------------------
        // Step 6: Mobile Viewport Verification (320px, 360px, 390px, 430px)
        // -------------------------------------------------------------
        const mobileViewports = [
            { width: 320, height: 640, name: '320px' },
            { width: 360, height: 740, name: '360px' },
            { width: 390, height: 844, name: '390px' },
            { width: 430, height: 932, name: '430px' },
        ];

        for (const vp of mobileViewports) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(300);

            // DCC Mobile Check: Verify Appointments heading and pills are accessible
            await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();
            await expect(page.getByRole('button', { name: /^All/i })).toBeVisible();
            await expect(page.getByRole('button', { name: /No Show/i })).toBeAttached();

            if (vp.width === 390) {
                await page.screenshot({
                    path: path.join(ARTIFACT_DIR, 's1-08-mobile-dcc-390.png'),
                    fullPage: true,
                });
            }
        }

        // Test Reception Dashboard on Mobile (390px)
        await page.goto('/app/staff/dashboard');
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);

        await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();
        await expect(page.getByRole('button', { name: /^All/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /In Consultation/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /No Show/i })).toBeAttached();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-08-mobile-staff-390.png'),
            fullPage: true,
        });
    });
});
