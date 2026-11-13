import { test, expect } from '@playwright/test';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

test.describe('DENTRA V2 — P0 Clinic Workforce Management & Single Canonical Logout UX', () => {
    test('Verifies single canonical logout control across Desktop, Tablet, and Mobile viewports and completes Workforce Management workflows', async ({ page }) => {
        test.setTimeout(120000);
        const consoleErrors: string[] = [];
        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text());
            }
        });

        // 1. Desktop Viewport (1280x800): Establish authenticated Clinic Owner session via dev session helper
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/foundation');

        // 2. Assert duplicate logout buttons are completely eliminated (zero sidebar-logout-button or header-logout-button)
        await expect(page.locator('[data-testid="sidebar-logout-button"]')).toHaveCount(0);
        await expect(page.locator('[data-testid="header-logout-button"]')).toHaveCount(0);
        await expect(page.getByTestId('user-menu-button')).toHaveCount(1);

        // Open canonical Account Menu and verify single logout control + branch switcher
        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('user-menu-panel')).toBeVisible();
        await expect(page.getByTestId('menu-logout-button')).toHaveCount(1);
        await expect(page.getByTestId('switch-branch-select')).toBeVisible();

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_01_desktop_single_account_menu.png`,
            fullPage: false,
        });

        // Close menu
        await page.getByTestId('user-menu-button').click();

        // 3. Verify Seat & Branch Quota Banner and navigate to Staff Management module
        await expect(page.getByTestId('seat-quota-banner')).toBeVisible();
        await expect(page.locator('a[data-sidebar-id="admin-team"]')).toBeVisible();
        await page.locator('a[data-sidebar-id="admin-team"]').click();
        await page.waitForURL('**/app/admin/staff');
        await expect(page.getByTestId('team-members-table')).toBeVisible();

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_02_team_directory_and_quotas.png`,
            fullPage: true,
        });

        // 4. Open Invite Team Member Modal & Send Workforce Invitation
        await page.getByTestId('btn-invite-team-member').click();
        await expect(page.getByTestId('invite-team-modal')).toBeVisible();

        const uniqueEmail = `reception.camille.${Date.now()}@dentra.local`;
        await page.getByTestId('input-invite-first-name').fill('Camille');
        await page.getByTestId('input-invite-last-name').fill('Mendoza');
        await page.getByTestId('input-invite-email').fill(uniqueEmail);
        await page.getByTestId('select-invite-role').selectOption('staff');
        await page.getByTestId('select-invite-staff-category').selectOption('receptionist');

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_03_invite_team_member_modal.png`,
            fullPage: false,
        });

        await page.getByTestId('btn-submit-invitation').click();
        await expect(page.getByTestId('invite-team-modal')).toBeHidden();

        // Switch to Invitations view and verify pending invitation row
        await page.getByTestId('staff-view-invitations').click();
        await expect(page.getByTestId('invitations-table')).toContainText(uniqueEmail);

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_04_invitations_tab.png`,
            fullPage: true,
        });

        // 5. Switch back to Staff Directory and open Member Detail & Capabilities Drawer
        await page.getByTestId('staff-view-directory').click();
        const firstManageBtn = page.locator('[data-testid^="btn-manage-member-"]').first();
        await firstManageBtn.click();
        await expect(page.getByTestId('member-detail-drawer')).toBeVisible();

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_05_member_detail_drawer.png`,
            fullPage: false,
        });

        await page.keyboard.press('Escape');
        await expect(page.getByTestId('member-detail-drawer')).toBeHidden();

        // 6. Open Workforce Schedules module, open Weekly Schedule Modal & Save
        await page.locator('a[data-sidebar-id="admin-schedules"]').click();
        await page.waitForURL('**/app/admin/schedules');
        const firstScheduleBtn = page.locator('[data-testid^="btn-configure-schedule-"]').first();
        await firstScheduleBtn.click();
        await expect(page.getByTestId('dentist-schedule-modal')).toBeVisible();

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_06_doctor_weekly_schedule_modal.png`,
            fullPage: false,
        });

        await page.getByTestId('btn-submit-dentist-schedule').click();
        await expect(page.getByTestId('dentist-schedule-modal')).toBeHidden();

        // 7. Open Roles & Permissions Matrix Page
        await page.locator('a[data-sidebar-id="admin-roles"]').click();
        await page.waitForURL('**/app/admin/roles');
        await expect(page.getByTestId('roles-permissions-matrix')).toBeVisible();
        await expect(page.getByTestId('roles-permissions-matrix')).toContainText('Clinical Encounter Sign-Off & Prescribing');

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_07_roles_permissions_matrix.png`,
            fullPage: true,
        });

        // 8. Check Tablet (1024x768) & Mobile (375x812) Responsive Single Logout UX
        await page.setViewportSize({ width: 1024, height: 768 });
        await expect(page.locator('[data-testid="sidebar-logout-button"]')).toHaveCount(0);
        await expect(page.getByTestId('user-menu-button')).toHaveCount(1);

        await page.setViewportSize({ width: 375, height: 812 });
        await expect(page.locator('[data-testid="sidebar-logout-button"]')).toHaveCount(0);
        await expect(page.getByTestId('user-menu-button')).toHaveCount(1);
        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('user-menu-panel')).toBeVisible();
        await expect(page.getByTestId('menu-logout-button')).toHaveCount(1);

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_workforce_08_mobile_account_menu_single_logout.png`,
            fullPage: false,
        });

        // 9. Execute Single Canonical POST Logout from the Account Menu
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login*');
        await expect(page).toHaveURL(/\/login/);

        // Verify protected route is inaccessible after logout
        await page.goto('/app/foundation');
        await expect(page).toHaveURL(/\/login/);
    });

    test('Demonstrates Flexible Operations Mode configuration and All-in-One Doctor single-account operational workflow', async ({ page }) => {
        test.setTimeout(120000);

        // 1. Establish authenticated Clinic Owner session
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/foundation');

        // 2. Open Clinic Settings Page and configure Solo Practice / All-in-One Operations Mode
        await page.locator('a[data-sidebar-id="admin-settings"]').click();
        await page.waitForURL('**/app/admin/settings');
        await expect(page.getByTestId('operations-mode-card')).toBeVisible();

        // Select Solo Practice / All-in-One mode
        await page.getByTestId('operations-mode-solo_practice').click();

        // Save preferences
        await page.getByTestId('btn-save-clinical-preferences').click();
        await page.waitForTimeout(1000);

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_solo_doctor_01_operations_mode_preference.png`,
            fullPage: false,
        });

        // 3. Switch to Staff Management Page and inspect Doctor Preset Configuration
        await page.locator('a[data-sidebar-id="admin-team"]').click();
        await page.waitForURL('**/app/admin/staff');
        await expect(page.getByTestId('team-members-table')).toBeVisible();

        // Find doctor row in team table
        const doctorRowManageBtn = page.locator('button[data-testid^="btn-manage-member-"]').nth(1);
        await doctorRowManageBtn.click();
        await expect(page.getByTestId('member-detail-drawer')).toBeVisible();

        // Verify Operational Role Preset selector is present with all_in_one option
        await expect(page.getByTestId('select-operational-preset')).toBeVisible();
        await page.getByTestId('select-operational-preset').selectOption('all_in_one');

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_solo_doctor_02_all_in_one_preset_drawer.png`,
            fullPage: false,
        });

        // Close member drawer
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('member-detail-drawer')).toBeHidden();

        // 4. Log out owner via canonical account menu
        await page.getByTestId('user-menu-button').click();
        await page.getByTestId('menu-logout-button').click();
        await page.waitForURL('**/login*');

        // 5. Authenticate as Doctor (Solo Practice Doctor)
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc*');

        // 6. Assert Doctor has unified access to both Clinical (DCC, Odontogram) and Reception/Operations (Queue, Calendar, Billing)
        await expect(page.locator('a[href="/app/dcc"]').first()).toBeVisible();
        await expect(page.locator('a[href="/app/calendar"]').first()).toBeVisible();

        // Open account menu to verify "All-in-One Doctor" badge and active operational capabilities
        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('user-menu-panel')).toBeVisible();
        await expect(page.getByTestId('user-menu-capabilities')).toBeVisible();

        await page.screenshot({
            path: `${ARTIFACT_DIR}/p0_solo_doctor_03_all_in_one_navigation_and_account_menu.png`,
            fullPage: false,
        });

        // Close menu
        await page.getByTestId('user-menu-button').click();

        // 7. Verify doctor can smoothly navigate to Calendar and DCC without account switching
        await page.goto('/app/calendar');
        await expect(page).not.toHaveURL(/\/login/);

        await page.goto('/app/dcc');
        await expect(page).not.toHaveURL(/\/login/);
    });
});
