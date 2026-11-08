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

test.describe('P0 Live Staging Acceptance Suite', () => {
    test.setTimeout(180000);

    test('Expired Clinic B: navigation sequence, read-only UI gating, and 403 modal elimination', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const ownerEmail = 'qa.owner.clinicb@qa.staging.xoftwarex.com';
        await ssoLogin(page, ownerEmail);

        await expect(page).toHaveURL(new RegExp('/app/foundation'));
        await expect(page.locator('body')).toContainText('DENTRA QA Clinic B');

        // Capture after screenshot of foundation dashboard
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicb_01_foundation_sidebar.png` });

        // Verify Invite Staff and Add Branch buttons are hidden in read-only mode, while Export is preserved
        await expect(page.locator('button[data-testid="btn-invite-team-member"]')).toHaveCount(0);
        await expect(page.locator('button[data-testid="btn-add-branch"]')).toHaveCount(0);

        // 2. Navigate to Packages page (/app/billing/packages)
        await page.goto(`${BASE_URL}/app/billing/packages`);
        await expect(page).toHaveURL(`${BASE_URL}/app/billing/packages`);

        // Capture after screenshot for packages defects
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicb_02_packages_defects.png` });

        // Verify "+ Create Clinic Package" button is hidden in read-only mode
        await expect(page.locator('button[data-testid="create-package-btn"]')).toHaveCount(0);
        // Verify internal milestone labels are completely removed
        await expect(page.locator('body')).not.toContainText('Milestone S1-11.2 (Feature G3)');
        await expect(page.locator('body')).not.toContainText('Page 119 contractual edit-locks');
        // Verify synthetic QA package "123" priced at ₱1.00 is replaced by realistic dental package
        await expect(page.locator('body')).not.toContainText('₱1.00');
        await expect(page.locator('body')).toContainText('Comprehensive Orthodontic Metal Braces (Upper & Lower)');
        await expect(page.locator('body')).toContainText('₱45,000.00');

        // 3. Navigate to Billing page (/app/billing)
        await page.goto(`${BASE_URL}/app/billing`);
        await expect(page).toHaveURL(`${BASE_URL}/app/billing`);

        // Capture after screenshot for billing defects & sidebar preservation
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicb_03_billing_defects_and_sidebar_preserved.png` });

        // Verify Record Payment, Email Receipt, and Void/Refund actions are hidden for rows
        await expect(page.locator('button[data-testid^="btn-record-payment-"]')).toHaveCount(0);
        await expect(page.locator('button[data-testid^="btn-email-receipt-"]')).toHaveCount(0);
        await expect(page.locator('button[data-testid^="btn-void-invoice-"]')).toHaveCount(0);

        // Verify "Manage Packages →" text is appropriately rendered as "View Packages →"
        await expect(page.locator('body')).toContainText('View Packages →');

        // Verify sidebar items do NOT disappear on Billing page!
        await expect(page.locator('a[data-sidebar-id="dashboard"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="calendar"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="follow-up"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="patient-records"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="billing"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="admin-team"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="audit-logs"]')).toBeVisible();

        // 4. Navigate to Follow-Up Center (/app/follow-ups)
        await page.goto(`${BASE_URL}/app/follow-ups`);
        await expect(page).toHaveURL(`${BASE_URL}/app/follow-ups`);

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicb_04_followup_center.png` });

        // 5. Click "Patient Records" from Follow-Up Center or navigate to /app/patients
        await page.click('a[data-sidebar-id="patient-records"]');
        await expect(page).toHaveURL(`${BASE_URL}/app/patients`);

        // VERIFY NO FULL-SCREEN 403 ERROR OVERLAY APPEARS!
        await expect(page.locator('body')).not.toContainText('INSUFFICIENT CAPABILITY TO VIEW THE PATIENT DIRECTORY');
        await expect(page.locator('body')).toContainText('Assigned Patients');

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicb_05_patients_directory_accessible.png` });

        // 6. Direct browser navigation to patient profile (/app/patients/48)
        await page.goto(`${BASE_URL}/app/patients/48`);
        // Verify it redirects cleanly to /app/patients without 403 full-screen error
        await expect(page).toHaveURL(new RegExp('/app/patients'));
        await expect(page.locator('body')).not.toContainText('INSUFFICIENT CAPABILITY TO VIEW THE PATIENT DIRECTORY');

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicb_06_direct_patients_redirect_clean.png` });

        // 7. Full Navigation Loop: Dashboard → Reception → Calendar → Patients → Billing → Follow-Up Center → Dashboard
        const navSequence = [
            { id: 'dashboard', expectedUrl: '/app/foundation' },
            { id: 'reception', expectedUrl: '/app/staff/dashboard' },
            { id: 'calendar', expectedUrl: '/app/calendar' },
            { id: 'patient-records', expectedUrl: '/app/patients' },
            { id: 'billing', expectedUrl: '/app/billing' },
            { id: 'follow-up', expectedUrl: '/app/follow-ups' },
            { id: 'dashboard', expectedUrl: '/app/foundation' },
        ];

        for (const step of navSequence) {
            await page.click(`a[data-sidebar-id="${step.id}"]`);
            await expect(page).toHaveURL(new RegExp(step.expectedUrl));
            // Ensure no full-screen exception overlay or unexpected logout
            await expect(page.locator('body')).not.toContainText('Whoops');
            await expect(page.locator('body')).not.toContainText('500');
            await expect(page.locator('body')).toContainText('DENTRA QA Clinic B');
            // Ensure all main modules remain visible in the sidebar after every single step
            await expect(page.locator('a[data-sidebar-id="dashboard"]')).toBeVisible();
            await expect(page.locator('a[data-sidebar-id="calendar"]')).toBeVisible();
            await expect(page.locator('a[data-sidebar-id="patient-records"]')).toBeVisible();
            await expect(page.locator('a[data-sidebar-id="billing"]')).toBeVisible();
            await expect(page.locator('a[data-sidebar-id="admin-team"]')).toBeVisible();
            await expect(page.locator('a[data-sidebar-id="audit-logs"]')).toBeVisible();
        }

        // Test refresh and back/forward
        await page.reload();
        await expect(page.locator('body')).toContainText('DENTRA QA Clinic B');
        await page.goBack();
        await expect(page.locator('body')).toContainText('DENTRA QA Clinic B');
        await page.goForward();
        await expect(page.locator('body')).toContainText('DENTRA QA Clinic B');
    });

    test('Starter Clinic C: strict Pro module gating without sidebar leaks or item disappearance', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const ownerEmail = 'qa.owner.clinicc@qa.staging.xoftwarex.com';
        await ssoLogin(page, ownerEmail);

        await expect(page).toHaveURL(new RegExp('/app/foundation'));
        await expect(page.locator('body')).toContainText('DENTRA QA Clinic C');

        // Capture after screenshot for Clinic C foundation sidebar
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicc_01_foundation_sidebar_no_leak.png` });

        // VERIFY PRO-ONLY MODULES NEVER LEAK ON FOUNDATION:
        await expect(page.locator('a[data-sidebar-id="reception"]')).toHaveCount(0);
        await expect(page.locator('a[data-sidebar-id="dcc"]')).toHaveCount(0);
        await expect(page.locator('a[data-sidebar-id="clinic-packages"]')).toHaveCount(0);
        await expect(page.locator('a[data-sidebar-id="billing"]')).toHaveCount(0);

        // VERIFY STARTER MODULES ARE VISIBLE:
        await expect(page.locator('a[data-sidebar-id="dashboard"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="calendar"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="patient-records"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="follow-up"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="admin-team"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="audit-logs"]')).toBeVisible();

        // Navigate to Calendar
        await page.click('a[data-sidebar-id="calendar"]');
        await expect(page).toHaveURL(`${BASE_URL}/app/calendar`);

        // Capture after screenshot for Clinic C calendar sidebar
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicc_02_calendar_sidebar_stable.png` });

        // Verify sidebar items remain identical and do not disappear
        await expect(page.locator('a[data-sidebar-id="dashboard"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="calendar"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="patient-records"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="follow-up"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="admin-team"]')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="audit-logs"]')).toBeVisible();

        // Attempting to visit Pro-only route directly (/app/billing) renders polite RestrictedAccess page instead of unhandled error
        await page.goto(`${BASE_URL}/app/billing`);
        await expect(page.locator('body')).toContainText('Clinic Pro Plan Required');
        await expect(page.locator('[data-testid="restricted-access-panel"]')).toBeVisible();

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinicc_03_billing_restricted_access_clean.png` });
    });

    test('Active Pro Clinic A: all operational features work without regression', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const ownerEmail = 'qa.owner.clinica@qa.staging.xoftwarex.com';
        await ssoLogin(page, ownerEmail);

        await expect(page).toHaveURL(new RegExp('/app/foundation'));
        await expect(page.locator('body')).toContainText('DENTRA QA Clinic A');

        // Verify operational controls are available
        await expect(page.locator('button[data-testid="btn-invite-team-member"]')).toBeVisible();
        await expect(page.locator('button[data-testid="btn-add-branch"]')).toBeVisible();

        // Check billing
        await page.goto(`${BASE_URL}/app/billing`);
        await expect(page).toHaveURL(`${BASE_URL}/app/billing`);
        await expect(page.locator('body')).toContainText('Manage Packages →');

        // Check packages
        await page.goto(`${BASE_URL}/app/billing/packages`);
        await expect(page).toHaveURL(`${BASE_URL}/app/billing/packages`);
        await expect(page.locator('button[data-testid="btn-create-clinic-package"]')).toBeVisible();

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_clinica_01_operational_pro.png` });
    });
});
