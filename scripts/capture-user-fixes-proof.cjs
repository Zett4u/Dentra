const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/visual-approval-package/proofs';
fs.mkdirSync(OUT_DIR, { recursive: true });

(async () => {
    console.log('🚀 Capturing Resolution Proofs for User-Flagged Items...');
    const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    // 1. Doctor Home (Header without CTA button)
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login');
        await page.click('[data-testid="dev-login-doctor"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });
        await page.goto('http://127.0.0.1:8000/app/home');
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(OUT_DIR, 'resolved-doctor-header.png'), clip: { x: 0, y: 0, width: 390, height: 320 } });
        await context.close();
    }

    // 2. Receptionist Home (Header without CTA button)
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login');
        await page.click('[data-testid="dev-login-staff"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });
        await page.goto('http://127.0.0.1:8000/app/home');
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(OUT_DIR, 'resolved-receptionist-header.png'), clip: { x: 0, y: 0, width: 390, height: 320 } });
        await context.close();
    }

    // 3. Admin Home All-in-One (Header with OWNER badge, no duplicate switcher, full-width switcher, readable doctor cards)
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login');
        await page.click('[data-testid="dev-login-org_owner"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });
        await page.goto('http://127.0.0.1:8000/app/home?admin_mode=all_in_one');
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(OUT_DIR, 'resolved-admin-header-and-switcher.png'), clip: { x: 0, y: 0, width: 390, height: 520 } });
        
        // Scroll down to Staff & Workforce cards
        const staffSec = await page.$('[data-testid="section-admin-workforce-governance"]');
        if (staffSec) {
            await staffSec.screenshot({ path: path.join(OUT_DIR, 'resolved-admin-workforce-cards.png') });
        }
        await context.close();
    }

    // 4. Patient Records (Registry without More button)
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login');
        await page.click('[data-testid="dev-login-doctor"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });
        await page.goto('http://127.0.0.1:8000/app/patients');
        await page.waitForTimeout(600);
        await page.screenshot({ path: path.join(OUT_DIR, 'resolved-patient-registry-filters.png'), clip: { x: 0, y: 0, width: 390, height: 480 } });
        await context.close();
    }

    // 5. Audit Logs View (Doctor / Staff access)
    {
        const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:8000/login');
        await page.click('[data-testid="dev-login-staff"]');
        await page.waitForURL('**/app/**', { timeout: 10000 });
        await page.goto('http://127.0.0.1:8000/app/admin/audit-logs');
        await page.waitForTimeout(1000);
        await page.screenshot({ path: path.join(OUT_DIR, 'resolved-audit-logs-staff.png'), fullPage: false });
        await context.close();
    }

    await browser.close();
    console.log('🎉 Proof captures completed!');
})();
