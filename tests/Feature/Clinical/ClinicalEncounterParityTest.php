<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class ClinicalEncounterParityTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA;

    private Branch $branchB;

    private User $dentistA;

    private User $dentistB;

    private Patient $patientA;

    private PatientVisit $visitA;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('local');
        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Setup Tenant A
        $this->tenantA = Tenant::create([
            'name' => 'SmileCare Clinic A',
            'slug' => 'smilecare-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchA = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Main Branch A',
            'slug' => 'main-branch-a-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentistA = User::create([
            'first_name' => 'Robert',
            'last_name' => 'Santos',
            'email' => 'robert.santos.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'user_id' => $this->dentistA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $adminA = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Verifier',
            'email' => 'admin.verifier.'.uniqid().'@smilecare.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $adminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        $dentistProfileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA->id,
            'license_number' => 'DENT-10001',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $dentistProfileA->verify($adminA);

        $phoneEnc = $this->cryptoService->encryptPhone('+639171234567');
        $emailEnc = $this->cryptoService->encryptEmail('maria.clara@example.test');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'dob' => '1995-05-15',
            'gender' => 'female',
            'chart_number' => 'CH-1001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'branch_id' => $this->branchA->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        $this->visitA = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->dentistA->id,
            'treating_doctor_id' => $this->dentistA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => 'Severe toothache lower left molar',
        ]);

        // 2. Setup Tenant B (Attacker / Isolated Tenant)
        $this->tenantB = Tenant::create([
            'name' => 'Dental Care B',
            'slug' => 'dental-care-b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B',
            'slug' => 'branch-b-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);

        $this->dentistB = User::create([
            'first_name' => 'External',
            'last_name' => 'Doctor',
            'email' => 'external.b.'.uniqid().'@dentalb.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->dentistB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantContext::set(new TenantContext(
            $this->tenantA->id,
            $this->tenantA->slug,
            $this->tenantA->name,
            'active',
            $this->dentistA->id,
            'doctor'
        ));

        BranchContext::set(new BranchContext(
            $this->branchA->id,
            $this->tenantA->id,
            $this->branchA->name,
            'active',
            $this->dentistA->id,
            'doctor'
        ));
    }

    protected function tearDown(): void
    {
        TenantContext::clear();
        BranchContext::clear();
        parent::tearDown();
    }

    public function test_doctor_can_upload_visit_attachment(): void
    {
        $file = UploadedFile::fake()->create('panoramic_xray.jpg', 150, 'image/jpeg');

        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $file,
                'attachment_type' => 'xray',
                'caption' => 'Pre-op panoramic radiograph',
            ]);

        $response->assertCreated()
            ->assertJsonPath('success', true)
            ->assertJsonPath('attachment.attachment_type', 'xray')
            ->assertJsonPath('attachment.caption', 'Pre-op panoramic radiograph')
            ->assertJsonPath('attachment.file_name', 'panoramic_xray.jpg');

        $attachmentId = $response->json('attachment.id');
        $this->assertDatabaseHas('visit_attachments', [
            'id' => $attachmentId,
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'attachment_type' => 'xray',
            'caption' => 'Pre-op panoramic radiograph',
        ]);
    }

    public function test_visit_attachment_enforces_maximum_five_files_limit(): void
    {
        for ($i = 1; $i <= 5; $i++) {
            $file = UploadedFile::fake()->create("image_{$i}.jpg", 50, 'image/jpeg');
            $res = $this->actingAs($this->dentistA)
                ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                    'file' => $file,
                    'attachment_type' => 'clinical_photo',
                    'caption' => "Photo {$i}",
                ]);
            $res->assertCreated();
        }

        // 6th upload must be rejected
        $extraFile = UploadedFile::fake()->create('overflow.jpg', 50, 'image/jpeg');
        $rejectResponse = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $extraFile,
                'attachment_type' => 'clinical_photo',
                'caption' => 'Overflow photo',
            ]);

        $rejectResponse->assertStatus(422)
            ->assertJsonPath('success', false)
            ->assertJsonPath('message', 'Maximum 5 attachments per visit. Remove an existing image first.');
    }

    public function test_cannot_upload_attachment_to_completed_visit(): void
    {
        $this->visitA->update(['status' => 'completed']);

        $file = UploadedFile::fake()->create('after_treatment.jpg', 50, 'image/jpeg');
        $response = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $file,
                'attachment_type' => 'after',
            ]);

        $response->assertStatus(422)
            ->assertJsonPath('message', 'Cannot upload attachments to a completed visit.');
    }

    public function test_doctor_can_view_and_download_attachment(): void
    {
        $file = UploadedFile::fake()->create('exam_photo.png', 50, 'image/png');
        $uploadRes = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $file,
                'attachment_type' => 'clinical_photo',
            ]);
        $uploadRes->assertCreated();
        $attachmentId = $uploadRes->json('attachment.id');

        $viewRes = $this->actingAs($this->dentistA)
            ->get("/app/clinical/encounters/{$this->visitA->id}/attachments/{$attachmentId}");

        $viewRes->assertOk();
    }

    public function test_multi_tenant_isolation_cross_tenant_attachment_access_blocked(): void
    {
        $file = UploadedFile::fake()->create('confidential.jpg', 50, 'image/jpeg');
        $uploadRes = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $file,
                'attachment_type' => 'xray',
            ]);
        $attachmentId = $uploadRes->json('attachment.id');

        // Switch to Tenant B
        TenantContext::set(new TenantContext(
            $this->tenantB->id,
            $this->tenantB->slug,
            $this->tenantB->name,
            'active',
            $this->dentistB->id,
            'doctor'
        ));
        BranchContext::set(new BranchContext(
            $this->branchB->id,
            $this->tenantB->id,
            $this->branchB->name,
            'active',
            $this->dentistB->id,
            'doctor'
        ));

        // Attempt viewing
        $viewRes = $this->actingAs($this->dentistB)
            ->withSession([
                'active_tenant_id' => $this->tenantB->id,
                'active_branch_id' => $this->branchB->id,
            ])
            ->get("/app/clinical/encounters/{$this->visitA->id}/attachments/{$attachmentId}");
        $viewRes->assertNotFound();

        // Attempt deleting
        $delRes = $this->actingAs($this->dentistB)
            ->withSession([
                'active_tenant_id' => $this->tenantB->id,
                'active_branch_id' => $this->branchB->id,
            ])
            ->deleteJson("/app/clinical/encounters/{$this->visitA->id}/attachments/{$attachmentId}");
        $delRes->assertNotFound();
    }

    public function test_doctor_can_delete_attachment(): void
    {
        $file = UploadedFile::fake()->create('to_delete.jpg', 50, 'image/jpeg');
        $uploadRes = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/attachments", [
                'file' => $file,
                'attachment_type' => 'other',
            ]);
        $attachmentId = $uploadRes->json('attachment.id');

        $delRes = $this->actingAs($this->dentistA)
            ->deleteJson("/app/clinical/encounters/{$this->visitA->id}/attachments/{$attachmentId}");

        $delRes->assertOk()
            ->assertJsonPath('success', true);

        $this->assertDatabaseMissing('visit_attachments', [
            'id' => $attachmentId,
        ]);
    }

    public function test_doctor_can_save_treatment_ledger_rows_and_calculates_balance(): void
    {
        $payload = [
            'rows' => [
                [
                    'ledger_date' => '2026-11-02',
                    'tooth_number' => '11',
                    'finding' => 'Dental Cleaning & Oral Prophylaxis',
                    'fee' => 1500.00,
                    'discount_amount' => 0.00,
                    'paid_amount' => 1500.00,
                    'sort_order' => 0,
                ],
                [
                    'ledger_date' => '2026-11-02',
                    'tooth_number' => '16',
                    'finding' => 'Composite Restoration (Posterior)',
                    'fee' => 1200.00,
                    'discount_amount' => 200.00,
                    'paid_amount' => 500.00,
                    'sort_order' => 1,
                ],
            ],
        ];

        $saveRes = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", $payload);

        $saveRes->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonCount(2, 'rows')
            ->assertJsonPath('visit_totals.fee', 2700)
            ->assertJsonPath('visit_totals.discount', 200)
            ->assertJsonPath('visit_totals.net', 2500)
            ->assertJsonPath('visit_totals.paid', 2000)
            ->assertJsonPath('visit_totals.balance', 500)
            ->assertJsonPath('patient_balance_summary.running_balance', 500);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'tooth_number' => '11',
            'fee' => 1500.00,
            'paid_amount' => 1500.00,
        ]);

        $this->assertDatabaseHas('visit_treatment_ledgers', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'tooth_number' => '16',
            'fee' => 1200.00,
            'discount_amount' => 200.00,
            'paid_amount' => 500.00,
        ]);
    }

    public function test_completed_visit_ledger_edit_generates_immutable_audit_log(): void
    {
        // First save while open
        $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", [
                'rows' => [
                    [
                        'ledger_date' => '2026-11-02',
                        'tooth_number' => '21',
                        'finding' => 'Consultation',
                        'fee' => 500.00,
                        'discount_amount' => 0.00,
                        'paid_amount' => 500.00,
                    ],
                ],
            ]);

        // Mark visit completed
        $this->visitA->update(['status' => 'completed']);

        // Doctor edits ledger post-completion
        $editRes = $this->actingAs($this->dentistA)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", [
                'edit_reason' => 'Corrected tooth number from 21 to 22',
                'rows' => [
                    [
                        'ledger_date' => '2026-11-02',
                        'tooth_number' => '22',
                        'finding' => 'Consultation',
                        'fee' => 500.00,
                        'discount_amount' => 0.00,
                        'paid_amount' => 500.00,
                    ],
                ],
            ]);

        $editRes->assertOk();

        $this->assertDatabaseHas('ledger_edit_logs', [
            'tenant_id' => $this->tenantA->id,
            'visit_id' => $this->visitA->id,
            'edit_reason' => 'Corrected tooth number from 21 to 22',
            'edited_by_user_id' => $this->dentistA->id,
        ]);
    }

    public function test_multi_tenant_isolation_cross_tenant_ledger_access_blocked(): void
    {
        // Switch to Tenant B
        TenantContext::set(new TenantContext(
            $this->tenantB->id,
            $this->tenantB->slug,
            $this->tenantB->name,
            'active',
            $this->dentistB->id,
            'doctor'
        ));
        BranchContext::set(new BranchContext(
            $this->branchB->id,
            $this->tenantB->id,
            $this->branchB->name,
            'active',
            $this->dentistB->id,
            'doctor'
        ));

        // Tenant B attempt index
        $indexRes = $this->actingAs($this->dentistB)
            ->getJson("/app/clinical/encounters/{$this->visitA->id}/ledger");
        $indexRes->assertNotFound();

        // Tenant B attempt save
        $saveRes = $this->actingAs($this->dentistB)
            ->postJson("/app/clinical/encounters/{$this->visitA->id}/ledger", [
                'rows' => [],
            ]);
        $saveRes->assertNotFound();
    }
}
