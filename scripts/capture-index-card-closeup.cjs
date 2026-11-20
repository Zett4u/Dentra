const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

async function run() {
    const browser = await chromium.launch({ headless: true });
    
    // Desktop 1440
    const page1440 = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page1440.goto('http://127.0.0.1:8000/login');
    await page1440.waitForSelector('[data-testid="dev-login-doctor"]');
    await page1440.click('[data-testid="dev-login-doctor"]');
    await page1440.waitForURL('**/app/dcc');
    await page1440.goto('http://127.0.0.1:8000/app/clinical/encounters/105');
    await page1440.waitForSelector('#cwDigitalIndexCardContainer');
    
    // Switch to Digital Index Card view mode by clicking the button in the view switcher
    await page1440.locator('button:has-text("Digital Index Card")').first().click();
    await page1440.waitForTimeout(600);
    
    const card1440 = page1440.locator('#cwDigitalIndexCardContainer');
    await card1440.screenshot({ path: path.join(ARTIFACT_DIR, 'digital-index-card-closeup-1440.png') });
    console.log('Saved digital-index-card-closeup-1440.png');
    
    // Tablet 1024
    await page1440.setViewportSize({ width: 1024, height: 800 });
    await page1440.waitForTimeout(500);
    await card1440.screenshot({ path: path.join(ARTIFACT_DIR, 'digital-index-card-closeup-1024.png') });
    console.log('Saved digital-index-card-closeup-1024.png');
    
    // Mobile 390
    await page1440.setViewportSize({ width: 390, height: 844 });
    await page1440.waitForTimeout(500);
    await card1440.screenshot({ path: path.join(ARTIFACT_DIR, 'digital-index-card-closeup-390.png') });
    console.log('Saved digital-index-card-closeup-390.png');

    await browser.close();
}

run().catch(err => {
    console.error(err);
    process.exit(1);
});
