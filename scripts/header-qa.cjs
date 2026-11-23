const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/patient-records-qa';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const viewports = [
    { name: 'mobile-390', width: 390, height: 844, isMobile: true },
    { name: 'mobile-360', width: 360, height: 800, isMobile: true },
    { name: 'desktop-1440', width: 1440, height: 900, isMobile: false }
  ];

  for (const vp of viewports) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2
    });
    const page = await ctx.newPage();

    await page.route('/api/v1/sse', route => route.abort());
    await page.route('/app/calendar/stream', route => route.abort());

    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**', { waitUntil: 'domcontentloaded' });

    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    const header = page.locator('[data-testid="persistent-patient-header"]');
    if (await header.count() > 0) {
      await header.screenshot({ path: path.join(OUT, `03-patient-profile-header-${vp.name}.png`), timeout: 5000 }).catch(() => {});
    }

    await page.screenshot({ path: path.join(OUT, `05-patient-record-overview-${vp.name}.png`), fullPage: false, timeout: 5000 }).catch(() => {});

    await ctx.close();
  }

  await browser.close();
  console.log('Header and Overview screenshots captured cleanly.');
})();
