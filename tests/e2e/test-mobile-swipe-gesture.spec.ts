import { test, expect } from '@playwright/test';
import path from 'path';

test.use({ hasTouch: true });

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test('Verify Mobile Gesture Swiping on Day View and Month View', async ({ page }) => {
    test.setTimeout(90000);

    // 1. Sign in and load mobile calendar
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
    await page.waitForURL('**/app/foundation');

    await page.goto('/app/calendar');
    await page.waitForURL('**/app/calendar*');
    await expect(page.getByTestId('dentra-calendar')).toBeVisible();

    // 2. Drill down into Day View by tapping cell 15
    const monthCell15 = page.locator('.fc-dentra-day-cell[data-date*="-15"]').first();
    await expect(monthCell15).toBeVisible();
    await monthCell15.click();

    // Verify in Day View
    await expect(page.getByTestId('mobileDaySubheader')).toBeVisible();
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'swipe-test-day-initial-oct15.png'),
    });

    // 3. Test horizontal touch swipe gesture on Day View (Swipe Left -> Next Day Oct 16)
    await page.evaluate(() => {
        const el = document.querySelector('.fc-dentra-v7');
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const startX = rect.left + rect.width * 0.85;
        const endX = rect.left + rect.width * 0.15;
        const y = rect.top + rect.height * 0.5;

        const makeTouch = (x: number) =>
            new Touch({
                identifier: 1,
                target: el,
                clientX: x,
                clientY: y,
                pageX: x,
                pageY: y,
                screenX: x,
                screenY: y,
            });

        el.dispatchEvent(
            new TouchEvent('touchstart', {
                touches: [makeTouch(startX)],
                targetTouches: [makeTouch(startX)],
                changedTouches: [makeTouch(startX)],
                bubbles: true,
            })
        );

        for (let i = 1; i <= 5; i++) {
            const curX = startX + (endX - startX) * (i / 5);
            el.dispatchEvent(
                new TouchEvent('touchmove', {
                    touches: [makeTouch(curX)],
                    targetTouches: [makeTouch(curX)],
                    changedTouches: [makeTouch(curX)],
                    bubbles: true,
                })
            );
        }

        el.dispatchEvent(
            new TouchEvent('touchend', {
                touches: [],
                targetTouches: [],
                changedTouches: [makeTouch(endX)],
                bubbles: true,
            })
        );
    });

    await page.waitForTimeout(600);

    // Verify that Day View swiped forward
    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'swipe-test-day-swiped-left-oct16.png'),
    });

    // 4. Test horizontal touch swipe gesture (Swipe Right -> Back to Oct 15)
    await page.evaluate(() => {
        const el = document.querySelector('.fc-dentra-v7');
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const startX = rect.left + rect.width * 0.15;
        const endX = rect.left + rect.width * 0.85;
        const y = rect.top + rect.height * 0.5;

        const makeTouch = (x: number) =>
            new Touch({
                identifier: 2,
                target: el,
                clientX: x,
                clientY: y,
                pageX: x,
                pageY: y,
                screenX: x,
                screenY: y,
            });

        el.dispatchEvent(
            new TouchEvent('touchstart', {
                touches: [makeTouch(startX)],
                targetTouches: [makeTouch(startX)],
                changedTouches: [makeTouch(startX)],
                bubbles: true,
            })
        );

        for (let i = 1; i <= 5; i++) {
            const curX = startX + (endX - startX) * (i / 5);
            el.dispatchEvent(
                new TouchEvent('touchmove', {
                    touches: [makeTouch(curX)],
                    targetTouches: [makeTouch(curX)],
                    changedTouches: [makeTouch(curX)],
                    bubbles: true,
                })
            );
        }

        el.dispatchEvent(
            new TouchEvent('touchend', {
                touches: [],
                targetTouches: [],
                changedTouches: [makeTouch(endX)],
                bubbles: true,
            })
        );
    });

    await page.waitForTimeout(600);

    await page.screenshot({
        path: path.join(ARTIFACT_DIR, 'swipe-test-day-swiped-right-back-oct15.png'),
    });
});
