import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/6c66bc7f-b20f-4f9d-b73c-9fab98a5ed88';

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

function setupIsolatedQaFixtures() {
    const raw = runPhpInContainer(`
$crypto = app(App\\Domains\\Patient\\Services\\PatientCryptoService::class);
$devTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-dev-clinic'],
    ['name' => 'Dentra Manila Dental Center (Dev)', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']
);
$devBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'slug' => 'mnl-main'],
    ['name' => 'Makati Flagship Branch', 'status' => 'active', 'timezone' => 'Asia/Manila']
);
App\\Models\\TenantSubscription::updateOrCreate(
    ['tenant_id' => $devTenant->id],
    [
        'plan_code' => 'dentra_pro',
        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::ACTIVE,
        'effective_from' => now()->subDays(15),
        'expires_at' => now()->addDays(25),
        'entitlements' => ['appointments' => true, 'patients' => true, 'emr' => true, 'billing' => true, 'clinic_billing' => true, 'packages' => true, 'queue' => true],
        'subscription_version' => 1,
    ]
);

$expiredTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-expired-readonly'],
    ['name' => 'Clinic B Local Read-Only QA', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']
);
$expiredBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $expiredTenant->id, 'slug' => 'cebu-readonly'],
    ['name' => 'Cebu Historical Branch', 'status' => 'active', 'timezone' => 'Asia/Manila']
);
App\\Models\\TenantSubscription::updateOrCreate(
    ['tenant_id' => $expiredTenant->id],
    [
        'plan_code' => 'dentra_pro',
        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::EXPIRED,
        'effective_from' => now()->subDays(45),
        'expires_at' => now()->subDays(5),
        'grace_period_ends_at' => now()->subDays(1),
        'entitlements' => ['standard_operations' => false, 'patient_management' => true, 'appointments' => false, 'billing' => true, 'clinic_billing' => true],
        'subscription_version' => 2,
    ]
);

$starterTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-starter-local'],
    ['name' => 'Clinic C Starter Local QA', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']
);
$starterBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $starterTenant->id, 'slug' => 'davao-starter'],
    ['name' => 'Davao Starter Clinic', 'status' => 'active', 'timezone' => 'Asia/Manila']
);
App\\Models\\TenantSubscription::updateOrCreate(
    ['tenant_id' => $starterTenant->id],
    [
        'plan_code' => 'clinic-starter',
        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::ACTIVE,
        'effective_from' => now()->subDays(10),
        'expires_at' => now()->addDays(25),
        'entitlements' => ['appointments' => true, 'patients' => true],
        'subscription_version' => 1,
    ]
);

// Ensure org_owner, staff, doctor exist and hold memberships on dev, expired, starter clinics
$ensuredUsers = [];
foreach ([
    ['email' => 'dev.org_owner@dentra.local', 'first' => 'Dr. Victoria', 'last' => 'Dominguez', 'role' => 'org_owner'],
    ['email' => 'dev.staff@dentra.local', 'first' => 'Dev', 'last' => 'Staff', 'role' => 'staff'],
    ['email' => 'dev.doctor@dentra.local', 'first' => 'Dr. Mateo', 'last' => 'Cruz', 'role' => 'doctor'],
    ['email' => 'dev.doctor.santos@dentra.local', 'first' => 'Dr. Elena', 'last' => 'Santos', 'role' => 'doctor'],
] as $spec) {
    $u = App\\Models\\User::findByEmail($spec['email']);
    if (! $u) {
        $u = new App\\Models\\User([
            'first_name' => $spec['first'],
            'last_name' => $spec['last'],
            'role' => $spec['role'] === 'org_owner' ? 'admin' : $spec['role'],
            'status' => 'active',
            'password' => 'dev-only-non-production-session',
        ]);
        $u->setEmailAddress($spec['email']);
        $u->save();
    } else {
        $u->first_name = $spec['first'];
        $u->last_name = $spec['last'];
        $u->status = 'active';
        $u->save();
    }
    $ensuredUsers[$spec['email']] = $u;

    foreach ([[$devTenant, $devBranch], [$expiredTenant, $expiredBranch], [$starterTenant, $starterBranch]] as [$t, $b]) {
        App\\Models\\TenantMembership::updateOrCreate(
            ['tenant_id' => $t->id, 'user_id' => $u->id],
            ['role' => $spec['role'], 'status' => 'active', 'joined_at' => now()]
        );
        App\\Models\\BranchMembership::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $t->id, 'branch_id' => $b->id, 'user_id' => $u->id],
            ['role' => $spec['role'] === 'org_owner' ? 'branch_admin' : $spec['role'], 'status' => 'active']
        );
    }
}

$owner = $ensuredUsers['dev.org_owner@dentra.local'];
foreach (['dev.doctor@dentra.local', 'dev.doctor.santos@dentra.local'] as $docEmail) {
    $doc = $ensuredUsers[$docEmail];
    $prof = App\\Models\\DentistProfile::withoutGlobalScopes()->firstOrCreate(
        ['tenant_id' => $devTenant->id, 'user_id' => $doc->id],
        ['specialization' => 'General Dentistry', 'license_number' => 'PRC-WS1012-' . $doc->id, 'queue_status' => 'available']
    );
    if (! $prof->isVerified()) {
        $prof->verify($owner);
    }
}

// Create/reset isolated unverified synthetic QA doctor with "Dr." in first_name for Admin Verification + Honorific test
$unverifiedEmail = 'qa.unverified.ws1012@synthetic.local';
$unverifiedDoc = App\\Models\\User::findByEmail($unverifiedEmail);
if (! $unverifiedDoc) {
    $unverifiedDoc = new App\\Models\\User([
        'first_name' => 'Dr. Sofia',
        'last_name' => 'VargasWS1012',
        'role' => 'doctor',
        'status' => 'active',
        'password' => 'dev-only-non-production-session',
    ]);
    $unverifiedDoc->setEmailAddress($unverifiedEmail);
    $unverifiedDoc->save();
} else {
    $unverifiedDoc->first_name = 'Dr. Sofia';
    $unverifiedDoc->last_name = 'VargasWS1012';
    $unverifiedDoc->save();
}
App\\Models\\TenantMembership::updateOrCreate(
    ['tenant_id' => $devTenant->id, 'user_id' => $unverifiedDoc->id],
    ['role' => 'doctor', 'staff_category' => 'dentist', 'status' => 'active', 'joined_at' => now()]
);
App\\Models\\BranchMembership::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'branch_id' => $devBranch->id, 'user_id' => $unverifiedDoc->id],
    ['role' => 'doctor', 'status' => 'active']
);
// Recreate unverified DentistProfile cleanly via Authorized context if needed
App\\Models\\DentistProfile::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('user_id', $unverifiedDoc->id)
    ->delete();
App\\Models\\DentistProfile::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'user_id' => $unverifiedDoc->id,
    'specialization' => 'Orthodontics',
    'license_number' => 'PRC-UNVER-WS1012',
    'queue_status' => 'available',
]);

// Clear active queue backlog for dev.doctor@dentra.local today in devTenant so Call Next picks our test patient
App\\Models\\QueueTicket::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->whereDate('queue_date', now('Asia/Manila')->toDateString())
    ->where('dentist_user_id', $ensuredUsers['dev.doctor@dentra.local']->id)
    ->whereIn('status', ['current', 'waiting'])
    ->update(['status' => 'done', 'completed_time' => now()]);

echo json_encode([
    'devTenantId' => $devTenant->id,
    'devBranchId' => $devBranch->id,
    'expiredTenantId' => $expiredTenant->id,
    'starterTenantId' => $starterTenant->id,
    'staffId' => $ensuredUsers['dev.staff@dentra.local']->id,
    'devDoctorId' => $ensuredUsers['dev.doctor@dentra.local']->id,
    'santosId' => $ensuredUsers['dev.doctor.santos@dentra.local']->id,
    'unverifiedDoctorId' => $unverifiedDoc->id,
    'ownerId' => $owner->id,
    'today' => now('Asia/Manila')->toDateString(),
]);
`);
    return JSON.parse(raw) as {
        devTenantId: number;
        devBranchId: number;
        expiredTenantId: number;
        starterTenantId: number;
        staffId: number;
        devDoctorId: number;
        santosId: number;
        unverifiedDoctorId: number;
        ownerId: number;
        today: string;
    };
}

test.describe('WS1-012 Phase 4 Complete Clinical Transactional Journeys (Local Integrated Candidate)', () => {
    test.setTimeout(180000);

    test('verifies full transactional persistence across Reception, Doctor, Billing, Clinic Admin, Entitlements, and Platform Zero-PHI', async ({ page, browser }) => {
        const fx = setupIsolatedQaFixtures();
        const serverErrors: string[] = [];
        page.on('response', (res) => {
            if (res.status() >= 500) {
                serverErrors.push(`${res.request().method()} ${res.url()} -> ${res.status()}`);
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });
        page.setDefaultTimeout(20000);

        const suffix = Date.now().toString().slice(-5);
        const lastName = `AaaWS1012Tx${suffix}`;

        // =====================================================================
        // JOURNEY 1 — RECEPTION: Patient Create -> Appointment -> Check-In -> Reassign/Handoff -> Kiosk Display
        // =====================================================================
        await page.goto('/login');
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation', { timeout: 15000 });

        await page.goto('/app/patients');
        await page.getByTestId('add-patient-button').click();
        await page.fill('#staffPatientFirstName', 'Lourdes');
        await page.fill('#staffPatientLastName', lastName);
        await page.fill('#staffPatientBirthday', '1991-04-12');
        await page.selectOption('#staffPatientGender', 'female');
        await page.fill('#staffPatientPhone', `09171${suffix}3`);
        await page.fill('#staffPatientEmail', `lourdes.ws1012.${suffix}@synthetic.local`);

        const [createPatientRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/patients') && r.request().method() === 'POST'),
            page.getByTestId('submit-patient-registration').click(),
        ]);
        expect([201, 302, 303]).toContain(createPatientRes.status());
        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({ timeout: 10000 });
        const chartNumber = (await page.getByTestId('registered-chart-number').innerText()).trim();

        // Reload & verify Patient DB + Audit Trail
        await page.reload();
        await page.getByRole('searchbox', { name: 'Search patient directory' }).fill(chartNumber);
        await page.getByRole('searchbox', { name: 'Search patient directory' }).press('Enter');
        await expect(page.getByRole('row', { name: new RegExp(lastName, 'i') })).toBeVisible({ timeout: 10000 });

        const patientCheck = JSON.parse(runPhpInContainer(`
$p = App\\Models\\Patient::withoutGlobalScopes()->where('chart_number', '${chartNumber}')->firstOrFail();
$audit = App\\Models\\SecurityAuditEvent::withoutGlobalScopes()->where('tenant_id', ${fx.devTenantId})->where('resource_id', $p->id)->latest('id')->count();
echo json_encode(['id' => $p->id, 'auditCount' => $audit]);
`)) as { id: number; auditCount: number };
        expect(patientCheck.id).toBeGreaterThan(0);
        expect(patientCheck.auditCount).toBeGreaterThanOrEqual(1);

        // Create Open-Time Appointment in Calendar (initially assigned to Dr. Santos, so we test doctor handoff next)
        await page.goto(`/app/calendar?date=${fx.today}`);
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');

        await page.getByTestId('btnNewAppointment').click();
        await expect(page.getByTestId('appointment-editor-drawer')).toBeVisible();
        await page.locator('#staffCreateAppointmentPatientId').selectOption(String(patientCheck.id));
        await page.locator('#staffCreateAppointmentDoctorId').selectOption(String(fx.santosId));
        await page.locator('#staffCreateAppointmentDate').fill(fx.today);
        await page.getByTestId('schedulingTypeOpenTime').click();
        await page.getByTestId('appointment-purpose-input').fill('WS1012 Oral Prophylaxis & Filling');

        const confirmToggle = page.getByTestId('requires-confirmation-toggle');
        if (await confirmToggle.isChecked()) {
            await confirmToggle.uncheck();
        }

        const [createApptRes] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith('/app/appointments') && r.request().method() === 'POST'),
            page.getByTestId('btnSaveAppointment').click(),
        ]);
        expect(createApptRes.status()).toBe(201);
        const apptJson = (await createApptRes.json()) as { appointment: { id: number; dentist_name: string } };
        expect(apptJson.appointment.dentist_name).not.toContain('Dr. Dr.');

        await page.reload();
        await page.getByRole('textbox', { name: 'Search appointments' }).fill(lastName);
        await expect(page.locator(`[data-appointment-id="${apptJson.appointment.id}"]`).first()).toBeVisible({ timeout: 10000 });

        // Reception Staff Dashboard: Check-In + Doctor Reassign Handoff
        await page.goto('/app/staff/dashboard');
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');
        await page.getByTestId('staff-appointments-search').fill(lastName);

        const apptRow = page.locator('tr', { hasText: lastName }).first();
        await expect(apptRow).toBeVisible({ timeout: 10000 });

        const [checkInRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/queue/tickets') && r.request().method() === 'POST'),
            apptRow.getByRole('button', { name: 'Check In' }).click(),
        ]);
        expect(checkInRes.status()).toBe(201);
        const ticketResJson = (await checkInRes.json()) as { id?: number; ticket?: { id: number }; queue_code?: string };
        expect(ticketResJson.ticket?.id ?? ticketResJson.id ?? 0).toBeGreaterThan(0);

        // Dismiss modal if walk-in success appeared, reload, verify ticket Check-In -> Waiting in DB
        await page.reload();
        await page.getByTestId('staff-appointments-search').fill(lastName);
        const checkedInRow = page.locator('tr', { hasText: lastName }).first();
        await expect(checkedInRow.getByRole('button', { name: 'Reassign' })).toBeVisible({ timeout: 10000 });

        // Doctor Handoff: Reassign Waiting Ticket from Dr. Elena Santos to Dr. Mateo Cruz
        await checkedInRow.getByRole('button', { name: 'Reassign' }).click();
        await expect(page.getByText('Reassign Substitute Dentist')).toBeVisible();
        await page.locator('form select').last().selectOption(String(fx.devDoctorId));
        await page.locator('form textarea').last().fill('WS1012 reception handoff to Dr. Cruz');

        const [reassignRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/assign') && r.request().method() === 'PATCH'),
            page.getByRole('button', { name: 'Confirm Reassignment' }).click(),
        ]);
        expect(reassignRes.status()).toBe(200);
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');

        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-reception-queue.png'), fullPage: true });

        const queueCheck = JSON.parse(runPhpInContainer(`
$qt = App\\Models\\QueueTicket::withoutGlobalScopes()->where('appointment_id', ${apptJson.appointment.id})->latest('id')->firstOrFail();
$handoffLogs = App\\Models\\QueueAssignmentLog::withoutGlobalScopes()->where('queue_ticket_id', $qt->id)->count();
$auditAppt = App\\Models\\SecurityAuditEvent::withoutGlobalScopes()->where('tenant_id', ${fx.devTenantId})->where('resource_id', ${apptJson.appointment.id})->count();
echo json_encode(['ticketId' => $qt->id, 'status' => $qt->status, 'dentistUserId' => (int) $qt->dentist_user_id, 'handoffLogs' => $handoffLogs, 'auditAppt' => $auditAppt]);
`)) as { ticketId: number; status: string; dentistUserId: number; handoffLogs: number; auditAppt: number };
        expect(queueCheck.status).toBe('waiting');
        expect(queueCheck.dentistUserId).toBe(fx.devDoctorId);
        expect(queueCheck.handoffLogs).toBeGreaterThanOrEqual(1);

        // Public Display Kiosk Check (DEF-WS1-012-03 + Zero PHI + Zero Dr. Dr.)
        const kioskCtx = await browser.newContext();
        const kioskPage = await kioskCtx.newPage();
        await kioskPage.goto('http://127.0.0.1:8000/display/dentra-dev-clinic/mnl-main');
        await expect(kioskPage.getByText('NOW SERVING')).toBeVisible({ timeout: 10000 });
        await expect(kioskPage.locator('i.bi.bi-bell-slash')).toHaveCount(1);
        await expect(kioskPage.locator('i.bi.bi-arrows-fullscreen')).toHaveCount(1);
        const kioskText = await kioskPage.locator('body').innerText();
        expect(kioskText).not.toContain('Dr. Dr.');
        expect(kioskText).not.toContain(lastName);
        for (const forbiddenEmoji of ['🔔', '🔇', '⛶', '👨‍⚕️', '🩺', '🛋️']) {
            expect(kioskText).not.toContain(forbiddenEmoji);
        }
        await kioskPage.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-public-display-kiosk.png'), fullPage: true });
        await kioskCtx.close();

        // =====================================================================
        // JOURNEY 2 — DOCTOR: DCC Call Next -> SOAP + Odontogram + TDY Treatment + Visit Complete + Follow-Up
        // =====================================================================
        await page.goto('/login');
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');

        const [callNextRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/queue/call-next') && r.request().method() === 'POST'),
            page.getByTestId('btnDccCallNext').click(),
        ]);
        expect(callNextRes.status()).toBe(200);
        const callNextData = (await callNextRes.json()) as { visit_id: number };
        const visitId = callNextData.visit_id;
        expect(visitId).toBeGreaterThan(0);

        await page.goto(`/app/clinical/encounters/${visitId}`);
        await page.waitForURL(`**/app/clinical/encounters/${visitId}`);

        // Add treatment ledger row (₱3,000.00)
        await page.getByTestId('btnCwAddRow').click();
        await page.locator('input[placeholder="e.g. 11, 48"]').first().fill('26');
        await page.locator('input[placeholder*="Procedure description"]').first().fill('WS1012 Light-Cured Composite #26');
        await page.locator('input[type="number"][step="0.01"]').first().fill('3000');

        // Fill SOAP Subjective & Objective
        await page.locator('textarea[placeholder*="Patient reports pain"]').fill('WS1012 synthetic sensitivity #26');
        await page.locator('textarea[placeholder*="Deep occlusal caries"]').fill('Class I caries on tooth #26');

        const [saveNotesRes, saveLedgerRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/notes') && r.status() === 200),
            page.waitForResponse((r) => r.url().includes('/ledger') && r.status() === 200),
            page.getByTestId('btnCwSaveNotes').click(),
        ]);
        expect(saveNotesRes.status()).toBe(200);
        expect(saveLedgerRes.status()).toBe(200);

        // Odontogram update on tooth #26
        await page.getByTestId('dentition-btn-permanent').click();
        await page.getByTestId('tooth-item-26').click();
        await page.getByTestId('odontogram-mark-condition-btn').click();
        const [condRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/odontogram/conditions') && r.status() === 200),
            page.getByRole('button', { name: 'Save Condition' }).click(),
        ]);
        expect(condRes.status()).toBe(200);

        // Reload & verify SOAP + Treatment Ledger + Odontogram persisted in UI and MySQL
        await page.reload();
        await expect(page.getByTestId('cw-total-fees')).toContainText('3,000');
        await expect(page.locator('textarea[placeholder*="Patient reports pain"]')).toHaveValue(/WS1012 synthetic sensitivity/);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-doctor-workspace.png'), fullPage: true });

        // Complete Visit WITHOUT chair-side POS payment so Cashier Billing tests partial (₱1,200) -> full (₱1,800) payment
        await page.getByTestId('btnCwComplete').click();
        await expect(page.locator('#cwCompleteVisitModal')).toBeVisible({ timeout: 5000 });
        const checkoutPayToggle = page.locator('#cwCompleteVisitModal input[type="checkbox"]').first();
        if (await checkoutPayToggle.isChecked()) {
            await checkoutPayToggle.uncheck();
        }
        const [completeVisitRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/complete') && r.status() === 200),
            page.locator('#cwFinalizeCompleteVisitBtn').click(),
        ]);
        expect(completeVisitRes.status()).toBe(200);
        await expect(page.locator('#cwCompleteVisitModal')).toHaveCount(0, { timeout: 8000 });
        await expect(page.locator('#main-clinical-workspace')).toContainText('completed', { timeout: 8000 });

        // Create Clinical Follow-Up on Follow-Up Center
        await page.goto('/app/follow-ups');
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');
        await page.getByTestId('btn-open-create-followup').click();
        await page.getByTestId('select-followup-patient').selectOption(String(patientCheck.id));
        await page.getByTestId('input-followup-notes').fill('WS1012 1-week occlusion check #26');
        const [createFuRes] = await Promise.all([
            page.waitForResponse((r) => r.url().endsWith('/app/follow-ups') && r.request().method() === 'POST'),
            page.getByTestId('btn-submit-create-followup').click(),
        ]);
        expect(createFuRes.status()).toBe(201);
        await page.reload();
        await page.getByTestId('mode-clinical-recalls').click();
        await expect(page.locator('body')).toContainText('WS1012 1-week occlusion check #26');

        const doctorDbCheck = JSON.parse(runPhpInContainer(`
$inv = App\\Models\\Invoice::withoutGlobalScopes()->where('visit_id', ${visitId})->firstOrFail();
$notes = App\\Models\\ClinicalNote::withoutGlobalScopes()->where('visit_id', ${visitId})->count();
$ledger = App\\Models\\VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', ${visitId})->sum('fee');
$tooth = App\\Models\\PatientToothRecord::withoutGlobalScopes()->where('patient_id', ${patientCheck.id})->where('tooth_number', '26')->count();
$fu = App\\Models\\ClinicalFollowUp::withoutGlobalScopes()->where('patient_id', ${patientCheck.id})->count();
echo json_encode(['invoiceId' => $inv->id, 'total' => (float) $inv->total_amount, 'notes' => $notes, 'ledger' => (float) $ledger, 'tooth' => $tooth, 'followupCount' => $fu]);
`)) as { invoiceId: number; total: number; notes: number; ledger: number; tooth: number; followupCount: number };
        expect(doctorDbCheck.total).toBe(3000);
        expect(doctorDbCheck.notes).toBeGreaterThanOrEqual(1);
        expect(doctorDbCheck.ledger).toBe(3000);
        expect(doctorDbCheck.tooth).toBeGreaterThanOrEqual(1);
        expect(doctorDbCheck.followupCount).toBeGreaterThanOrEqual(1);

        // =====================================================================
        // JOURNEY 3 & 4 — BILLING (Partial -> Full Payment) + CLINIC ADMIN (Verify Doctor, Permissions, Audit)
        // =====================================================================
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/foundation', { timeout: 15000 });

        // Billing: Open finalized invoice ₱3,000.00 -> Partial ₱1,200.00 -> Full ₱1,800.00
        await page.goto(`/app/billing/invoices/${doctorDbCheck.invoiceId}`);
        await expect(page.getByTestId('invoice-total')).toContainText('3,000.00');
        await expect(page.getByTestId('invoice-balance-due')).toContainText('3,000.00');
        await expect(page.getByTestId('invoice-status-badge')).toContainText(/Unpaid/i);
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');

        // Partial payment ₱1,200.00
        await page.getByTestId('open-payment-modal-btn').click();
        await page.getByTestId('payment-amount-input').fill('1200');
        await page.getByTestId('payment-method-select').selectOption('cash');
        await page.getByTestId('payment-reference-input').fill(`WS1012-P1-${suffix}`);
        const [partialPayRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/payments') && r.request().method() === 'POST'),
            page.getByTestId('submit-payment-btn').click(),
        ]);
        expect([200, 201]).toContain(partialPayRes.status());

        await page.reload();
        await expect(page.getByTestId('invoice-total-paid')).toContainText('1,200.00');
        await expect(page.getByTestId('invoice-balance-due')).toContainText('1,800.00');
        await expect(page.getByTestId('invoice-status-badge')).toContainText(/Partially Paid/i);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-billing-partial.png'), fullPage: true });

        // Full remaining payment ₱1,800.00
        await page.getByTestId('open-payment-modal-btn').click();
        await page.getByTestId('payment-amount-input').fill('1800');
        await page.getByTestId('payment-method-select').selectOption('gcash');
        await page.getByTestId('payment-reference-input').fill(`WS1012-P2-${suffix}`);
        const [fullPayRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes('/payments') && r.request().method() === 'POST'),
            page.getByTestId('submit-payment-btn').click(),
        ]);
        expect([200, 201]).toContain(fullPayRes.status());

        await page.reload();
        await expect(page.getByTestId('invoice-total-paid')).toContainText('3,000.00');
        await expect(page.getByTestId('invoice-balance-due')).toContainText('0.00');
        await expect(page.getByTestId('invoice-status-badge')).toContainText(/^Paid$/i);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-billing-paid.png'), fullPage: true });

        const billingDbCheck = JSON.parse(runPhpInContainer(`
$inv = App\\Models\\Invoice::withoutGlobalScopes()->findOrFail(${doctorDbCheck.invoiceId});
$txCount = App\\Models\\PaymentTransaction::withoutGlobalScopes()->where('invoice_id', $inv->id)->count();
echo json_encode(['status' => $inv->payment_status, 'paid' => (float) $inv->amount_paid, 'due' => (float) $inv->balance_due, 'txCount' => $txCount]);
`)) as { status: string; paid: number; due: number; txCount: number };
        expect(billingDbCheck.status).toBe('paid');
        expect(billingDbCheck.paid).toBe(3000);
        expect(billingDbCheck.due).toBe(0);
        expect(billingDbCheck.txCount).toBe(2);

        // Clinic Administration: Verify Unverified Doctor -> Staff Role & Permissions -> Audit Logs (Consolidated Workforce UI)
        await page.goto('/app/admin');
        await page.locator('a[data-sidebar-id="admin-workforce"]').click();
        await expect(page.locator('body')).not.toContainText('Dr. Dr.');
        const workforceSearch = page.getByTestId('workforce-search-input');
        await workforceSearch.fill('qa.unverified.ws1012@synthetic.local');
        await page.locator('button[aria-label^="Actions for"]').first().click();

        const [verifyDocRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/dentists/${fx.unverifiedDoctorId}/verify`) && r.request().method() === 'POST'),
            page.getByRole('menuitem', { name: 'Verify Credentials' }).click(),
        ]);
        expect(verifyDocRes.status()).toBe(200);
        await page.reload();
        await page.getByTestId('workforce-search-input').fill('qa.unverified.ws1012@synthetic.local');
        await expect(page.locator('tbody')).toContainText(/verified/i);

        // Workforce Member Permission Drawer update via unified select-member-role
        await page.getByTestId('workforce-search-input').fill('dev.staff@dentra.local');
        await page.locator('button[aria-label^="Actions for"]').first().click();
        await page.getByRole('menuitem', { name: 'Edit Profile & Roles' }).click();
        await expect(page.getByTestId('member-detail-drawer')).toBeVisible();
        await page.getByTestId('select-member-role').selectOption('branch_admin');
        const [saveMemberRes] = await Promise.all([
            page.waitForResponse((r) => r.url().includes(`/app/foundation/members/${fx.staffId}`) && r.request().method() === 'PATCH'),
            page.getByTestId('btn-save-member-drawer').click(),
        ]);
        expect(saveMemberRes.status()).toBe(200);

        const adminDbCheck = JSON.parse(runPhpInContainer(`
$prof = App\\Models\\DentistProfile::withoutGlobalScopes()->where('tenant_id', ${fx.devTenantId})->where('user_id', ${fx.unverifiedDoctorId})->firstOrFail();
$tm = App\\Models\\TenantMembership::withoutGlobalScopes()->where('tenant_id', ${fx.devTenantId})->where('user_id', ${fx.staffId})->firstOrFail();
$verifyAudit = App\\Models\\SecurityAuditEvent::withoutGlobalScopes()->where('tenant_id', ${fx.devTenantId})->where('action', 'like', '%dentist%')->count();
$billingAudit = App\\Models\\SecurityAuditEvent::withoutGlobalScopes()->where('tenant_id', ${fx.devTenantId})->where('action', 'like', '%payment%')->count();
echo json_encode(['verified' => $prof->isVerified(), 'verifiedBy' => (int) $prof->verified_by_user_id, 'staffRole' => $tm->role, 'staffCat' => $tm->staff_category, 'verifyAudit' => $verifyAudit, 'billingAudit' => $billingAudit]);
`)) as { verified: boolean; verifiedBy: number; staffRole: string; staffCat: string; verifyAudit: number; billingAudit: number };
        expect(adminDbCheck.verified).toBe(true);
        expect(adminDbCheck.verifiedBy).toBe(fx.ownerId);
        expect(adminDbCheck.staffRole).toBe('branch_admin');
        expect(adminDbCheck.staffCat).toBe('clinic_manager');
        expect(adminDbCheck.verifyAudit).toBeGreaterThanOrEqual(1);
        expect(adminDbCheck.billingAudit).toBeGreaterThanOrEqual(1);

        // Management Reporting / Audit Trail UI
        await page.goto('/app/audit-logs');
        await expect(page.getByTestId('audit-logs-root')).toBeVisible();
        await page.getByTestId('audit-module-billing').click();
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-admin-workforce-audit.png'), fullPage: true });

        // =====================================================================
        // JOURNEY 5 — ENTITLEMENTS: Expired Clinic B Read-Only & Starter Clinic C Feature Gating
        // =====================================================================
        await page.getByTestId('user-menu-button').click();
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/context/switch-tenant') && r.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fx.expiredTenantId)),
        ]);

        await page.goto(`/app/calendar?date=${fx.today}`);
        await expect(page.getByTestId('calendarReadOnlyBanner')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnNewAppointment')).toHaveCount(0);

        const beforeExpired = JSON.parse(runPhpInContainer(`
echo json_encode([
    'patients' => App\\Models\\Patient::withoutGlobalScopes()->where('tenant_id', ${fx.expiredTenantId})->count(),
    'appts' => App\\Models\\Appointment::withoutGlobalScopes()->where('tenant_id', ${fx.expiredTenantId})->count(),
]);
`)) as { patients: number; appts: number };

        const expiredCsrf = await page.evaluate(() => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '');
        const expiredStatuses = await page.evaluate(async ({ token, docId, today }) => {
            const headers = { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-TOKEN': token, 'X-Requested-With': 'XMLHttpRequest' };
            const pRes = await fetch('/app/patients', {
                method: 'POST',
                headers,
                body: JSON.stringify({ first_name: 'Blocked', last_name: 'ExpiredWrite', dob: '1990-01-01', gender: 'male', phone: '09171112222' }),
            });
            const aRes = await fetch('/app/appointments', {
                method: 'POST',
                headers,
                body: JSON.stringify({ patient_id: 1, dentist_user_id: docId, appointment_day: today, scheduling_type: 'open_time' }),
            });
            return { patientWrite: pRes.status, apptWrite: aRes.status };
        }, { token: expiredCsrf, docId: fx.devDoctorId, today: fx.today });
        expect(expiredStatuses.patientWrite).toBe(403);
        expect(expiredStatuses.apptWrite).toBe(403);

        const afterExpired = JSON.parse(runPhpInContainer(`
echo json_encode([
    'patients' => App\\Models\\Patient::withoutGlobalScopes()->where('tenant_id', ${fx.expiredTenantId})->count(),
    'appts' => App\\Models\\Appointment::withoutGlobalScopes()->where('tenant_id', ${fx.expiredTenantId})->count(),
]);
`)) as { patients: number; appts: number };
        expect(afterExpired).toEqual(beforeExpired);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-expired-clinicb-readonly.png'), fullPage: true });

        // Starter Clinic C Feature Gating
        await page.getByTestId('user-menu-button').click();
        await Promise.all([
            page.waitForResponse((r) => r.url().includes('/app/context/switch-tenant') && r.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fx.starterTenantId)),
        ]);

        const starterPatientsRes = await page.goto('/app/patients');
        expect(starterPatientsRes?.status()).toBe(200);
        const starterCalRes = await page.goto(`/app/calendar?date=${fx.today}`);
        expect(starterCalRes?.status()).toBe(200);
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-starter-clinicc-gated.png'), fullPage: true });

        for (const gatedRoute of ['/app/dcc', '/app/billing', '/app/billing/packages']) {
            const r = await page.goto(gatedRoute);
            expect(r?.status()).toBe(403);
        }

        // =====================================================================
        // JOURNEY 6 — PLATFORM OPERATOR ZERO-PHI & SATELLITE PAIRING CONSOLE
        // =====================================================================
        const platformCtx = await browser.newContext();
        const platformPage = await platformCtx.newPage();
        platformPage.on('response', (res) => {
            if (res.status() >= 500) {
                serverErrors.push(`${res.request().method()} ${res.url()} -> ${res.status()}`);
            }
        });
        await platformPage.setViewportSize({ width: 1440, height: 900 });
        await platformPage.goto('http://127.0.0.1:8000/login');
        const loginCsrf = await platformPage.evaluate(
            () => document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
        );
        const devLoginStatus = await platformPage.evaluate(async (token) => {
            const res = await fetch('/dev/session-login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-CSRF-TOKEN': token,
                    'X-Requested-With': 'XMLHttpRequest',
                },
                body: JSON.stringify({
                    role: 'platform_operator',
                    redirect_to: '/app/platform/integrations/xoftware',
                }),
            });
            return res.status;
        }, loginCsrf);
        expect(devLoginStatus).toBeLessThan(400);

        const consoleRes = await platformPage.goto('http://127.0.0.1:8000/app/platform/integrations/xoftware');
        expect(consoleRes?.status()).toBe(200);
        await expect(platformPage.getByText('Platform Operator Boundary (Zero-PHI Protection)')).toBeVisible({ timeout: 10000 });
        await platformPage.getByRole('button', { name: 'Generate Pairing Request' }).click();
        await expect(platformPage.getByText('New Single-Use Pairing Request')).toBeVisible({ timeout: 10000 });
        await platformPage.getByRole('button', { name: 'Run Diagnostics' }).click();
        await expect(platformPage.getByText('Mutual Verification & Diagnostic Results')).toBeVisible({ timeout: 15000 });
        await platformPage.screenshot({ path: path.join(ARTIFACT_DIR, 'ws1-012-platform-operator-pairing.png'), fullPage: true });

        for (const clinicalRoute of ['/app/patients', '/app/dcc', '/app/billing']) {
            const blocked = await platformPage.goto(`http://127.0.0.1:8000${clinicalRoute}`);
            expect([403, 302]).toContain(blocked?.status() ?? 0);
        }
        await platformCtx.close();

        expect(serverErrors).toEqual([]);
    });
});
