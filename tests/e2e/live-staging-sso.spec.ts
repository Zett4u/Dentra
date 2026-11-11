import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';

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

async function handleMfaIfPresent(page: any, secret: string) {
    await page.waitForTimeout(1500);
    const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
    if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
        console.log('2FA prompt detected. Generating TOTP code...');
        const totpCode = generateTotp(secret);
        for (let i = 0; i < 6; i++) {
            const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
            await digitInput.fill(totpCode[i]!);
        }
        const verifyButton = page.locator('button:has-text("Verify & Continue")');
        await expect(verifyButton).toBeEnabled({ timeout: 5000 });
        await verifyButton.click();
        await page.waitForTimeout(2000);
    }
}

test.describe('Phase 4: Real Staging Authentication Acceptance', () => {
    test.setTimeout(120000);

    test('Role 1: Superadmin authenticates to Xoftware X Central Platform Admin', async ({ page }) => {
        const email = process.env.XOFTWARE_STAGING_SUPERADMIN_EMAIL || 'admin@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_SUPERADMIN_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_SUPERADMIN_MFA_SECRET!;

        console.log(`[Superadmin] Navigating to https://staging.xoftwarex.com/login...`);
        await page.goto('https://staging.xoftwarex.com/login');
        await page.waitForLoadState('networkidle');

        // Accept cookie consent if shown
        const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
        if (await cookieAccept.isVisible({ timeout: 2000 }).catch(() => false)) {
            await cookieAccept.first().click().catch(() => {});
        }

        await page.fill('input[type="email"]', email);
        await page.fill('input[type="password"]', password);
        await page.locator('button[type="submit"]').click();

        await handleMfaIfPresent(page, secret);

        console.log('[Superadmin] Waiting for platform-admins dashboard...');
        await page.waitForURL(/staging\.xoftwarex\.com\/app\/platform-admins/, { timeout: 30000 });
        expect(page.url()).toContain('/app/platform-admins');

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/phase4-01-superadmin-dashboard.png',
            fullPage: true,
        });
        console.log('[Superadmin] Successfully landed on /app/platform-admins');
    });

    test('Role 2: Clinic Admin SSO into DENTRA Foundation Dashboard', async ({ page }) => {
        const email = process.env.XOFTWARE_STAGING_TEST_EMAIL || 'tenant.admin@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_TEST_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_TEST_MFA_SECRET!;

        console.log(`[Clinic Admin] Starting DENTRA SSO from https://clinicstaging.xoftwarex.com/...`);
        await page.goto('https://clinicstaging.xoftwarex.com/');
        await page.waitForURL('**/login', { timeout: 15000 });

        await page.locator('button:has-text("Sign in with Xoftware X")').click();
        await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

        await page.fill('input[type="email"]', email);
        await page.fill('input[type="password"]', password);
        await page.locator('button[type="submit"]').click();

        await handleMfaIfPresent(page, secret);

        // Handle consent if shown
        const consentApproveButton = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
        if (await consentApproveButton.first().isVisible({ timeout: 4000 }).catch(() => false)) {
            await consentApproveButton.first().click();
        }

        console.log('[Clinic Admin] Awaiting redirect back to DENTRA...');
        await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\/foundation/, { timeout: 30000 });
        expect(page.url()).toContain('/app/foundation');

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/phase4-02-tenant-admin-foundation.png',
            fullPage: true,
        });

        // Test clean logout
        await page.goto('https://clinicstaging.xoftwarex.com/logout');
        await page.waitForURL('**/login', { timeout: 15000 });
        expect(page.url()).toContain('/login');
    });

    test('Role 3: Doctor SSO into DENTRA Clinical Cockpit (DCC)', async ({ page }) => {
        const email = process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!;

        console.log(`[Doctor] Starting DENTRA SSO from https://clinicstaging.xoftwarex.com/...`);
        await page.goto('https://clinicstaging.xoftwarex.com/');
        await page.waitForURL('**/login', { timeout: 15000 });

        await page.locator('button:has-text("Sign in with Xoftware X")').click();
        await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

        await page.fill('input[type="email"]', email);
        await page.fill('input[type="password"]', password);
        await page.locator('button[type="submit"]').click();

        await handleMfaIfPresent(page, secret);

        const consentApproveButton = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
        if (await consentApproveButton.first().isVisible({ timeout: 4000 }).catch(() => false)) {
            await consentApproveButton.first().click();
        }

        console.log('[Doctor] Awaiting redirect to DCC (/app/dcc)...');
        await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\/dcc/, { timeout: 30000 });
        expect(page.url()).toContain('/app/dcc');

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/phase4-03-doctor-dcc.png',
            fullPage: true,
        });

        // Test clean logout
        await page.goto('https://clinicstaging.xoftwarex.com/logout');
        await page.waitForURL('**/login', { timeout: 15000 });
        expect(page.url()).toContain('/login');
    });

    test('Role 4: Staff SSO into DENTRA Staff Dashboard', async ({ page }) => {
        const email = process.env.XOFTWARE_STAGING_STAFF_EMAIL || 'staff@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_STAFF_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_STAFF_MFA_SECRET!;

        console.log(`[Staff] Starting DENTRA SSO from https://clinicstaging.xoftwarex.com/...`);
        await page.goto('https://clinicstaging.xoftwarex.com/');
        await page.waitForURL('**/login', { timeout: 15000 });

        await page.locator('button:has-text("Sign in with Xoftware X")').click();
        await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

        await page.fill('input[type="email"]', email);
        await page.fill('input[type="password"]', password);
        await page.locator('button[type="submit"]').click();

        await handleMfaIfPresent(page, secret);

        const consentApproveButton = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
        if (await consentApproveButton.first().isVisible({ timeout: 4000 }).catch(() => false)) {
            await consentApproveButton.first().click();
        }

        console.log('[Staff] Awaiting redirect to Staff Dashboard (/app/staff/dashboard)...');
        await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\/staff/, { timeout: 30000 });
        expect(page.url()).toContain('/app/staff');

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/phase4-04-staff-dashboard.png',
            fullPage: true,
        });

        // Test clean logout
        await page.goto('https://clinicstaging.xoftwarex.com/logout');
        await page.waitForURL('**/login', { timeout: 15000 });
        expect(page.url()).toContain('/login');
    });

    test('Negative Test 1: Unauthorized user without tenant membership is rejected fail-closed', async ({ page }) => {
        const email = process.env.XOFTWARE_STAGING_UNAUTH_EMAIL || 'unauthorized@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_UNAUTH_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_UNAUTH_MFA_SECRET!;

        console.log(`[Unauthorized] Starting DENTRA SSO with non-member ${email}...`);
        await page.goto('https://clinicstaging.xoftwarex.com/');
        await page.waitForURL('**/login', { timeout: 15000 });

        await page.locator('button:has-text("Sign in with Xoftware X")').click();
        await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });

        await page.fill('input[type="email"]', email);
        await page.fill('input[type="password"]', password);
        await page.locator('button[type="submit"]').click();

        await handleMfaIfPresent(page, secret);

        const consentApproveButton = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
        if (await consentApproveButton.first().isVisible({ timeout: 4000 }).catch(() => false)) {
            await consentApproveButton.first().click();
        }

        // Must redirect back to /login with error or display 403 access denied
        console.log('[Unauthorized] Waiting for fail-closed redirection or denial...');
        await page.waitForURL(/clinicstaging\.xoftwarex\.com/, { timeout: 30000 });
        console.log('[Unauthorized] Landed URL:', page.url());

        // Expect to be back on /login or error page, NEVER on /app/
        expect(page.url()).not.toContain('/app/');

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/phase4-05-unauthorized-rejection.png',
            fullPage: true,
        });
        console.log('[Unauthorized] Successfully blocked from clinical workspace!');
    });

    test('Negative Test 2: Invalid password cleanly rejected at IdP with error message', async ({ page }) => {
        console.log('[Negative Test] Attempting login with invalid password...');
        await page.goto('https://staging.xoftwarex.com/login');
        await page.waitForLoadState('networkidle');

        await page.fill('input[type="email"]', 'tenant.admin@staging.xoftware.internal');
        await page.fill('input[type="password"]', 'WrongPassword123!_Invalid');
        await page.locator('button[type="submit"]').click();

        // Must show invalid credentials error
        await expect(page.locator('text=Invalid credentials').or(page.locator('text=These credentials do not match'))).toBeVisible({ timeout: 10000 });

        await page.screenshot({
            path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/phase4-06-bad-credentials.png',
            fullPage: true,
        });
        console.log('[Negative Test] Invalid credentials successfully rejected!');
    });
});
