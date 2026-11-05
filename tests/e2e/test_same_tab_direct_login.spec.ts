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

test.describe('Same-Tab Direct Login After Initiating SSO', () => {
    test.setTimeout(90000);

    test('tests same-tab direct login after initiating DENTRA SSO', async ({ page }) => {
        // Step 1: User starts SSO from DENTRA
        console.log('[Step 1] Visiting DENTRA staging login...');
        await page.goto('https://clinicstaging.xoftwarex.com/login');
        await page.waitForLoadState('networkidle');

        console.log('[Step 1] Clicking "Sign in with Xoftware X"...');
        await page.locator('button:has-text("Sign in with Xoftware X")').click();

        // Wait for redirect to Xoftware X IdP login with oidc_txn
        await page.waitForURL(/staging\.xoftwarex\.com\/login/, { timeout: 20000 });
        console.log('[Step 2] Landed on central IdP with URL:', page.url());
        expect(page.url()).toContain('oidc_txn');

        // Step 2: In the SAME tab, user re-types direct URL: https://staging.xoftwarex.com/login
        console.log('[Step 3] Re-navigating in same tab to clean https://staging.xoftwarex.com/login...');
        await page.goto('https://staging.xoftwarex.com/login');
        await page.waitForLoadState('networkidle');
        console.log('[Step 3] Current URL:', page.url());
        expect(page.url()).not.toContain('oidc_txn');

        // Step 3: Log in as Doctor
        const email = process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!;

        console.log(`[Step 4] Logging in directly as Doctor ${email}...`);
        await page.fill('input[type="email"]', email);
        await page.fill('input[type="password"]', password);
        await page.locator('button[type="submit"]').click();

        // Handle MFA
        await page.waitForTimeout(1500);
        const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
        if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
            console.log('[Step 5] 2FA prompt detected. Generating TOTP...');
            const totpCode = generateTotp(secret);
            for (let i = 0; i < 6; i++) {
                const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
                await digitInput.fill(totpCode[i]!);
            }
            const verifyButton = page.locator('button:has-text("Verify & Continue")');
            await expect(verifyButton).toBeEnabled({ timeout: 5000 });
            await verifyButton.click();
        }

        // Wait to see where user lands!
        await page.waitForTimeout(4000);
        const finalUrl = page.url();
        console.log('[Result] Same-Tab Final Destination URL:', finalUrl);

        if (finalUrl.includes('clinicstaging.xoftwarex.com')) {
            console.error('*** REGRESSION DETECTED: Same-tab direct login hijacked into DENTRA! ***');
        } else {
            console.log('✓ Same-tab direct login remained on central platform:', finalUrl);
        }
    });
});

