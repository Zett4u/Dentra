import { test, expect } from '@playwright/test';

test.describe('DENTRA V2 S1-06.3 Patient Demographic Editing & Duplicate Protection', () => {
    test('executes complete demographic editing, duplicate warning, authorized override, and mobile workflows', async ({
        page,
    }) => {
        const uniqueId = Date.now().toString().slice(-4);
        const testLastName = `Bautista${uniqueId}`;
        const initialPhone = `0917123${uniqueId}`;
        const updatedPhone = `0918987${uniqueId}`;
        const initialEmail = `mateo.${uniqueId}@synthetic-test.local`;
        const updatedAddress = 'Penthouse Suite, Enterprise Center, Ayala Ave, Makati';

        // 1. Authenticate via local development harness as front-desk receptionist
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Navigate to Patient Directory
        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');
        await expect(page.getByRole('heading', { name: 'Assigned Patients' })).toBeVisible();

        // 3. Register a synthetic patient
        await page.getByTestId('add-patient-button').click();
        const intakeModal = page.getByRole('dialog', { name: /Register New Patient/i });
        await expect(intakeModal).toBeVisible();

        await page.getByLabel(/^First Name/i).fill('Mateo');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1994-08-20');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(initialPhone);
        await page.getByLabel(/^Email Address/i).fill(initialEmail);
        await page.getByLabel(/^Residential Address/i).fill('Unit 12B Legaspi Village, Makati');

        await page.getByTestId('submit-patient-registration').click();

        // Verify registration success banner
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });

        const chartNumber = (await page.getByTestId('registered-chart-number').innerText()).trim();
        expect(chartNumber).toMatch(/^[0-9]{4}-[0-9]{5}$/);

        // Filter and locate registered patient in live directory
        await page.getByTestId('search-registered-patient-button').click();
        const patientRow = page.getByRole('row', { name: new RegExp(testLastName, 'i') });
        await expect(patientRow).toBeVisible({ timeout: 10000 });

        // 4. Open Patient Profile
        await patientRow.getByRole('button', { name: 'Open Drawer' }).click();
        const profileModal = page.getByRole('dialog', { name: new RegExp(testLastName, 'i') });
        await expect(profileModal).toBeVisible({ timeout: 10000 });

        // 5. Open Edit Demographics Modal
        const editDemographicsBtn = page.getByTestId('edit-patient-button');
        await expect(editDemographicsBtn).toBeVisible();
        await editDemographicsBtn.click();

        const editModal = page.getByRole('dialog', { name: /Edit Patient Profile/i });
        await expect(editModal).toBeVisible({ timeout: 10000 });

        // Capture Screenshot 1: Patient Edit Modal
        await page.screenshot({
            path: 'docs/phases/S1-06-3-PATIENT-EDITING-AND-DUPLICATES/s1-06-3-patient-edit-modal.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-3-patient-edit-modal.png',
            fullPage: true,
        });

        // 6. Update Phone and Address in Edit Modal
        const editPhoneInput = page.getByTestId('edit-phone');
        const editAddressInput = page.getByTestId('edit-address');

        await editPhoneInput.fill(updatedPhone);
        await editAddressInput.fill(updatedAddress);

        // Submit edit
        await page.getByTestId('submit-edit-patient').click();

        // Verify Success Banner in Profile Modal
        await expect(page.getByTestId('patient-edit-success-banner')).toBeVisible({
            timeout: 10000,
        });
        await expect(page.getByTestId('profile-decrypted-phone')).toContainText(
            new RegExp(updatedPhone.slice(-4), 'i')
        );

        // Capture Screenshot 2: Successful Demographic Update
        await page.screenshot({
            path: 'docs/phases/S1-06-3-PATIENT-EDITING-AND-DUPLICATES/s1-06-3-edit-success.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-3-edit-success.png',
            fullPage: true,
        });

        // Capture Screenshot 3: Updated Patient Profile
        await page.screenshot({
            path: 'docs/phases/S1-06-3-PATIENT-EDITING-AND-DUPLICATES/s1-06-3-updated-profile.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-3-updated-profile.png',
            fullPage: true,
        });

        // Close Profile Modal
        await profileModal.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(profileModal).not.toBeVisible();

        // 7. Verify Search Using Updated Phone Number
        const searchInput = page.getByRole('searchbox');
        await searchInput.fill(updatedPhone);
        await page.waitForTimeout(600); // debounce

        await expect(page.getByRole('row', { name: new RegExp(testLastName, 'i') })).toBeVisible({
            timeout: 10000,
        });

        // 8. Test Duplicate Warning Presentation
        await page.getByTestId('add-patient-button').click();
        const duplicateModal = page.getByRole('dialog', { name: /Register New Patient/i });
        await expect(duplicateModal).toBeVisible();

        // Attempt registration using the same phone number (soft duplicate)
        await page.getByLabel(/^First Name/i).fill('Sibling');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('2002-11-10');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(updatedPhone);

        await page.getByTestId('submit-patient-registration').click();

        // Verify Duplicate Warning Banner appears
        const duplicateWarningBanner = page.getByTestId('duplicate-warning-banner');
        await expect(duplicateWarningBanner).toBeVisible({ timeout: 10000 });
        await expect(duplicateWarningBanner).toContainText('POTENTIAL_DUPLICATE_PATIENT');

        // Capture Screenshot 4: Duplicate Warning Banner
        await page.screenshot({
            path: 'docs/phases/S1-06-3-PATIENT-EDITING-AND-DUPLICATES/s1-06-3-duplicate-warning.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-3-duplicate-warning.png',
            fullPage: true,
        });

        // 9. Execute Authorized Duplicate Override
        const overrideCheckbox = page.getByTestId('override-duplicate-checkbox');
        await overrideCheckbox.check();

        const overrideReasonInput = page.getByTestId('duplicate-override-reason');
        await expect(overrideReasonInput).toBeVisible();
        await overrideReasonInput.fill('Pediatric sibling sharing parent mobile number verified by front desk.');

        await page.getByTestId('submit-patient-registration').click();

        // Verify registration completes with allocated chart number
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });

        // 10. Mobile Usability Verification (390 × 844)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);

        // Open drawer on mobile
        const mobileRow = page.getByRole('row', { name: /Sibling/i });
        await mobileRow.getByRole('button', { name: 'Open Drawer' }).click();

        const mobileProfile = page.getByRole('dialog', { name: /Sibling/i });
        await expect(mobileProfile).toBeVisible({ timeout: 10000 });

        await page.getByTestId('edit-patient-button').click();
        const mobileEditModal = page.getByRole('dialog', { name: /Edit Patient Profile/i });
        await expect(mobileEditModal).toBeVisible({ timeout: 10000 });

        // Capture Screenshot 5: Mobile Editing Interface
        await page.screenshot({
            path: 'docs/phases/S1-06-3-PATIENT-EDITING-AND-DUPLICATES/s1-06-3-mobile-editing.png',
            fullPage: true,
        });
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-3-mobile-editing.png',
            fullPage: true,
        });

        await mobileEditModal.getByRole('button', { name: 'Cancel' }).click();
        await expect(mobileEditModal).not.toBeVisible();
    });
});
