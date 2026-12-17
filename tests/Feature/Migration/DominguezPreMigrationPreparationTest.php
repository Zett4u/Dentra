<?php

declare(strict_types=1);

namespace Tests\Feature\Migration;

use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Security\Services\DentraMigrationIntegrityInspector;
use App\Domains\Security\Services\DentraStagingToProductionMigrationService;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\User;
use App\Models\VisitAttachment;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Tests\TestCase;

class DominguezPreMigrationPreparationTest extends TestCase
{
    use RefreshDatabase;

    public function test_schema_inspector_preserves_86_tables_and_detects_shared_email_hmacs_without_auto_merge(): void
    {
        $schemaSummary = app(DentraMigrationIntegrityInspector::class)->assertKnownSchema(DB::connection());
        $this->assertSame(86, $schemaSummary['total_tables']);

        $tenant = Tenant::create([
            'name' => 'Synthetic Dominguez Clinic',
            'slug' => 'synthetic-dominguez-'.uniqid(),
            'status' => 'active',
        ]);

        $crypto = app(PatientCryptoService::class);
        $sharedEmail1 = $crypto->encryptEmail('family.shared1@synthetic.test');
        $sharedEmail2 = $crypto->encryptEmail('family.shared2@synthetic.test');
        $phone = $crypto->encryptPhone('+639171112233');

        foreach ([
            ['chart' => 'DOM-S-01', 'first' => 'Ana', 'last' => 'Cruz', 'enc' => $sharedEmail1],
            ['chart' => 'DOM-S-02', 'first' => 'Bea', 'last' => 'Cruz', 'enc' => $sharedEmail1],
            ['chart' => 'DOM-S-03', 'first' => 'Carl', 'last' => 'Reyes', 'enc' => $sharedEmail2],
            ['chart' => 'DOM-S-04', 'first' => 'Dan', 'last' => 'Reyes', 'enc' => $sharedEmail2],
        ] as $row) {
            Patient::create([
                'tenant_id' => $tenant->id,
                'chart_number' => $row['chart'],
                'first_name' => $row['first'],
                'last_name' => $row['last'],
                'gender' => 'female',
                'dob' => '2001-01-01',
                'email_ciphertext' => $row['enc']['ciphertext'],
                'email_lookup_hmac' => $row['enc']['hmac'],
                'phone_ciphertext' => $phone['ciphertext'],
                'phone_lookup_hmac' => $phone['hmac'],
                'status' => 'active',
            ]);
        }

        $collisionReport = app(DentraMigrationIntegrityInspector::class)->detectCollisions(DB::connection());

        $this->assertSame(0, $collisionReport['collisions_detected']);
        $this->assertSame(2, $collisionReport['patient_shared_email_hmac_groups']);
        $this->assertSame(4, $collisionReport['patient_shared_email_hmac_rows']);
        $this->assertSame(4, Patient::withoutGlobalScopes()->where('tenant_id', $tenant->id)->count());
    }

    public function test_staging_to_prod_attachment_verification_rejects_unscanned_attachments_and_passes_clean_sha256(): void
    {
        Storage::fake('local');

        $tenant = Tenant::create([
            'name' => 'Synthetic Attachment Verify Clinic',
            'slug' => 'synthetic-att-'.uniqid(),
            'status' => 'active',
        ]);
        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);
        $doctor = User::create([
            'first_name' => 'Doc',
            'last_name' => 'Test',
            'email' => 'doc.'.uniqid().'@synthetic.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $crypto = app(PatientCryptoService::class);
        $phone = $crypto->encryptPhone('+639170000000');
        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'DOM-A-01',
            'first_name' => 'Test',
            'last_name' => 'Patient',
            'gender' => 'male',
            'dob' => '1990-01-01',
            'phone_ciphertext' => $phone['ciphertext'],
            'phone_lookup_hmac' => $phone['hmac'],
            'status' => 'active',
        ]);
        $visit = PatientVisit::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        $tempRoot = sys_get_temp_dir().'/dom_verify_'.uniqid();
        @mkdir($tempRoot."/private/tenants/{$tenant->id}/encounters/{$visit->id}", 0750, true);
        $relPath = "tenants/{$tenant->id}/encounters/{$visit->id}/scan.png";
        $pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
        file_put_contents($tempRoot.'/private/'.$relPath, $pngBytes);
        $sha = hash('sha256', $pngBytes);

        $att = VisitAttachment::withoutGlobalScopes()->create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'visit_id' => $visit->id,
            'patient_id' => $patient->id,
            'uploaded_by_user_id' => $doctor->id,
            'attachment_type' => 'xray',
            'file_path' => $relPath,
            'file_name' => 'scan.png',
            'file_size' => strlen($pngBytes),
            'mime_type' => 'image/png',
            'sha256' => $sha,
            'scan_status' => VisitAttachment::SCAN_STATUS_CLEAN,
            'scanned_at' => now(),
            'scan_engine' => 'clamav',
        ]);

        $service = app(DentraStagingToProductionMigrationService::class);
        $ref = new \ReflectionMethod($service, 'verifyVisitAttachmentsOnDisk');
        $ref->setAccessible(true);

        try {
            $ok = $ref->invoke($service, $tempRoot, DB::connection());
            $this->assertSame(1, $ok['verified']);

            $att->update(['scan_status' => VisitAttachment::SCAN_STATUS_SCAN_ERROR]);

            $this->expectException(RuntimeException::class);
            $this->expectExceptionMessage('not scanned clean');
            $ref->invoke($service, $tempRoot, DB::connection());
        } finally {
            @unlink($tempRoot.'/private/'.$relPath);
            @rmdir($tempRoot."/private/tenants/{$tenant->id}/encounters/{$visit->id}");
            @rmdir($tempRoot."/private/tenants/{$tenant->id}/encounters");
            @rmdir($tempRoot."/private/tenants/{$tenant->id}");
            @rmdir($tempRoot.'/private/tenants');
            @rmdir($tempRoot.'/private');
            @rmdir($tempRoot);
        }
    }
}
