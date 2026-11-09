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

function getWorkingDateOffset(daysAhead: number): string {
    const d = new Date();
    d.setDate(d.getDate() + daysAhead);
    while (d.getDay() === 0) {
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

function bootstrapSlice2Fixtures(targetDay: string, rescheduleDay: string, extraDay: string) {
    const php = `
$crypto = app(App\\Domains\\Patient\\Services\\PatientCryptoService::class);

// 1. Clinic A (Active Pro Dev Clinic)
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
        'effective_from' => now()->subDays(10),
        'expires_at' => now()->addDays(25),
        'entitlements' => ['max_users' => 25, 'max_doctors' => 10, 'max_branches' => 5],
        'subscription_version' => 1,
    ]
);

// 2. Clinic B (Expired Pro Read-Only)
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

// 3. Clinic C (Starter Plan)
$starterTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-starter-local'],
    ['name' => 'Clinic C Starter Local QA', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']
);
$starterBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $starterTenant->id, 'slug' => 'pasig-starter'],
    ['name' => 'Pasig Starter Clinic', 'status' => 'active', 'timezone' => 'Asia/Manila']
);
App\\Models\\TenantSubscription::updateOrCreate(
    ['tenant_id' => $starterTenant->id],
    [
        'plan_code' => 'clinic-starter',
        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::ACTIVE,
        'effective_from' => now()->subDays(10),
        'expires_at' => now()->addDays(25),
        'entitlements' => ['scheduling', 'patients'],
        'subscription_version' => 1,
    ]
);

// Ensure verifier admin user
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
}
foreach ([$devTenant, $expiredTenant, $starterTenant] as $t) {
    App\\Models\\TenantMembership::updateOrCreate(
        ['tenant_id' => $t->id, 'user_id' => $adminVerifier->id],
        ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
    );
}

// Ensure dev.staff & dev.doctor exist across all 3 clinics
$users = [];
foreach (['staff', 'doctor'] as $role) {
    $email = "dev.{$role}@dentra.local";
    $u = App\\Models\\User::findByEmail($email);
    if (! $u) {
        $u = new App\\Models\\User([
            'first_name' => 'Dev',
            'last_name' => ucfirst($role),
            'role' => $role,
            'status' => 'active',
            'password' => 'dev-only-non-production-session',
        ]);
        $u->setEmailAddress($email);
        $u->save();
    }
    $users[$role] = $u;
    foreach ([[$devTenant, $devBranch], [$expiredTenant, $expiredBranch], [$starterTenant, $starterBranch]] as [$t, $b]) {
        App\\Models\\TenantMembership::updateOrCreate(
            ['tenant_id' => $t->id, 'user_id' => $u->id],
            ['role' => $role, 'status' => 'active', 'joined_at' => now()]
        );
        App\\Models\\BranchMembership::withoutGlobalScopes()->updateOrCreate(
            ['tenant_id' => $t->id, 'branch_id' => $b->id, 'user_id' => $u->id],
            ['role' => $role, 'status' => 'active']
        );
    }
}

$devDoctor = $users['doctor'];
$devStaff = $users['staff'];

// Verify DentistProfile + Mon-Sat schedule across all 3 tenants for Dev Doctor
foreach ([[$devTenant, $devBranch], [$expiredTenant, $expiredBranch], [$starterTenant, $starterBranch]] as [$t, $b]) {
    App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
        tenantId: (int) $t->id, tenantSlug: (string) $t->slug, tenantName: (string) $t->name,
        status: 'active', userId: (int) $adminVerifier->id, role: 'org_owner'
    ));
    $prof = App\\Models\\DentistProfile::withoutGlobalScopes()
        ->where('tenant_id', $t->id)
        ->where('user_id', $devDoctor->id)
        ->first();
    if (! $prof) {
        $prof = App\\Models\\DentistProfile::create([
            'tenant_id' => $t->id,
            'user_id' => $devDoctor->id,
            'license_number' => 'PRC-DEV-' . $t->id . '-7788',
            'specialization' => 'General & Endodontic Dentistry',
            'can_prescribe' => true,
            'can_supervise' => true,
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $prof->verify($adminVerifier);
    } else {
        if (! $prof->isVerified()) {
            $prof->verify($adminVerifier);
        }
        $prof->update(['queue_status' => 'available', 'status' => 'active']);
    }

    App\\Models\\DentistSchedule::withoutGlobalScopes()->updateOrCreate(
        ['tenant_id' => $t->id, 'dentist_user_id' => $devDoctor->id, 'branch_id' => $b->id],
        [
            'mon_working' => true, 'mon_start' => '09:00:00', 'mon_end' => '17:00:00',
            'tue_working' => true, 'tue_start' => '09:00:00', 'tue_end' => '17:00:00',
            'wed_working' => true, 'wed_start' => '09:00:00', 'wed_end' => '17:00:00',
            'thu_working' => true, 'thu_start' => '09:00:00', 'thu_end' => '17:00:00',
            'fri_working' => true, 'fri_start' => '09:00:00', 'fri_end' => '17:00:00',
            'sat_working' => true, 'sat_start' => '09:00:00', 'sat_end' => '17:00:00',
            'sun_working' => false,
            'lunch_start' => '12:00:00',
            'lunch_end' => '13:00:00',
            'slot_duration_minutes' => 60,
        ]
    );
}

// Helper for idempotent patient setup
$makePatient = function ($t, $b, $chart, $first, $last, $emailRaw) use ($crypto) {
    $p = App\\Models\\Patient::withoutGlobalScopes()->where('tenant_id', $t->id)->where('chart_number', $chart)->first();
    if (! $p) {
        $phone = $crypto->encryptPhone('0917' . rand(1000000, 9999999));
        $emailEnc = $crypto->encryptEmail($emailRaw);
        $p = App\\Models\\Patient::create([
            'tenant_id' => $t->id,
            'chart_number' => $chart,
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1991-06-15',
            'gender' => 'female',
            'phone_ciphertext' => $phone['ciphertext'],
            'phone_lookup_hmac' => $phone['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);
        App\\Models\\PatientBranchAssignment::create([
            'tenant_id' => $t->id,
            'patient_id' => $p->id,
            'branch_id' => $b->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
    }
    return $p;
};

// Seed Clinic A patients + clear targetDay/rescheduleDay test clutter + seed 1 invoiced appointment & 1 future doctor visit appointment
App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
    tenantId: (int) $devTenant->id, tenantSlug: (string) $devTenant->slug, tenantName: (string) $devTenant->name,
    status: 'active', userId: (int) $devStaff->id, role: 'staff'
));

$patientA1 = $makePatient($devTenant, $devBranch, 'S2-1001', 'Sofia', 'Navarro', 'sofia.navarro.s2@example.local');
$patientA2 = $makePatient($devTenant, $devBranch, 'S2-1002', 'Diego', 'Alvarez', 'diego.alvarez.s2@example.local');

// Clean previous Playwright runs for targetDay, rescheduleDay & extraDay on devTenant
$oldApptIds = App\\Models\\Appointment::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->whereIn('appointment_day', ['${targetDay}', '${rescheduleDay}', '${extraDay}'])
    ->pluck('id');
if ($oldApptIds->isNotEmpty()) {
    App\\Models\\Invoice::withoutGlobalScopes()->whereIn('appointment_id', $oldApptIds)->delete();
    App\\Models\\PatientVisit::withoutGlobalScopes()->whereIn('appointment_id', $oldApptIds)->delete();
    App\\Models\\QueueTicket::withoutGlobalScopes()->whereIn('appointment_id', $oldApptIds)->delete();
    App\\Models\\NotificationDelivery::whereIn('resource_id', $oldApptIds)->where('resource_type', 'appointment')->delete();
    App\\Models\\AppointmentToken::whereIn('appointment_id', $oldApptIds)->delete();
    App\\Models\\Appointment::withoutGlobalScopes()->whereIn('id', $oldApptIds)->delete();
}

// Clear today's queue tickets for patientA1/A2 so check-in & start-visit stay idempotent across reruns
App\\Models\\QueueTicket::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->whereIn('patient_id', [$patientA1->id, $patientA2->id])
    ->whereDate('queue_date', now()->toDateString())
    ->delete();

// 1 completed billed appointment on targetDay 09:00 for Billing tab verification
$billedApptA = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA2->id,
    'dentist_user_id' => $devDoctor->id,
    'scheduling_type' => 'fixed_one_hour',
    'purpose' => 'Porcelain Crown Cementation',
    'appointment_day' => '${targetDay}',
    'scheduled_start_at' => '${targetDay} 09:00:00',
    'scheduled_end_at' => '${targetDay} 10:00:00',
    'status' => 'completed',
    'revision' => 1,
    'booked_by_user_id' => $devStaff->id,
]);
$billedVisitA = App\\Models\\PatientVisit::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA2->id,
    'doctor_id' => $devDoctor->id,
    'treating_doctor_id' => $devDoctor->id,
    'appointment_id' => $billedApptA->id,
    'visit_type' => 'consultation',
    'status' => 'completed',
    'started_at' => now()->subHours(2),
    'completed_at' => now()->subHour(),
]);
App\\Models\\Invoice::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'invoice_number' => 'INV-S2-9101',
    'patient_id' => $patientA2->id,
    'doctor_id' => $devDoctor->id,
    'visit_id' => $billedVisitA->id,
    'appointment_id' => $billedApptA->id,
    'invoice_status' => 'finalized',
    'payment_status' => 'partial',
    'subtotal' => 12500.00,
    'discount_amount' => 0.00,
    'tax_amount' => 0.00,
    'total_amount' => 12500.00,
    'amount_paid' => 5000.00,
    'balance_due' => 7500.00,
    'created_by_user_id' => $devStaff->id,
    'finalized_at' => now()->subHour(),
]);

// 1 confirmed appointment assigned to devDoctor at 14:00 for Start Visit test
$doctorApptA = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA2->id,
    'dentist_user_id' => $devDoctor->id,
    'scheduling_type' => 'fixed_one_hour',
    'purpose' => 'Endodontic Follow-Up Assessment',
    'appointment_day' => '${targetDay}',
    'scheduled_start_at' => '${targetDay} 14:00:00',
    'scheduled_end_at' => '${targetDay} 15:00:00',
    'status' => 'confirmed',
    'revision' => 1,
    'booked_by_user_id' => $devStaff->id,
]);

// Seed Clinic B Expired Pro historical appointment + invoice
App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
    tenantId: (int) $expiredTenant->id, tenantSlug: (string) $expiredTenant->slug, tenantName: (string) $expiredTenant->name,
    status: 'active', userId: 0, role: 'system'
));
$patientB = $makePatient($expiredTenant, $expiredBranch, 'RO-2026-0001', 'Maria', 'Historical', 'ro.historical@synthetic.local');
$oldB = App\\Models\\Appointment::withoutGlobalScopes()->where('tenant_id', $expiredTenant->id)->where('appointment_day', '${targetDay}')->pluck('id');
if ($oldB->isNotEmpty()) {
    App\\Models\\Invoice::withoutGlobalScopes()->whereIn('appointment_id', $oldB)->delete();
    App\\Models\\PatientVisit::withoutGlobalScopes()->whereIn('appointment_id', $oldB)->delete();
    App\\Models\\Appointment::withoutGlobalScopes()->whereIn('id', $oldB)->delete();
}
$apptB = App\\Models\\Appointment::create([
    'tenant_id' => $expiredTenant->id,
    'branch_id' => $expiredBranch->id,
    'patient_id' => $patientB->id,
    'dentist_user_id' => $devDoctor->id,
    'scheduling_type' => 'fixed_one_hour',
    'purpose' => 'Historical Crown Review',
    'appointment_day' => '${targetDay}',
    'scheduled_start_at' => '${targetDay} 10:00:00',
    'scheduled_end_at' => '${targetDay} 11:00:00',
    'status' => 'confirmed',
    'revision' => 1,
]);
$visitB = App\\Models\\PatientVisit::create([
    'tenant_id' => $expiredTenant->id,
    'branch_id' => $expiredBranch->id,
    'patient_id' => $patientB->id,
    'doctor_id' => $devDoctor->id,
    'treating_doctor_id' => $devDoctor->id,
    'appointment_id' => $apptB->id,
    'visit_type' => 'consultation',
    'status' => 'completed',
    'started_at' => now()->subDays(10),
    'completed_at' => now()->subDays(10),
]);
App\\Models\\Invoice::create([
    'tenant_id' => $expiredTenant->id,
    'branch_id' => $expiredBranch->id,
    'invoice_number' => 'INV-RO-7701',
    'patient_id' => $patientB->id,
    'doctor_id' => $devDoctor->id,
    'visit_id' => $visitB->id,
    'appointment_id' => $apptB->id,
    'invoice_status' => 'finalized',
    'payment_status' => 'paid',
    'subtotal' => 2800.00,
    'discount_amount' => 0.00,
    'tax_amount' => 0.00,
    'total_amount' => 2800.00,
    'amount_paid' => 2800.00,
    'balance_due' => 0.00,
    'created_by_user_id' => $devStaff->id,
    'finalized_at' => now()->subDays(10),
]);

// Seed Clinic C Starter appointment
App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
    tenantId: (int) $starterTenant->id, tenantSlug: (string) $starterTenant->slug, tenantName: (string) $starterTenant->name,
    status: 'active', userId: 0, role: 'system'
));
$patientC = $makePatient($starterTenant, $starterBranch, 'STR-3001', 'Carlo', 'Mendoza', 'carlo.starter@example.local');
$oldC = App\\Models\\Appointment::withoutGlobalScopes()->where('tenant_id', $starterTenant->id)->where('appointment_day', '${targetDay}')->pluck('id');
if ($oldC->isNotEmpty()) {
    App\\Models\\Appointment::withoutGlobalScopes()->whereIn('id', $oldC)->delete();
}
$apptC = App\\Models\\Appointment::create([
    'tenant_id' => $starterTenant->id,
    'branch_id' => $starterBranch->id,
    'patient_id' => $patientC->id,
    'dentist_user_id' => $devDoctor->id,
    'scheduling_type' => 'fixed_one_hour',
    'purpose' => 'Starter Routine Checkup',
    'appointment_day' => '${targetDay}',
    'scheduled_start_at' => '${targetDay} 10:00:00',
    'scheduled_end_at' => '${targetDay} 11:00:00',
    'status' => 'confirmed',
    'revision' => 1,
]);

App\\Context\\TenantContext::clear();
app(App\\Domains\\Subscription\\Contracts\\CapabilityResolver::class)->clearCache();

echo json_encode([
    'devTenantId' => $devTenant->id,
    'expiredTenantId' => $expiredTenant->id,
    'starterTenantId' => $starterTenant->id,
    'billedApptAId' => $billedApptA->id,
    'doctorApptAId' => $doctorApptA->id,
    'apptBId' => $apptB->id,
    'apptCId' => $apptC->id,
    'patientA1Id' => $patientA1->id,
    'devDoctorId' => $devDoctor->id,
]);
`;
    const out = runPhpInContainer(php);
    return JSON.parse(out) as {
        devTenantId: number;
        expiredTenantId: number;
        starterTenantId: number;
        billedApptAId: number;
        doctorApptAId: number;
        apptBId: number;
        apptCId: number;
        patientA1Id: number;
        devDoctorId: number;
    };
}

function getLatestQueuedConfirmationToken(appointmentId: number): string {
    const php = `
$jobs = Illuminate\\Support\\Facades\\DB::table('jobs')->orderByDesc('id')->limit(20)->get();
foreach ($jobs as $job) {
    $payload = json_decode($job->payload, true);
    $cmd = $payload['data']['command'] ?? '';
    if (! is_string($cmd) || $cmd === '') continue;
    $instance = @unserialize($cmd);
    if ($instance instanceof App\\Jobs\\SendAppointmentConfirmationEmailJob) {
        if ((int) $instance->appointmentId === ${appointmentId}) {
            echo $instance->rawToken;
            exit(0);
        }
    }
}
echo '';
`;
    return runPhpInContainer(php);
}

test.describe('WS1 DENTRA V2 — Slice 2 Calendar & Scheduling Parity (Local Docker + MySQL)', () => {
    test.setTimeout(240000);

    const targetDay = getWorkingDateOffset(3);
    const rescheduleDay = getWorkingDateOffset(4);
    const extraDay = getWorkingDateOffset(5);
    let fixtures: ReturnType<typeof bootstrapSlice2Fixtures>;

    test.beforeAll(() => {
        fixtures = bootstrapSlice2Fixtures(targetDay, rescheduleDay, extraDay);
    });

    test('end-to-end Clinic A scheduling, async patient search, day count, public confirmation, billing tab, reminder, check-in, duplicate, reschedule, cancel, and mobile quick-view', async ({ page, browser }) => {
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

        // Sign in as Clinic A Staff
        await page.goto('/login');
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation', { timeout: 15000 });

        await page.goto(`/app/calendar?date=${targetDay}`);
        await page.waitForURL(`**/app/calendar*`);
        await expect(page.getByTestId('calendar-header-title')).toBeVisible();

        // 1. Create Fixed appointment with Async Patient Search, Purpose, Day Volume Badge & Confirmation Toggle
        await page.getByTestId('btnNewAppointment').click();
        await expect(page.getByTestId('appointment-editor-drawer')).toBeVisible();

        const [patientSearchRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/calendar/patients?q=S2-1001') && res.status() === 200),
            page.getByTestId('patient-quick-filter-input').fill('S2-1001'),
        ]);
        expect(patientSearchRes.status()).toBe(200);

        await page.locator('#staffCreateAppointmentPatientId').selectOption(String(fixtures.patientA1Id));
        await page.locator('#staffCreateAppointmentDoctorId').selectOption(String(fixtures.devDoctorId));
        await page.locator('#staffCreateAppointmentDate').fill(targetDay);

        await expect(page.getByTestId('dayBookedCountBadge')).toBeVisible({ timeout: 10000 });
        await page.getByTestId('appointment-purpose-input').fill('Root Canal Therapy');
        await page.locator('#staffCreateAppointmentNotes').fill('Lower molar #36 prep');
        await page.getByTestId('requires-confirmation-toggle').check();

        await page.locator('#staffCreateAppointmentTime').selectOption('10:00:00');

        const [createFixedRes] = await Promise.all([
            page.waitForResponse((res) => res.url().endsWith('/app/appointments') && res.request().method() === 'POST'),
            page.locator('#staffCreateAppointmentSubmitBtn').click(),
        ]);
        expect(createFixedRes.status()).toBe(201);
        const createdFixedJson = (await createFixedRes.json()) as { appointment: { id: number; purpose: string; status: string } };
        const fixedApptId = createdFixedJson.appointment.id;
        expect(createdFixedJson.appointment.purpose).toBe('Root Canal Therapy');
        expect(createdFixedJson.appointment.status).toBe('pending_confirmation');

        // Verify confirmation token + job exist and complete Public Confirmation in isolated context
        const rawToken = getLatestQueuedConfirmationToken(fixedApptId);
        expect(rawToken.length).toBeGreaterThan(20);

        const publicContext = await browser.newContext();
        const publicPage = await publicContext.newPage();
        await publicPage.goto(`/confirm-appointment?token=${encodeURIComponent(rawToken)}`);
        await expect(publicPage.locator('body')).toContainText('Root Canal Therapy');
        await publicPage.getByRole('button', { name: /Confirm My Appointment/i }).click();
        await expect(publicPage.locator('body')).toContainText('Booking Confirmed!', { timeout: 10000 });
        await publicContext.close();

        // Reload calendar and verify fixed appointment is now Confirmed + Purpose visible
        await page.goto(`/app/calendar?date=${targetDay}`);
        const fixedChip = page.locator(`[data-appointment-id="${fixedApptId}"]`).first();
        await expect(fixedChip).toBeVisible({ timeout: 10000 });
        await fixedChip.click();
        await expect(page.getByTestId('appointmentQuickViewModal')).toBeVisible();
        await expect(page.getByTestId('quickViewStatusBadge')).toContainText('Confirmed');
        await expect(page.getByTestId('appointmentQuickViewModal')).toContainText('Root Canal Therapy');

        // 2. Test Send Reminder on confirmed appointment (assert DB notification_deliveries)
        // Cooldown guard: the confirmation email was dispatched seconds ago, so an immediate reminder must be refused
        await page.getByTestId('btnQuickViewSendReminder').click();
        await expect(page.getByTestId('quickViewErrorAlert')).toContainText(/Please wait \d+ seconds/, { timeout: 10000 });

        // Age the throttle window in the local DB, then the reminder must queue for real
        runPhpInContainer(`
Illuminate\\Support\\Facades\\DB::table('appointment_tokens')->where('appointment_id', ${fixedApptId})->update(['created_at' => now()->subMinutes(5)]);
Illuminate\\Support\\Facades\\DB::table('notification_deliveries')->where('resource_type', 'appointment')->where('resource_id', ${fixedApptId})->update(['created_at' => now()->subMinutes(5)]);
echo 'ok';
`);
        await page.getByTestId('btnQuickViewSendReminder').click();
        await expect(page.getByTestId('quickViewSuccessAlert')).toBeVisible({ timeout: 10000 });

        const deliveryCount = Number(runPhpInContainer(`
echo App\\Models\\NotificationDelivery::where('resource_type', 'appointment')
    ->where('resource_id', ${fixedApptId})
    ->where('event_type', 'appointment.reminder')
    ->count();
`));
        expect(deliveryCount).toBeGreaterThanOrEqual(1);

        // 3. Test Check In to Queue (assert QueueTicket persisted)
        await page.getByTestId('btnQuickViewCheckIn').click();
        await expect(page.getByTestId('quickViewSuccessAlert')).toContainText(/Checked in|queue/i, { timeout: 10000 });
        const queueTicketExists = Number(runPhpInContainer(`
echo App\\Models\\QueueTicket::withoutGlobalScopes()->where('appointment_id', ${fixedApptId})->count();
`));
        expect(queueTicketExists).toBeGreaterThanOrEqual(1);
        await page.getByRole('button', { name: 'Close appointment details' }).click();

        // 4. Open billed completed appointment -> inspect Billing & Payments tab + capture screenshot
        const billedChip = page.locator(`[data-appointment-id="${fixtures.billedApptAId}"]`).first();
        await billedChip.click();
        await expect(page.getByTestId('appointmentQuickViewModal')).toBeVisible();
        const [billingRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes(`/app/appointments/${fixtures.billedApptAId}/billing-summary`)),
            page.getByTestId('quickViewTabBilling').click(),
        ]);
        expect(billingRes.status()).toBe(200);
        await expect(page.getByTestId('quickViewBillingPanel')).toContainText('INV-S2-9101');
        await expect(page.getByTestId('quickViewBillingPanel')).toContainText('12,500.00');
        await expect(page.getByTestId('quickViewBillingPanel')).toContainText('7,500.00');
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice2_quickview_tabs.png` });

        // 5. Duplicate from QuickView More menu -> prefill modal, confirm Same-Day warning on targetDay -> switch to extraDay and create Open-Time appointment
        await page.getByTestId('btnQuickViewMore').click();
        await page.getByTestId('btnQuickViewDuplicate').click();
        await expect(page.getByTestId('appointment-editor-drawer')).toBeVisible();
        await expect(page.getByTestId('appointment-purpose-input')).toHaveValue('Porcelain Crown Cementation');

        await page.locator('#staffCreateAppointmentDate').fill(targetDay);
        await expect(page.getByTestId('sameDayPatientWarning')).toBeVisible({ timeout: 10000 });
        await page.locator('#staffCreateAppointmentDate').fill(extraDay);
        await page.getByTestId('schedulingTypeOpenTime').click();
        await page.getByTestId('appointment-purpose-input').fill('Follow-Up Bite Check');

        const [openCreateRes] = await Promise.all([
            page.waitForResponse((res) => res.url().endsWith('/app/appointments') && res.request().method() === 'POST'),
            page.locator('#staffCreateAppointmentSubmitBtn').click(),
        ]);
        expect(openCreateRes.status()).toBe(201);
        const openJson = (await openCreateRes.json()) as { appointment: { id: number; time_label: string; purpose: string } };
        expect(openJson.appointment.time_label).toBe('Open');
        expect(openJson.appointment.purpose).toBe('Follow-Up Bite Check');
        const dupOpenId = openJson.appointment.id;

        // 6a. Open-time appointments are not reschedulable (server rule OPEN_TIME_NOT_RESCHEDULABLE) -> UI must disable the control
        await page.goto(`/app/calendar?appointment_id=${dupOpenId}&date=${extraDay}`);
        await expect(page.getByTestId('appointmentQuickViewModal')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnQuickViewReschedule')).toBeDisabled();
        const openRescheduleStatus = await page.evaluate(async ({ id, day, token }) => {
            const res = await fetch(`/app/appointments/${id}/reschedule`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-TOKEN': token, 'X-Requested-With': 'XMLHttpRequest' },
                body: JSON.stringify({ appointment_day: day, scheduling_type: 'fixed_one_hour', selected_slot: '11:00:00', expected_revision: 1 }),
            });
            return res.status;
        }, { id: dupOpenId, day: rescheduleDay, token: await getCsrfToken(page) });
        expect(openRescheduleStatus).toBe(422);
        await page.getByRole('button', { name: 'Close appointment details' }).click();

        // 6b. Book a fixed-slot appointment, then Reschedule it to rescheduleDay 11:00 AM and Cancel it via modal
        const fixedForResched = await page.evaluate(async ({ pid, docId, day, token }) => {
            const res = await fetch('/app/appointments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-TOKEN': token, 'X-Requested-With': 'XMLHttpRequest' },
                body: JSON.stringify({ patient_id: pid, dentist_user_id: docId, appointment_day: day, scheduling_type: 'fixed_one_hour', selected_slot: '14:00:00', purpose: 'Bite Check', notes: null }),
            });
            const json = await res.json();
            return { status: res.status, id: json?.appointment?.id as number };
        }, { pid: fixtures.patientA1Id, docId: fixtures.devDoctorId, day: extraDay, token: await getCsrfToken(page) });
        expect(fixedForResched.status).toBe(201);
        const reschedId = fixedForResched.id;

        await page.goto(`/app/calendar?appointment_id=${reschedId}&date=${extraDay}`);
        await expect(page.getByTestId('appointmentQuickViewModal')).toBeVisible({ timeout: 10000 });
        await page.getByTestId('btnQuickViewReschedule').click();
        await expect(page.getByTestId('reschedule-mode-banner')).toBeVisible();
        await page.locator('#staffCreateAppointmentDate').fill(rescheduleDay);
        await page.locator('#staffCreateAppointmentTime').selectOption('11:00:00');
        await page.getByTestId('appointment-purpose-input').fill('Rescheduled Bite Check');

        const [reschedRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes(`/app/appointments/${reschedId}/reschedule`)),
            page.locator('#staffCreateAppointmentSubmitBtn').click(),
        ]);
        expect(reschedRes.status(), await reschedRes.text()).toBe(200);

        await page.goto(`/app/calendar?appointment_id=${reschedId}&date=${rescheduleDay}`);
        await expect(page.getByTestId('appointmentQuickViewModal')).toContainText('Rescheduled Bite Check', { timeout: 10000 });
        await page.getByTestId('btnQuickViewCancel').click();
        await page.getByTestId('selectCancellationReason').selectOption('patient_request');
        await page.getByTestId('inputCancellationNotes').fill('Verified cancel cycle');
        const [cancelRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes(`/app/appointments/${reschedId}/cancel`)),
            page.getByTestId('btnConfirmCancelModal').click(),
        ]);
        expect(cancelRes.status()).toBe(200);
        await page.getByRole('button', { name: 'Close appointment details' }).click();

        // 7. Mobile viewport (390x844): Day view card click -> Quick View drawer overlays sidebar cleanly without clipping
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`/app/calendar?date=${targetDay}`);
        // Mobile has no view tabs: open the month picker and tap the date to drill into Day view
        await page.getByTestId('mobileMonthDropdownToggle').click();
        await page.getByTestId('mobileMonthPickerDrawer').getByTestId(`mini-calendar-day-${targetDay}`).click();
        const mobileCard = page.getByTestId(`mobile-day-card-${fixtures.billedApptAId}`);
        await expect(mobileCard).toBeVisible({ timeout: 10000 });
        await mobileCard.click();
        const qv = page.getByTestId('appointmentQuickViewModal');
        await expect(qv).toBeVisible();
        const layoutCheck = await qv.evaluate((el) => {
            const panel = el.firstElementChild as HTMLElement | null;
            const rect = panel?.getBoundingClientRect();
            const zIndex = window.getComputedStyle(el).zIndex;
            return {
                width: rect?.width ?? 0,
                height: rect?.height ?? 0,
                zIndex: Number(zIndex) || 0,
            };
        });
        expect(layoutCheck.width).toBeLessThanOrEqual(390);
        expect(layoutCheck.height).toBeLessThanOrEqual(844);
        expect(layoutCheck.zIndex).toBeGreaterThanOrEqual(1100);
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice2_mobile_quickview.png` });

        expect(pageErrors).toEqual([]);
        expect(serverErrors).toEqual([]);
    });

    test('doctor role lock on create and Start Visit transition to /app/clinical/encounters/{visit}', async ({ page }) => {
        const pageErrors: string[] = [];
        const serverErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
            if (res.status() >= 500) {
                serverErrors.push(`${res.status()} ${res.url()}`);
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });

        await page.goto(`/app/calendar?date=${targetDay}`);
        await page.getByTestId('btnNewAppointment').click();
        await expect(page.locator('#staffCreateAppointmentDoctorId')).toBeDisabled();
        await expect(page.getByTestId('appointment-editor-drawer')).toContainText('Locked to Self');
        await page.getByTestId('appointment-editor-drawer').getByRole('button', { name: 'Close' }).click();

        // Deep-link directly to assigned confirmed doctorApptAId and start clinical encounter
        await page.goto(`/app/calendar?appointment_id=${fixtures.doctorApptAId}&date=${targetDay}`);
        await expect(page.getByTestId('btnQuickViewStartVisit')).toBeVisible({ timeout: 10000 });

        await Promise.all([
            page.waitForURL('**/app/clinical/encounters/*', { timeout: 15000 }),
            page.getByTestId('btnQuickViewStartVisit').click(),
        ]);

        await expect(page.locator('body')).toContainText('Endodontic Follow-Up Assessment', { timeout: 10000 });

        const dbState = JSON.parse(runPhpInContainer(`
$appt = App\\Models\\Appointment::withoutGlobalScopes()->find(${fixtures.doctorApptAId});
$visit = App\\Models\\PatientVisit::withoutGlobalScopes()->where('appointment_id', ${fixtures.doctorApptAId})->first();
echo json_encode(['status' => $appt?->status, 'visitStatus' => $visit?->status]);
`));
        expect(dbState.status).toBe('seated');
        expect(dbState.visitStatus).toBe('open');

        expect(pageErrors).toEqual([]);
        expect(serverErrors).toEqual([]);
    });

    test('Expired Clinic B read-only calendar + historical billing continuity and Starter Clinic C clean billing upgrade notice without 403 noise', async ({ page }) => {
        const pageErrors: string[] = [];
        const unexpectedErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));
        page.on('response', (res) => {
            if (res.status() >= 500 || (res.status() === 403 && res.url().includes('/billing-summary'))) {
                unexpectedErrors.push(`${res.status()} ${res.url()}`);
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/login');
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation', { timeout: 15000 });

        // 1. Switch to Expired Pro Clinic B
        await page.getByTestId('user-menu-button').click();
        await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fixtures.expiredTenantId)),
        ]);

        await page.goto(`/app/calendar?appointment_id=${fixtures.apptBId}&date=${targetDay}`);
        await expect(page.getByTestId('calendarReadOnlyBanner')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnNewAppointment')).toHaveCount(0);

        // Quick view shows historical appointment + Read-Only badge + hides write actions, yet allows Billing tab read
        await expect(page.getByTestId('appointmentQuickViewModal')).toBeVisible();
        await expect(page.getByTestId('quickViewReadOnlyBadge')).toBeVisible();
        await expect(page.getByTestId('btnQuickViewSendReminder')).toHaveCount(0);
        await expect(page.getByTestId('btnQuickViewCheckIn')).toHaveCount(0);
        await expect(page.getByTestId('btnQuickViewCancel')).toHaveCount(0);
        await expect(page.getByTestId('btnQuickViewReschedule')).toBeDisabled();

        await page.getByTestId('quickViewTabBilling').click();
        await expect(page.getByTestId('quickViewBillingPanel')).toContainText('INV-RO-7701', { timeout: 10000 });
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice2_clinicb_readonly_calendar.png` });
        await page.getByRole('button', { name: 'Close appointment details' }).click();

        // Direct API mutations return 403 SUBSCRIPTION_EXPIRED_READ_ONLY
        const csrfB = await getCsrfToken(page);
        const roStatuses = await page.evaluate(async ({ apptId, day, patId, docId, token }) => {
            const headers = {
                'Content-Type': 'application/json',
                Accept: 'application/json',
                'X-CSRF-TOKEN': token,
                'X-Requested-With': 'XMLHttpRequest',
            };
            const r1 = await fetch('/app/appointments', {
                method: 'POST',
                headers,
                body: JSON.stringify({
                    patient_id: patId,
                    dentist_user_id: docId,
                    appointment_day: day,
                    scheduling_type: 'open_time',
                }),
            });
            const r2 = await fetch(`/app/appointments/${apptId}/remind`, { method: 'POST', headers });
            return { createStatus: r1.status, remindStatus: r2.status };
        }, { apptId: fixtures.apptBId, day: targetDay, patId: fixtures.patientA1Id, docId: fixtures.devDoctorId, token: csrfB });
        expect(roStatuses.createStatus).toBe(403);
        expect(roStatuses.remindStatus).toBe(403);

        // 2. Switch to Starter Clinic C
        await page.getByTestId('user-menu-button').click();
        await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fixtures.starterTenantId)),
        ]);

        await page.goto(`/app/calendar?appointment_id=${fixtures.apptCId}&date=${targetDay}`);
        await expect(page.getByTestId('appointmentQuickViewModal')).toBeVisible({ timeout: 10000 });
        // Check-In is Pro Queue feature -> hidden on Starter
        await expect(page.getByTestId('btnQuickViewCheckIn')).toHaveCount(0);

        const [starterBillingRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes(`/app/appointments/${fixtures.apptCId}/billing-summary`)),
            page.getByTestId('quickViewTabBilling').click(),
        ]);
        expect(starterBillingRes.status()).toBe(200);
        await expect(page.getByTestId('quickViewBillingRestricted')).toBeVisible();
        await page.screenshot({ path: `${ARTIFACT_DIR}/after_slice2_clinicc_starter_billing_notice.png` });

        expect(pageErrors).toEqual([]);
        expect(unexpectedErrors).toEqual([]);
    });
});

