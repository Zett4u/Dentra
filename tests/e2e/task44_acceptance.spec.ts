import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:18088';
const SCREENSHOT_DIR =
    '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/scratch/e2e-screenshots';

const RESPONSIVE_VIEWPORTS = [
    { name: '320', width: 320, height: 740, isMobile: true },
    { name: '375', width: 375, height: 812, isMobile: true },
    { name: '430', width: 430, height: 932, isMobile: true },
    { name: '768', width: 768, height: 1024, isMobile: false },
    { name: '1280', width: 1280, height: 800, isMobile: false },
    { name: '1440', width: 1440, height: 900, isMobile: false },
];

function runContainerPhp(phpCode: string): string {
    const containerName = process.env.PLAYWRIGHT_E2E_CONTAINER || 'dentra-t45-e2e-web';
    return execFileSync(
        'docker',
        ['exec', containerName, 'php', 'artisan', 'tinker', `--execute=${phpCode}`],
        { encoding: 'utf-8' }
    ).trim();
}

async function assertNoHorizontalOverflow(page: Page, label: string): Promise<void> {
    const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        clientWidth: document.documentElement.clientWidth,
    }));
    expect(
        metrics.scrollWidth,
        `Horizontal overflow detected on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
    ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function assertElementFitsViewport(page: Page, selector: string, label: string): Promise<void> {
    const el = page.locator(selector).first();
    await expect(el, `${label} should be visible`).toBeVisible();
    const box = await el.boundingBox();
    expect(box, `${label} boundingBox should exist`).not.toBeNull();
    const vw = await page.evaluate(() => window.innerWidth);
    expect(box!.x, `${label} left edge clipped`).toBeGreaterThanOrEqual(-1);
    expect(box!.x + box!.width, `${label} right edge clipped (${box!.x + box!.width} > ${vw})`).toBeLessThanOrEqual(
        vw + 2
    );
}

async function devLogin(
    page: Page,
    options: {
        role: string;
        planCode?: string;
        subscriptionStatus?: string;
        operationsMode?: string;
        dentistVerificationStatus?: string;
        operationalPreset?: string;
        redirectTo?: string;
    }
): Promise<void> {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    const csrfToken = await page.evaluate(
        () => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
    );
    const form: Record<string, string> = {
        role: options.role,
        redirect_to: options.redirectTo || '/app/home',
    };
    if (options.planCode) form.plan_code = options.planCode;
    if (options.subscriptionStatus) form.subscription_status = options.subscriptionStatus;
    if (options.operationsMode) form.operations_mode = options.operationsMode;
    if (options.dentistVerificationStatus) form.dentist_verification_status = options.dentistVerificationStatus;
    if (options.operationalPreset) form.operational_preset = options.operationalPreset;

    const res = await page.request.post(`${BASE_URL}/dev/session-login`, {
        headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
        form,
    });
    expect([200, 302], `devLogin(${options.role}) status`).toContain(res.status());
}

test.describe('Task 4.4 — Full Browser E2E & 6-Viewport Responsive Acceptance', () => {
    test.setTimeout(300000);

    test.beforeAll(() => {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    });

    test('Phase 4A: Auth, Tenant/Branch Isolation, Subscription Gates, Workforce & Custom Roles', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const serverErrors: string[] = [];
        page.on('console', (m) => {
            if (m.type() === 'error' && !m.text().includes('503 (Service Unavailable)')) {
                consoleErrors.push(m.text());
            }
        });
        page.on('pageerror', (e) => pageErrors.push(e.message));
        page.on('response', (r) => {
            const isExpectedSse503 = r.status() === 503 && (r.url().includes('/api/v1/sse') || r.url().includes('/app/calendar/stream'));
            if (r.status() >= 500 && !isExpectedSse503) {
                serverErrors.push(`${r.status()} ${r.url()}`);
            }
        });

        await page.setViewportSize({ width: 1280, height: 800 });

        // 1. Unauthenticated redirects
        for (const p of ['/app/home', '/app/patients', '/app/dcc', '/app/billing', '/app/admin/workforce', '/app/platform']) {
            await page.goto(`${BASE_URL}${p}`, { waitUntil: 'domcontentloaded' });
            expect(page.url()).toContain('/login');
        }

        // Tampered OIDC state fails closed
        await page.goto(`${BASE_URL}/auth/xoftware-callback?code=bad&state=tampered`, { waitUntil: 'domcontentloaded' });
        expect(page.url()).toContain('/login');

        // 2. Starter plan billing gate vs Expired read-only vs Pro active
        await devLogin(page, {
            role: 'org_owner',
            planCode: 'clinic-starter',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });
        await page.goto(`${BASE_URL}/app/billing`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Clinic Pro Plan Required/i);
        // Starter-plan gate intentionally responds 403; clear that expected resource error before checking remaining routes
        consoleErrors.length = 0;

        await devLogin(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'expired',
            operationsMode: 'team_based',
        });
        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Expired|Read-Only|read-only/i);

        // 3. Pro Active Org Owner — Workforce & Custom Role Builder
        await devLogin(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        await page.goto(`${BASE_URL}/app/admin/workforce`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('tab-staff-directory')).toBeVisible();
        await expect(page.getByTestId('tab-roles-matrix')).toBeVisible();

        // Cross-tenant isolation check: Starter Clinic patient ID cannot be read from Dev Clinic session
        const otherPatientId = runContainerPhp(
            `$t = App\\Models\\Tenant::withoutGlobalScopes()->where('slug', 'qa-starter-clinic')->first(); echo $t ? (App\\Models\\Patient::withoutGlobalScopes()->where('tenant_id', $t->id)->value('id') ?? 0) : 0;`
        );
        if (Number(otherPatientId) > 0) {
            const crossRes = await page.request.get(`${BASE_URL}/app/patients/${otherPatientId}`);
            expect([403, 404]).toContain(crossRes.status());
        }
        consoleErrors.length = 0;

        // Open Custom Role Builder modal, create role, verify & archive
        await page.getByTestId('tab-roles-matrix').click();
        await expect(page.getByTestId('custom-roles-section')).toBeVisible();
        const roleName = `E2E Prep Role ${Date.now().toString().slice(-4)}`;
        await page.getByTestId('btn-create-custom-role').click();
        await expect(page.getByTestId('input-custom-role-name')).toBeVisible();
        await page.getByTestId('input-custom-role-name').fill(roleName);
        await page.getByTestId('input-custom-role-description').fill('Synthetic E2E prep checklist role');
        await page.locator('[data-testid^="role-perm-checkbox-"]').first().click();
        await page.getByTestId('btn-save-custom-role').click();
        await expect(page.getByText(roleName)).toBeVisible({ timeout: 15000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-workforce-custom-role-1280.png') });

        // Archive the created custom role
        const archiveBtn = page.locator('[data-testid^="btn-archive-custom-role-"]').first();
        if (await archiveBtn.isVisible()) {
            await archiveBtn.click();
            await page.getByRole('button', { name: /Archive Custom Role/i }).click();
            await expect(page.getByText(/Archived/i).first()).toBeVisible({ timeout: 10000 });
        }

        // 4. Reports & Exports
        await page.goto(`${BASE_URL}/app/admin/reports`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Reports|Collections/i);
        await page.goto(`${BASE_URL}/app/admin/exports`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Export|Archive/i);

        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });

    test('Phase 4B: Patient CRUD, Appointments, Queue, Clinical Prep vs Signing, Billing/Maya & Inbox Archive', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const serverErrors: string[] = [];
        page.on('console', (m) => {
            if (m.type() === 'error' && !m.text().includes('503 (Service Unavailable)')) {
                consoleErrors.push(m.text());
            }
        });
        page.on('pageerror', (e) => pageErrors.push(e.message));
        page.on('response', (r) => {
            const isExpectedSse503 = r.status() === 503 && (r.url().includes('/api/v1/sse') || r.url().includes('/app/calendar/stream'));
            if (r.status() >= 500 && !isExpectedSse503) {
                serverErrors.push(`${r.status()} ${r.url()}`);
            }
        });

        await page.setViewportSize({ width: 1280, height: 800 });

        await devLogin(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        // 1. Patient Creation & Editing
        await page.goto(`${BASE_URL}/app/patients`, { waitUntil: 'domcontentloaded' });
        await page.getByTestId('add-patient-button').click();
        const suffix = Date.now().toString().slice(-5);
        await page.locator('#staffPatientFirstName').fill('E2EPatient');
        await page.locator('#staffPatientLastName').fill(`Tester${suffix}`);
        await page.locator('#staffPatientBirthYear').selectOption('1991', { force: true });
        await page.locator('#staffPatientGender').selectOption('female', { force: true });
        await page.locator('#staffPatientPhone').fill(`091755${suffix}`);
        await page.getByTestId('submit-patient-registration').click();
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({ timeout: 15000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-patient-created-1280.png') });

        // Open newly registered patient or first patient record and edit
        const firstRecordBtn = page.locator('[data-testid^="patient-record-btn-"]').first();
        await firstRecordBtn.click();
        await expect(page.getByTestId('dock-btn-edit')).toBeVisible({ timeout: 15000 });
        await page.getByTestId('dock-btn-edit').click();
        await expect(page.getByTestId('edit-patient-drawer')).toBeVisible();
        await page.getByTestId('edit-occupation').fill('QA Engineer E2E');
        await page.getByTestId('submit-edit-patient').click();
        await expect(page.getByTestId('edit-patient-drawer')).toBeHidden({ timeout: 15000 });
        await expect(page.locator('body')).toContainText(/QA Engineer E2E/i);

        // 2. Calendar & Appointment Creation Modal
        await page.goto(`${BASE_URL}/app/calendar`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('floating-add-appointment-btn')).toBeVisible();
        await page.getByTestId('floating-add-appointment-btn').click();
        await expect(page.getByTestId('appointment-editor-drawer')).toBeVisible();
        await expect(page.getByTestId('schedulingTypeOpenTime')).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-calendar-modal-1280.png') });
        await page.keyboard.press('Escape');

        // 3. Billing Hub, Packages & Maya POS method presence (test-mode synthetic)
        await page.goto(`${BASE_URL}/app/billing`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('billing-summary-grid')).toBeVisible();
        await expect(page.getByTestId('billing-tab-subscription')).toBeVisible();
        await page.getByTestId('billing-tab-subscription').click();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-billing-subscription-1280.png') });

        await page.goto(`${BASE_URL}/app/billing/packages`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Package/i);

        // 4. Inbox Read & Archive (/app/notifications)
        const notifTitle = `E2E Inbox Notification ${Date.now()}`;
        const notifInserted = runContainerPhp(
            `$t = App\\Models\\Tenant::withoutGlobalScopes()->where('slug', 'dentra-dev-clinic')->firstOrFail(); $u = App\\Models\\User::findByEmail('dev.org_owner@dentra.local'); $bId = DB::table('branches')->where('tenant_id', $t->id)->orderBy('id')->value('id'); echo DB::table('notifications')->insertGetId(['tenant_id' => $t->id, 'branch_id' => $bId, 'user_id' => $u->id, 'type' => 'appointment.confirmed', 'category' => 'scheduling', 'priority' => 'normal', 'data' => json_encode(['title' => '${notifTitle}', 'body' => 'Synthetic test notification for read & archive verification.', 'source' => 'e2e']), 'created_at' => now(), 'updated_at' => now()]);`
        );
        expect(Number(notifInserted)).toBeGreaterThan(0);

        await page.goto(`${BASE_URL}/app/notifications`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByText(notifTitle)).toBeVisible({ timeout: 15000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-notifications-inbox-1280.png') });
        const markReadBtn = page.getByRole('button', { name: /Mark.*read/i }).first();
        if (await markReadBtn.isVisible()) {
            await markReadBtn.click();
        }
        const archiveNotifBtn = page.getByRole('button', { name: 'Archive notification' }).first();
        await expect(archiveNotifBtn).toBeVisible();
        // Wait for the archive POST to land before switching to the Archived filter (avoids fetch race).
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/archive') && r.request().method() === 'POST'),
            archiveNotifBtn.click(),
        ]);
        await page.getByRole('button', { name: /^Archived$/i }).click();
        await expect(page.getByText(notifTitle)).toBeVisible({ timeout: 10000 });

        // 5. Clinical Signing Restrictions vs Verified Doctor Clinical Workspace
        await devLogin(page, {
            role: 'doctor',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
            dentistVerificationStatus: 'unverified',
        });
        await page.goto(`${BASE_URL}/app/dcc`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Verify|Verification|Unverified|Restricted/i);
        // Unverified doctor on /app/dcc intentionally returns 403; clear expected resource message
        consoleErrors.length = 0;

        // Verified doctor in QA Pro clinic or dev doctor verified
        await devLogin(page, {
            role: 'doctor',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
            dentistVerificationStatus: 'verified',
        });
        await page.goto(`${BASE_URL}/app/dcc`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Doctor Command Center|Queue|Appointments/i);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-dcc-verified-1280.png') });

        // Staff Queue Dashboard
        await devLogin(page, {
            role: 'staff',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });
        await page.goto(`${BASE_URL}/app/staff/dashboard`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Queue|Check-In|Walk-In|Dashboard/i);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-staff-dashboard-1280.png') });

        // 6. Platform Super Admin Control Center
        await devLogin(page, {
            role: 'platform_operator',
            redirectTo: '/app/platform',
        });
        await page.goto(`${BASE_URL}/app/platform`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('heading', { level: 1, name: /Platform Control Center/i })).toBeVisible();
        await page.goto(`${BASE_URL}/app/platform/monitoring`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Monitoring/i);
        await page.goto(`${BASE_URL}/app/platform/clinics`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/Clinic/i);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'p4-platform-1280.png') });

        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });

    test('Phase 5: 6-Viewport Responsive Mobile & Desktop Acceptance (320, 375, 430, 768, 1280, 1440)', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const serverErrors: string[] = [];
        page.on('console', (m) => {
            if (m.type() === 'error' && !m.text().includes('503 (Service Unavailable)')) {
                consoleErrors.push(m.text());
            }
        });
        page.on('pageerror', (e) => pageErrors.push(e.message));
        page.on('response', (r) => {
            const isExpectedSse503 = r.status() === 503 && (r.url().includes('/api/v1/sse') || r.url().includes('/app/calendar/stream'));
            if (r.status() >= 500 && !isExpectedSse503) {
                serverErrors.push(`${r.status()} ${r.url()}`);
            }
        });

        await devLogin(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        const routes = [
            { name: 'home', path: '/app/home' },
            { name: 'calendar', path: '/app/calendar' },
            { name: 'patients', path: '/app/patients' },
            { name: 'workforce', path: '/app/admin/workforce' },
            { name: 'notifications', path: '/app/notifications' },
            { name: 'billing', path: '/app/billing' },
            { name: 'reports', path: '/app/admin/reports' },
        ];

        for (const vp of RESPONSIVE_VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });

            for (const route of routes) {
                await page.goto(`${BASE_URL}${route.path}`, { waitUntil: 'domcontentloaded' });
                await page.waitForTimeout(250);
                await assertNoHorizontalOverflow(page, `${route.name} @ ${vp.name}px`);

                if (vp.isMobile) {
                    await expect(page.getByTestId('mobile-bottom-nav')).toBeVisible();
                }

                if (vp.width === 320 || vp.width === 375 || vp.width === 1280) {
                    await page.screenshot({
                        path: path.join(SCREENSHOT_DIR, `p5-${route.name}-${vp.name}.png`),
                    });
                }
            }

            // Interactive mobile modal/drawer fit checks at 320px and 375px
            if (vp.width <= 375) {
                // 1. Mobile More Menu Sheet
                await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'domcontentloaded' });
                await page.getByTestId('mobile-tab-more').click();
                await expect(page.getByRole('dialog')).toBeVisible();
                await assertElementFitsViewport(page, '[role="dialog"]', `More Sheet @ ${vp.name}px`);
                await page.keyboard.press('Escape');

                // 2. Mobile Calendar Create Appointment Drawer
                await page.goto(`${BASE_URL}/app/calendar`, { waitUntil: 'domcontentloaded' });
                await page.getByTestId('btnMobileFabNewAppointment').click();
                await assertElementFitsViewport(
                    page,
                    '[data-testid="appointment-editor-drawer"]',
                    `Create Appointment Drawer @ ${vp.name}px`
                );
                await page.screenshot({
                    path: path.join(SCREENSHOT_DIR, `p5-calendar-modal-${vp.name}.png`),
                });
                await page.keyboard.press('Escape');

                // 3. Mobile Workforce Custom Role Builder Modal
                await page.goto(`${BASE_URL}/app/admin/workforce`, { waitUntil: 'domcontentloaded' });
                await page.getByTestId('tab-roles-matrix').click();
                await page.getByTestId('btn-create-custom-role').click();
                await assertElementFitsViewport(
                    page,
                    '[data-testid="input-custom-role-name"]',
                    `Custom Role Modal Input @ ${vp.name}px`
                );
                await page.screenshot({
                    path: path.join(SCREENSHOT_DIR, `p5-custom-role-modal-${vp.name}.png`),
                });
                await page.keyboard.press('Escape');
            }
        }

        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });
});
