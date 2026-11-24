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
  const browser = await chromium.launch({
    headless: true,
    executablePath: fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  // Mobile 390x844
  const mContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const mPage = await mContext.newPage();
  await login(mPage);
  await mPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await mPage.waitForTimeout(1500);
  await mPage.screenshot({ path: path.join(OUT_DIR, '00-billing-mobile-current.png'), fullPage: false });

  // Desktop 1440x900
  const dContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const dPage = await dContext.newPage();
  await login(dPage);
  await dPage.goto('http://127.0.0.1:8000/app/billing', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await dPage.waitForTimeout(1500);
  await dPage.screenshot({ path: path.join(OUT_DIR, '00-billing-desktop-current.png'), fullPage: false });

  await browser.close();
  console.log('✅ Baseline captured successfully');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
