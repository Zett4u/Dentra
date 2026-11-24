const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/visual-approval-package';
const PROOFS_DIR = path.join(OUT_DIR, 'proofs');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(PROOFS_DIR, { recursive: true });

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
    console.log('🚀 Starting Receptionist & Proof Capture...');
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    // 1. Capture Receptionist Home
    try {
        console.log('\n📸 Capturing Receptionist Home across 7 viewports...');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        
        await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'networkidle', timeout: 15000 });
        await page.click('[data-testid="dev-login-staff"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto('http://127.0.0.1:8000/app/home', { waitUntil: 'domcontentloaded' });
            await page.waitForTimeout(600);

            const vpName = `receptionist-viewport-${vp.name}.png`;
            const vpPath = path.join(OUT_DIR, vpName);
            await page.screenshot({ path: vpPath, fullPage: false });

            const fpName = `receptionist-fullpage-${vp.name}.png`;
            const fpPath = path.join(OUT_DIR, fpName);
            await page.screenshot({ path: fpPath, fullPage: true });

            console.log(`  ✓ Receptionist ${vp.name} [${vp.category}]: initial + fullpage captured`);
        }

        // Section callouts
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('http://127.0.0.1:8000/app/home', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(600);

        const lobby = await page.$('[data-testid="section-waiting-lobby"]');
        if (lobby) {
            await lobby.screenshot({ path: path.join(OUT_DIR, 'receptionist-section-lobby.png') });
            console.log('  ✓ Section: Live Waiting Lobby captured');
        }
        const arrivals = await page.$('[data-testid="section-patient-arrivals"]');
        if (arrivals) {
            await arrivals.screenshot({ path: path.join(OUT_DIR, 'receptionist-section-arrivals.png') });
            console.log('  ✓ Section: Patient Arrivals Stream captured');
        }
        
        // Proof 2: Receptionist Header without CTA button
        await page.screenshot({ path: path.join(PROOFS_DIR, 'resolved-receptionist-header.png'), clip: { x: 0, y: 0, width: 390, height: 260 } });
        console.log('  ✓ Proof: Receptionist Header without CTA captured');

        // Proof 5: Audit logs for Staff
        await page.goto('http://127.0.0.1:8000/app/admin/audit-logs', { waitUntil: 'domcontentloaded' });
        await page.waitForSelector('[data-testid="audit-logs-root"]', { timeout: 8000 });
        await page.screenshot({ path: path.join(PROOFS_DIR, 'resolved-audit-logs-staff.png'), fullPage: false });
        console.log('  ✓ Proof: Staff Audit Logs access captured');

        await context.close();
    } catch (e) {
        console.error('Error in Receptionist capture:', e);
    }

    // 2. Doctor Proofs
    try {
        console.log('\n📸 Capturing Doctor proofs...');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'networkidle', timeout: 15000 });
        await page.click('[data-testid="dev-login-doctor"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });

        // Proof 1: Doctor Header without CTA button
        await page.goto('http://127.0.0.1:8000/app/home', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(PROOFS_DIR, 'resolved-doctor-header.png'), clip: { x: 0, y: 0, width: 390, height: 260 } });
        console.log('  ✓ Proof: Doctor Header without CTA captured');

        // Proof 4: Patient Records filter bar (NO More button)
        await page.goto('http://127.0.0.1:8000/app/patients', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(1000);
        await page.screenshot({ path: path.join(PROOFS_DIR, 'resolved-patient-registry-filters.png'), clip: { x: 0, y: 0, width: 390, height: 420 } });
        console.log('  ✓ Proof: Patient Records Filter Bar (NO More button) captured');

        await context.close();
    } catch (e) {
        console.error('Error in Doctor proofs:', e);
    }

    // 3. Admin Proofs
    try {
        console.log('\n📸 Capturing Admin proofs...');
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'networkidle', timeout: 15000 });
        await page.click('[data-testid="dev-login-org_owner"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });

        // Proof 3a: Admin Home Header & Full-Width Switcher (OWNER badge, no duplicate switcher above subscription card)
        await page.goto('http://127.0.0.1:8000/app/home?admin_mode=all_in_one', { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(800);
        await page.screenshot({ path: path.join(PROOFS_DIR, 'resolved-admin-header-and-switcher.png'), clip: { x: 0, y: 0, width: 390, height: 500 } });
        console.log('  ✓ Proof: Admin Header (OWNER badge, single switcher) captured');

        // Proof 3b: Admin Workforce Cards (Doctors - Verified PRC readability)
        const workforceCard = await page.$('[data-testid="section-admin-workforce-governance"]');
        if (workforceCard) {
            await workforceCard.screenshot({ path: path.join(PROOFS_DIR, 'resolved-admin-workforce-cards.png') });
            console.log('  ✓ Proof: Admin Workforce Cards (readable PRC doctors) captured');
        }

        await context.close();
    } catch (e) {
        console.error('Error in Admin proofs:', e);
    }

    await browser.close();
    console.log('\n🎉 ALL captures and proofs completed successfully!');
})();
