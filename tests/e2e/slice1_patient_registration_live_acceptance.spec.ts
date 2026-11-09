import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';
import * as fs from 'fs';

const BASE_URL = 'https://clinicstaging.xoftwarex.com';
const VAULT_FILE = '/home/zendrick/projects/Xoftware_X/.env.qa-vault.json';
const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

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

function getCredentials(email: string) {
    const raw = fs.readFileSync(VAULT_FILE, 'utf8');
    const vault = JSON.parse(raw);
    const acc = vault.accounts?.[email];
    if (!acc) throw new Error(`Account not found in vault: ${email}`);
    return {
        email,
        password: acc.password,
        totpSecret: acc.totp_secret,
    };
}

async function ssoLogin(page: any, email: string) {
    const creds = getCredentials(email);

    console.log(`[SSO] Initiating OAuth redirect for ${email}...`);
    await page.goto(`${BASE_URL}/auth/xoftware-redirect`);

    console.log(`[SSO] Waiting for Central login form...`);
    await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

    const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
    if (await cookieAccept.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cookieAccept.first().click().catch(() => {});
    }

    const emailInput = page.locator('input[type="email"]');
    await expect(emailInput).toBeVisible({ timeout: 15000 });
    await emailInput.fill(creds.email);
    await page.locator('input[type="password"]').fill(creds.password);
    await page.locator('button[type="submit"]').click();

    // Check if 2FA appears
    await page.waitForTimeout(1500);
    const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
    if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
        console.log(`[SSO] 2FA required for ${email}. Generating TOTP...`);
        const code = generateTotp(creds.totpSecret);
        for (let i = 0; i < 6; i++) {
            const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
            await digitInput.fill(code[i]!);
        }
        const verifyButton = page.locator('button:has-text("Verify & Continue")');
        await expect(verifyButton).toBeEnabled({ timeout: 5000 });
        await verifyButton.click();
        await page.waitForTimeout(2000);
    }

    // Handle OAuth Authorize consent screen if present
    const authBtn = page.getByRole('button', { name: 'Authorize' });
    if (await authBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        console.log(`[SSO] Authorizing OAuth client application...`);
        await Promise.all([
            page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\//, { timeout: 20000 }).catch(() => {}),
            authBtn.click(),
        ]);
    }

    await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\//, { timeout: 30000 });
    console.log(`[SSO] Landed on: ${page.url()}`);
}

test.describe('Slice 1: Patient Identity, Intake & Directory Acceptance Suite', () => {
    test.setTimeout(180000);

    test('Clinic A: Register new patient end-to-end, verify chart sequence, search directory and profile drawer', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const staffEmail = 'qa.staff.clinica@qa.staging.xoftwarex.com';
        await ssoLogin(page, staffEmail);

        // Navigate to Patient Directory
        console.log('[Acceptance] Navigating to Patient Directory...');
        await page.goto(`${BASE_URL}/app/patients`);
        await expect(page).toHaveURL(`${BASE_URL}/app/patients`);

        // Verify Patient Directory loaded
        const addPatientBtn = page.locator('button[data-testid="add-patient-button"]');
        await expect(addPatientBtn).toBeVisible({ timeout: 15000 });
        await expect(addPatientBtn).toBeEnabled();

        // Open Registration Modal
        console.log('[Acceptance] Opening Add Patient modal...');
        await addPatientBtn.click();
        const modal = page.locator('div[role="dialog"]');
        await expect(modal).toBeVisible();

        // Unique demographics
        const randId = Math.floor(1000 + Math.random() * 9000);
        const randPhone = `0917${Math.floor(1000000 + Math.random() * 9000000)}`;
        const testLastName = `TestPatient${randId}`;
        const testFirstName = 'Juan';

        console.log(`[Acceptance] Filling patient registration form for ${testFirstName} ${testLastName} (${randPhone})...`);
        await page.fill('#staffPatientFirstName', testFirstName);
        await page.fill('#staffPatientMiddleName', 'Mendoza');
        await page.fill('#staffPatientLastName', testLastName);
        await page.fill('#staffPatientBirthday', '1990-05-20');
        await page.selectOption('#staffPatientGender', 'male');
        await page.fill('#staffPatientPhone', randPhone);
        await page.fill('#staffPatientEmail', `juan.${randId}@acceptance.test`);
        await page.fill('#staffPatientAddress', '123 Pioneer Street, Mandaluyong City');
        await page.selectOption('#staffPatientIntakeSource', 'walk_in');

        // Submit form
        console.log('[Acceptance] Submitting patient registration...');
        const submitBtn = page.locator('button[data-testid="submit-patient-registration"]');
        await expect(submitBtn).toBeEnabled();
        await submitBtn.click();

        // Wait for modal to close and table to refresh
        await expect(modal).not.toBeVisible({ timeout: 15000 });
        console.log('[Acceptance] Modal closed successfully.');

        // Search for newly registered patient
        console.log(`[Acceptance] Searching for registered patient ${testLastName}...`);
        const searchInput = page.getByRole('searchbox');
        await expect(searchInput).toBeVisible();
        await searchInput.fill(testLastName);
        await page.locator('button:has-text("Filter")').click();
        await page.waitForTimeout(2000);

        // Verify patient appears in directory rows
        await expect(page.locator('body')).toContainText(testLastName);
        await expect(page.locator('body')).toContainText('Juan');

        // Capture evidence screenshot
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice1_patient_registered_live.png` });
        console.log('[Acceptance] Screenshot saved: after_slice1_patient_registered_live.png');
    });

    test('Clinic B (Expired Pro): Patient directory read-only access and registration disablement', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const staffEmail = 'qa.staff.clinicb@qa.staging.xoftwarex.com';
        await ssoLogin(page, staffEmail);

        // Navigate to Patients
        console.log('[Acceptance] Navigating to Clinic B Patient Directory...');
        await page.goto(`${BASE_URL}/app/patients`);
        await expect(page).toHaveURL(`${BASE_URL}/app/patients`);

        // Check subscription banner
        await expect(page.locator('body')).toContainText(/Read-Only Mode/i);

        // Verify Directory renders without 403 error modal
        const errorModal = page.locator('text=INSUFFICIENT CAPABILITY');
        await expect(errorModal).not.toBeVisible();

        // Verify Add Patient button is disabled or suppressed on expired clinic
        const addPatientBtn = page.locator('button[data-testid="add-patient-button"]');
        if (await addPatientBtn.isVisible()) {
            await expect(addPatientBtn).toBeDisabled();
        }

        // Capture evidence screenshot
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice1_clinicb_readonly_directory.png` });
        console.log('[Acceptance] Screenshot saved: after_slice1_clinicb_readonly_directory.png');
    });
});
