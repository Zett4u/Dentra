import { test, expect, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const SCREENSHOT_DIR = '/home/zendrick/projects/Clinic/docs/audit/stage-7/screenshots/after';

const VIEWPORTS = [
    { name: '1440', width: 1440, height: 900, mobile: false },
    { name: '1280', width: 1280, height: 800, mobile: false },
    { name: '768', width: 768, height: 1024, mobile: false },
    { name: '390', width: 390, height: 844, mobile: true },
    { name: '360', width: 360, height: 800, mobile: true },
] as const;

function attachRuntimeMonitors(page: Page) {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: Array<{ url: string; status: number }> = [];

    page.on('console', (msg) => {
        if (msg.type() === 'error') {
            consoleErrors.push(msg.text());
        }
    });
    page.on('pageerror', (err) => {
        pageErrors.push(err.message);
    });
    page.on('response', (res) => {
        if (res.status() >= 400) {
            failedResponses.push({ url: res.url(), status: res.status() });
        }
    });

    return { consoleErrors, pageErrors, failedResponses };
}

async function assertSemanticPageQuality(page: Page, expectedTitlePart = 'DENTRA') {
    const title = await page.title();
    expect(title).toContain(expectedTitlePart);
    expect(title).not.toContain('Laravel');

    const metrics = await page.evaluate(() => {
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        return {
            overflow,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            hasHeader: document.querySelectorAll('header').length >= 1,
            hasMain: document.querySelectorAll('main').length === 1,
            hasFooter: document.querySelectorAll('footer').length >= 1,
            hasH1: document.querySelectorAll('h1').length >= 1,
        };
    });

    expect(metrics.overflow, `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth}, innerWidth=${metrics.innerWidth}`).toBe(false);
    expect(metrics.hasHeader, 'Missing <header> landmark').toBe(true);
    expect(metrics.hasMain, 'Expected exactly one <main> landmark').toBe(true);
    expect(metrics.hasFooter, 'Missing <footer> landmark').toBe(true);
    expect(metrics.hasH1, 'Missing <h1> heading').toBe(true);
}

test.describe('Stage 7 Public Website & Gateway Acceptance (5 Viewports + A11y + Screenshots)', () => {
    test.beforeAll(() => {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    });

    test('public health endpoint and favicon.ico meet Stage 7 contract', async ({ request }) => {
        const healthRes = await request.get('/health');
        expect(healthRes.status()).toBe(200);
        const healthJson = await healthRes.json();
        expect(healthJson.status).toBe('ok');
        expect(healthJson.checks).toMatchObject({
            database: 'ok',
            migrations: 'ok',
        });
        expect(healthJson).not.toHaveProperty('environment');

        const faviconRes = await request.get('/favicon.ico');
        expect(faviconRes.status()).toBe(200);
        const faviconBody = await faviconRes.body();
        expect(faviconBody.length).toBeGreaterThan(0);
    });

    test('root / redirects cleanly to /login and supports keyboard skip-link focus', async ({ page }) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        const { consoleErrors, pageErrors, failedResponses } = attachRuntimeMonitors(page);

        const navRes = await page.goto('/', { waitUntil: 'networkidle' });
        expect(navRes?.status()).toBe(200);
        await page.waitForURL('**/login');

        await assertSemanticPageQuality(page);

        // Verify keyboard Tab focuses the skip-to-main-content link first
        await page.keyboard.press('Tab');
        const focusedText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
        expect(focusedText).toContain('Skip to main content');

        expect(consoleErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(failedResponses).toEqual([]);
    });

    for (const vp of VIEWPORTS) {
        test(`/login passes overflow, semantic, console, mobile drawer, and visual capture at ${vp.width}x${vp.height}`, async ({
            page,
        }) => {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            const { consoleErrors, pageErrors, failedResponses } = attachRuntimeMonitors(page);

            const res = await page.goto('/login', { waitUntil: 'networkidle' });
            expect(res?.status()).toBe(200);

            await assertSemanticPageQuality(page);

            // Capture crisp fullPage after-redesign screenshot
            await page.screenshot({
                path: path.join(SCREENSHOT_DIR, `after-login-${vp.name}.png`),
                fullPage: true,
            });

            if (vp.mobile) {
                const openMenuBtn = page.getByRole('button', { name: 'Open navigation menu' });
                await expect(openMenuBtn).toBeVisible();
                await openMenuBtn.click();

                const drawer = page.locator('#public-mobile-drawer');
                await expect(drawer).toBeVisible();
                await expect(drawer).toHaveAttribute('role', 'dialog');
                await expect(drawer).toHaveAttribute('aria-modal', 'true');

                const closeMenuBtn = drawer.getByRole('button', { name: 'Close navigation menu' });
                await closeMenuBtn.click();
                await expect(drawer).toHaveCount(0);
            }

            expect(consoleErrors).toEqual([]);
            expect(pageErrors).toEqual([]);
            expect(failedResponses).toEqual([]);
        });

        test(`/reset-password/test-stage7-token passes acceptance at ${vp.width}x${vp.height}`, async ({ page }) => {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            const { consoleErrors, pageErrors, failedResponses } = attachRuntimeMonitors(page);

            const res = await page.goto('/reset-password/test-stage7-token', { waitUntil: 'networkidle' });
            expect(res?.status()).toBe(200);

            await assertSemanticPageQuality(page);
            await expect(page.getByRole('heading', { level: 1, name: /Establish New Password/i })).toBeVisible();
            await expect(page.getByRole('link', { name: /Return to Sign In/i })).toBeVisible();

            if (vp.name === '1440' || vp.name === '390') {
                await page.screenshot({
                    path: path.join(SCREENSHOT_DIR, `after-reset-${vp.name}.png`),
                    fullPage: true,
                });
            }

            expect(consoleErrors).toEqual([]);
            expect(pageErrors).toEqual([]);
            expect(failedResponses).toEqual([]);
        });

        test(`/confirm-appointment invalid token passes acceptance at ${vp.width}x${vp.height}`, async ({ page }) => {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            const { consoleErrors, pageErrors, failedResponses } = attachRuntimeMonitors(page);

            const res = await page.goto('/confirm-appointment?token=invalid-stage7-token', {
                waitUntil: 'networkidle',
            });
            expect(res?.status()).toBe(200);

            await assertSemanticPageQuality(page);
            await expect(page.getByRole('heading', { level: 1 })).toContainText('Dental Clinic');
            const bodyText = (await page.locator('body').textContent()) ?? '';
            expect(bodyText).not.toContain('Dominguez');
            expect(bodyText).not.toContain('Dental Care & Aesthetics');

            if (vp.name === '1440' || vp.name === '390') {
                await page.screenshot({
                    path: path.join(SCREENSHOT_DIR, `after-confirm-${vp.name}.png`),
                    fullPage: true,
                });
            }

            expect(consoleErrors).toEqual([]);
            expect(pageErrors).toEqual([]);
            expect(failedResponses).toEqual([]);
        });
    }
});
