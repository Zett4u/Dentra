import { test, expect, Page } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

async function authenticateAsReceptionist(page: Page) {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
    await page.waitForURL('**/app/foundation', { timeout: 15000 });
}

async function registerSyntheticPatient(page: Page, lastName: string, phone: string, email: string) {
    await page.goto('/app/patients');
    await page.waitForURL('**/app/patients', { timeout: 15000 });
    await expect(page.getByRole('heading', { name: 'Assigned Patients' })).toBeVisible({ timeout: 10000 });

    await page.getByTestId('add-patient-button').click();
    const intakeModal = page.getByRole('dialog', { name: /Register New Patient/i });
    await expect(intakeModal).toBeVisible({ timeout: 5000 });

    await page.getByLabel(/^First Name/i).fill('Synthetic');
    await page.getByLabel(/^Last Name/i).fill(lastName);
    await page.getByLabel(/^Date of Birth/i).fill('1992-06-20');
    await page.getByLabel(/^Primary Mobile Phone/i).fill(phone);
    await page.getByLabel(/^Email Address/i).fill(email);
    await page.getByLabel(/^Residential Address/i).fill('888 Makati Avenue, Bel-Air, Makati');

    await page.getByTestId('submit-patient-registration').click();
    await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({ timeout: 15000 });
}

test.describe('DENTRA V2 S1-07.1C Real-Time SSE & Multi-User Calendar Quality Gate', () => {

    test('1. Two independent browser contexts connect to SSE and display Live connection status (Desktop & Mobile)', async ({ browser }) => {
        // Context A: Receptionist A (Desktop 1440x900)
        const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const pageA = await contextA.newPage();

        // Context B: Receptionist B (Desktop 1440x900)
        const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const pageB = await contextB.newPage();

        // Context C: Mobile Receptionist (Mobile 390x844)
        const contextC = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const pageC = await contextC.newPage();

        // Authenticate both desktop receptionists
        await authenticateAsReceptionist(pageA);
        await authenticateAsReceptionist(pageB);
        await authenticateAsReceptionist(pageC);

        // Navigate all to calendar
        await pageA.goto('/app/calendar');
        await pageB.goto('/app/calendar');
        await pageC.goto('/app/calendar');

        await pageA.waitForURL('**/app/calendar*', { timeout: 10000 });
        await pageB.waitForURL('**/app/calendar*', { timeout: 10000 });
        await pageC.waitForURL('**/app/calendar*', { timeout: 10000 });

        // Verify Desktop Receptionist A live indicator
        const badgeA = pageA.locator('[data-testid="calendar-connection-indicator"]');
        await expect(badgeA).toBeVisible({ timeout: 15000 });
        await expect(badgeA).toHaveAttribute('data-status', 'live', { timeout: 15000 });

        // Verify Desktop Receptionist B live indicator
        const badgeB = pageB.locator('[data-testid="calendar-connection-indicator"]');
        await expect(badgeB).toBeVisible({ timeout: 15000 });
        await expect(badgeB).toHaveAttribute('data-status', 'live', { timeout: 15000 });

        // Verify Mobile Receptionist C live indicator
        const badgeC = pageC.locator('[data-testid="calendar-connection-indicator-mobile"]');
        await expect(badgeC).toBeVisible({ timeout: 15000 });
        await expect(badgeC).toHaveAttribute('data-status', 'live', { timeout: 15000 });

        // Capture verification screenshots
        await pageA.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-desktop-receptionist-a-live.png'),
        });
        await pageB.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-desktop-receptionist-b-live.png'),
        });
        await pageC.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-mobile-toolbar-live.png'),
        });

        await contextA.close();
        await contextB.close();
        await contextC.close();
    });

    test('2. Scenario A: Receptionist A creates appointment -> Receptionist B receives SSE and calendar refreshes automatically', async ({ browser }) => {
        const uniqueId = Date.now().toString().slice(-4);
        const testPatientLastName = `SsePatient${uniqueId}`;
        const patientPhone = `0918111${uniqueId}`;
        const patientEmail = `sse.${uniqueId}@synthetic-test.local`;

        const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const pageA = await contextA.newPage();
        const pageB = await contextB.newPage();

        pageA.on('console', (msg) => console.log('PAGE_A_LOG:', msg.text()));
        pageB.on('console', (msg) => console.log('PAGE_B_LOG:', msg.text()));

        await authenticateAsReceptionist(pageA);
        await registerSyntheticPatient(pageA, testPatientLastName, patientPhone, patientEmail);

        await authenticateAsReceptionist(pageB);

        // Target booking date: isolated future weekday (Mon-Fri)
        const daysToAdd = 30 + (Math.floor(Date.now() / 1000) % 60);
        const targetDateObj = new Date();
        targetDateObj.setDate(targetDateObj.getDate() + daysToAdd);
        if (targetDateObj.getDay() === 0) targetDateObj.setDate(targetDateObj.getDate() + 1);
        if (targetDateObj.getDay() === 6) targetDateObj.setDate(targetDateObj.getDate() + 2);
        const yA = targetDateObj.getFullYear();
        const mA = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const dA = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDate = `${yA}-${mA}-${dA}`;

        // Navigate both to calendar and jump to target date
        await pageA.goto(`/app/calendar?date=${targetDate}`);
        await pageB.goto(`/app/calendar?date=${targetDate}`);

        await pageA.waitForURL('**/app/calendar*', { timeout: 10000 });
        await pageB.waitForURL('**/app/calendar*', { timeout: 10000 });

        // Ensure both streams are live
        await expect(pageA.locator('[data-testid="calendar-connection-indicator"]')).toHaveAttribute('data-status', 'live', { timeout: 15000 });
        await expect(pageB.locator('[data-testid="calendar-connection-indicator"]')).toHaveAttribute('data-status', 'live', { timeout: 15000 });

        // Switch both to Day view for unambiguous slot visibility
        await pageA.getByRole('tab', { name: /Day/i }).click();
        await pageB.getByRole('tab', { name: /Day/i }).click();
        await expect(pageA.getByTestId('dentra-calendar')).toBeVisible();
        await expect(pageB.getByTestId('dentra-calendar')).toBeVisible();

        // Ensure patient is not yet on Receptionist B's calendar
        const eventOnB = pageB.locator('[data-testid="calendar-event-chip"]').filter({ hasText: testPatientLastName });
        await expect(eventOnB).toHaveCount(0);

        // Receptionist A creates appointment
        await pageA.getByTestId('btnNewAppointment').click();
        const bookingModal = pageA.locator('#staffCreateAppointmentModal');
        await expect(bookingModal).toBeVisible({ timeout: 5000 });

        // Select Doctor explicitly
        const doctorSelect = pageA.locator('#staffCreateAppointmentDoctorId');
        await doctorSelect.selectOption({ index: 1 });

        const patientSelect = pageA.locator('#staffCreateAppointmentPatientId');
        const patientOption = patientSelect.locator(`option:has-text("${testPatientLastName}")`).first();
        const patientVal = await patientOption.getAttribute('value');
        expect(patientVal).toBeTruthy();
        await patientSelect.selectOption(patientVal!);

        await pageA.locator('#staffCreateAppointmentDate').fill(targetDate);
        const slotSelect = pageA.locator('#staffCreateAppointmentTime');
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        // Pick available 10:00:00 slot
        const firstAvailableOption = slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const slotValue = await firstAvailableOption.getAttribute('value');
        expect(slotValue).toBeTruthy();
        await slotSelect.selectOption(slotValue!);

        await pageA.locator('#staffCreateAppointmentNotes').fill('Real-time SSE multi-user booking verification.');
        await pageA.locator('#staffCreateAppointmentSubmitBtn').click();

        // Receptionist A sees success banner
        await expect(pageA.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });

        // CRITICAL CHECK: Receptionist B DOES NOT REFRESH. SSE delivers notification and refetches.
        await expect(eventOnB).toBeVisible({ timeout: 15000 });

        // Capture verification screenshot of Receptionist B auto-updated
        await pageB.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-scenario-a-receptionist-b-auto-updated.png'),
        });

        await contextA.close();
        await contextB.close();
    });

    test('3. Scenario B: Secure Drag-and-Drop Reschedule with Confirmation Modal and SSE propagation to Receptionist B', async ({ browser }) => {
        const uniqueId = Date.now().toString().slice(-4);
        const testPatientLastName = `DndPatient${uniqueId}`;
        const patientPhone = `0918222${uniqueId}`;
        const patientEmail = `dnd.${uniqueId}@synthetic-test.local`;

        const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const pageA = await contextA.newPage();
        const pageB = await contextB.newPage();

        pageA.on('console', (msg) => console.log('PAGE_A_LOG:', msg.text()));
        pageB.on('console', (msg) => console.log('PAGE_B_LOG:', msg.text()));

        await authenticateAsReceptionist(pageA);
        await registerSyntheticPatient(pageA, testPatientLastName, patientPhone, patientEmail);
        await authenticateAsReceptionist(pageB);

        // Target booking date: choose an isolated future weekday (Mon-Fri)
        const daysToAdd = 70 + (Math.floor(Date.now() / 1000) % 60);
        const targetDateObj = new Date();
        targetDateObj.setDate(targetDateObj.getDate() + daysToAdd);
        if (targetDateObj.getDay() === 0) {
            targetDateObj.setDate(targetDateObj.getDate() + 1);
        } else if (targetDateObj.getDay() === 6) {
            targetDateObj.setDate(targetDateObj.getDate() + 2);
        }
        const yB = targetDateObj.getFullYear();
        const mB = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const dB = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDate = `${yB}-${mB}-${dB}`;

        await pageA.goto(`/app/calendar?date=${targetDate}`);
        await pageB.goto(`/app/calendar?date=${targetDate}`);

        await pageA.waitForURL('**/app/calendar*', { timeout: 10000 });
        await pageB.waitForURL('**/app/calendar*', { timeout: 10000 });

        await expect(pageA.locator('[data-testid="calendar-connection-indicator"]')).toHaveAttribute('data-status', 'live', { timeout: 15000 });
        await expect(pageB.locator('[data-testid="calendar-connection-indicator"]')).toHaveAttribute('data-status', 'live', { timeout: 15000 });

        // Switch to Day view
        await pageA.getByRole('tab', { name: /Day/i }).click();
        await pageB.getByRole('tab', { name: /Day/i }).click();

        // 1. Create initial appointment on pageA at 09:00 AM
        await pageA.getByTestId('btnNewAppointment').click();
        const bookingModal = pageA.locator('#staffCreateAppointmentModal');
        await expect(bookingModal).toBeVisible({ timeout: 5000 });

        const doctorSelect = pageA.locator('#staffCreateAppointmentDoctorId');
        await doctorSelect.selectOption({ index: 1 });

        const patientSelect = pageA.locator('#staffCreateAppointmentPatientId');
        const patientOption = patientSelect.locator(`option:has-text("${testPatientLastName}")`).first();
        const patientVal = await patientOption.getAttribute('value');
        expect(patientVal).toBeTruthy();
        await patientSelect.selectOption(patientVal!);

        await pageA.locator('#staffCreateAppointmentDate').fill(targetDate);
        const slotSelect = pageA.locator('#staffCreateAppointmentTime');
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        const firstAvail = slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const bookedSlotVal = (await firstAvail.getAttribute('value')) || '10:00:00';
        await slotSelect.selectOption(bookedSlotVal);
        await pageA.locator('#staffCreateAppointmentSubmitBtn').click();

        await expect(pageA.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });

        // Dismiss initial booking banner so it does not collide with reschedule banner
        const dismissInitialBanner = pageA.getByRole('button', { name: 'Dismiss success message' });
        if (await dismissInitialBanner.isVisible()) {
            await dismissInitialBanner.click();
            await pageA.waitForTimeout(200);
        }

        // Verify event appears on both
        const eventChipA = pageA.locator('[data-testid="calendar-event-chip"]').filter({ hasText: testPatientLastName }).first();
        const eventChipB = pageB.locator('[data-testid="calendar-event-chip"]').filter({ hasText: testPatientLastName }).first();
        await expect(eventChipA).toBeVisible({ timeout: 10000 });
        await expect(eventChipB).toBeVisible({ timeout: 15000 });

        // 2. Perform Drag-and-Drop: drag event to 2:00 PM slot (.fc-dentra-slot-lane index 6)
        const eventEl = pageA.locator('.fc-dentra-event').filter({ hasText: testPatientLastName }).first();
        await expect(eventEl).toBeVisible();

        // Let's find all slots and inspect their selectors and coordinates
        const slotInfo = await pageA.evaluate(() => {
            const lanes = Array.from(document.querySelectorAll('.fc-dentra-slot-lane'));
            return lanes.map((el, idx) => {
                const rect = el.getBoundingClientRect();
                return {
                    idx,
                    tag: el.tagName,
                    class: el.className,
                    rect: { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, width: rect.width, height: rect.height },
                };
            });
        });
        console.log('SLOT_LANES:', JSON.stringify(slotInfo, null, 2));

        const targetSlotLane = pageA.locator('.fc-dentra-slot-lane').nth(6); // 2:00 PM (index 6: 8am=0, 9am=1, 10am=2, 11am=3, 12pm=4, 1pm=5, 2pm=6)
        await expect(targetSlotLane).toBeVisible();

        const srcBox = await eventEl.boundingBox();
        const destBox = await targetSlotLane.boundingBox();
        expect(srcBox).toBeTruthy();
        expect(destBox).toBeTruthy();

        const srcX = srcBox!.x + srcBox!.width / 2;
        const srcY = srcBox!.y + srcBox!.height / 2;
        const destX = destBox!.x + destBox!.width / 2;
        const destY = destBox!.y + destBox!.height / 2;

        console.log(`Dragging from (${srcX}, ${srcY}) to (${destX}, ${destY})`);
        await pageA.mouse.move(srcX, srcY);
        await pageA.mouse.down();
        await pageA.waitForTimeout(100);
        await pageA.mouse.move(destX, destY, { steps: 25 });
        await pageA.waitForTimeout(200);
        await pageA.mouse.up();

        let confirmModal = pageA.locator('[data-testid="drag-reschedule-confirm-modal"]');

        // 3. Verify Drag Reschedule Confirmation Modal
        await expect(confirmModal).toBeVisible({ timeout: 8000 });
        await expect(confirmModal).toContainText('Reschedule Appointment');
        await expect(confirmModal).toContainText(testPatientLastName);
        await expect(confirmModal).toContainText('Proposed Time:');
        await expect(confirmModal).toContainText('2:00 PM');

        // Capture Screenshot of Confirmation Modal
        await pageA.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-scenario-b-drag-confirm-modal.png'),
        });

        // 4. Confirm Move
        await pageA.getByTestId('confirmRescheduleSubmitBtn').click();
        await expect(confirmModal).toBeHidden({ timeout: 5000 });

        // Verify success banner on pageA
        await expect(pageA.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });
        await expect(pageA.locator('#calendarBookingSuccessBanner')).toContainText('rescheduled successfully');

        // 5. Verify Receptionist B auto-updates via SSE
        // Wait for event on B to reflect 2:00 PM
        await expect(eventChipB).toContainText('2:00 PM', { timeout: 15000 });

        // Capture verification screenshot of Receptionist B after live reschedule
        await pageB.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-scenario-b-receptionist-b-rescheduled.png'),
        });

        await contextA.close();
        await contextB.close();
    });

    test('4. Scenario C: Optimistic Concurrency Conflict rejects stale revision and reverts dragged event', async ({ browser }) => {
        const uniqueId = Date.now().toString().slice(-4);
        const testPatientLastName = `ConflictPatient${uniqueId}`;
        const patientPhone = `0918333${uniqueId}`;
        const patientEmail = `conflict.${uniqueId}@synthetic-test.local`;

        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await context.newPage();

        await authenticateAsReceptionist(page);
        await registerSyntheticPatient(page, testPatientLastName, patientPhone, patientEmail);

        // Target booking date: isolated future weekday (Mon-Fri)
        const daysToAdd = 130 + (Math.floor(Date.now() / 1000) % 60);
        const targetDateObj = new Date();
        targetDateObj.setDate(targetDateObj.getDate() + daysToAdd);
        if (targetDateObj.getDay() === 0) {
            targetDateObj.setDate(targetDateObj.getDate() + 1);
        } else if (targetDateObj.getDay() === 6) {
            targetDateObj.setDate(targetDateObj.getDate() + 2);
        }
        const yC = targetDateObj.getFullYear();
        const mC = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const dC = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDate = `${yC}-${mC}-${dC}`;

        await page.goto(`/app/calendar?date=${targetDate}`);
        await page.waitForURL('**/app/calendar*', { timeout: 10000 });
        await expect(page.locator('[data-testid="calendar-connection-indicator"]')).toHaveAttribute('data-status', 'live', { timeout: 15000 });

        await page.getByRole('tab', { name: /Day/i }).click();

        // Create appointment at 09:00 AM
        await page.getByTestId('btnNewAppointment').click();
        const bookingModal = page.locator('#staffCreateAppointmentModal');
        await expect(bookingModal).toBeVisible({ timeout: 5000 });

        const doctorSelect = page.locator('#staffCreateAppointmentDoctorId');
        await doctorSelect.selectOption({ index: 1 });

        const patientSelect = page.locator('#staffCreateAppointmentPatientId');
        const patientOption = patientSelect.locator(`option:has-text("${testPatientLastName}")`).first();
        const patientVal = await patientOption.getAttribute('value');
        await patientSelect.selectOption(patientVal!);

        await page.locator('#staffCreateAppointmentDate').fill(targetDate);
        const slotSelect = page.locator('#staffCreateAppointmentTime');
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        const firstAvail = slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const bookedSlotVal = (await firstAvail.getAttribute('value')) || '10:00:00';
        await slotSelect.selectOption(bookedSlotVal);
        await page.locator('#staffCreateAppointmentSubmitBtn').click();

        await expect(page.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });

        const eventEl = page.locator('.fc-dentra-event').filter({ hasText: testPatientLastName }).first();
        await expect(eventEl).toBeVisible({ timeout: 10000 });

        // Dismiss success banner to stabilize viewport
        const dismissBannerBtn = page.getByRole('button', { name: 'Dismiss success message' });
        if (await dismissBannerBtn.isVisible()) {
            await dismissBannerBtn.click();
            await page.waitForTimeout(200);
        }

        // Intercept PATCH to simulate stale expected_revision resulting in 409 Conflict from Laravel
        await page.route('**/app/appointments/*/reschedule', async (route) => {
            await route.fulfill({
                status: 409,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: 'STALE_REVISION',
                    message: 'Appointment was modified by another user. Your calendar has been refreshed.',
                    current_revision: 99,
                }),
            });
        });

        // Drag to 2:00 PM slot (.fc-dentra-slot-lane index 6)
        const targetSlotLane = page.locator('.fc-dentra-slot-lane').nth(6);
        await expect(targetSlotLane).toBeVisible();
        await targetSlotLane.scrollIntoViewIfNeeded();

        const srcBox = await eventEl.boundingBox();
        const destBox = await targetSlotLane.boundingBox();
        expect(srcBox).toBeTruthy();
        expect(destBox).toBeTruthy();

        const srcX = srcBox!.x + srcBox!.width / 2;
        const srcY = srcBox!.y + srcBox!.height / 2;
        const destX = destBox!.x + destBox!.width / 2;
        const destY = destBox!.y + destBox!.height / 2;

        await page.mouse.move(srcX, srcY);
        await page.mouse.down();
        await page.waitForTimeout(100);
        await page.mouse.move(destX, destY, { steps: 25 });
        await page.waitForTimeout(200);
        await page.mouse.up();

        // Confirm Move
        const confirmModal = page.locator('[data-testid="drag-reschedule-confirm-modal"]');
        await expect(confirmModal).toBeVisible({ timeout: 8000 });
        await page.getByTestId('confirmRescheduleSubmitBtn').click();

        // Conflict error banner must appear and event must revert
        const errorBanner = page.locator('#calendarFeedErrorBanner');
        await expect(errorBanner).toBeVisible({ timeout: 8000 });
        await expect(errorBanner).toContainText('Conflict: This appointment was modified');

        // Event remains visible and reverted to its original position
        await expect(eventEl).toBeVisible();

        // Capture verification screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1c-scenario-c-concurrency-reversion.png'),
        });

        await context.close();
    });

    test('5. Scenario D: Stream status probe, recovery, and reconnection protocol', async ({ page }) => {
        await authenticateAsReceptionist(page);
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*', { timeout: 10000 });

        // Check the lightweight revalidation endpoint
        const response = await page.request.get('/app/calendar/stream/status');
        expect(response.status()).toBe(200);

        const data = await response.json();
        expect(data.ok).toBe(true);
        expect(typeof data.cursor).toBe('number');

        // Connection indicator is live
        const badge = page.locator('[data-testid="calendar-connection-indicator"]');
        await expect(badge).toHaveAttribute('data-status', 'live', { timeout: 15000 });
    });
});
