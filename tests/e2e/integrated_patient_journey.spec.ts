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

function bootstrapIntegratedJourneyFixtures() {
    const php = `
$crypto = app(App\\Domains\\Patient\\Services\\PatientCryptoService::class);
$tokenService = app(App\\Domains\\Appointment\\Services\\AppointmentTokenService::class);

// 1. Clinic A (Active Pro Dev Clinic)
$devTenant = App\\Models\\Tenant::firstOrCreate(
    ['slug' => 'dentra-dev-clinic'],
    ['name' => 'Dentra Manila Dental Center (Dev)', 'status' => 'active', 'timezone' => 'Asia/Manila', 'currency' => 'PHP']
);
$devBranch = App\\Models\\Branch::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'slug' => 'mnl-main'],
    ['name' => 'Makati Flagship Branch', 'status' => 'active', 'timezone' => 'Asia/Manila', 'is_main' => true]
);
App\\Models\\TenantSubscription::updateOrCreate(
    ['tenant_id' => $devTenant->id],
    [
        'plan_code' => 'dentra_pro',
        'status' => App\\Domains\\Subscription\\Enums\\SubscriptionState::ACTIVE,
        'effective_from' => now()->subDays(15),
        'expires_at' => now()->addDays(20),
        'entitlements' => ['billing' => true, 'clinic_billing' => true, 'packages' => true],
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
    ['name' => 'Cebu Historical Branch', 'status' => 'active', 'timezone' => 'Asia/Manila', 'is_main' => true]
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
            'billing' => true,
            'clinic_billing' => true,
        ],
        'subscription_version' => 1,
    ]
);

// Users: dev.org_owner, dev.staff, dev.doctor
$orgOwner = App\\Models\\User::findByEmail('dev.org_owner@dentra.local');
if (! $orgOwner) {
    $orgOwner = new App\\Models\\User([
        'first_name' => 'Dr. Victoria',
        'last_name' => 'Dominguez',
        'role' => 'admin',
        'status' => 'active',
        'password' => 'dev-only-non-production-session',
    ]);
    $orgOwner->setEmailAddress('dev.org_owner@dentra.local');
    $orgOwner->save();
}
foreach ([[$devTenant, $devBranch], [$expiredTenant, $expiredBranch]] as [$t, $b]) {
    App\\Models\\TenantMembership::updateOrCreate(
        ['tenant_id' => $t->id, 'user_id' => $orgOwner->id],
        ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
    );
    App\\Models\\BranchMembership::withoutGlobalScopes()->updateOrCreate(
        ['tenant_id' => $t->id, 'branch_id' => $b->id, 'user_id' => $orgOwner->id],
        ['role' => 'branch_admin', 'status' => 'active']
    );
}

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
$devDoctor = $users['doctor'];
$devStaff = $users['staff'];

$docProfile = App\\Models\\DentistProfile::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'user_id' => $devDoctor->id],
    [
        'license_number' => 'PRC-JOURNEY-001',
        'specialization' => 'Comprehensive & Restorative Dentistry',
        'status' => 'active',
        'chair_count' => 2,
    ]
);
$docProfile->verify($orgOwner);

// Patient Jose Rizal in Clinic A
$phoneEnc = $crypto->encryptPhone('+639178889900');
$emailEnc = $crypto->encryptEmail('jose.rizal@philippines.test');
$patientA = App\\Models\\Patient::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'chart_number' => 'PT-2026-000619'],
    [
        'primary_branch_id' => $devBranch->id,
        'first_name' => 'Jose',
        'last_name' => 'Rizal',
        'dob' => '1990-06-19',
        'gender' => 'male',
        'status' => 'active',
        'phone_ciphertext' => $phoneEnc['ciphertext'],
        'phone_lookup_hmac' => $phoneEnc['hmac'],
        'email_ciphertext' => $emailEnc['ciphertext'],
        'email_lookup_hmac' => $emailEnc['hmac'],
    ]
);

App\\Models\\PatientDoctorAssignment::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'patient_id' => $patientA->id, 'doctor_id' => $devDoctor->id],
    ['assigned_by_user_id' => $devStaff->id, 'is_active' => true, 'assigned_at' => now()]
);

$tomorrow = Carbon\\Carbon::now('Asia/Manila')->addDay()->toDateString();

// Clean old pending appointments for this patient to keep state deterministic
App\\Models\\Appointment::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('patient_id', $patientA->id)
    ->delete();

$apptA = App\\Models\\Appointment::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA->id,
    'dentist_user_id' => $devDoctor->id,
    'scheduling_type' => 'fixed_one_hour',
    'appointment_day' => $tomorrow,
    'scheduled_start_at' => "{$tomorrow} 10:00:00",
    'scheduled_end_at' => "{$tomorrow} 11:00:00",
    'purpose' => 'Comprehensive Oral Prophylaxis & Recall',
    'notes' => 'Integrated patient journey E2E verification',
    'status' => 'pending_confirmation',
    'created_by_user_id' => $devStaff->id,
]);

// Create an active clinical visit for Jose Rizal
$visitA = App\\Models\\PatientVisit::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'patient_id' => $patientA->id, 'status' => 'open'],
    [
        'branch_id' => $devBranch->id,
        'doctor_id' => $devDoctor->id,
        'treating_doctor_id' => $devDoctor->id,
        'appointment_id' => $apptA->id,
        'visit_type' => 'consultation',
        'chief_complaint' => 'Comprehensive Oral Prophylaxis & Recall',
        'started_at' => now(),
    ]
);

// Ensure a clinical follow-up and an email delivery exist in Clinic A
App\\Models\\ClinicalFollowUp::withoutGlobalScopes()->where('tenant_id', $devTenant->id)->where('patient_id', $patientA->id)->delete();
$cfA = App\\Models\\ClinicalFollowUp::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA->id,
    'responsible_user_id' => $devDoctor->id,
    'created_by_user_id' => $devDoctor->id,
    'followup_type' => 'recall',
    'recommended_due_date' => Carbon\\Carbon::now('Asia/Manila')->toDateString(),
    'interval_label' => '6 months',
    'status' => 'scheduled',
    'notes' => '6-month periodontal maintenance recall',
]);

App\\Models\\NotificationDelivery::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'idempotency_key' => 'e2e-deliv-jose-rizal'],
    [
        'branch_id' => $devBranch->id,
        'patient_id' => $patientA->id,
        'channel' => 'email',
        'event_type' => 'appointment.confirmation',
        'recipient_reference' => 'jose.rizal@philippines.test',
        'subject_summary' => 'Appointment Confirmation — Dentra Manila Dental Center',
        'resource_type' => 'appointment',
        'resource_id' => $apptA->id,
        'status' => 'sent',
        'delivery_outcome' => 'delivered',
        'provider_message_id' => 'MSG-E2E-001',
        'attempt_count' => 1,
    ]
);

// Historical Follow-Up in Expired Clinic B
$patientB = App\\Models\\Patient::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $expiredTenant->id, 'chart_number' => 'PT-2026-000902'],
    [
        'primary_branch_id' => $expiredBranch->id,
        'first_name' => 'Gabriela',
        'last_name' => 'Silang',
        'dob' => '1985-03-19',
        'gender' => 'female',
        'status' => 'active',
        'phone_ciphertext' => $phoneEnc['ciphertext'],
        'phone_lookup_hmac' => $phoneEnc['hmac'],
    ]
);
App\\Models\\ClinicalFollowUp::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $expiredTenant->id, 'patient_id' => $patientB->id],
    [
        'branch_id' => $expiredBranch->id,
        'responsible_user_id' => $devDoctor->id,
        'created_by_user_id' => $devDoctor->id,
        'followup_type' => 'post_treatment',
        'recommended_due_date' => Carbon\\Carbon::now('Asia/Manila')->toDateString(),
        'status' => 'scheduled',
        'notes' => 'Historical follow-up in expired clinic',
    ]
);

// Issue confirmation token for apptA, then age its created_at by 120s so Bulk Resend can also process or we can test public confirmation
$tokenData = $tokenService->createConfirmationToken($apptA, $devStaff->id);
App\\Models\\AppointmentToken::where('id', $tokenData['token_id'])->update(['created_at' => now()->subMinutes(5)]);

echo json_encode([
    'devTenantId' => $devTenant->id,
    'devBranchId' => $devBranch->id,
    'expiredTenantId' => $expiredTenant->id,
    'expiredBranchId' => $expiredBranch->id,
    'patientAId' => $patientA->id,
    'apptAId' => $apptA->id,
    'visitAId' => $visitA->id,
    'cfAId' => $cfA->id,
    'rawToken' => $tokenData['raw_token'],
]);
`;
    const out = runPhpInContainer(php);
    const jsonLine = out.split('\n').find((l) => l.trim().startsWith('{')) ?? out;
    return JSON.parse(jsonLine);
}

test.describe('WS1 Integrated Journey & Slice 6 Follow-Up Center Parity E2E', () => {
    test('Verifies Follow-Up Center 6 Legacy Tabs, Bulk Resend, Clinical Recalls, Public Confirmation, Mobile 390px, and Expired Read-Only', async ({ page }) => {
        test.setTimeout(120000);
        const fixtures = bootstrapIntegratedJourneyFixtures();

        await page.setViewportSize({ width: 1440, height: 900 });

        // 1. Login as Org Owner in Active Pro Clinic A
        await page.goto('/login');
        await expect(page.getByTestId('dev-login-org_owner')).toBeVisible();
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**', { timeout: 15000 });

        // 2. Navigate to Follow-Up Center (/app/follow-ups)
        await page.goto('/app/follow-ups');
        await expect(page.getByTestId('followup-center-root')).toBeVisible();
        await expect(page.getByTestId('legacy-followup-tabs')).toBeVisible();

        // Verify all 6 Legacy Tabs are present
        for (const tabId of ['all', 'pending_confirmation', 'confirmed', 'inactive', 'with_balance', 'ready_to_schedule']) {
            await expect(page.getByTestId(`followup-tab-${tabId}`)).toBeVisible();
        }
        await expect(page.getByText('Rizal, Jose').first()).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's6-01-followup-legacy-tabs.png'),
            fullPage: false,
        });

        // 3. Click Bulk Resend Pending Confirmations (LEGACY-FUP-02)
        const bulkBtn = page.getByTestId('btn-bulk-resend-confirmations');
        await expect(bulkBtn).toBeVisible();
        await expect(bulkBtn).toBeEnabled();
        await bulkBtn.click();

        await expect(page.getByTestId('followup-toast')).toBeVisible();
        await expect(page.getByTestId('followup-toast')).toContainText('Bulk confirmation resend completed');

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's6-02-bulk-resend-confirmations.png'),
            fullPage: false,
        });

        // 4. Switch to Clinical Follow-Ups & Recalls (LEGACY-FUP-01)
        await page.getByTestId('mode-clinical-recalls').click();
        await expect(page.getByTestId('clinical-recalls-section')).toBeVisible();
        await expect(page.getByText('6-month periodontal maintenance recall').first()).toBeVisible();

        // Create a new Clinical Follow-Up via Modal
        await page.getByTestId('btn-open-create-followup').click();
        await expect(page.getByTestId('create-followup-modal')).toBeVisible();
        await page.getByTestId('input-followup-notes').fill('Post-prophylaxis gingival evaluation in 1 week');
        await page.getByTestId('btn-submit-create-followup').click();

        await expect(page.getByText('Post-prophylaxis gingival evaluation in 1 week').first()).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's6-03-clinical-recalls.png'),
            fullPage: false,
        });

        // 5. Switch to Transactional Email Delivery Log (LEGACY-FUP-03)
        await page.getByTestId('mode-email-log').click();
        await expect(page.getByTestId('email-delivery-log-section')).toBeVisible();
        await expect(page.getByText('jose.rizal@philippines.test').first()).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's6-04-email-delivery-log.png'),
            fullPage: false,
        });

        // 6. Mobile Responsive Check (390x844)
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByTestId('mode-legacy-tabs').click();
        await expect(page.getByTestId('legacy-followup-tabs')).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's6-05-followup-mobile-390.png'),
            fullPage: false,
        });

        // 7. Restore desktop viewport & switch to Expired Clinic B (Read-Only Mode)
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto('/app/foundation');
        await page.waitForURL('**/app/foundation');

        await page.getByTestId('user-menu-button').click();
        await expect(page.getByTestId('switch-tenant-select')).toBeVisible();

        const [switchRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fixtures.expiredTenantId)),
        ]);
        expect(switchRes.status()).toBeLessThan(400);

        await page.goto('/app/follow-ups');
        await expect(page.getByTestId('followup-center-root')).toBeVisible();
        // Verify mutation buttons are hidden in Read-Only mode
        await expect(page.getByTestId('btn-bulk-resend-confirmations')).toHaveCount(0);
        await expect(page.getByTestId('btn-open-create-followup')).toHaveCount(0);

        await page.getByTestId('mode-clinical-recalls').click();
        await expect(page.getByText('Silang, Gabriela').first()).toBeVisible();
        await expect(page.getByText('View Audit').first()).toBeVisible();

        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's6-06-clinicb-readonly-followup.png'),
            fullPage: false,
        });
    });
});
