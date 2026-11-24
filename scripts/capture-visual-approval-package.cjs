const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/visual-approval-package';
fs.mkdirSync(OUT_DIR, { recursive: true });

const VIEWPORTS = [
    { name: '360x800', width: 360, height: 800, category: 'Mobile (360px)' },
    { name: '390x844', width: 390, height: 844, category: 'Mobile (390px - iPhone 14/15)' },
    { name: '430x932', width: 430, height: 932, category: 'Mobile (430px - iPhone Pro Max)' },
    { name: '768x1024', width: 768, height: 1024, category: 'Tablet Portrait (768px)' },
    { name: '1024x768', width: 1024, height: 768, category: 'Tablet Landscape (1024px)' },
    { name: '1280x800', width: 1280, height: 800, category: 'Desktop Compact (1280px)' },
    { name: '1440x900', width: 1440, height: 900, category: 'Desktop Standard (1440px)' },
];

(async () => {
    console.log('🚀 Starting DENTRA V2 Visual Approval Capture Suite...');
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const manifest = {
        generatedAt: new Date().toISOString(),
        experiences: {},
    };

    // Helper: capture an experience across viewports
    const captureExperience = async (key, loginSelector, targetUrl, expTitle) => {
        console.log(`\n======================================================`);
        console.log(`📸 Capturing Experience: ${expTitle} (${key})`);
        console.log(`======================================================`);

        manifest.experiences[key] = {
            title: expTitle,
            viewports: {},
            sections: [],
        };

        const context = await browser.newContext({
            viewport: { width: 390, height: 844 },
            deviceScaleFactor: 2,
        });
        const page = await context.newPage();

        try {
            await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
            await page.click(loginSelector);
            await page.waitForURL('**/app/**', { timeout: 10000 });

            // Loop through all 7 required viewports
            for (const vp of VIEWPORTS) {
                await page.setViewportSize({ width: vp.width, height: vp.height });
                await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(600);

                // 1. Initial Viewport Capture (above the fold)
                const vpName = `${key}-viewport-${vp.name}.png`;
                const vpPath = path.join(OUT_DIR, vpName);
                await page.screenshot({ path: vpPath, fullPage: false });

                // 2. Full Page Capture (entire scrollable length)
                const fpName = `${key}-fullpage-${vp.name}.png`;
                const fpPath = path.join(OUT_DIR, fpName);
                await page.screenshot({ path: fpPath, fullPage: true });

                manifest.experiences[key].viewports[vp.name] = {
                    width: vp.width,
                    height: vp.height,
                    category: vp.category,
                    viewportShot: vpName,
                    viewportShotPath: vpPath,
                    fullpageShot: fpName,
                    fullpageShotPath: fpPath,
                };
                console.log(`  ✓ ${vp.name} [${vp.category}]: initial + fullpage captured`);
            }

            // Capture focused section callouts at mobile 390x844
            await page.setViewportSize({ width: 390, height: 844 });
            await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(600);

            if (key === 'doctor') {
                const appBar = await page.$('[data-testid="home-app-bar"]');
                if (appBar) {
                    const shot = path.join(OUT_DIR, 'doctor-section-app-bar.png');
                    await appBar.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Header App Bar', path: shot });
                }
                const activity = await page.$('[data-testid="section-clinical-activity"]');
                if (activity) {
                    const shot = path.join(OUT_DIR, 'doctor-section-clinical-activity.png');
                    await activity.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Clinical Activity 4-Pack', path: shot });
                }
                const encounters = await page.$('[data-testid="section-active-encounters"]');
                if (encounters) {
                    const shot = path.join(OUT_DIR, 'doctor-section-active-encounters.png');
                    await encounters.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Active Chairside Encounters', path: shot });
                }
            } else if (key === 'receptionist') {
                const lobby = await page.$('[data-testid="section-waiting-lobby"]');
                if (lobby) {
                    const shot = path.join(OUT_DIR, 'receptionist-section-lobby.png');
                    await lobby.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Live Waiting Lobby', path: shot });
                }
                const arrivals = await page.$('[data-testid="section-patient-arrivals"]');
                if (arrivals) {
                    const shot = path.join(OUT_DIR, 'receptionist-section-arrivals.png');
                    await arrivals.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Patient Arrivals Stream', path: shot });
                }
            } else if (key === 'admin-all-in-one') {
                const modeCard = await page.$('[data-testid="admin-home-view"] > div:nth-child(2)');
                if (modeCard) {
                    const shot = path.join(OUT_DIR, 'admin-all-in-one-mode-switcher.png');
                    await modeCard.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Full-Width Mode Switcher', path: shot });
                }
                const modules = await page.$('[data-testid="section-admin-modules"]');
                if (modules) {
                    const shot = path.join(OUT_DIR, 'admin-all-in-one-admin-modules.png');
                    await modules.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Clinic Administration Modules Console', path: shot });
                }
            } else if (key === 'admin-team-based') {
                const scopeCard = await page.$('[data-testid="section-team-based-scope"]');
                if (scopeCard) {
                    const shot = path.join(OUT_DIR, 'admin-team-based-scope-card.png');
                    await scopeCard.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Authorized Branch Scope & Switcher', path: shot });
                }
                const roster = await page.$('[data-testid="section-doctor-availability"]');
                if (roster) {
                    const shot = path.join(OUT_DIR, 'admin-team-based-doctor-roster.png');
                    await roster.screenshot({ path: shot });
                    manifest.experiences[key].sections.push({ name: 'Doctor Availability & Duty Roster', path: shot });
                }
            }
        } catch (err) {
            console.error(`Error capturing ${key}:`, err);
        } finally {
            await context.close();
        }
    };

    // 1. Doctor Home
    await captureExperience(
        'doctor',
        '[data-testid="dev-login-doctor"]',
        'http://127.0.0.1:8000/app/home',
        'Doctor Home Experience'
    );

    // 2. Receptionist Home
    await captureExperience(
        'receptionist',
        '[data-testid="dev-login-staff"]',
        'http://127.0.0.1:8000/app/home',
        'Receptionist Home Experience'
    );

    // 3. Administrator All-in-One
    await captureExperience(
        'admin-all-in-one',
        '[data-testid="dev-login-org_owner"]',
        'http://127.0.0.1:8000/app/home?admin_mode=all_in_one',
        'Administrator Home Experience (All-in-One Practice Mode)'
    );

    // 4. Administrator Team-Based
    await captureExperience(
        'admin-team-based',
        '[data-testid="dev-login-org_owner"]',
        'http://127.0.0.1:8000/app/home?admin_mode=team_based',
        'Administrator Home Experience (Team-Based Facility Mode)'
    );

    await browser.close();

    const manifestPath = path.join(OUT_DIR, 'manifest.json');
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
    console.log(`\n🎉 Visual Approval Package Capture Complete! Saved to ${OUT_DIR}`);
})();
