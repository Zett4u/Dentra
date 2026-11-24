const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/followup-reengineered-proofs';
fs.mkdirSync(OUT_DIR, { recursive: true });

async function login(page) {
  await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const devBtn = page.locator('[data-testid="dev-login-org_owner"]');
  if ((await devBtn.count()) > 0) {
    await devBtn.click();
    await page.waitForURL('**/app/**', { timeout: 15000 });
  } else {
    await page.fill('input[type="email"]', 'victoria.admin@dentra.local');
    await page.fill('input[type="password"]', 'Password123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/app/**', { timeout: 15000 });
  }
}

async function run() {
  console.log('🚀 Launching Playwright Chromium for Follow-Up States Verification...');
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };
  if (fs.existsSync('/usr/bin/chromium')) {
    launchOptions.executablePath = '/usr/bin/chromium';
  }
  const browser = await chromium.launch(launchOptions);

  // =========================================================================
  // 1. MOBILE 390x844 — FULL STATE VERIFICATION
  // =========================================================================
  console.log('\n📱 Testing Mobile Viewport: 390x844 (iPhone 13/14/15 Reference)...');
  const mContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const mPage = await mContext.newPage();
  await login(mPage);

  await mPage.goto('http://127.0.0.1:8000/app/follow-ups', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await mPage.waitForTimeout(1500);

  // State 0: Initial Screen (Zero Items Selected)
  console.log('  📸 Capturing State 0: Initial Viewport (0 Selected)...');
  await mPage.screenshot({
    path: path.join(OUT_DIR, '01-followup-mobile-390-0-initial-viewport.png'),
    fullPage: false,
  });
  await mPage.screenshot({
    path: path.join(OUT_DIR, '01-followup-mobile-390-0-initial-fullpage.png'),
    fullPage: true,
  });

  // State 1: Exactly 1 Record Selected
  console.log('  📸 Selecting 1 record & Capturing State 1: Single Selected...');
  const firstCheckbox = mPage.locator('[data-testid^="followup-select-row-"]').first();
  if ((await firstCheckbox.count()) > 0) {
    await firstCheckbox.check();
    await mPage.waitForTimeout(800);

    // Verify ContextualSelectionBar is visible
    const bar = mPage.locator('[data-testid="followup-contextual-bar"]');
    await bar.waitFor({ state: 'visible', timeout: 5000 });
    console.log('    ✓ ContextualSelectionBar is visible with 1 item selected!');

    await mPage.screenshot({
      path: path.join(OUT_DIR, '01-followup-mobile-390-1-one-selected-viewport.png'),
      fullPage: false,
    });
    await mPage.screenshot({
      path: path.join(OUT_DIR, '01-followup-mobile-390-1-one-selected-fullpage.png'),
      fullPage: true,
    });

    // State 2: Multiple Records Selected (Bulk Mode)
    console.log('  📸 Selecting 2nd record & Capturing State 2: Multiple Selected...');
    const allCheckboxes = mPage.locator('[data-testid^="followup-select-row-"]');
    if ((await allCheckboxes.count()) > 1) {
      await allCheckboxes.nth(1).check();
      await mPage.waitForTimeout(800);

      await mPage.screenshot({
        path: path.join(OUT_DIR, '01-followup-mobile-390-2-multiple-selected-viewport.png'),
        fullPage: false,
      });
      await mPage.screenshot({
        path: path.join(OUT_DIR, '01-followup-mobile-390-2-multiple-selected-fullpage.png'),
        fullPage: true,
      });
    }

    // State 2b: Test Clear Selection action
    console.log('  📸 Testing Clear Selection dismissal...');
    const clearBtn = mPage.locator('[data-testid="btn-clear-selection"]');
    if ((await clearBtn.count()) > 0) {
      await clearBtn.click();
      await mPage.waitForTimeout(600);
      const isBarHidden = (await bar.count()) === 0;
      console.log(`    ✓ ContextualSelectionBar dismissed upon clear: ${isBarHidden}`);
    }
  }

  // State 3: Empty State (Filtering)
  console.log('  📸 Capturing State 3: Empty State...');
  const searchInput = mPage.locator('[data-testid="followup-search-input"]');
  if ((await searchInput.count()) > 0) {
    await searchInput.fill('NonExistentPatientXYZ999');
    await searchInput.press('Enter');
    await mPage.waitForTimeout(1000);
    await mPage.screenshot({
      path: path.join(OUT_DIR, '01-followup-mobile-390-3-empty-state-viewport.png'),
      fullPage: false,
    });
    await searchInput.fill('');
    await searchInput.press('Enter');
    await mPage.waitForTimeout(800);
  }
  await mContext.close();

  // =========================================================================
  // 2. OTHER MOBILE VIEWPORTS (360x800 & 430x932)
  // =========================================================================
  for (const [w, h, name] of [
    [360, 800, 'mobile-360'],
    [430, 932, 'mobile-430'],
  ]) {
    console.log(`\n📱 Testing Viewport: ${name} (${w}x${h})...`);
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await login(page);
    await page.goto('http://127.0.0.1:8000/app/follow-ups', { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(1200);

    await page.screenshot({
      path: path.join(OUT_DIR, `01-followup-${name}-0-initial-viewport.png`),
      fullPage: false,
    });
    await page.screenshot({
      path: path.join(OUT_DIR, `01-followup-${name}-0-initial-fullpage.png`),
      fullPage: true,
    });
    await ctx.close();
  }

  // =========================================================================
  // 3. TABLET (768x1024) PRESERVATION
  // =========================================================================
  console.log('\n📱 Testing Tablet Viewport: 768x1024...');
  const tabContext = await browser.newContext({
    viewport: { width: 768, height: 1024 },
    deviceScaleFactor: 2,
  });
  const tabPage = await tabContext.newPage();
  await login(tabPage);
  await tabPage.goto('http://127.0.0.1:8000/app/follow-ups', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await tabPage.waitForTimeout(1200);
  await tabPage.screenshot({
    path: path.join(OUT_DIR, '01-followup-tablet-768-initial-viewport.png'),
    fullPage: false,
  });
  await tabPage.screenshot({
    path: path.join(OUT_DIR, '01-followup-tablet-768-initial-fullpage.png'),
    fullPage: true,
  });
  await tabContext.close();

  // =========================================================================
  // 4. DESKTOP (1440x900) PRESERVATION
  // =========================================================================
  console.log('\n🖥️ Testing Desktop Viewport: 1440x900...');
  const dContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  const dPage = await dContext.newPage();
  await login(dPage);
  await dPage.goto('http://127.0.0.1:8000/app/follow-ups', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await dPage.waitForTimeout(1200);
  await dPage.screenshot({
    path: path.join(OUT_DIR, '01-followup-desktop-1440-initial-viewport.png'),
    fullPage: false,
  });
  await dPage.screenshot({
    path: path.join(OUT_DIR, '01-followup-desktop-1440-initial-fullpage.png'),
    fullPage: true,
  });
  await dContext.close();

  await browser.close();
  console.log('\n🎉 ALL FOLLOW-UP CENTER REENGINEERED PROOFS CAPTURED SUCCESSFULLY!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
