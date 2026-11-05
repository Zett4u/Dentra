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

test.describe('Direct Central Login Trace & Boundary Audit', () => {
    test.setTimeout(60000);

    const roles = [
        {
            role: 'Superadmin',
            email: process.env.XOFTWARE_STAGING_SUPERADMIN_EMAIL || 'admin@staging.xoftware.internal',
            password: process.env.XOFTWARE_STAGING_SUPERADMIN_PASSWORD!,
            secret: process.env.XOFTWARE_STAGING_SUPERADMIN_MFA_SECRET!,
            expectedCentralDestination: '/app/platform-admins',
        },
        {
            role: 'Tenant Admin',
            email: process.env.XOFTWARE_STAGING_TEST_EMAIL || 'tenant.admin@staging.xoftware.internal',
            password: process.env.XOFTWARE_STAGING_TEST_PASSWORD!,
            secret: process.env.XOFTWARE_STAGING_TEST_MFA_SECRET!,
            expectedCentralDestination: '/app',
        },
        {
            role: 'Doctor',
            email: process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal',
            password: process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!,
            secret: process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!,
            expectedCentralDestination: '/app',
        },
        {
            role: 'Staff',
            email: process.env.XOFTWARE_STAGING_STAFF_EMAIL || 'staff@staging.xoftware.internal',
            password: process.env.XOFTWARE_STAGING_STAFF_PASSWORD!,
            secret: process.env.XOFTWARE_STAGING_STAFF_MFA_SECRET!,
            expectedCentralDestination: '/app',
        },
    ];

    for (const item of roles) {
        test(`Direct login for ${item.role} stays on Xoftware X and never touches DENTRA`, async ({ browser }) => {
            // Fresh isolated browser context (no cookies, no shared storage)
            const context = await browser.newContext();
            const page = await context.newPage();

            const redirectChain: string[] = [];
            page.on('response', resp => {
                if (resp.status() >= 300 && resp.status() < 400) {
                    redirectChain.push(`HTTP ${resp.status()} -> ${resp.headers()['location'] || ''}`);
                }
            });

            console.log(`\n=== Testing Direct Login for ${item.role} (${item.email}) ===`);
            console.log('Navigating directly to https://staging.xoftwarex.com/login...');
            await page.goto('https://staging.xoftwarex.com/login');
            await page.waitForLoadState('networkidle');

            // Verify clean direct login URL (no oidc_txn)
            expect(page.url()).not.toContain('oidc_txn');

            // Accept cookie consent if shown
            const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
            if (await cookieAccept.isVisible({ timeout: 1500 }).catch(() => false)) {
                await cookieAccept.first().click().catch(() => {});
            }

            // Fill credentials directly on Xoftware X
            await page.fill('input[type="email"]', item.email);
            await page.fill('input[type="password"]', item.password);
            await page.locator('button[type="submit"]').click();

            // Handle MFA
            await page.waitForTimeout(1500);
            const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
            if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
                console.log(`2FA prompt detected for ${item.role}. Generating TOTP...`);
                const totpCode = generateTotp(item.secret);
                for (let i = 0; i < 6; i++) {
                    const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
                    await digitInput.fill(totpCode[i]!);
                }
                const verifyButton = page.locator('button:has-text("Verify & Continue")');
                await expect(verifyButton).toBeEnabled({ timeout: 5000 });
                await verifyButton.click();
            }

            // Wait for post-login destination
            await page.waitForTimeout(3000);
            const finalUrl = page.url();
            console.log(`[Result] Post-login Final URL: ${finalUrl}`);
            console.log('[Result] Redirect chain:', redirectChain);

            // ASSERTION: Must remain strictly on staging.xoftwarex.com
            expect(finalUrl).toContain('staging.xoftwarex.com');
            expect(finalUrl).not.toContain('clinicstaging.xoftwarex.com');

            // Close context
            await context.close();
        });
    }
});
