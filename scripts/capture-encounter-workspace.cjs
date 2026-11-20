const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const OUT_DIR = path.join(__dirname, '../docs/quality-control/doctor-encounter-workspace');
const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
}

async function run() {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    console.log('Logging in as doctor...');
    await page.goto('http://127.0.0.1:8000/login');
    await page.waitForSelector('[data-testid="dev-login-doctor"]', { timeout: 15000 });
    await page.click('[data-testid="dev-login-doctor"]');
    await page.waitForURL('**/app/dcc', { timeout: 15000 });
    console.log('Logged in successfully to DCC.');

    console.log('Navigating to encounter 105...');
    await page.goto('http://127.0.0.1:8000/app/clinical/encounters/105');
    await page.waitForSelector('[data-testid="patient-encounter-header"]', { timeout: 15000 });
    await page.waitForTimeout(1500); // Wait for charts/canvas to render

    // Viewport 1440: Top view (Patient Header + Digital Index Card)
    const p1Path = path.join(OUT_DIR, '01-encounter-header-index-card-1440.png');
    await page.screenshot({ path: p1Path });
    fs.copyFileSync(p1Path, path.join(ARTIFACT_DIR, 'encounter-105-header-index-card-1440.png'));
    console.log('Saved 01-encounter-header-index-card-1440.png');

    // Scroll to Clinical Notes (SOAP)
    await page.locator('#cwSoapNotesContainer').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const p2Path = path.join(OUT_DIR, '02-encounter-soap-notes-toolbar-1440.png');
    await page.screenshot({ path: p2Path });
    fs.copyFileSync(p2Path, path.join(ARTIFACT_DIR, 'encounter-105-soap-notes-toolbar-1440.png'));
    console.log('Saved 02-encounter-soap-notes-toolbar-1440.png');

    // Scroll to Files & Attachments
    await page.locator('#cwAttachmentsContainer').scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const p3Path = path.join(OUT_DIR, '03-encounter-attachments-toolbar-1440.png');
    await page.screenshot({ path: p3Path });
    fs.copyFileSync(p3Path, path.join(ARTIFACT_DIR, 'encounter-105-attachments-toolbar-1440.png'));
    console.log('Saved 03-encounter-attachments-toolbar-1440.png');

    // Full page 1440 view
    const pFull1440 = path.join(OUT_DIR, '04-encounter-full-workspace-1440.png');
    await page.screenshot({ path: pFull1440, fullPage: true });
    fs.copyFileSync(pFull1440, path.join(ARTIFACT_DIR, 'encounter-105-full-workspace-1440.png'));
    console.log('Saved 04-encounter-full-workspace-1440.png');

    // Responsive: 1280px
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    const p1280 = path.join(OUT_DIR, '05-encounter-workspace-1280.png');
    await page.screenshot({ path: p1280 });
    fs.copyFileSync(p1280, path.join(ARTIFACT_DIR, 'encounter-105-workspace-1280.png'));
    console.log('Saved 05-encounter-workspace-1280.png');

    // Responsive: 1024px
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(500);
    const p1024 = path.join(OUT_DIR, '06-encounter-workspace-1024.png');
    await page.screenshot({ path: p1024 });
    fs.copyFileSync(p1024, path.join(ARTIFACT_DIR, 'encounter-105-workspace-1024.png'));
    console.log('Saved 06-encounter-workspace-1024.png');

    // Responsive: 768px
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.waitForTimeout(500);
    const p768 = path.join(OUT_DIR, '07-encounter-workspace-768.png');
    await page.screenshot({ path: p768 });
    fs.copyFileSync(p768, path.join(ARTIFACT_DIR, 'encounter-105-workspace-768.png'));
    console.log('Saved 07-encounter-workspace-768.png');

    // Responsive: 430px (iPhone 14 Pro Max)
    await page.setViewportSize({ width: 430, height: 932 });
    await page.waitForTimeout(500);
    const p430 = path.join(OUT_DIR, '08-encounter-workspace-430.png');
    await page.screenshot({ path: p430 });
    fs.copyFileSync(p430, path.join(ARTIFACT_DIR, 'encounter-105-workspace-430.png'));
    console.log('Saved 08-encounter-workspace-430.png');

    // Responsive: 390px (iPhone 12/13/14)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);
    const p390 = path.join(OUT_DIR, '09-encounter-workspace-390.png');
    await page.screenshot({ path: p390 });
    fs.copyFileSync(p390, path.join(ARTIFACT_DIR, 'encounter-105-workspace-390.png'));
    console.log('Saved 09-encounter-workspace-390.png');

    // Responsive: 360px (Standard compact mobile)
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForTimeout(500);
    const p360 = path.join(OUT_DIR, '10-encounter-workspace-360.png');
    await page.screenshot({ path: p360 });
    fs.copyFileSync(p360, path.join(ARTIFACT_DIR, 'encounter-105-workspace-360.png'));
    console.log('Saved 10-encounter-workspace-360.png');

    await browser.close();
    console.log('All encounter screenshots captured successfully!');
}

run().catch((err) => {
    console.error('Error in capture script:', err);
    process.exit(1);
});
