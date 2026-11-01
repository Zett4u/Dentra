import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 S1-07.2 Open-Time Appointments & Walk-In Intake End-to-End Verification', () => {
    test('executes complete Open-Time and Walk-In scheduling workflows with responsive visual verification', async ({
        page,
    }) => {
        // Step 1: Login as Receptionist (PoC)
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // Step 2: Register test patient to ensure pristine booking target
        const uniqueId = Date.now().toString().slice(-4);
        const testLastName = `WalkInTest${uniqueId}`;
        const patientPhone = `0918777${uniqueId}`;
        const patientEmail = `walkin.${uniqueId}@synthetic-test.local`;

        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');
        await expect(page.getByRole('heading', { name: 'Assigned Patients' })).toBeVisible();

        await page.getByTestId('add-patient-button').click();
        const intakeModal = page.getByRole('dialog', { name: /Register New Patient/i });
        await expect(intakeModal).toBeVisible();

        await page.getByLabel(/^First Name/i).fill('Corazon');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1988-06-15');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(patientPhone);
        await page.getByLabel(/^Email Address/i).fill(patientEmail);
        await page.getByLabel(/^Residential Address/i).fill('500 Ayala Avenue, Makati City');

        await page.getByTestId('submit-patient-registration').click();
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });

        // Step 3: Navigate to Calendar
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByTestId('btnNewAppointment')).toBeVisible({
            timeout: 10000,
        });

        // ─────────────────────────────────────────────────────────────
        // SCENARIO A: Schedule Real Open-Time Appointment
        // ─────────────────────────────────────────────────────────────
        await page.getByTestId('btnNewAppointment').click();
        const modal = page.getByTestId('appointment-editor-drawer');
        await expect(modal).toBeVisible();

        // Switch to "Open-Time" mode
        await page.getByTestId('schedulingTypeOpenTime').click();

        // Search and select test patient
        const patientSearch = page.getByTestId('patient-quick-filter-input');
        await patientSearch.fill(testLastName);
        await page.waitForTimeout(300);

        // Select the patient in dropdown
        const patientSelect = page.locator('#staffCreateAppointmentPatientId');
        await patientSelect.selectOption({ index: 1 });

        // Ensure Date is set to a future weekday
        const targetDate = new Date();
        targetDate.setDate(targetDate.getDate() + 20);
        if (targetDate.getDay() === 0) targetDate.setDate(targetDate.getDate() + 1);
        const targetDateIso = targetDate.toISOString().slice(0, 10);
        await page.locator('#staffCreateAppointmentDate').fill(targetDateIso);

        // Verify Open-Time banner is visible explaining queue-based handling
        await expect(page.getByText('Open-Time Visit', { exact: true })).toBeVisible();

        // Capture modal in Open-Time configuration
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-open-time-modal.png'),
        });

        // Submit Open-Time Appointment
        await page.locator('#staffCreateAppointmentSubmitBtn').click();
        await expect(page.locator('#calendarBookingSuccessBanner')).toBeVisible({
            timeout: 15000,
        });

        // Capture success banner
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-open-time-booked-success.png'),
        });

        // ─────────────────────────────────────────────────────────────
        // SCENARIO B: Register Walk-In Physical Arrival
        // ─────────────────────────────────────────────────────────────
        await page.getByTestId('btnNewAppointment').click();
        await expect(modal).toBeVisible();

        // Switch to "Walk-In Intake"
        await page.getByTestId('schedulingTypeWalkIn').click();

        // Verify Walk-In live intake banner
        await expect(page.getByText('Front-Desk Walk-In Intake', { exact: true })).toBeVisible();

        // Select patient
        await page.getByTestId('patient-quick-filter-input').fill(testLastName);
        await page.locator('#staffCreateAppointmentPatientId').selectOption({ index: 1 });

        // Dentist is optional in walk-in — test "Any available / Unassigned"
        await page.locator('#staffCreateAppointmentDoctorId').selectOption({ value: '' });

        // Capture Walk-In Modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-walk-in-modal.png'),
        });

        // Submit Walk-In Arrival
        await page.locator('#staffCreateAppointmentSubmitBtn').click();
        await expect(page.locator('#calendarBookingSuccessBanner')).toBeVisible({
            timeout: 15000,
        });

        // Capture Walk-In Success
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-walk-in-success.png'),
        });

        // ─────────────────────────────────────────────────────────────
        // SCENARIO C: New Walk-In Patient Handoff to Registry
        // ─────────────────────────────────────────────────────────────
        await page.getByTestId('btnNewAppointment').click();
        await expect(modal).toBeVisible();
        await page.getByTestId('schedulingTypeWalkIn').click();

        // Search for nonexistent patient - dropdown filters to 0 patients
        await page.getByTestId('patient-quick-filter-input').fill('NonExistentPatientXYZ99');
        await expect(page.locator('#staffCreateAppointmentPatientId option')).toHaveCount(1); // Only default option

        // Check "+ Register New Patient" link
        const registerLink = page.getByTestId('register-new-patient-link');
        await expect(registerLink).toBeVisible();
        await expect(registerLink).toHaveAttribute('href', '/app/patients?action=register');

        // Capture Registry Handoff link on modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-new-patient-registration-handoff.png'),
        });

        // Close modal
        await page.locator('#staffCreateAppointmentModal button[aria-label="Close"]').click();
        await expect(modal).not.toBeVisible();

        // ─────────────────────────────────────────────────────────────
        // SCENARIO D: Multi-Device Responsive Viewports
        // ─────────────────────────────────────────────────────────────
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');

        // Viewport 1: Mobile Small 320x640
        await page.setViewportSize({ width: 320, height: 640 });
        await page.waitForTimeout(500);
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-mobile-320px.png'),
        });

        // Viewport 2: Mobile Medium (iPhone 12/13/14) 390x844
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-mobile-390px.png'),
        });

        // Viewport 3: Tablet Portrait 768x1024
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.waitForTimeout(500);
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-tablet-768px.png'),
        });

        // Viewport 4: Desktop 1440x900
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(500);
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-2-desktop-1440px.png'),
        });
    });
});
