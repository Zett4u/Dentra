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

        // Verify 7 real operational summary cards + quota banner
        await expect(page.getByTestId('seat-quota-banner')).toBeVisible();
        await expect(page.getByTestId('card-appointments-summary')).toBeVisible();
        await expect(page.getByTestId('card-queue-summary')).toBeVisible();
        await expect(page.getByTestId('card-collections-summary')).toBeVisible();
        await expect(page.getByTestId('card-followups-summary')).toBeVisible();
        await expect(page.getByTestId('card-doctors-summary')).toBeVisible();
        await expect(page.getByTestId('card-admin-alerts')).toBeVisible();
        await expect(page.getByTestId('card-recent-activity')).toBeVisible();

        // 2. Navigate to /app/admin/branches, create a branch, reload & verify persistence
        await page.getByTestId('tab-branches').click();
        await page.waitForURL('**/app/admin/branches');
        await expect(page.getByTestId('branches-table')).toBeVisible();

        await page.getByTestId('btn-add-branch').click();
        await page.getByTestId('input-branch-name').fill(createdBranchName);
        await page.getByTestId('input-branch-slug').fill(createdBranchSlug);
        await page.getByTestId('input-branch-address').fill('250 Bonifacio High Street');
        await page.getByTestId('btn-submit-branch').click();

        await expect(page.getByTestId('branches-table')).toContainText(createdBranchName);
        await page.reload();
        await expect(page.getByTestId('branches-table')).toContainText(createdBranchName);

        // 3. Return to Admin Dashboard via tab-dashboard and verify branch vs clinic-wide scope switcher
        await page.getByTestId('tab-dashboard').click();
        await page.waitForURL('**/app/foundation');
        await expect(page.getByTestId('scope-btn-tenant')).toBeVisible();
        await page.getByTestId('scope-btn-tenant').click();
        await page.waitForURL('**/app/foundation?scope=tenant');
        await expect(page.getByTestId('dashboard-scope-branch-pill')).toContainText('All Clinic Branches');

        await page.getByTestId('scope-btn-branch').click();
        await expect(page.getByTestId('dashboard-scope-branch-pill')).not.toContainText('All Clinic Branches');

        // 4. Verify modular routes & sidebar links load independently cleanly
        const moduleSequence = [
            { tab: 'tab-team', url: /\/app\/admin\/team/, testId: 'team-members-table' },
            { tab: 'tab-invitations', url: /\/app\/admin\/invitations/, testId: 'invitations-table' },
            { tab: 'tab-dentists', url: /\/app\/admin\/doctors/, testId: 'doctors-management-table' },
            { tab: 'tab-staff', url: /\/app\/admin\/staff-matrix/, testId: 'staff-branch-matrix-table' },
            { tab: 'tab-branches', url: /\/app\/admin\/branches/, testId: 'branches-table' },
            { tab: 'tab-roles', url: /\/app\/admin\/roles/, testId: 'roles-permissions-matrix' },
            { tab: 'tab-preferences', url: /\/app\/admin\/preferences/, testId: 'clinical-preferences-panel' },
            { tab: 'tab-exports', url: /\/app\/admin\/exports/, testId: 'exports-table' },
        ];

        for (const mod of moduleSequence) {
            await page.getByTestId(mod.tab).click();
            await expect(page).toHaveURL(mod.url);
            await expect(page.getByTestId(mod.testId)).toBeVisible();
            const text = await page.locator('body').innerText();
            expect(text).not.toContain('UI System');
        }

        // Verify browser Back & Forward navigation between dedicated routes
        await page.goBack();
        await expect(page).toHaveURL(/\/app\/admin\/preferences/);
        await page.goForward();
        await expect(page).toHaveURL(/\/app\/admin\/exports/);

        // 5. Verify mobile responsiveness at 390x844 with zero horizontal overflow
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/app/foundation');
        await expect(page.getByTestId('card-appointments-summary')).toBeVisible();
        const mobileOverflowDashboard = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflowDashboard).toBe(false);

        await page.goto('/app/admin/team');
        await expect(page.getByTestId('team-members-table')).toBeVisible();
        const mobileOverflowTeam = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(mobileOverflowTeam).toBe(false);

        // 6. Verify RBAC denies non-admin staff on /app/admin/* and renders safe overview on /app/foundation
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login*');

        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation');
        await expect(page.getByRole('heading', { name: 'Practice Workspace & Role Summary' }).first()).toBeVisible();
        await expect(page.getByTestId('card-collections-summary')).toHaveCount(0);

        const staffTeamRes = await page.goto('/app/admin/team');
        expect(staffTeamRes?.status()).toBe(403);
        const staffExportsRes = await page.goto('/app/admin/exports');
        expect(staffExportsRes?.status()).toBe(403);

        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });
});
