const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/billing-qa';
fs.mkdirSync(OUT, { recursive: true });

const MOBILE = [[360, 800], [390, 844], [430, 932]];
const DESKTOP = [[1280, 800], [1440, 900]];

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const results = { checks: [] };
  const ok = (name, pass, detail = '') => {
    results.checks.push({ name, pass: !!pass, detail });
    console.log(pass ? 'PASS' : 'FAIL', name, detail);
  };

  for (const [w, h] of [...MOBILE, ...DESKTOP]) {
    const key = `${w}x${h}`;
    const isMobile = w < 768;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();

    await page.goto('http://127.0.0.1:8000/login');
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**');

    // ========================================================
    // 1. DCC Encounter Billing Tab (Encounter 24)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/24?tab=billing', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Verify toolbar is hidden on billing tab
    const toolbarOnBilling = await page.locator('[data-testid="dcc-sticky-toolbar"]').count();
    ok(`${key} DCC Toolbar hidden on Billing`, toolbarOnBilling === 0, `count=${toolbarOnBilling}`);

    // Verify Billing tab is loaded
    const billingTabVisible = await page.locator('[data-testid="profile-billing-tab"]').isVisible();
    ok(`${key} DCC Billing tab loaded`, billingTabVisible, `visible=${billingTabVisible}`);

    // Check financial summary presentation
    if (isMobile) {
      const mobileSummaryVisible = await page.locator('[data-testid="cw-billing-mobile-summary"]').isVisible();
      ok(`${key} DCC Mobile Financial Summary visible`, mobileSummaryVisible, `visible=${mobileSummaryVisible}`);

      const mobileRecordsVisible = await page.locator('[data-testid="cw-billing-mobile-records"]').isVisible();
      ok(`${key} DCC Mobile Billing Records visible`, mobileRecordsVisible, `visible=${mobileRecordsVisible}`);
    } else {
      const desktopTableVisible = await page.locator('[data-testid="patient-invoices-table"]').isVisible();
      ok(`${key} DCC Desktop DataTable preserved`, desktopTableVisible, `visible=${desktopTableVisible}`);
    }

    // Verify zero horizontal overflow on DCC Billing
    const dccBillingOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} DCC Billing zero horizontal overflow`, dccBillingOverflow, `scrollWidth <= innerWidth`);

    await page.screenshot({ path: path.join(OUT, `dcc-billing-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `dcc-billing-${key}-full.png`), fullPage: true });

    // Test mobile Receipt breakdown modal if button exists
    if (isMobile) {
      const receiptBtn = page.locator('[data-testid^="btn-view-receipt-mobile-"]').first();
      if (await receiptBtn.count() > 0) {
        await receiptBtn.click();
        await page.waitForTimeout(400);
        const modalVisible = await page.locator('text=Invoice Details').isVisible();
        ok(`${key} DCC Mobile Receipt Breakdown modal opens`, modalVisible, `visible=${modalVisible}`);

        await page.screenshot({ path: path.join(OUT, `dcc-billing-${key}-modal.png`), fullPage: false });

        // Close modal
        await page.locator('button:has-text("Close")').click();
        await page.waitForTimeout(300);
      }
    }

    // ========================================================
    // 2. Patient Records Billing Tab (WITH Data - Patient 1)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=billing', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const patientBillingVisible = await page.locator('[data-testid="profile-billing-tab"]').isVisible();
    ok(`${key} Patient Records Billing tab visible (Patient 1)`, patientBillingVisible, `visible=${patientBillingVisible}`);

    const patientBillingOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} Patient Billing zero horizontal overflow`, patientBillingOverflow, `scrollWidth <= innerWidth`);

    await page.screenshot({ path: path.join(OUT, `patient-billing-with-data-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `patient-billing-with-data-${key}-full.png`), fullPage: true });

    // ========================================================
    // 3. Patient Records Billing Tab (WITHOUT Data - Patient 6 Empty State)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/patients/6?tab=billing', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const patient6Overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} Patient 6 Empty Billing zero horizontal overflow`, patient6Overflow, `scrollWidth <= innerWidth`);

    if (isMobile) {
      const emptyStateVisible = await page.locator('[data-testid="cw-billing-empty-state"]').isVisible();
      ok(`${key} Patient 6 Empty Billing state visible on mobile`, emptyStateVisible, `visible=${emptyStateVisible}`);
    }

    await page.screenshot({ path: path.join(OUT, `patient-billing-empty-${key}-viewport.png`), fullPage: false });

    await ctx.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log('Finished Billing visual QA for all scenarios.');
})();
