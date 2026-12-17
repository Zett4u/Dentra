<?php

namespace Tests\Feature;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\ClinicalNote;
use App\Models\DataExport;
use App\Models\DentistProfile;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\PaymentTransaction;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ClinicalDataExportIntegrityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    public function test_tenant_clinical_data_export_has_nonzero_bytes_and_valid_sha256_checksum(): void
    {
        Storage::fake('local');

        $tenantA = Tenant::create(['name' => 'Metro Dental Staging', 'slug' => 'metro-dental', 'status' => 'active']);
        $branch = Branch::withoutGlobalScopes()->create(['tenant_id' => $tenantA->id, 'name' => 'Main Branch', 'slug' => 'main-branch', 'status' => 'active']);

        $adminUser = User::create(['first_name' => 'Admin', 'last_name' => 'One', 'role' => 'admin', 'status' => 'active']);
        $adminMembership = TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $adminUser->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $doctorUser = User::create(['first_name' => 'Dr. Jane', 'last_name' => 'Reyes', 'role' => 'doctor', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $doctorUser->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $dentistProfile = DentistProfile::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'user_id' => $doctorUser->id,
            'license_number' => 'PRC-12345678',
            'specialization' => 'Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
            'verification_status' => 'verified',
            'verified_at' => now(),
            'verified_by_user_id' => $adminUser->id,
            'status' => 'active',
        ]);

        // Register a synthetic patient with encrypted PII
        $crypto = app(PatientCryptoService::class);
        $encEmail = $crypto->encryptEmail('patient.synthetic@staging.internal');
        $encPhone = $crypto->encryptPhone('+639171234567');

        $patient = Patient::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'chart_number' => 'CHT-EXP-9001',
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email_ciphertext' => $encEmail['ciphertext'],
            'email_lookup_hmac' => $encEmail['hmac'],
            'phone_ciphertext' => $encPhone['ciphertext'],
            'phone_lookup_hmac' => $encPhone['hmac'],
            'status' => 'active',
            'dob' => '1995-05-15',
            'gender' => 'female',
        ]);

        $appt = Appointment::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doctorUser->id,
            'scheduling_type' => 'fixed_one_hour',
            'appointment_day' => now()->toDateString(),
            'scheduled_start_at' => now()->setHour(9)->setMinute(0),
            'scheduled_end_at' => now()->setHour(10)->setMinute(0),
            'status' => 'completed',
        ]);

        $ticket = QueueTicket::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $doctorUser->id,
            'queue_date' => now()->toDateString(),
            'queue_number' => 1,
            'queue_code' => 'T-001',
            'status' => 'done',
            'queue_type' => 'fixed_one_hour',
            'checked_in_by_user_id' => $adminUser->id,
            'check_in_time' => now(),
        ]);

        $visit = PatientVisit::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctorUser->id,
            'treating_doctor_id' => $doctorUser->id,
            'appointment_id' => $appt->id,
            'queue_ticket_id' => $ticket->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subHour(),
            'completed_at' => now(),
            'total_billed' => 1500.00,
            'total_paid' => 1500.00,
            'balance_due' => 0.00,
            'chief_complaint' => 'Routine dental prophylaxis and checkup',
            'clinical_summary' => 'No active caries detected.',
        ]);

        ClinicalNote::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctorUser->id,
            'subjective' => 'Patient reports no discomfort.',
            'objective' => 'Gingiva healthy. Mild plaque on lingual surfaces.',
            'assessment' => 'Routine maintenance.',
            'plan' => 'Schedule recall after 6 months.',
            'is_locked' => true,
            'locked_at' => now(),
            'locked_by' => $doctorUser->id,
            'version' => 1,
        ]);

        PatientToothRecord::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'visit_id' => $visit->id,
            'tooth_number' => 18,
            'surface' => 'occlusal',
            'condition' => 'sound',
            'severity' => 'mild',
            'recorded_by_user_id' => $doctorUser->id,
            'recorded_at' => now(),
            'is_active' => true,
        ]);

        VisitTreatmentLedger::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctorUser->id,
            'visit_id' => $visit->id,
            'ledger_date' => now()->toDateString(),
            'tooth_number' => 18,
            'finding' => 'Prophylaxis',
            'fee' => 1500.00,
            'discount_amount' => 0.00,
            'paid_amount' => 1500.00,
        ]);

        $invoice = Invoice::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'invoice_number' => 'INV-TEST-001',
            'patient_id' => $patient->id,
            'doctor_id' => $doctorUser->id,
            'treating_doctor_id' => $doctorUser->id,
            'visit_id' => $visit->id,
            'invoice_status' => 'finalized',
            'payment_status' => 'paid',
            'subtotal' => 1500.00,
            'discount_amount' => 0.00,
            'tax_amount' => 0.00,
            'total_amount' => 1500.00,
            'amount_paid' => 1500.00,
            'balance_due' => 0.00,
            'finalized_at' => now(),
            'created_by_user_id' => $adminUser->id,
        ]);

        InvoiceItem::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'invoice_id' => $invoice->id,
            'source_type' => 'treatment',
            'service_name_snapshot' => 'Prophylaxis',
            'unit_price_snapshot' => 1500.00,
            'quantity' => 1,
            'discount_amount' => 0.00,
            'line_total' => 1500.00,
        ]);

        PaymentTransaction::withoutGlobalScopes()->create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branch->id,
            'invoice_id' => $invoice->id,
            'payment_number' => 'PAY-TEST-001',
            'action' => 'payment',
            'amount' => 1500.00,
            'payment_method' => 'cash',
            'previous_payment_status' => 'pending',
            'new_payment_status' => 'paid',
            'recorded_by_user_id' => $adminUser->id,
            'recorded_at' => now(),
        ]);

        // Establish tenant context
        $ctx = TenantContext::fromMembership($tenantA, $adminUser, $adminMembership);
        TenantContext::set($ctx);

        // 1. Request export
        $exportService = app(TenantDataExport::class);
        $export = $exportService->requestExport($adminUser, $ctx);
        $this->assertEquals('pending', $export->status);
        $this->assertEquals($tenantA->id, $export->tenant_id);

        // 2. Process export
        $exportService->processExport($export);
        $export->refresh();

        // 3. Verify status, nonzero size, and checksum integrity
        $this->assertEquals('completed', $export->status);
        $this->assertNotNull($export->archive_path);
        $this->assertGreaterThan(0, $export->file_size_bytes);
        $this->assertNotEmpty($export->checksum);

        // MUST NOT BE the zero-byte hash placeholder (e3b0c442...)
        $emptySha256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
        $this->assertNotEquals($emptySha256, $export->checksum, 'Export checksum must not be the empty string SHA-256 hash.');

        // 4. Verify file content matches checksum exactly
        $this->assertTrue(Storage::disk('local')->exists($export->archive_path));
        $content = Storage::disk('local')->get($export->archive_path);
        $actualSha256 = hash('sha256', $content);
        $this->assertEquals($export->checksum, $actualSha256, 'Calculated SHA-256 matches saved checksum.');
        $this->assertEquals(strlen($content), $export->file_size_bytes);

        // 5. Verify the raw archive stored on disk is an authenticated AES-256-GCM envelope
        $envelope = json_decode($content, true, 512, JSON_THROW_ON_ERROR);
        $this->assertEquals(1, $envelope['v'] ?? null);
        $this->assertEquals('AES-256-GCM', $envelope['alg'] ?? null);
        $this->assertEquals('CLINICAL_ENC_KEY_V1', $envelope['kid'] ?? null);
        $this->assertNotEmpty($envelope['nonce'] ?? null);
        $this->assertNotEmpty($envelope['ct'] ?? null);
        $this->assertNotEmpty($envelope['tag'] ?? null);

        // Raw ciphertext cannot be read as plain JSON clinical records (confidentiality enforcement)
        $this->assertArrayNotHasKey('export_version', $envelope);
        $this->assertArrayNotHasKey('tenant', $envelope);
        $this->assertArrayNotHasKey('patients', $envelope);

        // 6. Decrypt envelope using authorized CryptoService and verify clinical domain completeness
        $cryptoService = app(\App\Services\Crypto\CryptoService::class);
        $decryptedJson = $cryptoService->decryptEnvelope($content);
        $data = json_decode($decryptedJson, true, 512, JSON_THROW_ON_ERROR);

        $this->assertEquals('2.0', $data['export_version']);
        $this->assertEquals('Metro Dental Staging', $data['tenant']['name']);
        $this->assertCount(1, $data['branches']);
        $this->assertCount(1, $data['patients']);
        $this->assertCount(1, $data['visits']);
        $this->assertCount(1, $data['clinical_notes']);
        $this->assertCount(1, $data['tooth_records']);
        $this->assertCount(1, $data['treatment_ledgers']);
        $this->assertCount(1, $data['invoices']);
        $this->assertCount(1, $data['payment_transactions']);

        // Verify decrypted contact PII is present and raw ciphertexts/HMACs are excluded
        $exportedPatient = $data['patients'][0];
        $this->assertEquals('patient.synthetic@staging.internal', $exportedPatient['email']);
        $this->assertEquals('+639171234567', $exportedPatient['phone']);
        $this->assertArrayNotHasKey('email_ciphertext', $exportedPatient);
        $this->assertArrayNotHasKey('email_lookup_hmac', $exportedPatient);
        $this->assertArrayNotHasKey('phone_ciphertext', $exportedPatient);
        $this->assertArrayNotHasKey('phone_lookup_hmac', $exportedPatient);
    }

    public function test_tenant_isolation_prevents_tenant_b_from_downloading_tenant_a_export(): void
    {
        Storage::fake('local');

        $tenantA = Tenant::create(['name' => 'Clinic A', 'slug' => 'clinic-a', 'status' => 'active']);
        $tenantB = Tenant::create(['name' => 'Clinic B', 'slug' => 'clinic-b', 'status' => 'active']);

        $adminA = User::create(['first_name' => 'Admin', 'last_name' => 'A', 'role' => 'admin', 'status' => 'active']);
        $membershipA = TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $adminB = User::create(['first_name' => 'Admin', 'last_name' => 'B', 'role' => 'admin', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenantB->id,
            'user_id' => $adminB->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctxA = TenantContext::fromMembership($tenantA, $adminA, $membershipA);
        TenantContext::set($ctxA);

        $exportService = app(TenantDataExport::class);
        $exportA = $exportService->requestExport($adminA, $ctxA);
        $exportService->processExport($exportA);
        $exportA->refresh();

        $auth = app(DataExportAuthorization::class);

        // Admin A can download Tenant A export
        $this->assertTrue($auth->canDownloadExport($adminA, $exportA));

        // Admin B cannot download Tenant A export (Tenant Isolation Boundary)
        $this->assertFalse($auth->canDownloadExport($adminB, $exportA));
    }

    public function test_staff_role_cannot_download_tenant_export(): void
    {
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Clinic A', 'slug' => 'clinic-a', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Admin', 'last_name' => 'A', 'role' => 'admin', 'status' => 'active']);
        $membershipAdmin = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'admin',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $staff = User::create(['first_name' => 'Staff', 'last_name' => 'User', 'role' => 'staff', 'status' => 'active']);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membershipAdmin);
        TenantContext::set($ctx);

        $exportService = app(TenantDataExport::class);
        $export = $exportService->requestExport($admin, $ctx);
        $exportService->processExport($export);
        $export->refresh();

        $auth = app(DataExportAuthorization::class);

        // Admin can download
        $this->assertTrue($auth->canDownloadExport($admin, $export));

        // Staff cannot download
        $this->assertFalse($auth->canDownloadExport($staff, $export));
    }

    public function test_http_download_export_route(): void
    {
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Clinic Download Test', 'slug' => 'clinic-dl', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Admin', 'last_name' => 'DL', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);
        TenantContext::set($ctx);

        $exportService = app(TenantDataExport::class);
        $export = $exportService->requestExport($admin, $ctx);
        $exportService->processExport($export);
        $export->refresh();

        // Default download returns AES-256-GCM encrypted envelope
        $responseEncrypted = $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get("/app/foundation/exports/{$export->id}/download");

        $responseEncrypted->assertStatus(200);
        $responseEncrypted->assertHeader('X-Checksum-SHA256', $export->checksum);
        $responseEncrypted->assertHeader('X-Archive-Encrypted', 'true');
        $responseEncrypted->assertHeader('X-Encryption-Algorithm', 'AES-256-GCM');

        // Explicit authorized decryption returns decrypted clinical JSON
        $responseDecrypted = $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get("/app/foundation/exports/{$export->id}/download?decrypt=1");

        $responseDecrypted->assertStatus(200);
        $responseDecrypted->assertHeader('X-Archive-Encrypted', 'false');
        $downloadedData = json_decode($responseDecrypted->getContent(), true);
        $this->assertEquals('2.0', $downloadedData['export_version']);
    }

    public function test_expired_export_is_rejected_with_410_and_pruned_by_retention_command(): void
    {
        Storage::fake('local');

        $tenant = Tenant::create(['name' => 'Clinic Pruning Test', 'slug' => 'clinic-prune', 'status' => 'active']);
        $admin = User::create(['first_name' => 'Admin', 'last_name' => 'Prune', 'role' => 'admin', 'status' => 'active']);
        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $ctx = TenantContext::fromMembership($tenant, $admin, $membership);
        TenantContext::set($ctx);

        $exportService = app(TenantDataExport::class);
        $export = $exportService->requestExport($admin, $ctx);
        $exportService->processExport($export);
        $export->refresh();

        // Expire the archive
        $export->update(['expires_at' => now()->subDay()]);

        // 1. Downloading an expired archive returns 410 Gone
        $response = $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id])
            ->get("/app/foundation/exports/{$export->id}/download");

        $response->assertStatus(410);

        // 2. Archive file exists prior to pruning
        $this->assertTrue(Storage::disk('local')->exists($export->archive_path));

        // 3. Run retention pruning command
        $this->artisan('exports:prune-expired')
            ->assertExitCode(0);

        // 4. Archive file is deleted from disk and archive path is cleared
        $this->assertFalse(Storage::disk('local')->exists($export->archive_path));
        $export->refresh();
        $this->assertNull($export->archive_path);
        $this->assertEquals('Archive pruned after expiration.', $export->error_message);
    }
}
