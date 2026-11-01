import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 S1-07.3 Appointment Lifecycle Management End-to-End Verification', () => {
    test.setTimeout(120000);

    test('executes complete Appointment Confirmation, Cancellation, and Status Lifecycle workflows', async ({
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

        // Step 2: Register test patient to ensure clean booking target
        const uniqueId = Date.now().toString().slice(-4);
        const testLastName = `Lifecycle${uniqueId}`;
        const patientPhone = `0919888${uniqueId}`;
        const patientEmail = `lifecycle.${uniqueId}@synthetic-test.local`;

        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');
        await expect(page.getByRole('heading', { name: 'Assigned Patients' })).toBeVisible();

        await page.getByTestId('add-patient-button').click();
        const intakeModal = page.getByRole('dialog', { name: /Register New Patient/i });
        await expect(intakeModal).toBeVisible();

        await page.getByLabel(/^First Name/i).fill('Isagani');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1992-04-12');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(patientPhone);
        await page.getByLabel(/^Email Address/i).fill(patientEmail);
        await page.getByLabel(/^Residential Address/i).fill('123 Legaspi Village, Makati City');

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

        // Step 4: Book an Open-Time Appointment (status: confirmed)
        await page.getByTestId('btnNewAppointment').click();
        const editorDrawer = page.getByTestId('appointment-editor-drawer');
        await expect(editorDrawer).toBeVisible();

        await page.getByTestId('schedulingTypeOpenTime').click();

        const patientSearch = page.getByTestId('patient-quick-filter-input');
        await patientSearch.fill(testLastName);
        await page.waitForTimeout(300);

        const patientSelect = page.locator('#staffCreateAppointmentPatientId');
        await patientSelect.selectOption({ index: 1 });

        const targetDate = new Date();
        targetDate.setDate(targetDate.getDate() + 25);
        if (targetDate.getDay() === 0) targetDate.setDate(targetDate.getDate() + 1);
        const targetDateIso = targetDate.toISOString().slice(0, 10);
        await page.locator('#staffCreateAppointmentDate').fill(targetDateIso);

        await page.locator('#staffCreateAppointmentSubmitBtn').click();
        await expect(editorDrawer).not.toBeVisible({ timeout: 10000 });

        // Navigate to the target month if necessary
        const targetMonth = targetDateIso.slice(0, 7);
        await page.goto(`/app/calendar?month=${targetMonth}`);
        await page.waitForURL(`**/app/calendar?month=${targetMonth}*`);

        // Find and click the newly created event chip
        const patientChip = page.getByText(testLastName).first();
        await expect(patientChip).toBeVisible({ timeout: 10000 });
        await patientChip.click();

        // Step 5: Verify Appointment Quick View Drawer
        const quickViewModal = page.getByTestId('appointmentQuickViewModal');
        await expect(quickViewModal).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Appointment Details' })).toBeVisible();
        await expect(page.getByTestId('btnQuickViewCancel')).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-3-quick-view-drawer.png'),
        });

        // Step 6: Test Cancellation Flow with Structured Reason
        await page.getByTestId('btnQuickViewCancel').click();
        const cancelModal = page.getByTestId('cancelAppointmentModal');
        await expect(cancelModal).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Cancel Appointment' })).toBeVisible();

        await page.getByTestId('selectCancellationReason').selectOption('patient_illness');
        await page.getByTestId('inputCancellationNotes').fill('Patient reported severe flu symptoms.');

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-3-cancel-modal.png'),
        });

        await page.getByTestId('btnConfirmCancelModal').click();
        await expect(cancelModal).not.toBeVisible({ timeout: 10000 });

        // Verify status badge updated to Cancelled
        await expect(page.getByTestId('quickViewSuccessAlert')).toBeVisible();
        await expect(page.getByTestId('quickViewStatusBadge')).toHaveText(/Cancelled/i);

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-3-cancelled-appointment.png'),
        });

        // Close Quick View
        await page.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(quickViewModal).not.toBeVisible();

        // Step 7: Responsive Sweep
        // Desktop 1440px
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-3-responsive-1440px.png'),
        });

        // Mobile 390px (iPhone 12/13/14)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's1-07-3-responsive-390px.png'),
        });
    });
});

