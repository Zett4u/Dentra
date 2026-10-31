import { test, expect } from '@playwright/test';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test('Verify Mobile Google Calendar Month Picker Drawer, Drill-Down, and Return', async ({ page }) => {
    test.setTimeout(90000);

    // 1. Sign in and load mobile calendar
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
    await page.waitForURL('**/app/foundation');

    await page.goto('/app/calendar');
    await page.waitForURL('**/app/calendar*');
    await expect(page.getByTestId('dentra-calendar')).toBeVisible();

    // Wait for calendar events to load
    await expect(page.locator('.fc-dentra-v7')).toBeVisible();
    await page.waitForTimeout(500);

    // 2. Capture mobile Month View showing compact Google Calendar dot chips (Screenshot 4 comparison)
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'verify-mobile-month-chips-with-data.png'),
    });

    // 3. Open Google Calendar Mobile Month Picker Drawer
    const monthToggleBtn = page.getByTestId('mobileMonthDropdownToggle');
    await expect(monthToggleBtn).toBeVisible();
    await monthToggleBtn.click();

    // Verify drawer and horizontal scroll strip are open
    const drawer = page.locator('#mobileMonthPickerDrawer');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('mobile-months-scroll-container')).toBeVisible();

    // Capture open month picker drawer matching Screenshot 4
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'verify-mobile-month-picker-drawer-open.png'),
    });

    // 4. Test selecting date 15 in the mini calendar drawer -> drills into Day View
    const day15Cell = drawer.locator('button[data-testid*="-15"]').first();
    await expect(day15Cell).toBeVisible();
    await day15Cell.click();

    // Verify drawer closed and Day View subheader is visible
    await expect(drawer).toBeHidden();
    await expect(page.getByTestId('mobileDaySubheader')).toBeVisible();

    // Capture Day View drilled down from drawer
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'verify-mobile-day-drilled-from-drawer.png'),
    });

    // 5. Verify that the '< Month' back pill button has been completely removed
    await expect(page.getByTestId('btnMobileBackToMonth')).toHaveCount(0);

    // 6. Test switching back to Month View via the hamburger sidebar menu (Google Calendar Mobile standard)
    const sidebarToggleBtn = page.getByTitle('Main Menu');
    await expect(sidebarToggleBtn).toBeVisible();
    await sidebarToggleBtn.click();

    // Verify sidebar drawer opens
    const sidebar = page.getByTestId('calendar-sidebar');
    await expect(sidebar).toBeVisible();

    // Tap 'Month' in the sidebar views list
    const monthViewBtn = page.getByTestId('sidebar-view-dayGridMonth');
    await expect(monthViewBtn).toBeVisible();
    await monthViewBtn.click();

    // Verify back in Month View and day subheader is hidden
    await expect(page.getByTestId('mobileDaySubheader')).toBeHidden();

    // Capture clean Month View without any '< Month' button
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'verify-mobile-back-to-month-clean.png'),
    });
});
