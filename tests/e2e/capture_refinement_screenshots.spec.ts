import { test, expect } from '@playwright/test';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 Calendar UI Visual Refinement Screenshot Battery', () => {
    test.setTimeout(180000);

    test('Capture clean multi-viewport screenshots for Month, Week, and Day views', async ({ page }) => {
        // 1. Log in as Receptionist
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Go to /app/calendar
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // Ensure we are in October 2026
        while (!(await page.getByTestId('calendar-header-title').textContent())?.includes('October 2026')) {
            const text = (await page.getByTestId('calendar-header-title').textContent()) || '';
            if (text.includes('November') || text.includes('December') || text.includes('2027')) {
                await page.getByTestId('btnPrevDate').click();
            } else {
                await page.getByTestId('btnNextDate').click();
            }
            await page.waitForTimeout(150);
        }

        // --- 1. Desktop Month View (1440x900) ---
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByTestId('calendar-view-dayGridMonth').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-desktop-1440x900.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-desktop-1440x900.png');

        // --- 2. Desktop Week View (1440x900) ---
        await page.getByTestId('calendar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-desktop-1440x900.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-desktop-1440x900.png');

        // --- 3. Desktop Day View (1440x900) ---
        await page.getByTestId('calendar-view-timeGridDay').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-desktop-1440x900.png`,
            fullPage: false,
        });
        console.log('Captured refinement-day-desktop-1440x900.png');

        // --- 4. Laptop Week View (1366x768) ---
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.getByTestId('calendar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-laptop-1366x768.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-laptop-1366x768.png');

        // --- 5. Dense Popover on 1024x575 ---
        await page.setViewportSize({ width: 1024, height: 575 });
        await page.getByTestId('calendar-view-dayGridMonth').click();
        await page.waitForTimeout(600);

        // Click "+more" link on dense day
        const moreLinks = page.locator('.fc-dentra-more-link, .fc-more-link');
        const count = await moreLinks.count();
        if (count > 0) {
            await moreLinks.first().click();
            await page.waitForTimeout(500);
            await page.screenshot({
                path: `${ARTIFACT_DIR}/refinement-month-dense-popover-1024x575.png`,
                fullPage: false,
            });
            console.log('Captured refinement-month-dense-popover-1024x575.png');

            // Close popover
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
        }

        // --- 6. Tablet Portrait Month View (768x1024) ---
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.getByTestId('calendar-view-dayGridMonth').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-tablet-768x1024.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-tablet-768x1024.png');

        // --- 7. Tablet Portrait Week View (768x1024) ---
        await page.getByTestId('calendar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-tablet-768x1024.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-tablet-768x1024.png');

        // --- 8. Mobile Month View (390x844) ---
        await page.setViewportSize({ width: 390, height: 844 });
        // On mobile, switch via sidebar drawer
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.getByTestId('sidebar-view-dayGridMonth').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-mobile-390x844.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-mobile-390x844.png');

        // --- 9. Mobile Week View (390x844) ---
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.getByTestId('sidebar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-mobile-390x844.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-mobile-390x844.png');

        // --- 10. Mobile Day View (390x844) ---
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.getByTestId('sidebar-view-timeGridDay').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-mobile-390x844.png`,
            fullPage: false,
        });
        console.log('Captured refinement-day-mobile-390x844.png');

        // --- 11. Mobile Day View on iPhone Pro Max (430x932) ---
        await page.setViewportSize({ width: 430, height: 932 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-mobile-430x932.png`,
            fullPage: false,
        });
        console.log('Captured refinement-day-mobile-430x932.png');
    });
});
