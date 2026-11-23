const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/patient-records-qa';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  const viewports = [
    { name: 'mobile-390', width: 390, height: 844, isMobile: true },
    { name: 'mobile-360', width: 360, height: 800, isMobile: true },
    { name: 'desktop-1440', width: 1440, height: 900, isMobile: false }
  ];

  for (const vp of viewports) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 2
    });
    const page = await ctx.newPage();

    // Prevent background SSE streaming from locking PHP single-process dev server
    await page.route('/api/v1/sse', route => route.abort());
    await page.route('/app/calendar/stream', route => route.abort());

    // Log in as doctor
    await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/**', { waitUntil: 'domcontentloaded' });

    // ==========================================
    // 1. Patient Directory (General & Action buttons)
    // ==========================================
    await page.goto('http://127.0.0.1:8000/app/patients', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    // Screenshot 1 & 2: Patient Directory
    await page.screenshot({ path: path.join(OUT, `01-patient-directory-${vp.name}.png`), fullPage: false });

    // Scroll to see first cards with actions clearly
    if (vp.isMobile) {
      const firstCard = page.locator('[data-testid^="mobile-patient-card-"]').first();
      if (await firstCard.count() > 0) {
        await firstCard.scrollIntoViewIfNeeded();
        await page.screenshot({ path: path.join(OUT, `02-patient-directory-card-actions-${vp.name}.png`), fullPage: false });
      }
    } else {
      await page.screenshot({ path: path.join(OUT, `02-patient-directory-card-actions-${vp.name}.png`), fullPage: false });
    }

    // ==========================================
    // 3 & 4. Patient Profile Header & Medical Alerts
    // ==========================================
    await page.goto('http://127.0.0.1:8000/app/patients/1?tab=overview', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);

    // Header Screenshot
    const header = page.locator('[data-testid="persistent-patient-header"]');
    if (await header.count() > 0) {
      await header.screenshot({ path: path.join(OUT, `03-patient-profile-header-${vp.name}.png`) });
    }

    // Medical alerts section screenshot
    const alerts = page.locator('[data-testid="spi-medical-alert-banner"]');
    if (await alerts.count() > 0) {
      await alerts.screenshot({ path: path.join(OUT, `04-patient-medical-alerts-${vp.name}.png`) });
    }

    // ==========================================
    // 5. Patient Record Overview
    // ==========================================
    await page.screenshot({ path: path.join(OUT, `05-patient-record-overview-${vp.name}.png`), fullPage: false });

    // ==========================================
    // Helper function to switch tabs via UI click or router
    // ==========================================
    const switchTab = async (tabId) => {
      if (vp.isMobile) {
        // Try clicking direct mobile tab button first
        const directTab = page.locator(`[data-testid="patient-tab-${tabId}"]`);
        if (await directTab.isVisible()) {
          await directTab.click();
        } else {
          // Open More bottom sheet and click item
          const moreBtn = page.locator('[data-testid="patient-section-trigger"]');
          if (await moreBtn.isVisible()) {
            await moreBtn.click();
            await page.waitForTimeout(300);
            const sheetItem = page.locator(`[data-testid="patient-section-item-${tabId}"]`);
            if (await sheetItem.isVisible()) {
              await sheetItem.click();
            }
          }
        }
      } else {
        const desktopTab = page.locator(`[data-testid="desktop-tab-${tabId}"]`);
        if (await desktopTab.isVisible()) {
          await desktopTab.click();
        } else {
          await page.goto(`http://127.0.0.1:8000/app/patients/1?tab=${tabId}`, { waitUntil: 'domcontentloaded' });
        }
      }
      await page.waitForTimeout(600);
    };

    // ==========================================
    // 6. Patient Record Workspace (Treatment Ledger)
    // ==========================================
    await switchTab('ledger');
    await page.screenshot({ path: path.join(OUT, `06-patient-record-workspace-${vp.name}.png`), fullPage: false });

    // ==========================================
    // 7. Patient Record Packages
    // ==========================================
    await switchTab('package');
    await page.screenshot({ path: path.join(OUT, `07-patient-record-packages-${vp.name}.png`), fullPage: false });

    // ==========================================
    // 8. Patient Record Billing (Invoices)
    // ==========================================
    await switchTab('billing');
    await page.screenshot({ path: path.join(OUT, `08-patient-record-billing-${vp.name}.png`), fullPage: false });

    // ==========================================
    // 9. Patient Record History
    // ==========================================
    await switchTab('timeline');
    await page.screenshot({ path: path.join(OUT, `09-patient-record-history-${vp.name}.png`), fullPage: false });

    // ==========================================
    // 10. Patient Record Sections BottomSheet (Mobile only)
    // ==========================================
    if (vp.isMobile) {
      const trigger = page.locator('[data-testid="patient-section-trigger"]');
      if (await trigger.count() > 0) {
        await trigger.click();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(OUT, `10-patient-record-sections-bottomsheet-${vp.name}.png`), fullPage: false });
        // Close bottom sheet
        const closeBtn = page.locator('[data-testid="bottom-sheet-close"]');
        if (await closeBtn.isVisible()) {
          await closeBtn.click();
        }
      }
    }

    // ==========================================
    // 11. DCC Command Center Mobile Cards & Filter Bar
    // ==========================================
    await page.goto('http://127.0.0.1:8000/app/dcc', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, `11-dcc-command-center-${vp.name}.png`), fullPage: false });

    await ctx.close();
  }

  await browser.close();
  console.log('Finished capturing all 10 required audit views across mobile and desktop.');
})();
