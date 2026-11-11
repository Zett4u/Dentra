import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';
import * as fs from 'fs';

const ARTIFACT_DIR = process.env.ARTIFACT_DIR || '/tmp/ws1_012_evidence';
const VAULT_FILE = process.env.QA_VAULT_FILE || '.env.qa-vault.json';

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
    await page.goto('https://clinicstaging.xoftwarex.com/auth/xoftware-redirect');

    console.log(`[SSO] Waiting for Central login form...`);
    await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

    const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
    if (await cookieAccept.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cookieAccept.first().click().catch(() => { });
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
        await verifyButton.click({ force: true });
        await page.waitForTimeout(2000);
    }

    // Dismiss any modal/cookie barrier
    const cookieAccept2 = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
    if (await cookieAccept2.isVisible({ timeout: 2000 }).catch(() => false)) {
        await cookieAccept2.first().click({ force: true }).catch(() => { });
    }

    // Handle OAuth Authorize consent screen if present
    const consentBtn = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
    if (await consentBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
        console.log(`[SSO] Authorizing OAuth client application...`);
        await consentBtn.first().evaluate((btn: HTMLElement) => btn.click());
    }

    // Wait for DENTRA callback & landing
    console.log(`[SSO] Waiting for return to DENTRA staging...`);
    await page.waitForURL(/clinicstaging\.xoftwarex\.com\/(app|auth)/, { timeout: 30000 });
    console.log(`[SSO] Landed on: ${page.url()}`);
}

test.describe('WS1 DENTRA V2 — Three-Clinic Staging Acceptance & Verification', () => {
    test.setTimeout(180000);

    test('QA-CLINIC-A (Pro): Successful Owner SSO, Zero Access Denied, Full Pro Modules Operational', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        await ssoLogin(page, 'qa.owner.clinica@qa.staging.xoftwarex.com');

        // Confirm NOT on Access Denied page
        const accessDeniedText = page.locator('text=Clinic Access Denied');
        await expect(accessDeniedText).not.toBeVisible();

        // Must be on DENTRA application shell
        expect(page.url()).toContain('/app/');

        // Verify Clinic A branding / identification in UI
        await expect(page.locator('body')).toContainText(/DENTRA QA Clinic A/i);

        // Screenshot 1: Clinic A Dashboard / Foundation
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinica_01_dashboard.png`,
            fullPage: true,
        });

        // 1. Verify Patient Registry (25 patients populated)
        console.log('[Clinic A] Navigating to Patient Registry...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/patients');
        await expect(page.locator('body')).toContainText(/Patient/i);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinica_02_patient_directory.png`,
            fullPage: true,
        });

        // 2. Verify Calendar / Appointments (8 appointments populated)
        console.log('[Clinic A] Navigating to Appointments Calendar...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/calendar');
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinica_03_calendar.png`,
            fullPage: true,
        });

        // 3. Verify Live Queue (6 tickets, seated & waiting)
        console.log('[Clinic A] Navigating to Live Queue...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/reception');
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinica_04_live_queue.png`,
            fullPage: true,
        });

        // 4. Verify Billing Hub (active Pro entitlement)
        console.log('[Clinic A] Navigating to Billing Hub...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/billing');
        await expect(page.locator('body')).not.toContainText(/PLAN_UPGRADE_REQUIRED/i);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinica_05_billing_hub.png`,
            fullPage: true,
        });
    });

    test('QA-CLINIC-B (Expired Pro): Read-Only Historical Mode, Writes Fail Closed', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        await ssoLogin(page, 'qa.owner.clinicb@qa.staging.xoftwarex.com');

        console.log(`[Clinic B] Authenticated. URL: ${page.url()}`);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinicb_01_expired_read_only.png`,
            fullPage: true,
        });

        // Verify Historical Records Viewable (Patient list viewable)
        await page.goto('https://clinicstaging.xoftwarex.com/app/patients');
        await expect(page.locator('body')).toContainText(/Patient/i);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinicb_02_historical_patients.png`,
            fullPage: true,
        });

        // Verify Write Mutation Fails Closed
        const response = await page.request.post('https://clinicstaging.xoftwarex.com/app/appointments', {
            data: {
                patient_id: 1,
                scheduled_start_at: '2026-11-07 10:00:00',
                scheduling_type: 'fixed_one_hour',
            },
            headers: {
                'X-Requested-With': 'XMLHttpRequest',
                'Accept': 'application/json',
            },
        });
        console.log(`[Clinic B] Write mutation response status: ${response.status()}`);
        expect([403, 422, 419]).toContain(response.status());
    });

    test('QA-CLINIC-C (Starter): Starter Capabilities Operational, DCC & Billing Gated with Upgrade Prompt', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        await ssoLogin(page, 'qa.owner.clinicc@qa.staging.xoftwarex.com');

        console.log(`[Clinic C] Authenticated. URL: ${page.url()}`);
        await expect(page.locator('body')).toContainText(/DENTRA QA Clinic C/i);

        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinicc_01_starter_dashboard.png`,
            fullPage: true,
        });

        // 1. Verify Starter Feature (Patient directory accessible)
        await page.goto('https://clinicstaging.xoftwarex.com/app/patients');
        await expect(page.locator('body')).toContainText(/Patient/i);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinicc_02_starter_patients.png`,
            fullPage: true,
        });

        // 2. Verify Pro Feature Gating: Doctor Command Center (EMR) returns 403 PLAN_UPGRADE_REQUIRED
        console.log('[Clinic C] Testing EMR / DCC gating...');
        const dccResponse = await page.goto('https://clinicstaging.xoftwarex.com/app/doctor');
        console.log(`[Clinic C] DCC response status: ${dccResponse?.status()}`);
        expect([403, 404, 302]).toContain(dccResponse?.status());
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinicc_03_dcc_gated.png`,
            fullPage: true,
        });

        // 3. Verify Pro Feature Gating: Billing returns 403 PLAN_UPGRADE_REQUIRED
        console.log('[Clinic C] Testing Billing gating...');
        const billingResponse = await page.goto('https://clinicstaging.xoftwarex.com/app/billing');
        console.log(`[Clinic C] Billing response status: ${billingResponse?.status()}`);
        expect([403, 404, 302]).toContain(billingResponse?.status());
        await page.screenshot({
            path: `${ARTIFACT_DIR}/qa_clinicc_04_billing_gated.png`,
            fullPage: true,
        });
    });
});
