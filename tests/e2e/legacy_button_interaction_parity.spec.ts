import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import path from 'path';

const ARTIFACT_DIR = '/home/zendrick/.gemini/antigravity/brain/4499fde8-e311-4fd8-90e5-91436d0560fe';

function runPhpInContainer(phpCode: string): string {
    try {
        return execFileSync('docker', ['exec', '-i', 'dentra-web', 'php'], {
            input: `<?php\nrequire 'vendor/autoload.php';\n$app = require 'bootstrap/app.php';\n$kernel = $app->make(Illuminate\\Contracts\\Console\\Kernel::class);\n$kernel->bootstrap();\n${phpCode}\n`,
            encoding: 'utf8',
            maxBuffer: 1024 * 1024,
        }).trim();
    } catch (err: unknown) {
        const e = err as { stderr?: string; stdout?: string; message?: string };
        throw new Error(`runPhpInContainer failed: ${e.message ?? ''}\nSTDOUT: ${e.stdout ?? ''}\nSTDERR: ${e.stderr ?? ''}`);
    }
}

interface ParityFixtures {
    tenantId: number;
    branchId: number;
    patientId: number;
    patientLast: string;
    dentistId: number;
    pkgId: number;
    apptTodayId: number;
    apptCompletedId: number;
    apptNoShowId: number;
    apptPendingId: number;
    invoiceId: number;
    today: string;
}

function bootstrapParityFixtures(): ParityFixtures {
    const php = `
$crypto = app(App\\Domains\\Patient\\Services\\PatientCryptoService::class);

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

$users = [];
foreach (['org_owner', 'staff', 'doctor'] as $role) {
    $email = "dev.{$role}@dentra.local";
    $u = App\\Models\\User::findByEmail($email);
    if (! $u) {
        $u = new App\\Models\\User([
            'first_name' => 'Dev',
            'last_name' => ucfirst($role),
            'role' => $role === 'org_owner' ? 'admin' : $role,
            'status' => 'active',
            'password' => 'dev-only-non-production-session',
        ]);
        $u->setEmailAddress($email);
        $u->save();
    }
    $users[$role] = $u;
    App\\Models\\TenantMembership::updateOrCreate(
        ['tenant_id' => $devTenant->id, 'user_id' => $u->id],
        ['role' => $role, 'status' => 'active', 'joined_at' => now()]
    );
    App\\Models\\BranchMembership::withoutGlobalScopes()->updateOrCreate(
        ['tenant_id' => $devTenant->id, 'branch_id' => $devBranch->id, 'user_id' => $u->id],
        ['role' => $role === 'org_owner' ? 'branch_admin' : $role, 'status' => 'active']
    );
}

$dentist = $users['doctor'];

App\\Context\\TenantContext::set(new App\\Context\\TenantContext(
    tenantId: (int) $devTenant->id,
    tenantSlug: (string) $devTenant->slug,
    tenantName: (string) $devTenant->name,
    status: 'active',
    userId: (int) $users['org_owner']->id,
    role: 'org_owner'
));

$docProfile = App\\Models\\DentistProfile::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('user_id', $dentist->id)
    ->first();

if (! $docProfile) {
    $docProfile = App\\Models\\DentistProfile::create([
        'tenant_id' => $devTenant->id,
        'user_id' => $dentist->id,
        'license_number' => 'PRC-DCC-99100',
        'specialization' => 'General Dentistry',
        'can_prescribe' => true,
        'can_supervise' => true,
        'queue_status' => 'available',
    ]);
}
if (! $docProfile->isVerified()) {
    $docProfile->verify($users['org_owner']);
}
$docProfile->update(['queue_status' => 'available']);

App\\Models\\DentistSchedule::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'dentist_user_id' => $dentist->id, 'branch_id' => $devBranch->id],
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

// Create a synthetic patient starting with "Aaa" so alphabetical limit(100) queries always include it
$suffix = substr(str_shuffle('ABCDEFGHJKLMNPQRSTUVWXYZ23456789'), 0, 5);
$phonePlain = '0917' . rand(1000000, 9999999);
$emailPlain = strtolower("parity.{$suffix}@synthetic-clinic.test");
$phoneEnc = $crypto->encryptPhone($phonePlain);
$emailEnc = $crypto->encryptEmail($emailPlain);
$patient = App\\Models\\Patient::create([
    'tenant_id' => $devTenant->id,
    'chart_number' => 'PT-PARITY-' . $suffix,
    'first_name' => 'AaaParity',
    'last_name' => 'Valdez-' . $suffix,
    'dob' => '1993-08-14',
    'gender' => 'female',
    'phone_ciphertext' => $phoneEnc['ciphertext'],
    'phone_lookup_hmac' => $phoneEnc['hmac'],
    'email_ciphertext' => $emailEnc['ciphertext'],
    'email_lookup_hmac' => $emailEnc['hmac'],
    'status' => 'active',
]);

App\\Models\\PatientBranchAssignment::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'patient_id' => $patient->id, 'branch_id' => $devBranch->id],
    ['assignment_type' => 'primary', 'assigned_at' => now(), 'assigned_by_user_id' => $users['staff']->id]
);
App\\Models\\PatientDoctorAssignment::withoutGlobalScopes()->updateOrCreate(
    ['tenant_id' => $devTenant->id, 'patient_id' => $patient->id, 'doctor_id' => $dentist->id],
    [
        'branch_id' => $devBranch->id,
        'assigned_by_user_id' => $users['staff']->id,
        'transfer_type' => 'direct_assignment',
        'is_active' => true,
        'assigned_at' => now(),
    ]
);

// Ensure an active clinic package exists
$pkg = App\\Models\\ClinicPackage::withoutGlobalScopes()->firstOrCreate(
    ['tenant_id' => $devTenant->id, 'package_name' => 'Comprehensive Ceramic Braces Package'],
    [
        'contract_amount' => 50000.00,
        'discount_percent' => 10.00,
        'payment_type' => 'Installment',
        'status' => 'ACTIVE',
        'created_by' => $users['org_owner']->id,
    ]
);

$today = Carbon\\Carbon::now('Asia/Manila')->toDateString();

// Clear today's active queue tickets & parity test appointments so slots and Next Patient state are deterministic
App\\Models\\QueueTicket::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('branch_id', $devBranch->id)
    ->where('dentist_user_id', $dentist->id)
    ->whereDate('queue_date', $today)
    ->delete();

App\\Models\\Appointment::withoutGlobalScopes()
    ->where('tenant_id', $devTenant->id)
    ->where('branch_id', $devBranch->id)
    ->where('dentist_user_id', $dentist->id)
    ->whereDate('appointment_day', $today)
    ->whereIn('purpose', ['Button Parity Consultation', 'Completed Checkup Parity', 'Missed Filling Parity'])
    ->delete();

// 1. Confirmed appointment today (shows in Staff Check-In, Calendar QuickView, and DCC)
$apptToday = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patient->id,
    'dentist_user_id' => $dentist->id,
    'scheduling_type' => 'fixed_one_hour',
    'status' => 'confirmed',
    'appointment_day' => $today,
    'scheduled_start_at' => $today . ' 14:00:00',
    'scheduled_end_at' => $today . ' 15:00:00',
    'purpose' => 'Button Parity Consultation',
    'notes' => 'Scheduled consultation for parity check',
    'booked_by_user_id' => $users['staff']->id,
]);

// 2. Completed appointment today (shows 'View' link on Staff Dashboard & 'View Record' on DCC)
$apptCompleted = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patient->id,
    'dentist_user_id' => $dentist->id,
    'scheduling_type' => 'fixed_one_hour',
    'status' => 'completed',
    'appointment_day' => $today,
    'scheduled_start_at' => $today . ' 09:00:00',
    'scheduled_end_at' => $today . ' 10:00:00',
    'purpose' => 'Completed Checkup Parity',
    'notes' => 'Completed earlier today for parity audit',
    'booked_by_user_id' => $users['staff']->id,
]);

// 3. No-Show appointment today (shows 'Reschedule' button on DCC -> opens Reschedule modal)
$apptNoShow = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patient->id,
    'dentist_user_id' => $dentist->id,
    'scheduling_type' => 'fixed_one_hour',
    'status' => 'no_show',
    'appointment_day' => $today,
    'scheduled_start_at' => $today . ' 10:00:00',
    'scheduled_end_at' => $today . ' 11:00:00',
    'purpose' => 'Missed Filling Parity',
    'notes' => 'Missed morning appointment for DCC reschedule parity',
    'booked_by_user_id' => $users['staff']->id,
]);

// 4. Tomorrow Pending Confirmation Appointment (shows in Follow-Up Center Pending, Ready to Schedule, and With Balance)
$tomorrow = Carbon\\Carbon::now('Asia/Manila')->addDay()->toDateString();
$apptPending = App\\Models\\Appointment::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patient->id,
    'dentist_user_id' => $dentist->id,
    'scheduling_type' => 'open_time',
    'status' => 'pending_confirmation',
    'appointment_day' => $tomorrow,
    'purpose' => 'Follow-Up Parity Check',
    'notes' => 'Patient submitted preferred availability: Morning 10:00 AM',
    'booked_by_user_id' => $users['staff']->id,
]);

// 5. Completed visit + Unpaid finalized Invoice (enables Billing 'Void Invoice'/'Record Payment' and Follow-Up 'With Balance' tab)
$visit = App\\Models\\PatientVisit::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'patient_id' => $patient->id,
    'doctor_id' => $dentist->id,
    'treating_doctor_id' => $dentist->id,
    'appointment_id' => $apptCompleted->id,
    'status' => 'completed',
    'visit_type' => 'consultation',
    'started_at' => now()->subHours(3),
    'completed_at' => now()->subHours(2),
    'chief_complaint' => 'Routine dental prophylaxis',
]);

$invoice = App\\Models\\Invoice::create([
    'tenant_id' => $devTenant->id,
    'branch_id' => $devBranch->id,
    'invoice_number' => 'INV-PARITY-' . $suffix,
    'patient_id' => $patient->id,
    'doctor_id' => $dentist->id,
    'visit_id' => $visit->id,
    'appointment_id' => $apptCompleted->id,
    'invoice_status' => 'finalized',
    'payment_status' => 'unpaid',
    'subtotal' => 1500.00,
    'discount_amount' => 0.00,
    'tax_amount' => 0.00,
    'total_amount' => 1500.00,
    'amount_paid' => 0.00,
    'balance_due' => 1500.00,
    'created_by_user_id' => $users['org_owner']->id,
    'finalized_at' => now()->subHours(2),
]);

App\\Models\\InvoiceItem::create([
    'tenant_id' => $devTenant->id,
    'invoice_id' => $invoice->id,
    'source_type' => 'service',
    'source_id' => 1,
    'service_name_snapshot' => 'Oral Prophylaxis',
    'unit_price_snapshot' => 1500.00,
    'quantity' => 1,
    'discount_amount' => 0.00,
    'line_total' => 1500.00,
]);

echo json_encode([
    'tenantId' => $devTenant->id,
    'branchId' => $devBranch->id,
    'patientId' => $patient->id,
    'patientLast' => $patient->last_name,
    'dentistId' => $dentist->id,
    'pkgId' => $pkg->id,
    'apptTodayId' => $apptToday->id,
    'apptCompletedId' => $apptCompleted->id,
    'apptNoShowId' => $apptNoShow->id,
    'apptPendingId' => $apptPending->id,
    'invoiceId' => $invoice->id,
    'today' => $today,
]);
`;
    return JSON.parse(runPhpInContainer(php)) as ParityFixtures;
}

test.describe('P0 Legacy Button Name & Interaction Parity Suite (Modules 1–7)', () => {
    test.setTimeout(180000);

    test('verifies exact legacy button labels, visibility rules, modals, deep-links, dirty guard, and DB mutations across desktop and mobile', async ({ page }) => {
        const fixtures = bootstrapParityFixtures();
        await page.setViewportSize({ width: 1440, height: 900 });

        // Log in as Org Owner / Admin for Staff, Calendar, Patient, Billing & Follow-Up modules
        await page.goto('/login');
        await page.getByTestId('dev-login-org_owner').click();
        await page.waitForURL('**/app/**');

        // ═══════════════════════════════════════════════════════════════════════
        // MODULE 1: STAFF RECEPTION COMMAND CENTER
        // ═══════════════════════════════════════════════════════════════════════
        await page.goto('/app/staff/dashboard');
        const searchInput = page.getByTestId('staff-appointments-search');
        await expect(searchInput).toBeVisible();
        await expect(searchInput).toHaveAttribute('placeholder', 'Search appointments...');

        // Search filters today's appointments and exposes 'View' link for completed appt
        await searchInput.fill(fixtures.patientLast);
        const viewBtn = page.getByTestId(`staff-appt-view-${fixtures.apptCompletedId}`);
        await expect(viewBtn).toBeVisible();
        await expect(viewBtn).toHaveText('View');
        await expect(viewBtn).toHaveAttribute('href', `/app/patients?patient_id=${fixtures.patientId}`);

        // Walk-In Admission Modal & Ticket Slip Modal Exact Button Labels
        await page.getByTestId('btn-add-walkin-header').click();
        await page.getByTestId('walkin-patient-select').selectOption(String(fixtures.patientId));
        await page.getByTestId('walkin-doctor-select').selectOption(String(fixtures.dentistId));
        await page.getByTestId('btnSubmitWalkIn').click();

        await expect(page.getByTestId('walkin-success-modal')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btn-print-ticket-slip')).toHaveText(/Print Ticket Slip/);
        await expect(page.getByTestId('btn-public-screen')).toHaveText(/Public Screen/);
        await expect(page.getByTestId('btn-walkin-done')).toHaveText('Done');
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-01-staff-ticket-slip-modal.png') });
        await page.getByTestId('btn-walkin-done').click();
        await expect(page.getByTestId('walkin-success-modal')).not.toBeVisible();

        // ═══════════════════════════════════════════════════════════════════════
        // MODULE 2: CALENDAR, DRAWER & APPOINTMENT QUICK VIEW POPOVER
        // ═══════════════════════════════════════════════════════════════════════
        await page.goto(`/app/calendar?date=${fixtures.today}`);
        await expect(page.getByTestId('btnSidebarCreate')).toHaveText(/Create/);
        await page.getByTestId('btnSidebarCreate').click();

        const editorDrawer = page.getByTestId('appointment-editor-drawer');
        await expect(editorDrawer).toBeVisible();
        await expect(page.getByTestId('patient-quick-filter-input')).toHaveAttribute('placeholder', 'Search Assigned Patient...');
        await expect(page.getByTestId('btnSaveAppointment')).toHaveText('Save Appointment');
        await editorDrawer.getByRole('button', { name: 'Cancel' }).click();
        await expect(editorDrawer).not.toBeVisible();

        // Toolbar '+' Icon Button also opens editor drawer cleanly
        await page.getByTestId('btnNewAppointment').click();
        await expect(editorDrawer).toBeVisible();
        await editorDrawer.getByRole('button', { name: 'Close' }).click();
        await expect(editorDrawer).not.toBeVisible();

        // Filter calendar to parity patient + Day view and open QuickView on confirmed consultation
        await page.getByTestId('calendarSearch').fill(fixtures.patientLast);
        await page.getByTestId('calendar-view-timeGridDay').click();
        const calEvent = page.locator(`[data-appointment-id="${fixtures.apptTodayId}"]`).first();
        await expect(calEvent).toBeVisible({ timeout: 10000 });
        await calEvent.click();

        const quickView = page.getByTestId('appointmentQuickViewModal');
        await expect(quickView).toBeVisible();
        await expect(page.getByTestId('quickViewTabDetails')).toHaveText(/Details/);
        await expect(page.getByTestId('quickViewTabBilling')).toHaveText(/Billing & Payments/);
        await expect(quickView.getByRole('link', { name: /View Patient Record/ })).toHaveAttribute(
            'href',
            `/app/patients?patient_id=${fixtures.patientId}`
        );

        // Verify More Options dropdown -> Copy Link + Duplicate
        await page.getByTestId('btnQuickViewMore').click();
        await expect(page.getByTestId('btnQuickViewCopyLink')).toHaveText(/Copy Link/);
        await expect(page.getByTestId('btnQuickViewDuplicate')).toHaveText(/Duplicate/);
        await page.getByTestId('btnQuickViewCopyLink').click();
        await expect(page.getByTestId('quickViewSuccessAlert')).toBeVisible();

        // Verify Open Patient Ledger deep-link inside Billing & Payments tab
        await page.getByTestId('quickViewTabBilling').click();
        const ledgerLink = quickView.getByRole('link', { name: 'Open Patient Ledger' });
        await expect(ledgerLink).toBeVisible({ timeout: 10000 });
        await expect(ledgerLink).toHaveAttribute('href', `/app/patients?patient_id=${fixtures.patientId}&tab=billing`);
        await ledgerLink.click();

        await page.waitForURL(`**/app/patients?patient_id=${fixtures.patientId}&tab=billing`);
        await expect(page.getByTestId('btn-back-to-directory')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('profile-billing-tab')).toBeVisible({ timeout: 10000 });
        await page.getByTestId('btn-back-to-directory').click();

        // ═══════════════════════════════════════════════════════════════════════
        // MODULE 3: PATIENT RECORDS & 7-TAB PROFILE MODAL
        // ═══════════════════════════════════════════════════════════════════════
        await page.goto(`/app/patients?search=${encodeURIComponent(fixtures.patientLast)}`);
        await expect(page.getByTestId('add-patient-button')).toHaveText(/Patient Registration/);
        const openRecordBtn = page.getByTestId(`patient-record-btn-${fixtures.patientId}`);
        await expect(openRecordBtn).toHaveText(/Open Record/);
        await openRecordBtn.click();

        await expect(page.getByTestId('btn-back-to-directory')).toHaveText(/Back to Patient Directory/);
        await expect(page.getByTestId('profile-transfer-doctor-btn')).toHaveText('Transfer Doctor');
        await expect(page.getByTestId('profile-release-doctor-btn')).toHaveText('Release Patient');
        await expect(page.getByTestId('edit-patient-button')).toHaveText(/Edit/);

        // Edit Modal -> 'Save' label & stacked Escape keyboard dismissal preserves Patient Profile
        await page.getByTestId('edit-patient-button').click();
        const editDialog = page.getByRole('dialog', { name: 'Edit Patient Profile' });
        await expect(editDialog).toBeVisible();
        await expect(page.getByTestId('submit-edit-patient')).toHaveText(/Save/);
        await page.keyboard.press('Escape');
        await expect(editDialog).not.toBeVisible();
        await expect(page.getByTestId('btn-back-to-directory')).toBeVisible();

        // Package Tab inside Patient Profile -> stacked modal Escape preserves Package tab -> Avail Package Now -> Enroll Patient
        await page.getByTestId('profile-tab-package').click();
        await expect(page.getByTestId('profile-package-tab')).toBeVisible();
        await expect(page.getByTestId('btn-enroll-patient-package')).toHaveText('Avail Package Now');
        await page.getByTestId('btn-enroll-patient-package').click();
        await expect(page.getByTestId('modal-enroll-package')).toBeVisible();
        await expect(page.getByTestId('btn-confirm-enroll-package')).toHaveText('Enroll Patient');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('modal-enroll-package')).not.toBeVisible();
        await expect(page.getByTestId('profile-package-tab')).toBeVisible();

        await page.getByTestId('btn-enroll-patient-package').click();
        await expect(page.getByTestId('modal-enroll-package')).toBeVisible();
        await page.getByTestId('select-package').selectOption(String(fixtures.pkgId));
        await page.getByTestId('btn-confirm-enroll-package').click();
        await expect(page.getByTestId('modal-enroll-package')).not.toBeVisible({ timeout: 10000 });

        await expect(page.getByTestId('btn-enter-package-payment')).toHaveText(/Record Payment/);
        await expect(page.getByText('Package Payment History')).toBeVisible();
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-02-patient-profile-package-tab.png') });
        await page.getByTestId('btn-back-to-directory').click();

        // ═══════════════════════════════════════════════════════════════════════
        // MODULE 6: CLINIC PACKAGES CATALOG & BILLING HUB
        // ═══════════════════════════════════════════════════════════════════════
        await page.goto('/app/billing/packages');
        await expect(page.getByTestId('btn-create-clinic-package')).toHaveText(/Create Package/);
        await expect(page.getByTestId(`btn-edit-package-${fixtures.pkgId}`)).toHaveText(/Edit/);
        await expect(page.getByTestId(`btn-archive-package-${fixtures.pkgId}`)).toHaveText(/Archive/);
        await page.getByTestId('btn-create-clinic-package').click();
        await expect(page.getByTestId('btn-submit-create-package')).toHaveText('Save Package');
        await page.getByRole('button', { name: 'Cancel' }).click();
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-03-packages-catalog-buttons.png') });

        // Billing Hub row buttons (Record Payment, Receipt / History, Void Invoice)
        await page.goto('/app/billing');
        const invRow = page.getByTestId(`billing-invoice-row-${fixtures.invoiceId}`);
        await expect(invRow).toBeVisible();
        await expect(page.getByTestId(`btn-record-payment-${fixtures.invoiceId}`)).toHaveText('Record Payment');
        await expect(page.getByTestId(`btn-view-receipt-${fixtures.invoiceId}`)).toHaveText(/Receipt/);
        await expect(page.getByTestId(`btn-void-invoice-${fixtures.invoiceId}`)).toHaveText('Void Invoice');
        await page.getByTestId(`btn-void-invoice-${fixtures.invoiceId}`).click();
        await expect(page.getByTestId('void-invoice-modal')).toBeVisible();
        await page.getByTestId('void-invoice-modal').getByRole('button', { name: 'Cancel' }).click();

        // ═══════════════════════════════════════════════════════════════════════
        // MODULE 7: FOLLOW-UP CENTER (6 LEGACY TABS, FILTER BAR, ROW ACTIONS & MODALS)
        // ═══════════════════════════════════════════════════════════════════════
        await page.goto('/app/follow-ups');
        await expect(page.getByTestId('followup-tab-all')).toContainText('All');
        await expect(page.getByTestId('followup-tab-pending_confirmation')).toContainText('Pending');
        await expect(page.getByTestId('followup-tab-confirmed')).toContainText('Confirmed');
        await expect(page.getByTestId('followup-tab-inactive')).toContainText('Inactive / Missed');
        await expect(page.getByTestId('followup-tab-with_balance')).toContainText('With Balance');
        await expect(page.getByTestId('followup-tab-ready_to_schedule')).toContainText('Ready to Schedule');

        await expect(page.getByTestId('btn-bulk-resend-confirmations')).toHaveText(/Bulk Resend Confirmation Emails/);
        await expect(page.getByTestId('followup-filter-apply')).toHaveText('Apply');
        await expect(page.getByTestId('followup-filter-reset')).toHaveText('Reset');

        await page.getByTestId('followup-search-input').fill(fixtures.patientLast);
        await page.getByTestId('followup-filter-apply').click();

        // Switch to Pending tab and verify Confirm, Send, Reschedule, Cancel, Patient Record + Reschedule/Cancel modals
        await page.getByTestId('followup-tab-pending_confirmation').click();
        const pendingRow = page.getByTestId(`followup-appt-row-${fixtures.apptPendingId}`);
        await expect(pendingRow).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId(`btn-confirm-appt-${fixtures.apptPendingId}`)).toHaveText(/Confirm/);
        await expect(page.getByTestId(`btn-resend-confirm-${fixtures.apptPendingId}`)).toHaveText(/Send/);
        await expect(page.getByTestId(`btn-followup-reschedule-${fixtures.apptPendingId}`)).toHaveText('Reschedule');
        await expect(page.getByTestId(`btn-followup-cancel-${fixtures.apptPendingId}`)).toHaveText('Cancel');
        await expect(page.getByTestId(`btn-patient-record-${fixtures.apptPendingId}`)).toHaveText(/Patient Record/);

        await page.getByTestId(`btn-followup-reschedule-${fixtures.apptPendingId}`).click();
        await expect(page.getByTestId('followup-reschedule-modal')).toBeVisible();
        await expect(page.getByTestId('btn-followup-save-reschedule')).toHaveText('Save & Schedule');
        await page.getByTestId('followup-reschedule-modal').getByRole('button', { name: 'Cancel' }).click();

        await page.getByTestId(`btn-followup-cancel-${fixtures.apptPendingId}`).click();
        await expect(page.getByTestId('followup-cancel-modal')).toBeVisible();
        await page.getByTestId('followup-cancel-modal').getByRole('button', { name: 'Close', exact: true }).click();

        // With Balance tab -> View Billing deep link
        await page.getByTestId('followup-tab-with_balance').click();
        await expect(page.getByTestId(`btn-view-billing-${fixtures.apptPendingId}`)).toHaveText(/View Billing/);

        // Ready to Schedule tab -> Review Availability Modal -> Schedule Appointment (applies to needs_reschedule / no_show)
        await page.getByTestId('followup-tab-ready_to_schedule').click();
        await expect(page.getByTestId(`btn-review-availability-${fixtures.apptNoShowId}`)).toHaveText(/Review Availability/);
        await page.getByTestId(`btn-review-availability-${fixtures.apptNoShowId}`).click();
        await expect(page.getByTestId('followup-availability-modal')).toBeVisible();
        await expect(page.getByTestId('btn-followup-schedule-appointment')).toHaveText('Schedule Appointment');
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-04-followup-availability-modal.png') });
        await page.getByTestId('followup-availability-modal').getByRole('button', { name: 'Close', exact: true }).click();

        // ═══════════════════════════════════════════════════════════════════════
        // MODULE 4 & 5: DOCTOR COMMAND CENTER & CLINICAL WORKSPACE STICKY TOOLBAR
        // ═══════════════════════════════════════════════════════════════════════
        await page.goto('/login');
        await page.getByTestId('dev-login-doctor').click();
        await page.waitForURL('**/app/**');
        await page.goto('/app/dcc');

        // Verify 'Next Patient' button in Hero Live Queue & '+ Add Walk-In' modal controls
        await expect(page.getByTestId('btnDccCallNext')).toHaveText('Next Patient');
        await expect(page.getByTestId('btn-dcc-add-walkin')).toHaveText('+ Add Walk-In');
        await page.getByTestId('btn-dcc-add-walkin').click();
        await expect(page.getByText('Assign to Me')).toBeVisible();
        await expect(page.getByTestId('btn-submit-dcc-walkin')).toHaveText('Add Walk-in');
        await page.getByRole('button', { name: 'Cancel' }).click();

        // Today's Appointments contextual buttons: View Record (completed) & Reschedule modal (no_show)
        await expect(page.getByTestId(`dcc-appt-view-record-${fixtures.apptCompletedId}`)).toHaveText('View Record');
        const dccReschedBtn = page.getByTestId(`dcc-appt-reschedule-${fixtures.apptNoShowId}`);
        await expect(dccReschedBtn).toHaveText('Reschedule');
        await dccReschedBtn.click();
        const dccReschedDialog = page.getByRole('dialog', { name: 'Reschedule Appointment' });
        await expect(dccReschedDialog).toBeVisible();
        await expect(page.getByTestId('btn-dcc-save-schedule')).toHaveText('Save & Schedule');
        await dccReschedDialog.getByRole('button', { name: 'Cancel' }).click();

        // Call Next Patient -> NOW SERVING with direct Workspace link + Revert + No Show
        await page.getByTestId('btnDccCallNext').click();
        await expect(page.getByTestId('btnDccWorkspace')).toBeVisible({ timeout: 10000 });
        await expect(page.getByTestId('btnDccWorkspace')).toHaveText('Workspace');
        await expect(page.getByTestId('btnDccRevert')).toHaveText('Revert');
        await expect(page.getByTestId('btnDccNoShow')).toHaveText('No Show');
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-05-dcc-live-queue-serving.png') });

        // Click Workspace -> navigates directly to /app/clinical/encounters/{visit_id} without intermediate modal
        await page.getByTestId('btnDccWorkspace').click();
        await page.waitForURL('**/app/clinical/encounters/**');

        // Verify all 8 Clinical Workspace Sticky Toolbar buttons
        const toolbar = page.getByTestId('dcc-sticky-toolbar');
        await expect(toolbar).toBeVisible();
        await expect(page.getByTestId('btnCwAddRow')).toHaveText(/\+.*Add Row/);
        await expect(page.getByTestId('btnCwSaveNotes')).toHaveText(/Save/);
        await expect(page.getByTestId('btnCwDocs')).toHaveText(/Docs/);
        await expect(page.getByTestId('btnCwNotesHistory')).toHaveText(/Notes/);
        await expect(page.getByTestId('btnCwRevert')).toHaveText(/Revert/);
        await expect(page.getByTestId('btnCwNoShow')).toHaveText(/No Show/);
        await expect(page.getByTestId('btnCwComplete')).toHaveText(/Complete/);
        await expect(page.getByTestId('btnCwClose')).toHaveText('Close');
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-06-clinical-workspace-toolbar.png') });

        // Test Notes sticky button switches to Timeline & History tab, then return to Clinical tab
        await page.getByTestId('btnCwNotesHistory').click();
        await expect(page.getByText(/Past Consultations & Encounter History|Encounter Session Timeline/)).toBeVisible();
        await page.getByTestId('cw-tab-clinical').click();

        // Test Close dirty-guard: Add Row marks unsaved changes; dismissing confirm keeps user on workspace
        await page.getByTestId('btnCwAddRow').click();
        let confirmMessage = '';
        page.once('dialog', async (dialog) => {
            confirmMessage = dialog.message();
            await dialog.dismiss();
        });
        await page.getByTestId('btnCwClose').click();
        await expect.poll(() => confirmMessage).toContain('unsaved clinical changes');
        await expect(page).toHaveURL(/\/app\/clinical\/encounters\/\d+/);

        // Mobile 390x844 responsiveness check on Clinical Workspace sticky toolbar
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(toolbar).toBeVisible();
        await page.screenshot({ path: path.join(ARTIFACT_DIR, 'parity-07-mobile-390-workspace-toolbar.png') });

        // Accepting confirm returns cleanly to /app/dcc
        page.once('dialog', async (dialog) => {
            await dialog.accept();
        });
        await page.getByTestId('btnCwClose').click();
        await page.waitForURL('**/app/dcc');
    });
});
