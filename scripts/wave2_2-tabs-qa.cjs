const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = path.join(__dirname, '../docs/quality-control/wave2_2/after');
fs.mkdirSync(OUT, { recursive: true });

const R = { checks: [] };
const ok = (name, pass, detail) => {
  R.checks.push({ name, pass: !!pass, detail });
  console.log(pass ? 'PASS' : 'FAIL', name, detail ?? '');
};

const MOBILE = [[360, 800], [390, 844], [430, 932]];
const DESKTOP = [[1280, 800], [1440, 900]];
const ENC = ['overview', 'clinical', 'timeline', 'billing', 'packages'];
const PAT = ['overview', 'ledger', 'appointments', 'package', 'billing', 'timeline'];

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  for (const [w, h] of [...MOBILE, ...DESKTOP]) {
    const key = `${w}x${h}`;
    const mobile = w < 768;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto('http://127.0.0.1:8000/login');
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**');

    const shot = async (name, loc) => {
      const f = path.join(OUT, `${key}-${name}.png`);
      await (loc ? loc.screenshot({ path: f }) : page.screenshot({ path: f }));
    };

    // ---------- ENCOUNTER (DCC) ----------
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="cw-tabs-desktop"]', { state: 'attached' });
    await page.waitForTimeout(900);

    if (mobile) {
      const mobBar = page.locator('[data-testid="cw-m-mobile"]');
      await shot('encounter-tabs-initial', mobBar);
      await shot('encounter-top');

      // Verify initial bar shows Overview + Workspace + More (3)
      const ovVis = await page.locator('[data-testid="cw-m-tab-overview"]').isVisible();
      const wsVis = await page.locator('[data-testid="cw-m-tab-clinical"][aria-selected="true"]').isVisible();
      const moreCount = await page.locator('[data-testid="cw-m-more-count"]').innerText();
      ok(`${key} encounter initial Overview + Workspace + More(3)`, ovVis && wsVis && moreCount.trim() === '3', `ov=${ovVis} ws=${wsVis} count=${moreCount}`);

      let prevLen = null;
      for (const t of ENC) {
        await page.locator('[data-testid="cw-m-more"]').click();
        await page.waitForTimeout(450);
        if (t === 'overview') await shot('encounter-more-sheet');
        await page.locator(`[data-testid="cw-m-sheet-${t}"]`).click();
        await page.waitForTimeout(450);
        const sheetGone = (await page.locator('[data-testid="cw-m-sheet"]').count()) === 0;
        const activeVisible = await page.locator(`[data-testid="cw-m-tab-${t}"][aria-selected="true"]`).isVisible();
        const clipped = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-testid^="cw-m-tab-"]')).some(
            (b) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > innerWidth
          )
        );
        const curLen = await page.evaluate(() => document.body.innerText.length);
        const panelChanged = prevLen === null || curLen !== prevLen;
        prevLen = curLen;
        ok(`${key} encounter ${t}: sheet closed + active visible + unclipped`, sheetGone && activeVisible && !clipped && panelChanged, `sheetGone=${sheetGone} active=${activeVisible} clipped=${clipped}`);
        if (t === 'packages' || t === 'timeline') await shot(`encounter-tabs-${t}-active`, mobBar);
      }
      ok(`${key} encounter no page overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '');
    } else {
      const deskVis = await page.locator('[data-testid="cw-tabs-desktop"]').isVisible();
      const mobHidden = !(await page.locator('[data-testid="cw-m-mobile"]').isVisible());
      for (const t of ENC) {
        const b = page.locator(`[data-testid="cw-tab-${t}"]`);
        if (await b.count()) {
          await b.click();
          await page.waitForTimeout(200);
        }
      }
      ok(`${key} desktop encounter tabs unchanged`, deskVis && mobHidden, `desk=${deskVis} mobHidden=${mobHidden}`);
      await shot('encounter-tabs-desktop', page.locator('[data-testid="cw-tabs-desktop"]'));
    }

    // ---------- PATIENT RECORDS ----------
    await page.goto('http://127.0.0.1:8000/app/patients/1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="patient-tabs-container"]', { state: 'attached' });
    await page.waitForTimeout(900);

    if (mobile) {
      const mobBar = page.locator('[data-testid="patient-m-mobile"]');
      await shot('patient-tabs-initial', mobBar);
      await shot('patient-top');

      // Verify initial bar shows Overview + Workspace + More (4)
      const ovVis = await page.locator('[data-testid="patient-m-tab-overview"][aria-selected="true"]').isVisible();
      const wsVis = await page.locator('[data-testid="patient-m-tab-ledger"]').isVisible();
      const moreCount = await page.locator('[data-testid="patient-m-more-count"]').innerText();
      ok(`${key} patient initial Overview + Workspace + More(4)`, ovVis && wsVis && moreCount.trim() === '4', `ov=${ovVis} ws=${wsVis} count=${moreCount}`);

      for (const t of PAT) {
        await page.locator('[data-testid="patient-m-more"]').click();
        await page.waitForTimeout(450);
        if (t === 'overview') await shot('patient-more-sheet');
        await page.locator(`[data-testid="patient-m-sheet-${t}"]`).click();
        await page.waitForTimeout(550);
        const sheetGone = (await page.locator('[data-testid="patient-m-sheet"]').count()) === 0;
        const panel = await page.locator(`main#panel-${t}`).count();
        const activeVisible = await page.locator(`[data-testid="patient-m-tab-${t}"][aria-selected="true"]`).isVisible();
        const clipped = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[data-testid^="patient-m-tab-"]')).some(
            (b) => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > innerWidth
          )
        );
        ok(`${key} patient ${t}: sheet closed + panel + active visible + unclipped`, sheetGone && panel && activeVisible && !clipped, `sheetGone=${sheetGone} panel=${panel} active=${activeVisible} clipped=${clipped}`);
        if (t === 'timeline' || t === 'billing') await shot(`patient-tabs-${t}-active`, mobBar);
      }
      ok(`${key} patient no page overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '');
      await page.locator('[data-testid="patient-m-more"]').click();
      await page.waitForTimeout(400);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      ok(`${key} patient sheet closes on Escape`, (await page.locator('[data-testid="patient-m-sheet"]').count()) === 0, '');
      ok(`${key} bottom nav present`, await page.getByText('Calendar', { exact: true }).last().isVisible(), '');
    } else {
      const vis = await page.locator('[data-testid="patient-tabs-container"]').isVisible();
      const mobHidden = !(await page.locator('[data-testid="patient-m-mobile"]').isVisible());
      let allClick = true;
      for (const t of PAT) {
        await page.locator(`[data-testid="workspace-tab-${t}"]`).click();
        await page.waitForTimeout(200);
        if (!(await page.locator(`main#panel-${t}`).count())) allClick = false;
      }
      ok(`${key} desktop patient tabs unchanged & all selectable`, vis && mobHidden && allClick, `container=${vis} mobileHidden=${mobHidden}`);
      await shot('patient-tabs-desktop', page.locator('[data-testid="patient-tabs-container"]'));
    }

    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(R, null, 2));
  console.log('failed:', R.checks.filter((c) => !c.pass).length, 'of', R.checks.length);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
