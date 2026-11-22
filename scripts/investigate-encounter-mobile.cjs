const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/investigation';
if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function main() {
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
    });

    const viewports = [
        { name: '360x800-android', width: 360, height: 800 },
        { name: '390x844-iphone14', width: 390, height: 844 },
        { name: '430x932-promax', width: 430, height: 932 },
    ];

    const reports = {};

    for (const vp of viewports) {
        console.log(`\n=== Testing Viewport ${vp.name} (${vp.width}x${vp.height}) on /app/clinical/encounters/1 ===`);
        const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
            deviceScaleFactor: 2,
        });
        const page = await context.newPage();

        // Login as doctor
        await page.goto('http://127.0.0.1:8000/login');
        await page.waitForSelector('[data-testid="dev-login-doctor"]', { timeout: 10000 });
        await page.click('[data-testid="dev-login-doctor"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });

        // Navigate to Encounter 1
        await page.goto('http://127.0.0.1:8000/app/clinical/encounters/1', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[role="tablist"][aria-label="Encounter Navigation Tabs"]', { timeout: 10000 });
        await page.waitForTimeout(1000);

        // 1. Full encounter page screenshot
        const fullPagePath = path.join(OUT_DIR, `${vp.name}-full-encounter.png`);
        await page.screenshot({ path: fullPagePath, fullPage: true });
        console.log(`Saved: ${fullPagePath}`);

        // 2. Navigation tabs element screenshot & metrics
        const tabsNav = page.locator('[role="tablist"][aria-label="Encounter Navigation Tabs"]');
        const tabsPath = path.join(OUT_DIR, `${vp.name}-tabs.png`);
        await tabsNav.screenshot({ path: tabsPath });
        console.log(`Saved: ${tabsPath}`);

        const tabMetrics = await page.evaluate(() => {
            const nav = document.querySelector('[role="tablist"][aria-label="Encounter Navigation Tabs"]');
            if (!nav) return { error: 'nav not found' };
            const container = nav.parentElement;
            const containerRect = container ? container.getBoundingClientRect() : null;
            const navRect = nav.getBoundingClientRect();
            const buttons = Array.from(nav.querySelectorAll('button')).map((btn) => {
                const rect = btn.getBoundingClientRect();
                const style = window.getComputedStyle(btn);
                return {
                    id: btn.id,
                    text: btn.innerText.trim().replace(/\n/g, ' '),
                    width: Math.round(rect.width),
                    height: Math.round(rect.height),
                    left: Math.round(rect.left),
                    right: Math.round(rect.right),
                    padding: style.padding,
                    fontSize: style.fontSize,
                    display: style.display,
                    clipped: rect.right > navRect.right
                };
            });
            return {
                viewportWidth: window.innerWidth,
                containerWidth: containerRect ? Math.round(containerRect.width) : 0,
                navScrollWidth: nav.scrollWidth,
                navClientWidth: nav.clientWidth,
                isOverflowing: nav.scrollWidth > nav.clientWidth,
                buttons
            };
        });

        // 3. Treatment Ledger collapsed inspection & screenshot
        const ledgerContainer = page.locator('#cwTreatmentLedgerContainer');
        const ledgerCollapsedPath = path.join(OUT_DIR, `${vp.name}-ledger-collapsed.png`);
        await ledgerContainer.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);
        await ledgerContainer.screenshot({ path: ledgerCollapsedPath });
        console.log(`Saved: ${ledgerCollapsedPath}`);

        const ledgerMetrics = await page.evaluate(() => {
            const container = document.querySelector('#cwTreatmentLedgerContainer');
            if (!container) return { error: 'container not found' };
            const mobileCardsContainer = container.querySelector('[data-testid="ledger-mobile-cards-list"]');
            const desktopTable = container.querySelector('[data-testid="record-screen-table-container"]');
            const searchToolbar = container.querySelector('div.no-print.border-b.border-slate-200');
            const searchToolbarStyle = searchToolbar ? window.getComputedStyle(searchToolbar) : null;
            
            // Measure first mobile card
            const firstCard = container.querySelector('[data-testid="ledger-mobile-card-0"]');
            const firstToggle = container.querySelector('[data-testid="ledger-mobile-toggle-0"]');
            const firstCardRect = firstCard ? firstCard.getBoundingClientRect() : null;
            const firstToggleRect = firstToggle ? firstToggle.getBoundingClientRect() : null;

            return {
                mobileCardsDisplay: mobileCardsContainer ? window.getComputedStyle(mobileCardsContainer).display : 'missing',
                desktopTableDisplay: desktopTable ? window.getComputedStyle(desktopTable).display : 'missing',
                searchFlexDirection: searchToolbarStyle ? searchToolbarStyle.flexDirection : 'missing',
                searchHeight: searchToolbar ? Math.round(searchToolbar.getBoundingClientRect().height) : 0,
                firstCardHeight: firstCardRect ? Math.round(firstCardRect.height) : 0,
                firstToggleHeight: firstToggleRect ? Math.round(firstToggleRect.height) : 0,
            };
        });

        // 4. Treatment Ledger expanded inspection & screenshot
        const firstToggleBtn = page.locator('[data-testid="ledger-mobile-toggle-0"]');
        let ledgerExpandedPath = null;
        if (await firstToggleBtn.count() > 0) {
            await firstToggleBtn.first().click();
            await page.waitForTimeout(500);
            ledgerExpandedPath = path.join(OUT_DIR, `${vp.name}-ledger-expanded.png`);
            await ledgerContainer.screenshot({ path: ledgerExpandedPath });
            console.log(`Saved: ${ledgerExpandedPath}`);
        }

        // 5. Toolbar screenshot
        const toolbar = page.locator('#clinicalActionToolbar');
        const toolbarPath = path.join(OUT_DIR, `${vp.name}-toolbar.png`);
        if (await toolbar.count() > 0) {
            await toolbar.screenshot({ path: toolbarPath });
            console.log(`Saved: ${toolbarPath}`);
        }

        reports[vp.name] = {
            viewport: vp,
            tabMetrics,
            ledgerMetrics,
            screenshots: {
                fullPage: fullPagePath,
                tabs: tabsPath,
                ledgerCollapsed: ledgerCollapsedPath,
                ledgerExpanded: ledgerExpandedPath,
                toolbar: toolbarPath
            }
        };

        await context.close();
    }

    await browser.close();
    fs.writeFileSync(path.join(OUT_DIR, 'investigation-report.json'), JSON.stringify(reports, null, 2));
    console.log('\n=== Investigation complete. Report written to investigation-report.json ===');
}

main().catch(err => {
    console.error('Investigation error:', err);
    process.exit(1);
});
