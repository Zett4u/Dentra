const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe/patient-records-qa';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await context.newPage();

  // Login
  await page.goto('http://127.0.0.1:8000/login');
  await page.click('[data-testid="dev-login-org_owner"]');
  await page.waitForURL('**/app/**');

  console.log('Logged in successfully');

  // ==========================================
  // 1. Patient Records Workspace (Mobile 390x844)
  // ==========================================
  await page.goto('http://127.0.0.1:8000/app/patients/1?tab=overview', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);

  // Click More button in Patient Records
  const patientMoreBtn = page.locator('[data-testid="patient-section-trigger"]');
  await patientMoreBtn.waitFor({ state: 'visible', timeout: 5000 });
  await patientMoreBtn.click();
  await page.waitForTimeout(400);

  // Verify sheet title is "Patient Record"
  const patientSheet = page.locator('[data-testid="patient-sections-sheet"]');
  await patientSheet.waitFor({ state: 'visible', timeout: 5000 });

  const patientSheetText = await patientSheet.innerText();
  console.log('--- Patient Records Sheet Content ---');
  console.log(patientSheetText);

  // Screenshot open sheet
  await page.screenshot({ path: path.join(OUT, 'patient-more-sheet-390.png') });
  console.log('Saved patient-more-sheet-390.png');

  // Test search filtering inside Patient Records sheet
  const patientSearch = page.locator('[data-testid="patient-sections-search"]');
  await patientSearch.fill('billing');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, 'patient-more-sheet-filtered-390.png') });
  console.log('Saved patient-more-sheet-filtered-390.png');

  // Close sheet by pressing Escape or clicking outside
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // ==========================================
  // 2. DCC Encounter Workspace (Mobile 390x844)
  // ==========================================
  await page.goto('http://127.0.0.1:8000/app/clinical/encounters/24', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);

  // Click More button in DCC Encounter
  const dccMoreBtn = page.locator('[data-testid="cw-m-more"]');
  await dccMoreBtn.waitFor({ state: 'visible', timeout: 5000 });
  await dccMoreBtn.click();
  await page.waitForTimeout(400);

  // Verify sheet is open
  const dccSheet = page.locator('[data-testid="cw-m-sheet"]');
  await dccSheet.waitFor({ state: 'visible', timeout: 5000 });

  const dccSheetText = await dccSheet.innerText();
  console.log('--- DCC Encounter Sheet Content ---');
  console.log(dccSheetText);

  // Screenshot open sheet
  await page.screenshot({ path: path.join(OUT, 'dcc-more-sheet-390.png') });
  console.log('Saved dcc-more-sheet-390.png');

  // Test search filtering inside DCC sheet
  const dccSearch = page.locator('[data-testid="cw-m-sections-search"]');
  await dccSearch.fill('history');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(OUT, 'dcc-more-sheet-filtered-390.png') });
  console.log('Saved dcc-more-sheet-filtered-390.png');

  await browser.close();
  console.log('Visual QA complete!');
})();
