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

test.describe('Abandoned OAuth Interaction & Direct Login Boundary for Doctor / Tenant Admin', () => {
    test.setTimeout(90000);

    test('reproduces abandoned DENTRA SSO followed by direct central login as Doctor', async ({ browser }) => {
        const context = await browser.newContext();

        // TAB 1: User starts SSO from DENTRA
        console.log('[Tab 1] Visiting DENTRA staging login...');
        const tab1 = await context.newPage();
        await tab1.goto('https://clinicstaging.xoftwarex.com/login');
        await tab1.waitForLoadState('networkidle');

        console.log('[Tab 1] Clicking "Sign in with Xoftware X"...');
        await tab1.locator('button:has-text("Sign in with Xoftware X")').click();

        // Wait for redirect to Xoftware X IdP login with oidc_txn
        await tab1.waitForURL(/staging\.xoftwarex\.com\/login/, { timeout: 20000 });
        const oidcUrl = tab1.url();
        console.log('[Tab 1] Landed on central IdP with URL:', oidcUrl);
        expect(oidcUrl).toContain('oidc_txn');

        // TAB 1 is now ABANDONED
        console.log('[Tab 1] Abandoning Tab 1...');

        // TAB 2: User opens a new tab and types https://staging.xoftwarex.com/login directly
        console.log('[Tab 2] Opening new tab directly at https://staging.xoftwarex.com/login...');
        const tab2 = await context.newPage();
        await tab2.goto('https://staging.xoftwarex.com/login');
        await tab2.waitForLoadState('networkidle');

        const tab2InitialUrl = tab2.url();
        console.log('[Tab 2] Direct navigation URL:', tab2InitialUrl);

        // Fill credentials directly on Xoftware X in Tab 2 as DOCTOR
        const email = process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!;

        console.log(`[Tab 2] Logging in directly as Doctor ${email}...`);
        await tab2.fill('input[type="email"]', email);
        await tab2.fill('input[type="password"]', password);
        await tab2.locator('button[type="submit"]').click();

        // Handle MFA
        await tab2.waitForTimeout(1500);
        const twoFaHeading = tab2.locator('h1:has-text("Two-Factor Authentication")');
        if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
            console.log('[Tab 2] 2FA prompt detected. Generating TOTP...');
            const totpCode = generateTotp(secret);
            for (let i = 0; i < 6; i++) {
                const digitInput = tab2.getByRole('textbox', { name: `Digit ${i + 1}` });
                await digitInput.fill(totpCode[i]!);
            }
            const verifyButton = tab2.locator('button:has-text("Verify & Continue")');
            await expect(verifyButton).toBeEnabled({ timeout: 5000 });
            await verifyButton.click();
        }

        // Wait to see where Tab 2 lands!
        await tab2.waitForTimeout(4000);
        const tab2FinalUrl = tab2.url();
        console.log('[Tab 2] Final Destination URL:', tab2FinalUrl);

        // Check if Tab 2 was hijacked into DENTRA
        if (tab2FinalUrl.includes('clinicstaging.xoftwarex.com')) {
            console.error('*** REGRESSION CONFIRMED: Tab 2 Doctor was hijacked into DENTRA! ***');
        } else {
            console.log('✓ Tab 2 remained on central platform:', tab2FinalUrl);
        }

        await context.close();
    });
});
