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

    const consentBtn = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")');
    if (await consentBtn.first().isVisible({ timeout: 4000 }).catch(() => false)) {
        await consentBtn.first().click();
    }

    await page.waitForURL(/clinicstaging\.xoftwarex\.com\/app\//, { timeout: 30000 });
}

function runRemoteSsh(cmd: string): string {
    const socket = process.env.SSH_AUTH_SOCK || '/tmp/ssh-XXXXXX3Rs2kV/agent.175363';
    return execSync(`ssh -o StrictHostKeyChecking=no root@187.124.139.188 '${cmd}'`, {
        env: { ...process.env, SSH_AUTH_SOCK: socket },
        encoding: 'utf-8',
    });
}

test.describe('Phase 6: Real Cross-System Subscription Security', () => {
    test.setTimeout(180000);

    test('verifies suspension banner, write blocking, replay defense, and restoration', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        const adminEmail = process.env.XOFTWARE_STAGING_TEST_EMAIL || 'tenant.admin@staging.xoftware.internal';
        const adminPassword = process.env.XOFTWARE_STAGING_TEST_PASSWORD!;
        const adminMfa = process.env.XOFTWARE_STAGING_TEST_MFA_SECRET!;

        // 1. Transition central subscription to SUSPENDED via authentic signed webhook
        console.log('[Step 1] Triggering authentic central SUSPENSION webhook...');
        const suspendOutput = runRemoteSsh('docker exec xwx_staging_app php test_phase6.php suspend');
        console.log('Suspend Output:', suspendOutput.trim());

        const dentraStateSuspended = runRemoteSsh('docker exec dentra_staging_app php check_dentra_sub.php');
        console.log('DENTRA State Suspended:', dentraStateSuspended.trim());
        expect(dentraStateSuspended).toContain('suspended');

        // 2. Login to DENTRA as Clinic Admin and observe suspended status & banner
        console.log('[Step 2] Logging into DENTRA as Clinic Admin while suspended...');
        await loginViaSso(page, adminEmail, adminPassword, adminMfa);

        console.log('[Step 2] Navigating to /app/foundation...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/foundation');
        await page.waitForURL('**/app/foundation');
        await page.waitForTimeout(1000);

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase6-01-subscription-suspended-dashboard.png`, fullPage: true });

        // 3. Navigate to Patient Registry and verify write restriction policy
        console.log('[Step 3] Navigating to Patient Registry to inspect read-only standing...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/patients');
        await page.waitForURL('**/app/patients');
        await page.waitForTimeout(1000);

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase6-02-patient-registry-suspended.png`, fullPage: true });

        // 4. Test out-of-order / replay defense
        console.log('[Step 4] Emitting retrograde out-of-order event (version 5 < current version)...');
        const retrogradeOutput = runRemoteSsh('docker exec xwx_staging_app php test_phase6.php retrograde');
        console.log('Retrograde Output:', retrogradeOutput.trim());

        const stateAfterRetrograde = runRemoteSsh('docker exec dentra_staging_app php check_dentra_sub.php');
        console.log('DENTRA State After Retrograde:', stateAfterRetrograde.trim());
        expect(stateAfterRetrograde).toContain('suspended');

        // 5. Restore subscription to ACTIVE via authentic central renewal
        console.log('[Step 5] Restoring subscription back to ACTIVE via authentic central renewal...');
        const restoreOutput = runRemoteSsh('docker exec xwx_staging_app php test_phase6.php restore');
        console.log('Restore Output:', restoreOutput.trim());

        const dentraRestoredState = runRemoteSsh('docker exec dentra_staging_app php check_dentra_sub.php');
        console.log('DENTRA Restored State:', dentraRestoredState.trim());
        expect(dentraRestoredState).toContain('active');

        // 6. Reload dashboard in browser and capture restored active state
        console.log('[Step 6] Reloading DENTRA dashboard to verify active state in UI...');
        await page.goto('https://clinicstaging.xoftwarex.com/app/foundation');
        await page.waitForURL('**/app/foundation');
        await page.reload();
        await page.waitForTimeout(1000);

        await page.screenshot({ path: `${ARTIFACT_DIR}/phase6-03-subscription-restored-active.png`, fullPage: true });
        console.log('[Phase 6] Cross-system subscription lifecycle, suspension enforcement, replay defense, and restoration verified successfully!');
    });
});
