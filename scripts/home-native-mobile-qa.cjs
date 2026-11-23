const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/home-native-mobile-qa';
fs.mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
    { name: '360x800', width: 360, height: 800, isMobile: true },
    { name: '390x844', width: 390, height: 844, isMobile: true },
    { name: '430x932', width: 430, height: 932, isMobile: true },
    { name: '768x1024', width: 768, height: 1024, isMobile: false },
    { name: '1024x768', width: 1024, height: 768, isMobile: false },
    { name: '1280x800', width: 1280, height: 800, isMobile: false },
    { name: '1440x900', width: 1440, height: 900, isMobile: false },
];

(async () => {
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const results = {
        checks: [],
        screenshots: [],
    };

    const recordCheck = (name, pass, detail = '') => {
        results.checks.push({ name, pass: Boolean(pass), detail });
        console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name} ${detail ? '- ' + detail : ''}`);
    };

    // Helper: test a given role login
    const testRoleHome = async (roleKey, roleLoginSelector, roleName) => {
        console.log(`\n=== Testing ${roleName} Home Experience ===`);
        const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 2,
        });
        const page = await context.newPage();

        try {
            await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
            await page.click(roleLoginSelector);
            await page.waitForURL('**/app/**', { timeout: 10000 });

            // Test across viewports
            for (const vp of VIEWPORTS) {
                await page.setViewportSize({ width: vp.width, height: vp.height });
                await page.goto('http://127.0.0.1:8000/app/home', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                // Horizontal scroll overflow check
                const overflow = await page.evaluate(() => {
                    return document.documentElement.scrollWidth > window.innerWidth + 1;
                });
                recordCheck(`${roleName} Home No-Horizontal-Overflow (${vp.name})`, !overflow);

                // Key app bar presence
                const appBar = await page.$('[data-testid="home-app-bar"]');
                recordCheck(`${roleName} App Bar Present (${vp.name})`, Boolean(appBar));

                // Verify quick action button is removed from header
                const quickCta = await page.$('[data-testid="app-bar-quick-cta"]');
                recordCheck(`${roleName} Quick Action Button Removed from Header (${vp.name})`, quickCta === null);

                // Capture representative screenshots
                if (['360x800', '390x844', '1440x900'].includes(vp.name)) {
                    const shotName = `${roleKey}-home-${vp.name}.png`;
                    const shotPath = path.join(OUT_DIR, shotName);
                    await page.screenshot({ path: shotPath, fullPage: false });
                    results.screenshots.push({ role: roleName, viewport: vp.name, path: shotPath });
                    console.log(`  Captured: ${shotName}`);
                }
            }

            // Verify audit logs access for role
            console.log(`\n--- Testing ${roleName} Audit Logs Access ---`);
            await page.goto('http://127.0.0.1:8000/app/audit-logs', { waitUntil: 'domcontentloaded' });
            try {
                const auditRoot = await page.waitForSelector('[data-testid="audit-logs-root"]', { timeout: 5000 });
                recordCheck(`${roleName} Can Access Full Audit Trail (/app/audit-logs)`, Boolean(auditRoot));
            } catch (e) {
                recordCheck(`${roleName} Can Access Full Audit Trail (/app/audit-logs)`, false, e.message);
            }

            // Special checks for Admin All-in-One vs Team-Based mode toggle
            if (roleKey === 'admin') {
                console.log('\n--- Testing Admin Mode Switcher ---');
                await page.setViewportSize({ width: 390, height: 844 });
                await page.goto('http://127.0.0.1:8000/app/home?admin_mode=all_in_one', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                const allInOneCard = await page.$('[data-testid="admin-all-in-one-experience"]');
                recordCheck('Admin All-in-One Experience Rendered', Boolean(allInOneCard));
                const allInOneShot = path.join(OUT_DIR, 'admin-all-in-one-390x844.png');
                await page.screenshot({ path: allInOneShot });
                results.screenshots.push({ role: 'Admin All-in-One', viewport: '390x844', path: allInOneShot });

                await page.goto('http://127.0.0.1:8000/app/home?admin_mode=team_based', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                const teamBasedCard = await page.$('[data-testid="admin-team-based-experience"]');
                recordCheck('Admin Team-Based Experience Rendered', Boolean(teamBasedCard));
                const teamBasedShot = path.join(OUT_DIR, 'admin-team-based-390x844.png');
                await page.screenshot({ path: teamBasedShot });
                results.screenshots.push({ role: 'Admin Team-Based', viewport: '390x844', path: teamBasedShot });

                // Admin Overview Integration Checks
                console.log('\n--- Testing Admin Overview Integration in Mobile Home ---');
                const adminModulesSection = await page.$('[data-testid="section-admin-modules"]');
                recordCheck('Admin Overview: Clinic Administration Modules Section Rendered', Boolean(adminModulesSection));

                const workforceModule = await page.$('[data-testid="admin-module-workforce"]');
                recordCheck('Admin Overview: Workforce Module Quick Access Present', Boolean(workforceModule));

                const branchesModule = await page.$('[data-testid="admin-module-branches"]');
                recordCheck('Admin Overview: Branches Module Quick Access Present', Boolean(branchesModule));

                const reportsModule = await page.$('[data-testid="admin-module-reports"]');
                recordCheck('Admin Overview: Reports Module Quick Access Present', Boolean(reportsModule));

                const auditModule = await page.$('[data-testid="admin-module-audit"]');
                recordCheck('Admin Overview: Audit Trail Quick Access Present', Boolean(auditModule));

                // Redundancy Elimination Check: No duplicate daily overview grid or generic quick actions
                const redundantSummaryGrid = await page.$('[data-testid="home-summary-grid"]');
                recordCheck('Admin Overview: Redundant Daily Overview KPI Grid Suppressed', redundantSummaryGrid === null);

                const redundantQuickActions = await page.$('[data-testid="home-quick-actions"]');
                recordCheck('Admin Overview: Redundant Generic Quick Actions Suppressed', redundantQuickActions === null);

                // Check Admin Mobile Bottom Nav tab & /app/admin redirect
                console.log('\n--- Testing Admin Mobile Navigation & Redirect ---');
                await page.goto('http://127.0.0.1:8000/app/home', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                const homeTab = await page.$('a[data-testid="mobile-tab-home"]');
                const homeHref = homeTab ? await homeTab.getAttribute('href') : null;
                recordCheck('Admin Mobile Bottom Nav Home tab points to /app/home', homeHref === '/app/home', `Got: ${homeHref}`);

                await page.goto('http://127.0.0.1:8000/app/admin?device=mobile', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);
                const redirectedUrl = page.url();
                recordCheck('Admin Mobile /app/admin redirects to /app/home', redirectedUrl.includes('/app/home'), `Current URL: ${redirectedUrl}`);

                const verifiedShot = path.join(OUT_DIR, 'admin-mobile-home-verified-390x844.png');
                await page.screenshot({ path: verifiedShot });
                results.screenshots.push({ role: 'Admin Mobile Verified', viewport: '390x844', path: verifiedShot });
                console.log('  Captured verified screenshot: admin-mobile-home-verified-390x844.png');
            }
        } catch (err) {
            recordCheck(`${roleName} Execution Error`, false, err.message);
        } finally {
            await context.close();
        }
    };

    // Helper: test locked modules regression protection
    const testLockedModulesRegression = async () => {
        console.log('\n=== Testing Locked Modules Regression Protection ===');
        const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 2,
        });
        const page = await context.newPage();

        try {
            await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
            await page.click('[data-testid="dev-login-doctor"]');
            await page.waitForURL('**/app/**', { timeout: 10000 });

            // 1. Locked Module: Patient Records
            for (const vp of [
                { name: '390x844', width: 390, height: 844 },
                { name: '1440x900', width: 1440, height: 900 },
            ]) {
                await page.setViewportSize({ width: vp.width, height: vp.height });
                await page.goto('http://127.0.0.1:8000/app/patients/1?tab=overview', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
                recordCheck(`Locked Patient Records No-Overflow (${vp.name})`, !overflow);

                const shotPath = path.join(OUT_DIR, `regression-patient-record-${vp.name}.png`);
                await page.screenshot({ path: shotPath });
                results.screenshots.push({ module: 'Patient Records', viewport: vp.name, path: shotPath });
                console.log(`  Captured regression: regression-patient-record-${vp.name}.png`);
            }

            // 2. Locked Module: Calendar
            for (const vp of [
                { name: '390x844', width: 390, height: 844 },
                { name: '1440x900', width: 1440, height: 900 },
            ]) {
                await page.setViewportSize({ width: vp.width, height: vp.height });
                await page.goto('http://127.0.0.1:8000/app/calendar', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
                recordCheck(`Locked Calendar No-Overflow (${vp.name})`, !overflow);

                const shotPath = path.join(OUT_DIR, `regression-calendar-${vp.name}.png`);
                await page.screenshot({ path: shotPath });
                results.screenshots.push({ module: 'Calendar', viewport: vp.name, path: shotPath });
                console.log(`  Captured regression: regression-calendar-${vp.name}.png`);
            }

            // 3. Locked Module: Clinical Workspace
            for (const vp of [
                { name: '390x844', width: 390, height: 844 },
                { name: '1440x900', width: 1440, height: 900 },
            ]) {
                await page.setViewportSize({ width: vp.width, height: vp.height });
                await page.goto('http://127.0.0.1:8000/app/dcc', { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
                recordCheck(`Locked Clinical DCC No-Overflow (${vp.name})`, !overflow);

                const shotPath = path.join(OUT_DIR, `regression-dcc-workspace-${vp.name}.png`);
                await page.screenshot({ path: shotPath });
                results.screenshots.push({ module: 'Clinical DCC', viewport: vp.name, path: shotPath });
                console.log(`  Captured regression: regression-dcc-workspace-${vp.name}.png`);
            }
        } catch (err) {
            recordCheck('Locked Modules Regression Check Error', false, err.message);
        } finally {
            await context.close();
        }
    };

    // Run suites
    await testRoleHome('doctor', '[data-testid="dev-login-doctor"]', 'Doctor');
    await testRoleHome('staff', '[data-testid="dev-login-staff"]', 'Receptionist');
    await testRoleHome('admin', '[data-testid="dev-login-org_owner"]', 'Administrator');
    await testLockedModulesRegression();

    await browser.close();

    const summaryPath = path.join(OUT_DIR, 'qa-summary.json');
    fs.writeFileSync(summaryPath, JSON.stringify(results, null, 2));
    console.log(`\nQA Complete. Total checks: ${results.checks.length}. Passed: ${results.checks.filter(c => c.pass).length}`);
})();
