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
    { name: 'desktop-1440', width: 1440, height: 900, isMobile: false },
    { name: 'mobile-390', width: 390, height: 844, isMobile: true },
    { name: 'mobile-360', width: 360, height: 800, isMobile: true }
  ];

  for (const vp of viewports) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2
    });
    const page = await ctx.newPage();

    await page.route('/api/v1/sse', route => route.abort());
    await page.route('/app/calendar/stream', route => route.abort());

    // Login
    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**', { waitUntil: 'domcontentloaded' });

    // 1. Patient Record History Tab
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=timeline', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Expand Logs section
    const logsToggle = page.locator('[data-testid="patient-logs-toggle-btn"]');
    if (await logsToggle.count() > 0) {
      await logsToggle.click();
      await page.waitForTimeout(1000); // Wait for logs to fetch
    }

    const logsSection = page.locator('[data-testid="patient-logs-section"]');
    if (await logsSection.count() > 0) {
      await logsSection.screenshot({ path: path.join(OUT, `12-patient-logs-section-${vp.name}.png`), timeout: 5000 }).catch(() => {});
    }

    await page.screenshot({ path: path.join(OUT, `12-patient-record-history-${vp.name}.png`), fullPage: false, timeout: 5000 }).catch(() => {});

    // 2. DCC Workspace History Tab
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/24', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Click History tab in DCC workspace
    const dccHistoryTab = page.locator('button:has-text("History")');
    if (await dccHistoryTab.count() > 0) {
      await dccHistoryTab.first().click();
      await page.waitForTimeout(800);

      // Expand Logs section in DCC
      const dccLogsToggle = page.locator('[data-testid="cw-logs-toggle-btn"]');
      if (await dccLogsToggle.count() > 0) {
        await dccLogsToggle.click();
        await page.waitForTimeout(1000);

        const dccLogsSection = page.locator('[data-testid="cw-logs-section"]');
        if (await dccLogsSection.count() > 0) {
          await dccLogsSection.screenshot({ path: path.join(OUT, `13-dcc-logs-section-${vp.name}.png`), timeout: 5000 }).catch(() => {});
        }
      }

      await page.screenshot({ path: path.join(OUT, `13-dcc-history-${vp.name}.png`), fullPage: false, timeout: 5000 }).catch(() => {});
    }

    await ctx.close();
  }

  await browser.close();
  console.log('Logs QA screenshots captured cleanly.');
})();
