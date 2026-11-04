import { test, expect } from '@playwright/test';
import * as crypto from 'crypto';
import { execSync } from 'child_process';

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

    const offset = digest[digest.length - 1] & 0xf;
    const code = ((digest.readUInt32BE(offset) & 0x7fffffff) % 1000000).toString().padStart(6, '0');
    return code;
}

const lastUsedBucketMap = new Map<string, number>();

async function ensureFreshTotpWindow(secret: string) {
    const currentEpochSec = Math.floor(Date.now() / 1000);
    const currentBucket = Math.floor(currentEpochSec / 30);
    const lastBucket = lastUsedBucketMap.get(secret);

    if (lastBucket === currentBucket || (currentEpochSec % 30) >= 27) {
        const waitSec = 30 - (currentEpochSec % 30) + 2;
        console.log(`    [TOTP Guard] Waiting ${waitSec}s for fresh stable window...`);
        await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
    }

    const finalEpochSec = Math.floor(Date.now() / 1000);
    lastUsedBucketMap.set(secret, Math.floor(finalEpochSec / 30));
}

async function handleMfaIfPresent(page: any, secret: string) {
    const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
    if (await cookieAccept.isVisible({ timeout: 1500 }).catch(() => false)) {
        await cookieAccept.first().click().catch(() => {});
    }
    await page.waitForTimeout(1000);
    const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
    if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
        await ensureFreshTotpWindow(secret);
        const code = generateTotp(secret);
        for (let i = 0; i < 6; i++) {
            const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
            await digitInput.fill(code[i]);
        }
        const verifyButton = page.locator('button:has-text("Verify & Continue")');
        await expect(verifyButton).toBeEnabled({ timeout: 5000 });
        if (await cookieAccept.isVisible({ timeout: 500 }).catch(() => false)) {
            await cookieAccept.first().click().catch(() => {});
        }
        await verifyButton.click({ force: true });
        await page.waitForTimeout(2000);

        // Retry once if window rollover occurred
        const errorAlert = page.locator('text=The provided authentication or recovery code is invalid');
        if (await errorAlert.isVisible({ timeout: 1500 }).catch(() => false)) {
            console.log('    [MFA] Invalid code detected; waiting for fresh window and retrying...');
            await ensureFreshTotpWindow(secret);
            const retryCode = generateTotp(secret);
            for (let i = 0; i < 6; i++) {
                const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
                await digitInput.fill(retryCode[i]);
            }
            await verifyButton.click({ force: true });
            await page.waitForTimeout(2000);
        }
    }
}

test.describe('DENTRA V2 Login Boundary & Session Security Suite', () => {
    test.setTimeout(120000);

    test.beforeEach(async () => {
        try {
            if (process.env.SSH_AUTH_SOCK) {
                execSync('ssh -o BatchMode=yes hostinger-dokploy "docker exec xwx_staging_app php artisan cache:clear"', { stdio: 'ignore' });
            }
        } catch { }
    });

    test('Test 1: Opening DENTRA /login does NOT silently start OAuth or redirect to Central', async ({ page }) => {
        const requestsToCentral: string[] = [];
        page.on('request', req => {
            try {
                const host = new URL(req.url()).hostname;
                if (host === 'staging.xoftwarex.com') {
                    requestsToCentral.push(req.url());
                }
            } catch { }
        });

        console.log('[Test 1] Navigating to https://clinicstaging.xoftwarex.com/login...');
        const response = await page.goto('https://clinicstaging.xoftwarex.com/login');
        expect(response?.status()).toBe(200);

        // Verify button exists but no redirect has been triggered
        await expect(page.locator('button:has-text("Sign in with Xoftware X")')).toBeVisible();
        expect(page.url()).toBe('https://clinicstaging.xoftwarex.com/login');
        expect(requestsToCentral).toHaveLength(0);
        console.log('[Test 1] ✓ /login is completely passive. Zero requests made to Central.');
    });

    test('Test 2: Direct Central Login keeps all users on Xoftware X (Zero DENTRA launch)', async ({ browser }) => {
        const testRoles = [
            {
                name: 'Superadmin',
                email: process.env.XOFTWARE_STAGING_SUPERADMIN_EMAIL || 'admin@staging.xoftware.internal',
                password: process.env.XOFTWARE_STAGING_SUPERADMIN_PASSWORD!,
                secret: process.env.XOFTWARE_STAGING_SUPERADMIN_MFA_SECRET!,
                expectedPath: '/app/platform-admins',
            },
            {
                name: 'Doctor',
                email: process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal',
                password: process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!,
                secret: process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!,
                expectedPath: '/app',
            },
        ];

        for (const role of testRoles) {
            const context = await browser.newContext();
            const page = await context.newPage();

            console.log(`[Test 2] Direct login test for ${role.name} on Central...`);
            await page.goto('https://staging.xoftwarex.com/login');
            await page.waitForLoadState('networkidle');

            await page.fill('input[type="email"]', role.email);
            await page.fill('input[type="password"]', role.password);
            await page.locator('button[type="submit"]').click();

            await handleMfaIfPresent(page, role.secret);

            await page.waitForURL(/staging\.xoftwarex\.com\/app/, { timeout: 20000 });
            const finalUrl = page.url();
            console.log(`[Test 2] ${role.name} landed on: ${finalUrl}`);

            expect(finalUrl).toContain('staging.xoftwarex.com');
            expect(finalUrl).not.toContain('clinicstaging.xoftwarex.com');

            await context.close();
        }
        console.log('[Test 2] ✓ Direct Central login remains 100% within Central domain.');
    });

    test('Test 3: Abandoned OAuth session does NOT hijack subsequent direct login in another tab', async ({ browser }) => {
        const context = await browser.newContext();

        // Tab 1: Starts DENTRA SSO
        console.log('[Test 3] Tab 1: Initiating DENTRA SSO...');
        const tab1 = await context.newPage();
        await tab1.goto('https://clinicstaging.xoftwarex.com/login');
        await tab1.locator('button:has-text("Sign in with Xoftware X")').click();
        await tab1.waitForURL(/staging\.xoftwarex\.com\/login\?oidc_txn=/, { timeout: 20000 });
        console.log('[Test 3] Tab 1 landed on IdP with oidc_txn. Abandoning Tab 1...');

        // Tab 2: User opens direct central login
        console.log('[Test 3] Tab 2: Direct navigation to https://staging.xoftwarex.com/login...');
        const tab2 = await context.newPage();
        await tab2.goto('https://staging.xoftwarex.com/login');
        await tab2.waitForLoadState('networkidle');

        const cookieAccept = tab2.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
        if (await cookieAccept.isVisible({ timeout: 1500 }).catch(() => false)) {
            await cookieAccept.first().click().catch(() => {});
        }

        const email = process.env.XOFTWARE_STAGING_TEST_EMAIL || 'tenant.admin@staging.xoftware.internal';
        const password = process.env.XOFTWARE_STAGING_TEST_PASSWORD!;
        const secret = process.env.XOFTWARE_STAGING_TEST_MFA_SECRET!;

        await tab2.fill('input[type="email"]', email);
        await tab2.fill('input[type="password"]', password);
        await tab2.locator('button[type="submit"]').click();

        await handleMfaIfPresent(tab2, secret);

        await tab2.waitForURL(/staging\.xoftwarex\.com\/app/, { timeout: 20000 });
        const tab2Url = tab2.url();
        console.log('[Test 3] Tab 2 final URL:', tab2Url);

        expect(tab2Url).toContain('staging.xoftwarex.com/app');
        expect(tab2Url).not.toContain('clinicstaging.xoftwarex.com');
        console.log('[Test 3] ✓ Abandoned OAuth session in Tab 1 did not hijack Tab 2 direct login.');

        await context.close();
    });

    test('Test 4: Unsolicited / forged callback state is rejected fail-closed with INVALID_OAUTH_STATE', async ({ page }) => {
        console.log('[Test 4] Submitting unsolicited callback with forged state to DENTRA...');
        await page.goto('https://clinicstaging.xoftwarex.com/auth/xoftware-callback?code=forged_code_123&state=unsolicited_attacker_state_999');
        await page.waitForURL('**/login', { timeout: 15000 });

        expect(page.url()).toContain('/login');
        await expect(page.getByText('Authentication Session Timed Out').first()).toBeVisible();
        console.log('[Test 4] ✓ Forged / unsolicited callback state rejected fail-closed.');
    });

    test('Test 5: Explicit DENTRA SSO correctly enforces role-based routing (Admin -> foundation, Doctor -> dcc, Staff -> staff)', async ({ browser }) => {
        const roles = [
            {
                name: 'Doctor',
                email: process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal',
                password: process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!,
                secret: process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!,
                expectedDestination: '/app/dcc',
            },
            {
                name: 'Staff',
                email: process.env.XOFTWARE_STAGING_STAFF_EMAIL || 'staff@staging.xoftware.internal',
                password: process.env.XOFTWARE_STAGING_STAFF_PASSWORD!,
                secret: process.env.XOFTWARE_STAGING_STAFF_MFA_SECRET!,
                expectedDestination: '/app/staff/dashboard',
            },
            {
                name: 'Clinic Admin',
                email: process.env.XOFTWARE_STAGING_TEST_EMAIL || 'tenant.admin@staging.xoftware.internal',
                password: process.env.XOFTWARE_STAGING_TEST_PASSWORD!,
                secret: process.env.XOFTWARE_STAGING_TEST_MFA_SECRET!,
                expectedDestination: '/foundation',
            },
        ];

        for (const r of roles) {
            const context = await browser.newContext();
            const page = await context.newPage();

            console.log(`[Test 5] Initiating explicit SSO for ${r.name}...`);
            await page.goto('https://clinicstaging.xoftwarex.com/login');
            await page.locator('button:has-text("Sign in with Xoftware X")').click();
            await page.waitForURL(/staging\.xoftwarex\.com\/login/, { timeout: 20000 });

            const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
            if (await cookieAccept.isVisible({ timeout: 1500 }).catch(() => false)) {
                await cookieAccept.first().click().catch(() => {});
            }

            await page.fill('input[type="email"]', r.email);
            await page.fill('input[type="password"]', r.password);
            await page.locator('button[type="submit"]').click();

            await handleMfaIfPresent(page, r.secret);

            const consentBtn = page.locator('button:has-text("Authorize"), button:has-text("Allow"), button:has-text("Approve")');
            if (await consentBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
                await consentBtn.click();
            }

            await page.waitForURL(/clinicstaging\.xoftwarex\.com\/(app\/|foundation)/, { timeout: 20000 });
            console.log(`[Test 5] ${r.name} successfully reached: ${page.url()}`);
            expect(page.url()).toContain(r.expectedDestination);

            await context.close();
        }
        console.log('[Test 5] ✓ Role-based dashboard routing strictly validated for all roles.');
    });

    test('Test 6: Clean logout invalidates local session and prevents unauthenticated access', async ({ page }) => {
        // Log in as Doctor
        await page.goto('https://clinicstaging.xoftwarex.com/login');
        await page.locator('button:has-text("Sign in with Xoftware X")').click();
        await page.waitForURL(/staging\.xoftwarex\.com\/login/, { timeout: 20000 });

        const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
        if (await cookieAccept.isVisible({ timeout: 1500 }).catch(() => false)) {
            await cookieAccept.first().click().catch(() => {});
        }

        await page.fill('input[type="email"]', process.env.XOFTWARE_STAGING_DOCTOR_EMAIL || 'doctor@staging.xoftware.internal');
        await page.fill('input[type="password"]', process.env.XOFTWARE_STAGING_DOCTOR_PASSWORD!);
        await page.locator('button[type="submit"]').click();
        await handleMfaIfPresent(page, process.env.XOFTWARE_STAGING_DOCTOR_MFA_SECRET!);

        const consentBtn = page.locator('button:has-text("Authorize"), button:has-text("Allow"), button:has-text("Approve")');
        if (await consentBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            await consentBtn.click();
        }

        await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\/dcc/, { timeout: 20000 });
        expect(page.url()).toContain('/app/dcc');

        // Logout
        console.log('[Test 6] Logging out...');
        await page.goto('https://clinicstaging.xoftwarex.com/logout');
        await page.waitForURL('**/login', { timeout: 15000 });
        await expect(page.getByText('Successfully Signed Out')).toBeVisible();

        // Attempting to visit /app/dcc directly must redirect to /login
        console.log('[Test 6] Attempting back-navigation to /app/dcc while logged out...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/dcc');
        await page.waitForURL('**/login', { timeout: 15000 });
        expect(page.url()).toContain('/login');
        console.log('[Test 6] ✓ Session terminated. Unauthenticated access blocked.');
    });
});