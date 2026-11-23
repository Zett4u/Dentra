const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/packages-qa';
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
    // 1. DCC Encounter Packages Tab (WITH ACTIVE PACKAGE - Encounter 1)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1?tab=packages', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Verify toolbar is hidden on packages tab
    const toolbarOnPackages = await page.locator('[data-testid="dcc-sticky-toolbar"]').count();
    ok(`${key} DCC Toolbar hidden on Packages`, toolbarOnPackages === 0, `count=${toolbarOnPackages}`);

    // Verify package card is loaded
    const packageCardVisible = await page.locator('[data-testid="cw-package-card"]').isVisible();
    ok(`${key} DCC Package active card loaded`, packageCardVisible, `visible=${packageCardVisible}`);

    if (isMobile) {
      // Mobile summary visible
      const mobileSummary = await page.locator('[data-testid="cw-package-mobile-summary"]').isVisible();
      ok(`${key} DCC Mobile Financial Summary visible`, mobileSummary, `visible=${mobileSummary}`);

      // Progress bar visible
      const progressBar = await page.locator('[data-testid="cw-package-progress-bar"]').isVisible();
      ok(`${key} DCC Mobile Progress Bar visible`, progressBar, `visible=${progressBar}`);

      // Mobile payment records visible
      const mobilePayments = await page.locator('[data-testid="cw-package-mobile-payments"]').isVisible();
      ok(`${key} DCC Mobile Payment Records visible`, mobilePayments, `visible=${mobilePayments}`);

      // Desktop table hidden on mobile
      const desktopTableHidden = !(await page.locator('[data-testid="cw-package-desktop-table"]').isVisible());
      ok(`${key} DCC Desktop Table hidden on mobile`, desktopTableHidden, `hidden=${desktopTableHidden}`);
    } else {
      // Desktop elements visible
      const desktopMetrics = await page.locator('[data-testid="cw-package-desktop-metrics"]').isVisible();
      ok(`${key} DCC Desktop Metrics preserved`, desktopMetrics, `visible=${desktopMetrics}`);

      const desktopTable = await page.locator('[data-testid="cw-package-desktop-table"]').isVisible();
      ok(`${key} DCC Desktop Table preserved`, desktopTable, `visible=${desktopTable}`);

      const mobileSummaryHidden = !(await page.locator('[data-testid="cw-package-mobile-summary"]').isVisible());
      ok(`${key} DCC Mobile Summary hidden on desktop`, mobileSummaryHidden, `hidden=${mobileSummaryHidden}`);
    }

    // Zero horizontal overflow check
    const overflowDcc = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    ok(`${key} DCC Package active zero horizontal overflow`, overflowDcc, `scrollWidth <= innerWidth`);

    await page.screenshot({ path: path.join(OUT, `dcc-package-active-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `dcc-package-active-${key}-full.png`), fullPage: true });

    // Test mobile Record Payment modal if button exists
    if (isMobile) {
      const payBtn = page.locator('[data-testid="btn-enter-package-payment"]').first();
      if (await payBtn.count() > 0) {
        await payBtn.click();
        await page.waitForTimeout(400);
        const modalVisible = await page.locator('[data-testid="modal-package-payment"]').isVisible();
        ok(`${key} DCC Mobile Record Payment modal opens`, modalVisible, `visible=${modalVisible}`);

        await page.screenshot({ path: path.join(OUT, `dcc-package-active-${key}-modal.png`), fullPage: false });

        // Close modal
        await page.locator('button[aria-label="Close modal"]').click();
        await page.waitForTimeout(300);
      }
    }

    // ========================================================
    // 2. DCC Encounter Packages Tab (EMPTY STATE - Encounter 24)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/24?tab=packages', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const emptyDccOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    ok(`${key} DCC Empty Package zero horizontal overflow`, emptyDccOverflow, `scrollWidth <= innerWidth`);

    const emptyStateVisible = await page.locator('[data-testid="package-empty-state"]').isVisible();
    ok(`${key} DCC Empty Package state visible`, emptyStateVisible, `visible=${emptyStateVisible}`);

    await page.screenshot({ path: path.join(OUT, `dcc-package-empty-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `dcc-package-empty-${key}-full.png`), fullPage: true });

    // ========================================================
    // 3. Patient Records Packages Tab (WITH ACTIVE PACKAGE - Patient 1)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=package', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const patientActiveOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    ok(`${key} Patient Records Active Package zero horizontal overflow`, patientActiveOverflow, `scrollWidth <= innerWidth`);

    const patientActiveCard = await page.locator('[data-testid="cw-package-card"]').isVisible();
    ok(`${key} Patient Records Active Package card visible`, patientActiveCard, `visible=${patientActiveCard}`);

    await page.screenshot({ path: path.join(OUT, `patient-package-active-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `patient-package-active-${key}-full.png`), fullPage: true });

    // ========================================================
    // 4. Patient Records Packages Tab (EMPTY STATE - Patient 6)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/patients/6?tab=package', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const patientEmptyOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    ok(`${key} Patient Records Empty Package zero horizontal overflow`, patientEmptyOverflow, `scrollWidth <= innerWidth`);

    const patientEmptyState = await page.locator('[data-testid="package-empty-state"]').isVisible();
    ok(`${key} Patient Records Empty Package state visible`, patientEmptyState, `visible=${patientEmptyState}`);

    await page.screenshot({ path: path.join(OUT, `patient-package-empty-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `patient-package-empty-${key}-full.png`), fullPage: true });

    await ctx.close();
  }

  await browser.close();

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log('Finished Packages visual QA for all scenarios.');
})();
