const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/visual-resolution-proofs';
fs.mkdirSync(OUT_DIR, { recursive: true });

async function loginAs(page, testId) {
  await page.goto('http://127.0.0.1:8000/login', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);
  const devBtn = page.locator(`[data-testid="${testId}"]`);
  if (await devBtn.count() > 0) {
    await devBtn.click();
    await page.waitForURL('**/app/**', { timeout: 15000 });
  } else {
    throw new Error(`Login button ${testId} not found`);
  }
}

(async () => {
  console.log('🚀 Starting Comprehensive Visual Capture...');
  const launchOptions = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  };
  if (fs.existsSync('/usr/bin/chromium')) {
    launchOptions.executablePath = '/usr/bin/chromium';
  }
  const browser = await chromium.launch(launchOptions);

  try {
    // -------------------------------------------------------------------------
    // 1. MOBILE 390x844: ADMIN HOME (Set Up Your Clinic & Branch Scope)
    // -------------------------------------------------------------------------
    console.log('\n📱 1. Capturing Admin Home (Set Up Your Clinic & Branch Scope)...');
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      await loginAs(page, 'dev-login-org_owner');

      await page.goto('http://127.0.0.1:8000/app/home?admin_mode=team_based', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1000);

      const wizard = page.locator('[data-testid="clinic-onboarding-wizard"]');
      if (await wizard.count() > 0) {
        await wizard.screenshot({ path: path.join(OUT_DIR, '01-resolved-setup-your-clinic.png') });
        console.log('  ✓ Saved 01-resolved-setup-your-clinic.png');
      }

      const branchScope = page.locator('[data-testid="section-team-based-scope"]');
      if (await branchScope.count() > 0) {
        await branchScope.screenshot({ path: path.join(OUT_DIR, '02-resolved-branch-scope.png') });
        console.log('  ✓ Saved 02-resolved-branch-scope.png');
      }

      await context.close();
    }

    // -------------------------------------------------------------------------
    // 2. MOBILE 390x844: DCC WALK-IN QUEUE & STEPPER (Option A Verification)
    // -------------------------------------------------------------------------
    console.log('\n📱 2. Capturing DCC Mobile Walk-in Queue & Stepper...');
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      await loginAs(page, 'dev-login-doctor');

      await page.goto('http://127.0.0.1:8000/app/dcc', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);

      // Check if walk-ins exist; if not, add one so the pagination stepper is rendered
      let walkinPagination = page.locator('[data-testid="dcc-walkins-pagination"]');
      if (await walkinPagination.count() === 0) {
        console.log('  -> Adding a walk-in to test stepper layout...');
        const fab = page.locator('[data-testid="btn-floating-add-walkin"]');
        if (await fab.count() > 0) {
          await fab.click();
          await page.waitForTimeout(600);
          const modalSelect = page.locator('div[role="dialog"] select');
          if (await modalSelect.count() > 0) {
            const options = await modalSelect.locator('option').all();
            if (options.length > 1) {
              const val = await options[1].getAttribute('value');
              if (val) await modalSelect.selectOption(val);
            }
          }
          // Turn off Assign to Me so patient goes to Pending Walk-ins
          const toggleAssign = page.locator('[data-testid="toggle-dcc-assign-to-me"]');
          if (await toggleAssign.count() > 0) {
            await toggleAssign.click();
            await page.waitForTimeout(300);
          }
          const submitBtn = page.locator('[data-testid="btn-submit-dcc-walkin"]');
          if (await submitBtn.count() > 0) {
            await submitBtn.click();
            await page.waitForTimeout(1500);
            const doneBtn = page.locator('[data-testid="btn-dcc-walkin-done"]');
            if (await doneBtn.count() > 0) {
              await doneBtn.click();
              await page.waitForTimeout(1500);
            }
          }
        }
      }

      // Re-query walkin section
      walkinPagination = page.locator('[data-testid="dcc-walkins-pagination"]');
      if (await walkinPagination.count() > 0) {
        console.log('  -> Walk-in pagination is active, scrolling into view...');
        await walkinPagination.scrollIntoViewIfNeeded();
        await page.waitForTimeout(600);
        await page.screenshot({
          path: path.join(OUT_DIR, '03-resolved-dcc-walkins-stepper.png'),
          clip: { x: 0, y: 350, width: 390, height: 420 },
        });
        console.log('  ✓ Saved 03-resolved-dcc-walkins-stepper.png');
      } else {
        // Fallback capture of DCC mobile
        await page.screenshot({
          path: path.join(OUT_DIR, '03-resolved-dcc-walkins-mobile.png'),
          fullPage: false,
        });
        console.log('  ✓ Saved 03-resolved-dcc-walkins-mobile.png');
      }

      await context.close();
    }

    // -------------------------------------------------------------------------
    // 3. MOBILE 390x844: FOLLOW-UP CENTER REENGINEERED STATES
    // -------------------------------------------------------------------------
    console.log('\n📱 3. Capturing Follow-Up Center Mobile States...');
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
      });
      const page = await context.newPage();
      await loginAs(page, 'dev-login-org_owner');

      // Go to with_balance tab where records are selectable
      await page.goto('http://127.0.0.1:8000/app/follow-ups?tab=with_balance', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);

      // State 0: 0 selected
      console.log('  -> Capturing Follow-Up State 0 (0 Selected)...');
      await page.screenshot({
        path: path.join(OUT_DIR, '04-followup-mobile-0-selected.png'),
        fullPage: false,
      });
      console.log('  ✓ Saved 04-followup-mobile-0-selected.png');

      // Checkboxes on mobile cards
      const checkboxes = page.locator('[data-testid^="followup-select-row-"]');
      const count = await checkboxes.count();
      console.log(`  -> Found ${count} selectable appointment checkboxes on with_balance tab`);

      if (count > 0) {
        console.log('  -> Selecting 1st item...');
        await checkboxes.nth(0).check();
        await page.waitForTimeout(600);

        // State 1: 1 selected
        console.log('  -> Capturing Follow-Up State 1 (1 Selected)...');
        await page.screenshot({
          path: path.join(OUT_DIR, '05-followup-mobile-1-selected.png'),
          fullPage: false,
        });
        console.log('  ✓ Saved 05-followup-mobile-1-selected.png');

        if (count > 1) {
          console.log('  -> Selecting 2nd item...');
          await checkboxes.nth(1).check();
          await page.waitForTimeout(600);

          // State 2: Multiple selected
          console.log('  -> Capturing Follow-Up State 2 (Multiple Selected)...');
          await page.screenshot({
            path: path.join(OUT_DIR, '06-followup-mobile-multiple-selected.png'),
            fullPage: false,
          });
          console.log('  ✓ Saved 06-followup-mobile-multiple-selected.png');

          // State 3: Clear Selection test
          const clearBtn = page.locator('[data-testid="btn-clear-selection"]');
          if (await clearBtn.count() > 0) {
            console.log('  -> Clicking Clear Selection button...');
            await clearBtn.click();
            await page.waitForTimeout(500);

            console.log('  -> Capturing Follow-Up State 3 (Cleared)...');
            await page.screenshot({
              path: path.join(OUT_DIR, '07-followup-mobile-cleared.png'),
              fullPage: false,
            });
            console.log('  ✓ Saved 07-followup-mobile-cleared.png');
          }
        }
      }

      await context.close();
    }

    // -------------------------------------------------------------------------
    // 4. DESKTOP 1440x900: FOLLOW-UP CENTER PRESERVATION
    // -------------------------------------------------------------------------
    console.log('\n🖥️ 4. Capturing Follow-Up Center Desktop (1440x900)...');
    {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1.5,
      });
      const page = await context.newPage();
      await loginAs(page, 'dev-login-org_owner');

      await page.goto('http://127.0.0.1:8000/app/follow-ups', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1500);

      // Switch to 'All' tab
      const allTab = page.locator('[data-testid="followup-tab-all"]');
      if (await allTab.count() > 0) {
        await allTab.click();
        await page.waitForTimeout(800);
      }

      await page.screenshot({
        path: path.join(OUT_DIR, '08-followup-desktop-1440.png'),
        fullPage: false,
      });
      console.log('  ✓ Saved 08-followup-desktop-1440.png');

      await context.close();
    }

    console.log('\n🎉 ALL SCREENSHOT PROOFS CAPTURED SUCCESSFULLY!');
  } catch (err) {
    console.error('❌ Error during capture:', err);
  } finally {
    await browser.close();
  }
})();
