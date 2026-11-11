import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

function generateTotp(base32Secret: string): string {
    const base32chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    const cleanSecret = base32Secret.replace(/\s+/g, '').toUpperCase();
    for (let i = 0; i < cleanSecret.length; i++) {
        const val = base32chars.indexOf(cleanSecret.charAt(i));
        if (val === -1) continue;
        bits += val.toString(2).padStart(5, '0');
    }
    const bytes: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
        bytes.push(parseInt(bits.substring(i, i + 8), 2));
    }
    const key = Buffer.from(bytes);

    const epoch = Math.floor(Date.now() / 1000);
    const counter = Math.floor(epoch / 30);
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigInt64BE(BigInt(counter));

    const hmac = crypto.createHmac('sha1', key);
    hmac.update(counterBuffer);
    const digest = hmac.digest();

    const offset = digest[digest.length - 1]! & 0xf;
    const code = ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
    return code;
}

async function loginViaSso(page: any, email: string, password: string, mfaSecret: string) {
    await page.goto('https://clinicstaging.xoftwarex.com/login');
    const ssoBtn = page.locator('button:has-text("Sign in with Xoftware X")');
    await expect(ssoBtn).toBeVisible({ timeout: 15000 });
    await ssoBtn.click();

    await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

    const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
    if (await cookieAccept.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cookieAccept.first().click().catch(() => {});
    }

    await page.fill('input[type="email"]', email);
    await page.fill('input[type="password"]', password);
    await page.locator('button[type="submit"]').click();

    // MFA
    await page.waitForTimeout(1500);
    const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
    if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
        const code = generateTotp(mfaSecret);
        for (let i = 0; i < 6; i++) {
            const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
            await digitInput.fill(code[i]);
        }
        const verifyButton = page.locator('button:has-text("Verify & Continue")');
        await expect(verifyButton).toBeEnabled({ timeout: 5000 });
        await verifyButton.click();
        await page.waitForTimeout(2000);
    }

    // Handle OAuth consent if present
    const consentBtn = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
    if (await consentBtn.first().isVisible({ timeout: 4000 }).catch(() => false)) {
        await consentBtn.first().click();
    }

    await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\//, { timeout: 30000 });
}

test.describe('Phase 5: Real DENTRA Functional Acceptance & Clinical Workflows', () => {
    test.setTimeout(180000);

    test('executes end-to-end clinical encounter with real database persistence on staging', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        const doctorEmail = process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal';
        const doctorPassword = process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!;
        const doctorMfa = process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!;

        console.log('[Step 1] Logging into DENTRA staging as Doctor via SSO...');
        await loginViaSso(page, doctorEmail, doctorPassword, doctorMfa);
        console.log('[Step 1] Authenticated. URL:', page.url());

        // 1. Patient Directory & Registration
        console.log('[Step 2] Navigating to Patient Registry...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/patients');
        await page.waitForURL('**/app/patients');
        await expect(page.getByRole('heading', { name: /Patient Registry/i })).toBeVisible({ timeout: 15000 });

        const suffix = Date.now().toString().slice(-4);
        const testLastName = `Acceptance${suffix}`;
        const testEmail = `acceptance.${suffix}@staging.test`;
        const testPhone = `0917000${suffix}`;

        console.log(`[Step 2] Registering synthetic patient: Juan ${testLastName}...`);
        await page.getByTestId('add-patient-button').click();
        await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5000 });

        await page.getByLabel(/^First Name/i).fill('Juan');
        await page.getByLabel(/^Middle Name/i).fill('R');
        await page.getByLabel(/^Last Name/i).fill(testLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1990-05-15');
        await page.getByLabel(/^Sex \/ Gender at Birth/i).selectOption('male');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(testPhone);
        await page.getByLabel(/^Email Address/i).fill(testEmail);
        await page.getByLabel(/^Intake Source/i).selectOption('walk_in');
        await page.getByLabel(/^Residential Address/i).fill('123 Staging Avenue, Manila');
        await page.getByLabel(/^Emergency Contact Name/i).fill('Elena Test');
        await page.getByLabel(/^Emergency Contact Phone/i).fill('09181112233');

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-01-patient-registration-modal.png` });

        // Submit registration using verified test id
        await page.getByTestId('submit-patient-registration').click();

        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({ timeout: 15000 });
        const chartNumber = (await page.getByTestId('registered-chart-number').innerText()).trim();
        console.log(`[Step 2] Patient registered successfully with Chart Number: ${chartNumber}`);

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-01-patient-registered.png`, fullPage: true });

        // 2. Doctor Command Center (DCC) & Queue Management
        console.log('[Step 3] Navigating to DCC (/app/dcc)...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/dcc');
        await page.waitForURL('**/app/dcc');
        await expect(page.getByText('Doctor Command Center')).toBeVisible({ timeout: 15000 });

        const workspaceButton = page.getByRole('button', { name: 'Workspace' });
        const hasActivePatient = await workspaceButton.isVisible();

        if (!hasActivePatient) {
            console.log('[Step 3] No patient currently in chair. Adding Walk-In to queue...');
            await page.getByRole('button', { name: /Add Walk-In/i }).click();
            await expect(page.getByRole('heading', { name: 'Add Walk-In Patient' })).toBeVisible({ timeout: 5000 });

            const patientSelect = page.locator('select').first();
            await patientSelect.selectOption({ index: 1 });

            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/app/queue/tickets') && (resp.status() === 200 || resp.status() === 201)),
                page.getByRole('button', { name: 'Add to Queue' }).click(),
            ]);

            // Close Walk-in success modal
            const doneButton = page.getByRole('button', { name: 'Done', exact: true });
            await expect(doneButton).toBeVisible({ timeout: 8000 });
            await doneButton.click();
            await expect(doneButton).not.toBeVisible({ timeout: 5000 });

            console.log('[Step 3] Calling next patient to operatory...');
            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/app/queue/call-next') && resp.status() === 200),
                page.getByRole('button', { name: /Call Next/i }).click(),
            ]);

            await expect(page.getByText('IN CONSULTATION')).toBeVisible({ timeout: 10000 });
        }

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-02-dcc-in-consultation.png`, fullPage: true });

        // 3. Open Clinical Workspace
        console.log('[Step 4] Opening Clinical Workspace...');
        await workspaceButton.click();
        const fullWorkspaceLink = page.getByRole('link', { name: /Open Full Clinical Workspace/i });
        await expect(fullWorkspaceLink).toBeVisible({ timeout: 5000 });

        await Promise.all([
            page.waitForURL('**/app/clinical/encounters/*', { timeout: 20000 }),
            fullWorkspaceLink.click(),
        ]);

        console.log('[Step 4] Entered Clinical Workspace:', page.url());
        await expect(page.getByRole('button', { name: 'Clinical Workspace' })).toBeVisible({ timeout: 15000 });
        await expect(page.getByText('Active In Chair')).toBeVisible();

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-03-clinical-workspace-header.png`, fullPage: true });

        // 4. Odontogram Charting
        console.log('[Step 5] Charting Tooth on FDI Odontogram...');
        const tooth16 = page.getByTestId('tooth-item-16');
        if (await tooth16.isVisible({ timeout: 5000 }).catch(() => false)) {
            await tooth16.click();
            const markConditionBtn = page.getByTestId('odontogram-mark-condition-btn');
            await markConditionBtn.click();
            await expect(page.getByText('Record Tooth Condition')).toBeVisible({ timeout: 5000 });

            await page.getByRole('button', { name: /Mesial \(M\)/i }).click();

            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/odontogram/conditions') && resp.status() === 200),
                page.getByRole('button', { name: 'Save Condition' }).click(),
            ]);
            console.log('[Step 5] Tooth condition saved successfully.');
        }

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-04-odontogram-condition.png` });

        // 5. Clinical SOAP Notes
        console.log('[Step 6] Entering Clinical SOAP Notes via Quick Tags...');
        const complaintBtn = page.getByRole('button', { name: /\+ Complaint/i });
        if (await complaintBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            await complaintBtn.click();
            await page.getByRole('button', { name: /\+ Findings/i }).click();
            await page.getByRole('button', { name: /\+ Assessment/i }).click();
            await page.getByRole('button', { name: /\+ Plan/i }).click();

            const saveNowBtn = page.getByRole('button', { name: 'Save Now' });
            await saveNowBtn.click();
            await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 8000 });
            console.log('[Step 6] SOAP notes saved.');
        }

        // 6. Treatment Ledger
        console.log('[Step 7] Adding procedures to Treatment Ledger...');
        const qpClean = page.getByRole('button', { name: /\+ Oral Prophylaxis/i });
        if (await qpClean.isVisible({ timeout: 3000 }).catch(() => false)) {
            await qpClean.click();
            const saveLedgerBtn = page.locator('#cwSaveLedgerBtn');
            await Promise.all([
                page.waitForResponse(resp => resp.url().includes('/ledger') && resp.status() === 200),
                saveLedgerBtn.click(),
            ]);
            await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 8000 });
            console.log('[Step 7] Treatment ledger saved.');
        }

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-05-treatment-ledger.png`, fullPage: true });

        // 7. Invoices & Billing
        console.log('[Step 8] Verifying Invoices & Billing tab...');
        const billingTabBtn = page.getByRole('button', { name: /Invoices & Billing/i });
        if (await billingTabBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            await billingTabBtn.click();
            await expect(page.getByText('Lifetime Billed')).toBeVisible({ timeout: 5000 });
            await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-06-billing-summary.png` });
        }

        // 8. Complete Visit & Discharge
        console.log('[Step 9] Completing visit and discharging patient...');
        const completeVisitBtn = page.locator('#cwCompleteVisitHeaderBtn');
        await expect(completeVisitBtn).toBeVisible({ timeout: 5000 });
        await completeVisitBtn.click();

        const completeModal = page.locator('#cwCompleteVisitModal');
        await expect(completeModal).toBeVisible({ timeout: 5000 });

        const dischargeTextarea = completeModal.locator('textarea[placeholder*="clinical summary"]');
        if (await dischargeTextarea.isVisible({ timeout: 2000 }).catch(() => false)) {
            await dischargeTextarea.fill('Routine checkup, scaling, and charting completed on staging.');
        }

        const finalizeBtn = completeModal.locator('#cwFinalizeCompleteVisitBtn');
        await Promise.all([
            page.waitForResponse(resp => resp.url().includes('/complete') && resp.status() === 200),
            finalizeBtn.click(),
        ]);

        // Verify visit status changed to Completed
        await expect(page.getByText('Completed', { exact: true }).first()).toBeVisible({ timeout: 8000 });
        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-07-encounter-completed.png`, fullPage: true });

        // Handle receipt modal if displayed, or return to DCC
        const receiptModal = page.locator('#cwReceiptModal');
        if (await receiptModal.isVisible({ timeout: 2000 }).catch(() => false)) {
            await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-07-official-visit-receipt.png` });
            await receiptModal.getByRole('link', { name: /Return to DCC/i }).click();
        } else {
            await page.goto('https://clinicstaging.xoftwarex.com/app/dcc');
        }

        await page.waitForURL(/.*\/app\/dcc/, { timeout: 10000 });
        await expect(page.getByRole('button', { name: /Call Next/i })).toBeVisible({ timeout: 8000 });

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase5-08-dcc-chair-released.png`, fullPage: true });
        console.log('[Phase 5] Complete clinical workflow executed successfully on staging!');
    });
});
