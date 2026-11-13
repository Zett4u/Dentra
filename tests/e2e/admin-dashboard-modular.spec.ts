import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';

function runPhpInContainer(phpCode: string): string {
    return execFileSync(
        'docker',
        ['exec', '-i', 'dentra-web', 'php'],
        {
            input: `<?php\nrequire 'vendor/autoload.php';\n$app = require 'bootstrap/app.php';\n$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);\n$kernel->bootstrap();\n${phpCode}\n`,
            encoding: 'utf8',
            maxBuffer: 2 * 1024 * 1024,
        }
    ).trim();
}

test.describe('Clinic Admin Dashboard & Modular UI Restructuring E2E', () => {
    test.setTimeout(120000);

    const branchSuffix = Date.now().toString().slice(-5);
    const createdBranchSlug = `e2e-admin-branch-${branchSuffix}`;
    const createdBranchName = `E2E Admin Satellite ${branchSuffix}`;

    test.beforeAll(() => {
        // Ensure dev tenant subscription has Pro entitlements and branch quota headroom
        runPhpInContainer(`
            $tenant = App\\Models\\Tenant::where('slug', 'dentra-dev-clinic')->first();
            if ($tenant) {
                App\\Models\\TenantSubscription::updateOrCreate(
                    ['tenant_id' => $tenant->id],
                    [
                        'plan_code' => 'dentra_pro',
                        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::ACTIVE,
                        'effective_from' => now()->subDays(10),
                        'expires_at' => now()->addDays(30),
                        'entitlements' => [
                            'max_users' => 25,
                            'max_doctors' => 10,
                            'max_branches' => 10,
                            'appointments' => true,
                            'patients' => true,
                            'emr' => true,
                            'billing' => true,
                            'clinic_billing' => true,
                            'queue' => true,
                        ],
                        'subscription_version' => 1,
                    ]
                );
            }
        `);
    });

    test.afterAll(() => {
        runPhpInContainer(`
            $branches = App\\Models\\Branch::withoutGlobalScopes()
                ->where('slug', 'like', 'e2e-admin-branch-%')
                ->get();
            foreach ($branches as $branch) {
                App\\Models\\BranchMembership::where('branch_id', $branch->id)->delete();
                $branch->delete();
            }
        `);
    });

    test('renders real operational dashboard, modular admin navigation, scope switching, branch CRUD, RBAC, and mobile responsiveness', async ({ page }) => {
        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const serverErrors: string[] = [];

        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                const text = msg.text();
                // Ignore intentional 403 resource log during explicit staff RBAC block test
                if (!text.includes('403')) {
                    consoleErrors.push(text);
                }
            }
        });
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
            if (res.status() >= 500) {
                serverErrors.push(`${res.request().method()} ${res.url()} -> ${res.status()}`);
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });
        page.setDefaultTimeout(20000);

        // 1. Login as org_owner -> lands on Clinic Admin Dashboard (/app/foundation)
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/foundation');

        await expect(page.getByRole('heading', { name: 'Clinic Admin Dashboard' }).first()).toBeVisible();
        const bodyText = await page.locator('body').innerText();
        expect(bodyText).not.toContain('Foundation POC');
        expect(bodyText).not.toContain('UI System');

        // Verify 7 real operational summary cards + quota banner & clean Overview Dashboard
        await expect(page.getByTestId('seat-quota-banner')).toBeVisible();
        await expect(page.getByTestId('card-appointments-summary')).toBeVisible();
        await expect(page.getByTestId('card-queue-summary')).toBeVisible();
        await expect(page.getByTestId('card-collections-summary')).toBeVisible();
        await expect(page.getByTestId('card-followups-summary')).toBeVisible();
        await expect(page.getByTestId('card-doctors-summary')).toBeVisible();
        await expect(page.getByTestId('card-admin-alerts')).toBeVisible();
        await expect(page.getByTestId('card-recent-activity')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="dashboard"]')).toHaveAttribute('aria-current', 'page');

        const artifactDir = '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88';
        await page.screenshot({ path: `${artifactDir}/p0-admin-dashboard.png` });

        // 2. Navigate via real Clinic Administration sidebar to /app/admin/branches, create a branch, reload & verify persistence
        await page.locator('a[data-sidebar-id="admin-branches"]').click();
        await page.waitForURL('**/app/admin/branches');
        await expect(page.locator('a[data-sidebar-id="admin-branches"]')).toHaveAttribute('aria-current', 'page');
        await expect(page.getByTestId('branches-table')).toBeVisible();

        await page.getByTestId('btn-add-branch').click();
        await page.getByTestId('input-branch-name').fill(createdBranchName);
        await page.getByTestId('input-branch-slug').fill(createdBranchSlug);
        await page.getByTestId('input-branch-address').fill('250 Bonifacio High Street');
        await page.getByTestId('btn-submit-branch').click();

        await expect(page.getByTestId('branches-table')).toContainText(createdBranchName);
        await page.reload();
        await expect(page.getByTestId('branches-table')).toContainText(createdBranchName);

        // 3. Return to Admin Dashboard via sidebar and verify branch vs clinic-wide scope switcher
        await page.locator('a[data-sidebar-id="dashboard"]').click();
        await page.waitForURL('**/app/admin');
        await expect(page.getByTestId('scope-btn-tenant')).toBeVisible();
        await page.getByTestId('scope-btn-tenant').click();
        await page.waitForURL('**/app/admin?scope=tenant');
        await expect(page.getByTestId('dashboard-scope-branch-pill')).toContainText('All Clinic Branches');

        await page.getByTestId('scope-btn-branch').click();
        await expect(page.getByTestId('dashboard-scope-branch-pill')).not.toContainText('All Clinic Branches');

        // 4. Verify all modular Clinic Administration sidebar routes load independently with distinct active states
        const moduleSequence = [
            { sidebarId: 'admin-team', url: /\/app\/admin\/staff/, testId: 'team-members-table', screenshot: `${artifactDir}/p0-admin-staff.png` },
            { sidebarId: 'admin-doctors', url: /\/app\/admin\/doctors/, testId: 'doctors-management-table' },
            { sidebarId: 'admin-schedules', url: /\/app\/admin\/schedules/, testId: 'workforce-schedules-table', screenshot: `${artifactDir}/p0-admin-schedules.png` },
            { sidebarId: 'admin-branches', url: /\/app\/admin\/branches/, testId: 'branches-table' },
            { sidebarId: 'admin-roles', url: /\/app\/admin\/roles/, testId: 'roles-permissions-matrix' },
            { sidebarId: 'admin-reports', url: /\/app\/admin\/reports/, testId: 'reports-kpi-grid', screenshot: `${artifactDir}/p0-admin-reports.png` },
            { sidebarId: 'admin-settings', url: /\/app\/admin\/settings/, testId: 'clinical-preferences-panel' },
            { sidebarId: 'audit-logs', url: /\/app\/audit-logs/, testId: 'audit-logs-root' },
        ];

        for (const mod of moduleSequence) {
            await page.locator(`a[data-sidebar-id="${mod.sidebarId}"]`).click();
            await expect(page).toHaveURL(mod.url);
            await expect(page.getByTestId(mod.testId)).toBeVisible();
            if (mod.sidebarId === 'admin-team') {
                await page.getByTestId('staff-view-invitations').click();
                await expect(page.getByTestId('invitations-table')).toBeVisible();
                await page.getByTestId('staff-view-matrix').click();
                await expect(page.getByTestId('staff-branch-matrix-table')).toBeVisible();
                await page.getByTestId('staff-view-directory').click();
                await expect(page.getByTestId('team-members-table')).toBeVisible();
            }
            if (mod.screenshot) {
                await page.screenshot({ path: mod.screenshot });
            }
            const text = await page.locator('body').innerText();
            expect(text).not.toContain('UI System');
        }

        // Verify direct deep-link refresh & browser Back / Forward navigation between dedicated routes
        await page.goto('/app/admin/schedules');
        await page.reload();
        await expect(page).toHaveURL(/\/app\/admin\/schedules/);
        await expect(page.getByTestId('workforce-schedules-table')).toBeVisible();

        await page.locator('a[data-sidebar-id="admin-reports"]').click();
        await expect(page).toHaveURL(/\/app\/admin\/reports/);
        await page.goBack();
        await expect(page).toHaveURL(/\/app\/admin\/schedules/);
        await page.goForward();
        await expect(page).toHaveURL(/\/app\/admin\/reports/);

        // 5. Verify mobile responsiveness at 390x844 with zero horizontal overflow
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/app/admin');
        await expect(page.getByTestId('card-appointments-summary')).toBeVisible();
        await page.screenshot({ path: `${artifactDir}/p0-admin-mobile.png` });
        const mobileOverflowDashboard = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflowDashboard).toBe(false);

        await page.goto('/app/admin/staff');
        await expect(page.getByTestId('team-members-table')).toBeVisible();
        const mobileOverflowStaff = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflowStaff).toBe(false);

        await page.goto('/app/admin/schedules');
        await expect(page.getByTestId('workforce-schedules-table')).toBeVisible();
        const mobileOverflowSchedules = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflowSchedules).toBe(false);

        await page.goto('/app/admin/reports');
        await expect(page.getByTestId('reports-kpi-grid')).toBeVisible();
        const mobileOverflowReports = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflowReports).toBe(false);

        // 6. Verify RBAC denies non-admin staff & doctor on /app/admin/*
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login*');

        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation');
        await expect(page.getByRole('heading', { name: 'Practice Workspace & Role Summary' }).first()).toBeVisible();
        await expect(page.getByTestId('card-collections-summary')).toHaveCount(0);
        await expect(page.locator('a[data-sidebar-id="admin-team"]')).toHaveCount(0);

        for (const restrictedUri of ['/app/admin/staff', '/app/admin/schedules', '/app/admin/reports', '/app/admin/settings', '/app/admin/exports']) {
            const res = await page.goto(restrictedUri);
            expect(res?.status()).toBe(403);
        }

        // Verify doctor role cannot access admin modules either
        await page.goto('/app/foundation');
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login*');

        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc*');
        await expect(page.locator('a[data-sidebar-id="admin-team"]')).toHaveCount(0);
        expect((await page.goto('/app/admin/staff'))?.status()).toBe(403);
        expect((await page.goto('/app/admin/reports'))?.status()).toBe(403);

        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });
});
