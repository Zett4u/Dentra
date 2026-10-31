import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test('Inspect Agenda View on Desktop and Mobile', async ({ page }) => {
    test.setTimeout(60000);

    // 1. Desktop login
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
    await page.waitForURL('**/app/foundation');

    await page.goto('/app/calendar');
    await page.waitForURL('**/app/calendar*');
    await expect(page.getByTestId('dentra-calendar')).toBeVisible();

    // 2. Switch to Agenda view on desktop
    const agendaBtn = page.locator('button:has-text("Agenda")').first();
    await agendaBtn.click();
    await page.waitForTimeout(500);

    // Capture desktop agenda screenshot
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'current-agenda-desktop.png'),
    });

    // 3. Switch to Mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(500);

    // Capture mobile agenda screenshot
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'current-agenda-mobile.png'),
    });

    // Inspect list elements in DOM
    const listHtml = await page.evaluate(() => {
        const listContainer = document.querySelector('.fc-list, .fc-dentra-v7');
        return listContainer ? listContainer.outerHTML.substring(0, 2000) : 'Not found';
    });
    console.log('LIST HTML PREVIEW:', listHtml);
});

