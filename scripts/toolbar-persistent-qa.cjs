const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/toolbar-qa';
if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function main() {
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });

    const viewports = [
        { name: 'desktop-1440', width: 1440, height: 900 },
        { name: 'mobile-390', width: 390, height: 844 },
    ];

    try {
        for (const vp of viewports) {
            console.log(`\n========================================`);
            console.log(`Testing Viewport ${vp.name} (${vp.width}x${vp.height})`);
            console.log(`========================================`);

            const context = await browser.newContext({
                viewport: { width: vp.width, height: vp.height },
                deviceScaleFactor: 2,
            });
            const page = await context.newPage();

            // Login
            await page.goto('http://127.0.0.1:8000/login');
            await page.waitForSelector('[data-testid="dev-login-doctor"]', { timeout: 10000 });
            await page.click('[data-testid="dev-login-doctor"]');
            await page.waitForURL('**/app/**', { timeout: 10000 });

            // 1. DCC Clinical Encounter Workspace
            console.log(`\n--- Verifying DCC Encounter Workspace Toolbar ---`);
            await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1', { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('[data-testid="dcc-sticky-toolbar"]', { timeout: 10000 });
            console.log(`[PASS] DCC Toolbar visible on initial clinical tab (${vp.name})`);
            await page.screenshot({ path: path.join(OUT_DIR, `dcc-clinical-${vp.name}.png`) });

            // Switch to medical-history / history tab
            const historyTab = page.locator('[data-testid="cw-tab-medical-history"]');
            if (await historyTab.count() > 0) {
                await historyTab.click();
                await page.waitForTimeout(500);
                const toolbarInHistory = await page.locator('[data-testid="dcc-sticky-toolbar"]').isVisible();
                console.log(`[${toolbarInHistory ? 'PASS' : 'FAIL'}] DCC Toolbar visible on medical-history tab: ${toolbarInHistory}`);
                await page.screenshot({ path: path.join(OUT_DIR, `dcc-history-${vp.name}.png`) });
            }

            // Switch to timeline / logs tab
            const timelineTab = page.locator('[data-testid="cw-tab-timeline"]');
            if (await timelineTab.count() > 0) {
                await timelineTab.click();
                await page.waitForTimeout(500);
                const toolbarInTimeline = await page.locator('[data-testid="dcc-sticky-toolbar"]').isVisible();
                console.log(`[${toolbarInTimeline ? 'PASS' : 'FAIL'}] DCC Toolbar visible on timeline tab: ${toolbarInTimeline}`);
                await page.screenshot({ path: path.join(OUT_DIR, `dcc-timeline-${vp.name}.png`) });
            }

            // Switch to billing tab
            const billingTab = page.locator('[data-testid="cw-tab-billing"]');
            if (await billingTab.count() > 0) {
                await billingTab.click();
                await page.waitForTimeout(500);
                const toolbarInBilling = await page.locator('[data-testid="dcc-sticky-toolbar"]').isVisible();
                console.log(`[${toolbarInBilling ? 'PASS' : 'FAIL'}] DCC Toolbar visible on billing tab: ${toolbarInBilling}`);
                await page.screenshot({ path: path.join(OUT_DIR, `dcc-billing-${vp.name}.png`) });
            }

            // Switch to packages tab
            const packagesTab = page.locator('[data-testid="cw-tab-packages"]');
            if (await packagesTab.count() > 0) {
                await packagesTab.click();
                await page.waitForTimeout(500);
                const toolbarInPackages = await page.locator('[data-testid="dcc-sticky-toolbar"]').isVisible();
                console.log(`[${toolbarInPackages ? 'PASS' : 'FAIL'}] DCC Toolbar visible on packages tab: ${toolbarInPackages}`);
                await page.screenshot({ path: path.join(OUT_DIR, `dcc-packages-${vp.name}.png`) });
            }

            // 2. Patient Records Workspace
            console.log(`\n--- Verifying Patient Records Workspace Toolbar ---`);
            await page.goto('http://127.0.0.1:8000/app/patients/1', { waitUntil: 'domcontentloaded' });
            await page.waitForSelector('[data-testid="patient-workspace-sticky-toolbar"]', { timeout: 10000 });
            console.log(`[PASS] Patient Records Toolbar visible on Overview tab (${vp.name})`);
            await page.screenshot({ path: path.join(OUT_DIR, `patient-overview-${vp.name}.png`) });

            // Test tabs in Patient Records
            // Mobile uses PatientSectionSelector or tabs
            const tabs = ['ledger', 'package', 'billing', 'timeline'];
            for (const tabKey of tabs) {
                if (vp.width < 768) {
                    // Click section selector trigger if present
                    const selectorTrigger = page.locator('[data-testid="patient-section-selector-trigger"]');
                    if (await selectorTrigger.isVisible()) {
                        await selectorTrigger.click();
                        await page.waitForSelector(`[data-testid="patient-section-option-${tabKey}"]`, { timeout: 5000 });
                        await page.click(`[data-testid="patient-section-option-${tabKey}"]`);
                    } else {
                        const tabBtn = page.locator(`[data-testid="tab-${tabKey}"]`);
                        if (await tabBtn.count() > 0) await tabBtn.click();
                    }
                } else {
                    const tabBtn = page.locator(`[data-testid="tab-${tabKey}"]`);
                    if (await tabBtn.count() > 0) {
                        await tabBtn.click();
                    }
                }
                await page.waitForTimeout(500);
                const toolbarInTab = await page.locator('[data-testid="patient-workspace-sticky-toolbar"]').isVisible();
                console.log(`[${toolbarInTab ? 'PASS' : 'FAIL'}] Patient Records Toolbar visible on ${tabKey} tab: ${toolbarInTab}`);
                await page.screenshot({ path: path.join(OUT_DIR, `patient-${tabKey}-${vp.name}.png`) });
            }

            await context.close();
        }
    } finally {
        await browser.close();
    }
}

main().catch(err => {
    console.error('Fatal error during toolbar visual QA:', err);
    process.exit(1);
});
