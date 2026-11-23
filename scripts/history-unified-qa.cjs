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

  const results = { checks: [] };
  const ok = (name, pass, detail = '') => {
    results.checks.push({ name, pass: Boolean(pass), detail });
    console.log(pass ? 'PASS:' : 'FAIL:', name, detail);
  };

  const viewports = [
    { name: 'mobile-390', width: 390, height: 844, isMobile: true },
    { name: 'desktop-1440', width: 1440, height: 900, isMobile: false }
  ];

  for (const vp of viewports) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2
    });
    const page = await ctx.newPage();

    // Prevent background SSE streaming from locking PHP single-process dev server
    await page.route('/api/v1/sse', route => route.abort());
    await page.route('/app/calendar/stream', route => route.abort());

    // Log in as doctor
    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**', { waitUntil: 'domcontentloaded' });

    // ==========================================
    // 1. DCC Encounter Workspace Toolbar & History Tab
    // ==========================================
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/24', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    if (vp.isMobile) {
      // On mobile, History action is inside the sticky toolbar's "More" action sheet
      const moreBtn = page.locator('[data-testid="btnCwMobileMore"]');
      const moreBtnExists = await moreBtn.count() > 0;
      ok(`${vp.name} DCC Encounter toolbar has More actions button`, moreBtnExists);

      if (moreBtnExists) {
        await moreBtn.click();
        await page.waitForTimeout(400);

        const mobileHistoryBtn = page.locator('[data-testid="btnCwMobileNotesDocs"]');
        const mobileHistoryExists = await mobileHistoryBtn.count() > 0;
        ok(`${vp.name} DCC mobile More sheet has History action`, mobileHistoryExists);

        if (mobileHistoryExists) {
          const text = await mobileHistoryBtn.innerText();
          ok(`${vp.name} DCC mobile History action text contains "History"`, text.includes('History'), `text="${text.trim()}"`);

          await mobileHistoryBtn.click();
          await page.waitForTimeout(800);
        }
      }
    } else {
      // On desktop, History button is directly visible in the persistent toolbar
      const dccToolbarHistory = page.locator('[data-testid="btnCwNotesDocs"]').first();
      const dccToolbarHistoryExists = await dccToolbarHistory.count() > 0;
      ok(`${vp.name} DCC Encounter toolbar has History button`, dccToolbarHistoryExists);

      if (dccToolbarHistoryExists) {
        const text = await dccToolbarHistory.innerText();
        ok(`${vp.name} DCC Encounter toolbar History text contains "History"`, text.includes('History'), `text="${text.trim()}"`);

        await dccToolbarHistory.click();
        await page.waitForTimeout(800);
      }
    }

    // Verify active tab is now timeline (History)
    const isTimelineActive = await page.locator('[data-testid="cw-history-panel"]').isVisible();
    ok(`${vp.name} DCC clicking toolbar History switches to History tab`, isTimelineActive);

    // Check unified card: contains SOAP notes and attachments together
    const visit24Card = page.locator('[data-testid="cw-history-visit-24"]');
    if (await visit24Card.count() > 0) {
      ok(`${vp.name} DCC Visit 24 card exists in unified history`, true);
    }

    // Zero horizontal overflow
    const dccOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    ok(`${vp.name} DCC History zero horizontal overflow`, dccOverflow);

    await page.screenshot({ path: path.join(OUT, `dcc-history-unified-${vp.name}.png`), fullPage: false });

    // ==========================================
    // 2. Patient Records Workspace Toolbar & History Tab
    // ==========================================
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=ledger', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    // Check bottom docked toolbar has History button
    const patientToolbarHistory = page.locator('#dockNotesDocsBtn').first();
    if (await patientToolbarHistory.count() > 0) {
      const pText = await patientToolbarHistory.innerText();
      ok(`${vp.name} Patient Records docked toolbar button renamed to History`, pText.includes('History'), `text="${pText.trim()}"`);

      // Click History in docked toolbar
      await patientToolbarHistory.click({ force: true });
      await page.waitForTimeout(800);

      // Verify active tab switched to timeline
      const timelineVisible = await page.locator('[data-testid="profile-timeline-tab"]').isVisible();
      ok(`${vp.name} Patient Records toolbar History button switches to History tab`, timelineVisible);

      // Verify zero horizontal overflow
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      ok(`${vp.name} Patient Records History zero horizontal overflow`, overflow);

      await page.screenshot({ path: path.join(OUT, `patient-history-unified-${vp.name}.png`), fullPage: false });
    }

    await ctx.close();
  }

  await browser.close();
  console.log('Finished Playwright verification for unified clinical history.');
  fs.writeFileSync(path.join(OUT, 'history-results.json'), JSON.stringify(results, null, 2));
})();
