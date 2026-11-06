import { test, expect } from '@playwright/test';

test.describe('DENTRA V2 S1-06.2 Live Patient Directory & Read-Only Profile Workflow', () => {
    test('authorized receptionist registers a patient, searches the live database directory, and opens read-only profile with decrypted contact info', async ({
        page,
    }) => {
        // 1. Authenticate via local development session helper as front-desk receptionist
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Navigate to Patient Directory (/app/patients)
        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');

        await expect(page.getByRole('heading', { name: 'Patient Registry' })).toBeVisible();
        await expect(page.getByTestId('synthetic-shell-badge')).toContainText(
            'REAL PERSISTENCE ACTIVE — S1-06.2'
        );

        // 3. Register a New Patient to verify the full end-to-end integration
        await page.getByTestId('add-patient-button').click();
        await expect(
            page.getByRole('dialog', { name: /register new patient \(s1-06\.2\)/i })
        ).toBeVisible();

        const uniqueSuffix = Date.now().toString().slice(-4);
        const testLastName = `Navarro${uniqueSuffix}`;
        const testEmail = `carmela.navarro.${uniqueSuffix}@synthetic-demo.local`;
        const testPhone = `0917333${uniqueSuffix}`;

        await page.getByLabel(/^First Name/i).fill('Carmela');
        await page.getByLabel(/^Middle Name/i).fill('Santos');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1994-08-25');
        await page.getByLabel(/^Sex \/ Gender at Birth/i).selectOption('female');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(testPhone);
        await page.getByLabel(/^Email Address/i).fill(testEmail);
        await page.getByLabel(/^Intake Source/i).selectOption('walk_in');
        await page.getByLabel(/^Residential Address/i).fill('742 Evergreen Terrace, Salcedo Village, Makati');
        await page.getByLabel(/^Emergency Contact Name/i).fill('Luis Navarro');
        await page.getByLabel(/^Emergency Contact Phone/i).fill('09187776655');

        // Verify Clinical Governance Policy Badge is locked for front-desk reception
        await expect(page.getByText('Clinical Governance Policy Locked')).toBeVisible();

        // Submit Registration Form
        await page.getByTestId('submit-patient-registration').click();

        // 4. Verify Success Banner and Capture Chart Number
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });
        await expect(page.getByTestId('registered-chart-number')).toBeVisible();
        const chartNumber = (await page.getByTestId('registered-chart-number').innerText()).trim();
        expect(chartNumber).toMatch(/^\d{4}-\d{5}$/);

        // 5. Use the "Search this patient" button to immediately filter by chart number
        await page.getByTestId('search-registered-patient-button').click();

        // 6. Confirm Patient Appears in the Live Directory Table
        const row = page.getByRole('row', { name: new RegExp(testLastName, 'i') });
        await expect(row).toBeVisible({ timeout: 10000 });
        await expect(row).toContainText(chartNumber);

        // Verify Contact Masking in List View
        const expectedMaskEnd = testPhone.slice(-2);
        await expect(row).toContainText(`**${expectedMaskEnd}`);

        // Capture Directory View Evidence Screenshot
        await page.screenshot({
            path: '/home/zendrick/projects/Clinic/docs/phases/S1-06-2-PATIENT-DIRECTORY/s1-06-2-patient-directory.png',
            fullPage: true,
        });

        // Also copy screenshot to Antigravity brain artifact directory
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-2-patient-directory.png',
            fullPage: true,
        });

        // 7. Open the Read-Only Profile Drawer
        await row.getByRole('button', { name: 'Open Drawer' }).click();

        const drawer = page.getByRole('dialog', { name: new RegExp(testLastName, 'i') });
        await expect(drawer).toBeVisible({ timeout: 10000 });

        // 8. Verify Decrypted Contact Details and Demographics in Profile Drawer
        await expect(page.getByTestId('profile-decrypted-phone')).toBeVisible();
        await expect(page.getByTestId('profile-decrypted-phone')).toContainText(testPhone.slice(-7));
        await expect(page.getByTestId('profile-decrypted-email')).toContainText(testEmail);
        await expect(drawer).toContainText('742 Evergreen Terrace, Salcedo Village, Makati');
        await expect(drawer).toContainText('Luis Navarro · +639187776655');
        await expect(drawer).toContainText('Makati Flagship Branch');

        // 8b. Verify Profile Tabs connect to Appointments, Clinical Chart (Index Card & Odontogram), and Billing
        await drawer.getByRole('button', { name: 'Appointments (S1-08)' }).click();
        await expect(page.getByTestId('profile-appointments-tab')).toBeVisible();

        await drawer.getByRole('button', { name: 'Clinical Chart (S1-07)' }).click();
        await expect(page.getByTestId('profile-clinical-tab')).toBeVisible();

        await drawer.getByRole('button', { name: 'Billing & Ledger' }).click();
        await expect(page.getByTestId('profile-billing-tab')).toBeVisible();

        await drawer.getByRole('button', { name: 'Demographics', exact: true }).click();

        // Capture Profile Drawer Evidence Screenshot
        await page.screenshot({
            path: '/home/zendrick/projects/Clinic/docs/phases/S1-06-2-PATIENT-DIRECTORY/s1-06-2-patient-profile.png',
            fullPage: true,
        });

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-2-patient-profile.png',
            fullPage: true,
        });

        // 9. Verify Privacy/Security Invariant: zero token storage in localStorage and sessionStorage
        const storageCounts = await page.evaluate(() => ({
            local: window.localStorage.length,
            session: window.sessionStorage.length,
        }));
        expect(storageCounts.local).toBe(0);
        expect(storageCounts.session).toBe(0);
    });
});
