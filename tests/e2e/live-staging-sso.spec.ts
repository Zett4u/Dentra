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

    const offset = digest[digest.length - 1] & 0xf;
    const code = ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
    return code;
}

test.describe('Live Staging SSO Integration (DENTRA <-> Xoftware X)', () => {
    test.setTimeout(120000);

    test('performs live end-to-end browser SSO from DENTRA staging through Xoftware X', async ({ page }) => {
        // 1. Visit root URL and verify redirect to /login
        console.log('Step 1: Navigating to DENTRA staging root...');
        await page.goto('https://clinicstaging.xoftwarex.com/');
        await page.waitForURL('**/login', { timeout: 15000 });
        expect(page.url()).toContain('/login');

        // Capture initial login screen
        await page.screenshot({ path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/live-sso-01-login-gateway.png', fullPage: true });

        // 2. Click "Sign in with Xoftware X"
        console.log('Step 2: Clicking Sign in with Xoftware X...');
        const ssoButton = page.locator('button:has-text("Sign in with Xoftware X")');
        await expect(ssoButton).toBeVisible();
        await ssoButton.click();

        // 3. Wait for redirect to Xoftware X IdP login
        console.log('Step 3: Awaiting redirect to Xoftware X staging login...');
        await page.waitForURL(/staging\.xoftwarex\.com/, { timeout: 20000 });
        console.log('Current URL on central IdP:', page.url());

        // Capture central IdP screen
        await page.screenshot({ path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/live-sso-02-xoftware-idp-login.png', fullPage: true });

        // Accept cookie consent if shown
        const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
        if (await cookieAccept.isVisible({ timeout: 2000 }).catch(() => false)) {
            await cookieAccept.first().click().catch(() => {});
        }

        // 4. Fill in credentials on Xoftware X login form
        const testEmail = process.env.XOFTWARE_STAGING_TEST_EMAIL || 'tenant.admin@staging.xoftware.internal';
        const testPassword = process.env.XOFTWARE_STAGING_TEST_PASSWORD;
        const testMfaSecret = process.env.XOFTWARE_STAGING_TEST_MFA_SECRET;

        if (!testPassword) {
            throw new Error('Missing required XOFTWARE_STAGING_TEST_PASSWORD runtime environment variable.');
        }

        console.log(`Step 4: Submitting central credentials for ${testEmail}...`);
        await page.fill('input[type="email"], input[name="email"], input[id="email"]', testEmail);
        await page.fill('input[type="password"], input[name="password"], input[id="password"]', testPassword);

        const submitButton = page.locator('button[type="submit"], input[type="submit"]');
        await submitButton.click();

        // 5. Handle MFA Challenge
        console.log('Step 5: Checking for 2FA challenge...');
        await page.waitForTimeout(3000);

        const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
        if (await twoFaHeading.isVisible({ timeout: 5000 }).catch(() => false)) {
            console.log('Two-Factor Authentication checkpoint detected!');
            if (!testMfaSecret) {
                throw new Error('MFA challenge displayed but XOFTWARE_STAGING_TEST_MFA_SECRET is not configured in environment.');
            }
            const totpCode = generateTotp(testMfaSecret);
            console.log('Generated TOTP code from runtime secret');

            // Fill split digit inputs
            for (let i = 0; i < 6; i++) {
                const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
                await digitInput.fill(totpCode[i]);
            }

            await page.screenshot({ path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/live-sso-02c-2fa-filled.png', fullPage: true });

            const verifyButton = page.locator('button:has-text("Verify & Continue")');
            await expect(verifyButton).toBeEnabled({ timeout: 5000 });
            await verifyButton.click();
            await page.waitForTimeout(3000);
        }

        // 6. Handle potential OAuth consent screen or direct redirect
        console.log('Step 6: Waiting for authorization approval or callback...');
        await page.waitForTimeout(2000);

        const consentApproveButton = page.locator('button:has-text("Authorize"), button:has-text("Allow"), button:has-text("Approve")');
        if (await consentApproveButton.isVisible({ timeout: 5000 }).catch(() => false)) {
            console.log('Consent prompt detected; approving authorization...');
            await page.screenshot({ path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/live-sso-03-oauth-consent.png', fullPage: true });
            await consentApproveButton.click();
        }

        // 7. Wait for return to DENTRA staging
        console.log('Step 7: Waiting for return to DENTRA staging dashboard...');
        await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\//, { timeout: 30000 });
        console.log('Successfully landed on DENTRA workspace URL:', page.url());

        // Capture destination dashboard
        await page.screenshot({ path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/live-sso-04-dentra-authenticated-dashboard.png', fullPage: true });

        // Verify destination is /app/foundation (administrative dashboard for admin role)
        expect(page.url()).toContain('/app/foundation');

        // 8. Verify zero token leakage in browser storage
        const localStorageKeys = await page.evaluate(() => Object.keys(localStorage));
        const sessionStorageKeys = await page.evaluate(() => Object.keys(sessionStorage));
        console.log('localStorage keys:', localStorageKeys);
        console.log('sessionStorage keys:', sessionStorageKeys);
        expect(localStorageKeys.filter(k => k.toLowerCase().includes('token'))).toHaveLength(0);
        expect(sessionStorageKeys.filter(k => k.toLowerCase().includes('token'))).toHaveLength(0);

        // 9. Test clean logout
        console.log('Step 9: Testing clean logout...');
        await page.goto('https://clinicstaging.xoftwarex.com/logout');
        await page.waitForURL('**/login', { timeout: 15000 });
        expect(page.url()).toContain('/login');
        await expect(page.getByText('Successfully Signed Out')).toBeVisible();

        // Capture logged out state
        await page.screenshot({ path: '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05/live-sso-05-logged-out-notice.png', fullPage: true });
        console.log('Live end-to-end browser SSO test completed successfully!');
    });
});
