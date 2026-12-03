import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = 'http://127.0.0.1:8000';
const CHROME_PATH = '/home/zendrick/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome';
const SCREENSHOT_DIR = path.resolve('docs/patient-directory-dual-view/screenshots');
const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88';

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function assert(cond, msg) {
    if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function measureListLayout(page, label, { expectChartVisible }) {
    const table = page.getByTestId('patients-directory-list-table');
    await table.waitFor({ state: 'visible', timeout: 10000 });

    const metrics = await page.evaluate(({ expectChartVisible: chartExpected }) => {
        const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        const rows = Array.from(document.querySelectorAll('[data-testid^="list-patient-row-"]'));
        const headers = Array.from(document.querySelectorAll('[data-testid="patients-directory-list-table"] thead th'))
            .filter((th) => window.getComputedStyle(th).display !== 'none');

        const rowDetails = rows.map((tr) => {
            const cells = Array.from(tr.querySelectorAll('td'))
                .filter((td) => window.getComputedStyle(td).display !== 'none');
            const rect = tr.getBoundingClientRect();
            const openBtn = tr.querySelector('[data-testid^="patient-record-btn-"]');
            const openRect = openBtn ? openBtn.getBoundingClientRect() : null;
            const actionHeader = headers[headers.length - 1];
            const actionHeaderRect = actionHeader ? actionHeader.getBoundingClientRect() : null;
            const centerDeltaPx = openRect && actionHeaderRect
                ? Math.abs((openRect.left + openRect.width / 2) - (actionHeaderRect.left + actionHeaderRect.width / 2))
                : 999;
            const text = (tr.textContent || '').trim();
            return {
                id: tr.getAttribute('data-testid'),
                visibleCellCount: cells.length,
                height: Math.round(rect.height),
                openBtnVisible: Boolean(openBtn && openRect && openRect.width > 0 && openRect.right <= window.innerWidth + 1),
                actionCenterDeltaPx: Math.round(centerDeltaPx * 10) / 10,
                hasDisallowedAction: /\b(Appointment|Transfer|Release)\b/.test(text),
            };
        });

        const chartHeader = document.querySelectorAll('[data-testid="patients-directory-list-table"] thead th')[1];
        const chartVisible = chartHeader ? window.getComputedStyle(chartHeader).display !== 'none' : false;
        const toolbarEl = document.querySelector('.table-toolbar');
        const toolbarRect = toolbarEl ? toolbarEl.getBoundingClientRect() : null;

        return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            docOverflow,
            headerCount: headers.length,
            chartVisible,
            chartExpected,
            toolbarWidth: toolbarRect ? Math.round(toolbarRect.width) : 0,
            rowCount: rows.length,
            rowDetails,
        };
    }, { expectChartVisible });

    assert(!metrics.docOverflow, `${label}: horizontal overflow detected (${metrics.scrollWidth} > ${metrics.innerWidth})`);
    assert(metrics.rowCount > 0, `${label}: expected >= 1 row in List View`);
    assert(metrics.chartVisible === expectChartVisible, `${label}: Chart Number visible=${metrics.chartVisible} expected=${expectChartVisible}`);
    for (const r of metrics.rowDetails) {
        assert(r.height <= 68, `${label} ${r.id}: row height ${r.height}px exceeds single-row limit`);
        assert(r.openBtnVisible, `${label} ${r.id}: Open Record button not visible inside viewport`);
        assert(r.actionCenterDeltaPx <= 6, `${label} ${r.id}: ACTION header not centered over Open Record button (delta ${r.actionCenterDeltaPx}px)`);
        assert(!r.hasDisallowedAction, `${label} ${r.id}: disallowed Card View action found in List View`);
    }
    return metrics;
}

async function measureToolbarWidth(page) {
    return await page.evaluate(() => {
        const el = document.querySelector('.table-toolbar');
        const rect = el ? el.getBoundingClientRect() : null;
        return rect ? Math.round(rect.width) : 0;
    });
}

async function run() {
    const browser = await chromium.launch({
        executablePath: CHROME_PATH,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);

    const consoleErrors = [];
    const pageErrors = [];
    const httpErrors = [];

    page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(String(err)));
    page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().includes('favicon')) {
            httpErrors.push(`${res.status()} ${res.url()}`);
        }
    });

    try {
        // 1. Authenticate via dev doctor shortcut (synthetic dev tenant)
        await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
        await Promise.all([
            page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 15000 }),
            page.getByTestId('dev-login-doctor').first().click(),
        ]);
        await page.waitForLoadState('networkidle');

        // 2. Navigate to Patient Directory at Desktop 1440x900
        await page.goto(`${BASE_URL}/app/patients`, { waitUntil: 'networkidle' });
        if (page.url().includes('/login')) {
            throw new Error(`Redirected back to login: ${page.url()}`);
        }
        await page.getByTestId('patients-view-mode-card').waitFor({ state: 'visible', timeout: 15000 });

        // Verify strictly 3 visible filter tabs and My Patients absent
        const tabCount = await page.getByRole('tab').count();
        assert(tabCount === 3, `Expected exactly 3 visible filter tabs, got ${tabCount}`);
        assert(await page.getByTestId('directory-tab-all').isVisible(), 'All tab missing');
        assert(await page.getByTestId('directory-tab-assigned').isVisible(), 'Assign tab missing');
        assert(await page.getByTestId('directory-tab-unassigned').isVisible(), 'Unassign tab missing');
        assert((await page.getByTestId('directory-tab-my_patients').count()) === 0, 'My Patients tab must be absent');

        const desktopCardToolbarW = await measureToolbarWidth(page);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'card-desktop-1440.png'), fullPage: false });

        // Desktop List View 1440x900
        await page.getByTestId('patients-view-mode-list').click();
        const desktopMetrics = await measureListLayout(page, 'Desktop 1440x900', { expectChartVisible: true });
        assert(desktopMetrics.toolbarWidth === desktopCardToolbarW, `Desktop toolbar width shifted (${desktopCardToolbarW} -> ${desktopMetrics.toolbarWidth})`);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'list-desktop-1440.png'), fullPage: false });
        fs.copyFileSync(
            path.join(SCREENSHOT_DIR, 'list-desktop-1440.png'),
            path.join(ARTIFACT_DIR, 'qa-patient-directory-desktop-list-1440.png')
        );

        // Laptop 1366x768 Card View & List View
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.getByTestId('patients-view-mode-card').click();
        await page.waitForTimeout(250);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'card-laptop-1366.png'), fullPage: false });
        await page.getByTestId('patients-view-mode-list').click();
        await page.waitForTimeout(250);
        const laptopMetrics = await measureListLayout(page, 'Laptop 1366x768', { expectChartVisible: true });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'list-laptop-1366.png'), fullPage: false });

        // Filters evidence (All / Assign / Unassign) in List View at 1440x900
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(200);
        await page.getByTestId('directory-tab-assigned').click();
        await page.waitForTimeout(600);
        assert((await page.getByTestId('patients-view-mode-list').getAttribute('aria-pressed')) === 'true', 'Assign filter reset displayMode');
        await page.getByTestId('directory-tab-unassigned').click();
        await page.waitForTimeout(600);
        assert((await page.getByTestId('patients-view-mode-list').getAttribute('aria-pressed')) === 'true', 'Unassign filter reset displayMode');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'filters-all-assign-unassign.png'), fullPage: false });

        // Search preservation across view switch
        await page.getByTestId('directory-tab-all').click();
        await page.waitForTimeout(600);
        await page.getByTestId('patient-search-input').fill('DEV-0001');
        await page.waitForTimeout(700);
        assert((await page.locator('[data-testid^="list-patient-row-"]').count()) === 1, 'Expected search for DEV-0001 to filter down to 1 row');
        await page.getByTestId('patients-view-mode-card').click();
        await page.waitForTimeout(200);
        assert((await page.getByTestId('patient-search-input').inputValue()) === 'DEV-0001', 'Search lost on switch to Card View');
        await page.getByTestId('patients-view-mode-list').click();
        await page.waitForTimeout(200);
        await page.getByTestId('patient-search-input').fill('');
        await page.waitForTimeout(700);

        // Tablet 768x1024 Card View + List View
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.getByTestId('patients-view-mode-card').click();
        await page.waitForTimeout(300);
        const tabletCardToolbarW = await measureToolbarWidth(page);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'card-tablet-768.png'), fullPage: false });
        await page.getByTestId('patients-view-mode-list').click();
        await page.waitForTimeout(300);
        const tabletMetrics = await measureListLayout(page, 'Tablet 768x1024', { expectChartVisible: true });
        assert(tabletMetrics.toolbarWidth === tabletCardToolbarW, `Tablet toolbar width shifted (${tabletCardToolbarW} -> ${tabletMetrics.toolbarWidth})`);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'list-tablet-768.png'), fullPage: false });

        // Mobile 390x844 Card View + List View (toolbar MUST stay identical width/layout!)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByTestId('patients-view-mode-card').click();
        await page.waitForTimeout(350);
        await page.getByTestId('mobile-patient-cards-list').waitFor({ state: 'visible' });
        const mobileCardToolbarW = await measureToolbarWidth(page);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'card-mobile-390.png'), fullPage: false });
        await page.getByTestId('patients-view-mode-list').click();
        await page.waitForTimeout(350);
        assert((await page.getByTestId('mobile-patient-cards-list').count()) === 0, 'Mobile List View must not render MobilePatientCard list');
        const mobileMetrics = await measureListLayout(page, 'Mobile 390x844', { expectChartVisible: false });
        assert(mobileMetrics.toolbarWidth === mobileCardToolbarW, `Mobile toolbar width shifted (${mobileCardToolbarW} -> ${mobileMetrics.toolbarWidth})`);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'list-mobile-390.png'), fullPage: false });
        fs.copyFileSync(
            path.join(SCREENSHOT_DIR, 'list-mobile-390.png'),
            path.join(ARTIFACT_DIR, 'qa-patient-directory-mobile-list-390.png')
        );
        fs.copyFileSync(
            path.join(SCREENSHOT_DIR, 'card-mobile-390.png'),
            path.join(ARTIFACT_DIR, 'qa-patient-directory-mobile-card-390.png')
        );

        // Verify Open Record navigation from List View
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.locator('[data-testid^="patient-record-btn-"]').first().click();
        await page.waitForURL(/\/app\/patients\/\d+/, { timeout: 10000 });
        const navigatedUrl = page.url();

        assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join('; ')}`);
        assert(pageErrors.length === 0, `Page errors: ${pageErrors.join('; ')}`);
        assert(httpErrors.length === 0, `HTTP errors: ${httpErrors.join('; ')}`);

        console.log(JSON.stringify({
            ok: true,
            desktopMetrics,
            laptopMetrics,
            tabletMetrics,
            mobileMetrics,
            navigatedUrl,
            consoleErrors,
            pageErrors,
            httpErrors,
            screenshotsDir: SCREENSHOT_DIR,
        }, null, 2));
    } finally {
        await browser.close();
    }
}

run().catch((err) => {
    console.error(err);
    process.exit(1);
});
