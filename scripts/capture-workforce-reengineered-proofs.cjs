const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/workforce-mobile-proofs';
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
  console.log('🚀 Launching Playwright for Workforce Management Reengineering Visual Proofs...');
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

  // Navigate to Workforce Management
  await mPage.goto('http://127.0.0.1:8000/app/admin/workforce', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await mPage.waitForTimeout(1500);

  // 1a: Tab 1 - Staff Directory
  console.log('  📸 01-workforce-mobile-390-tab1-staff.png');
  await mPage.screenshot({ path: path.join(OUT_DIR, '01-workforce-mobile-390-tab1-staff.png'), fullPage: false });

  // 1b: Tab 1 - Mobile Filter Sheet
  console.log('  📸 02-workforce-mobile-390-tab1-filter-sheet.png');
  const filterBtn = mPage.locator('[data-testid="btn-open-staff-filters"]');
  if ((await filterBtn.count()) > 0) {
    await filterBtn.click();
    await mPage.waitForTimeout(600);
    await mPage.screenshot({ path: path.join(OUT_DIR, '02-workforce-mobile-390-tab1-filter-sheet.png'), fullPage: false });
    const closeBtn = mPage.locator('button[aria-label="Close filters"], button[aria-label="Close bottom sheet"]');
    if ((await closeBtn.count()) > 0) {
      await closeBtn.click();
    } else {
      await mPage.keyboard.press('Escape');
    }
    await mPage.waitForTimeout(400);
  }

  // 1c: Tab 1 - Member Detail Drawer (Icon X, Clean Title, Cancel / Save)
  console.log('  📸 03-workforce-mobile-390-tab1-member-drawer.png');
  const profileBtn = mPage.locator('[data-testid^="btn-view-member-"]').first();
  if ((await profileBtn.count()) > 0) {
    await profileBtn.click();
    await mPage.waitForTimeout(700);
    await mPage.screenshot({ path: path.join(OUT_DIR, '03-workforce-mobile-390-tab1-member-drawer.png'), fullPage: false });
    const closeDrawerBtn = mPage.locator('button[aria-label="Close drawer"]');
    if ((await closeDrawerBtn.count()) > 0) {
      await closeDrawerBtn.click();
    } else {
      await mPage.keyboard.press('Escape');
    }
    await mPage.waitForTimeout(400);
  }

  // 1d: Tab 2 - Verification
  console.log('  📸 04-workforce-mobile-390-tab2-verification.png');
  await mPage.locator('[data-testid="tab-doctor-profiles"]').click();
  await mPage.waitForTimeout(800);
  await mPage.screenshot({ path: path.join(OUT_DIR, '04-workforce-mobile-390-tab2-verification.png'), fullPage: false });

  // 1d-modal: Tab 2 - Doctor Credentials Modal ("Doctor Credentials" title)
  console.log('  📸 04b-workforce-mobile-390-tab2-credentials-modal.png');
  const reviewBtn = mPage.locator('button:has-text("Review Standing"), button:has-text("View Credentials")').first();
  if ((await reviewBtn.count()) > 0) {
    await reviewBtn.click();
    await mPage.waitForTimeout(700);
    await mPage.screenshot({ path: path.join(OUT_DIR, '04b-workforce-mobile-390-tab2-credentials-modal.png'), fullPage: false });
    const closeCredModal = mPage.locator('button[aria-label="Close modal"]');
    if ((await closeCredModal.count()) > 0) {
      await closeCredModal.click();
    } else {
      await mPage.keyboard.press('Escape');
    }
    await mPage.waitForTimeout(400);
  }

  // 1e: Tab 3 - Schedule
  console.log('  📸 05-workforce-mobile-390-tab3-schedules.png');
  await mPage.locator('[data-testid="tab-workforce-schedules"]').click();
  await mPage.waitForTimeout(800);
  await mPage.screenshot({ path: path.join(OUT_DIR, '05-workforce-mobile-390-tab3-schedules.png'), fullPage: false });

  // 1e-modal: Tab 3 - Schedule Configuration Modal
  console.log('  📸 05b-workforce-mobile-390-tab3-schedule-modal.png');
  const scheduleBtn = mPage.locator('[data-testid^="btn-schedule-"]').first();
  if ((await scheduleBtn.count()) > 0) {
    await scheduleBtn.click();
    await mPage.waitForTimeout(700);
    await mPage.screenshot({ path: path.join(OUT_DIR, '05b-workforce-mobile-390-tab3-schedule-modal.png'), fullPage: false });
    const closeSchedModal = mPage.locator('button[aria-label="Close modal"]');
    if ((await closeSchedModal.count()) > 0) {
      await closeSchedModal.click();
    } else {
      await mPage.keyboard.press('Escape');
    }
    await mPage.waitForTimeout(400);
  }

  // 1f: Tab 4 - Invitations
  console.log('  📸 06-workforce-mobile-390-tab4-invitations.png');
  await mPage.locator('[data-testid="tab-invitations-queue"]').click();
  await mPage.waitForTimeout(800);
  await mPage.screenshot({ path: path.join(OUT_DIR, '06-workforce-mobile-390-tab4-invitations.png'), fullPage: false });

  // 1g: Tab 5 - Branch Matrix (Mobile cards with Assigned / Add)
  console.log('  📸 07-workforce-mobile-390-tab5-matrix.png');
  await mPage.locator('[data-testid="tab-branch-matrix"]').click();
  await mPage.waitForTimeout(800);
  await mPage.screenshot({ path: path.join(OUT_DIR, '07-workforce-mobile-390-tab5-matrix.png'), fullPage: false });

  // 1h: Tab 6 - Roles (Mobile with full-width Download PDF button directly below search bar)
  console.log('  📸 08-workforce-mobile-390-tab6-roles.png');
  await mPage.locator('[data-testid="tab-roles-matrix"]').click();
  await mPage.waitForTimeout(800);
  await mPage.screenshot({ path: path.join(OUT_DIR, '08-workforce-mobile-390-tab6-roles.png'), fullPage: false });

  // 1h-scrolled: Verify sticky first column on mobile
  console.log('  📸 08b-workforce-mobile-390-tab6-roles-scrolled.png');
  await mPage.evaluate(() => {
    const tableContainer = document.querySelector('[data-testid="section-roles-matrix"] .overflow-x-auto');
    if (tableContainer) tableContainer.scrollLeft = 250;
  });
  await mPage.waitForTimeout(500);
  await mPage.screenshot({ path: path.join(OUT_DIR, '08b-workforce-mobile-390-tab6-roles-scrolled.png'), fullPage: false });

  await mContext.close();

  // =========================================================================
  // 2. SMALL MOBILE (360x800 - Galaxy S20 / Small Android)
  // =========================================================================
  console.log('\n📱 2. Testing Small Mobile (360x800)...');
  const sContext = await browser.newContext({
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 2,
  });
  const sPage = await sContext.newPage();
  await login(sPage);
  await sPage.goto('http://127.0.0.1:8000/app/admin/workforce', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await sPage.waitForTimeout(1000);

  console.log('  📸 09-workforce-mobile-360-staff.png');
  await sPage.screenshot({ path: path.join(OUT_DIR, '09-workforce-mobile-360-staff.png'), fullPage: false });

  console.log('  📸 10-workforce-mobile-360-matrix.png');
  await sPage.locator('[data-testid="tab-branch-matrix"]').click();
  await sPage.waitForTimeout(800);
  await sPage.screenshot({ path: path.join(OUT_DIR, '10-workforce-mobile-360-matrix.png'), fullPage: false });

  await sContext.close();

  // =========================================================================
  // 3. LARGE MOBILE (430x932 - iPhone 14 Pro Max)
  // =========================================================================
  console.log('\n📱 3. Testing Large Mobile (430x932)...');
  const lContext = await browser.newContext({
    viewport: { width: 430, height: 932 },
    deviceScaleFactor: 2,
  });
  const lPage = await lContext.newPage();
  await login(lPage);
  await lPage.goto('http://127.0.0.1:8000/app/admin/workforce', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await lPage.waitForTimeout(1000);

  console.log('  📸 11-workforce-mobile-430-staff.png');
  await lPage.screenshot({ path: path.join(OUT_DIR, '11-workforce-mobile-430-staff.png'), fullPage: false });

  console.log('  📸 12-workforce-mobile-430-schedules.png');
  await lPage.locator('[data-testid="tab-workforce-schedules"]').click();
  await lPage.waitForTimeout(800);
  await lPage.screenshot({ path: path.join(OUT_DIR, '12-workforce-mobile-430-schedules.png'), fullPage: false });

  await lContext.close();

  // =========================================================================
  // 4. TABLET (768x1024 - iPad Portrait)
  // =========================================================================
  console.log('\n📱 4. Testing Tablet (768x1024)...');
  const tContext = await browser.newContext({
    viewport: { width: 768, height: 1024 },
    deviceScaleFactor: 2,
  });
  const tPage = await tContext.newPage();
  await login(tPage);
  await tPage.goto('http://127.0.0.1:8000/app/admin/workforce', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await tPage.waitForTimeout(1000);

  console.log('  📸 13-workforce-tablet-768-staff.png');
  await tPage.screenshot({ path: path.join(OUT_DIR, '13-workforce-tablet-768-staff.png'), fullPage: false });

  console.log('  📸 14-workforce-tablet-768-matrix.png');
  await tPage.locator('[data-testid="tab-branch-matrix"]').click();
  await tPage.waitForTimeout(800);
  await tPage.screenshot({ path: path.join(OUT_DIR, '14-workforce-tablet-768-matrix.png'), fullPage: false });

  await tContext.close();

  // =========================================================================
  // 5. DESKTOP (1440x900) - Sticky Column Verification
  // =========================================================================
  console.log('\n💻 5. Testing Desktop (1440x900)...');
  const dContext = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
  });
  const dPage = await dContext.newPage();
  await login(dPage);
  await dPage.goto('http://127.0.0.1:8000/app/admin/workforce', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await dPage.waitForTimeout(1000);

  console.log('  📸 15-workforce-desktop-1440-staff.png');
  await dPage.screenshot({ path: path.join(OUT_DIR, '15-workforce-desktop-1440-staff.png'), fullPage: false });

  console.log('  📸 16-workforce-desktop-1440-matrix-sticky.png');
  await dPage.locator('[data-testid="tab-branch-matrix"]').click();
  await dPage.waitForTimeout(800);
  // Scroll table horizontally to verify sticky employee name column
  await dPage.evaluate(() => {
    const tableContainer = document.querySelector('[data-testid="section-branch-matrix"] .overflow-x-auto');
    if (tableContainer) tableContainer.scrollLeft = 300;
  });
  await dPage.waitForTimeout(500);
  await dPage.screenshot({ path: path.join(OUT_DIR, '16-workforce-desktop-1440-matrix-sticky.png'), fullPage: false });

  console.log('  📸 17-workforce-desktop-1440-roles.png');
  await dPage.locator('[data-testid="tab-roles-matrix"]').click();
  await dPage.waitForTimeout(800);
  await dPage.screenshot({ path: path.join(OUT_DIR, '17-workforce-desktop-1440-roles.png'), fullPage: false });

  await dContext.close();

  await browser.close();
  console.log('\n✅ All Workforce Management visual proofs captured successfully!');
}

run().catch((err) => {
  console.error('❌ Error capturing Workforce proofs:', err);
  process.exit(1);
});
