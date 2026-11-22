const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/investigation';

async function main() {
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    });

    const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    // Login as doctor
    await page.goto('http://127.0.0.1:8000/login');
    await page.waitForSelector('[data-testid="dev-login-doctor"]', { timeout: 10000 });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**', { timeout: 10000 });

    // Navigate to Patient 1
    await page.goto('http://127.0.0.1:8000/app/patients/1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('nav[aria-label="Patient Workspace Sections"]', { timeout: 10000 });
    await page.waitForTimeout(800);

    // Screenshot patient navigation tabs
    const patientTabs = page.locator('nav[aria-label="Patient Workspace Sections"]');
    await patientTabs.screenshot({ path: path.join(OUT_DIR, 'patient-1-tabs-390.png') });

    // Switch to Treatment Ledger tab
    const ledgerTabBtn = page.locator('[data-testid="workspace-tab-treatment-ledger"], button:has-text("Treatment Ledger")').first();
    if (await ledgerTabBtn.count() > 0) {
        await ledgerTabBtn.click();
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(OUT_DIR, 'patient-1-ledger-tab-390.png'), fullPage: true });
    }

    const tabMetrics = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Patient Workspace Sections"]');
        if (!nav) return { error: 'nav not found' };
        const buttons = Array.from(nav.querySelectorAll('button')).map(btn => ({
            text: btn.innerText.trim().replace(/\n/g, ' '),
            width: Math.round(btn.getBoundingClientRect().width)
        }));
        return {
            scrollWidth: nav.scrollWidth,
            clientWidth: nav.clientWidth,
            buttons
        };
    });

    console.log('Patient Tab Metrics:', JSON.stringify(tabMetrics, null, 2));
    await browser.close();
}

main().catch(console.error);
