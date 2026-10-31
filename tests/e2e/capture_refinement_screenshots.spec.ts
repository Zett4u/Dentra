import { test, expect } from '@playwright/test';
import { execSync } from 'child_process';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';

function seedCalendarSchedule(): void {
    const phpScript = `<?php
require '/app/vendor/autoload.php';
$app = require_once '/app/bootstrap/app.php';
$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
$kernel->bootstrap();

$tenant = \\App\\Models\\Tenant::where('slug', 'dentra-dev-clinic')->first();
if (!$tenant) { echo 'Error: no tenant'; exit(1); }

\\App\\Context\\TenantContext::set(new \\App\\Context\\TenantContext(
    tenantId: (int) $tenant->id,
    tenantSlug: (string) $tenant->slug,
    tenantName: (string) $tenant->name,
    status: (string) $tenant->status,
    userId: 1,
    role: 'staff'
));

$branch = \\App\\Models\\Branch::first();
$dentists = \\App\\Models\\DentistProfile::orderBy('id')->get();
$d1 = $dentists[0]->user_id;
$d2 = $dentists[1]->user_id;
$d3 = $dentists[2]->user_id;

\\Illuminate\\Support\\Facades\\DB::table('appointments')->where('tenant_id', $tenant->id)->delete();

$patientsData = [
    ['chart' => 'SYNTH-01', 'first' => 'Corazon', 'last' => 'Cojuangco'],
    ['chart' => 'SYNTH-02', 'first' => 'Gregoria', 'last' => 'De Jesus'],
    ['chart' => 'SYNTH-03', 'first' => 'Catriona', 'last' => 'Gray'],
    ['chart' => 'SYNTH-04', 'first' => 'Mateo', 'last' => 'Dela Cruz'],
    ['chart' => 'SYNTH-05', 'first' => 'Maximilian', 'last' => 'Villavicencio-Montemayor'],
    ['chart' => 'SYNTH-06', 'first' => 'Gabriela', 'last' => 'Pangilinan-Santos'],
    ['chart' => 'SYNTH-07', 'first' => 'Lorenzo', 'last' => 'Macapagal'],
    ['chart' => 'SYNTH-08', 'first' => 'Camille', 'last' => 'Ilustre'],
    ['chart' => 'SYNTH-09', 'first' => 'Rafael', 'last' => 'Salcedo'],
    ['chart' => 'SYNTH-10', 'first' => 'Beatriz', 'last' => 'Zobel'],
    ['chart' => 'SYNTH-11', 'first' => 'Maria', 'last' => 'Reyes'],
    ['chart' => 'SYNTH-12', 'first' => 'Juan', 'last' => 'Santos'],
];

$pMap = [];
foreach ($patientsData as $pd) {
    $p = \\App\\Models\\Patient::updateOrCreate(
        ['tenant_id' => $tenant->id, 'chart_number' => $pd['chart']],
        ['first_name' => $pd['first'], 'last_name' => $pd['last'], 'dob' => '1990-01-01', 'gender' => 'Other', 'status' => 'active']
    );
    $pMap[$pd['chart']] = $p->id;
}

$appts = [
    // Today (2026-10-31)
    ['p' => $pMap['SYNTH-01'], 'd' => $d1, 'day' => '2026-10-31', 'start' => '09:00:00', 'end' => '10:00:00', 'type' => 'open_time', 'status' => 'confirmed', 'notes' => 'Open-time general checkup'],
    ['p' => $pMap['SYNTH-02'], 'd' => $d2, 'day' => '2026-10-31', 'start' => '09:00:00', 'end' => '10:00:00', 'type' => 'fixed_one_hour', 'status' => 'completed', 'notes' => 'Ultrasonic scaling'],
    ['p' => $pMap['SYNTH-03'], 'd' => $d1, 'day' => '2026-10-31', 'start' => '10:00:00', 'end' => '11:00:00', 'type' => 'fixed_one_hour', 'status' => 'seated', 'notes' => 'Veneer prep'],
    ['p' => $pMap['SYNTH-04'], 'd' => $d2, 'day' => '2026-10-31', 'start' => '10:00:00', 'end' => '11:00:00', 'type' => 'fixed_one_hour', 'status' => 'checked_in', 'notes' => 'Composite restoration'],
    ['p' => $pMap['SYNTH-05'], 'd' => $d3, 'day' => '2026-10-31', 'start' => '10:00:00', 'end' => '11:00:00', 'type' => 'fixed_one_hour', 'status' => 'confirmed', 'notes' => 'Consultation'],
    ['p' => $pMap['SYNTH-06'], 'd' => $d1, 'day' => '2026-10-31', 'start' => '11:00:00', 'end' => '12:00:00', 'type' => 'fixed_one_hour', 'status' => 'confirmed', 'notes' => 'Root canal follow up'],
    ['p' => $pMap['SYNTH-07'], 'd' => $d1, 'day' => '2026-10-31', 'start' => '13:00:00', 'end' => '14:00:00', 'type' => 'fixed_one_hour', 'status' => 'pending_confirmation', 'notes' => 'Crown delivery'],
    ['p' => $pMap['SYNTH-08'], 'd' => $d2, 'day' => '2026-10-31', 'start' => '14:00:00', 'end' => '15:00:00', 'type' => 'fixed_one_hour', 'status' => 'confirmed', 'notes' => 'Periodic cleaning'],

    // Dense Day (2026-10-28) - to test +more in month view
    ['p' => $pMap['SYNTH-01'], 'd' => $d1, 'day' => '2026-10-28', 'start' => '09:00:00', 'end' => '10:00:00', 'type' => 'open_time', 'status' => 'confirmed', 'notes' => 'Open morning slot'],
    ['p' => $pMap['SYNTH-02'], 'd' => $d2, 'day' => '2026-10-28', 'start' => '09:00:00', 'end' => '10:00:00', 'type' => 'fixed_one_hour', 'status' => 'completed', 'notes' => 'Scaling'],
    ['p' => $pMap['SYNTH-03'], 'd' => $d1, 'day' => '2026-10-28', 'start' => '10:00:00', 'end' => '11:00:00', 'type' => 'fixed_one_hour', 'status' => 'confirmed', 'notes' => 'Ortho check'],
    ['p' => $pMap['SYNTH-09'], 'd' => $d2, 'day' => '2026-10-28', 'start' => '11:00:00', 'end' => '12:00:00', 'type' => 'fixed_one_hour', 'status' => 'confirmed', 'notes' => 'Extraction'],
    ['p' => $pMap['SYNTH-10'], 'd' => $d3, 'day' => '2026-10-28', 'start' => '13:00:00', 'end' => '14:00:00', 'type' => 'fixed_one_hour', 'status' => 'checked_in', 'notes' => 'Cavity filling'],
    ['p' => $pMap['SYNTH-11'], 'd' => $d1, 'day' => '2026-10-28', 'start' => '14:00:00', 'end' => '15:00:00', 'type' => 'fixed_one_hour', 'status' => 'pending_confirmation', 'notes' => 'Consult'],
    ['p' => $pMap['SYNTH-12'], 'd' => $d2, 'day' => '2026-10-28', 'start' => '15:00:00', 'end' => '16:00:00', 'type' => 'fixed_one_hour', 'status' => 'confirmed', 'notes' => 'Whitening'],

    // Mid-month Day (2026-10-15)
    ['p' => $pMap['SYNTH-04'], 'd' => $d1, 'day' => '2026-10-15', 'start' => '10:00:00', 'end' => '11:00:00', 'type' => 'fixed_one_hour', 'status' => 'completed', 'notes' => 'Initial assessment'],
];

foreach ($appts as $a) {
    \\App\\Models\\Appointment::create([
        'tenant_id' => $tenant->id,
        'branch_id' => $branch->id,
        'patient_id' => $a['p'],
        'dentist_user_id' => $a['d'],
        'scheduling_type' => $a['type'],
        'appointment_day' => $a['day'],
        'scheduled_start_at' => $a['day'] . ' ' . $a['start'],
        'scheduled_end_at' => $a['day'] . ' ' . $a['end'],
        'status' => $a['status'],
        'notes' => $a['notes'],
        'revision' => 1,
    ]);
}
echo 'Seeded appointments successfully';
`;

    execSync(
        `docker exec -i -e DB_HOST=dentra-s0-mysql -e DB_USERNAME=dentra_tester -e DB_PASSWORD='TestSecret123!' dentra-web php`,
        { input: phpScript, stdio: ['pipe', 'pipe', 'pipe'] }
    );
}

test.describe('DENTRA V2 Calendar UI Visual Refinement Screenshot Battery', () => {
    test.setTimeout(180000);

    test('Capture clean multi-viewport screenshots for Month, Week, and Day views', async ({ page }) => {
        // Seed appointments before visiting calendar
        seedCalendarSchedule();

        page.on('console', (msg) => console.log('PAGE LOG:', msg.text()));
        page.on('pageerror', (err) => console.log('PAGE ERROR:', err.message));

        // 1. Log in as Receptionist
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // 2. Go to /app/calendar
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // Ensure we are in October 2026
        while (!(await page.getByTestId('calendar-header-title').textContent())?.includes('October 2026')) {
            const text = (await page.getByTestId('calendar-header-title').textContent()) || '';
            if (text.includes('November') || text.includes('December') || text.includes('2027')) {
                await page.getByTestId('btnPrevDate').click();
            } else {
                await page.getByTestId('btnNextDate').click();
            }
            await page.waitForTimeout(150);
        }

        // --- 1. Desktop Month View (1440x900) ---
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByTestId('calendar-view-dayGridMonth').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-desktop-1440x900.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-desktop-1440x900.png');

        // Verify Desktop Month View with Sidebar COLLAPSED (confirms no rail peaking on left edge)
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-desktop-sidebar-collapsed.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-desktop-sidebar-collapsed.png');
        // Restore sidebar
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);

        // --- 2. Desktop Week View (1440x900) ---
        await page.getByTestId('calendar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-desktop-1440x900.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-desktop-1440x900.png');

        // --- 3. Desktop Day View (1440x900) ---
        await page.getByTestId('calendar-view-timeGridDay').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-desktop-1440x900.png`,
            fullPage: false,
        });
        console.log('Captured refinement-day-desktop-1440x900.png');

        // --- 4. Laptop Week View (1366x768) ---
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.getByTestId('calendar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-laptop-1366x768.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-laptop-1366x768.png');

        // --- 5. Dense Popover on 1024x575 ---
        await page.setViewportSize({ width: 1024, height: 575 });
        await page.getByTestId('calendar-view-dayGridMonth').click();
        await page.waitForTimeout(600);

        // Click "+more" link on dense day
        const moreLinks = page.locator('.fc-dentra-more-link, .fc-more-link');
        const count = await moreLinks.count();
        if (count > 0) {
            await moreLinks.first().click();
            await page.waitForTimeout(500);
            await page.screenshot({
                path: `${ARTIFACT_DIR}/refinement-month-dense-popover-1024x575.png`,
                fullPage: false,
            });
            console.log('Captured refinement-month-dense-popover-1024x575.png');

            // Close popover
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
        }

        // --- 6. Tablet Portrait Month View (768x1024) ---
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.getByTestId('calendar-view-dayGridMonth').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-tablet-768x1024.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-tablet-768x1024.png');

        // --- 7. Tablet Portrait Week View (768x1024) ---
        await page.getByTestId('calendar-view-timeGridWeek').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-tablet-768x1024.png`,
            fullPage: false,
        });
        console.log('Captured refinement-week-tablet-768x1024.png');

        // --- 8. Mobile Month View (390x844) ---
        await page.setViewportSize({ width: 390, height: 844 });
        // On mobile, switch via sidebar drawer
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.getByTestId('sidebar-view-dayGridMonth').click();
        await page.waitForTimeout(600);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-month-mobile-390x844.png`,
            fullPage: false,
        });
        console.log('Captured refinement-month-mobile-390x844.png');

        // --- 9. Mobile Week View Across All Target Viewports (Seven Days Always Visible) ---
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.getByTestId('sidebar-view-timeGridWeek').click();
        await page.waitForTimeout(600);

        // 320x568
        await page.setViewportSize({ width: 320, height: 568 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-320x568.png`,
            fullPage: false,
        });

        // 360x800
        await page.setViewportSize({ width: 360, height: 800 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-360x800.png`,
            fullPage: false,
        });

        // 375x667
        await page.setViewportSize({ width: 375, height: 667 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-375x667.png`,
            fullPage: false,
        });

        // 390x844
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-390x844.png`,
            fullPage: false,
        });
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-week-mobile-390x844.png`,
            fullPage: false,
        });

        // 412x915
        await page.setViewportSize({ width: 412, height: 915 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-412x915.png`,
            fullPage: false,
        });

        // 430x932
        await page.setViewportSize({ width: 430, height: 932 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-430x932.png`,
            fullPage: false,
        });

        // --- 10. Mobile Week Bottom Sheet on Interaction ---
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(300);

        // Target the 10:00 AM Saturday concurrent slot (+2) or any week event chip
        const slotWithBadge = page.locator('[data-testid="concurrent-slot-badge"]:visible');
        const badgeCount = await slotWithBadge.count();
        console.log('slotWithBadge count:', badgeCount);

        const anyWeekChip = page.locator('[data-testid="calendar-event-chip"]');
        const chipCount = await anyWeekChip.count();
        console.log('anyWeekChip count:', chipCount);

        if (badgeCount > 0) {
            await slotWithBadge.first().click();
        } else if (chipCount > 0) {
            await anyWeekChip.first().click();
        }

        await page.waitForTimeout(600);
        await expect(page.getByTestId('concurrent-slot-popover')).toBeVisible();
        await page.screenshot({
            path: `${ARTIFACT_DIR}/mobile-week-bottom-sheet-open.png`,
            fullPage: false,
        });
        console.log('Captured mobile-week-bottom-sheet-open.png');

        // Close bottom sheet via Escape
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);

        // --- 11. Mobile Day View (320x568, 390x844, 430x932) ---
        await page.getByTestId('btnSidebarToggle').click();
        await page.waitForTimeout(400);
        await page.getByTestId('sidebar-view-timeGridDay').click();
        await page.waitForTimeout(600);

        // 320x568
        await page.setViewportSize({ width: 320, height: 568 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-mobile-320x568.png`,
            fullPage: false,
        });

        // 390x844
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-mobile-390x844.png`,
            fullPage: false,
        });

        // 430x932
        await page.setViewportSize({ width: 430, height: 932 });
        await page.waitForTimeout(400);
        await page.screenshot({
            path: `${ARTIFACT_DIR}/refinement-day-mobile-430x932.png`,
            fullPage: false,
        });
    });
});
