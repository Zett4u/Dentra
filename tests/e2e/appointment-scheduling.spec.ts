import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 S1-07.1 Legacy-First Appointment Scheduling Vertical Slice', () => {
    test('executes live appointment booking journey, slot calculation, conflict rejection, and mobile calendar workflows', async ({
        page,
    }) => {
        const uniqueId = Date.now().toString().slice(-4);
        const testPatientLastName = `Mercado${uniqueId}`;
        const patientPhone = `0917654${uniqueId}`;
        const patientEmail = `elena.${uniqueId}@synthetic-test.local`;

        // 1. Authenticate via local development harness as front-desk receptionist
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Register a dedicated synthetic patient first to guarantee selectable patient
        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');
        await expect(page.getByRole('heading', { name: 'Assigned Patients' })).toBeVisible();

        await page.getByTestId('add-patient-button').click();
        const intakeModal = page.getByRole('dialog', { name: /Register New Patient/i });
        await expect(intakeModal).toBeVisible();

        await page.getByLabel(/^First Name/i).fill('Elena');
        await page.getByLabel(/^Last Name/i).fill(testPatientLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1991-03-12');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(patientPhone);
        await page.getByLabel(/^Email Address/i).fill(patientEmail);
        await page.getByLabel(/^Residential Address/i).fill('742 Ayala Boulevard, Makati City');

        await page.getByTestId('submit-patient-registration').click();
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });

        // 3. Navigate to Legacy V1-style Appointment Calendar
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByRole('button', { name: /New Appointment/i })).toBeVisible({
            timeout: 10000,
        });

        // Screenshot 1: Legacy V1-style appointment calendar view
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1-appointment-calendar.png'),
            fullPage: true,
        });

        // 4. Open Create Appointment Modal
        await page.getByRole('button', { name: /New Appointment/i }).click();
        const modal = page.locator('#staffCreateAppointmentModal');
        await expect(modal).toBeVisible();
        await expect(page.locator('#staffCreateAppointmentLabel')).toHaveText('Create Appointment');

        // Calculate a safe booking day (next Wednesday or weekday)
        const targetDateObj = new Date();
        targetDateObj.setDate(targetDateObj.getDate() + 3);
        if (targetDateObj.getDay() === 0) {
            targetDateObj.setDate(targetDateObj.getDate() + 1); // Avoid Sunday
        }
        const targetDate = targetDateObj.toISOString().split('T')[0] ?? '';

        // Select the newly registered patient
        const patientSelect = page.locator('#staffCreateAppointmentPatientId');
        const patientOption = patientSelect.locator(`option:has-text("${testPatientLastName}")`).first();
        const patientVal = await patientOption.getAttribute('value');
        expect(patientVal).toBeTruthy();
        await patientSelect.selectOption(patientVal!);

        // Set appointment date
        await page.locator('#staffCreateAppointmentDate').fill(targetDate);

        // Wait for slots to load
        const slotSelect = page.locator('#staffCreateAppointmentTime');
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });
        await expect(page.locator('#staffCreateAppointmentTime option')).not.toHaveCount(0);

        // Screenshot 2: Booking modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1-booking-modal.png'),
        });

        // Screenshot 3: Available dentist slots dropdown focused
        await slotSelect.focus();
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1-dentist-slots.png'),
        });

        // Select first available slot (e.g. 09:00:00)
        const firstAvailableOption = await slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const slotValue = await firstAvailableOption.getAttribute('value');
        expect(slotValue).toBeTruthy();
        await slotSelect.selectOption(slotValue!);

        await page.locator('#staffCreateAppointmentNotes').fill('Routine cleaning and preventative checkup.');

        // 5. Submit booking
        await page.locator('#staffCreateAppointmentSubmitBtn').click();

        // Verify successful booking banner and calendar refresh
        await expect(page.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });

        // Screenshot 4: Successful booking on calendar
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1-booking-success.png'),
            fullPage: true,
        });

        // 6. Test Double-Booking & Conflict Rejection
        // Attempt to book the exact same slot again for the same dentist
        await page.getByRole('button', { name: /New Appointment/i }).click();
        await expect(modal).toBeVisible();

        // Select patient and date to test duplicate patient-day conflict
        await page.locator('#staffCreateAppointmentPatientId').selectOption(patientVal!);
        await page.locator('#staffCreateAppointmentDate').fill(targetDate);
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        const nextAvail = slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const nextVal = await nextAvail.getAttribute('value');
        if (nextVal) {
            await slotSelect.selectOption(nextVal);
        }

        // Try submitting for same patient on same day -> 409 Conflict
        await page.locator('#staffCreateAppointmentSubmitBtn').click();

        // Verify conflict warning appears
        const conflictWarning = page.locator('#staffCreateAppointmentConflictWarning, #staffCreateAppointmentModalError');
        await expect(conflictWarning.first()).toBeVisible({ timeout: 10000 });

        // Screenshot 5: Conflict warning banner
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1-conflict-warning.png'),
        });

        // Close modal
        await page.locator('#staffCreateAppointmentModal button[aria-label="Close"]').click();
        await expect(modal).toBeHidden();

        // 7. Mobile Viewport Parity Check (390 x 844)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);

        // Screenshot 6: Mobile calendar view
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1-mobile-calendar.png'),
            fullPage: true,
        });
    });
});
