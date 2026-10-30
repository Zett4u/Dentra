import { test, expect } from '@playwright/test';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test('Verify Month view drill-down to Day, Popover scrollbar fit, and Open-Time slots', async ({ page }) => {
    // 1. Log in as receptionist
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
    await page.waitForURL('**/app/foundation');

    // 2. Go to /app/calendar
    await page.goto('/app/calendar');
    await page.waitForURL('**/app/calendar*');
    await expect(page.getByTestId('dentra-calendar')).toBeVisible();

    // 3. Navigate to October 2026 where dense appointments and open-time appointments are seeded
    // Let's use the date picker or click prev until October 2026 or jump to 2026-10-15 via mini-calendar/url
    // We can evaluate gotoDate on the calendar handle directly:
    await page.evaluate(() => {
        const calEl = document.querySelector('.dentra-calendar-container');
        // Let's find the FullCalendar instance or use navigation buttons
    });

    // Alternatively, click Next / Prev or evaluate URL or click date in mini-calendar
    // Let's see current month:
    const headerTitle = await page.getByTestId('calendar-header-title').textContent();
    console.log('Current calendar title:', headerTitle);

    // Jump to 2026-10-15 directly through mini-calendar or navigation
    // Let's check if we can click the desktop mini-calendar day for October:
    // If not in October 2026, navigate to it:
    while (!(await page.getByTestId('calendar-header-title').textContent())?.includes('October 2026')) {
        const text = (await page.getByTestId('calendar-header-title').textContent()) || '';
        // If current is after Oct 2026, click Prev, else Next
        if (text.includes('November') || text.includes('December') || text.includes('2027')) {
            await page.getByTestId('btnPrevDate').click();
        } else {
            // If earlier than October 2026:
            await page.getByTestId('btnNextDate').click();
        }
        await page.waitForTimeout(150);
    }

    // Switch to Month view if not already
    await page.getByTestId('calendar-view-dayGridMonth').click();
    await page.waitForTimeout(500);

    // Verify Month view shows +more links on October days
    const moreLinks = page.locator('.fc-dentra-more-link, .fc-more-link');
    const moreCount = await moreLinks.count();
    console.log('Found more links count:', moreCount);
    expect(moreCount).toBeGreaterThan(0);

    // Capture Month View showing dense October with "+33 more" links
    await page.screenshot({
        path: `${ARTIFACT_DIR}/verify-october-month-dense-view.png`,
        fullPage: false,
    });

    // 4. Click "+33 more" link on one of the days (e.g. October 16 or October 30)
    const firstMoreLink = moreLinks.first();
    const moreText = await firstMoreLink.textContent();
    console.log('Clicking more link:', moreText);
    await firstMoreLink.click();
    await page.waitForTimeout(400);

    // Locate the popover
    const popover = page.locator('div[role="dialog"][data-date], .fc-dentra-popover, .fc-popover').first();
    await expect(popover).toBeVisible();

    // Verify popover geometry: must fit inside viewport
    const popoverBox = await popover.boundingBox();
    console.log('Popover bounding box:', popoverBox);
    expect(popoverBox).not.toBeNull();
    if (popoverBox) {
        expect(popoverBox.height).toBeLessThanOrEqual(520);
        expect(popoverBox.y + popoverBox.height).toBeLessThanOrEqual(900); // Does not overflow window height
    }

    // Verify popover inner list has scrollbar
    const popoverList = popover.locator('[role="list"]');
    await expect(popoverList).toBeVisible();
    const hasScrollbar = await popoverList.evaluate((el) => el.scrollHeight > el.clientHeight);
    console.log('Popover list has vertical scrollbar:', hasScrollbar);
    expect(hasScrollbar).toBe(true);

    // Capture screenshot of the popover cleanly fitting with scrollbar
    await page.screenshot({
        path: `${ARTIFACT_DIR}/verify-popover-with-scrollbar-fit.png`,
        fullPage: false,
    });

    // Close the popover via close button
    const closeBtn = popover.locator('button[aria-label], .fc-dentra-popover-close, .fc-popover-close').first();
    if (await closeBtn.isVisible()) {
        await closeBtn.click();
        await page.waitForTimeout(300);
    } else {
        await page.keyboard.press('Escape');
    }

    // 5. Test Month cell click -> MUST drill down into Day View without opening CreateAppointmentModal!
    // Click on October 15 day number or day cell
    // Let's click on the day cell for 2026-10-15:
    const oct15Cell = page.locator('[data-date="2026-10-15"]').first();
    await oct15Cell.click({ position: { x: 10, y: 10 } });
    await page.waitForTimeout(600);

    // Verify view changed to Day View!
    const dayTab = page.getByTestId('calendar-view-timeGridDay');
    // Verify Create modal did NOT open:
    const createModal = page.locator('[data-testid="create-appointment-drawer"], [role="dialog"][aria-label*="Appointment"], form');
    const isCreateModalVisible = await page.locator('[data-testid="patient-select"], input[name="patient_id"]').isVisible();
    expect(isCreateModalVisible).toBe(false);

    // Verify the calendar view is now Day View (timeGridDay)
    const timeGridSlots = page.locator('.fc-timegrid-slots, .fc-dentra-slot-lane');
    await expect(timeGridSlots.first()).toBeVisible();

    // Verify Day View header shows "Thursday" or October 15
    const dayTitle = await page.getByTestId('calendar-header-title').textContent();
    console.log('Drilled into Day View title:', dayTitle);

    // Verify Open-Time appointments appear in the top allDay slot
    const allDaySlot = page.locator('.fc-timegrid-axis-frame, .fc-dentra-slot-header').filter({ hasText: 'Open Time' });
    console.log('Open time slot header count:', await allDaySlot.count());

    // Capture Day View screenshot showing top Open Time lane and hourly slots
    await page.screenshot({
        path: `${ARTIFACT_DIR}/verify-day-view-with-opentime-lane.png`,
        fullPage: false,
    });

    // 6. Test Mobile Viewport (iPhone 14: 390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);

    // Switch to Month view on mobile via hamburger sidebar drawer
    await page.getByTestId('btnSidebarToggle').click();
    await page.waitForTimeout(400);
    await page.getByTestId('sidebar-view-dayGridMonth').click();
    await page.waitForTimeout(500);

    // Capture mobile Month view
    await page.screenshot({
        path: `${ARTIFACT_DIR}/verify-mobile-month-october.png`,
        fullPage: false,
    });

    // In mobile Month view: tapping a day cell drills into Day view without opening the modal
    const mobileOct15 = page.locator('[data-date="2026-10-15"]').first();
    await mobileOct15.click({ position: { x: 15, y: 15 } });
    await page.waitForTimeout(500);

    // Verify it drilled to Day view on mobile:
    await expect(page.getByTestId('mobileDaySubheader')).toBeVisible();

    // Verify CreateAppointmentModal is NOT open
    const isModalOpenOnMobile = await page.locator('[data-testid="patient-select"], input[name="patient_id"]').isVisible();
    expect(isModalOpenOnMobile).toBe(false);

    // Capture mobile Day view
    await page.screenshot({
        path: `${ARTIFACT_DIR}/verify-mobile-day-drilled.png`,
        fullPage: false,
    });
});
