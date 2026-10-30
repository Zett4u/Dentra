import { test, expect } from '@playwright/test';

test.describe('DENTRA V2 S1-06.1 Real Patient Registration Workflow', () => {
    test('authorized receptionist opens registration drawer, fills intake details, submits encrypted record, and receives allocated chart number confirmation', async ({
        page,
    }) => {
        // 1. Authenticate via local development harness as front-desk receptionist
        await page.goto('/login');
        await expect(
            page.getByRole('heading', { name: 'DENTRA V2 Clinical Platform' })
        ).toBeVisible();

        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Navigate to Patient Registry (/app/patients-shell)
        await page.getByRole('link', { name: 'Open S1-06 Patient Registry Shell' }).click();
        await page.waitForURL('**/app/patients-shell');

        await expect(page.getByRole('heading', { name: 'Patient Registry' })).toBeVisible();
        await expect(page.getByTestId('synthetic-shell-badge')).toContainText(
            'REAL PERSISTENCE ACTIVE — S1-06.1'
        );

        // 3. Open Registration Slide-Over Drawer
        await page.getByTestId('add-patient-button').click();
        await expect(
            page.getByRole('dialog', { name: /register new patient \(s1-06\.1\)/i })
        ).toBeVisible();

        // 4. Populate Patient Demographics & Intake Details
        const uniqueSuffix = Date.now().toString().slice(-4);
        await page.getByLabel(/^First Name/i).fill('Gabriel');
        await page.getByLabel(/^Middle Name/i).fill('Mercado');
        await page.getByLabel(/^Last Name/i).fill(`Bautista${uniqueSuffix}`);
        await page.getByLabel(/^Suffix/i).fill('Jr.');
        await page.getByLabel(/^Date of Birth/i).fill('1992-07-18');
        await page.getByLabel(/^Sex \/ Gender at Birth/i).selectOption('male');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(`0917123${uniqueSuffix}`);
        await page.getByLabel(/^Email Address/i).fill(`gabriel.bautista.${uniqueSuffix}@synthetic-demo.local`);
        await page.getByLabel(/^Intake Source/i).selectOption('walk_in');
        await page.getByLabel(/^Residential Address/i).fill('Tower 1, High Street South, Bonifacio Global City, Taguig');
        await page.getByLabel(/^Emergency Contact Name/i).fill('Maria Lourdes Bautista');
        await page.getByLabel(/^Emergency Contact Phone/i).fill('09185554321');

        // 5. Verify Clinical Governance Policy Badge is locked for front-desk reception
        await expect(page.getByText('Clinical Governance Policy Locked')).toBeVisible();

        // 6. Submit Registration Form
        await page.getByTestId('submit-patient-registration').click();

        // 7. Verify Success Banner and Allocated Chart Number Presentation
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({
            timeout: 15000,
        });
        await expect(page.getByTestId('registered-chart-number')).toBeVisible();
        await expect(page.getByTestId('registered-chart-number')).toHaveText(/^\d{4}-\d{5}$/);
        await expect(page.getByTestId('patient-registration-success-banner')).toContainText(
            new RegExp(`Bautista${uniqueSuffix}, Gabriel Mercado Jr\\.`, 'i')
        );

        // 8. Capture Real Browser Evidence Screenshots
        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/s1-06-1-registration-success.png',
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
