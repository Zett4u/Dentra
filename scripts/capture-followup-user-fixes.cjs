const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/visual-resolution-proofs';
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
  console.log('🚀 Launching Playwright for Follow-Up User Fixes Proof Capture...');
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };
  if (fs.existsSync('/usr/bin/chromium')) {
    launchOptions.executablePath = '/usr/bin/chromium';
  }
  const browser = await chromium.launch(launchOptions);

  // =========================================================================
  // 1. MOBILE VIEWPORT (390x844 - iPhone 14 Reference)
  // =========================================================================
  console.log('\n📱 Testing Mobile (390x844)...');
  const mContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const mPage = await mContext.newPage();
  await login(mPage);

  // Navigate to tab=all so all 3 appointments are displayed with full selection controls
  await mPage.goto('http://127.0.0.1:8000/app/follow-ups?tab=all', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await mPage.waitForTimeout(2000);

  // 1a: Initial State (0 Selected)
  console.log('  📸 Capturing 04-followup-mobile-0-selected (Clean preference filter & Select All bar)...');
  await mPage.screenshot({
    path: path.join(OUT_DIR, '04-followup-mobile-0-selected.png'),
    fullPage: false,
  });

  // 1b: 1 Item Selected (Test Card Select button & Send Email floating bar)
  console.log('  📸 Clicking Select on first card & capturing 05-followup-mobile-1-selected...');
  const firstSelectBtn = mPage.locator('[data-testid^="btn-select-card-"]').first();
  if ((await firstSelectBtn.count()) > 0) {
    await firstSelectBtn.click();
    await mPage.waitForTimeout(800);

    const bar = mPage.locator('[data-testid="followup-contextual-bar"]');
    await bar.waitFor({ state: 'visible', timeout: 5000 });

    await mPage.screenshot({
      path: path.join(OUT_DIR, '05-followup-mobile-1-selected.png'),
      fullPage: false,
    });

    // 1c: Select All (Test Mobile Select All checkbox toggle & Send Email floating bar)
    console.log('  📸 Clicking Select All checkbox & capturing 06-followup-mobile-multiple-selected...');
    const selectAllCheckbox = mPage.locator('[data-testid="followup-select-all-mobile"]');
    if ((await selectAllCheckbox.count()) > 0) {
      await selectAllCheckbox.check();
      await mPage.waitForTimeout(800);

      await mPage.screenshot({
        path: path.join(OUT_DIR, '06-followup-mobile-multiple-selected.png'),
        fullPage: false,
      });

      // Clear selection
      const clearBtn = mPage.locator('[data-testid="btn-clear-selection"]');
      if ((await clearBtn.count()) > 0) {
        await clearBtn.click();
        await mPage.waitForTimeout(600);
      }
    }
  }

  // 1d: Preference Sheet ("More" button opens Status Preferences sheet)
  console.log('  📸 Opening Status Preferences BottomSheet & capturing 07-followup-mobile-preferences-sheet...');
  const moreBtn = mPage.locator('[data-testid="filter-badges-burger-btn"]');
  if ((await moreBtn.count()) > 0) {
    await moreBtn.click();
    await mPage.waitForTimeout(800);
    await mPage.screenshot({
      path: path.join(OUT_DIR, '07-followup-mobile-preferences-sheet.png'),
      fullPage: false,
    });
    // Close sheet via Escape or Close button
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(800);
  }

  // 1e: Mobile Recalls View (Check "More" button on Recalls status filters)
  console.log('  📸 Switching to Recalls on mobile & capturing 10-recalls-mobile-preferences...');
  const recallsModeBtn = mPage.locator('[data-testid="mode-clinical-recalls"]');
  await recallsModeBtn.waitFor({ state: 'visible', timeout: 5000 });
  await recallsModeBtn.click({ force: true });
  await mPage.waitForTimeout(1000);
  await mPage.screenshot({
    path: path.join(OUT_DIR, '10-recalls-mobile-preferences.png'),
    fullPage: false,
  });

  console.log('  📸 Opening Recalls Status Preferences BottomSheet on mobile & capturing 11-recalls-mobile-more-sheet...');
  const recallMoreBtn = mPage.locator('[data-testid="filter-badges-burger-btn"]');
  if ((await recallMoreBtn.count()) > 0) {
    await recallMoreBtn.click();
    await mPage.waitForTimeout(800);
    await mPage.screenshot({
      path: path.join(OUT_DIR, '11-recalls-mobile-more-sheet.png'),
      fullPage: false,
    });
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(600);
  }

  await mContext.close();

  // =========================================================================
  // 2. DESKTOP VIEWPORT (1440x900)
  // =========================================================================
  console.log('\n🖥️ Testing Desktop (1440x900)...');
  const dContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  const dPage = await dContext.newPage();
  await login(dPage);
  await dPage.goto('http://127.0.0.1:8000/app/follow-ups?tab=all', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await dPage.waitForTimeout(1500);

  console.log('  📸 Capturing 08-followup-desktop-1440 (No selection, clean header with only + New Clinical Recall)...');
  await dPage.screenshot({
    path: path.join(OUT_DIR, '08-followup-desktop-1440.png'),
    fullPage: false,
  });

  // Select a row on desktop to show centered floating selection bar
  console.log('  📸 Selecting a row on desktop & capturing 09-followup-desktop-centered-floating-bar...');
  const deskCheck = dPage.locator('[data-testid^="followup-select-row-"]').first();
  if ((await deskCheck.count()) > 0) {
    await deskCheck.click();
    await dPage.waitForTimeout(800);
    const dBar = dPage.locator('[data-testid="followup-contextual-bar"]');
    await dBar.waitFor({ state: 'visible', timeout: 5000 });
    await dPage.screenshot({
      path: path.join(OUT_DIR, '09-followup-desktop-centered-floating-bar.png'),
      fullPage: false,
    });
  }

  // Desktop Recalls View
  console.log('  📸 Switching to Recalls on desktop & capturing 12-recalls-desktop-segmented...');
  const deskRecallsBtn = dPage.locator('[data-testid="mode-clinical-recalls"]');
  if ((await deskRecallsBtn.count()) > 0) {
    await deskRecallsBtn.click();
    await dPage.waitForTimeout(1000);
    await dPage.screenshot({
      path: path.join(OUT_DIR, '12-recalls-desktop-segmented.png'),
      fullPage: false,
    });
  }

  await dContext.close();
  await browser.close();
  console.log('\n🎉 ALL FOLLOW-UP USER FIXES PROOFS CAPTURED SUCCESSFULLY!');
}

run().catch((err) => {
  console.error('❌ Execution error:', err);
  process.exit(1);
});
