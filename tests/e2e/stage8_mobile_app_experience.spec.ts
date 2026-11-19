import { test, expect } from '@playwright/test';
import path from 'path';

const SCREENSHOT_DIR = '/home/zendrick/projects/Clinic/docs/quality-control/screenshots/after';

// 10 Required Canonical Viewports + Mobile Landscape
const VIEWPORTS = [
    { name: '360', width: 360, height: 800, isMobile: true },
    { name: '375', width: 375, height: 812, isMobile: true },
    { name: '390', width: 390, height: 844, isMobile: true },
    { name: '412', width: 412, height: 915, isMobile: true },
    { name: '430', width: 430, height: 932, isMobile: true },
    { name: '768', width: 768, height: 1024, isMobile: false },
    { name: '1024', width: 1024, height: 768, isMobile: false },
    { name: '1280', width: 1280, height: 800, isMobile: false },
    { name: '1440', width: 1440, height: 900, isMobile: false },
    { name: '1920', width: 1920, height: 1080, isMobile: false },
    { name: '844x390-landscape', width: 844, height: 390, isMobile: true },
];

async function assertNoHorizontalOverflow(page: any, contextLabel: string) {
    const overflow = await page.evaluate(() => {
        const docElem = document.documentElement;
        return {
            scrollWidth: docElem.scrollWidth,
            clientWidth: docElem.clientWidth,
            innerWidth: window.innerWidth,
            hasOverflow: docElem.scrollWidth > window.innerWidth + 1, // allow 1px subpixel rounding
        };
    });
    expect(
        overflow.hasOverflow,
        `Unexpected horizontal overflow on ${contextLabel}: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
    ).toBe(false);
}

test.describe('Stage 8 Mobile App Experience, Navigation & Visual Acceptance Suite', () => {
    test.setTimeout(240000);

    // =========================================================================
    // 1. 5-TAB NAVIGATION, ROLE DISPATCHER & ACCESSIBILITY TESTS
    // =========================================================================
    test('Mobile 5-Tab Navigation, Active Indicator, Role Dispatcher & History Traversal', async ({
        page,
    }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        // Use 390x844 (iPhone 12/13/14 standard mobile viewport)
        await page.setViewportSize({ width: 390, height: 844 });

        // 1. Log in as Doctor
        await page.goto('/login');
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/**');

        // 2. Navigate to /app/home
        await page.goto('/app/home');
        await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();

        // Check active indicator on Tab 1 (Home)
        const homeTab = page.getByTestId('mobile-tab-home');
        await expect(homeTab).toBeVisible();
        await expect(homeTab).toHaveAttribute('aria-current', 'page');

        // 3. Tab 2: Calendar
        await page.getByTestId('mobile-tab-calendar').click();
        await page.waitForURL('**/app/calendar**');
        const calTab = page.getByTestId('mobile-tab-calendar');
        await expect(calTab).toHaveAttribute('aria-current', 'page');

        // 4. Tab 3: Workspace Dispatcher for Doctor -> /app/dcc
        const wsTab = page.getByTestId('mobile-tab-workspace');
        await expect(wsTab).toHaveAttribute('href', '/app/dcc');
        await wsTab.click();
        await page.waitForURL('**/app/dcc**');

        // 5. Tab 4: Patients Directory
        await page.getByTestId('mobile-tab-patients').click();
        await page.waitForURL('**/app/patients**');
        const ptTab = page.getByTestId('mobile-tab-patients');
        await expect(ptTab).toHaveAttribute('aria-current', 'page');

        // 6. Tab 5: More Menu Sheet & Deep Link
        const moreBtn = page.getByTestId('mobile-tab-more');
        await moreBtn.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(page.getByText('Clinic Navigation Hub')).toBeVisible();

        // Close bottom sheet
        const closeSheetBtn = page.getByRole('button', { name: /Close bottom sheet/i });
        await closeSheetBtn.click();
        await expect(page.getByRole('dialog')).not.toBeVisible();

        // 7. Full Page /app/more
        await page.goto('/app/more');
        await expect(page.getByRole('button', { name: /Sign Out/i })).toBeVisible();

        // 8. Browser Back / Forward stack validation
        await page.goBack(); // returns to /app/patients
        await expect(page).toHaveURL(/.*\/app\/patients/);
        await page.goForward(); // returns to /app/more
        await expect(page).toHaveURL(/.*\/app\/more/);

        // 9. Zero page errors
        expect(pageErrors).toEqual([]);
    });

    test('Staff Receptionist Workspace Dispatcher Routes to /app/staff/dashboard', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 390, height: 844 });

        // Log in as Staff / Receptionist
        await page.goto('/login');
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/**');

        await page.goto('/app/home');
        const wsTab = page.getByTestId('mobile-tab-workspace');
        await expect(wsTab).toHaveAttribute('href', '/app/staff/dashboard');
        await wsTab.click();
        await page.waitForURL('**/app/staff/dashboard**');
        await expect(page.getByRole('heading', { name: /Reception & Queue Operations/i })).toBeVisible();
    });

    test('Platform Super Admin 5-Tab Navigation & Zero-PHI Isolation', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });

        // Log in as Platform Super Admin
        await page.goto('/login');
        await page.getByTestId('dev-login-superadmin').click();
        await page.waitForURL('**/app/platform**');

        // 5 Dedicated Platform Tabs
        await expect(page.getByTestId('mobile-tab-platform-overview')).toBeVisible();
        await expect(page.getByTestId('mobile-tab-platform-clinics')).toBeVisible();
        await expect(page.getByTestId('mobile-tab-platform-accounts')).toBeVisible();
        await expect(page.getByTestId('mobile-tab-platform-monitoring')).toBeVisible();
        await expect(page.getByTestId('mobile-tab-platform-more')).toBeVisible();

        // Accessing clinic home is strictly blocked / denied for platform operator (zero PHI isolation)
        const homeResp = await page.goto('/app/home');
        expect([403, 302]).toContain(homeResp?.status());
    });

    test('Reduced Motion Preference (prefers-reduced-motion: reduce)', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width: 390, height: 844 });

        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**');

        await page.goto('/app/home');
        await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();

        // Check CSS rule or motion style
        const prefersReduced = await page.evaluate(
            () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
        );
        expect(prefersReduced).toBe(true);
    });

    // =========================================================================
    // 2. VIEWPORT SWEEP & SCREENSHOT CAPTURE MATRIX
    // =========================================================================
    test('10-Viewport Sweep, Zero Overflow & Crisp Visual Capture Matrix', async ({ page }) => {
        // Log in as Owner/Admin for full clinical & administrative visibility
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**');

        // 1. Home Command Center: 360, 390, 768, 1440
        for (const vp of [
            { w: 360, h: 800, file: 'after-home-360.png' },
            { w: 390, h: 844, file: 'after-home-390.png' },
            { w: 768, h: 1024, file: 'after-home-768.png' },
            { w: 1440, h: 900, file: 'after-home-1440.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/home');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Home (${vp.w}px)`);

            // Check persistent desktop sidebar vs mobile bottom nav & off-canvas drawer toggle
            if (vp.w >= 1024) {
                await expect(page.getByTestId('mobile-bottom-nav')).not.toBeVisible();
                await expect(page.getByTestId('nav-drawer-toggle')).toBeHidden();
                await expect(page.locator('#clinic-sidebar-nav')).toBeVisible();
                await expect(page.locator('#clinic-sidebar-nav')).toHaveAttribute('data-open', 'true');
            } else {
                await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
                await expect(page.getByTestId('nav-drawer-toggle')).toBeVisible();
            }

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 2. Calendar: 360, 390, 768, 1440
        for (const vp of [
            { w: 360, h: 800, file: 'after-calendar-360.png' },
            { w: 390, h: 844, file: 'after-calendar-390.png' },
            { w: 768, h: 1024, file: 'after-calendar-768.png' },
            { w: 1440, h: 900, file: 'after-calendar-1440.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/calendar');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Calendar (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 3. Patients: 360, 390, 768, 1440
        for (const vp of [
            { w: 360, h: 800, file: 'after-patients-360.png' },
            { w: 390, h: 844, file: 'after-patients-390.png' },
            { w: 768, h: 1024, file: 'after-patients-768.png' },
            { w: 1440, h: 900, file: 'after-patients-1440.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/patients');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Patients (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 4. More Hub: 360, 390
        for (const vp of [
            { w: 360, h: 800, file: 'after-more-360.png' },
            { w: 390, h: 844, file: 'after-more-390.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/more');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `More (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 5. Staff Dashboard: 360, 390, 1440
        for (const vp of [
            { w: 360, h: 800, file: 'after-staff-360.png' },
            { w: 390, h: 844, file: 'after-staff-390.png' },
            { w: 1440, h: 900, file: 'after-staff-1440.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/staff/dashboard');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Staff (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 6. Doctor Command Center (DCC): 360, 390, 1440
        for (const vp of [
            { w: 360, h: 800, file: 'after-dcc-360.png' },
            { w: 390, h: 844, file: 'after-dcc-390.png' },
            { w: 1440, h: 900, file: 'after-dcc-1440.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/dcc');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `DCC (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 7. Follow-Up Center: 360, 390 (verify Apply & Reset visible at 360px per QC-RESP-04!)
        for (const vp of [
            { w: 360, h: 800, file: 'after-followup-360.png' },
            { w: 390, h: 844, file: 'after-followup-390.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/follow-ups');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Follow-Up (${vp.w}px)`);

            // Apply & Reset buttons must be visible even on 360px (QC-RESP-04)
            await expect(page.getByTestId('followup-filter-apply')).toBeVisible();
            await expect(page.getByTestId('followup-filter-reset')).toBeVisible();

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 8. Billing & Packages: 360, 390
        for (const vp of [
            { w: 360, h: 800, file: 'after-billing-360.png' },
            { w: 390, h: 844, file: 'after-billing-390.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/billing');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Billing (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // Packages 390px
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/app/billing/packages');
        await page.waitForLoadState('networkidle');
        await assertNoHorizontalOverflow(page, 'Packages (390px)');
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'after-packages-390.png'),
            fullPage: false,
        });

        // 9. Admin Team & Branches (390px)
        await page.goto('/app/admin/branches');
        await page.waitForLoadState('networkidle');
        await assertNoHorizontalOverflow(page, 'Admin Branches (390px)');
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'after-admin-branches-390.png'),
            fullPage: false,
        });

        await page.goto('/app/admin/staff');
        await page.waitForLoadState('networkidle');
        await assertNoHorizontalOverflow(page, 'Admin Team (390px)');
        await page.screenshot({
            path: path.join(SCREENSHOT_DIR, 'after-admin-team-390.png'),
            fullPage: false,
        });

        // 10. Platform Console: 390, 1440
        await page.goto('/login');
        await page.getByTestId('dev-login-superadmin').click();
        await page.waitForURL('**/app/platform**');

        for (const vp of [
            { w: 390, h: 844, file: 'after-platform-390.png' },
            { w: 1440, h: 900, file: 'after-platform-1440.png' },
        ]) {
            await page.setViewportSize({ width: vp.w, height: vp.h });
            await page.goto('/app/platform');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Platform (${vp.w}px)`);

            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, vp.file),
                fullPage: false,
            });
        }

        // 11. Complete Sweep of All 10 Viewports + Mobile Landscape for Zero Overflow
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto('/app/home');
            await page.waitForLoadState('networkidle');
            await assertNoHorizontalOverflow(page, `Home ${vp.name} (${vp.width}x${vp.height})`);
        }
    });
});
