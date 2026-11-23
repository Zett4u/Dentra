const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/patient-records-qa';
fs.mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, isMobile: true },
  { name: '390x844', width: 390, height: 844, isMobile: true },
  { name: '430x932', width: 430, height: 932, isMobile: true },
  { name: '1280x800', width: 1280, height: 800, isMobile: false },
  { name: '1440x900', width: 1440, height: 900, isMobile: false },
];

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const results = { checks: [] };
  const ok = (name, pass, detail = '') => {
    results.checks.push({ name, pass: !!pass, detail });
    console.log(pass ? 'PASS' : 'FAIL', name, detail);
  };

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();

  // Log in as doctor once
  await page.goto('http://127.0.0.1:8000/login');
  await page.click('[data-testid="dev-login-doctor"]');
  await page.waitForURL('**/app/**');

  // =============================================================
  // Patient Records Mobile Navigation & History Parity
  // =============================================================
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    // General overflow check across page
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
    ok(`${vp.name} Patient Overview zero horizontal overflow`, pageOverflow, `scrollWidth <= innerWidth`);

    if (vp.isMobile) {
      // 1. Mobile button strip is visible
      const mobileSelector = await page.locator('[data-testid="patient-mobile-section-selector"]').isVisible();
      ok(`${vp.name} Patient Mobile Section Selector visible`, mobileSelector, `visible=${mobileSelector}`);

      // Verify NO section name card
      const selectorText = await page.locator('[data-testid="patient-mobile-section-selector"]').innerText();
      const hasSectionLabel = selectorText.includes('SECTION') || selectorText.includes('Section •');
      ok(`${vp.name} No Section Name label in selector`, !hasSectionLabel, `text=${selectorText.replace(/\n/g, ' ')}`);

      // Verify button 1 is Overview
      const overviewBtn = page.locator('[data-testid="patient-tab-overview"]');
      ok(`${vp.name} Overview tab button visible`, await overviewBtn.isVisible(), 'Overview button present');

      // Verify More button is present with count badge
      const moreBtn = page.locator('[data-testid="patient-section-trigger"]');
      ok(`${vp.name} More button visible`, await moreBtn.isVisible(), 'More button present');

      if (vp.name === '390x844') {
        await page.screenshot({ path: path.join(OUT, `patient-overview-${vp.name}-viewport.png`) });
      }

      // 2. Open BottomSheet Section Selector
      await moreBtn.click();
      await page.waitForTimeout(400);

      const sheetVisible = await page.locator('[data-testid="patient-sections-sheet"]').isVisible();
      ok(`${vp.name} Patient Sections BottomSheet opens`, sheetVisible, `visible=${sheetVisible}`);

      if (vp.name === '390x844') {
        await page.screenshot({ path: path.join(OUT, `patient-sections-sheet-open-${vp.name}.png`) });
      }

      // 3. Switch to History Tab from BottomSheet
      await page.click('[data-testid="patient-section-item-timeline"]');
      await page.waitForTimeout(600);

      const historyUrl = page.url();
      ok(`${vp.name} Navigation switched to history`, historyUrl.includes('tab=timeline'), `url=${historyUrl}`);

      // Verify History tab is active in the top 3-button strip
      const historyBtn = page.locator('[data-testid="patient-tab-timeline"]');
      const isHistoryActive = (await historyBtn.getAttribute('aria-selected')) === 'true';
      ok(`${vp.name} History button is active in top strip`, isHistoryActive, `aria-selected=${isHistoryActive}`);

      // Verify Consultation History panel
      const historyPanel = page.locator('[data-testid="cw-history-panel"]');
      ok(`${vp.name} Consultation History panel visible`, await historyPanel.isVisible(), 'cw-history-panel visible');

      const historyHeading = await page.locator('[data-testid="cw-history-heading"]').innerText();
      ok(`${vp.name} Consultation History heading matches`, historyHeading.includes('Consultation History'), `heading=${historyHeading}`);

      // Verify Documents History panel
      const docsHeading = page.locator('[data-testid="cw-docs-history-heading"]');
      ok(`${vp.name} Documents History heading visible`, await docsHeading.isVisible(), 'cw-docs-history-heading visible');

      // Test SOAP accordion toggle if visit records exist
      const soapToggle = page.locator('[data-testid^="cw-history-soap-toggle-"]').first();
      if (await soapToggle.count() > 0) {
        await soapToggle.scrollIntoViewIfNeeded();
        await page.waitForTimeout(200);
        await soapToggle.click();
        await page.waitForTimeout(300);
        const soapContent = page.locator('[data-testid^="cw-history-soap-content-"]').first();
        ok(`${vp.name} SOAP Notes accordion expands`, await soapContent.isVisible(), 'soap content visible');
      }

      const historyOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      ok(`${vp.name} Patient History zero horizontal overflow`, historyOverflow, `scrollWidth <= innerWidth`);

      if (vp.name === '390x844') {
        await page.screenshot({ path: path.join(OUT, `patient-history-${vp.name}-viewport.png`) });
        await page.screenshot({ fullPage: true, path: path.join(OUT, `patient-history-${vp.name}-full.png`) });
      }

      // 4. Switch to Invoices Tab via More
      await moreBtn.click();
      await page.waitForTimeout(400);
      await page.click('[data-testid="patient-section-item-billing"]');
      await page.waitForTimeout(600);

      const billingMobileSummary = await page.locator('[data-testid="cw-billing-mobile-summary"]').isVisible();
      ok(`${vp.name} Patient Invoices mobile summary visible`, billingMobileSummary, `visible=${billingMobileSummary}`);

      const billingOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      ok(`${vp.name} Patient Invoices zero horizontal overflow`, billingOverflow, `scrollWidth <= innerWidth`);

      if (vp.name === '390x844') {
        await page.screenshot({ path: path.join(OUT, `patient-invoices-${vp.name}-viewport.png`) });
      }

      // 5. Switch to Packages Tab via More
      await moreBtn.click();
      await page.waitForTimeout(400);
      await page.click('[data-testid="patient-section-item-package"]');
      await page.waitForTimeout(600);

      const packageOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
      ok(`${vp.name} Patient Packages zero horizontal overflow`, packageOverflow, `scrollWidth <= innerWidth`);

      if (vp.name === '390x844') {
        await page.screenshot({ path: path.join(OUT, `patient-packages-${vp.name}-viewport.png`) });
      }
    } else {
      // Desktop View
      const desktopTabsVisible = await page.locator('[data-testid="patient-tabs-container"]').isVisible();
      ok(`${vp.name} Patient Desktop Tabs container visible`, desktopTabsVisible, `visible=${desktopTabsVisible}`);

      const mobileSelectorHidden = !(await page.locator('[data-testid="patient-mobile-section-selector"]').isVisible());
      ok(`${vp.name} Patient Mobile Section Selector hidden on desktop`, mobileSelectorHidden, `hidden=${mobileSelectorHidden}`);

      // Verify Desktop History tab works via desktop tab bar
      const desktopHistoryTab = page.locator('[data-testid="workspace-tab-timeline"]');
      if (await desktopHistoryTab.isVisible()) {
        await desktopHistoryTab.click();
        await page.waitForTimeout(600);
      } else {
        await page.goto('http://127.0.0.1:8000/app/patients/1?tab=timeline', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(800);
      }
      const desktopHistoryPanel = page.locator('[data-testid="cw-history-panel"]');
      ok(`${vp.name} Desktop Consultation History panel visible`, await desktopHistoryPanel.isVisible(), 'desktop history visible');

      if (vp.name === '1440x900') {
        await page.screenshot({ path: path.join(OUT, `patient-history-desktop-${vp.name}.png`) });
      }
    }
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log(`\nQA Complete. Total checks: ${results.checks.length}. Passed: ${results.checks.filter(c => c.pass).length}. Failed: ${results.checks.filter(c => !c.pass).length}.`);
})();
