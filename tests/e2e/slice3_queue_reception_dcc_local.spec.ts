import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';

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

function bootstrapSlice3Fixtures(todayStr: string) {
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
        ],
        'subscription_version' => 1,
    ]
);

// Admin verifier user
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
foreach ([$devTenant, $expiredTenant] as $t) {
    App\\Models\\TenantMembership::updateOrCreate(
        ['tenant_id' => $t->id, 'user_id' => $adminVerifier->id],
        ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
    );
}

// Ensure dev.staff & dev.doctor exist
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
    foreach ([[$devTenant, $devBranch], [$expiredTenant, $expiredBranch]] as [$t, $b]) {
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
$devStaff = $users['staff'];
$devDoctor = $users['doctor'];

// Setup DentistProfile for devDoctor
$doctorProfile = App\\Models\\DentistProfile::withoutGlobalScopes()->where('tenant_id', $devTenant->id)->where('user_id', $devDoctor->id)->first();
if (! $doctorProfile) {
    $doctorProfile = App\\Models\\DentistProfile::create([
        'tenant_id' => $devTenant->id,
        'user_id' => $devDoctor->id,
        'license_number' => 'PRC-E2E-001',
        'specialization' => 'General & Cosmetic Dentistry',
        'can_prescribe' => true,
        'can_supervise' => true,
        'queue_status' => 'available',
    ]);
    $doctorProfile->verify($adminVerifier);
} else {
    $doctorProfile->update(['queue_status' => 'available']);
}

// Clean up today's active chair sessions and queue tickets for devTenant & devBranch
App\\Models\\DentistChairSession::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('branch_id', $devBranch->id)
    ->forceDelete();

App\\Models\\QueueTicket::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('branch_id', $devBranch->id)
    ->whereDate('queue_date', '${todayStr}')
    ->forceDelete();

// Helper to make test patient
$makePatient = function ($tenant, $branch, $chartNum, $first, $last, $phone) use ($crypto, $adminVerifier) {
    App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
        tenantId: (int) $tenant->id, tenantSlug: (string) $tenant->slug, tenantName: (string) $tenant->name,
        status: 'active', userId: 0, role: 'system'
    ));
    $p = App\\Models\\Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('chart_number', $chartNum)->first();
    if (! $p) {
        $p = new App\\Models\\Patient([
            'tenant_id' => $tenant->id,
            'chart_number' => $chartNum,
            'first_name' => $first,
            'last_name' => $last,
            'dob' => '1992-06-20',
            'gender' => 'male',
            'status' => 'active',
        ]);
        $phoneEnc = $crypto->encryptPhone($phone);
        $p->phone_ciphertext = $phoneEnc['ciphertext'];
        $p->phone_lookup_hmac = $phoneEnc['hmac'];
        $p->save();

        App\\Models\\PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $p->id,
            'branch_id' => $branch->id,
            'assigned_by_user_id' => $adminVerifier->id,
            'assigned_at' => now(),
        ]);
    }
    return $p;
};

// Create Patient 1 (Scheduled Appointment) and Patient 2 (Walk-in Intake)
$patient1 = $makePatient($devTenant, $devBranch, 'S3-PAT-001', 'Rodrigo', 'Duterte', '09171110001');
$patient2 = $makePatient($devTenant, $devBranch, 'S3-PAT-002', 'Leni', 'Robredo', '09171110002');

// Clean existing appointments for patient 1 today
$oldAppts = App\\Models\\Appointment::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('patient_id', $patient1->id)
    ->where('appointment_day', '${todayStr}')
    ->get();

foreach ($oldAppts as $oldA) {
    App\\Models\\PatientVisit::withoutGlobalScopes()->where('appointment_id', $oldA->id)->delete();
    $oldA->delete();
}

// Create 1 confirmed scheduled appointment for today at 10:00 AM
$appt1 = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patient1->id,
    'dentist_user_id' => $devDoctor->id,
    'scheduling_type' => 'fixed_one_hour',
    'purpose' => 'Crown & Bridge Assessment',
    'appointment_day' => '${todayStr}',
    'scheduled_start_at' => '${todayStr} 10:00:00',
    'scheduled_end_at' => '${todayStr} 11:00:00',
    'status' => 'confirmed',
    'revision' => 1,
    'booked_by_user_id' => $devStaff->id,
]);

App\\Context\\TenantContext::clear();
app(App\\Domains\\Subscription\\Contracts\\CapabilityResolver::class)->clearCache();

echo json_encode([
    'devTenantId' => $devTenant->id,
    'expiredTenantId' => $expiredTenant->id,
    'patient1Id' => $patient1->id,
    'patient2Id' => $patient2->id,
    'appt1Id' => $appt1->id,
    'devDoctorId' => $devDoctor->id,
]);
`;
    const out = runPhpInContainer(php);
    return JSON.parse(out) as {
        devTenantId: number;
        expiredTenantId: number;
        patient1Id: number;
        patient2Id: number;
        appt1Id: number;
        devDoctorId: number;
    };
}

test.describe('WS1 DENTRA V2 Slice 3: Reception Queue & Doctor Command Center E2E Parity', () => {
    test.setTimeout(120000);

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    let fixtures: ReturnType<typeof bootstrapSlice3Fixtures>;

    test.beforeAll(() => {
        fixtures = bootstrapSlice3Fixtures(todayStr);
    });

    test('End-to-End Reception check-in, thermal ticket modal, DCC call-next, seated operatory, workspace handoff, revert to waiting line, mobile responsive layout, and expired read-only gating', async ({ page }) => {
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

        // -------------------------------------------------------------
        // Step 1: Login as Staff -> Staff Reception Dashboard
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByTestId('dev-login-staff')).toBeVisible();
        await page.getByTestId('dev-login-staff').click();
        await page.waitForURL('**/app/foundation', { timeout: 15000 });

        await page.goto('/app/staff/dashboard');
        await page.waitForURL('**/app/staff/dashboard');

        // Verify KPI Cards & Heading
        await expect(page.getByText('Patients Waiting')).toBeVisible({ timeout: 10000 });
        await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Walk-in' })).toBeVisible();

        // Check in Patient 1 (Scheduled Appointment)
        const checkInBtn = page.getByRole('button', { name: 'Check In' }).first();
        await expect(checkInBtn).toBeVisible({ timeout: 10000 });

        const [checkInResponse] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/app/queue/tickets') && resp.status() === 201),
            checkInBtn.click(),
        ]);
        expect(checkInResponse.status()).toBe(201);
        const checkInData = await checkInResponse.json();
        expect(checkInData.success).toBe(true);
        expect(checkInData.queue_code).toBeTruthy();

        // Capture Reception Dashboard with Active Check-in
        await page.waitForTimeout(600);
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's3-01-reception-dashboard.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 2: Walk-In Intake -> Thermal Ticket Slip Modal
        // -------------------------------------------------------------
        // Select Patient 2 in Walk-In select box
        const patientSelect = page.getByTestId('walkin-patient-select');
        await expect(patientSelect).toBeVisible({ timeout: 10000 });
        await patientSelect.selectOption(String(fixtures.patient2Id));

        const [walkInResponse] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/app/queue/tickets') && resp.status() === 201),
            page.getByTestId('btnSubmitWalkIn').click(),
        ]);
        expect(walkInResponse.status()).toBe(201);
        const walkInData = await walkInResponse.json();
        expect(walkInData.success).toBe(true);

        // Verify Thermal Ticket Slip Modal is visible
        await expect(page.getByText('Queue Ticket Number')).toBeVisible({ timeout: 5000 });
        await expect(page.getByTestId('btn-print-ticket-slip')).toHaveText(/Print Ticket Slip/);
        await expect(page.getByTestId('btn-public-screen')).toHaveText(/Public Screen/);

        // Capture Thermal Ticket Modal screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's3-02-reception-thermal-slip.png'),
        });

        // Dismiss Modal with Done
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await expect(page.getByText('Queue Ticket Number')).not.toBeVisible();

        // -------------------------------------------------------------
        // Step 3: Switch to Doctor Session -> Doctor Command Center (DCC)
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByTestId('dev-login-doctor')).toBeVisible();
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });

        // Verify DCC Hero Elements
        await expect(page.getByText('Live Queue')).toBeVisible({ timeout: 10000 });
        await expect(page.getByText('NOW SERVING')).toBeVisible();
        await expect(page.getByText('NEXT IN QUEUE')).toBeVisible();

        // Test Doctor Availability Toggle
        const btnBreak = page.getByRole('button', { name: 'Break Time' });
        await expect(btnBreak).toBeVisible();
        const [breakRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/app/dentists/status') && resp.status() === 200),
            btnBreak.click(),
        ]);
        expect(breakRes.status()).toBe(200);

        // Switch back to Available
        const btnAvail = page.getByRole('button', { name: 'Available' });
        const [availRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/app/dentists/status') && resp.status() === 200),
            btnAvail.click(),
        ]);
        expect(availRes.status()).toBe(200);

        // -------------------------------------------------------------
        // Step 4: Doctor Calls Next Waiting Patient (Tier 1 Appointment)
        // -------------------------------------------------------------
        const callNextBtn = page.getByTestId('btnDccCallNext');
        await expect(callNextBtn).toBeVisible({ timeout: 10000 });

        const [callNextRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/app/queue/call-next') && resp.status() === 200),
            callNextBtn.click(),
        ]);
        expect(callNextRes.status()).toBe(200);
        const callNextData = await callNextRes.json();
        expect(callNextData.success).toBe(true);
        expect(callNextData.visit_id).toBeGreaterThan(0);

        // Patient Rodrigo Duterte should now be seated in NOW SERVING
        await expect(page.getByTestId('btnDccWorkspace')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnDccRevert')).toBeVisible();
        await expect(page.getByTestId('btnDccNoShow')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Rodrigo Duterte' })).toBeVisible();

        // Capture DCC Now Serving screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's3-03-dcc-now-serving.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 5: Open Consultation Workspace Modal
        // -------------------------------------------------------------
        // In CommandCenter.tsx, when visit_id exists, btnDccWorkspace is a Link to /app/clinical/encounters/:id.
        // If clicked directly without navigation, we can test either clicking or checking its href!
        const workspaceHref = await page.getByTestId('btnDccWorkspace').getAttribute('href');
        expect(workspaceHref).toContain(`/app/clinical/encounters/${callNextData.visit_id}`);

        // -------------------------------------------------------------
        // Step 6: Doctor Reverts Patient back to Queue (Chair Released)
        // -------------------------------------------------------------
        const revertBtn = page.getByTestId('btnDccRevert');
        await expect(revertBtn).toBeVisible();

        const [revertRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/revert') && resp.status() === 200),
            revertBtn.click(),
        ]);
        expect(revertRes.status()).toBe(200);

        // Wait for reload and verify chair is released
        await page.waitForTimeout(600);
        await expect(page.getByText('No Active Patient in Consultation')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnDccCallNext')).toBeVisible();

        // Capture DCC Reverted screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's3-04-dcc-reverted-queue.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 7: Mobile Responsive Viewport (390x844 iPhone 13/14 Pro)
        // -------------------------------------------------------------
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(400);

        await expect(page.getByText('Live Queue')).toBeVisible();
        await expect(page.getByTestId('btnDccCallNext')).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Appointments' })).toBeVisible();

        // Capture DCC Mobile layout
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's3-05-dcc-mobile-390.png'),
            fullPage: true,
        });

        // Restore desktop viewport
        await page.setViewportSize({ width: 1440, height: 900 });

        // -------------------------------------------------------------
        // Step 8: Expired Clinic B Read-Only Access
        // -------------------------------------------------------------
        await page.goto('/app/foundation');
        await page.waitForURL('**/app/foundation');

        const [switchRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fixtures.expiredTenantId)),
        ]);
        expect(switchRes.status()).toBeLessThan(400);

        // Navigate to DCC under expired clinic
        await page.goto('/app/dcc');
        await page.waitForURL('**/app/dcc');

        // Check for read-only banner
        await expect(page.getByText(/read-only mode/i)).toBeVisible({ timeout: 10000 });

        // Capture Expired Clinic B Read-Only DCC screenshot
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's3-06-clinicb-readonly-dcc.png'),
            fullPage: true,
        });

        // Verify zero uncaught errors
        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });
});
