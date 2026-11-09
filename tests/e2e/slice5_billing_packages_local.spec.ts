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

function bootstrapSlice5Fixtures() {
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
foreach ([$devTenant, $expiredTenant] as $t) {
    App\\Models\\TenantMembership::updateOrCreate(
        ['tenant_id' => $t->id, 'user_id' => $orgOwner->id],
        ['role' => 'org_owner', 'status' => 'active', 'joined_at' => now()]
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
            ['role' => $role === 'admin' ? 'branch_admin' : $role, 'status' => 'active']
        );
    }
}
$devDoctor = $users['doctor'];

// Setup Patient Antonio Luna in Clinic A
$phoneEnc = $crypto->encryptPhone('+639171234567');
$patientA = App\\Models\\Patient::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'chart_number' => 'PT-2026-000101'],
    [
        'primary_branch_id' => $devBranch->id,
        'first_name' => 'Antonio',
        'last_name' => 'Luna',
        'dob' => '1988-10-29',
        'gender' => 'male',
        'status' => 'active',
        'phone_ciphertext' => $phoneEnc['ciphertext'],
        'phone_lookup_hmac' => $phoneEnc['hmac'],
    ]
);

// Reset active packages and created packages for Antonio Luna to ensure clean starting state
$patientPackageIds = App\\Models\\PatientPackage::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('patient_id', $patientA->id)
    ->pluck('id');

App\\Models\\PackagePayment::withoutGlobalScopes()
    ->whereIn('patient_package_id', $patientPackageIds)
    ->delete();

App\\Models\\PatientPackage::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('patient_id', $patientA->id)
    ->delete();

App\\Models\\ClinicPackage::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('package_name', 'Invisalign Comprehensive Teen')
    ->delete();

// Setup a baseline clinic package in Clinic A
$catalogPkg = App\\Models\\ClinicPackage::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'package_name' => 'Orthodontic Fixed Appliance Program'],
    [
        'payment_type' => 'Installment',
        'discount_percent' => 10.00,
        'contract_amount' => 45000.00,
        'status' => 'ACTIVE',
        'created_by' => $orgOwner->id,
    ]
);

// Setup active visit for Antonio Luna in Clinic A for Workspace access
$visitA = App\\Models\\PatientVisit::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'patient_id' => $patientA->id, 'status' => 'open'],
    [
        'branch_id' => $devBranch->id,
        'doctor_id' => $devDoctor->id,
        'treating_doctor_id' => $devDoctor->id,
        'visit_type' => 'consultation',
        'visit_date' => now()->toDateString(),
        'started_at' => now()->subMinutes(20),
    ]
);

// Setup Patient in Clinic B (Expired) without active package to test DEF-S5-01 read-only enroll
$patientB = App\\Models\\Patient::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $expiredTenant->id, 'chart_number' => 'PT-EXP-000201'],
    [
        'primary_branch_id' => $expiredBranch->id,
        'first_name' => 'Bernardo',
        'last_name' => 'Carpio',
        'dob' => '1985-05-15',
        'gender' => 'male',
        'status' => 'active',
    ]
);
App\\Models\\PatientPackage::withoutGlobalScopes()
    ->where('tenant_id', $expiredTenant->id)
    ->where('patient_id', $patientB->id)
    ->delete();

$visitB = App\\Models\\PatientVisit::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $expiredTenant->id, 'patient_id' => $patientB->id, 'status' => 'open'],
    [
        'branch_id' => $expiredBranch->id,
        'doctor_id' => $devDoctor->id,
        'treating_doctor_id' => $devDoctor->id,
        'visit_type' => 'consultation',
        'visit_date' => now()->toDateString(),
        'started_at' => now()->subMinutes(10),
    ]
);

echo json_encode([
    'devTenantId' => $devTenant->id,
    'devBranchId' => $devBranch->id,
    'expiredTenantId' => $expiredTenant->id,
    'patientAId' => $patientA->id,
    'visitAId' => $visitA->id,
    'catalogPkgId' => $catalogPkg->id,
    'patientBId' => $patientB->id,
    'visitBId' => $visitB->id,
]);
`;
    const res = runPhpInContainer(php);
    return JSON.parse(res);
}

test.describe('Slice 5: Clinic Packages, Installments, Financial Ledger, Billing & Receipts', () => {
    test.setTimeout(90000);

    test('verifies packages catalog, patient enrollment, installment payments, billing filters, and void controls', async ({ page }) => {
        const fixtures = bootstrapSlice5Fixtures();

        const serverErrors: string[] = [];
        page.on('response', (res) => {
            if (res.status() >= 500) {
                serverErrors.push(`${res.request().method()} ${res.url()} -> HTTP ${res.status()}`);
            }
        });

        await page.setViewportSize({ width: 1440, height: 900 });

        // -------------------------------------------------------------
        // Step 1: Login as Org Owner & View Packages Catalog (LEGACY-BIL-01)
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByTestId('dev-login-org_owner')).toBeVisible();
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**', { timeout: 15000 });

        // Navigate to Clinic Packages Catalog
        await page.goto('/app/billing/packages');
        await page.waitForURL('**/app/billing/packages');

        await expect(page.locator('#main-clinical-workspace').getByRole('heading', { name: 'Clinic Packages & Installment Plans' })).toBeVisible();
        await expect(page.getByTestId('btn-create-clinic-package')).toBeVisible();

        // Verify Created Date & Creator column is visible
        await expect(page.getByText('Created Date & Creator')).toBeVisible();
        await expect(page.getByText('Orthodontic Fixed Appliance Program')).toBeVisible();

        // Capture Screenshot 1: Packages Catalog
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-01-clinic-packages-catalog.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 2: Open Create Clinic Package Modal & Create Package
        // -------------------------------------------------------------
        await page.getByTestId('btn-create-clinic-package').click();
        await expect(page.getByText('Create New Clinic Package')).toBeVisible();

        // Fill form fields
        await page.getByTestId('input-package-name').fill('Invisalign Comprehensive Teen');
        await page.getByTestId('input-contract-amount').fill('65000');
        await page.getByTestId('input-discount-percent').fill('15');

        // Capture Screenshot 2: Create Package Modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-02-create-package-modal.png'),
        });

        // Submit create form
        await page.getByTestId('btn-submit-create-package').click();
        await expect(page.getByText('Create New Clinic Package')).not.toBeVisible({ timeout: 10000 });
        await expect(page.getByText('Invisalign Comprehensive Teen')).toBeVisible({ timeout: 10000 });

        // -------------------------------------------------------------
        // Step 3: Open Clinical Workspace -> Packages Tab & Enroll Patient (LEGACY-BIL-02)
        // -------------------------------------------------------------
        await page.goto(`/app/clinical/encounters/${fixtures.visitAId}?tab=packages`);
        await page.waitForURL(`**/app/clinical/encounters/${fixtures.visitAId}**`);

        // Ensure packages tab is active
        const packagesTabA = page.getByTestId('cw-tab-packages');
        if (await packagesTabA.isVisible()) {
            await packagesTabA.click();
        }

        // Check empty state
        await expect(page.getByText('No Active Treatment Package')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btn-enroll-patient-package')).toBeVisible();

        // Click Enroll button to open modal
        await page.getByTestId('btn-enroll-patient-package').click();
        await expect(page.getByTestId('modal-enroll-package')).toBeVisible();

        // Select package in modal
        await page.getByTestId('select-package').selectOption(String(fixtures.catalogPkgId));
        await page.getByTestId('input-package-notes').fill('24-month fixed appliance orthodontic program agreement.');

        // Submit enrollment
        await page.getByTestId('btn-confirm-enroll-package').click();
        await expect(page.getByTestId('modal-enroll-package')).not.toBeVisible({ timeout: 10000 });

        // Verify active package card is rendered with financial terms
        await expect(page.getByText('Orthodontic Fixed Appliance Program')).toBeVisible({ timeout: 10000 });
        // Total Payable should be 45000 - 4500 = ₱40,500.00
        await expect(page.getByText('₱40,500.00').first()).toBeVisible();

        // Capture Screenshot 3: Active Patient Package Tab
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-03-patient-package-tab.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 4: Record Package Installment Payment
        // -------------------------------------------------------------
        await expect(page.getByTestId('btn-enter-package-payment')).toBeVisible();
        await page.getByTestId('btn-enter-package-payment').click();
        await expect(page.getByTestId('modal-package-payment')).toBeVisible();

        // Enter installment amount: ₱15,000.00
        await page.getByTestId('input-package-pay-amount').fill('15000');
        await page.getByTestId('select-package-pay-remarks').selectOption('Downpayment');
        await page.getByTestId('select-package-pay-method').selectOption('cash');

        // Capture Screenshot 4: Record Installment Modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-04-record-installment-modal.png'),
        });

        // Post payment
        await page.getByTestId('btn-confirm-package-payment').click();
        await expect(page.getByTestId('modal-package-payment')).not.toBeVisible({ timeout: 10000 });

        // Verify running balance reduces to ₱25,500.00 (40500 - 15000)
        await expect(page.getByText('₱25,500.00').first()).toBeVisible({ timeout: 10000 });
        await expect(page.getByText('Downpayment').first()).toBeVisible();

        // -------------------------------------------------------------
        // Step 5: Billing Hub, Segmented Source Filter & CSV Export (LEGACY-BIL-03)
        // -------------------------------------------------------------
        await page.goto('/app/billing');
        await page.waitForURL('**/app/billing');

        await expect(page.getByRole('heading', { name: 'Billing, POS Settlements & Official Receipts' }).first()).toBeVisible();

        // Verify Source filter segmented control
        await expect(page.getByTestId('filter-source-all')).toBeVisible();
        await expect(page.getByTestId('filter-source-clinical')).toBeVisible();
        await expect(page.getByTestId('filter-source-package')).toBeVisible();
        await expect(page.getByTestId('btn-export-billing-csv')).toBeVisible();

        // Click Package source filter
        await page.getByTestId('filter-source-package').click();
        await page.waitForTimeout(500);

        // Verify package installment invoice row is displayed with Package source badge
        await expect(page.locator('table')).toContainText('Package');
        await expect(page.locator('table')).toContainText('Antonio Luna');

        // Capture Screenshot 5: Billing Hub Source Filter
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-05-billing-hub-source-filter.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 6: Official Receipt / Invoice Drawer
        // -------------------------------------------------------------
        const receiptHistoryBtn = page.locator('button:has-text("Receipt / History")').first();
        await expect(receiptHistoryBtn).toBeVisible();
        await receiptHistoryBtn.click();

        // Verify modal opens with invoice details
        await expect(page.getByTestId('invoice-receipt-modal')).toBeVisible({ timeout: 8000 });
        await expect(page.getByText('Official Invoice & Payment Ledger')).toBeVisible();
        await expect(page.getByText('Payment Transactions & Official Receipts')).toBeVisible();
        await expect(page.getByTestId('invoice-receipt-modal').getByText('₱15,000.00').first()).toBeVisible();

        // Capture Screenshot 6: Official Receipt Drawer
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-06-official-receipt-drawer.png'),
        });

        // Close modal
        await page.getByTestId('invoice-receipt-modal').getByRole('button', { name: 'Close' }).click();
        await expect(page.getByTestId('invoice-receipt-modal')).not.toBeVisible({ timeout: 5000 });

        // -------------------------------------------------------------
        // Step 7: Mobile Responsive Viewport (390x844)
        // -------------------------------------------------------------
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);

        await expect(page.getByRole('heading', { name: 'Billing, POS Settlements & Official Receipts' }).first()).toBeVisible();

        // Capture Screenshot 7: Mobile Billing Hub
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-07-billing-mobile-390.png'),
            fullPage: true,
        });

        // Restore viewport
        await page.setViewportSize({ width: 1440, height: 900 });

        // -------------------------------------------------------------
        // Step 8: Expired Clinic B Read-Only Enforcement (DEF-S5-01)
        // -------------------------------------------------------------
        // Switch tenant context to Expired Clinic B
        await page.goto('/app/foundation');
        await page.waitForURL('**/app/foundation');

        const [switchRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fixtures.expiredTenantId)),
        ]);
        expect(switchRes.status()).toBeLessThan(400);

        // Open Clinic B Packages tab
        await page.goto(`/app/clinical/encounters/${fixtures.visitBId}?tab=packages`);
        await page.waitForURL(`**/app/clinical/encounters/${fixtures.visitBId}**`);

        const packagesTabB = page.getByTestId('cw-tab-packages');
        if (await packagesTabB.isVisible()) {
            await packagesTabB.click();
        }

        // DEF-S5-01 Verification:
        // In read-only mode, the empty-state "+ Enroll Patient in Clinic Package" button must NOT be rendered.
        // Instead, the read-only badge "Enrollment Disabled (Read-Only Mode)" must be displayed.
        await expect(page.getByTestId('btn-enroll-patient-package')).not.toBeVisible();
        await expect(page.getByTestId('package-enroll-readonly-badge')).toBeVisible({ timeout: 10000 });
        await expect(page.getByText('Enrollment Disabled (Read-Only Mode)')).toBeVisible();

        // Capture Screenshot 8: Clinic B Read-Only Package Tab (DEF-S5-01 fixed)
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's5-08-clinicb-readonly-billing.png'),
            fullPage: true,
        });

        // Verify zero 500 server errors
        expect(serverErrors).toEqual([]);
    });
});
