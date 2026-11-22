// Wave 2.1 visual QA. Seeds a TAGGED fixture ([QA-W21]) into visit_treatment_ledgers,
// captures screenshots, then ALWAYS deletes the fixture and verifies zero tagged rows remain.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const OUT = process.argv[2] || path.join(__dirname, '../docs/quality-control/wave2_1/after');
fs.mkdirSync(OUT, { recursive: true });
const TAG = '[QA-W21]';
const tinker = (code) => execSync(`docker exec dentra-web php artisan tinker --execute="${code.replace(/"/g, '\\"')}"`, { encoding: 'utf8' });

function seed() {
  const rows = [
    ['16','Composite Restoration',1500,0,1500,'completed',1,1],
    ['21','Oral Prophylaxis (Deep Scaling)',1200,200,500,'in_progress',1,1],
    ['36','Root Canal Therapy - Pulpectomy',4500,0,2000,'in_progress',1,23],
  ].map(([t,f,fee,d,p,st,tdy,v],i)=>`['tenant_id'=>1,'branch_id'=>1,'patient_id'=>1,'doctor_id'=>1,'visit_id'=>${v},'ledger_date'=>'2026-11-22','tooth_number'=>'${t}','finding'=>'${f}','remarks'=>'${TAG}','fee'=>${fee},'discount_amount'=>${d},'paid_amount'=>${p},'previous_balance'=>0,'status'=>'${st}','tdy'=>${tdy},'signed_by_user_id'=>1,'sort_order'=>${i+1},'is_deleted'=>0,'created_at'=>now(),'updated_at'=>now()]`).join(',');
  tinker(`\\DB::table('visit_treatment_ledgers')->insert([${rows}]);`);
}
const cleanup = () => tinker(`echo \\DB::table('visit_treatment_ledgers')->where('remarks','${TAG}')->delete();`);
const remaining = () => tinker(`echo \\DB::table('visit_treatment_ledgers')->where('remarks','${TAG}')->count();`).trim();

const VPS = [[360,800],[390,844],[430,932],[1280,800],[1440,900]];
const metrics = {};

(async () => {
  cleanup(); seed();
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    for (const [w,h] of VPS) {
      const key = `${w}x${h}`; const mobile = w < 768;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await page.goto('http://127.0.0.1:8000/login');
      await page.click('[data-testid="dev-login-doctor"]');
      await page.waitForURL('**/app/**');
      await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="ledger-search-status-row"]');
      await page.waitForTimeout(1200);
      const m = await page.evaluate(() => {
        const r = (sel) => { const e = document.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), h: Math.round(b.height), y: Math.round(b.y), right: Math.round(b.right) }; };
        const vis = (sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
        const tb = document.querySelector('#cwSaveLedgerBtn')?.parentElement;
        return {
          vw: window.innerWidth, docScrollW: document.documentElement.scrollWidth,
          addRow: r('[data-testid="btnCwAddRow"]'), save: r('[data-testid="btnCwSaveNotes"]'), complete: r('[data-testid="btnCwComplete"]'), more: r('[data-testid="btnCwMobileMore"]'),
          addRowVisible: vis('[data-testid="btnCwAddRow"]'), moreVisible: vis('[data-testid="btnCwMobileMore"]'),
          search: r('[data-testid="input-ledger-search"]'), statusSelect: r('[data-testid="select-ledger-status"]'), pillsVisible: vis('[data-testid="ledger-status-pills"]'),
          quick0: vis('[data-testid="btn-quick-add-0"]'), quick1: vis('[data-testid="btn-quick-add-1"]'), quick2: vis('[data-testid="btn-quick-add-2"]'), catalog: r('[data-testid="btn-procedure-catalog"]'),
          rail: (() => { const n = document.querySelector('[role="tablist"][aria-label="Encounter Navigation Tabs"]'); const sc = n?.parentElement; return sc ? { scrollW: sc.scrollWidth, clientW: sc.clientWidth } : null; })(),
          fadeRightOpacity: document.querySelector('[data-testid="cw-tabs-rail-fade-right"]') ? getComputedStyle(document.querySelector('[data-testid="cw-tabs-rail-fade-right"]')).opacity : '0',
          cards: document.querySelectorAll('[data-testid^="ledger-mobile-toggle-"]').length,
          tableVisible: vis('[data-testid="record-screen-table-container"]'),
          tableCols: document.querySelectorAll('[data-testid="record-screen-table-container"] thead th').length,
        };
      });
      metrics[key] = { encounter: m };
      const shot = async (name, loc) => { const f = path.join(OUT, `${key}-${name}.png`); await (loc ? loc.screenshot({ path: f }) : page.screenshot({ path: f })); };
      await shot('encounter-top');
      await shot('tabs', page.locator(mobile ? '[data-testid="cw-m-mobile"]' : '[data-testid="cw-tabs-desktop"]'));
      await page.locator('[data-testid="ledger-search-status-row"]').scrollIntoViewIfNeeded();
      await shot('ledger-controls', page.locator('#cwTreatmentLedgerContainer'));
      if (mobile) {
        await page.locator('[data-testid="ledger-search-status-row"]').evaluate(e => e.scrollIntoView({ block: 'start' }));
        await shot('ledger-viewport');
        // interaction: status selector filters
        await page.selectOption('[data-testid="select-ledger-status"]', 'COMPLETED');
        await page.waitForTimeout(300);
        metrics[key].filterCompletedCards = await page.locator('[data-testid^="ledger-mobile-toggle-"]').count();
        await page.selectOption('[data-testid="select-ledger-status"]', 'ALL');
        // expand first editable row (row 1: in_progress)
        await page.locator('[data-testid="ledger-mobile-toggle-1"]').first().click();
        await page.waitForTimeout(300);
        await shot('ledger-expanded', page.locator('#cwTreatmentLedgerContainer'));
        // open edit form on that row and screenshot it
        const editBtn = page.locator('[data-testid="btn-mobile-edit-row-1"]').first();
        if (await editBtn.count()) {
          await editBtn.click();
          await page.waitForTimeout(300);
          await shot('ledger-editing', page.locator('[data-testid="ledger-mobile-card-1"]').first());
        }
        // catalog opens + lists all procedures
        await page.locator('[data-testid="btn-procedure-catalog"]').click();
        await page.waitForTimeout(800);
        await shot('catalog-open');
        metrics[key].catalogDialogVisible = await page.locator('[role="dialog"], [data-testid*="catalog"]').count();
        await page.keyboard.press('Escape');
        // toolbar More sheet still has Add Row
        await page.locator('[data-testid="btnCwMobileMore"]').click();
        await page.waitForTimeout(500);
        metrics[key].moreSheetHasAddRow = await page.locator('[data-testid="btnCwMobileAddRow"]').count();
        await shot('more-sheet');
        await page.keyboard.press('Escape');
      } else {
        await shot('desktop-ledger', page.locator('#cwTreatmentLedgerContainer'));
        await shot('desktop-fullpage-top');
      }
      // Patient record page
      await page.goto('http://127.0.0.1:8000/app/patients/1', { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('[data-testid="patient-tabs-container"]', { state: 'attached' });
      await page.waitForTimeout(800);
      metrics[key].patientTabs = await page.evaluate(() => { const n = document.querySelector('nav[aria-label="Patient Workspace Sections"]'); const sc = n.parentElement; return { tabs: n.querySelectorAll('button').length, scrollW: sc.scrollWidth, clientW: sc.clientWidth, docScrollW: document.documentElement.scrollWidth, vw: innerWidth }; });
      await shot('patient-tabs', page.locator(mobile ? '[data-testid="patient-m-mobile"]' : '[data-testid="patient-tabs-container"]'));
      await shot('patient-top');
      const ledgerTab = page.locator(mobile ? '[data-testid="patient-m-tab-ledger"]' : '[data-testid="workspace-tab-ledger"]').first();
      if (await ledgerTab.count()) { await ledgerTab.click(); await page.waitForTimeout(1200); await shot('patient-ledger-tab'); }
      await ctx.close();
    }
  } finally {
    await browser.close();
    cleanup();
    metrics.cleanupRemainingTaggedRows = remaining();
    fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify(metrics, null, 2));
    console.log('remaining tagged rows after cleanup:', metrics.cleanupRemainingTaggedRows);
  }
})().catch(e => { console.error(e); process.exit(1); });
