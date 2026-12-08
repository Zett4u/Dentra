import { test, expect, type Page } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8000';
const EVIDENCE_DIR = process.env.PLAYWRIGHT_EVIDENCE_DIR || path.resolve(process.cwd(), 'docs/testing/evidence/module-02');

const VIEWPORTS = [
    { name: '360x800-mobile-sm', width: 360, height: 800 },
    { name: '390x844-mobile-md', width: 390, height: 844 },
    { name: '430x932-mobile-lg', width: 430, height: 932 },
    { name: '768x1024-tablet-portrait', width: 768, height: 1024 },
    { name: '1024x768-tablet-landscape', width: 1024, height: 768 },
    { name: '1440x900-desktop', width: 1440, height: 900 },
];

test.setTimeout(120000);

test.beforeAll(() => {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
});

async function assertZeroHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
    const overflow = await page.evaluate(() => {
        return document.documentElement.scrollWidth - document.documentElement.clientWidth;
    });
    expect(overflow, `${contextLabel} must have zero horizontal overflow`).toBeLessThanOrEqual(1);
}

async function loginDevSession(
    page: Page,
    options: {
        role: string;
        planCode?: string;
        subscriptionStatus?: string;
        operationsMode?: string;
        dentistVerificationStatus?: string;
        redirectTo?: string;
    }
): Promise<void> {
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    const csrfToken = await page.evaluate(() => {
        const meta = document.querySelector('meta[name="csrf-token"]');
        return meta ? meta.getAttribute('content') : '';
    });

    const formData: Record<string, string> = {
        role: options.role,
        redirect_to: options.redirectTo || '/app/home',
    };
    if (options.planCode) formData.plan_code = options.planCode;
    if (options.subscriptionStatus) formData.subscription_status = options.subscriptionStatus;
    if (options.operationsMode) formData.operations_mode = options.operationsMode;
    if (options.dentistVerificationStatus) formData.dentist_verification_status = options.dentistVerificationStatus;

    const res = await page.request.post(`${BASE_URL}/dev/session-login`, {
        headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
        form: formData,
    });
    expect([200, 302], `Dev login for ${options.role} must succeed`).toContain(res.status());
}

test.describe('Phase 5 — Module 2: Tenant Context, Branch Context, RBAC, Dentist Verification & Entitlements', () => {
    /**
     * PW-MOD02-01: Multi-Branch Context Switching, State Update & Persistence Across All 6 Viewports
     */
    test('PW-MOD02-01: Multi-Branch Context Switching & Persistence Across All 6 Viewports', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        // 1. Establish admin session with Pro active subscription in team_based mode
        await loginDevSession(page, {
            role: 'admin',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        // 2. Test branch switching via API & UI verification across all 6 viewports
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'networkidle' });

            await assertZeroHorizontalOverflow(page, `Branch Context @ ${vp.name}`);

            // Open user account menu to verify branch context & available switcher
            const menuBtn = page.getByTestId('user-menu-button');
            await expect(menuBtn).toBeVisible();
            await menuBtn.click();

            const menuPanel = page.getByTestId('user-menu-panel');
            await expect(menuPanel).toBeVisible();

            // Verify current clinic and branch information is shown
            await expect(menuPanel).toContainText(/Dentra Manila Dental Center/i);
            await expect(menuPanel).toContainText(/Branch:/i);

            // Screenshot account menu with branch context
            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `01-branch-switch-${vp.name}.png`),
                fullPage: false,
            });

            await page.keyboard.press('Escape');
        }

        // 3. Test functional branch switch: Switch to BGC Satellite Branch dynamically via switcher options
        const csrfToken = await page.evaluate(() => {
            const meta = document.querySelector('meta[name="csrf-token"]');
            return meta ? meta.getAttribute('content') : '';
        });

        await page.getByTestId('user-menu-button').click();
        const branchOptions = await page.getByTestId('switch-branch-select').locator('option').evaluateAll((opts) =>
            opts.map((o) => ({ value: Number((o as HTMLOptionElement).value), label: o.textContent?.trim() || '' }))
        );
        const bgcOpt = branchOptions.find((o) => /BGC/i.test(o.label));
        const makatiOpt = branchOptions.find((o) => /Makati/i.test(o.label));
        expect(bgcOpt, 'BGC branch option must exist').toBeDefined();
        expect(makatiOpt, 'Makati branch option must exist').toBeDefined();
        await page.keyboard.press('Escape');

        const switchRes = await page.request.post(`${BASE_URL}/app/context/switch-branch`, {
            data: { branch_id: bgcOpt!.value },
            headers: {
                'Accept': 'application/json',
                'X-CSRF-TOKEN': csrfToken || '',
            },
        });
        expect([200, 302]).toContain(switchRes.status());

        // Reload page to verify branch persistence in session
        await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'networkidle' });
        await page.getByTestId('user-menu-button').click();
        const menuPanelAfter = page.getByTestId('user-menu-panel');
        await expect(menuPanelAfter).toContainText(/BGC Satellite Branch|Branch: BGC/i);

        // Switch back to Makati Flagship Branch
        await page.request.post(`${BASE_URL}/app/context/switch-branch`, {
            data: { branch_id: makatiOpt!.value },
            headers: {
                'Accept': 'application/json',
                'X-CSRF-TOKEN': csrfToken || '',
            },
        });

        expect(consoleErrors.filter((e) => !e.includes('EventSource') && !e.includes('sse'))).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    /**
     * PW-MOD02-02: Role Boundary Enforcement & RBAC UI Visibility across Doctor, Staff, and Admin
     */
    test('PW-MOD02-02: Role Boundary Enforcement & RBAC Navigation across Doctor, Staff, and Admin', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        // 1. DOCTOR ROLE VERIFICATION:
        // Doctor account has dedicated clinical workspaces (DCC / Calendar / Follow-ups); Reception is hidden; Admin console is hidden.
        await loginDevSession(page, {
            role: 'doctor',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
            dentistVerificationStatus: 'verified',
        });

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'networkidle' });

            await assertZeroHorizontalOverflow(page, `Doctor Role @ ${vp.name}`);

            if (vp.width >= 1024) {
                // Desktop sidebar is active on lg+ (>= 1024px)
                await expect(page.locator('[data-sidebar-id="dcc"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="calendar"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="patient-records"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="follow-up"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="reception"]')).not.toBeVisible();
                await expect(page.locator('[data-sidebar-id="workforce"]')).not.toBeVisible();
            }

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `02-role-doctor-${vp.name}.png`),
                fullPage: false,
            });
        }

        // Direct probe: Doctor accessing /app/admin/workforce is blocked with 403
        const doctorAdminProbe = await page.request.get(`${BASE_URL}/app/admin/workforce`);
        expect(doctorAdminProbe.status()).toBe(403);

        // 2. STAFF ROLE VERIFICATION:
        // Staff account sees Reception, Calendar, Patients, Billing; DCC is hidden; Admin is hidden.
        await loginDevSession(page, {
            role: 'staff',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'networkidle' });

            await assertZeroHorizontalOverflow(page, `Staff Role @ ${vp.name}`);

            if (vp.width >= 1024) {
                await expect(page.locator('[data-sidebar-id="reception"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="calendar"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="patient-records"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="billing"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="dcc"]')).not.toBeVisible();
                await expect(page.locator('[data-sidebar-id="workforce"]')).not.toBeVisible();
            }

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `02-role-staff-${vp.name}.png`),
                fullPage: false,
            });
        }

        // Direct probe: Staff accessing /app/dcc is blocked with 403
        const staffDccProbe = await page.request.get(`${BASE_URL}/app/dcc`);
        expect(staffDccProbe.status()).toBe(403);

        // Direct probe: Staff accessing /app/admin/workforce is blocked with 403
        const staffAdminProbe = await page.request.get(`${BASE_URL}/app/admin/workforce`);
        expect(staffAdminProbe.status()).toBe(403);

        // 3. ADMIN ROLE VERIFICATION:
        // Admin account sees Admin modules (Workforce, Branches, Settings), Reception, Calendar, Patients, Billing.
        await loginDevSession(page, {
            role: 'admin',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });

            await assertZeroHorizontalOverflow(page, `Admin Role @ ${vp.name}`);
            await expect(page.locator('body')).toContainText(/Clinic Administration|Administration|Workforce/i);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `02-role-admin-${vp.name}.png`),
                fullPage: false,
            });
        }

        expect(consoleErrors.filter((e) => !e.includes('EventSource') && !e.includes('sse'))).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    /**
     * PW-MOD02-03: Dentist Verification Gate in Team-Based Mode (INV-LEG-11)
     */
    test('PW-MOD02-03: Dentist Verification Gate in Team-Based Mode (Blocked vs Unlocked DCC)', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1440, height: 900 });

        // 1. Log in as an UNVERIFIED doctor in team_based mode
        await loginDevSession(page, {
            role: 'doctor',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
            dentistVerificationStatus: 'unverified',
        });

        // Direct navigation to /app/dcc must be blocked with 403 / RestrictedAccess error page
        await page.goto(`${BASE_URL}/app/dcc`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/UNAUTHORIZED_DCC_ACCESS|Restricted Module Access|Forbidden|403|credentials must be verified/i);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03-unverified-dentist-gate-blocked.png'),
            fullPage: true,
        });

        // 2. Switch doctor profile to VERIFIED
        await loginDevSession(page, {
            role: 'doctor',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
            dentistVerificationStatus: 'verified',
        });

        // Now direct navigation to /app/dcc succeeds cleanly
        await page.goto(`${BASE_URL}/app/dcc`, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(/Doctor Command Center|NOW SERVING|Next Patient/i);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '03-verified-dentist-gate-unlocked.png'),
            fullPage: true,
        });

        expect(pageErrors).toEqual([]);
    });

    /**
     * PW-MOD02-04: All-in-One Access Mode (solo_practice) UI & Simultaneous Admin/Clinical Workspaces
     */
    test('PW-MOD02-04: All-in-One Mode (solo_practice) UI & Simultaneous Admin and Clinical Workspaces', async ({
        page,
    }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        // 1. Establish session in solo_practice (All-in-One) mode as org_owner
        await loginDevSession(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'solo_practice',
        });

        // 2. Verify navigation across all 6 viewports: Both administrative and DCC workspaces are accessible
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/app/home`, { waitUntil: 'networkidle' });

            await assertZeroHorizontalOverflow(page, `Solo Practice All-in-One @ ${vp.name}`);

            if (vp.width >= 1024) {
                // In solo_practice mode, Owner/Admin has access to both DCC and Admin consoles
                await expect(page.locator('[data-sidebar-id="dcc"]')).toBeVisible();
                await expect(page.locator('[data-sidebar-id="dashboard"]')).toBeVisible();
            }

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `04-solo-practice-all-in-one-${vp.name}.png`),
                fullPage: false,
            });
        }

        // Direct navigation to DCC succeeds without credential errors
        await page.goto(`${BASE_URL}/app/dcc`, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(/Doctor Command Center|NOW SERVING/i);

        // Direct navigation to Admin Overview succeeds
        await page.goto(`${BASE_URL}/app/admin`, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(/Clinic Administration|Administration/i);

        // Direct navigation to Reception Dashboard succeeds
        await page.goto(`${BASE_URL}/app/staff/dashboard`, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(/Reception|Walk-In|Waiting/i);

        // Revert back to team_based mode for clean test environment
        await loginDevSession(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        expect(consoleErrors.filter((e) => !e.includes('EventSource') && !e.includes('sse'))).toEqual([]);
        expect(pageErrors).toEqual([]);
    });

    /**
     * PW-MOD02-05: Subscription Plan Entitlement Gates (Starter vs. Expired vs. Active Pro)
     */
    test('PW-MOD02-05: Subscription Plan Entitlement Gates (Starter vs. Expired vs. Active Pro)', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await page.setViewportSize({ width: 1440, height: 900 });

        // 1. STARTER PLAN: Gated billing & packages
        await loginDevSession(page, {
            role: 'org_owner',
            planCode: 'clinic-starter',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        // Requesting /app/billing directly must return 403 Forbidden with PLAN_UPGRADE_REQUIRED
        const starterBillingResp = await page.request.get(`${BASE_URL}/app/billing`);
        expect(starterBillingResp.status()).toBe(403);

        await page.goto(`${BASE_URL}/app/billing`, { waitUntil: 'domcontentloaded' });
        await expect(page.locator('body')).toContainText(/PLAN_UPGRADE_REQUIRED|Forbidden|403|requires? a Pro subscription/i);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '05-starter-plan-billing-gate.png'),
            fullPage: true,
        });

        // 2. EXPIRED PLAN: Read-Only Mode & Operational Write Blocking
        await loginDevSession(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'expired',
            operationsMode: 'team_based',
        });

        // Navigating to /app/patients succeeds in read-only mode and displays read-only indicator
        await page.goto(`${BASE_URL}/app/patients`, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(/Read-Only|Expired|Export/i);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '05-expired-plan-readonly-mode.png'),
            fullPage: true,
        });

        // Direct write probe (e.g. POST /app/patients) returns 403 SUBSCRIPTION_EXPIRED_READ_ONLY
        const csrfToken = await page.evaluate(() => {
            const meta = document.querySelector('meta[name="csrf-token"]');
            return meta ? meta.getAttribute('content') : '';
        });

        const blockedWriteRes = await page.request.post(`${BASE_URL}/app/patients`, {
            headers: csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {},
            data: {
                first_name: 'Blocked',
                last_name: 'Patient',
                dob: '1990-01-01',
                gender: 'male',
            },
        });
        expect(blockedWriteRes.status()).toBe(403);
        const blockedJson = await blockedWriteRes.json();
        expect(blockedJson.error).toBe('SUBSCRIPTION_EXPIRED_READ_ONLY');

        // 3. ACTIVE PRO PLAN: Full access restored
        await loginDevSession(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        await page.goto(`${BASE_URL}/app/billing`, { waitUntil: 'networkidle' });
        await expect(page.locator('body')).toContainText(/Billing|Invoice|Payment/i);

        await page.screenshot({
            path: path.join(EVIDENCE_DIR, '05-active-pro-billing-unlocked.png'),
            fullPage: true,
        });

        expect(pageErrors).toEqual([]);
    });

    /**
     * PW-MOD02-06: Consolidated 4-Tab Workforce Layout, Staff Directory Credentials Save & Verify + Partial-Failure E2E (REM-MOD02-01..06)
     */
    test('PW-MOD02-06: Workforce Dentist Verification Controls, 4-Tab Layout & Auth Across All 6 Viewports', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await loginDevSession(page, {
            role: 'org_owner',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });

        // 1. Verify consolidated 4-tab bar has zero multi-row wrapping & zero page overflow across all 6 viewports
        for (const vp of VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.goto(`${BASE_URL}/app/admin/workforce`, { waitUntil: 'networkidle' });

            await assertZeroHorizontalOverflow(page, `Workforce 4-tabs @ ${vp.name}`);

            const tabs = [
                page.getByTestId('tab-staff-directory'),
                page.getByTestId('tab-invitations-queue'),
                page.getByTestId('tab-branch-matrix'),
                page.getByTestId('tab-roles-matrix'),
            ];

            const tops: number[] = [];
            for (const tab of tabs) {
                await expect(tab).toBeVisible();
                const box = await tab.boundingBox();
                expect(box, `Tab box must exist at ${vp.name}`).not.toBeNull();
                tops.push(Math.round(box!.y));
            }
            const uniqueTops = new Set(tops);
            expect(uniqueTops.size, `All 4 tabs must align in one non-wrapping row at ${vp.name}`).toBe(1);

            await page.screenshot({
                path: path.join(EVIDENCE_DIR, `06-workforce-4tabs-${vp.name}.png`),
                fullPage: false,
            });
        }

        // 2. Desktop: Open Doctor Credentials modal from consolidated Staff Directory, test partial-failure message & retry
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${BASE_URL}/app/admin/workforce`, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('section-staff-directory')).toBeVisible();

        const firstDoctorActions = page
            .locator('[data-testid="section-staff-directory"] tbody tr')
            .filter({ hasText: 'Dentist' })
            .locator('button[aria-label^="Actions for "]')
            .first();
        await expect(firstDoctorActions).toBeVisible();
        await firstDoctorActions.click();

        const verifyMenuItem = page.getByRole('menuitem', { name: 'Verify Credentials' });
        const editCredsMenuItem = page.getByRole('menuitem', { name: 'Edit Credentials' });
        if ((await verifyMenuItem.count()) === 0) {
            await page.getByRole('menuitem', { name: 'Revoke Standing' }).click();
            await page.getByRole('button', { name: /Revoke/i }).last().click();
            await expect(page.locator('body')).toContainText(/revoked/i, { timeout: 10000 });
        } else {
            await page.keyboard.press('Escape');
        }
        // Re-open the row menu until it is stable (table re-renders after revoke).
        await expect(async () => {
            await page.keyboard.press('Escape');
            await firstDoctorActions.click();
            await expect(editCredsMenuItem).toBeVisible({ timeout: 2000 });
        }).toPass({ timeout: 15000 });
        await editCredsMenuItem.click();
        await expect(page.getByTestId('dentist-credentials-modal')).toBeVisible();

        // Simulate Verify failing once while Save succeeds (REM-MOD02-01 partial-failure proof)
        let interceptedVerifyOnce = false;
        await page.route('**/app/foundation/dentists/*/verify', async (route) => {
            if (!interceptedVerifyOnce) {
                interceptedVerifyOnce = true;
                await route.fulfill({
                    status: 422,
                    contentType: 'application/json',
                    body: JSON.stringify({
                        success: false,
                        error: 'DENTIST_CREDENTIAL_EXPIRED',
                        message: 'Simulated temporary verification error.',
                    }),
                });
                return;
            }
            await route.continue();
        });

        await page.getByTestId('input-dentist-prc').fill('PRC-E2E-2026');
        await page.getByTestId('btn-verify-dentist-credentials').click();

        await expect(page.getByTestId('modal-partial-save-notice')).toContainText(
            /Credentials were saved, but doctor verification failed/i
        );
        await expect(page.getByTestId('btn-verify-dentist-credentials')).toHaveText(/Retry Verification/);

        // Retry verification cleanly without re-saving and succeed
        await page.getByTestId('btn-verify-dentist-credentials').click();
        await expect(page.getByTestId('dentist-credentials-modal')).toBeHidden({ timeout: 10000 });
        await expect(page.locator('body')).toContainText(/verified/i);

        // 2b. Mobile (390x844): Verify WorkforceStaffCard action menu revokes and re-verifies doctor cleanly
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${BASE_URL}/app/admin/workforce`, { waitUntil: 'networkidle' });
        const doctorMobileMenuBtn = page
            .locator('[data-testid^="workforce-mobile-card-"]')
            .filter({ hasText: 'Dentist' })
            .locator('button[aria-label^="More actions for "]')
            .first();
        await expect(doctorMobileMenuBtn).toBeVisible();
        await doctorMobileMenuBtn.click();
        await page.getByRole('menuitem', { name: 'Revoke Standing' }).click();
        const confirmRevokeBtn = page.getByRole('button', { name: 'Revoke Verification' });
        await expect(confirmRevokeBtn).toBeVisible();
        const [revokeRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/revoke') && r.request().method() === 'POST'),
            confirmRevokeBtn.click(),
        ]);
        expect(revokeRes.status()).toBe(200);

        await page.goto(`${BASE_URL}/app/admin/workforce`, { waitUntil: 'networkidle' });
        await expect(doctorMobileMenuBtn).toBeVisible();
        await doctorMobileMenuBtn.click();
        const mobileVerifyItem = page.getByRole('menuitem', { name: 'Verify Credentials' });
        await expect(mobileVerifyItem).toBeVisible();
        const [mobileVerifyRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/verify') && r.request().method() === 'POST'),
            mobileVerifyItem.click(),
        ]);
        expect(mobileVerifyRes.status()).toBe(200);
        await expect(page.locator('body')).toContainText(/verified/i, { timeout: 10000 });

        // 3. Unauthorized role cannot access /app/admin/workforce or verify endpoint
        await loginDevSession(page, {
            role: 'staff',
            planCode: 'clinic-pro',
            subscriptionStatus: 'active',
            operationsMode: 'team_based',
        });
        const staffWorkforceResp = await page.request.get(`${BASE_URL}/app/admin/workforce`);
        expect(staffWorkforceResp.status()).toBe(403);

        expect(consoleErrors.filter((e) => !e.includes('EventSource') && !e.includes('sse') && !e.includes('422'))).toEqual([]);
        expect(pageErrors).toEqual([]);
    });
});
