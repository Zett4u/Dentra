const { chromium } = require('playwright');
const path = require('path');

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

async function run() {
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

    console.log('Logging in...');
    await page.goto('http://127.0.0.1:8000/login');
    await page.waitForSelector('[data-testid="dev-login-doctor"]');
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/dcc');
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/105');
    await page.waitForSelector('#dccStickyToolbar');

    // 1. Check Appointment button does NOT exist
    const apptBtn = await page.$('button:has-text("Appointment")');
    console.log('Appointment button present?', apptBtn !== null);

    // 2. Check remarks notes input does NOT exist
    const remarksInput = await page.$('input[placeholder*="Remarks / notes"]');
    console.log('Remarks input present?', remarksInput !== null);

    // 3. Capture with sidebar OPEN (default)
    await page.waitForTimeout(500);
    const mainBoxOpen = await page.locator('#main-clinical-workspace').boundingBox();
    const toolbarBoxOpen = await page.locator('#dccStickyToolbar > div:first-child').boundingBox();
    console.log('Main Panel Open:', mainBoxOpen);
    console.log('Toolbar Open:', toolbarBoxOpen);

    const mainCenterOpen = mainBoxOpen.x + mainBoxOpen.width / 2;
    const toolbarCenterOpen = toolbarBoxOpen.x + toolbarBoxOpen.width / 2;
    console.log('Center Delta (Open):', Math.abs(mainCenterOpen - toolbarCenterOpen));

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'toolbar-sidebar-open-1440.png') });
    console.log('Saved toolbar-sidebar-open-1440.png');

    // 4. Toggle sidebar to COLLAPSE it
    const toggleBtn = page.locator('#clinic-sidebar-nav button[aria-label*="collapse" i], #clinic-sidebar-nav button:has(.bi-chevron-left), #clinic-sidebar-nav button').first();
    // Or click toggle button in header / sidebar
    const collapseTrigger = await page.$('[aria-label="Collapse sidebar"]') || await page.$('#clinic-sidebar-nav button');
    if (collapseTrigger) {
        await collapseTrigger.click();
        await page.waitForTimeout(500);
    }

    const mainBoxClosed = await page.locator('#main-clinical-workspace').boundingBox();
    const toolbarBoxClosed = await page.locator('#dccStickyToolbar > div:first-child').boundingBox();
    console.log('Main Panel Closed:', mainBoxClosed);
    console.log('Toolbar Closed:', toolbarBoxClosed);

    const mainCenterClosed = mainBoxClosed.x + mainBoxClosed.width / 2;
    const toolbarCenterClosed = toolbarBoxClosed.x + toolbarBoxClosed.width / 2;
    console.log('Center Delta (Closed):', Math.abs(mainCenterClosed - toolbarCenterClosed));

    await page.screenshot({ path: path.join(ARTIFACT_DIR, 'toolbar-sidebar-closed-1440.png') });
    console.log('Saved toolbar-sidebar-closed-1440.png');

    await browser.close();
}

run().catch(err => {
    console.error(err);
    process.exit(1);
});
