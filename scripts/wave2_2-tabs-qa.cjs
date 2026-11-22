const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');
const OUT = path.join(__dirname, '../docs/quality-control/wave2_2/after'); fs.mkdirSync(OUT, { recursive: true });
const R = { checks: [] };
const ok = (name, pass, detail) => { R.checks.push({ name, pass: !!pass, detail }); console.log(pass ? 'PASS' : 'FAIL', name, detail ?? ''); };
const MOBILE = [[360,800],[390,844],[430,932]], DESKTOP = [[1280,800],[1440,900]];
const ENC = ['clinical','overview','timeline','billing','packages'];
const PAT = ['overview','appointments','package','ledger','billing','timeline'];

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  for (const [w,h] of [...MOBILE, ...DESKTOP]) {
    const key = `${w}x${h}`, mobile = w < 768;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('http://127.0.0.1:8000/login'); await page.click('[data-testid="dev-login-doctor"]'); await page.waitForURL('**/app/**');
    const shot = async (name, loc) => { const f = path.join(OUT, `${key}-${name}.png`); await (loc ? loc.screenshot({ path: f }) : page.screenshot({ path: f })); };

    // ---------- ENCOUNTER ----------
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="cw-tabs-rail"]'); await page.waitForTimeout(1000);
    const rail = page.locator('[data-testid="cw-tabs-rail"]');
    await shot('encounter-tabs-initial', rail); await shot('encounter-top');
    let prevTxt = null;
    for (const t of ENC) {
      const btn = page.locator(`[data-testid="cw-tab-${t}"]`);
      if (!(await btn.count())) { ok(`${key} encounter tab ${t} exists`, false); continue; }
      if (mobile && await page.locator('[data-testid="btnCwMobileMore"]').count()) { /* sheet closed */ }
      // reach: if arrows needed, use next arrow until visible
      for (let i = 0; i < 4; i++) {
        const vis = await btn.evaluate((b) => { const sc = b.closest('.overflow-x-auto'); const r = b.getBoundingClientRect(), s = sc.getBoundingClientRect(); return r.left >= s.left - 1 && r.right <= s.right + 1; });
        if (vis) break;
        const next = page.locator('[data-testid="cw-tabs-rail-next"]');
        if (await next.isVisible()) { await next.click(); await page.waitForTimeout(400); } else break;
      }
      await btn.click(); await page.waitForTimeout(350);
      const sel = await btn.getAttribute('aria-selected');
      const txt = await page.evaluate(() => document.body.innerText.length); const panelOk = (prevTxt === null || txt !== prevTxt) ? 1 : 0; prevTxt = txt;
      const fullyVisible = await btn.evaluate((b) => { const sc = b.closest('.overflow-x-auto'); const r = b.getBoundingClientRect(), s = sc.getBoundingClientRect(); return r.left >= s.left - 1 && r.right <= s.right + 1 && b.scrollWidth <= b.clientWidth + 1; });
      ok(`${key} encounter ${t}: selected + panel + label unclipped`, sel === 'true' && panelOk && (fullyVisible || !mobile), `sel=${sel} panel=${panelOk} visible=${fullyVisible}`);
      if (mobile && (t === 'packages' || t === 'timeline')) await shot(`encounter-tabs-${t}-active`, rail);
    }
    ok(`${key} encounter no page overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '');
    if (mobile) { const arrowsNeeded = await page.evaluate(() => { const sc = document.querySelector('[data-testid="cw-tabs-rail"] .overflow-x-auto'); return sc.scrollWidth > sc.clientWidth + 2; }); R[`${key}_encounterRailOverflows`] = arrowsNeeded; }

    // ---------- PATIENT ----------
    await page.goto('http://127.0.0.1:8000/app/patients/1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="patient-tabs-container"]', { state: 'attached' }); await page.waitForTimeout(900);
    if (mobile) {
      await shot('patient-tabs-initial', page.locator('[data-testid="patient-tabs-mobile"]'));
      await shot('patient-top');
      for (const t of PAT) {
        await page.locator('[data-testid="patient-tabs-more"]').click(); await page.waitForTimeout(600);
        if (t === 'overview') await shot('patient-more-sheet');
        await page.locator(`[data-testid="patient-sheet-tab-${t}"]`).click(); await page.waitForTimeout(700);
        const sheetGone = (await page.locator('[data-testid="patient-tabs-sheet"]').count()) === 0;
        const panel = await page.locator(`main#panel-${t}`).count();
        const activeVisible = await page.locator(`[data-testid="workspace-tab-m-${t}"][aria-selected="true"]`).isVisible();
        const clipped = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid^="workspace-tab-m-"]')).some(b => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > innerWidth));
        ok(`${key} patient ${t}: sheet closed + panel + active visible + unclipped`, sheetGone && panel && activeVisible && !clipped, `sheetGone=${sheetGone} panel=${panel} active=${activeVisible} clipped=${clipped}`);
        if (t === 'timeline' || t === 'billing') await shot(`patient-tabs-${t}-active`, page.locator('[data-testid="patient-tabs-mobile"]'));
      }
      ok(`${key} patient no page overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '');
      // bottom sheet Escape + bottom nav intact
      await page.locator('[data-testid="patient-tabs-more"]').click(); await page.waitForTimeout(500); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      ok(`${key} patient sheet closes on Escape`, (await page.locator('[data-testid="patient-tabs-sheet"]').count()) === 0, '');
      ok(`${key} bottom nav present`, await page.getByText('Calendar', { exact: true }).last().isVisible(), '');
    } else {
      const vis = await page.locator('[data-testid="patient-tabs-container"]').isVisible();
      const mobHidden = !(await page.locator('[data-testid="patient-tabs-mobile"]').isVisible());
      let allClick = true;
      for (const t of PAT) { await page.locator(`[data-testid="workspace-tab-${t}"]`).click(); await page.waitForTimeout(250); if (!(await page.locator(`main#panel-${t}`).count())) allClick = false; }
      ok(`${key} desktop patient tabs unchanged & all selectable`, vis && mobHidden && allClick, `container=${vis} mobileHidden=${mobHidden}`);
      await shot('patient-tabs-desktop', page.locator('[data-testid="patient-tabs-container"]'));
      await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('[data-testid="cw-tabs-rail"]');
      ok(`${key} desktop encounter arrows hidden`, !(await page.locator('[data-testid="cw-tabs-rail-next"]').isVisible()), '');
      await shot('encounter-tabs-desktop', page.locator('[data-testid="cw-tabs-rail"]'));
    }
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(R, null, 2));
  console.log('failed:', R.checks.filter(c => !c.pass).length, 'of', R.checks.length);
})().catch(e => { console.error(e); process.exit(1); });
