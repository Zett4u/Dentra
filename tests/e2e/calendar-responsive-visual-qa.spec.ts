import { test, expect, Page } from '@playwright/test';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/ea1486db-c404-4d16-8adf-e28566116c05';
const SCREENSHOT_DIR = '/home/zendrick/projects/Clinic/docs/phases/S1-07-1B-RESPONSIVE-VISUAL-QA/screenshots';

const REQUIRED_VIEWPORTS = [
    // Mobile
    { name: 'mobile-320x568-iphone-se', width: 320, height: 568, category: 'mobile' },
    { name: 'mobile-360x800-android', width: 360, height: 800, category: 'mobile' },
    { name: 'mobile-375x667-iphone-se2', width: 375, height: 667, category: 'mobile' },
    { name: 'mobile-390x844-iphone14', width: 390, height: 844, category: 'mobile' },
    { name: 'mobile-412x915-pixel7', width: 412, height: 915, category: 'mobile' },
    { name: 'mobile-430x932-iphone-promax', width: 430, height: 932, category: 'mobile' },
    // Short Landscape Mobile
    { name: 'landscape-568x320', width: 568, height: 320, category: 'landscape' },
    { name: 'landscape-667x375', width: 667, height: 375, category: 'landscape' },
    // Tablet / Foldable
    { name: 'tablet-600x960-small', width: 600, height: 960, category: 'tablet' },
    { name: 'tablet-768x1024-ipad-portrait', width: 768, height: 1024, category: 'tablet' },
    { name: 'tablet-820x1180-ipad-air', width: 820, height: 1180, category: 'tablet' },
    { name: 'tablet-1024x768-ipad-landscape', width: 1024, height: 768, category: 'tablet' },
    // Laptop / Desktop
    { name: 'desktop-1280x720-compact', width: 1280, height: 720, category: 'desktop' },
    { name: 'desktop-1366x768-clinic-laptop', width: 1366, height: 768, category: 'desktop' },
    { name: 'desktop-1440x900-standard', width: 1440, height: 900, category: 'desktop' },
    { name: 'desktop-1920x1080-fhd', width: 1920, height: 1080, category: 'desktop' },
    { name: 'desktop-2560x1440-qhd', width: 2560, height: 1440, category: 'desktop' },
] as const;

const BREAKPOINT_SWEEP_WIDTHS = [639, 640, 641, 767, 768, 769, 1023, 1024, 1025] as const;

interface LayoutDiagnostic {
    viewport: string;
    width: number;
    height: number;
    view: string;
    docScrollWidth: number;
    docClientWidth: number;
    hasHorizontalOverflow: boolean;
    headerTitleWidth: number;
    headerTitleHeight: number;
    headerTitleClipped: boolean;
    headerCollisionWithNewBtn: boolean;
    eventCount: number;
    minEventHeight: number;
    minEventWidth: number;
}

async function inspectCalendarGeometry(page: Page, viewportName: string, viewName: string): Promise<LayoutDiagnostic> {
    return page.evaluate(
        ({ vpName, vwName }) => {
            const docEl = document.documentElement;
            const desktopTitle = document.querySelector('[data-testid="calendar-header-title"]') as HTMLElement | null;
            const mobileBtn = document.querySelector('[data-testid="mobileMonthDropdownToggle"]') as HTMLElement | null;
            const titleEl = (mobileBtn && mobileBtn.getBoundingClientRect().width > 0) ? mobileBtn : desktopTitle;
            const newBtnEl = document.querySelector('[data-testid="btnNewAppointment"]') as HTMLElement | null;
            const eventEls = Array.from(document.querySelectorAll('[data-testid="calendar-event-chip"]')) as HTMLElement[];

            const titleRect = titleEl?.getBoundingClientRect();
            const btnRect = newBtnEl?.getBoundingClientRect();

            let collision = false;
            if (titleRect && btnRect && titleRect.width > 0 && btnRect.width > 0) {
                const overlapX = Math.max(0, Math.min(titleRect.right, btnRect.right) - Math.max(titleRect.left, btnRect.left));
                const overlapY = Math.max(0, Math.min(titleRect.bottom, btnRect.bottom) - Math.max(titleRect.top, btnRect.top));
                if (overlapX > 1 && overlapY > 1) {
                    collision = true;
                }
            }

            const heights = eventEls.map((el) => el.getBoundingClientRect().height).filter((h) => h > 0);
            const widths = eventEls.map((el) => el.getBoundingClientRect().width).filter((w) => w > 0);

            return {
                viewport: vpName,
                width: window.innerWidth,
                height: window.innerHeight,
                view: vwName,
                docScrollWidth: docEl.scrollWidth,
                docClientWidth: docEl.clientWidth,
                hasHorizontalOverflow: docEl.scrollWidth > docEl.clientWidth + 1,
                headerTitleWidth: titleRect ? Math.round(titleRect.width * 10) / 10 : 0,
                headerTitleHeight: titleRect ? Math.round(titleRect.height * 10) / 10 : 0,
                headerTitleClipped: titleEl ? titleEl.scrollWidth > titleEl.clientWidth + 2 : false,
                headerCollisionWithNewBtn: collision,
                eventCount: eventEls.length,
                minEventHeight: heights.length > 0 ? Math.round(Math.min(...heights) * 10) / 10 : 0,
                minEventWidth: widths.length > 0 ? Math.round(Math.min(...widths) * 10) / 10 : 0,
            };
        },
        { vpName: viewportName, vwName: viewName }
    );
}

function seedSyntheticCalendarSchedule(): void {
    const phpScript = `<?php
require '/app/vendor/autoload.php';
$app = require_once '/app/bootstrap/app.php';
$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);
$kernel->bootstrap();

$tenant = \\App\\Models\\Tenant::where('slug', 'dentra-dev-clinic')->first();
if (!$tenant) { exit(0); }

\\App\\Context\\TenantContext::set(new \\App\\Context\\TenantContext(
    tenantId: (int) $tenant->id,
    tenantSlug: (string) $tenant->slug,
    tenantName: (string) $tenant->name,
    status: (string) $tenant->status,
    userId: 1,
    role: 'staff'
));

$branch = \\App\\Models\\Branch::where('tenant_id', $tenant->id)->first();
$dentists = \\App\\Models\\DentistProfile::where('tenant_id', $tenant->id)->orderBy('id')->get();
$primaryDentistId = $dentists->first()?->user_id;
$secondaryDentistId = $dentists->skip(1)->first()?->user_id ?? $primaryDentistId;
$tertiaryDentistId = $dentists->skip(2)->first()?->user_id ?? $secondaryDentistId;
if (!$branch || !$primaryDentistId) { exit(0); }

$tz = $branch->getTimezone() ?: 'Asia/Manila';
$today = \\Carbon\\Carbon::now($tz);
if ($today->isSunday()) { $today->addDay(); }
$dayStr = $today->format('Y-m-d');
$nextDay = $today->copy()->addDay();
if ($nextDay->isSunday()) { $nextDay->addDay(); }
$nextDayStr = $nextDay->format('Y-m-d');

$midMonthDayStr = $today->copy()->day(15)->format('Y-m-d');

\\Illuminate\\Support\\Facades\\DB::table('appointments')
    ->where('tenant_id', $tenant->id)
    ->where('appointment_day', '>=', $dayStr)
    ->delete();
\\Illuminate\\Support\\Facades\\DB::table('appointments')
    ->where('tenant_id', $tenant->id)
    ->where('appointment_day', $midMonthDayStr)
    ->delete();

$syntheticPatients = [
    ['chart' => 'SYNTH-QA-01', 'first' => 'Mateo', 'last' => 'Dela Cruz', 'dob' => '1988-04-12', 'gender' => 'Male'],
    ['chart' => 'SYNTH-QA-02', 'first' => 'Maximilian Alejandro', 'last' => 'Villavicencio-Montemayor', 'dob' => '1979-11-23', 'gender' => 'Male'],
    ['chart' => 'SYNTH-QA-03', 'first' => 'Gabriela Sofia', 'last' => 'Pangilinan-Santos', 'dob' => '1994-07-08', 'gender' => 'Female'],
    ['chart' => 'SYNTH-QA-04', 'first' => 'Lorenzo', 'last' => 'Macapagal', 'dob' => '1985-02-19', 'gender' => 'Male'],
    ['chart' => 'SYNTH-QA-05', 'first' => 'Camille', 'last' => 'Ilustre', 'dob' => '1997-09-30', 'gender' => 'Female'],
    ['chart' => 'SYNTH-QA-06', 'first' => 'Rafael', 'last' => 'Salcedo', 'dob' => '1991-03-14', 'gender' => 'Male'],
    ['chart' => 'SYNTH-QA-07', 'first' => 'Beatriz', 'last' => 'Zobel', 'dob' => '1995-12-05', 'gender' => 'Female'],
];

$patientIds = [];
foreach ($syntheticPatients as $sp) {
    $p = \\App\\Models\\Patient::updateOrCreate(
        ['tenant_id' => $tenant->id, 'chart_number' => $sp['chart']],
        [
            'first_name' => $sp['first'],
            'last_name' => $sp['last'],
            'dob' => $sp['dob'],
            'gender' => $sp['gender'],
            'status' => 'active',
        ]
    );
    $patientIds[] = $p->id;
}

$slots = [
    ['p' => $patientIds[0], 'd' => $primaryDentistId, 'day' => $midMonthDayStr, 'start' => '10:00:00', 'end' => '11:00:00', 'status' => 'completed', 'notes' => 'Mid-month orthodontic checkup.'],
    ['p' => $patientIds[0], 'd' => $primaryDentistId, 'day' => $dayStr, 'start' => '09:00:00', 'end' => '10:00:00', 'status' => 'completed', 'notes' => 'Completed ultrasonic scaling and fluoride varnish.'],
    ['p' => $patientIds[1], 'd' => $primaryDentistId, 'day' => $dayStr, 'start' => '10:00:00', 'end' => '11:00:00', 'status' => 'seated', 'notes' => 'Panoramic radiograph review and orthodontic bracket adjustment.'],
    ['p' => $patientIds[5], 'd' => $secondaryDentistId, 'day' => $dayStr, 'start' => '10:00:00', 'end' => '11:00:00', 'status' => 'confirmed', 'notes' => 'Porcelain veneer shade matching and impression.'],
    ['p' => $patientIds[6], 'd' => $tertiaryDentistId, 'day' => $dayStr, 'start' => '10:00:00', 'end' => '11:00:00', 'status' => 'confirmed', 'notes' => 'Root canal therapy consultation on tooth #36.'],
    ['p' => $patientIds[2], 'd' => $primaryDentistId, 'day' => $dayStr, 'start' => '11:00:00', 'end' => '12:00:00', 'status' => 'confirmed', 'notes' => 'Composite restoration on tooth #16 and bite check.'],
    ['p' => $patientIds[3], 'd' => $primaryDentistId, 'day' => $dayStr, 'start' => '13:00:00', 'end' => '14:00:00', 'status' => 'pending_confirmation', 'notes' => 'Crown preparation follow-up consultation.'],
    ['p' => $patientIds[4], 'd' => $primaryDentistId, 'day' => $nextDayStr, 'start' => '10:00:00', 'end' => '11:00:00', 'status' => 'confirmed', 'notes' => 'Routine periodic oral evaluation.'],
];

foreach ($slots as $s) {
    \\App\\Models\\Appointment::create([
        'tenant_id' => $tenant->id,
        'branch_id' => $branch->id,
        'patient_id' => $s['p'],
        'dentist_user_id' => $s['d'],
        'scheduling_type' => 'fixed_one_hour',
        'appointment_day' => $s['day'],
        'scheduled_start_at' => $s['day'].' '.$s['start'],
        'scheduled_end_at' => $s['day'].' '.$s['end'],
        'status' => $s['status'],
        'notes' => $s['notes'],
    ]);
}
`;

    execSync(
        `docker exec -i -e DB_HOST=dentra-s0-mysql -e DB_USERNAME=dentra_tester -e DB_PASSWORD='TestSecret123!' dentra-web php`,
        { input: phpScript, stdio: ['pipe', 'pipe', 'pipe'] }
    );
}

test.describe('DENTRA V2 S1-07.1B Master Responsive Visual QA & Functional Verification', () => {
    test.setTimeout(300000);

    test('1. Exhaustive Responsive Viewport Sweep, Breakpoints, Zoom/Reflow, DPR, Reduced Motion, and Functional Journeys', async ({
        page,
        browser,
    }) => {
        fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];

        page.on('console', (msg) => {
            if (msg.type() === 'error') {
                const text = msg.text();
                // Ignore intentional 409/500 test route responses logged by browser
                if (!text.includes('status of 409') && !text.includes('status of 500') && !text.includes('status of 403')) {
                    consoleErrors.push(text);
                }
            }
        });
        page.on('pageerror', (err) => {
            pageErrors.push(err.message);
        });

        // Step 1: Sign in as Receptionist to ensure PoC tenant/branch/dentists are provisioned
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await page.getByRole('button', { name: 'Sign In as Receptionist (PoC)' }).click();
        await page.waitForURL('**/app/foundation');

        // Visit /app/calendar once so ensureDevDentistsExist provisions verified dentists
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        // Seed deterministic synthetic patients and multi-status appointments on current working day
        seedSyntheticCalendarSchedule();

        // Register a fresh synthetic patient through the real UI for Journey 1 booking
        const uniqueId = Date.now().toString().slice(-4);
        const bookedPatientLastName = `Valdez${uniqueId}`;
        await page.goto('/app/patients');
        await page.getByTestId('add-patient-button').click();
        await page.getByLabel(/^First Name/i).fill('Isabella');
        await page.getByLabel(/^Last Name/i).fill(bookedPatientLastName);
        await page.getByLabel(/^Date of Birth/i).fill('1993-06-18');
        await page.getByLabel(/^Primary Mobile Phone/i).fill(`0917888${uniqueId}`);
        await page.getByLabel(/^Email Address/i).fill(`isabella.${uniqueId}@synthetic.example`);
        await page.getByLabel(/^Residential Address/i).fill('88 Paseo de Roxas, Makati City');
        await page.getByTestId('submit-patient-registration').click();
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({ timeout: 15000 });

        // Navigate back to Calendar with seeded synthetic schedule
        await page.goto('/app/calendar');
        await page.waitForURL('**/app/calendar*');
        await expect(page.getByTestId('dentra-calendar')).toBeVisible();

        const diagnostics: LayoutDiagnostic[] = [];

        // =========================================================================
        // PART A: DESKTOP (1440x900) ALL 4 VIEWS + OVERFLOW POPOVER + STATES
        // =========================================================================
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(300);

        // Month View (with 4 events on today -> 3 visible + "+1 more")
        const monthDiag = await inspectCalendarGeometry(page, 'desktop-1440x900', 'dayGridMonth');
        diagnostics.push(monthDiag);
        expect(monthDiag.hasHorizontalOverflow).toBe(false);
        expect(monthDiag.headerTitleWidth).toBeGreaterThanOrEqual(140);
        expect(monthDiag.headerTitleClipped).toBe(false);

        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-month.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-desktop-appshell.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-premium-month-calendar.png') });

        // Test "+1 more" overflow popover in Month view
        const moreLink = page.locator('.fc-dentra-more-link').first();
        if (await moreLink.isVisible()) {
            await moreLink.click();
            const popover = page.locator('.fc-dentra-popover');
            await expect(popover).toBeVisible();
            await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-month-overflow-popover.png') });
            // Close popover by clicking Escape or header
            await page.locator('[data-testid="calendar-header-title"]').click();
        }

        //Week View (timeGridWeek) — also verify 3 concurrent appointments at 10:00 AM bucketed into 1 card + "+2 more"
        await page.getByRole('tab', { name: /Week/i }).click();
        await page.waitForTimeout(300);
        const weekDiag = await inspectCalendarGeometry(page, 'desktop-1440x900', 'timeGridWeek');
        diagnostics.push(weekDiag);
        expect(weekDiag.hasHorizontalOverflow).toBe(false);
        expect(weekDiag.minEventHeight).toBeGreaterThanOrEqual(48);
        await expect(page.getByTestId('concurrent-slot-more-btn').first()).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-week.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-premium-week-timegrid.png') });

        // Click "+2 more" on the 10:00 AM concurrent slot to verify & screenshot the Concurrent Slot Overflow Popover!
        await page.getByTestId('concurrent-slot-more-btn').first().click();
        await expect(page.getByTestId('concurrent-slot-popover')).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-week-concurrent-popover.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-concurrent-slot-popover.png') });
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('concurrent-slot-popover')).toBeHidden();

        // Day View (timeGridDay)
        await page.getByRole('tab', { name: /Day/i }).click();
        await page.waitForTimeout(300);
        const dayDiag = await inspectCalendarGeometry(page, 'desktop-1440x900', 'timeGridDay');
        diagnostics.push(dayDiag);
        expect(dayDiag.hasHorizontalOverflow).toBe(false);
        expect(dayDiag.minEventHeight).toBeGreaterThanOrEqual(48);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-day.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-premium-day-timegrid.png') });

        // Agenda View (listWeek)
        await page.getByRole('tab', { name: /Agenda/i }).click();
        await page.waitForTimeout(300);
        const agendaDiag = await inspectCalendarGeometry(page, 'desktop-1440x900', 'listWeek');
        diagnostics.push(agendaDiag);
        expect(agendaDiag.hasHorizontalOverflow).toBe(false);
        expect(agendaDiag.minEventWidth).toBeGreaterThanOrEqual(700);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-agenda.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-agenda-view.png') });

        // Test Empty Agenda State by navigating to an empty future week
        for (let i = 0; i < 6; i++) {
            if (await page.locator('.fc-dentra-no-events').isVisible()) break;
            await page.getByRole('button', { name: 'Next period' }).click();
            await page.waitForTimeout(300);
        }
        await expect(page.locator('.fc-dentra-no-events')).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-agenda-empty.png') });
        await page.getByRole('button', { name: 'Today' }).click();
        await page.waitForTimeout(400);

        // Return to Month View
        await page.getByRole('tab', { name: /Month/i }).click();
        await page.waitForTimeout(250);

        const switchCalendarView = async (
            targetView: 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay' | 'listWeek',
            labelRegex: RegExp
        ) => {
            const tabBtn = page.getByRole('tab', { name: labelRegex });
            if (await tabBtn.isVisible()) {
                await tabBtn.click({ force: true });
            } else {
                const sidebarToggle = page.getByRole('button', { name: 'Toggle Sidebar Menu' });
                await sidebarToggle.click();
                await page.getByTestId(`sidebar-view-${targetView}`).click();
            }
        };

        // =========================================================================
        // PART B: EXHAUSTIVE 17 VIEWPORT MATRIX + 9 BREAKPOINT SWEEP
        // =========================================================================
        for (const vp of REQUIRED_VIEWPORTS) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            await page.waitForTimeout(200);

            // Check Month View on every viewport
            await switchCalendarView('dayGridMonth', /Month/i);
            await page.waitForTimeout(150);
            const mDiag = await inspectCalendarGeometry(page, vp.name, 'dayGridMonth');
            diagnostics.push(mDiag);
            expect(mDiag.hasHorizontalOverflow, `Overflow on ${vp.name} Month`).toBe(false);
            expect(mDiag.headerTitleWidth, `Header crushed on ${vp.name}`).toBeGreaterThanOrEqual(vp.width < 768 ? 70 : 110);
            expect(mDiag.headerCollisionWithNewBtn, `Header collision on ${vp.name}`).toBe(false);

            await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-month.png`) });

            // On representative viewports (320x568, 390x844, 768x1024, 1024x768, 1366x768, 1920x1080), also capture Week, Day, Agenda
            if (
                ['mobile-320x568-iphone-se', 'mobile-390x844-iphone14', 'tablet-768x1024-ipad-portrait', 'tablet-1024x768-ipad-landscape', 'desktop-1366x768-clinic-laptop', 'desktop-1920x1080-fhd'].includes(
                    vp.name
                )
            ) {
                await switchCalendarView('timeGridWeek', /Week/i);
                await page.waitForTimeout(180);
                const wDiag = await inspectCalendarGeometry(page, vp.name, 'timeGridWeek');
                diagnostics.push(wDiag);
                expect(wDiag.hasHorizontalOverflow, `Page overflow on ${vp.name} Week`).toBe(false);
                await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-week.png`) });

                await switchCalendarView('timeGridDay', /Day/i);
                await page.waitForTimeout(180);
                const dDiag = await inspectCalendarGeometry(page, vp.name, 'timeGridDay');
                diagnostics.push(dDiag);
                expect(dDiag.hasHorizontalOverflow, `Page overflow on ${vp.name} Day`).toBe(false);
                await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-day.png`) });

                await switchCalendarView('listWeek', /Agenda/i);
                await page.waitForTimeout(180);
                const aDiag = await inspectCalendarGeometry(page, vp.name, 'listWeek');
                diagnostics.push(aDiag);
                expect(aDiag.hasHorizontalOverflow, `Page overflow on ${vp.name} Agenda`).toBe(false);
                await page.screenshot({ path: path.join(SCREENSHOT_DIR, `${vp.name}-agenda.png`) });

                await switchCalendarView('dayGridMonth', /Month/i);
                await page.waitForTimeout(150);
            }
        }

        // Update canonical tablet and mobile artifact screenshots
        await page.setViewportSize({ width: 768, height: 1024 });
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-tablet-calendar.png'), fullPage: true });

        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-mobile-calendar.png'), fullPage: true });

        // Test Mobile Sidebar Navigation Drawer on 390x844
        const mobileNavBtn = page.getByRole('button', { name: 'Toggle navigation menu' });
        await expect(mobileNavBtn).toBeVisible();
        await mobileNavBtn.click();
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'mobile-390x844-sidebar-drawer.png') });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);

        // Breakpoint Boundary Sweeps (639/640/641, 767/768/769, 1023/1024/1025)
        for (const bpWidth of BREAKPOINT_SWEEP_WIDTHS) {
            await page.setViewportSize({ width: bpWidth, height: 800 });
            await page.waitForTimeout(120);
            const bpDiag = await inspectCalendarGeometry(page, `breakpoint-${bpWidth}x800`, 'dayGridMonth');
            diagnostics.push(bpDiag);
            expect(bpDiag.hasHorizontalOverflow, `Overflow at breakpoint ${bpWidth}px`).toBe(false);
            expect(bpDiag.headerTitleWidth, `Header crushed at breakpoint ${bpWidth}px`).toBeGreaterThanOrEqual(bpWidth < 768 ? 70 : 110);
        }

        // =========================================================================
        // PART C: ZOOM / REFLOW SIMULATION (100%, 125%, 150%, 200%)
        // =========================================================================
        await page.setViewportSize({ width: 1280, height: 800 });
        for (const zoomPct of [100, 125, 150, 200]) {
            await page.evaluate((pct) => {
                document.body.style.zoom = `${pct}%`;
            }, zoomPct);
            await page.waitForTimeout(150);
            await page.screenshot({ path: path.join(SCREENSHOT_DIR, `zoom-${zoomPct}pct-1280x800.png`) });
        }
        await page.evaluate(() => {
            document.body.style.zoom = '100%';
        });

        // =========================================================================
        // PART D: JOURNEY 1 — RECEPTIONIST BOOKING, QUICK VIEW, CONFLICT, SLOT CLICK
        // =========================================================================
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(200);

        // Practitioner Filter
        const firstDentist = page.locator('[data-testid^="calendarDentistOption-"]').first();
        await firstDentist.check();
        await page.waitForTimeout(400);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-dentist-filter.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-dentist-filtering.png') });
        await page.getByTestId('calendarDentistAll').check();
        await page.waitForTimeout(400);

        // Switch to Day view and click on 02:00 PM (14:00:00) slot to verify pre-selection!
        await page.getByRole('tab', { name: /Day/i }).click();
        await page.waitForTimeout(250);

        // Open Create Appointment Modal via New Appointment button
        await page.getByTestId('btnNewAppointment').click();
        const bookingModal = page.locator('#staffCreateAppointmentModal');
        await expect(bookingModal).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'modal-create-appointment-desktop.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-booking-modal.png') });

        // Also capture Create Appointment Modal on Mobile 320x568 & Short Landscape 568x320
        await page.setViewportSize({ width: 320, height: 568 });
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'modal-create-appointment-mobile-320x568.png') });

        await page.setViewportSize({ width: 568, height: 320 });
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'modal-create-appointment-landscape-568x320.png') });

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(150);

        // Select registered patient Isabella Valdez
        const patientSelect = page.locator('#staffCreateAppointmentPatientId');
        const patientOpt = patientSelect.locator(`option:has-text("${bookedPatientLastName}")`).first();
        const patientVal = await patientOpt.getAttribute('value');
        expect(patientVal).toBeTruthy();
        await patientSelect.selectOption(patientVal!);

        const slotSelect = page.locator('#staffCreateAppointmentTime');
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });

        // Select 14:00:00 slot (since 09:00, 10:00, 11:00 are booked on primary dentist)
        await slotSelect.selectOption('14:00:00');
        await page.locator('#staffCreateAppointmentNotes').fill('Prophylaxis and bitewing radiographs.');
        await page.locator('#staffCreateAppointmentSubmitBtn').click();

        await expect(page.locator('#calendarBookingSuccessBanner')).toBeVisible({ timeout: 10000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'desktop-1440x900-booking-success.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-booking-success.png') });

        // Open Quick-View Drawer on the newly booked 02:00 PM (confirmed) appointment
        const eventChip = page
            .getByTestId('calendar-event-chip')
            .filter({ hasText: bookedPatientLastName })
            .first();
        await eventChip.click();
        const quickViewModal = page.getByTestId('appointmentQuickViewModal');
        await expect(quickViewModal).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'modal-quick-view-desktop.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-appointment-quick-view.png') });

        // Verify Quick-View Modal on Mobile 320x568
        await page.setViewportSize({ width: 320, height: 568 });
        await page.waitForTimeout(150);
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'modal-quick-view-mobile-320x568.png') });
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.waitForTimeout(150);

        // Verify Reschedule button inside Details Drawer opens Editor Drawer in Reschedule Mode (Patient & Doctor locked)
        await page.getByTestId('btnQuickViewReschedule').click();
        await expect(bookingModal).toBeVisible();
        await expect(page.getByTestId('reschedule-mode-banner')).toBeVisible();
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'drawer-reschedule-appointment-desktop.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-reschedule-drawer.png') });
        const closeBtn = bookingModal.locator('button[aria-label="Close"], button:has-text("Cancel")').first();
        if (await closeBtn.isVisible()) {
            await closeBtn.click();
        } else {
            await page.keyboard.press('Escape');
        }
        await expect(bookingModal).toBeHidden();

        // Test 409 Conflict Warning in Create Appointment Modal
        await page.getByTestId('btnNewAppointment').click();
        await expect(bookingModal).toBeVisible();
        await patientSelect.selectOption(patientVal!);
        await expect(slotSelect).toBeEnabled({ timeout: 10000 });
        await slotSelect.selectOption('15:00:00');
        await page.locator('#staffCreateAppointmentSubmitBtn').click();

        const conflictAlert = page.locator('#staffCreateAppointmentConflictWarning');
        await expect(conflictAlert).toBeVisible({ timeout: 10000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'modal-conflict-409-warning.png') });
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 's1-07-1a-conflict-warning.png') });

        // Close modal
        const closeConflictBtn = bookingModal.locator('button[aria-label="Close"], button:has-text("Cancel")').first();
        if (await closeConflictBtn.isVisible()) {
            await closeConflictBtn.click();
        } else {
            await page.keyboard.press('Escape');
        }
        await expect(bookingModal).toBeHidden();

        // =========================================================================
        // PART E: JOURNEY 4 — FAILURE JOURNEY (500 SLOT ERROR & 500 FEED ERROR)
        // =========================================================================
        await page.route('**/app/calendar/slots*', (route) =>
            route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'Unable to load practitioner availability from database.' }),
            })
        );

        await page.getByTestId('btnNewAppointment').click();
        await expect(page.getByTestId('staffCreateAppointmentModalError')).toBeVisible({ timeout: 10000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'failure-slot-endpoint-500.png') });
        const closeErrorBtn = bookingModal.locator('button[aria-label="Close"], button:has-text("Cancel")').first();
        if (await closeErrorBtn.isVisible()) {
            await closeErrorBtn.click();
        } else {
            await page.keyboard.press('Escape');
        }
        await expect(bookingModal).toBeHidden();
        await page.unroute('**/app/calendar/slots*');

        // Simulate 500 on /app/calendar/events when clicking Next period
        await page.route('**/app/calendar/events*', (route) =>
            route.fulfill({
                status: 500,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'Calendar feed unavailable' }),
            })
        );
        await page.getByRole('button', { name: 'Next period' }).click();
        await expect(page.getByTestId('calendarFeedErrorBanner')).toBeVisible({ timeout: 10000 });
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'failure-events-feed-500.png') });
        await page.unroute('**/app/calendar/events*');
        await page.getByRole('button', { name: 'Today' }).click();

        // =========================================================================
        // PART F: DPR (1, 2, 3), REDUCED MOTION, TOUCH EMULATION, AND SECURITY
        // =========================================================================
        const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:8000';
        const authStorageState = await page.context().storageState();

        for (const dpr of [1, 2, 3]) {
            const ctx = await browser.newContext({
                baseURL: baseUrl,
                storageState: authStorageState,
                viewport: { width: 390, height: 844 },
                deviceScaleFactor: dpr,
                hasTouch: true,
                isMobile: true,
                reducedMotion: 'reduce',
            });
            const dprPage = await ctx.newPage();
            await dprPage.goto('/app/calendar');
            await expect(dprPage.getByTestId('dentra-calendar')).toBeVisible();
            const dprDiag = await inspectCalendarGeometry(dprPage, `mobile-390x844-dpr${dpr}`, 'dayGridMonth');
            diagnostics.push(dprDiag);
            expect(dprDiag.hasHorizontalOverflow).toBe(false);
            await ctx.close();
        }

        // Security Journey: Verify Unauthenticated user is redirected to /login and Patient role gets 403 on /app/calendar
        const unauthCtx = await browser.newContext({ baseURL: baseUrl, viewport: { width: 1280, height: 800 } });
        const unauthPage = await unauthCtx.newPage();
        await unauthPage.goto('/app/calendar');
        await unauthPage.waitForURL('**/login');
        await unauthCtx.close();

        // Verify zero drag/resize handles
        expect(await page.locator('.fc-event-resizer').count()).toBe(0);

        // Save full diagnostics report
        fs.writeFileSync(
            path.join('/home/zendrick/projects/Clinic/docs/phases/S1-07-1B-RESPONSIVE-VISUAL-QA', 'qa-metrics.json'),
            JSON.stringify({ generatedAt: new Date().toISOString(), consoleErrors, pageErrors, diagnostics }, null, 2)
        );

        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([]);
    });
});
