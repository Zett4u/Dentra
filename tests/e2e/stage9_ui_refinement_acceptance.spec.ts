import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const SCREENSHOT_DIR = '/home/zendrick/projects/Clinic/docs/quality-control/screenshots/stage9';

const REQUIRED_VIEWPORTS = [
    { name: '320', width: 320, height: 568, isMobile: true, screenshot: 's9-home-320.png' },
    { name: '360', width: 360, height: 800, isMobile: true, screenshot: 's9-home-360.png' },
    { name: '375', width: 375, height: 812, isMobile: true, screenshot: null },
    { name: '390', width: 390, height: 844, isMobile: true, screenshot: 's9-home-390.png' },
    { name: '412', width: 412, height: 915, isMobile: true, screenshot: null },
    { name: '430', width: 430, height: 932, isMobile: true, screenshot: null },
    { name: '768', width: 768, height: 1024, isMobile: false, screenshot: 's9-home-768.png' },
    { name: '1280', width: 1280, height: 800, isMobile: false, screenshot: null },
    { name: '1440', width: 1440, height: 900, isMobile: false, screenshot: 's9-home-1440.png' },
    {
        name: '844x390-landscape',
        width: 844,
        height: 390,
        isMobile: true,
        screenshot: 's9-home-landscape-844x390.png',
    },
] as const;

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
    const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        hasOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    }));

    expect(
        metrics.hasOverflow,
        `Horizontal overflow detected on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
    ).toBe(false);
}

test.describe('Stage 9 UI Shell Refinement, Notifications, Subscription & 10-Viewport Acceptance', () => {
    test.setTimeout(240000);

    test.beforeAll(() => {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    });

    test('Desktop (1440x900) Persistent Collapsible Sidebar, Real Notification Bell, Subscription Indicator & Account Menu', async ({
        page,
    }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**');

        await page.goto('/app/home');
        await page.waitForLoadState('networkidle');

        // 1. Persistent desktop left sidebar is visible & expanded by default on >= 1024px
        const sidebar = page.locator('#clinic-sidebar-nav');
        await expect(sidebar).toBeVisible();
        await expect(sidebar).toHaveAttribute('data-open', 'true');
        await expect(page.getByTestId('nav-drawer-toggle')).toBeHidden();
        const expandedBox = await sidebar.boundingBox();
        expect(expandedBox?.width ?? 0).toBeGreaterThanOrEqual(240);

        // 2. Zero header-active-branch-pill; real NotificationBell present
        await expect(page.getByTestId('header-active-branch-pill')).toHaveCount(0);
        await expect(page.getByTestId('notification-bell-button')).toBeVisible();

        // 3. Subscription indicator visible in top header on desktop (no duplicate in-page card on >= 768px)
        const compactIndicator = page.locator('header [data-testid="subscription-indicator"][data-variant="compact"]').first();
        await expect(compactIndicator).toBeVisible();
        await expect(compactIndicator).toContainText(/Plan/i);
        await expect(compactIndicator).toContainText(/seats?/i);
        const cardIndicator = page.locator('[data-testid="subscription-indicator"][data-variant="card"]');
        await expect(cardIndicator).toBeHidden();

        // 4. Home KPI grid, full readable Quick Actions & Upcoming Appointments
        await expect(page.getByTestId('home-summary-grid')).toBeVisible();
        const quickActions = page.getByTestId('home-quick-actions');
        await expect(quickActions).toBeVisible();
        await expect(quickActions).toContainText(/Admin (Command Center|Dashboard)/i);
        await expect(quickActions).toContainText('Appointments');
        await expect(quickActions).toContainText('Patient Records');
        await expect(quickActions).toContainText('Follow-up Center');
        await expect(quickActions).toContainText('Billing & POS');
        await expect(quickActions).toContainText('Clinic Packages');
        await expect(quickActions).toContainText('Practice Reports');
        await expect(page.getByTestId('home-upcoming-appointments')).toBeVisible();

        // 5. Collapse desktop sidebar to icon rail, capture screenshot, then re-expand
        const collapseBtn = page.getByTestId('sidebar-collapse-toggle');
        await expect(collapseBtn).toBeVisible();
        await collapseBtn.click();
        await expect(sidebar).toHaveAttribute('data-open', 'false');
        await page.waitForTimeout(250);
        const collapsedBox = await sidebar.boundingBox();
        expect(collapsedBox?.width ?? 999).toBeLessThan(80);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 's9-nav-drawer-1440.png'),
            fullPage: false,
        });

        await collapseBtn.click();
        await expect(sidebar).toHaveAttribute('data-open', 'true');
        await page.waitForTimeout(250);

        // 6. Account Menu (1440x900): human-readable role, preserved active branch + switcher, readable capabilities
        await page.getByTestId('user-menu-button').click();
        const menuPanel = page.getByTestId('user-menu-panel');
        await expect(menuPanel).toBeVisible();

        const roleBadge = page.getByTestId('role-context-badge');
        await expect(roleBadge).toBeVisible();
        const roleText = (await roleBadge.textContent()) ?? '';
        expect(roleText.trim().length).toBeGreaterThan(0);
        expect(roleText).not.toMatch(/org_owner|clinic_owner|super_admin|platform_super_admin/i);

        await expect(page.getByTestId('branch-context-badge')).toBeVisible();
        await expect(page.getByTestId('branch-context-badge')).toContainText(/Branch:/i);
        const branchSwitcher = page.getByTestId('switch-branch-select');
        if ((await branchSwitcher.count()) > 0) {
            await expect(branchSwitcher).toBeVisible();
        }

        const capSection = page.getByTestId('user-menu-capabilities');
        await expect(capSection).toBeVisible();
        const capText = (await capSection.textContent()) ?? '';
        expect(capText).not.toMatch(/\b[a-z]+\.[a-z_]+\b/);

        await page.waitForTimeout(150);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 's9-account-menu-1440.png'),
            fullPage: false,
        });

        await page.keyboard.press('Escape');
        await expect(menuPanel).toBeHidden();

        // 7. Mobile (390x844): Off-canvas drawer toggle + Notification Panel backed by HTTP 200 /app/notifications + Account Menu screenshot
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/app/home');
        await page.waitForLoadState('networkidle');
        await assertNoHorizontalOverflow(page, 'Home 390px');

        await expect(page.getByTestId('nav-drawer-toggle')).toBeVisible();
        await expect(sidebar).toHaveAttribute('data-mobile-open', 'false');
        await page.getByTestId('nav-drawer-toggle').click();
        await expect(sidebar).toHaveAttribute('data-mobile-open', 'true');
        await page.keyboard.press('Escape');
        await expect(sidebar).toHaveAttribute('data-mobile-open', 'false');

        const notifResponsePromise = page.waitForResponse(
            (res) => res.url().includes('/app/notifications') && res.request().method() === 'GET'
        );
        await page.getByTestId('notification-bell-button').click();
        const notifResponse = await notifResponsePromise;
        expect(notifResponse.status()).toBe(200);
        const notifJson = await notifResponse.json();
        expect(Array.isArray(notifJson.items)).toBe(true);
        expect(typeof notifJson.unread_count).toBe('number');

        const notifPanel = page.getByTestId('notification-panel');
        await expect(notifPanel).toBeVisible();
        await page.waitForTimeout(200);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 's9-notification-panel-390.png'),
            fullPage: false,
        });

        await page.keyboard.press('Escape');
        await expect(notifPanel).toBeHidden();

        await page.getByTestId('user-menu-button').click();
        await expect(menuPanel).toBeVisible();
        await page.waitForTimeout(150);
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 's9-account-menu-390.png'),
            fullPage: false,
        });

        await page.keyboard.press('Escape');
        expect(pageErrors).toEqual([]);
    });

    test('Subscription Indicator Strictly Absent for Staff and Doctor Roles', async ({ page }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1280, height: 800 });

        // Staff (Reception)
        await page.goto('/login');
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/**');
        await page.goto('/app/home');
        await page.waitForLoadState('networkidle');

        await expect(page.getByTestId('subscription-indicator')).toHaveCount(0);
        await expect(page.getByTestId('notification-bell-button')).toBeVisible();

        // Doctor (Dentist)
        await page.goto('/login');
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/**');
        await page.goto('/app/home');
        await page.waitForLoadState('networkidle');

        await expect(page.getByTestId('subscription-indicator')).toHaveCount(0);
        await expect(page.getByTestId('notification-bell-button')).toBeVisible();

        expect(pageErrors).toEqual([]);
    });

    test('All 10 Required Viewports (320px through 1440px + 844x390 Landscape) Pass Zero Overflow & Capture Stage 9 Screenshots', async ({
        page,
    }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**');

        for (const vp of REQUIRED_VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto('/app/home');
            await page.waitForLoadState('networkidle');

            await assertNoHorizontalOverflow(page, `Stage9 Home ${vp.name} (${vp.width}x${vp.height})`);

            // Nav expectations:
            // < 1024px: 5-tab mobile bottom nav + hamburger drawer toggle + off-canvas sidebar
            // >= 1024px: persistent collapsible desktop sidebar + hidden bottom nav & hamburger toggle
            if (vp.width < 1024) {
                await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
                await expect(page.getByTestId('nav-drawer-toggle')).toBeVisible();
                await expect(page.locator('#clinic-sidebar-nav')).toHaveAttribute('data-mobile-open', 'false');
            } else {
                await expect(page.getByTestId('mobile-bottom-nav')).not.toBeVisible();
                await expect(page.getByTestId('nav-drawer-toggle')).toBeHidden();
                await expect(page.locator('#clinic-sidebar-nav')).toBeVisible();
                await expect(page.locator('#clinic-sidebar-nav')).toHaveAttribute('data-open', 'true');
            }

            await expect(page.getByTestId('header-active-branch-pill')).toHaveCount(0);

            if (vp.screenshot) {
                await page.waitForTimeout(150);
                await page.screenshot({
                    path: path.join(SCREENSHOT_DIR, vp.screenshot),
                    fullPage: false,
                });
            }
        }

        expect(pageErrors).toEqual([]);
    });
});
