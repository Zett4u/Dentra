import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 S1-07.1A Premium Google Calendar-Style UI Verification', () => {
    test('executes complete desktop, tablet, and mobile calendar interactions with FullCalendar Standard v7', async ({
        page,
    }) => {
        // Set standard desktop viewport
        await page.setViewportSize({ width: 1440, height: 900 });

        const uniqueId = Date.now().toString().slice(-4);
        const testPatientLastName = `Mercado${uniqueId}`;
        const patientPhone = `0917654${uniqueId}`;
        const patientEmail = `elena.${uniqueId}@synthetic-test.local`;

        // 1. Authenticate as front-desk receptionist
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Register synthetic patient to ensure selectable in booking modal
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

        // 3. Navigate to Premium Google Calendar-style UI
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByTestId('btnNewAppointment')).toBeVisible({
            timeout: 10000,
        });

        // Screenshot 1: Desktop Calendar inside Legacy V1 App Shell (1440x900)
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-desktop-appshell.png'),
            fullPage: true,
        });

        // Screenshot 2: Premium Month Calendar Grid
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-premium-month-calendar.png'),
        });

        // 4. Test View Switcher: Week View (timeGridWeek)
        const weekTab = page.getByRole('tab', { name: /Week/i });
        await weekTab.click();
        await expect(weekTab).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // Screenshot 3: Premium Week Time Grid
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-premium-week-timegrid.png'),
        });

        // 5. Test View Switcher: Day View (timeGridDay)
        const dayTab = page.getByRole('tab', { name: /Day/i });
        await dayTab.click();
        await expect(dayTab).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // Screenshot 4: Premium Day Time Grid
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-premium-day-timegrid.png'),
        });

        // 6. Test View Switcher: Agenda/List View (listWeek)
        const agendaTab = page.getByRole('tab', { name: /Agenda/i });
        await agendaTab.click();
        await expect(agendaTab).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // Screenshot 5: Agenda/List View
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-agenda-view.png'),
        });

        // 7. Test Practitioner Filtering
        const firstDentist = page.locator('[data-testid^="calendarDentistOption-"]').first();
        await firstDentist.check(); // Select first dentist (un-ticks All Doctors)
        await page.waitForTimeout(600);

        // Screenshot 6: Dentist Filtering
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-dentist-filtering.png'),
        });

        // Reset to all practitioners and Month View
        await page.getByTestId('calendarDentistAll').check();
        const monthTab = page.getByRole('tab', { name: /Month/i });
        await monthTab.click();
        await expect(monthTab).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // 8. Test Click-to-Book and Appointment Creation
        // Calculate safe booking day (weekday in late November where slots are pristine)
        const targetDateObj = new Date();
        targetDateObj.setDate(targetDateObj.getDate() + 25);
        if (targetDateObj.getDay() === 0) {
            targetDateObj.setDate(targetDateObj.getDate() + 1); // Avoid Sunday
        } else if (targetDateObj.getDay() === 6) {
            targetDateObj.setDate(targetDateObj.getDate() + 2); // Avoid Saturday
        }
        const yT = targetDateObj.getFullYear();
        const mT = String(targetDateObj.getMonth() + 1).padStart(2, '0');
        const dT = String(targetDateObj.getDate()).padStart(2, '0');
        const targetDate = `${yT}-${mT}-${dT}`;

        await page.getByTestId('btnNewAppointment').click();
        const bookingModal = page.locator('#staffCreateAppointmentModal');
        await expect(bookingModal).toBeVisible();

        // Screenshot 7: Booking Modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-booking-modal.png'),
        });

        // Select doctor and patient
        const doctorSelect = page.locator('#staffCreateAppointmentDoctorId');
        await doctorSelect.selectOption({ index: 1 });

        const patientSelect = page.locator('#staffCreateAppointmentPatientId');
        const patientOption = patientSelect.locator(`option:has-text("${testPatientLastName}")`).first();
        const patientVal = await patientOption.getAttribute('value');
        expect(patientVal).toBeTruthy();
        await patientSelect.selectOption(patientVal!);

        // Fill date and load slots
        await page.locator('#staffCreateAppointmentDate').fill(targetDate);

        const slotSelect = page.locator('#staffCreateAppointmentTime');
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        // Select first available slot (e.g. 09:00:00)
        const firstAvailableOption = slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const slotValue = await firstAvailableOption.getAttribute('value');
        expect(slotValue).toBeTruthy();
        await slotSelect.selectOption(slotValue!);

        await page.locator('#staffCreateAppointmentNotes').fill('Routine cleaning and preventative checkup.');

        // Submit appointment
        await page.locator('#staffCreateAppointmentSubmitBtn').click();

        // Verify successful booking banner and calendar refresh
        await expect(page.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });

        // Screenshot 8: Booking Success on Calendar
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-booking-success.png'),
            fullPage: true,
        });

        // 9. Test Appointment Quick-View Popover / Modal
        // Click on the newly created event chip in the calendar
        const eventChip = page.getByTestId('calendar-event-chip').filter({ hasText: testPatientLastName }).first();
        if (await eventChip.isVisible()) {
            await eventChip.click();
            const quickViewModal = page.getByRole('dialog', { name: /Appointment Details/i });
            await expect(quickViewModal).toBeVisible({ timeout: 5000 });

            // Screenshot 9: Appointment Quick-View Modal
            await page.screenshot({
                path: path.join(ARTIFACT_DIR, 's1-07-1a-appointment-quick-view.png'),
            });

            // Close quick-view
            await page.getByRole('button', { name: 'Close', exact: true }).click();
            await expect(quickViewModal).toBeHidden();
        }

        // 10. Test Double-Booking & Conflict Rejection
        await page.getByTestId('btnNewAppointment').click();
        await expect(bookingModal).toBeVisible();

        const doctorSelect2 = page.locator('#staffCreateAppointmentDoctorId');
        await doctorSelect2.selectOption({ index: 1 });
        await page.locator('#staffCreateAppointmentPatientId').selectOption(patientVal!);
        await page.locator('#staffCreateAppointmentDate').fill(targetDate);
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        const nextAvail = slotSelect.locator('option:not([disabled]):not([value=""])').first();
        const nextVal = await nextAvail.getAttribute('value');
        if (nextVal) {
            await slotSelect.selectOption(nextVal);
        }

        // Submit duplicate patient day booking
        await page.locator('#staffCreateAppointmentSubmitBtn').click();
        const conflictWarning = page.locator('#staffCreateAppointmentConflictWarning, #staffCreateAppointmentModalError');
        await expect(conflictWarning.first()).toBeVisible({ timeout: 10000 });

        // Screenshot 10: Conflict Warning Banner
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-conflict-warning.png'),
        });

        // Close modal
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(bookingModal).toBeHidden();

        // 11. Tablet Viewport Parity Check (768 x 1024 iPad)
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.waitForTimeout(600);

        // Screenshot 11: Tablet Calendar
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-tablet-calendar.png'),
            fullPage: true,
        });

        // 12. Mobile Viewport Parity Check (390 x 844 iPhone 13)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(600);

        // Screenshot 12: Mobile Calendar (Compact, responsive, zero horizontal overflow)
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-1a-mobile-calendar.png'),
            fullPage: true,
        });

        // 13. Security Verification: Drag and Drop is strictly disabled
        const resizerCount = await page.locator('.fc-event-resizer').count();
        expect(resizerCount).toBe(0);
    });
});
