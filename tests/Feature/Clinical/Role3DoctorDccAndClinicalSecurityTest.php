<?php

namespace Tests\Feature\Clinical;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\ClinicalFollowUp;
use App\Models\ClinicalNote;
use App\Models\ClinicalNoteAmendment;
use App\Models\DentistProfile;
use App\Models\DentistSchedule;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\SecurityAuditEvent;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\VisitAttachment;
use App\Models\VisitTreatmentLedger;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class Role3DoctorDccAndClinicalSecurityTest extends TestCase
{
    use RefreshDatabase;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $ownerA;

    private User $verifiedDoctorA;

    private User $verifiedDoctorA2;

    private User $unverifiedDoctorA;

    private User $revokedDoctorA;

    private User $staffA;

    private User $patientUserA;

    private User $verifiedDoctorB;

    private Patient $patientA;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        $pinnedNow = Carbon::parse('2026-12-14 10:00:00', 'Asia/Manila');
        Carbon::setTestNow($pinnedNow);
        CarbonImmutable::setTestNow($pinnedNow);

        Storage::fake('local');
        MockSubscriptionProvider::clearOverrides();
        $this->cryptoService = app(PatientCryptoService::class);

        // Tenant A (Clinic Pro)
        $this->tenantA = Tenant::create([
            'name' => 'QA Role 3 Clinic A',
            'slug' => 'qa-role3-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        TenantSubscription::create([
            'tenant_id' => $this->tenantA->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(30),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);

        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-pro',
                ['emr', 'queue', 'clinic_billing', 'billing', 'patient_management', 'appointments', 'multi_branch']
            )
        );

        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Main Branch',
            'slug' => 'makati-main-'.uniqid(),
            'code' => 'MKT',
            'status' => 'active',
            'is_main' => true,
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Annex Branch',
            'slug' => 'bgc-annex-'.uniqid(),
            'code' => 'BGC',
            'status' => 'active',
            'is_main' => false,
            'timezone' => 'Asia/Manila',
        ]);

        // Clinic Owner / Admin (without DentistProfile)
        $this->ownerA = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Owner',
            'email' => 'owner.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->ownerA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->ownerA->id,
            'role' => 'branch_admin',
            'status' => 'active',
        ]);

        // Verified Dentist A (Branch A1 only)
        $this->verifiedDoctorA = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Rostova',
            'email' => 'elena.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->verifiedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->verifiedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileA = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->verifiedDoctorA->id,
            'license_number' => 'PRC-123456',
            'specialization' => 'Endodontics',
            'can_prescribe' => true,
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profileA->verify($this->ownerA);

        $todayCode = strtolower(now('Asia/Manila')->format('D'));
        DentistSchedule::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'dentist_user_id' => $this->verifiedDoctorA->id,
            "{$todayCode}_working" => true,
            "{$todayCode}_start" => '08:00',
            "{$todayCode}_end" => '17:00',
            'lunch_start' => '12:00',
            'lunch_end' => '13:00',
            'slot_duration_minutes' => 60,
        ]);

        // Second Verified Dentist in Tenant A (for horizontal lookup test)
        $this->verifiedDoctorA2 = User::create([
            'first_name' => 'Marco',
            'last_name' => 'Diaz',
            'email' => 'marco.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->verifiedDoctorA2->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->verifiedDoctorA2->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileA2 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->verifiedDoctorA2->id,
            'license_number' => 'PRC-654321',
            'specialization' => 'Orthodontics',
            'can_supervise' => true,
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profileA2->verify($this->ownerA);

        // Unverified Dentist A
        $this->unverifiedDoctorA = User::create([
            'first_name' => 'Pending',
            'last_name' => 'Practitioner',
            'email' => 'unverified.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->unverifiedDoctorA->id,
            'license_number' => null,
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);

        // Revoked Dentist A
        $this->revokedDoctorA = User::create([
            'first_name' => 'Revoked',
            'last_name' => 'Practitioner',
            'email' => 'revoked.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->revokedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->revokedDoctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $revokedProfile = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->revokedDoctorA->id,
            'license_number' => 'PRC-999000',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $revokedProfile->verify($this->ownerA);
        $revokedProfile->revoke($this->ownerA);

        // Staff (Receptionist) A
        $this->staffA = User::create([
            'first_name' => 'Ana',
            'last_name' => 'Reception',
            'email' => 'staff.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->staffA->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Patient Role User A
        $this->patientUserA = User::create([
            'first_name' => 'Portal',
            'last_name' => 'Patient',
            'email' => 'patient.role3.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'patient',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->patientUserA->id,
            'role' => 'patient',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // Clinical Patient A in Branch A1
        $phoneEnc = $this->cryptoService->encryptPhone('+639171234500');
        $emailEnc = $this->cryptoService->encryptEmail('juan.qa@dentra.test');
        $allergiesEnc = $this->cryptoService->encryptClinicalText('Penicillin');
        $alertsEnc = $this->cryptoService->encryptClinicalText('Mild Hypertension');

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'dob' => '1989-03-10',
            'gender' => 'male',
            'chart_number' => 'QA-2026-001',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'allergies_ciphertext' => $allergiesEnc,
            'medical_alerts_ciphertext' => $alertsEnc,
            'status' => 'active',
            'primary_doctor_id' => $this->verifiedDoctorA->id,
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA->id,
            'branch_id' => $this->branchA1->id,
            'status' => 'active',
            'assigned_at' => now(),
        ]);

        // Tenant B (for strict cross-tenant isolation)
        $this->tenantB = Tenant::create([
            'name' => 'External Clinic B',
            'slug' => 'ext-clinic-b-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        TenantSubscription::create([
            'tenant_id' => $this->tenantB->id,
            'plan_code' => 'clinic-pro',
            'status' => 'active',
            'effective_from' => now()->subDays(5),
            'expires_at' => now()->addDays(30),
            'entitlements' => ['appointments', 'patients', 'patient_management', 'emr', 'clinic_billing', 'billing', 'queue', 'follow_up', 'reports', 'data_export', 'standard_operations']
        ]);
        MockSubscriptionProvider::setMockOverride(
            $this->tenantB->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-pro',
                ['emr', 'queue', 'clinic_billing', 'billing', 'patient_management', 'appointments']
            )
        );
        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Branch B Main',
            'slug' => 'branch-b-'.uniqid(),
            'code' => 'BRB',
            'status' => 'active',
            'is_main' => true,
            'timezone' => 'Asia/Manila',
        ]);
        $ownerB = User::create([
            'first_name' => 'Owner',
            'last_name' => 'TenantB',
            'email' => 'owner.b.'.uniqid().'@ext.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $ownerB->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $this->verifiedDoctorB = User::create([
            'first_name' => 'Marcus',
            'last_name' => 'Vance',
            'email' => 'marcus.b.'.uniqid().'@ext.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->verifiedDoctorB->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $this->tenantB->id,
            'branch_id' => $this->branchB->id,
            'user_id' => $this->verifiedDoctorB->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profileB = DentistProfile::create([
            'tenant_id' => $this->tenantB->id,
            'user_id' => $this->verifiedDoctorB->id,
            'license_number' => 'PRC-B-10101',
            'specialization' => 'General Dentistry',
            'status' => 'active',
            'queue_status' => 'available',
        ]);
        $profileB->verify($ownerB);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        CarbonImmutable::setTestNow();
        TenantContext::clear();
        BranchContext::clear();
        MockSubscriptionProvider::clearOverrides();
        parent::tearDown();
    }

    private function actWithContext(Tenant $tenant, Branch $branch, User $user, string $role, bool $isOrgAdminBypass = false): self
    {
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: 'active',
            userId: (int) $user->id,
            role: $role,
            timezone: 'Asia/Manila',
            currency: 'PHP',
            tenant: $tenant
        ));

        BranchContext::set(new BranchContext(
            branchId: (int) $branch->id,
            tenantId: (int) $tenant->id,
            branchName: (string) $branch->name,
            status: 'active',
            userId: (int) $user->id,
            role: $role,
            isOrgAdminBypass: $isOrgAdminBypass,
            branch: $branch
        ));

        return $this->actingAs($user)
            ->withSession([
                'active_tenant_id' => $tenant->id,
                'active_branch_id' => $branch->id,
            ])
            ->withHeaders([
                'X-Tenant-ID' => (string) $tenant->id,
                'X-Branch-ID' => (string) $branch->id,
            ]);
    }

    public function test_verified_doctor_completes_full_dcc_and_clinical_lifecycle(): void
    {
        $today = Carbon::now('Asia/Manila')->toDateString();

        // Seed a prior completed visit + planned ledger item + follow-up so DCC & Timeline render real history
        $pastVisit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->verifiedDoctorA->id,
            'treating_doctor_id' => $this->verifiedDoctorA->id,
            'status' => 'completed',
            'visit_type' => 'consultation',
            'started_at' => now()->subDays(10),
            'completed_at' => now()->subDays(10)->addHour(),
            'chief_complaint' => 'Previous sensitivity check',
        ]);
        VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $pastVisit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->verifiedDoctorA->id,
            'ledger_date' => now()->subDays(10)->toDateString(),
            'tooth_number' => '16',
            'finding' => 'Proposed Crown Restoration',
            'status' => 'planned',
            'fee' => 12000.00,
        ]);
        ClinicalFollowUp::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'source_visit_id' => $pastVisit->id,
            'responsible_user_id' => $this->verifiedDoctorA->id,
            'followup_type' => ClinicalFollowUp::TYPE_TREATMENT_PLAN,
            'recommended_due_date' => now()->addDays(2)->format('Y-m-d'),
            'interval_label' => '1 week review',
            'status' => ClinicalFollowUp::STATUS_SCHEDULED,
            'notes' => 'Re-evaluate tooth #16 percussion',
        ]);

        // Waiting ticket for verifiedDoctorA
        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->verifiedDoctorA->id,
            'queue_number' => 1,
            'queue_code' => 'A-001',
            'queue_date' => $today,
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);

        // 1. DCC summary & Inertia page include real practitioner credentials, todaySchedule, plans, and follow-ups
        $dccSummaryRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->getJson('/app/dcc/summary');
        $dccSummaryRes->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('doctor.verification_status', 'verified')
            ->assertJsonPath('doctor.license_number', 'PRC-123456')
            ->assertJsonPath('doctor.can_prescribe', true)
            ->assertJsonPath('todaySchedule.is_working_day', true)
            ->assertJsonPath('counters.waiting', 1)
            ->assertJsonPath('counters.pendingPlans', 1)
            ->assertJsonPath('counters.followUpsDue', 1);

        $dccPageRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->get('/app/dcc');
        $dccPageRes->assertOk();

        // 2. Call waiting patient -> directly promotes to 'current' and creates single open encounter
        $callRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/queue/tickets/{$ticket->id}/call");
        $callRes->assertOk()->assertJsonPath('success', true)->assertJsonPath('ticket.status', 'current');
        $visitId = (int) $callRes->json('ticket.visit_id');
        $this->assertGreaterThan(0, $visitId);

        $openVisitsCount = PatientVisit::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantA->id)
            ->where('queue_ticket_id', $ticket->id)
            ->where('status', 'open')
            ->count();
        $this->assertSame(1, $openVisitsCount);

        // 3. Open clinical workspace -> check decrypted safety banners, credentials, and patient history
        $workspaceRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->withHeaders(['Accept' => 'application/json'])
            ->getJson("/app/clinical/encounters/{$visitId}");
        $workspaceRes->assertOk()
            ->assertJsonPath('encounter.patient.allergies.0', 'Penicillin')
            ->assertJsonPath('encounter.patient.medical_alerts.0', 'Mild Hypertension')
            ->assertJsonPath('encounter.treating_doctor.is_verified', true)
            ->assertJsonPath('encounter.treating_doctor.license_number', 'PRC-123456')
            ->assertJsonCount(2, 'encounter.patient_history.past_visits');

        // 4. Save SOAP draft -> premature amendment fails with 422 -> sign & lock -> post-sign amendment succeeds
        $draftRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/notes", [
                'subjective' => 'Patient reports lingering cold sensitivity on #11.',
                'objective' => 'Mesial caries visible on #11, vital pulp response.',
                'assessment' => 'Class III dental caries on tooth #11.',
                'plan' => 'Composite restoration #11 under local anesthesia.',
                'version' => 1,
                'sign' => false,
            ]);
        $draftRes->assertOk()
            ->assertJsonPath('is_locked', false)
            ->assertJsonPath('version', 2);

        $this->assertTrue(SecurityAuditEvent::withoutGlobalScopes()->where('action', 'clinical_note.saved')->where('tenant_id', $this->tenantA->id)->exists());

        $prematureAmend = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/amendments", [
                'amendment_text' => 'Too early to amend draft',
                'reason' => 'Testing premature gate',
            ]);
        $prematureAmend->assertStatus(422);

        $signRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/notes", [
                'subjective' => 'Patient reports lingering cold sensitivity on #11.',
                'objective' => 'Mesial caries visible on #11, vital pulp response.',
                'assessment' => 'Class III dental caries on tooth #11.',
                'plan' => 'Composite restoration #11 completed with A2 resin.',
                'version' => 2,
                'sign' => true,
            ]);
        $signRes->assertOk()
            ->assertJsonPath('is_locked', true)
            ->assertJsonPath('signed_by_license', 'PRC-123456');

        $this->assertTrue(SecurityAuditEvent::withoutGlobalScopes()->where('action', 'clinical_note.signed')->where('tenant_id', $this->tenantA->id)->exists());

        // Locked SOAP note blocks direct edit (422) and accepts signed amendment (200)
        $blockedEdit = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/notes", [
                'subjective' => 'Attempted silent overwrite',
                'version' => 3,
            ]);
        $blockedEdit->assertStatus(422);

        $amendRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/amendments", [
                'amendment_text' => 'Post-operative occlusion checked and adjusted comfortably.',
                'reason' => 'Post-procedure occlusal clarification',
            ]);
        $amendRes->assertOk()->assertJsonPath('success', true);
        $this->assertSame(1, ClinicalNoteAmendment::withoutGlobalScopes()->whereHas('clinicalNote', fn ($q) => $q->withoutGlobalScopes()->where('visit_id', $visitId))->count());
        $this->assertTrue(SecurityAuditEvent::withoutGlobalScopes()->where('action', 'clinical_note.amended')->where('tenant_id', $this->tenantA->id)->exists());

        // 5. Record FDI adult (#11) & pediatric (#55) tooth conditions and reject invalid teeth (99, 19, 56)
        $odoAdult = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
                'surfaces' => ['M'],
                'severity' => 'moderate',
                'notes' => 'Mesial lesion charted',
            ]);
        $odoAdult->assertOk()->assertJsonPath('success', true);

        $odoPed = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/odontogram/conditions", [
                'tooth_numbers' => [55],
                'condition' => 'restored',
                'surfaces' => ['O'],
            ]);
        $odoPed->assertOk()->assertJsonPath('success', true);
        $this->assertSame(2, PatientToothRecord::withoutGlobalScopes()->where('visit_id', $visitId)->where('is_active', true)->count());

        foreach ([99, 19, 56] as $invalidTooth) {
            $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
                ->postJson("/app/clinical/encounters/{$visitId}/odontogram/conditions", [
                    'tooth_numbers' => [$invalidTooth],
                    'condition' => 'caries',
                ])
                ->assertStatus(422);
        }

        // 6. Save treatment ledger procedure row (signed by doctor)
        $ledgerRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/ledger", [
                'rows' => [
                    [
                        'ledger_date' => $today,
                        'tooth_number' => '11',
                        'finding' => 'Composite Resin Restoration (Class III)',
                        'status' => 'completed',
                        'fee' => 2500.00,
                        'discount_amount' => 0,
                        'paid_amount' => 1000.00,
                        'tdy' => true,
                    ],
                ],
            ]);
        $ledgerRes->assertOk()->assertJsonPath('success', true);
        $savedLedgerRow = VisitTreatmentLedger::withoutGlobalScopes()->where('visit_id', $visitId)->firstOrFail();
        $this->assertSame($this->verifiedDoctorA->id, (int) $savedLedgerRow->signed_by_user_id);

        // 7. Upload clinical attachment and stream securely with nosniff + private no-store
        $uploadRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/attachments", [
                'file' => UploadedFile::fake()->create('periapical-11.jpg', 64, 'image/jpeg'),
                'attachment_type' => 'xray',
                'caption' => 'Pre-op PA #11',
            ]);
        $uploadRes->assertCreated()->assertJsonPath('success', true);
        $attachmentId = (int) $uploadRes->json('attachment.id');

        $streamRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->get("/app/clinical/encounters/{$visitId}/attachments/{$attachmentId}");
        $streamRes->assertOk();
        $this->assertSame('nosniff', strtolower((string) $streamRes->headers->get('X-Content-Type-Options')));

        // 8. Complete clinical encounter + schedule follow-up + generate formal invoice & billing summary
        $completeRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitId}/complete", [
                'follow_up_decision' => 'scheduled',
                'follow_up_date' => now('Asia/Manila')->addDays(14)->toDateString(),
                'follow_up_time' => '10:00',
                'follow_up_scheduling_type' => 'fixed_one_hour',
                'follow_up_notes' => '2-week sensitivity & margin polish follow-up',
                'clinical_summary' => 'Composite restoration #11 completed smoothly.',
            ]);
        $completeRes->assertOk()->assertJsonPath('success', true);

        $completedVisit = PatientVisit::withoutGlobalScopes()->findOrFail($visitId);
        $this->assertSame('completed', $completedVisit->status);
        $this->assertTrue((bool) ClinicalNote::withoutGlobalScopes()->where('visit_id', $visitId)->value('is_locked'));
        $this->assertTrue(Invoice::withoutGlobalScopes()->where('visit_id', $visitId)->where('tenant_id', $this->tenantA->id)->exists());
        $this->assertTrue(SecurityAuditEvent::withoutGlobalScopes()->where('action', 'clinical_encounter.completed')->where('tenant_id', $this->tenantA->id)->exists());

        $billingSummaryRes = $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->getJson("/app/clinical/encounters/{$visitId}/billing-summary");
        $billingSummaryRes->assertOk()->assertJsonPath('success', true);
    }

    public function test_horizontal_doctor_lookup_restricted_to_supervisors_and_allows_admin_dcc_view(): void
    {
        // Ordinary doctor cannot inspect another doctor's DCC summary via ?doctor_id=
        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->getJson("/app/dcc/summary?doctor_id={$this->verifiedDoctorA2->id}")
            ->assertStatus(403);

        // Non-clinician Clinic Owner (without DentistProfile) cannot inspect DCC directly
        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->getJson("/app/dcc/summary?doctor_id={$this->verifiedDoctorA->id}")
            ->assertStatus(403);

        // Supervising verified doctor CAN inspect another doctor's DCC queue in Tenant A
        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA2, 'doctor')
            ->getJson("/app/dcc/summary?doctor_id={$this->verifiedDoctorA->id}")
            ->assertOk()
            ->assertJsonPath('doctor.id', $this->verifiedDoctorA->id);
    }

    public function test_unverified_and_revoked_doctor_blocked_from_dcc_queue_calling_and_clinical_mutations(): void
    {
        $visit = $this->createOpenVisitForDoctor($this->verifiedDoctorA);
        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->unverifiedDoctorA->id,
            'queue_number' => 2,
            'queue_code' => 'A-002',
            'queue_date' => now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);

        foreach ([$this->unverifiedDoctorA, $this->revokedDoctorA] as $blockedDoctor) {
            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->getJson('/app/dcc/summary')
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->postJson("/app/queue/tickets/{$ticket->id}/call")
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->getJson("/app/clinical/encounters/{$visit->id}")
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                    'subjective' => 'Unauthorized SOAP entry',
                    'version' => 1,
                ])
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                    'tooth_numbers' => [11],
                    'condition' => 'caries',
                ])
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                    'rows' => [
                        [
                            'ledger_date' => now('Asia/Manila')->toDateString(),
                            'tooth_number' => '11',
                            'finding' => 'Unauthorized procedure',
                            'fee' => 1000,
                        ],
                    ],
                ])
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->postJson("/app/clinical/encounters/{$visit->id}/attachments", [
                    'file' => UploadedFile::fake()->create('blocked.jpg', 20, 'image/jpeg'),
                    'attachment_type' => 'xray',
                ])
                ->assertStatus(403);

            $this->actWithContext($this->tenantA, $this->branchA1, $blockedDoctor, 'doctor')
                ->postJson("/app/clinical/encounters/{$visit->id}/complete", [
                    'follow_up_decision' => 'none',
                ])
                ->assertStatus(403);
        }
    }

    public function test_clinic_admin_without_verified_dentist_profile_cannot_author_clinical_records_or_call_chair(): void
    {
        $visit = $this->createOpenVisitForDoctor($this->verifiedDoctorA);
        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->verifiedDoctorA->id,
            'queue_number' => 3,
            'queue_code' => 'A-003',
            'queue_date' => now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);

        // Even org_owner without a verified DentistProfile cannot author clinical records or call chairside patients
        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->getJson("/app/clinical/encounters/{$visit->id}")
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->postJson("/app/queue/tickets/{$ticket->id}/call")
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Owner attempting clinical authoring',
                'version' => 1,
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->postJson("/app/clinical/encounters/{$visit->id}/attachments", [
                'file' => UploadedFile::fake()->create('owner.jpg', 20, 'image/jpeg'),
                'attachment_type' => 'other',
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->ownerA, 'org_owner', true)
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403);
    }

    public function test_receptionist_staff_and_patient_blocked_from_clinical_authoring_while_staff_payment_preserved(): void
    {
        $visit = $this->createOpenVisitForDoctor($this->verifiedDoctorA);
        $today = now('Asia/Manila')->toDateString();

        $ledgerRow = VisitTreatmentLedger::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->verifiedDoctorA->id,
            'signed_by_user_id' => $this->verifiedDoctorA->id,
            'ledger_date' => $today,
            'tooth_number' => '16',
            'finding' => 'Oral Prophylaxis',
            'status' => 'in_progress',
            'fee' => 1500.00,
            'discount_amount' => 0,
            'paid_amount' => 0,
        ]);

        // Receptionist cannot access the clinical encounter workspace or author clinical notes, odontogram, attachments, new procedures, or complete visits
        $this->actWithContext($this->tenantA, $this->branchA1, $this->staffA, 'staff')
            ->getJson("/app/clinical/encounters/{$visit->id}")
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->staffA, 'staff')
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Staff trying SOAP edit',
                'version' => 1,
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->staffA, 'staff')
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_numbers' => [16],
                'condition' => 'caries',
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->staffA, 'staff')
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [
                    [
                        'id' => $ledgerRow->id,
                        'ledger_date' => $today,
                        'tooth_number' => '16',
                        'finding' => 'Altered Clinical Finding',
                        'fee' => 1500.00,
                        'discount_amount' => 0,
                        'paid_amount' => 1500.00,
                    ],
                ],
            ])
            ->assertStatus(403);

        // Receptionist CAN collect payment in-place without clobbering doctor signature
        $this->actWithContext($this->tenantA, $this->branchA1, $this->staffA, 'staff')
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [
                    [
                        'id' => $ledgerRow->id,
                        'ledger_date' => $today,
                        'tooth_number' => '16',
                        'finding' => 'Oral Prophylaxis',
                        'fee' => 1500.00,
                        'discount_amount' => 0,
                        'paid_amount' => 1500.00,
                    ],
                ],
            ])
            ->assertOk();

        $ledgerRow->refresh();
        $this->assertEquals(1500.00, (float) $ledgerRow->paid_amount);
        $this->assertSame($this->verifiedDoctorA->id, (int) $ledgerRow->signed_by_user_id);

        // Patient role cannot access DCC, clinical encounter workspace, or mutate clinical records
        $this->actWithContext($this->tenantA, $this->branchA1, $this->patientUserA, 'patient')
            ->getJson('/app/dcc/summary')
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->patientUserA, 'patient')
            ->getJson("/app/clinical/encounters/{$visit->id}")
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->patientUserA, 'patient')
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Patient self-editing SOAP',
                'version' => 1,
            ])
            ->assertStatus(403);
    }

    public function test_cross_branch_and_cross_tenant_isolation_for_doctor_operations(): void
    {
        $visitA1 = $this->createOpenVisitForDoctor($this->verifiedDoctorA);

        // Create open visit in Branch A2 where verifiedDoctorA has NO BranchMembership
        $visitA2 = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $this->verifiedDoctorA->id,
            'treating_doctor_id' => $this->verifiedDoctorA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        // Cross-branch write blocked
        $this->actWithContext($this->tenantA, $this->branchA2, $this->verifiedDoctorA, 'doctor')
            ->getJson('/app/dcc/summary')
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitA2->id}/notes", [
                'subjective' => 'Cross-branch SOAP mutation',
                'version' => 1,
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitA2->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ])
            ->assertStatus(403);

        // Cross-tenant isolation (Verified Doctor B attempting to mutate Tenant A's visit)
        $this->actWithContext($this->tenantB, $this->branchB, $this->verifiedDoctorB, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitA1->id}/notes", [
                'subjective' => 'Cross-tenant hijack attempt',
                'version' => 1,
            ])
            ->assertNotFound();

        $this->actWithContext($this->tenantB, $this->branchB, $this->verifiedDoctorB, 'doctor')
            ->postJson("/app/clinical/encounters/{$visitA1->id}/complete", [
                'follow_up_decision' => 'none',
            ])
            ->assertNotFound();
    }

    public function test_expired_read_only_and_starter_plan_block_clinical_operations(): void
    {
        $visit = $this->createOpenVisitForDoctor($this->verifiedDoctorA);
        $ticket = QueueTicket::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'dentist_user_id' => $this->verifiedDoctorA->id,
            'queue_number' => 4,
            'queue_code' => 'A-004',
            'queue_date' => now('Asia/Manila')->toDateString(),
            'status' => 'waiting',
            'queue_type' => 'fixed_one_hour',
            'checked_in_by_user_id' => $this->staffA->id,
            'check_in_time' => now(),
            'revision' => 1,
        ]);

        // 1. Expired read-only state blocks all queue & clinical mutations while allowing read-only DCC summary view
        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                SubscriptionState::EXPIRED,
                'clinic-pro',
                ['emr', 'queue', 'clinic_billing', 'billing', 'patient_management', 'appointments']
            )
        );

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->getJson('/app/dcc/summary')
            ->assertOk();

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/queue/tickets/{$ticket->id}/call")
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visit->id}/notes", [
                'subjective' => 'Read-only block check',
                'version' => 1,
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visit->id}/odontogram/conditions", [
                'tooth_numbers' => [11],
                'condition' => 'caries',
            ])
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->postJson("/app/clinical/encounters/{$visit->id}/complete", [
                'follow_up_decision' => 'none',
            ])
            ->assertStatus(403);

        // 2. Starter plan blocks DCC access (PLAN_UPGRADE_REQUIRED)
        MockSubscriptionProvider::setMockOverride(
            $this->tenantA->id,
            new TenantEffectiveAccess(
                SubscriptionState::ACTIVE,
                'clinic-starter',
                ['patient_management', 'appointments']
            )
        );

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->getJson('/app/dcc/summary')
            ->assertStatus(403);

        $this->actWithContext($this->tenantA, $this->branchA1, $this->verifiedDoctorA, 'doctor')
            ->get('/app/dcc')
            ->assertStatus(403);
    }

    private function createOpenVisitForDoctor(User $doctor): PatientVisit
    {
        $visit = PatientVisit::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $doctor->id,
            'treating_doctor_id' => $doctor->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
            'chief_complaint' => 'Toothache evaluation',
        ]);

        ClinicalNote::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'visit_id' => $visit->id,
            'patient_id' => $this->patientA->id,
            'doctor_id' => $doctor->id,
            'subjective' => '',
            'objective' => '',
            'assessment' => '',
            'plan' => '',
            'is_locked' => false,
            'version' => 1,
        ]);

        return $visit;
    }
}
