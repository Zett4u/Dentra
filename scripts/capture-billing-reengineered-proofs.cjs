const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/billing-reengineering-proofs';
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
  console.log('🚀 Launching Playwright for Billing & POS Reengineering Visual Proofs...');
  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  // =========================================================================
  // 1. STANDARD MOBILE (390x844 - iPhone 14)
  // =========================================================================
  console.log('\n📱 1. Testing Standard Mobile (390x844)...');
  const mContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const mPage = await mContext.newPage();
  await login(mPage);

  // 1a: Initial State (Compact 2x2 KPIs + 2 Full-Width Buttons + All/Partial/Paid/Void + Clean Cards)
  await mPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await mPage.waitForTimeout(1500);
  console.log('  📸 01-billing-mobile-390-initial.png');
  await mPage.screenshot({ path: path.join(OUT_DIR, '01-billing-mobile-390-initial.png'), fullPage: false });

  // 1b: Search Active
  console.log('  📸 02-billing-mobile-390-search-active.png');
  const searchInput = mPage.locator('[data-testid="billing-search-input"]');
  await searchInput.fill('Antonio');
  await mPage.waitForTimeout(500);
  await mPage.screenshot({ path: path.join(OUT_DIR, '02-billing-mobile-390-search-active.png'), fullPage: false });
  await searchInput.fill('');
  await mPage.waitForTimeout(500);

  // 1c: Filters Drawer (Source & Date Range, showing z-[1100] above bottom nav)
  console.log('  📸 03-billing-mobile-390-filters-drawer.png');
  const filtersBtn = mPage.locator('[data-testid="btn-open-mobile-filters"]');
  if ((await filtersBtn.count()) > 0) {
    await filtersBtn.click();
    await mPage.waitForTimeout(800);
    await mPage.screenshot({ path: path.join(OUT_DIR, '03-billing-mobile-390-filters-drawer.png'), fullPage: false });
    const closeFilterBtn = mPage.locator('button[aria-label="Close bottom sheet"], button[aria-label="Close filters"]');
    if ((await closeFilterBtn.count()) > 0) {
      await closeFilterBtn.click();
    } else {
      await mPage.keyboard.press('Escape');
    }
    await mPage.waitForTimeout(500);
  }

  // 1d: Contextual Actions Menu (•••)
  console.log('  📸 04-billing-mobile-390-contextual-menu.png');
  const firstMenuBtn = mPage.locator('[data-testid^="btn-invoice-actions-"]').first();
  if ((await firstMenuBtn.count()) > 0) {
    await firstMenuBtn.click();
    await mPage.waitForTimeout(600);
    await mPage.screenshot({ path: path.join(OUT_DIR, '04-billing-mobile-390-contextual-menu.png'), fullPage: false });
    await mPage.keyboard.press('Escape');
    await mPage.waitForTimeout(500);
  }

  // 1e: Official Receipt Modal Workflow (Invoice Banner & White Print Receipt Button)
  console.log('  📸 05-billing-mobile-390-receipt-modal.png');
  const receiptBtn = mPage.locator('[data-testid^="btn-view-receipt-mobile-"]').first();
  if ((await receiptBtn.count()) > 0) {
    await receiptBtn.click();
    await mPage.waitForTimeout(800);
    await mPage.screenshot({ path: path.join(OUT_DIR, '05-billing-mobile-390-receipt-modal.png'), fullPage: false });
    const closeReceiptBtn = mPage.locator('button[aria-label="Close modal"]');
    if ((await closeReceiptBtn.count()) > 0) {
      await closeReceiptBtn.click();
    } else {
      await mPage.keyboard.press('Escape');
    }
    await mPage.waitForTimeout(500);
  }

  await mContext.close();

  // =========================================================================
  // 2. SMALL MOBILE (360x800 - Android Small)
  // =========================================================================
  console.log('\n📱 2. Testing Small Mobile (360x800)...');
  const sContext = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2 });
  const sPage = await sContext.newPage();
  await login(sPage);
  await sPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await sPage.waitForTimeout(1500);
  console.log('  📸 06-billing-mobile-360-small.png');
  await sPage.screenshot({ path: path.join(OUT_DIR, '06-billing-mobile-360-small.png'), fullPage: false });
  await sContext.close();

  // =========================================================================
  // 3. LARGE MOBILE (430x932 - iPhone 14 Pro Max)
  // =========================================================================
  console.log('\n📱 3. Testing Large Mobile (430x932)...');
  const lContext = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 });
  const lPage = await lContext.newPage();
  await login(lPage);
  await lPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await lPage.waitForTimeout(1500);
  console.log('  📸 07-billing-mobile-430-large.png');
  await lPage.screenshot({ path: path.join(OUT_DIR, '07-billing-mobile-430-large.png'), fullPage: false });
  await lContext.close();

  // =========================================================================
  // 4. TABLET VIEWPORT (768x1024 - iPad Portrait)
  // =========================================================================
  console.log('\n📱 4. Testing Tablet Viewport (768x1024)...');
  const tContext = await browser.newContext({ viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2 });
  const tPage = await tContext.newPage();
  await login(tPage);
  await tPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await tPage.waitForTimeout(1500);
  console.log('  📸 08-billing-tablet-768.png');
  await tPage.screenshot({ path: path.join(OUT_DIR, '08-billing-tablet-768.png'), fullPage: false });
  await tContext.close();

  // =========================================================================
  // 5. DESKTOP VIEWPORT (1440x900)
  // =========================================================================
  console.log('\n🖥️ 5. Testing Desktop Viewport (1440x900)...');
  const dContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const dPage = await dContext.newPage();
  await login(dPage);
  await dPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await dPage.waitForTimeout(1500);
  console.log('  📸 09-billing-desktop-1440.png');
  await dPage.screenshot({ path: path.join(OUT_DIR, '09-billing-desktop-1440.png'), fullPage: false });
  await dContext.close();

  await browser.close();
  console.log('\n🎉 ALL BILLING VISUAL PROOFS CAPTURED SUCCESSFULLY!');
}

run().catch((err) => {
  console.error('❌ Execution error:', err);
  process.exit(1);
});
