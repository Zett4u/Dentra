import { test, expect, Page } from '@playwright/test';
import { execFileSync } from 'child_process';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

function runPhpInContainer(phpCode: string): string {
    try {
        return execFileSync(
            'docker',
            ['exec', '-i', 'dentra-web', 'php'],
            {
                input: `<?php\nrequire 'vendor/autoload.php';\n$app = require 'bootstrap/app.php';\n$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);\n$kernel->bootstrap();\n${phpCode}\n`,
                encoding: 'utf8',
                maxBuffer: 1024 * 1024,
            }
        ).trim();
    } catch (err: unknown) {
        const e = err as { stderr?: string; stdout?: string; message?: string };
        throw new Error(`runPhpInContainer failed: ${e.message ?? ''}\nSTDOUT: ${e.stdout ?? ''}\nSTDERR: ${e.stderr ?? ''}`);
    }
}

function getNextWeekdayDateString(): string {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    if (d.getDay() === 0) {
        d.setDate(d.getDate() + 1);
    }
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

async function getCsrfToken(page: Page): Promise<string> {
    return await page.evaluate(() => {
        const meta = document.querySelector('meta[name="csrf-token"]') as HTMLMetaElement | null;
        if (meta?.content) return meta.content;
        const m = document.cookie.match(/XSRF-TOKEN=([^;]+)/);
        return m && m[1] ? decodeURIComponent(m[1]) : '';
    });
}

function bootstrapLocalFixtures() {
    const php = `
// 1. Ensure Expired Read-Only Clinic fixture exists cleanly
$expiredTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-expired-readonly'],
    [
        'name' => 'Clinic B Local Read-Only QA',
        'status' => 'active',
        'timezone' => 'Asia/Manila',
        'currency' => 'PHP',
    ]
);

$expiredBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $expiredTenant->id, 'slug' => 'cebu-readonly'],
    [
        'name' => 'Cebu Historical Branch',
        'status' => 'active',
        'timezone' => 'Asia/Manila',
        'operating_hours' => 'Mon-Sat 09:00-18:00',
    ]
);

App\\Models\\TenantSubscription::updateOrCreate(
    ['tenant_id' => $expiredTenant->id],
    [
        'plan_code' => 'dentra_pro',
        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::EXPIRED,
        'effective_from' => now()->subDays(45),
        'expires_at' => now()->subDays(5),
        'grace_period_ends_at' => now()->subDays(1),
        'entitlements' => [
            'standard_operations' => false,
            'patient_management' => true,
            'appointments' => false,
            'billing' => false,
            'data_export' => true,
        ],
        'subscription_version' => 1,
    ]
);

// 2. Ensure dev.staff & dev.doctor users exist and are attached to both clinics
$crypto = app(App\\Domains\\Patient\\Services\\PatientCryptoService::class);
$devTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-dev-clinic'],
    ['name' => 'Dentra Manila Dental Center (Dev)', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']
);
$devBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'slug' => 'mnl-main'],
    ['name' => 'Makati Flagship Branch', 'status' => 'active', 'timezone' => 'Asia/Manila']
);

$adminVerifier = App\\Models\\User::findByEmail('dev.org_owner@dentra.local');
if (! $adminVerifier) {
    $adminVerifier = new App\\Models\\User([
        'first_name' => 'Dr. Victoria',
        'last_name' => 'Dominguez',
        'role' => 'admin',
        'status' => 'active',
        'password' => 'dev-only-non-production-session',
    ]);
    $adminVerifier->setEmailAddress('dev.org_owner@dentra.local');
    $adminVerifier->save();
    App\\Models\\TenantMembership::updateOrCreate(
        ['tenant_id' => $devTenant->id, 'user_id' => $adminVerifier->id],
        ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
    );
}

App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
    tenantId: (int) $devTenant->id,
    tenantSlug: (string) $devTenant->slug,
    tenantName: (string) $devTenant->name,
    status: (string) $devTenant->status,
    userId: (int) $adminVerifier->id,
    role: 'org_owner',
    timezone: 'Asia/Manila',
    currency: 'PHP',
    tenant: $devTenant
));

foreach (['staff', 'doctor'] as $role) {
    $email = "dev.{$role}@dentra.local";
    $user = App\\Models\\User::findByEmail($email);
    if (! $user) {
        $user = new App\\Models\\User([
            'first_name' => 'Dev',
            'last_name' => ucfirst($role),
            'role' => $role,
            'status' => 'active',
            'password' => 'dev-only-non-production-session',
        ]);
        $user->setEmailAddress($email);
        $user->save();
    }

    foreach ([[$devTenant, $devBranch], [$expiredTenant, $expiredBranch]] as [$t, $b]) {
        App\\Models\\TenantMembership::updateOrCreate(
            ['tenant_id' => $t->id, 'user_id' => $user->id],
            ['role' => $role, 'status' => 'active', 'joined_at' => now()]
        );
        App\\Models\\BranchMembership::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $t->id, 'branch_id' => $b->id, 'user_id' => $user->id],
            ['role' => $role, 'status' => 'active']
        );
    }

    if ($role === 'doctor') {
        $prof = App\\Models\\DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $devTenant->id)
            ->where('user_id', $user->id)
            ->first();
        if (! $prof) {
            $prof = App\\Models\\DentistProfile::create([
                'tenant_id' => $devTenant->id,
                'user_id' => $user->id,
                'license_number' => 'PRC-DENT-007788',
                'specialization' => 'General Clinical Dentistry',
                'can_prescribe' => true,
                'can_supervise' => true,
                'status' => 'active',
            ]);
            $prof->verify($adminVerifier);
        } elseif (! $prof->isVerified()) {
            $prof->verify($adminVerifier);
        }
    }
}

// 3. Ensure at least one historical patient exists in Expired Read-Only Clinic
App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
    tenantId: (int) $expiredTenant->id,
    tenantSlug: (string) $expiredTenant->slug,
    tenantName: (string) $expiredTenant->name,
    status: (string) $expiredTenant->status,
    userId: 0,
    role: 'system',
    timezone: 'Asia/Manila',
    currency: 'PHP',
    tenant: $expiredTenant
));

$roPatient = App\\Models\\Patient::withoutGlobalScopes()->where('tenant_id', $expiredTenant->id)->where('chart_number', 'RO-2026-0001')->first();
if (! $roPatient) {
    $phone = $crypto->encryptPhone('09170001122');
    $email = $crypto->encryptEmail('ro.historical@synthetic.local');
    $roPatient = App\\Models\\Patient::create([
        'tenant_id' => $expiredTenant->id,
        'chart_number' => 'RO-2026-0001',
        'first_name' => 'Maria',
        'last_name' => 'Historical',
        'dob' => '1989-03-14',
        'gender' => 'female',
        'phone_ciphertext' => $phone['ciphertext'],
        'phone_lookup_hmac' => $phone['hmac'],
        'email_ciphertext' => $email['ciphertext'],
        'email_lookup_hmac' => $email['hmac'],
        'status' => 'active',
    ]);
    App\\Models\\PatientBranchAssignment::create([
        'tenant_id' => $expiredTenant->id,
        'patient_id' => $roPatient->id,
        'branch_id' => $expiredBranch->id,
        'assignment_type' => 'primary',
        'assigned_at' => now()->subDays(20),
    ]);
}
App\\Context\\TenantContext::clear();

echo json_encode([
    'expiredTenantId' => $expiredTenant->id,
    'expiredPatientId' => $roPatient->id,
]);
`;
    const output = runPhpInContainer(php);
    return JSON.parse(output) as { expiredTenantId: number; expiredPatientId: number };
}

test.describe('WS1 DENTRA V2 — Slice 1 Complete Functional Parity Acceptance (Local Docker + MySQL)', () => {
    test.setTimeout(180000);

    let expiredTenantId = 0;
    let expiredPatientId = 0;

    test.beforeAll(() => {
        const fixtures = bootstrapLocalFixtures();
        expiredTenantId = fixtures.expiredTenantId;
        expiredPatientId = fixtures.expiredPatientId;
    });

    test('end-to-end patient registration, edit persistence, doctor assign/transfer/release, master feed, encrypted alerts, and expired read-only boundaries', async ({ page }) => {
        const pageErrors: string[] = [];
        const serverErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
            if (res.status() >= 500) {
                serverErrors.push(`${res.status()} ${res.url()}`);
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });
        page.setDefaultTimeout(20000);

        // ─────────────────────────────────────────────────────────────────────
        // STEP 1: Receptionist signs in, registers patient, verifies Unassigned tab, assigns Dr. Santos
        // ─────────────────────────────────────────────────────────────────────
        await page.goto('/login');
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation', { timeout: 15000 });

        await page.goto('/app/patients');
        await page.waitForURL('**/app/patients');

        await expect(page.getByTestId('directory-tab-all')).toBeVisible();
        await expect(page.getByTestId('directory-tab-assigned')).toBeVisible();
        await expect(page.getByTestId('directory-tab-unassigned')).toBeVisible();
        await expect(page.getByTestId('directory-tab-my_patients')).toHaveCount(0);

        const uniqueSuffix = Date.now().toString().slice(-5);
        const lastName = `SliceOne${uniqueSuffix}`;
        const originalPhone = `09174${uniqueSuffix}1`;
        const updatedPhone = `09189${uniqueSuffix}2`;
        const testEmail = `carmela.slice1.${uniqueSuffix}@synthetic.local`;
        const updatedAddress = `Unit 9B Ayala Ave, Makati ${uniqueSuffix}`;

        await page.getByTestId('add-patient-button').click();
        await page.fill('#staffPatientFirstName', 'Carmela');
        await page.fill('#staffPatientMiddleName', 'Lim');
        await page.fill('#staffPatientLastName', lastName);
        await page.fill('#staffPatientBirthday', '1993-07-18');
        await page.selectOption('#staffPatientGender', 'female');
        await page.fill('#staffPatientPhone', originalPhone);
        await page.fill('#staffPatientEmail', testEmail);
        await page.selectOption('#staffPatientIntakeSource', 'walk_in');
        await page.fill('#staffPatientAddress', 'Salcedo Village, Makati');
        await page.getByTestId('submit-patient-registration').click();

        await expect(page.getByTestId('patient-registration-success-banner')).toBeVisible({ timeout: 15000 });
        const chartNumber = (await page.getByTestId('registered-chart-number').innerText()).trim();
        expect(chartNumber).toMatch(/^\d{4}-\d{5}$/);

        // Switch to Unassigned tab & search for newly registered patient
        await page.getByTestId('directory-tab-unassigned').click();
        await page.getByRole('searchbox', { name: 'Search patient directory' }).fill(lastName);
        await page.getByRole('searchbox', { name: 'Search patient directory' }).press('Enter');

        const patientRow = page.getByRole('row', { name: new RegExp(lastName, 'i') });
        await expect(patientRow).toBeVisible({ timeout: 10000 });
        await expect(patientRow).toContainText('Unassigned');
        await expect(patientRow).not.toContainText('Dr. Assigned');

        // Capture patient ID directly from MySQL
        const dbLookup = JSON.parse(
            runPhpInContainer(`
$p = App\\Models\\Patient::withoutGlobalScopes()->where('chart_number', '${chartNumber}')->firstOrFail();
$santos = App\\Models\\User::findByEmail('dev.doctor.santos@dentra.local');
$reyes = App\\Models\\User::findByEmail('dev.doctor.reyes@dentra.local');
$devDoc = App\\Models\\User::findByEmail('dev.doctor@dentra.local');
echo json_encode([
    'patientId' => $p->id,
    'tenantId' => $p->tenant_id,
    'santosId' => $santos->id,
    'reyesId' => $reyes->id,
    'devDocId' => $devDoc->id,
]);
`)
        ) as { patientId: number; tenantId: number; santosId: number; reyesId: number; devDocId: number };

        const patientId = dbLookup.patientId;

        // Assign unassigned patient to Dr. Elena Santos
        await page.getByTestId(`assign-patient-btn-${patientId}`).click();
        await page.getByTestId('doctor-action-select').selectOption(String(dbLookup.santosId));
        await page.getByTestId('doctor-action-reason').fill('Initial intake primary dentist');
        await page.getByTestId('submit-doctor-action-btn').click();

        await expect(page.getByTestId('directory-action-notice')).toBeVisible({ timeout: 10000 });

        // Switch to Assigned tab and confirm Dr. Elena Santos is now shown
        await page.getByTestId('directory-tab-assigned').click();
        await page.getByRole('searchbox', { name: 'Search patient directory' }).fill(chartNumber);
        await page.getByRole('searchbox', { name: 'Search patient directory' }).press('Enter');
        await expect(page.getByTestId(`assigned-doctor-badge-${patientId}`)).toContainText('Dr. Elena Santos');

        // ─────────────────────────────────────────────────────────────────────
        // STEP 2: Open 7-tab Patient Record, verify tabs, edit demographics, reload & confirm MySQL + UI
        // ─────────────────────────────────────────────────────────────────────
        await page.getByTestId(`patient-record-btn-${patientId}`).click();
        const profileDialog = page.getByRole('dialog', { name: new RegExp(lastName, 'i') });
        await expect(profileDialog).toBeVisible({ timeout: 10000 });

        // Verify all 7 tabs render & no internal sprint copy leaks
        await expect(profileDialog).not.toContainText(/S1-0[6789]/);
        for (const tabKey of ['appointments', 'package', 'clinical', 'billing', 'documents', 'timeline', 'overview']) {
            await page.getByTestId(`profile-tab-${tabKey}`).click();
            await expect(page.getByTestId(`profile-${tabKey}-tab`)).toBeVisible();
        }

        // Edit Demographics
        await page.getByTestId('edit-patient-button').click();
        await page.getByTestId('edit-phone').fill(updatedPhone);
        await page.getByTestId('edit-address').fill(updatedAddress);
        await page.getByTestId('submit-edit-patient').click();

        await expect(page.getByTestId('patient-edit-success-banner')).toBeVisible({ timeout: 10000 });

        // Full page reload to confirm DB persistence across page loads
        await page.reload();
        await page.getByRole('searchbox', { name: 'Search patient directory' }).fill(chartNumber);
        await page.getByRole('searchbox', { name: 'Search patient directory' }).press('Enter');
        await page.getByTestId(`patient-record-btn-${patientId}`).click();
        await expect(page.getByTestId('profile-decrypted-phone')).toContainText(updatedPhone.slice(-7));
        await expect(page.getByRole('dialog', { name: new RegExp(lastName, 'i') })).toContainText(updatedAddress);
        await page.getByRole('button', { name: 'Close profile' }).click();

        // ─────────────────────────────────────────────────────────────────────
        // STEP 3: Create future appointment + waiting ticket for Dr. Santos, then Transfer -> Dr. Reyes
        // ─────────────────────────────────────────────────────────────────────
        const futureDay = getNextWeekdayDateString();
        const csrf = await getCsrfToken(page);

        const apptAndQueueSyncPrep = await page.evaluate(
            async ({ pid, docId, day, token }) => {
                const slotsRes = await fetch(`/app/calendar/slots?dentist_user_id=${docId}&appointment_day=${day}`, {
                    headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                });
                const slotsJson = await slotsRes.json();
                const slotsList = slotsJson?.data?.slots || [];
                const availSlot = slotsList.find((s: { available: boolean; time: string }) => s.available);
                if (!availSlot) {
                    return { ok: false, error: 'No available slot returned' };
                }

                const apptRes = await fetch('/app/appointments', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-CSRF-TOKEN': token,
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    body: JSON.stringify({
                        patient_id: pid,
                        dentist_user_id: docId,
                        appointment_day: day,
                        scheduling_type: 'fixed_one_hour',
                        selected_slot: availSlot.time,
                        notes: 'Slice 1 transfer sync test',
                    }),
                });
                const apptData = await apptRes.json();

                const ticketRes = await fetch('/app/queue/tickets', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-CSRF-TOKEN': token,
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    body: JSON.stringify({
                        patient_id: pid,
                        dentist_user_id: docId,
                        queue_type: 'walk_in',
                        is_walk_in: true,
                        notes: 'Slice 1 queue transfer check',
                    }),
                });
                const ticketData = await ticketRes.json();

                return {
                    ok: apptRes.ok && ticketRes.ok,
                    apptStatus: apptRes.status,
                    ticketStatus: ticketRes.status,
                    appointmentId: apptData?.appointment?.id ?? null,
                    ticketId: ticketData?.ticket?.id ?? null,
                };
            },
            { pid: patientId, docId: dbLookup.santosId, day: futureDay, token: csrf }
        );

        expect(apptAndQueueSyncPrep.ok).toBe(true);
        const createdApptId = apptAndQueueSyncPrep.appointmentId as number;

        // Transfer patient via UI from Dr. Elena Santos to Dr. Marco Reyes
        await page.getByTestId(`transfer-patient-btn-${patientId}`).click();
        await page.getByTestId('doctor-action-select').selectOption(String(dbLookup.reyesId));
        await page.getByTestId('doctor-action-reason').fill('Specialist endodontics handoff');
        await page.getByTestId('submit-doctor-action-btn').click();

        await expect(page.getByTestId(`assigned-doctor-badge-${patientId}`)).toContainText('Dr. Marco Reyes', {
            timeout: 10000,
        });

        // Direct MySQL audit of Transfer (assignment close + new row + appointment + queue ticket + logs)
        const transferAudit = JSON.parse(
            runPhpInContainer(`
$activeAssign = App\\Models\\PatientDoctorAssignment::withoutGlobalScopes()
    ->where('patient_id', ${patientId})->where('is_active', true)->first();
$closedCount = App\\Models\\PatientDoctorAssignment::withoutGlobalScopes()
    ->where('patient_id', ${patientId})->where('is_active', false)->count();
$appt = App\\Models\\Appointment::withoutGlobalScopes()->findOrFail(${createdApptId});
$apptHist = App\\Models\\AppointmentStatusHistory::withoutGlobalScopes()
    ->where('appointment_id', $appt->id)
    ->where('reason_code', 'doctor_transfer')->count();
$ticket = App\\Models\\QueueTicket::withoutGlobalScopes()
    ->where('patient_id', ${patientId})->latest('id')->first();
$queueLog = $ticket
    ? App\\Models\\QueueAssignmentLog::withoutGlobalScopes()
        ->where('queue_ticket_id', $ticket->id)
        ->where('new_dentist_user_id', ${dbLookup.reyesId})->count()
    : 0;
echo json_encode([
    'activeDoctorId' => $activeAssign ? (int) $activeAssign->doctor_id : 0,
    'closedCount' => $closedCount,
    'apptDoctorId' => (int) $appt->dentist_user_id,
    'apptHistCount' => $apptHist,
    'ticketDoctorId' => $ticket ? (int) $ticket->dentist_user_id : 0,
    'queueLogCount' => $queueLog,
]);
`)
        );

        expect(transferAudit.activeDoctorId).toBe(dbLookup.reyesId);
        expect(transferAudit.closedCount).toBeGreaterThanOrEqual(1);
        expect(transferAudit.apptDoctorId).toBe(dbLookup.reyesId);
        expect(transferAudit.apptHistCount).toBeGreaterThanOrEqual(1);
        expect(transferAudit.ticketDoctorId).toBe(dbLookup.reyesId);
        expect(transferAudit.queueLogCount).toBeGreaterThanOrEqual(1);

        // ─────────────────────────────────────────────────────────────────────
        // STEP 4: Open Master Activity Feed (All Activity Logs), filter Transfers, click Open Record
        // ─────────────────────────────────────────────────────────────────────
        await page.getByTestId('open-master-activity-feed-button').click();
        const feedDialog = page.getByRole('dialog', { name: 'Master Clinic Activity and Transfer Feed' });
        await expect(feedDialog).toBeVisible();
        await page.getByTestId('master-feed-filter-transfers').click();
        await expect(feedDialog).toContainText(lastName, { timeout: 10000 });
        await page.waitForTimeout(200);
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice1_master_activity_feed.png` });

        // Click "Open Record" for the filtered event -> transitions cleanly to Patient Record
        await feedDialog.getByRole('button', { name: 'Open Record' }).first().click();
        await expect(page.getByRole('dialog', { name: new RegExp(lastName, 'i') })).toBeVisible();
        await page.getByRole('button', { name: 'Close profile' }).click();

        // Transfer patient from Dr. Reyes -> Dev Doctor (so Doctor role can test Encrypted Alerts + Release)
        await page.getByTestId(`transfer-patient-btn-${patientId}`).click();
        await page.getByTestId('doctor-action-select').selectOption(String(dbLookup.devDocId));
        await page.getByTestId('doctor-action-reason').fill('Assign to Dev Doctor for clinical evaluation');
        await page.getByTestId('submit-doctor-action-btn').click();
        await expect(page.getByTestId(`assigned-doctor-badge-${patientId}`)).toContainText('Dr. Dev Doctor');

        // ─────────────────────────────────────────────────────────────────────
        // STEP 5: Doctor logs in, checks My Patients, updates Encrypted Medical Alerts (ciphertext in MySQL)
        // ─────────────────────────────────────────────────────────────────────
        await page.goto('/login');
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });

        await page.goto('/app/patients');
        await page.getByTestId('directory-tab-my_patients').click();
        await expect(page.getByRole('row', { name: new RegExp(lastName, 'i') })).toBeVisible({ timeout: 10000 });

        await page.getByTestId(`patient-record-btn-${patientId}`).click();
        await page.getByTestId('edit-medical-alerts-button').click();
        await page.getByTestId('input-allergies-summary').fill('Amoxicillin anaphylaxis, Latex gloves');
        await page.getByTestId('input-medical-alerts-summary').fill('Stage 1 Hypertension - verify BP pre-op');
        await page.getByTestId('save-medical-alerts-button').click();

        await expect(page.getByTestId('profile-allergies-text')).toContainText('Amoxicillin anaphylaxis', { timeout: 10000 });
        await expect(page.getByTestId('profile-medical-alerts-text')).toContainText('Stage 1 Hypertension');

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice1_7tab_profile_alerts.png` });

        // Reload as Doctor to verify decryption persists
        await page.reload();
        await page.getByRole('searchbox', { name: 'Search patient directory' }).fill(chartNumber);
        await page.getByRole('searchbox', { name: 'Search patient directory' }).press('Enter');
        await page.getByTestId(`patient-record-btn-${patientId}`).click();
        await expect(page.getByTestId('profile-allergies-text')).toContainText('Amoxicillin anaphylaxis');
        await expect(page.getByTestId('profile-medical-alerts-text')).toContainText('Stage 1 Hypertension');

        // Inspect MySQL raw columns directly to prove ciphertext storage & PHI-free audit event
        const rawAlertAudit = JSON.parse(
            runPhpInContainer(`
$raw = Illuminate\\Support\\Facades\\DB::table('patients')->where('id', ${patientId})->first();
$audit = App\\Models\\SecurityAuditEvent::where('action', 'patient.medical_alerts_updated')
    ->where('resource_id', ${patientId})->latest('id')->first();
echo json_encode([
    'hasAllergyCiphertext' => ! empty($raw->allergies_ciphertext),
    'hasAlertCiphertext' => ! empty($raw->medical_alerts_ciphertext),
    'containsPlaintextAllergy' => str_contains((string) $raw->allergies_ciphertext, 'Amoxicillin'),
    'containsPlaintextAlert' => str_contains((string) $raw->medical_alerts_ciphertext, 'Hypertension'),
    'auditFound' => $audit !== null,
    'auditLeaksPhi' => $audit ? str_contains(json_encode($audit->context), 'Amoxicillin') : false,
]);
`)
        );

        expect(rawAlertAudit.hasAllergyCiphertext).toBe(true);
        expect(rawAlertAudit.hasAlertCiphertext).toBe(true);
        expect(rawAlertAudit.containsPlaintextAllergy).toBe(false);
        expect(rawAlertAudit.containsPlaintextAlert).toBe(false);
        expect(rawAlertAudit.auditFound).toBe(true);
        expect(rawAlertAudit.auditLeaksPhi).toBe(false);

        await page.getByRole('button', { name: 'Close profile' }).click();

        // ─────────────────────────────────────────────────────────────────────
        // STEP 6: Release blocked (409) while future appointment active -> Cancel -> Release + DB log
        // ─────────────────────────────────────────────────────────────────────
        await page.getByTestId(`release-patient-btn-${patientId}`).click();
        await page.getByTestId('doctor-action-reason').fill('Patient relocating to another branch');
        await page.getByTestId('submit-doctor-action-btn').click();

        await expect(page.getByTestId('doctor-action-error-banner')).toContainText('ACTIVE_FUTURE_APPOINTMENTS_EXIST', {
            timeout: 10000,
        });
        await page.getByRole('button', { name: 'Close doctor action modal' }).click();

        // Cancel the future appointment via real lifecycle endpoint using current authoritative revision
        const currentRevision = Number(
            runPhpInContainer(`
echo App\\Models\\Appointment::withoutGlobalScopes()->where('id', ${createdApptId})->value('revision');
`)
        );
        expect(currentRevision).toBe(3);

        const docCsrf = await getCsrfToken(page);
        const cancelStatus = await page.evaluate(
            async ({ apptId, rev, token }) => {
                const res = await fetch(`/app/appointments/${apptId}/cancel`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Accept: 'application/json',
                        'X-CSRF-TOKEN': token,
                        'X-Requested-With': 'XMLHttpRequest',
                    },
                    body: JSON.stringify({
                        expected_revision: rev,
                        cancellation_reason: 'patient_request',
                        notes: 'Slice 1 release prerequisite check',
                    }),
                });
                return res.status;
            },
            { apptId: createdApptId, rev: currentRevision, token: docCsrf }
        );
        expect(cancelStatus).toBe(200);

        // Retry Release -> now succeeds and returns patient to Unassigned pool
        await page.getByTestId(`release-patient-btn-${patientId}`).click();
        await page.getByTestId('doctor-action-reason').fill('Completed handoff and no upcoming appointments');
        await page.getByTestId('submit-doctor-action-btn').click();

        await expect(page.getByTestId('directory-action-notice')).toContainText('released', { timeout: 10000 });
        await page.getByTestId('directory-tab-unassigned').click();
        await page.getByRole('searchbox', { name: 'Search patient directory' }).fill(chartNumber);
        await page.getByRole('searchbox', { name: 'Search patient directory' }).press('Enter');
        await expect(page.getByTestId(`unassigned-doctor-badge-${patientId}`)).toBeVisible({ timeout: 10000 });

        const releaseLogCount = Number(
            runPhpInContainer(`
echo App\\Models\\PatientReleaseLog::withoutGlobalScopes()->where('patient_id', ${patientId})->count();
`)
        );
        expect(releaseLogCount).toBeGreaterThanOrEqual(1);

        // ─────────────────────────────────────────────────────────────────────
        // STEP 7: Switch tenant via UI to Expired Read-Only Clinic -> verify continuity & 403 write gates
        // ─────────────────────────────────────────────────────────────────────
        await page.getByTestId('user-menu-button').click();
        const switchSelect = page.getByTestId('switch-tenant-select');
        await expect(switchSelect).toBeVisible();
        await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            switchSelect.selectOption(String(expiredTenantId)),
        ]);
        await expect(page.locator('body')).toContainText(/Read-Only Mode/i, { timeout: 15000 });

        await page.goto('/app/patients');
        await expect(page.locator('body')).toContainText(/Read-Only Mode/i);
        await expect(page.locator('body')).not.toContainText(/INSUFFICIENT CAPABILITY/i);
        await expect(page.getByTestId('add-patient-button')).toBeDisabled();

        // Historical patient RO-2026-0001 viewable with 7 tabs and no mutation CTAs
        await page.getByTestId(`patient-record-btn-${expiredPatientId}`).click();
        const expiredProfileDialog = page.getByRole('dialog', { name: /Historical/i });
        await expect(expiredProfileDialog).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('edit-patient-button')).toHaveCount(0);
        await expect(page.getByTestId('edit-medical-alerts-button')).toHaveCount(0);
        await expect(page.getByTestId('profile-assign-doctor-btn')).toHaveCount(0);
        await page.getByTestId('profile-tab-timeline').click();
        await expect(page.getByTestId('profile-timeline-tab')).toBeVisible();

        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice1_expired_readonly_profile.png` });
        await page.getByRole('button', { name: 'Close profile' }).click();

        // Server-side 403 verification on expired clinic write endpoints
        const expiredCsrf = await getCsrfToken(page);
        const expiredWriteStatuses = await page.evaluate(
            async ({ pid, docId, token }) => {
                const headers = {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-CSRF-TOKEN': token,
                    'X-Requested-With': 'XMLHttpRequest',
                };
                const r1 = await fetch(`/app/patients/${pid}/assign-doctor`, {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ doctor_id: docId }),
                });
                const r2 = await fetch(`/app/patients/${pid}/medical-alerts`, {
                    method: 'PATCH',
                    headers,
                    body: JSON.stringify({ allergies_summary: 'Attempted Bypass' }),
                });
                return { assignStatus: r1.status, alertsStatus: r2.status };
            },
            { pid: expiredPatientId, docId: dbLookup.devDocId, token: expiredCsrf }
        );
        expect(expiredWriteStatuses.assignStatus).toBe(403);
        expect(expiredWriteStatuses.alertsStatus).toBe(403);

        // Zero uncaught page errors or 500 server errors during entire run
        expect(pageErrors).toEqual([]);
        expect(serverErrors).toEqual([]);
    });
});
