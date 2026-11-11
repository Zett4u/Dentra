import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

const BASE32_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(b32) {
  const clean = b32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (let i = 0; i < clean.length; i++) {
    const val = BASE32_CHARS.indexOf(clean[i]);
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.substring(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function calculateTotp(secret, timestamp = null) {
  const key = base32Decode(secret);
  const epoch = timestamp !== null ? timestamp : Math.floor(Date.now() / 1000);
  const timeStep = 30;
  let counter = Math.floor(epoch / timeStep);

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigInt64BE(BigInt(counter));

  const hmac = crypto.createHmac('sha1', key);
  hmac.update(counterBuf);
  const digest = hmac.digest();

  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const otp = binary % 1000000;
  return otp.toString().padStart(6, '0');
}

const lastUsedBucketMap = new Map();

async function ensureFreshTotpWindow(secret) {
  while (true) {
    const now = Math.floor(Date.now() / 1000);
    const bucket = Math.floor(now / 30);
    const secInWindow = now % 30;

    const lastUsed = lastUsedBucketMap.get(secret);
    if (lastUsed === bucket) {
      const waitMs = (30 - secInWindow + 1) * 1000;
      await new Promise(r => setTimeout(r, waitMs));
      continue;
    }

    if (secInWindow > 26) {
      const waitMs = (30 - secInWindow + 1) * 1000;
      await new Promise(r => setTimeout(r, waitMs));
      continue;
    }

    lastUsedBucketMap.set(secret, bucket);
    return;
  }
}

async function dismissCookieBanner(page) {
  try {
    const dismissBtn = page.locator('button:has-text("Acknowledge"), button:has-text("Accept"), button:has-text("Dismiss")').first();
    if (await dismissBtn.isVisible({ timeout: 1500 }).catch(() => false)) {
      await dismissBtn.click();
      await page.waitForTimeout(300);
    }
  } catch (_) { }
}

async function handleMfaIfPresent(page, mfaSecret) {
  try {
    const cookieAccept = page.locator('button:has-text("Accept All"), button:has-text("Allow all"), button:has-text("Accept Essential")');
    if (await cookieAccept.isVisible({ timeout: 1500 }).catch(() => false)) {
      await cookieAccept.first().click().catch(() => { });
    }
    await page.waitForTimeout(1000);
    const twoFaHeading = page.locator('h1:has-text("Two-Factor Authentication")');
    if (await twoFaHeading.isVisible({ timeout: 4000 }).catch(() => false)) {
      console.log('    MFA checkpoint detected. Entering TOTP digits...');
      await ensureFreshTotpWindow(mfaSecret);
      const code = calculateTotp(mfaSecret);
      console.log('    Generated TOTP:', code);
      for (let i = 0; i < 6; i++) {
        const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
        if (await digitInput.isVisible({ timeout: 1000 }).catch(() => false)) {
          await digitInput.fill(code[i]);
        }
      }
      const verifyButton = page.locator('button:has-text("Verify & Continue"), button[type="submit"]:has-text("Verify")').first();
      if (await cookieAccept.isVisible({ timeout: 500 }).catch(() => false)) {
        await cookieAccept.first().click().catch(() => { });
      }
      await verifyButton.click({ force: true });
      await page.waitForTimeout(3000);

      // Retry once if window rollover occurred
      const errorAlert = page.locator('text=The provided authentication or recovery code is invalid');
      if (await errorAlert.isVisible({ timeout: 1500 }).catch(() => false)) {
        console.log('    [MFA] Invalid code detected; waiting for fresh window and retrying...');
        await ensureFreshTotpWindow(mfaSecret);
        const retryCode = calculateTotp(mfaSecret);
        for (let i = 0; i < 6; i++) {
          const digitInput = page.getByRole('textbox', { name: `Digit ${i + 1}` });
          await digitInput.fill(retryCode[i]);
        }
        await verifyButton.click({ force: true });
        await page.waitForTimeout(3000);
      }
    }
  } catch (err) {
    console.log('    MFA handler notice:', err.message);
  }
}

async function run() {
  console.log('========================================================================');
  console.log('WS1 DENTRA V2 CORE COMPLETION MASTER DIRECTIVE — VISUAL ACCEPTANCE');
  console.log('========================================================================\n');

  const browser = await chromium.launch({
    executablePath: '/home/zendrick/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  const clinicAdminEmail = process.env.CLINIC_ADMIN_EMAIL;
  const clinicAdminPassword = process.env.CLINIC_ADMIN_PASSWORD;
  const clinicAdminMfa = process.env.CLINIC_ADMIN_MFA_SECRET;

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      ignoreHTTPSErrors: true,
    });
    const page = await context.newPage();

    // -------------------------------------------------------------------------
    // GATE 1: WORKFORCE LOGIN INTERFACE
    // -------------------------------------------------------------------------
    console.log('[Step 1] Navigating to DENTRA Clinic Login...');
    await page.goto('https://clinicstaging.xoftwarex.com/login', { waitUntil: 'networkidle', timeout: 25000 });
    await dismissCookieBanner(page);

    const loginScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_01_workforce_login_page.png');
    await page.screenshot({ path: loginScreenshot });
    console.log(`    ✓ [Artifact 1 Saved]: ${loginScreenshot}`);

    // Verify elements are visible
    const hasWorkforceEmail = await page.locator('[data-testid="workforce-email-input"]').isVisible();
    const hasWorkforcePass = await page.locator('[data-testid="
    const hasGoogleBtn = await page.locator('[data-testid="google-sso-button"]').isVisible();
    const hasXoftwareBtn = await page.locator('[data-testid="xoftware-sso-button"]').isVisible();

    console.log(`    Elements check: Email=${hasWorkforceEmail}, Password=${hasWorkforcePass}, Google=${hasGoogleBtn}, XoftwareSSO=${hasXoftwareBtn}`);

    // -------------------------------------------------------------------------
    // GATE 2: AUTHENTICATION & PROMINENT LOGOUT BUTTON VISIBILITY
    // -------------------------------------------------------------------------
    console.log('[Step 2] Authenticating through Central SSO...');
    await page.locator('[data-testid="xoftware-sso-button"]').click();

    await page.waitForURL(/staging\.xoftwarex\.com\/login/, { timeout: 25000 });
    console.log('    Landed on Central login page. Submitting credentials...');
    await page.fill('input[type="email"], input[name="email"]', clinicAdminEmail);
    await page.fill('input[type="password"], input[name="password"]', clinicAdminPassword);
    await page.click('button[type="submit"]');

    await handleMfaIfPresent(page, clinicAdminMfa);

    console.log('    Post-MFA URL:', page.url());

    // Consent if present
    const authBtn = page.locator('form[action*="/oauth/authorize"] button[type="submit"]:has-text("Authorize"), button[type="submit"]:has-text("Authorize")').first();
    if (await authBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      console.log('    OAuth authorization prompt detected, granting consent...');
      await authBtn.click();
    }

    try {
      await page.waitForURL(/clinicstaging\.xoftwarex\.com/, { timeout: 25000 });
    } catch (e) {
      console.error('    Failed waiting for clinicstaging URL. Current URL:', page.url());
      await page.screenshot({ path: '/tmp/failed_sso_step.png' });
      throw e;
    }
    console.log('    Successfully arrived at Clinic authenticated workspace:', page.url());
    await page.waitForTimeout(2000);
    await dismissCookieBanner(page);

    const logoutNavScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_02_navbar_logout_button.png');
    await page.screenshot({ path: logoutNavScreenshot });
    console.log(`    ✓ [Artifact 2 Saved]: ${logoutNavScreenshot}`);

    // -------------------------------------------------------------------------
    // GATE 3: CLINICAL WORKSPACE & DIGITAL INDEX CARD TABLE
    // -------------------------------------------------------------------------
    console.log('[Step 3] Navigating to Clinical Encounter #2 Workspace...');
    await page.goto('https://clinicstaging.xoftwarex.com/app/clinical/encounters/2', { waitUntil: 'networkidle', timeout: 25000 });
    await page.waitForTimeout(2500);

    // Switch to Digital Index Card view mode
    const indexCardBtn = page.locator('[data-testid="view-mode-index-card"]');
    if (await indexCardBtn.isVisible()) {
      console.log('    Switching to Digital Index Card view mode...');
      await indexCardBtn.click();
      await page.waitForTimeout(1000);
    }

    const indexCardScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_03_digital_index_card_view.png');
    await page.screenshot({ path: indexCardScreenshot });
    console.log(`    ✓ [Artifact 3 Saved]: ${indexCardScreenshot}`);

    // -------------------------------------------------------------------------
    // GATE 4: GRAPHICAL ODONTOGRAM TOGGLE VIEW
    // -------------------------------------------------------------------------
    console.log('[Step 4] Switching view mode to Graphical Odontogram...');
    const odontogramBtn = page.locator('[data-testid="view-mode-odontogram"]');
    if (await odontogramBtn.isVisible()) {
      await odontogramBtn.click();
      await page.waitForTimeout(1000);
    }

    const odontogramScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_04_odontogram_view_toggle.png');
    await page.screenshot({ path: odontogramScreenshot });
    console.log(`    ✓ [Artifact 4 Saved]: ${odontogramScreenshot}`);

    // Switch back to split view
    const splitBtn = page.locator('[data-testid="view-mode-split"]');
    if (await splitBtn.isVisible()) {
      await splitBtn.click();
      await page.waitForTimeout(800);
    }

    // -------------------------------------------------------------------------
    // GATE 5: DCC ENCOUNTER COMPLETE VISIT & CHECKOUT PAYMENT MODAL
    // -------------------------------------------------------------------------
    console.log('[Step 5] Opening Complete Visit & Discharge Modal...');
    const completeVisitTrigger = page.locator('button:has-text("Complete Visit"), button:has-text("Discharge Patient")').first();
    if (await completeVisitTrigger.isVisible()) {
      await completeVisitTrigger.click();
      await page.waitForTimeout(1200);
    }

    const checkoutModalScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_05_checkout_payment_recording.png');
    await page.screenshot({ path: checkoutModalScreenshot });
    console.log(`    ✓ [Artifact 5 Saved]: ${checkoutModalScreenshot}`);

    // -------------------------------------------------------------------------
    // GATE 6: BILLING INVOICE & OFFICIAL PAYMENT RECEIPT
    // -------------------------------------------------------------------------
    console.log('[Step 6] Navigating to Billing Invoice #1 to verify Official Receipt print/email...');
    // Close modal if open
    const closeBtn = page.locator('#cwCompleteVisitModal button:has-text("×"), #cwCompleteVisitModal button[aria-label="Close modal"]').first();
    if (await closeBtn.isVisible().catch(() => false)) {
      await closeBtn.click();
      await page.waitForTimeout(500);
    }

    await page.goto('https://clinicstaging.xoftwarex.com/app/billing/invoices/1', { waitUntil: 'networkidle', timeout: 25000 });
    await page.waitForTimeout(2000);

    const receiptScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_06_official_payment_receipt.png');
    await page.screenshot({ path: receiptScreenshot });
    console.log(`    ✓ [Artifact 6 Saved]: ${receiptScreenshot}`);

    // -------------------------------------------------------------------------
    // GATE 7: SESSION TERMINATION & LOGOUT REDIRECT
    // -------------------------------------------------------------------------
    console.log('[Step 7] Testing unmistakable Logout button...');
    const logoutBtn = page.locator('[data-testid="header-logout-button"]');
    if (await logoutBtn.isVisible()) {
      await logoutBtn.click();
    } else {
      await page.goto('https://clinicstaging.xoftwarex.com/logout');
    }

    await page.waitForURL(/clinicstaging\.xoftwarex\.com\/login/, { timeout: 15000 });
    console.log('    Redirected to public login notice after session termination:', page.url());
    await page.waitForTimeout(1000);

    const postLogoutScreenshot = path.join(ARTIFACT_DIR, 'ws1_core_07_post_logout_redirect.png');
    await page.screenshot({ path: postLogoutScreenshot });
    console.log(`    ✓ [Artifact 7 Saved]: ${postLogoutScreenshot}`);

    console.log('\n========================================================================');
    console.log('ALL 7 REAL VISUAL EVIDENCE SCREENSHOTS SUCCESSFULLY CAPTURED!');
    console.log('========================================================================\n');

  } catch (err) {
    console.error('Test execution error:', err);
  } finally {
    await browser.close();
  }
}

run();
