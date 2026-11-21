const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.join(__dirname, '../docs/quality-control/clinic-admin-consolidation/screenshots');
const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function saveShot(page, filename) {
    const outPath = path.join(OUT_DIR, filename);
    await page.screenshot({ path: outPath, fullPage: false });
    if (fs.existsSync(ARTIFACT_DIR)) {
        fs.copyFileSync(outPath, path.join(ARTIFACT_DIR, filename));
    }
    console.log(`Saved ${filename}`);
}

async function run() {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // 1. Clinic Owner / Admin login
    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="dev-login-org_owner"]', { timeout: 15000 });
    await page.click('[data-testid="dev-login-org_owner"]');
    await page.waitForURL(/\/app\/(foundation|admin)/, { timeout: 15000 });

    await page.goto('http://127.0.0.1:8000/app/admin', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await saveShot(page, '01-admin-overview-sidebar-1440.png');

    // 2. Unified Clinic Packages & Services — Packages tab
    await page.goto('http://127.0.0.1:8000/app/admin/packages-services?tab=packages', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await saveShot(page, '02-packages-services-packages-tab-1440.png');

    // 3. Unified Clinic Packages & Services — Service & Procedure Fee Catalog tab
    await page.click('[data-testid="tab-services"]');
    await page.waitForTimeout(600);
    await saveShot(page, '03-packages-services-catalog-tab-1440.png');

    // 4. Clinic Settings (without Default Clinical Chart View selector or duplicate catalog table)
    await page.goto('http://127.0.0.1:8000/app/admin/settings', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await saveShot(page, '04-clinic-settings-no-chart-selector-1440.png');

    // 5. Doctors & Verification (cleaned columns, no Leaves / Verification Standing / scheduling fields)
    await page.goto('http://127.0.0.1:8000/app/admin/doctors', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await saveShot(page, '05-doctors-verification-cleaned-1440.png');

    // 6. Workforce Schedules (retains scheduling responsibility)
    await page.goto('http://127.0.0.1:8000/app/admin/schedules', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    await saveShot(page, '06-workforce-schedules-1440.png');

    const editScheduleBtn = await page.$('button[data-testid^="btn-configure-schedule-"]');
    if (editScheduleBtn) {
        await editScheduleBtn.click();
        await page.waitForTimeout(600);
        await saveShot(page, '06b-dentist-schedule-modal-1440.png');
        const closeBtn = await page.$('button[aria-label="Close modal"], button:has-text("Cancel")');
        if (closeBtn) await closeBtn.click();
        await page.waitForTimeout(300);
    }

    // 7. Reception account (no Clinic Packages / Clinic Settings in sidebar, Asia/Manila walk-in arrival times)
    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="dev-login-staff"]', { timeout: 15000 });
    await page.click('[data-testid="dev-login-staff"]');
    await page.waitForURL('**/app/staff/dashboard', { timeout: 15000 });
    await page.waitForTimeout(800);
    await saveShot(page, '07-reception-dashboard-manila-time-1440.png');

    // 8. Doctor account (no Clinic Packages / Clinic Settings in sidebar)
    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="dev-login-doctor"]', { timeout: 15000 });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/dcc', { timeout: 15000 });
    await page.waitForTimeout(800);
    await saveShot(page, '08-doctor-dcc-sidebar-1440.png');

    await browser.close();
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
