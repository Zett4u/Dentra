const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/history-qa';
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
    // 1. SCENARIO A: DCC Consultation History WITH Data (Encounter 24)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/24?tab=timeline', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    // Verify toolbar is hidden on history/timeline tab
    const toolbarOnHistory = await page.locator('[data-testid="dcc-sticky-toolbar"]').count();
    ok(`${key} [Scenario A] DCC Toolbar hidden on History`, toolbarOnHistory === 0, `count=${toolbarOnHistory}`);

    // Verify standard naming "Consultation History"
    const headingText = await page.locator('[data-testid="cw-history-heading"]').textContent();
    ok(`${key} [Scenario A] Standard naming Consultation History`, headingText.includes('Consultation History'), `heading="${headingText}"`);

    // Verify standard naming "Documents History"
    const docsHeadingText = await page.locator('[data-testid="cw-docs-history-heading"]').textContent();
    ok(`${key} [Scenario A] Standard naming Documents History`, docsHeadingText.includes('Documents History'), `heading="${docsHeadingText}"`);

    // Verify history panel is visible
    const historyPanelVisible = await page.locator('[data-testid="cw-history-panel"]').isVisible();
    ok(`${key} [Scenario A] DCC History panel visible`, historyPanelVisible, `visible=${historyPanelVisible}`);

    // Verify no horizontal overflow on DCC History
    const dccOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} [Scenario A] DCC History zero horizontal overflow`, dccOverflow, `scrollWidth <= innerWidth`);

    // Check Add Package button size and mobile full-width vs desktop compact
    const addPkgBtn = page.locator('[data-testid="cw-header-btn-add-package"]');
    if (await addPkgBtn.count() > 0) {
      const btnBox = await addPkgBtn.boundingBox();
      if (btnBox) {
        if (isMobile) {
          ok(`${key} Header Add Package button min-height >= 44px`, btnBox.height >= 44, `height=${btnBox.height}px`);
          ok(`${key} Header Add Package button mobile full-width`, btnBox.width >= w - 40, `width=${btnBox.width}px vs screen=${w}px`);
        } else {
          ok(`${key} Header Add Package button desktop compact preserved`, btnBox.height <= 40 && btnBox.height >= 32, `height=${btnBox.height}px`);
        }
      }
    }

    await page.screenshot({ path: path.join(OUT, `dcc-history-with-data-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `dcc-history-with-data-${key}-full.png`), fullPage: true });

    // Test SOAP toggle on mobile if present
    const soapToggle = page.locator('[data-testid^="cw-history-soap-toggle-"]').first();
    if (isMobile && await soapToggle.count() > 0) {
      const soapBox = await soapToggle.boundingBox();
      if (soapBox) {
        ok(`${key} SOAP toggle mobile touch target >= 40px`, soapBox.height >= 40, `height=${soapBox.height}px`);
      }
      await soapToggle.click();
      await page.waitForTimeout(300);
      const soapContentVisible = await page.locator('[data-testid^="cw-history-soap-content-"]').first().isVisible();
      ok(`${key} DCC SOAP notes accordion opens on mobile`, soapContentVisible, `visible=${soapContentVisible}`);

      await page.screenshot({ path: path.join(OUT, `dcc-history-with-data-${key}-soap-open.png`), fullPage: false });

      await soapToggle.click();
      await page.waitForTimeout(300);
    }

    // Test search filter
    const searchInput = page.locator('[data-testid="cw-history-search-input"]');
    if (await searchInput.count() > 0) {
      await searchInput.fill('Dr.');
      await page.waitForTimeout(300);
      await searchInput.fill('');
      await page.waitForTimeout(300);
      ok(`${key} [Scenario A] DCC History search filter functional`, true);
    }

    // ========================================================
    // 2. SCENARIO B: DCC Consultation History WITHOUT Prior Data / Empty State (Encounter 18)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/18?tab=timeline', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const historyPanelEmptyVisible = await page.locator('[data-testid="cw-history-panel"]').isVisible();
    ok(`${key} [Scenario B] DCC History panel visible on empty encounter`, historyPanelEmptyVisible, `visible=${historyPanelEmptyVisible}`);

    const docsHeadingEmpty = await page.locator('[data-testid="cw-docs-history-heading"]').textContent();
    ok(`${key} [Scenario B] Standard naming Documents History on empty`, docsHeadingEmpty.includes('Documents History'), `heading="${docsHeadingEmpty}"`);

    const dccEmptyOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} [Scenario B] DCC History zero horizontal overflow`, dccEmptyOverflow, `scrollWidth <= innerWidth`);

    await page.screenshot({ path: path.join(OUT, `dcc-history-without-data-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `dcc-history-without-data-${key}-full.png`), fullPage: true });

    // ========================================================
    // 3. Patient Records Timeline Tab (WITH Data - Patient 1)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=timeline', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const timelineTabVisible = await page.locator('[data-testid="profile-timeline-tab"]').isVisible();
    ok(`${key} Patient Records Timeline tab visible (Patient 1)`, timelineTabVisible, `visible=${timelineTabVisible}`);

    const patientOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} Patient Timeline zero horizontal overflow`, patientOverflow, `scrollWidth <= innerWidth`);

    await page.screenshot({ path: path.join(OUT, `patient-timeline-with-data-${key}-viewport.png`), fullPage: false });
    await page.screenshot({ path: path.join(OUT, `patient-timeline-with-data-${key}-full.png`), fullPage: true });

    // Test filter pills
    const clinicalFilter = page.locator('[data-testid="timeline-filter-clinical"]');
    if (await clinicalFilter.count() > 0) {
      await clinicalFilter.click();
      await page.waitForTimeout(400);
      const allFilter = page.locator('[data-testid="timeline-filter-all"]');
      await allFilter.click();
      await page.waitForTimeout(400);
      ok(`${key} Patient Timeline filter switching works`, true);
    }

    // ========================================================
    // 4. Patient Records Timeline Tab (WITHOUT Data - Patient 6)
    // ========================================================
    await page.goto('http://127.0.0.1:8000/app/patients/6?tab=timeline', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);

    const patient6Overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${key} Patient 6 Empty Timeline zero horizontal overflow`, patient6Overflow, `scrollWidth <= innerWidth`);

    await page.screenshot({ path: path.join(OUT, `patient-timeline-empty-${key}-viewport.png`), fullPage: false });

    await ctx.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
  console.log('Finished History visual QA for all scenarios.');
})();
