import { test, expect, type Page, type ConsoleMessage, type Request as PwRequest, type Response as PwResponse } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR =
    '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/validation-screenshots';
const CAPTURED_MAILS_REPORT =
    '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88/scratch/ws_captured_emails_summary.json';

interface Fixtures {
    tenant_id: number;
    tenant_slug: string;
    branch_a1_id: number;
    branch_a2_id: number;
    tenant_b_id: number;
    admin_email: string;
    staff_email: string;
    doctor_email: string;
    beta_admin_email: string;
    password: string;
    rosa_id: number;
    lito_id: number;
    tessa_id: number;
    belen_id: number;
    beta_patient_id: number;
    doctor_id: number;
    lito_inv_id: number;
    lito_raw_token: string;
    tessa_inv_id: number;
    tessa_raw_token: string;
    conflict_day: string;
    avail_confirm_day: string;
    rem7_id: number;
    rem1_id: number;
    rem_pending_id: number;
    rem_cancelled_id: number;
}

interface CapturedEmail {
    captured_at: string;
    from: string;
    rcpts: string[];
    subject: string;
    raw: string;
}

function loadFixtures(): Fixtures {
    const raw = execFileSync('docker', ['exec', 'dentra-validation-web', 'cat', '/tmp/ws_e2e_fixtures.json'], {
        encoding: 'utf-8',
    });
    return JSON.parse(raw) as Fixtures;
}

function readCapturedEmails(): CapturedEmail[] {
    const out = execFileSync(
        'docker',
        [
            'exec',
            'dentra-validation-web',
            'sh',
            '-c',
            'test -f /tmp/ws_mail_capture.jsonl && cat /tmp/ws_mail_capture.jsonl || true',
        ],
        { encoding: 'utf-8' }
    );
    return out
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
            const parsed = JSON.parse(line) as CapturedEmail;
            parsed.raw = (parsed.raw || '').replace(/=\r?\n/g, '').replace(/=3D/gi, '=');
            return parsed;
        });
}

function runTinkerJson<T>(phpCode: string): T {
    const wrapped = `$res = (function () { ${phpCode} })(); echo json_encode($res);`;
    const out = execFileSync(
        'docker',
        ['exec', 'dentra-validation-web', 'php', 'artisan', 'tinker', '--execute', wrapped],
        { encoding: 'utf-8' }
    );
    const jsonLine = out
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('{') || l.startsWith('['))
        .pop();
    if (!jsonLine) {
        throw new Error(`No JSON returned from tinker: ${out}`);
    }
    return JSON.parse(jsonLine) as T;
}

function attachDiagnostics(page: Page, expectedNegativeUrls: RegExp[] = []) {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    const badResponses: string[] = [];

    page.on('console', (msg: ConsoleMessage) => {
        if (msg.type() === 'error') {
            const text = msg.text();
            const isExpectedHttp4xx =
                text.includes('Failed to load resource: the server responded with a status of 409') ||
                text.includes('Failed to load resource: the server responded with a status of 403') ||
                text.includes('Failed to load resource: the server responded with a status of 404') ||
                text.includes('Failed to load resource: the server responded with a status of 410');
            if (!expectedNegativeUrls.length || !isExpectedHttp4xx) {
                consoleErrors.push(text);
            }
        }
    });
    page.on('pageerror', (err: Error) => pageErrors.push(err.message));
    page.on('requestfailed', (req: PwRequest) => {
        // Ignore intentionally aborted Inertia cancellation during rapid nav
        if (req.failure()?.errorText !== 'net::ERR_ABORTED') {
            failedRequests.push(`${req.method()} ${req.url()} -> ${req.failure()?.errorText}`);
        }
    });
    page.on('response', (res: PwResponse) => {
        const status = res.status();
        const url = res.url();
        if (status >= 400) {
            const isExpected = expectedNegativeUrls.some((rx) => rx.test(url));
            if (!isExpected) {
                badResponses.push(`${status} ${res.request().method()} ${url}`);
            }
        }
    });

    return {
        assertClean: (label: string) => {
            expect(pageErrors, `[${label}] Uncaught page errors`).toEqual([]);
            expect(failedRequests, `[${label}] Failed network requests`).toEqual([]);
            expect(badResponses, `[${label}] Unexpected >=400 HTTP responses`).toEqual([]);
            expect(consoleErrors, `[${label}] Browser console errors`).toEqual([]);
        },
    };
}

async function clickRowMenuAction(trigger: ReturnType<Page['locator']>, action: ReturnType<Page['locator']>) {
    await expect(trigger).toBeVisible({ timeout: 25000 });
    await trigger.click();
    const appeared = await action.waitFor({ state: 'visible', timeout: 2500 }).then(() => true).catch(() => false);
    if (!appeared) {
        await trigger.click();
        await expect(action).toBeVisible({ timeout: 10000 });
    }
    await action.click();
}

async function loginWorkforce(page: Page, email: string, password: string) {
    await page.goto('/login');
    await expect(page.getByTestId('workforce-email-input')).toBeVisible();
    await page.getByTestId('workforce-email-input').fill(email);
    await page.getByTestId('workforce-password-input').fill(password);
    await Promise.all([
        page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 20000 }),
        page.getByTestId('workforce-login-button').click(),
    ]);
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
    const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
    }));
    expect(
        overflow.scrollWidth,
        `[${contextLabel}] Horizontal overflow detected (${overflow.scrollWidth} > ${overflow.innerWidth})`
    ).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

test.use({ trace: 'retain-on-failure' });

test.describe('DENTRA Workstreams 1-3 Full Release Validation (Chromium E2E)', () => {
    test.setTimeout(180000);

    let fx: Fixtures;

    test.beforeAll(() => {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
        fx = loadFixtures();
    });

    test('Scenario 1 & 7: Authentication, Tenant/Branch switching, Cross-tenant denial, and Multi-Viewport Responsive Modules + Skeletons', async ({
        page,
        browser,
    }) => {
        const diag = attachDiagnostics(page, [/\/app\/patients\/\d+/, /\/app\/follow-ups\/availability\/\d+\/confirm/]);

        // 1A. Owner login via dev quick-login panel in an isolated browser context + logout verification
        const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const ownerPage = await ownerCtx.newPage();
        try {
            await ownerPage.goto('/login');
            const ownerBtn = ownerPage.getByRole('button', { name: /Clinic Owner/i }).first();
            await expect(ownerBtn).toBeVisible();
            await Promise.all([
                ownerPage.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 15000 }),
                ownerBtn.click(),
            ]);
            await ownerPage.getByTestId('user-menu-button').click();
            await expect(ownerPage.getByTestId('menu-logout-button')).toBeVisible();
            await Promise.all([
                ownerPage.waitForResponse((r) => r.url().includes('/logout')),
                ownerPage.getByTestId('menu-logout-button').click(),
            ]);
            await ownerPage.waitForURL('**/login*', { timeout: 15000 });
        } finally {
            await ownerCtx.close();
        }

        // 1B. Seeded local admin login through real email+password UI
        await page.setViewportSize({ width: 1440, height: 900 });
        await loginWorkforce(page, fx.admin_email, fx.password);
        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('user-menu-panel')).toBeVisible();
        await expect(page.getByTestId('tenant-context-badge').first()).toContainText('Dentra Validation Clinic');
        await expect(page.getByTestId('branch-context-badge').first()).toContainText('Makati Validation Main');

        // Switch branch to BGC and back to Makati Main
        await page.getByTestId('switch-branch-select').selectOption(String(fx.branch_a2_id));
        await expect(page.getByTestId('branch-context-badge').first()).toContainText('BGC Validation Annex', { timeout: 15000 });
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('switch-branch-select').selectOption(String(fx.branch_a1_id));
        await expect(page.getByTestId('branch-context-badge').first()).toContainText('Makati Validation Main', { timeout: 15000 });

        // 2. Workstream 2 Skeleton Loading check (delay full Inertia GETs on /app/admin/reports -> trigger 150ms delayed skeleton)
        let delayedOnce = false;
        await page.route('**/app/admin/reports**', async (route) => {
            const req = route.request();
            if (!delayedOnce && req.method() === 'GET' && req.headers()['x-inertia']) {
                delayedOnce = true;
                await new Promise((r) => setTimeout(r, 600));
            }
            await route.continue();
        });

        await page.goto('/app/home', { waitUntil: 'domcontentloaded' });
        const reportsNavLink = page.locator('a[href="/app/admin/reports"]').first();
        await expect(reportsNavLink).toBeVisible();
        await reportsNavLink.click();
        await expect(page.getByTestId('skeleton-reports')).toBeVisible({ timeout: 5000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01b-desktop-1440-reports-skeleton.png') });
        await expect(page).toHaveURL(/\/app\/admin\/reports/, { timeout: 20000 });
        await expect(page.getByTestId('skeleton-reports')).not.toBeVisible({ timeout: 20000 });
        await page.unroute('**/app/admin/reports**');
        await page.goto('/app/patients', { waitUntil: 'domcontentloaded' });
        await expect(page.getByText('Mendoza, Rosa').or(page.getByText('Rosa Mendoza')).first()).toBeVisible({
            timeout: 15000,
        });
        await assertNoHorizontalOverflow(page, '1440x900 Patients');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '01-desktop-1440-patients.png') });

        // Check reduced-motion skeleton CSS honors prefers-reduced-motion cleanly
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const animDuration = await page.evaluate(() => {
            const el = document.createElement('div');
            el.className = 'dentra-skeleton';
            document.body.appendChild(el);
            const dur = window.getComputedStyle(el).animationName;
            el.remove();
            return dur;
        });
        expect(animDuration).toBe('none');
        await page.emulateMedia({ reducedMotion: 'no-preference' });

        // 3. Visit key WS2 modules across Desktop 1280x800, Tablet 768x1024, Mobile 390x844
        await page.setViewportSize({ width: 1280, height: 800 });
        for (const [slug, url] of [
            ['dashboard', '/app/home'],
            ['calendar', '/app/calendar'],
            ['billing', '/app/billing'],
            ['workforce', '/app/admin/workforce'],
            ['reports', '/app/admin/reports'],
            ['followups', '/app/follow-ups'],
        ] as const) {
            await page.goto(url, { waitUntil: 'domcontentloaded' });
            await expect(page.locator('#main-clinical-workspace')).toBeVisible({ timeout: 15000 });
            await assertNoHorizontalOverflow(page, `1280x800 ${slug}`);
            if (slug === 'calendar' || slug === 'followups') {
                await page.screenshot({ path: path.join(SCREENSHOT_DIR, `02-desktop-1280-${slug}.png`) });
            }
            if (slug === 'followups') {
                // Partial reload (tab switch via Inertia `only`) must NOT flash full-page skeleton
                await page.getByTestId('followup-tab-pending_confirmation').click();
                await expect(page.locator('[data-testid^="skeleton-"]')).toHaveCount(0);
            }
        }

        // Calendar UI appointment creation + Escape keyboard dismissal
        await page.goto('/app/calendar', { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('btnNewAppointment')).toBeVisible({ timeout: 15000 });
        await page.getByTestId('btnNewAppointment').click();
        await expect(page.getByTestId('appointment-editor-drawer')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('appointment-editor-drawer')).not.toBeVisible();
        await page.getByTestId('btnNewAppointment').click();
        await expect(page.getByTestId('appointment-editor-drawer')).toBeVisible();
        await page.getByTestId('schedulingTypeOpenTime').click();
        await page.locator('#staffCreateAppointmentPatientId').selectOption(String(fx.rosa_id));
        const calBookDate = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
        await page.locator('#staffCreateAppointmentDate').fill(calBookDate);
        await page.locator('#staffCreateAppointmentSubmitBtn').click();
        await expect(page.getByTestId('appointment-editor-drawer')).not.toBeVisible({ timeout: 30000 });

        // Patient profile check & single-main a11y landmark verification
        await page.goto(`/app/patients/${fx.rosa_id}`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('#main-clinical-workspace')).toBeVisible({ timeout: 15000 });
        await expect(page.locator('main')).toHaveCount(1);
        await assertNoHorizontalOverflow(page, '1280x800 patient-profile');

        // Tablet 1024x768
        await page.setViewportSize({ width: 1024, height: 768 });
        await page.goto('/app/follow-ups', { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('button', { name: /Follow-Ups/i }).first()).toBeVisible({ timeout: 15000 });
        await assertNoHorizontalOverflow(page, '1024x768 follow-ups');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03b-tablet-1024-followups.png') });

        // Tablet 820x1180
        await page.setViewportSize({ width: 820, height: 1180 });
        await page.goto('/app/follow-ups', { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('button', { name: /Follow-Ups/i }).first()).toBeVisible({ timeout: 15000 });
        await assertNoHorizontalOverflow(page, '820x1180 follow-ups');

        // Tablet 768x1024 — ensure Follow-Up Actions column header is NOT clipped inside table wrapper
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.goto('/app/follow-ups', { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('button', { name: /Follow-Ups/i }).first()).toBeVisible({ timeout: 15000 });
        await assertNoHorizontalOverflow(page, '768x1024 follow-ups');
        const actionsHeader = page.getByRole('columnheader', { name: /Actions/i }).first();
        await expect(actionsHeader).toBeVisible();
        const headerBounds = await actionsHeader.boundingBox();
        expect(headerBounds).not.toBeNull();
        expect(headerBounds!.x + headerBounds!.width).toBeLessThanOrEqual(768);
        const actionsHeaderOverflow = await actionsHeader.evaluate((el) => el.scrollWidth - el.clientWidth);
        expect(actionsHeaderOverflow).toBeLessThanOrEqual(1);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '03-tablet-768-followups.png') });

        // Mobile 430x932
        await page.setViewportSize({ width: 430, height: 932 });
        await page.goto('/app/follow-ups', { waitUntil: 'domcontentloaded' });
        await expect(page.getByRole('button', { name: /Follow-Ups/i }).first()).toBeVisible({ timeout: 15000 });
        await assertNoHorizontalOverflow(page, '430x932 follow-ups');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04b-mobile-430-followups.png') });

        // Mobile 390x844 (patients mobile cards, billing mobile cards, follow-ups mobile nav)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/app/patients', { waitUntil: 'domcontentloaded' });
        await expect(page.getByText('Mendoza, Rosa').or(page.getByText('Rosa Mendoza')).first()).toBeVisible({ timeout: 15000 });
        await assertNoHorizontalOverflow(page, '390x844 patients');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '04-mobile-390-patients.png') });

        await page.goto('/app/billing', { waitUntil: 'domcontentloaded' });
        await expect(page.getByText('INV-VAL-UNPAID').first()).toBeVisible({ timeout: 15000 });
        await assertNoHorizontalOverflow(page, '390x844 billing');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '05-mobile-390-billing.png') });

        // 4. Cross-Tenant Isolation Check in an independent Beta Admin browser context
        const betaContext = await browser.newContext();
        const betaPage = await betaContext.newPage();
        try {
            await loginWorkforce(betaPage, fx.beta_admin_email, fx.password);
            const crossTenantPatientRes = await betaPage.request.get(`/app/patients/${fx.rosa_id}`);
            expect([403, 404]).toContain(crossTenantPatientRes.status());

            const xsrfCookie = (await betaContext.cookies()).find((c) => c.name === 'XSRF-TOKEN');
            const crossTenantAvailRes = await betaPage.request.post(
                `/app/follow-ups/availability/${fx.lito_inv_id}/decline`,
                {
                    headers: xsrfCookie ? { 'X-XSRF-TOKEN': decodeURIComponent(xsrfCookie.value) } : {},
                    data: { reason: 'Unauthorized cross tenant' },
                }
            );
            expect([403, 404]).toContain(crossTenantAvailRes.status());
        } finally {
            await betaContext.close();
        }

        diag.assertClean('Scenario 1 & 7');
    });

    test('Scenario 3, 4, 5 & 6: Public Booking -> Confirm -> Reschedule (Pending Reapproval) -> Reconfirm -> Cancel, Availability 3 Decisions, Automated Reminders & All 11 Emails', async ({
        page,
    }) => {
        const diag = attachDiagnostics(page, [
            /\/app\/follow-ups\/availability\/\d+\/confirm/,
            /\/portal\/availability\//,
        ]);

        // --- PART A: Public Booking Request (Pending Confirmation + Request Received Email) ---
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto(`/clinic/${fx.tenant_slug}`);
        await expect(page.locator('#booking-first-name')).toBeVisible();
        await page.locator('#booking-branch-select').selectOption(String(fx.branch_a1_id));
        await page.locator('#booking-dentist-select').selectOption(String(fx.doctor_id));
        await page.locator('#booking-first-name').fill('Nora');
        await page.locator('#booking-last-name').fill('Valdez');
        await page.locator('#booking-email').fill('nora.public@synthetic.test');
        await page.locator('#booking-phone').fill('09171239999');
        await page.locator('#booking-appointment-day').fill(fx.avail_confirm_day);
        await page.locator('#booking-preferred-time').selectOption('15:00');
        await page.locator('#booking-chief-complaint').fill('Sensitivity checkup');

        const [bookRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/book') && r.request().method() === 'POST'),
            page.locator('form button[type="submit"]').last().click(),
        ]);
        expect(bookRes.status()).toBe(200);
        const bookJson = await bookRes.json();
        expect(bookJson.success).toBe(true);

        const publicAppt = runTinkerJson<{ id: number; status: string }>(`
            $a = \\App\\Models\\Appointment::withoutGlobalScopes()->where('tenant_id', ${fx.tenant_id})->latest('id')->first();
            return ['id' => $a->id, 'status' => $a->status];
        `);
        expect(publicAppt.status).toBe('pending_confirmation');

        // Verify Request Received email captured in local SMTP sink (must say Pending, never Confirmed)
        const mailsAfterBook = readCapturedEmails().filter((m) =>
            m.rcpts.some((r) => r.includes('nora.public@synthetic.test'))
        );
        expect(mailsAfterBook.length).toBeGreaterThanOrEqual(1);
        expect(mailsAfterBook[0]!.subject).toMatch(/Pending Confirmation/i);
        expect(mailsAfterBook[0]!.raw.toLowerCase()).toContain('pending confirmation');

        // --- PART B: Patient Availability Submissions on Desktop 1440x900 & Mobile 390x844 (Lito & Tessa) ---
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`/portal/availability/${fx.lito_raw_token}`);
        await expect(page.getByTestId('availability-form')).toBeVisible();
        await assertNoHorizontalOverflow(page, '1440x900 patient-availability');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06b-desktop-1440-patient-availability.png') });

        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByTestId('availability-form')).toBeVisible();
        await assertNoHorizontalOverflow(page, '390x844 patient-availability');
        await page.getByTestId('btn-avail-today-morning').click();
        await page.locator('textarea').fill('Morning works best for Lito.');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-mobile-390-patient-availability.png') });
        await page.locator('button[type="submit"]').click();
        await expect(page.getByTestId('availability-success-view')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('availability-success-view')).toContainText(/not yet confirmed/i);

        // Verify NO confirmed appointment created for Lito & submission email captured once
        const litoAppts = runTinkerJson<{ cnt: number }>(`
            return ['cnt' => \\App\\Models\\Appointment::withoutGlobalScopes()->where('patient_id', ${fx.lito_id})->whereIn('status', ['confirmed','pending_confirmation'])->count()];
        `);
        expect(litoAppts.cnt).toBe(0);

        // Tessa submits availability for Decline test
        await page.goto(`/portal/availability/${fx.tessa_raw_token}`);
        await page.getByTestId('btn-avail-today-morning').click();
        await page.locator('button[type="submit"]').click();
        await expect(page.getByTestId('availability-success-view')).toBeVisible({ timeout: 10000 });

        // --- PART C: Staff Follow-Up Center -> Confirm Pending -> Reschedule (Returns to Pending) -> Reconfirm -> Cancel ---
        await page.setViewportSize({ width: 1440, height: 900 });
        await loginWorkforce(page, fx.staff_email, fx.password);
        await page.goto('/app/follow-ups?tab=pending_confirmation');
        await expect(page.getByText('Valdez, Nora').or(page.getByText('Nora Valdez')).first()).toBeVisible({ timeout: 15000 });

        // Confirm pending appointment via RowActionMenu
        await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/app/appointments/${publicAppt.id}/confirm`) && r.status() === 200),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            clickRowMenuAction(
                page.getByTestId(`btn-followup-actions-${publicAppt.id}`),
                page.locator(`[role="menu"] [data-testid="btn-confirm-appt-${publicAppt.id}"]`)
            ),
        ]);

        const afterConfirm = runTinkerJson<{ status: string; revision: number }>(`
            $a = \\App\\Models\\Appointment::withoutGlobalScopes()->find(${publicAppt.id});
            return ['status' => $a->status, 'revision' => $a->revision];
        `);
        expect(afterConfirm.status).toBe('confirmed');

        // Reschedule confirmed appointment from Confirmed tab -> must return to pending_confirmation!
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('followup-tab-confirmed').click(),
        ]);
        await clickRowMenuAction(
            page.getByTestId(`btn-followup-actions-${publicAppt.id}`),
            page.locator(`[role="menu"] [data-testid="btn-followup-reschedule-${publicAppt.id}"]`)
        );
        await expect(page.getByTestId('followup-reschedule-modal')).toBeVisible();
        await expect(page.getByTestId('followup-reschedule-pending-notice')).toContainText(/Pending Confirmation/i);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-desktop-reschedule-pending-notice.png') });

        await page.getByTestId('followup-reschedule-date').fill(fx.avail_confirm_day);
        await page.getByTestId('followup-reschedule-start').fill('16:00');
        await page.getByTestId('followup-reschedule-end').fill('17:00');
        await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/app/appointments/${publicAppt.id}/reschedule`)),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('btn-followup-save-reschedule').click(),
        ]);
        await expect(page.getByTestId('followup-reschedule-modal')).not.toBeVisible({ timeout: 15000 });

        const afterReschedule = runTinkerJson<{ status: string; revision: number; history_count: number }>(`
            $a = \\App\\Models\\Appointment::withoutGlobalScopes()->find(${publicAppt.id});
            $h = \\App\\Models\\AppointmentStatusHistory::withoutGlobalScopes()->where('appointment_id', ${publicAppt.id})->where('reason_code', 'rescheduled')->count();
            return ['status' => $a->status, 'revision' => $a->revision, 'history_count' => $h];
        `);
        expect(afterReschedule.status).toBe('pending_confirmation');
        expect(afterReschedule.history_count).toBeGreaterThanOrEqual(1);

        // Reconfirm from Pending tab -> then Cancel!
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('followup-tab-pending_confirmation').click(),
        ]);
        await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/app/appointments/${publicAppt.id}/confirm`) && r.status() === 200),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            clickRowMenuAction(
                page.getByTestId(`btn-followup-actions-${publicAppt.id}`),
                page.locator(`[role="menu"] [data-testid="btn-confirm-appt-${publicAppt.id}"]`)
            ),
        ]);

        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('followup-tab-confirmed').click(),
        ]);
        await clickRowMenuAction(
            page.getByTestId(`btn-followup-actions-${publicAppt.id}`),
            page.locator(`[role="menu"] [data-testid="btn-followup-cancel-${publicAppt.id}"]`)
        );
        await expect(page.getByTestId('btn-followup-confirm-cancel')).toBeVisible();
        await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/app/appointments/${publicAppt.id}/cancel`)),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('btn-followup-confirm-cancel').click(),
        ]);

        const afterCancel = runTinkerJson<{ status: string }>(`
            return ['status' => \\App\\Models\\Appointment::withoutGlobalScopes()->find(${publicAppt.id})->status];
        `);
        expect(afterCancel.status).toBe('cancelled');

        // --- PART D: Follow-Up Center Schedule Review Queue (3 Decisions: Conflict + Request New -> Resubmit & Confirm + Decline) ---
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('followup-tab-ready_to_schedule').click(),
        ]);
        const litoRow = page.getByRole('row', { name: /Garcia, Lito/i }).first();
        await expect(litoRow).toBeVisible({ timeout: 25000 });

        // Open Lito availability drawer -> verify Escape closes dialog -> re-open -> attempt conflicting slot (fx.conflict_day 10:00) -> 409 error rendered in UI!
        await clickRowMenuAction(
            litoRow.locator('[data-testid^="btn-followup-actions-"]'),
            page.locator('[role="menu"] [data-testid^="btn-review-availability-"]').first()
        );
        await expect(page.getByTestId('followup-availability-modal')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('followup-availability-modal')).not.toBeVisible();
        await clickRowMenuAction(
            litoRow.locator('[data-testid^="btn-followup-actions-"]'),
            page.locator('[role="menu"] [data-testid^="btn-review-availability-"]').first()
        );
        await expect(page.getByTestId('followup-availability-modal')).toBeVisible();
        await page.getByTestId('avail-confirm-date').fill(fx.conflict_day);
        const conflictSlot = page.getByTestId('avail-slot-10:00');
        if (await conflictSlot.count()) {
            if (!(await conflictSlot.isDisabled())) {
                await conflictSlot.check();
            }
        } else {
            await page.getByTestId('avail-confirm-time').fill('10:00');
        }
        await page.getByTestId('btn-followup-schedule-appointment').click();
        await expect(page.getByTestId('avail-action-error')).toBeVisible({ timeout: 10000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-desktop-availability-conflict.png') });

        // Decision B: Request New Times from Lito
        await page.getByTestId('btn-request-new-availability').click();
        await page.getByTestId('avail-decision-reason').fill('Requested 10 AM slot is booked; please pick another date.');
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/request-new') && r.status() === 200),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('btn-confirm-request-new-availability').click(),
        ]);

        // Fetch new v2 token from DB -> verify old v1 link is 410 TOKEN_SUPERSEDED in Chromium -> submit v2 -> Staff confirms v2!
        const v2Data = runTinkerJson<{ v2_id: number; v1_status: string; v2_version: number }>(`
            $v1 = \\App\\Models\\PatientAvailabilityInvitation::withoutGlobalScopes()->find(${fx.lito_inv_id});
            $v2 = \\App\\Models\\PatientAvailabilityInvitation::withoutGlobalScopes()->where('parent_invitation_id', ${fx.lito_inv_id})->first();
            return ['v2_id' => $v2->id, 'v1_status' => $v1->status, 'v2_version' => $v2->version];
        `);
        expect(v2Data.v1_status).toBe('superseded');
        expect(v2Data.v2_version).toBe(2);

        // Extract v2 URL from captured email!
        const newReqMail = readCapturedEmails().find((m) =>
            m.rcpts.some((r) => r.includes('lito.val@synthetic.test')) && m.subject.includes('Alternative Schedule')
        );
        expect(newReqMail).toBeTruthy();
        const urlMatch = newReqMail!.raw.match(/\/portal\/availability\/([a-f0-9]{64})/);
        expect(urlMatch).toBeTruthy();
        const v2Token = urlMatch![1]!;

        // Old superseded link displays Invalid Link screen
        await page.goto(`/portal/availability/${fx.lito_raw_token}`);
        await expect(page.getByTestId('availability-invalid-view')).toBeVisible();

        // Lito submits v2 link cleanly
        await page.goto(`/portal/availability/${v2Token}`);
        await expect(page.getByTestId('availability-form')).toBeVisible();
        await page.getByTestId('btn-avail-today-morning').click();
        await page.locator('button[type="submit"]').click();
        await expect(page.getByTestId('availability-success-view')).toBeVisible({ timeout: 10000 });

        // Staff returns to Schedule Queue -> sees Lito v2 + history -> Confirms valid free slot!
        await page.goto('/app/follow-ups?tab=ready_to_schedule', { waitUntil: 'domcontentloaded' });
        const litoV2Row = page.getByRole('row', { name: /Garcia, Lito/i }).first();
        await clickRowMenuAction(
            litoV2Row.locator('[data-testid^="btn-followup-actions-"]'),
            page.locator('[role="menu"] [data-testid^="btn-review-availability-"]').first()
        );
        await expect(page.getByText(/v2 Resubmitted/i)).toBeVisible({ timeout: 10000 });
        await page.getByTestId('avail-confirm-date').fill(fx.avail_confirm_day);
        const confirmSlot = page.getByTestId('avail-slot-11:00');
        if (await confirmSlot.count()) {
            await confirmSlot.check();
        } else {
            await page.getByTestId('avail-confirm-time').fill('11:00');
        }
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-desktop-availability-review-confirm.png') });
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/confirm') && r.status() === 200),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('btn-followup-schedule-appointment').click(),
        ]);

        const v2Linked = runTinkerJson<{ status: string; appointment_id: number | null; appt_status: string | null }>(`
            $v2 = \\App\\Models\\PatientAvailabilityInvitation::withoutGlobalScopes()->find(${v2Data.v2_id});
            $a = $v2->appointment_id ? \\App\\Models\\Appointment::withoutGlobalScopes()->find($v2->appointment_id) : null;
            return ['status' => $v2->status, 'appointment_id' => $v2->appointment_id, 'appt_status' => $a?->status];
        `);
        expect(v2Linked.status).toBe('reviewed');
        expect(v2Linked.appointment_id).not.toBeNull();
        expect(v2Linked.appt_status).toBe('confirmed');

        // Decision C: Decline Tessa availability (no appointment created, declined email sent)
        await page.reload({ waitUntil: 'domcontentloaded' });
        const tessaRow = page.getByRole('row', { name: /Aquino, Tessa/i }).first();
        await clickRowMenuAction(
            tessaRow.locator('[data-testid^="btn-followup-actions-"]'),
            page.locator('[role="menu"] [data-testid^="btn-review-availability-"]').first()
        );
        await page.getByTestId('btn-dismiss-availability').click();
        await page.getByTestId('avail-decision-reason').fill('Clinic closed on selected holiday window.');
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/decline') && r.status() === 200),
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('btn-confirm-decline-availability').click(),
        ]);

        // --- PART E: Billing Balance Reminder + Availability Invite + Automated 7-Day & 1-Day Reminders ---
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('followup-tab-with_balance').click(),
        ]);
        const rosaBalanceRow = page.getByRole('row', { name: /Mendoza, Rosa/i }).first();
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/payment-remind') && r.status() === 200),
            clickRowMenuAction(
                rosaBalanceRow.locator('[data-testid^="btn-followup-actions-"]'),
                page.locator('[role="menu"] [data-testid^="btn-send-balance-"]').first()
            ),
        ]);

        // Trigger inactive patient Availability Invite via UI for invitation email event
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/follow-ups') && r.request().method() === 'GET'),
            page.getByTestId('followup-tab-inactive').click(),
        ]);
        const tessaInactiveRow = page.getByRole('row', { name: /Aquino, Tessa/i }).first();
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/invite-patient') && r.status() === 200),
            clickRowMenuAction(
                tessaInactiveRow.locator('[data-testid^="btn-followup-actions-"]'),
                page.locator('[role="menu"] [data-testid^="btn-invite-appt-"]').first()
            ),
        ]);

        // Run Automated Reminder Evaluator TWICE in isolated container (verify 7-day & 1-day confirmed sent ONCE, pending & cancelled excluded)
        const remRun1 = execFileSync(
            'docker',
            ['exec', 'dentra-validation-web', 'php', 'artisan', 'clinic:evaluate-reminders'],
            { encoding: 'utf-8' }
        );
        const remRun2 = execFileSync(
            'docker',
            ['exec', 'dentra-validation-web', 'php', 'artisan', 'clinic:evaluate-reminders'],
            { encoding: 'utf-8' }
        );
        expect(remRun1).toBeTruthy();
        expect(remRun2).toBeTruthy();

        const belenDeliveries = runTinkerJson<{ rem7: number; rem1: number; remPending: number; remCancelled: number }>(`
            return [
                'rem7' => \\App\\Models\\NotificationDelivery::withoutGlobalScopes()->where('resource_id', ${fx.rem7_id})->where('event_type', 'appointment.reminder')->count(),
                'rem1' => \\App\\Models\\NotificationDelivery::withoutGlobalScopes()->where('resource_id', ${fx.rem1_id})->where('event_type', 'appointment.reminder')->count(),
                'remPending' => \\App\\Models\\NotificationDelivery::withoutGlobalScopes()->where('resource_id', ${fx.rem_pending_id})->where('event_type', 'appointment.reminder')->count(),
                'remCancelled' => \\App\\Models\\NotificationDelivery::withoutGlobalScopes()->where('resource_id', ${fx.rem_cancelled_id})->where('event_type', 'appointment.reminder')->count(),
            ];
        `);
        expect(belenDeliveries.rem7).toBe(1);
        expect(belenDeliveries.rem1).toBe(1);
        expect(belenDeliveries.remPending).toBe(0);
        expect(belenDeliveries.remCancelled).toBe(0);

        // Verify ALL captured MIME emails in SMTP sink + save sanitized report JSON
        const allCaptured = readCapturedEmails();
        const subjects = allCaptured.map((m) => m.subject);
        expect(subjects.some((s) => /Pending Confirmation/i.test(s))).toBe(true); // appointment.request_received
        expect(subjects.some((s) => /Appointment Confirmed/i.test(s))).toBe(true); // appointment.confirmed
        expect(subjects.some((s) => /Patient Availability Request/i.test(s))).toBe(true); // appointment.availability_invitation
        expect(subjects.some((s) => /Availability Preferences Received/i.test(s))).toBe(true); // appointment.availability_submitted
        expect(subjects.some((s) => /Availability Request Closed/i.test(s))).toBe(true); // appointment.availability_declined
        expect(subjects.some((s) => /Alternative Schedule Requested/i.test(s))).toBe(true); // appointment.availability_new_requested
        expect(subjects.some((s) => /Appointment Rescheduled — Pending Confirmation/i.test(s))).toBe(true); // appointment.rescheduled
        expect(subjects.some((s) => /Appointment Cancellation Notice/i.test(s))).toBe(true); // appointment.cancelled
        expect(subjects.some((s) => /in 1 Week/i.test(s))).toBe(true); // 7-day reminder
        expect(subjects.some((s) => /Tomorrow/i.test(s))).toBe(true); // 1-day reminder
        expect(subjects.some((s) => /Outstanding Balance Follow-Up Notice/i.test(s))).toBe(true); // billing.payment_reminder

        // Verify billing balance email specifically reflects PHP 1,800.00 authoritative balance (NOT paid 900.00)
        const balanceMail = allCaptured.find((m) => /Outstanding Balance Follow-Up Notice/i.test(m.subject));
        expect(balanceMail).toBeTruthy();
        expect(balanceMail!.raw).toContain('1,800.00');
        expect(balanceMail!.raw).not.toContain('900.00');

        fs.writeFileSync(
            CAPTURED_MAILS_REPORT,
            JSON.stringify(
                allCaptured.map((m) => ({
                    captured_at: m.captured_at,
                    rcpts: m.rcpts,
                    subject: m.subject,
                    has_html: m.raw.includes('<html') || m.raw.includes('<!DOCTYPE html'),
                    has_clinic_brand: m.raw.includes('Dentra Validation Clinic'),
                    has_reply_to: m.raw.includes('Reply-To:'),
                })),
                null,
                2
            )
        );

        diag.assertClean('Scenario 3-6');
    });
});
