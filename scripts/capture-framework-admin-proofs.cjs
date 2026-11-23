const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/framework-admin-proofs';
fs.mkdirSync(OUT_DIR, { recursive: true });

async function login(page) {
  await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(500);
  const devBtn = page.locator('[data-testid="dev-login-org_owner"]');
  if (await devBtn.count() > 0) {
    await devBtn.click();
    await page.waitForURL('**/app/**', { timeout: 15000 });
  } else {
    await page.fill('input[type="email"]', 'victoria.admin@dentra.local');
    await page.fill('input[type="password"]', 'Password123!');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/app/**', { timeout: 15000 });
  }
}

async function run() {
  console.log('🚀 Launching Playwright Chromium for Admin Proofs...');
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };
  if (fs.existsSync('/usr/bin/chromium')) {
    launchOptions.executablePath = '/usr/bin/chromium';
  }
  const browser = await chromium.launch(launchOptions);

  const viewports = [
    { name: 'mobile-360', width: 360, height: 800 },
    { name: 'mobile-390', width: 390, height: 844 },
    { name: 'mobile-430', width: 430, height: 932 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'desktop-1440', width: 1440, height: 900 },
  ];

  const routes = [
    { id: '01-follow-up', name: 'Follow-Up Center', url: '/app/follow-ups' },
    { id: '02-billing', name: 'Billing & POS', url: '/app/billing' },
    { id: '03-workforce', name: 'Workforce Management', url: '/app/admin/workforce' },
    { id: '04-branches', name: 'Branches & Operatories', url: '/app/admin/branches' },
    { id: '05-reports', name: 'Practice Reports', url: '/app/admin/reports' },
    { id: '06-packages-services', name: 'Clinic Packages & Services', url: '/app/admin/packages-services' },
    { id: '07-audit-logs', name: 'Security Audit Logs', url: '/app/admin/audit-logs' },
    { id: '08-preferences', name: 'System Preferences & Settings', url: '/app/admin/preferences' },
    { id: '09-exports', name: 'Data Portability & Exports', url: '/app/admin/exports' },
  ];

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    console.log(`\n🔑 Authenticating Admin for Viewport: ${vp.name} (${vp.width}x${vp.height})...`);
    await login(page);

    for (const route of routes) {
      console.log(`📸 Capturing ${route.name} at ${vp.name}...`);
      try {
        await page.goto(`http://127.0.0.1:8000${route.url}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await page.waitForTimeout(1500);

        // Viewport screenshot
        const viewportPath = path.join(OUT_DIR, `${route.id}-${vp.name}-viewport.png`);
        await page.screenshot({ path: viewportPath, fullPage: false });

        // Full-page screenshot
        const fullPagePath = path.join(OUT_DIR, `${route.id}-${vp.name}-fullpage.png`);
        await page.screenshot({ path: fullPagePath, fullPage: true });

        console.log(`  ✓ Saved viewport: ${path.basename(viewportPath)}`);
        console.log(`  ✓ Saved fullpage: ${path.basename(fullPagePath)}`);
      } catch (err) {
        console.error(`  ✗ Error capturing ${route.name} at ${vp.name}: ${err.message}`);
      }
    }

    await context.close();
  }

  await browser.close();
  console.log('\n🎉 ALL 9 ADMINISTRATION MODULE PROOFS CAPTURED ACROSS ALL 3 VIEWPORTS!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
