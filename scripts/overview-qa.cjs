const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/overview-qa';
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

    // 1. DCC Encounter Overview
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1?tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    await page.screenshot({ path: path.join(OUT, `dcc-overview-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `dcc-overview-${key}-full.png`), fullPage: true });

    // Verify toolbar is hidden on overview tab
    const toolbarOnOverview = await page.locator('[data-testid="dcc-sticky-toolbar"]').count();
    ok(`${key} DCC Toolbar hidden on Overview`, toolbarOnOverview === 0, `count=${toolbarOnOverview}`);

    // Switch to workspace tab and verify toolbar is visible
    if (isMobile) {
      await page.locator('[data-testid="cw-m-tab-clinical"]').click();
    } else {
      await page.locator('[data-testid="cw-tab-clinical"]').click();
    }
    await page.waitForTimeout(600);
    const toolbarOnWorkspace = await page.locator('[data-testid="dcc-sticky-toolbar"]').isVisible();
    ok(`${key} DCC Toolbar visible on Workspace`, toolbarOnWorkspace, `visible=${toolbarOnWorkspace}`);

    // Switch back to overview
    if (isMobile) {
      await page.locator('[data-testid="cw-m-tab-overview"]').click();
    } else {
      await page.locator('[data-testid="cw-tab-overview"]').click();
    }
    await page.waitForTimeout(600);

    if (isMobile) {
      // Check mobile financial summary
      const mobFin = await page.locator('[data-testid="cw-overview-mobile-financial"]').isVisible();
      const deskFinHidden = !(await page.locator('[data-testid="cw-overview-financial-cards"]').isVisible());
      ok(`${key} DCC Mobile financial visible & desktop hidden`, mobFin && deskFinHidden, `mob=${mobFin} deskHidden=${deskFinHidden}`);

      // Check immediate visible safety alerts
      const alertsBox = await page.locator('[data-testid="cw-overview-mobile-safety-alerts"]').isVisible();
      ok(`${key} DCC Chairside alerts immediately visible`, alertsBox, `alertsBox=${alertsBox}`);

      // Open alerts bottom sheet
      await page.locator('[data-testid="cw-overview-mobile-safety-alerts"] button:has-text("Edit Alerts")').click();
      await page.waitForTimeout(500);
      const sheetVisible = await page.locator('[data-testid="cw-m-alerts-bottomsheet"]').isVisible();
      ok(`${key} DCC Alerts BottomSheet opens`, sheetVisible, `sheetVisible=${sheetVisible}`);
      await page.screenshot({ path: path.join(OUT, `dcc-overview-${key}-alerts-sheet.png`), fullPage: false });

      // Close bottom sheet
      await page.locator('[data-testid="cw-m-alerts-bottomsheet"] button:has-text("Cancel")').click();
      await page.waitForTimeout(400);
      const sheetClosed = !(await page.locator('[data-testid="cw-m-alerts-bottomsheet"]').isVisible());
      ok(`${key} DCC Alerts BottomSheet closes on Cancel`, sheetClosed, `sheetClosed=${sheetClosed}`);

      // Test package navigation
      const pkgLink = page.locator('button:has-text("Open Package Details")').first();
      if (await pkgLink.isVisible()) {
        await pkgLink.click();
        await page.waitForTimeout(600);
        const pkgActive = await page.locator('[data-testid="cw-m-tab-packages"][aria-selected="true"]').isVisible();
        ok(`${key} DCC Package navigation works`, pkgActive, `pkgActive=${pkgActive}`);
      }
    } else {
      const deskFin = await page.locator('[data-testid="cw-overview-financial-cards"]').isVisible();
      const mobFinHidden = (await page.locator('[data-testid="cw-overview-mobile-financial"]').count()) === 0 || !(await page.locator('[data-testid="cw-overview-mobile-financial"]').isVisible());
      ok(`${key} DCC Desktop financial visible & mobile hidden`, deskFin && mobFinHidden, `desk=${deskFin} mobHidden=${mobFinHidden}`);
    }

    // 2. Patient Records Overview
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    await page.screenshot({ path: path.join(OUT, `patient-overview-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `patient-overview-${key}-full.png`), fullPage: true });

    if (isMobile) {
      const mobFin = await page.locator('[data-testid="profile-overview-mobile-financial"]').isVisible();
      ok(`${key} Patient Mobile financial visible`, mobFin, `mob=${mobFin}`);

      // Test appointment tab navigation from card
      const apptBtn = page.locator('button:has-text("View All Appointments")').first();
      if (await apptBtn.isVisible()) {
        await apptBtn.click();
        await page.waitForTimeout(600);
        const apptPanel = await page.locator('#panel-appointments').isVisible();
        ok(`${key} Patient appointment navigation works`, apptPanel, `apptPanel=${apptPanel}`);
      }
    } else {
      const deskFin = await page.locator('[data-testid="profile-overview-tab"] .grid-cols-5, [data-testid="profile-overview-tab"] .lg\\:grid-cols-5').isVisible();
      ok(`${key} Patient Desktop financial visible`, deskFin, `desk=${deskFin}`);
    }

    await ctx.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log('Finished QA. Total checks:', results.checks.length, 'Failures:', results.checks.filter(c => !c.pass).length);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
