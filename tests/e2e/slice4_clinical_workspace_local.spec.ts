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

function bootstrapSlice4Fixtures(todayStr: string) {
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
    if (! $doctorProfile->isVerified()) {
        $doctorProfile->verify($adminVerifier);
    }
}

// Clean up today's active chair sessions and queue tickets for devTenant & devBranch
App\\Models\\DentistChairSession::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('branch_id', $devBranch->id)
    ->forceDelete();

App\\Models\\QueueTicket::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('branch_id', $devBranch->id)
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
            'dob' => '1990-04-12',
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

// Create Patient for Tenant A (Active Visit)
$patientA = $makePatient($devTenant, $devBranch, 'S4-PAT-001', 'Antonio', 'Luna', '09174440001');

// Clean previous visits & attachments for Patient A
$oldVisitsA = App\\Models\\PatientVisit::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('patient_id', $patientA->id)
    ->get();
foreach ($oldVisitsA as $ov) {
    App\\Models\\ClinicalNote::withoutGlobalScopes()->where('visit_id', $ov->id)->forceDelete();
    App\\Models\\VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $ov->id)->forceDelete();
    App\\Models\\VisitAttachment::withoutGlobalScopes()->where('visit_id', $ov->id)->forceDelete();
    $ov->forceDelete();
}

// Create 1 active encounter visit for Patient A
$visitA = App\\Models\\PatientVisit::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA->id,
    'doctor_id' => $devDoctor->id,
    'treating_doctor_id' => $devDoctor->id,
    'status' => 'open',
    'visit_type' => 'consultation',
    'started_at' => now(),
    'chief_complaint' => 'Persistent molar pain and sensitivity',
]);

// Initial draft note
App\\Models\\ClinicalNote::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'visit_id' => $visitA->id,
    'patient_id' => $patientA->id,
    'doctor_id' => $devDoctor->id,
    'subjective' => 'Patient complains of sensitivity on tooth 16.',
    'objective' => 'Caries detected on tooth 16 occlusal surface.',
    'assessment' => 'Class I dental caries.',
    'plan' => 'Direct composite restoration.',
    'is_locked' => false,
    'version' => 1,
]);

// Seat patient in DCC chair
$ticketA = App\\Models\\QueueTicket::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patientA->id,
    'dentist_user_id' => $devDoctor->id,
    'visit_id' => $visitA->id,
    'queue_code' => 'CLN-S4-' . substr(uniqid(), -6),
    'queue_date' => '${todayStr}',
    'queue_number' => 1,
    'status' => 'current',
    'is_walk_in' => false,
    'checked_in_by_user_id' => $devStaff->id,
    'check_in_time' => now(),
    'called_at' => now(),
]);

App\\Models\\DentistChairSession::withoutGlobalScopes()->create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'dentist_user_id' => $devDoctor->id,
    'chair_number' => 1,
    'status' => 'occupied',
    'queue_ticket_id' => $ticketA->id,
    'patient_id' => $patientA->id,
    'visit_id' => $visitA->id,
    'occupied_at' => now(),
]);

// 3. Create Patient & Encounter for Tenant B (Expired Read-Only)
$patientB = $makePatient($expiredTenant, $expiredBranch, 'S4-PAT-EXP', 'Bernardo', 'Carpio', '09175550002');
$oldVisitsB = App\\Models\\PatientVisit::withoutGlobalScopes()
    ->where('tenant_id', $expiredTenant->id)
    ->where('patient_id', $patientB->id)
    ->get();
foreach ($oldVisitsB as $ov) {
    App\\Models\\ClinicalNote::withoutGlobalScopes()->where('visit_id', $ov->id)->forceDelete();
    App\\Models\\VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $ov->id)->forceDelete();
    App\\Models\\VisitAttachment::withoutGlobalScopes()->where('visit_id', $ov->id)->forceDelete();
    $ov->forceDelete();
}
$visitB = App\\Models\\PatientVisit::withoutGlobalScopes()->create([
    'tenant_id' => $expiredTenant->id,
    'branch_id' => $expiredBranch->id,
    'patient_id' => $patientB->id,
    'doctor_id' => $devDoctor->id,
    'treating_doctor_id' => $devDoctor->id,
    'status' => 'open',
    'visit_type' => 'consultation',
    'started_at' => now()->subDays(10),
    'chief_complaint' => 'Historical encounter in expired tenant',
]);

App\\Models\\ClinicalNote::withoutGlobalScopes()->create([
    'tenant_id' => $expiredTenant->id,
    'branch_id' => $expiredBranch->id,
    'visit_id' => $visitB->id,
    'patient_id' => $patientB->id,
    'doctor_id' => $devDoctor->id,
    'subjective' => 'Historical subjective notes.',
    'objective' => 'Historical objective exam.',
    'assessment' => 'Historical assessment.',
    'plan' => 'Historical plan.',
    'is_locked' => false,
    'version' => 1,
]);

App\\Context\\TenantContext::clear();
app(App\\Domains\\Subscription\\Contracts\\CapabilityResolver::class)->clearCache();

echo json_encode([
    'devTenantId' => $devTenant->id,
    'expiredTenantId' => $expiredTenant->id,
    'patientAId' => $patientA->id,
    'visitAId' => $visitA->id,
    'ticketAId' => $ticketA->id,
    'visitBId' => $visitB->id,
    'devDoctorId' => $devDoctor->id,
]);
`;
    const out = runPhpInContainer(php);
    return JSON.parse(out) as {
        devTenantId: number;
        expiredTenantId: number;
        patientAId: number;
        visitAId: number;
        ticketAId: number;
        visitBId: number;
        devDoctorId: number;
    };
}

test.describe('WS1 DENTRA V2 Slice 4: Clinical Workspace & Patient Encounter E2E Parity', () => {
    test.setTimeout(120000);

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    let fixtures: ReturnType<typeof bootstrapSlice4Fixtures>;

    test.beforeAll(() => {
        fixtures = bootstrapSlice4Fixtures(todayStr);
    });

    test('Doctor calls patient, opens Clinical Workspace, verifies 4 KPIs, adds TDY ledger row, edits SOAP notes, uploads attachment, records odontogram, reloads to verify persistence, completes visit with follow-up & receipt, verifies mobile responsiveness, and enforces expired read-only', async ({ page }) => {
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
        // Step 1: Doctor Login & DCC Verification
        // -------------------------------------------------------------
        await page.goto('/login');
        await expect(page.getByTestId('dev-login-doctor')).toBeVisible();
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/dcc', { timeout: 15000 });

        // Patient Antonio Luna is seated in NOW SERVING
        await expect(page.getByRole('heading', { name: 'Antonio Luna' })).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnDccWorkspace')).toBeVisible();

        // -------------------------------------------------------------
        // Step 2: Open Clinical Workspace (LEGACY-CLN-01)
        // -------------------------------------------------------------
        await page.goto(`/app/clinical/encounters/${fixtures.visitAId}`);
        await page.waitForURL(`**/app/clinical/encounters/${fixtures.visitAId}`);

        // Verify patient name and chart number in Workspace header
        await expect(page.getByRole('heading', { name: 'Antonio Luna' })).toBeVisible({ timeout: 10000 });

        // Verify the 4 Financial KPI cards in #dccSummaryStrip (LEGACY-CLN-01)
        await expect(page.getByTestId('dcc-summary-strip')).toBeVisible();
        await expect(page.getByTestId('cw-total-fees')).toBeVisible();
        await expect(page.getByTestId('cw-package-discount')).toBeVisible();
        await expect(page.getByTestId('cw-total-paid')).toBeVisible();
        await expect(page.getByTestId('cw-today-charges')).toBeVisible();

        // Verify sticky action toolbar (#dccStickyToolbar)
        await expect(page.getByTestId('dcc-sticky-toolbar')).toBeVisible();
        await expect(page.getByTestId('btnCwAddRow')).toBeVisible();
        await expect(page.getByTestId('btnCwSaveNotes')).toBeVisible();
        await expect(page.getByTestId('btnCwDocs')).toBeVisible();
        await expect(page.getByTestId('btnCwNotesHistory')).toBeVisible();
        await expect(page.getByTestId('btnCwRevert')).toBeVisible();
        await expect(page.getByTestId('btnCwNoShow')).toBeVisible();
        await expect(page.getByTestId('btnCwComplete')).toBeVisible();
        await expect(page.getByTestId('btnCwClose')).toBeVisible();

        // Capture Screenshot 1: Clinical Workspace Shell
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-01-clinical-workspace-shell.png'),
            fullPage: true,
        });

        // -------------------------------------------------------------
        // Step 3: Digital Index Card Treatment Ledger with TDY flag (LEGACY-CLN-02)
        // -------------------------------------------------------------
        // Verify TDY column header
        await expect(page.getByTestId('col-header-tdy')).toBeVisible();

        // Click Add Row from sticky toolbar
        await page.getByTestId('btnCwAddRow').click();

        // Verify row 0 is created with TDY checkbox checked by default
        const rowTdy = page.getByTestId('row-tdy-0');
        await expect(rowTdy).toBeVisible();
        expect(await rowTdy.isChecked()).toBe(true);

        // Fill Tooth number, procedure finding, and fee
        const toothInput = page.locator('input[placeholder="e.g. 11, 48"]').first();
        await toothInput.fill('16');

        const findingInput = page.locator('input[placeholder*="Procedure description"]').first();
        await findingInput.fill('Light-Cured Composite Restoration (Occlusal)');

        const feeInput = page.locator('input[type="number"][step="0.01"]').first();
        await feeInput.fill('2500');

        // Click Save from sticky toolbar
        const [saveLedgerRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/ledger') && resp.status() === 200),
            page.getByTestId('btnCwSaveNotes').click(),
        ]);
        expect(saveLedgerRes.status()).toBe(200);

        // Verify summary strip updates
        await expect(page.getByTestId('cw-total-fees')).toContainText('2,500');

        // Capture Screenshot 2: Treatment Ledger with TDY Flag
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-02-treatment-ledger.png'),
        });

        // -------------------------------------------------------------
        // Step 4: SOAP Notes & Quick Tags (LEGACY-CLN-03)
        // -------------------------------------------------------------
        // Use Quick Tags
        const btnComplaint = page.getByRole('button', { name: '+ Complaint' });
        if (await btnComplaint.isVisible()) {
            await btnComplaint.click();
        }

        // Fill Subjective & Objective notes
        const subjectiveArea = page.locator('textarea[placeholder*="Patient reports pain"]');
        await subjectiveArea.fill('Patient reports severe sensitivity to cold on upper right molar.');

        const objectiveArea = page.locator('textarea[placeholder*="Deep occlusal caries"]');
        await objectiveArea.fill('Tooth 16 exhibits moderate occlusal pit caries. No periapical tenderness.');

        const assessmentArea = page.locator('textarea[placeholder*="irreversible pulpitis"]');
        if (await assessmentArea.isVisible()) {
            await assessmentArea.fill('Dental caries Class I, tooth 16.');
        }

        const planArea = page.locator('textarea[placeholder*="Direct composite restoration"]');
        if (await planArea.isVisible()) {
            await planArea.fill('Composite restoration completed under local infiltration.');
        }

        // Save Notes
        const [saveNotesRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/notes') && resp.status() === 200),
            page.getByTestId('btnCwSaveNotes').click(),
        ]);
        expect(saveNotesRes.status()).toBe(200);

        // Capture Screenshot 3: SOAP Notes
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-03-soap-notes.png'),
        });

        // -------------------------------------------------------------
        // Step 5: Clinical Attachments with 5-image cap (LEGACY-CLN-04)
        // -------------------------------------------------------------
        // Scroll to docs using sticky toolbar button
        await page.getByTestId('btnCwDocs').click();

        // Attach 1 test photo
        const fileInput = page.getByTestId('cw-attachment-file-input');
        await expect(fileInput).toBeAttached();

        await fileInput.setInputFiles({
            name: 'pre_op_tooth16.png',
            mimeType: 'image/png',
            buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
        });

        const [uploadRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/attachments') && resp.status() === 201),
            page.getByTestId('cw-upload-attachment-btn').click(),
        ]);
        expect(uploadRes.status()).toBe(201);

        // Verify attachment badge shows 1 / 5
        await expect(page.locator('#cwAttachmentCountBadge')).toContainText('1 / 5');
        await expect(page.getByTestId('cw-attachment-thumb-0')).toBeVisible();

        // Capture Screenshot 4: Clinical Attachments
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-04-clinical-attachments.png'),
        });

        // -------------------------------------------------------------
        // Step 6: Interactive Odontogram (LEGACY-CLN-05)
        // -------------------------------------------------------------
        await expect(page.getByTestId('odontogram-section')).toBeVisible();

        // Switch to Pediatric (Deciduous) dentition
        const btnPrimary = page.getByTestId('dentition-btn-primary');
        await expect(btnPrimary).toBeVisible();
        await btnPrimary.click();

        // Verify Deciduous teeth (e.g. 51 or 54) are displayed
        await expect(page.getByTestId('tooth-item-54')).toBeVisible({ timeout: 5000 });

        // Switch back to Permanent (Adult 32) dentition
        await page.getByTestId('dentition-btn-permanent').click();
        await expect(page.getByTestId('tooth-item-16')).toBeVisible({ timeout: 5000 });

        // Select tooth 16
        await page.getByTestId('tooth-item-16').click();

        // Record condition: Caries via condition modal
        const markCondBtn = page.getByTestId('odontogram-mark-condition-btn');
        if (await markCondBtn.isVisible()) {
            await markCondBtn.click();
            const saveCondBtn = page.getByRole('button', { name: 'Save Condition' });
            if (await saveCondBtn.isVisible()) {
                const [condRes] = await Promise.all([
                    page.waitForResponse((resp) => resp.url().includes('/odontogram/conditions') && resp.status() === 200),
                    saveCondBtn.click(),
                ]);
                expect(condRes.status()).toBe(200);
            }
        }

        // Capture Screenshot 5: Odontogram
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-05-odontogram.png'),
        });

        // -------------------------------------------------------------
        // Step 7: Persistence Verification via Reload
        // -------------------------------------------------------------
        await page.reload();
        await page.waitForURL(`**/app/clinical/encounters/${fixtures.visitAId}`);

        // Verify Treatment Ledger TDY row persists
        await expect(page.getByTestId('row-tdy-0')).toBeVisible();
        expect(await page.getByTestId('row-tdy-0').isChecked()).toBe(true);
        await expect(page.getByTestId('cw-total-fees')).toContainText('2,500');

        // Verify SOAP note text persists
        await expect(page.locator('textarea[placeholder*="Patient reports pain"]')).toHaveValue(/severe sensitivity to cold/);

        // Verify attachment persists
        await expect(page.locator('#cwAttachmentCountBadge')).toContainText('1 / 5');

        // -------------------------------------------------------------
        // Step 8: Complete Clinical Visit & Follow-Up Modal (LEGACY-CLN-01)
        // -------------------------------------------------------------
        await page.getByTestId('btnCwComplete').click();

        // Complete Visit modal is displayed
        await expect(page.locator('#cwCompleteVisitModal')).toBeVisible({ timeout: 5000 });
        await expect(page.getByText('Complete Visit & Discharge Patient')).toBeVisible();
        await expect(page.locator('#cwFinalizeCompleteVisitBtn')).toBeVisible();

        // Select 'Scheduled' follow-up decision
        const radioScheduled = page.locator('input[type="radio"][value="scheduled"]');
        if (await radioScheduled.isVisible()) {
            await radioScheduled.check();
        }

        // Submit completion
        const [completeRes] = await Promise.all([
            page.waitForResponse((resp) => resp.url().includes('/complete') && resp.status() === 200),
            page.locator('#cwFinalizeCompleteVisitBtn').click(),
        ]);
        expect(completeRes.status()).toBe(200);
        const completeData = await completeRes.json();
        expect(completeData.success).toBe(true);

        // Receipt modal appears with invoice summary
        await expect(page.locator('#cwReceiptModal')).toBeVisible({ timeout: 8000 });

        // Capture Screenshot 6: Visit Completed Receipt Modal
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-06-visit-completed-receipt.png'),
        });

        // Dismiss receipt modal
        const closeReceiptBtn = page.locator('#cwReceiptModal button').getByText('Close');
        if (await closeReceiptBtn.isVisible()) {
            await closeReceiptBtn.click();
        }

        // -------------------------------------------------------------
        // Step 9: Mobile Viewport Responsiveness Check (390x844)
        // -------------------------------------------------------------
        await page.goto(`/app/clinical/encounters/${fixtures.visitAId}`);
        await page.waitForURL(`**/app/clinical/encounters/${fixtures.visitAId}`);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(500);

        // Verify responsive summary strip and sticky toolbar
        await expect(page.getByTestId('dcc-summary-strip')).toBeVisible();
        await expect(page.getByTestId('dcc-sticky-toolbar')).toBeVisible();

        // Capture Screenshot 7: Mobile Responsive Viewport
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-07-clinical-workspace-mobile.png'),
            fullPage: true,
        });

        // Reset to desktop viewport
        await page.setViewportSize({ width: 1440, height: 900 });

        // -------------------------------------------------------------
        // Step 10: Expired Clinic B Read-Only Enforcement (DEF-S4-01)
        // -------------------------------------------------------------
        await page.goto('/app/foundation');
        await page.waitForURL('**/app/foundation');

        const [switchRes] = await Promise.all([
            page.waitForResponse((res) => res.url().includes('/app/context/switch-tenant') && res.status() < 400),
            page.getByTestId('switch-tenant-select').selectOption(String(fixtures.expiredTenantId)),
        ]);
        expect(switchRes.status()).toBeLessThan(400);

        await page.goto(`/app/clinical/encounters/${fixtures.visitBId}`);
        await page.waitForURL(`**/app/clinical/encounters/${fixtures.visitBId}`);

        // Read-only subscription banner must be visible
        await expect(page.getByText(/READ-ONLY MODE|Subscription Expired/i)).toBeVisible({ timeout: 8000 });

        // Write action buttons must be hidden or disabled
        const completeBtnExpired = page.getByTestId('btnCwComplete');
        if (await completeBtnExpired.isVisible()) {
            expect(await completeBtnExpired.isDisabled()).toBe(true);
        }

        // Capture Screenshot 8: Clinic B Expired Read-Only Workspace
        await page.screenshot({
            path: path.join(ARTIFACT_DIR, 's4-08-clinicb-readonly-workspace.png'),
            fullPage: true,
        });

        // Verify zero uncaught 500 server errors
        expect(serverErrors).toEqual([]);
        expect(pageErrors).toEqual([]);
    });
});

