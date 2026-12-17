<?php

namespace Tests\Feature\Appointment;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Actions\RegisterWalkInArrivalAction;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Models\TenantEffectiveAccess;
use App\Domains\Subscription\Providers\MockSubscriptionProvider;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Foundation\Testing\RefreshDatabaseState;
use Illuminate\Support\Facades\DB;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class WalkInIntakeTest extends TestCase
{
    use SeedsOperationalClinicSubscription;

    use RefreshDatabase;

    private bool $wasCommitted = false;

    private Tenant $tenantA;

    private Tenant $tenantB;

    private Branch $branchA1;

    private Branch $branchA2;

    private Branch $branchB;

    private User $orgAdminA;

    private User $receptionistA1;

    private User $receptionistA2;

    private User $dentistA1;

    private DentistProfile $dentistProfileA1;

    private Patient $patientA1;

    private Patient $patientB1;

    private PatientCryptoService $cryptoService;

    protected function setUp(): void
    {
        parent::setUp();
        MockSubscriptionProvider::clearOverrides();

        $this->cryptoService = app(PatientCryptoService::class);

        // 1. Tenants
        $this->tenantA = Tenant::create([
            'name' => 'Metro Dental Aesthetics',
            'slug' => 'metro-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        $this->tenantB = Tenant::create([
            'name' => 'Cebu Dental Specialists',
            'slug' => 'cebu-dental-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);

        // 2. Branches
        $this->branchA1 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Makati Main Branch',
            'slug' => 'mkt-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchA2 = Branch::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'BGC Satellite Branch',
            'slug' => 'bgc-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $this->branchB = Branch::create([
            'tenant_id' => $this->tenantB->id,
            'name' => 'Cebu IT Park Branch',
            'slug' => 'cebu-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        // 3. Org Admin
        $this->orgAdminA = User::create([
            'first_name' => 'Dr. Victoria',
            'last_name' => 'Dominguez',
            'email' => 'dr.victoria.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->orgAdminA->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        // 4. Receptionist User (Staff at Branch A1)
        $this->receptionistA1 = User::create([
            'first_name' => 'Maria',
            'last_name' => 'Santos',
            'email' => 'maria.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA1->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->receptionistA1->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // Receptionist User 2 (Staff at Branch A2)
        $this->receptionistA2 = User::create([
            'first_name' => 'Elena',
            'last_name' => 'Reyes',
            'email' => 'elena.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->receptionistA2->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA2->id,
            'user_id' => $this->receptionistA2->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        // 5. Dentist User (Verified)
        $this->dentistA1 = User::create([
            'first_name' => 'Armando',
            'last_name' => 'Salcedo',
            'email' => 'salcedo.'.uniqid().'@dentra.local',
            'password' => bcrypt('SecurePassword123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'user_id' => $this->dentistA1->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $this->dentistProfileA1 = DentistProfile::create([
            'tenant_id' => $this->tenantA->id,
            'user_id' => $this->dentistA1->id,
            'license_number' => 'PRC-0012345',
            'specialization' => 'Orthodontics',
            'can_prescribe' => true,
            'can_supervise' => true,
        ]);
        $this->dentistProfileA1->verify($this->orgAdminA);

        // 6. Patients
        $this->patientA1 = $this->createPatientRecord($this->tenantA, $this->branchA1, [
            'first_name' => 'Catriona',
            'last_name' => 'Gray',
        ]);

        $this->patientB1 = $this->createPatientRecord($this->tenantB, $this->branchB, [
            'first_name' => 'Bongbong',
            'last_name' => 'Marcos',
        ]);

        TenantContext::set(new TenantContext($this->tenantA->id, $this->tenantA->slug, $this->tenantA->name, 'active', $this->receptionistA1->id, 'staff'));
        BranchContext::set(new BranchContext($this->branchA1->id, $this->tenantA->id, $this->branchA1->name, 'active', $this->receptionistA1->id, 'staff'));
    }

    protected function tearDown(): void
    {
        try {
            if ($this->wasCommitted && isset($this->tenantA)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }

                $tenantIds = array_filter([$this->tenantA->id ?? null, $this->tenantB->id ?? null]);

                DB::statement('SET FOREIGN_KEY_CHECKS=0;');
                try {
                    DB::table('calendar_change_events')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('walk_in_intakes')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('appointments')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('dentist_profiles')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('patient_branch_assignments')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('patients')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenant_chart_sequences')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenant_subscriptions')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('branch_memberships')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenant_memberships')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('branches')->whereIn('tenant_id', $tenantIds)->delete();
                    DB::table('tenants')->whereIn('id', $tenantIds)->delete();
                    DB::table('users')->whereIn('id', array_filter([
                        $this->orgAdminA->id ?? null,
                        $this->receptionistA1->id ?? null,
                        $this->receptionistA2->id ?? null,
                        $this->dentistA1->id ?? null,
                    ]))->delete();
                } finally {
                    DB::statement('SET FOREIGN_KEY_CHECKS=1;');
                }

                // Restore active transaction state so RefreshDatabase does not trigger migrate:fresh
                DB::beginTransaction();
                RefreshDatabaseState::$migrated = true;
            }
        } finally {
            TenantContext::clear();
            BranchContext::clear();
            MockSubscriptionProvider::clearOverrides();
            parent::tearDown();
        }
    }

    private function createPatientRecord(Tenant $tenant, Branch $branch, array $attrs = []): Patient
    {
        $rand = rand(1000000, 9999999);
        $phoneEnc = $this->cryptoService->encryptPhone($attrs['phone'] ?? "0917{$rand}");
        $emailEnc = $this->cryptoService->encryptEmail($attrs['email'] ?? "patient.{$rand}@example.local");

        $patient = Patient::create([
            'tenant_id' => $tenant->id,
            'chart_number' => 'SYNTH-'.rand(1000, 9999),
            'first_name' => $attrs['first_name'] ?? 'FirstName',
            'last_name' => $attrs['last_name'] ?? 'LastName',
            'dob' => $attrs['dob'] ?? '1990-01-01',
            'gender' => 'other',
            'phone_ciphertext' => $phoneEnc['ciphertext'],
            'phone_lookup_hmac' => $phoneEnc['hmac'],
            'email_ciphertext' => $emailEnc['ciphertext'],
            'email_lookup_hmac' => $emailEnc['hmac'],
            'status' => 'active',
        ]);

        PatientBranchAssignment::create([
            'tenant_id' => $tenant->id,
            'patient_id' => $patient->id,
            'branch_id' => $branch->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);

        return $patient;
    }

    public function test_authorized_receptionist_can_register_walk_in_arrival(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
                'preferred_dentist_user_id' => $this->dentistA1->id,
                'notes' => 'Patient arrived for consultation with Dr. Salcedo',
            ]);

        $response->assertStatus(201)
            ->assertJson([
                'success' => true,
                'message' => 'Walk-in arrival registered successfully.',
                'walk_in' => [
                    'patient_id' => $this->patientA1->id,
                    'preferred_dentist_user_id' => $this->dentistA1->id,
                    'intake_status' => 'pending_intake',
                    'source' => 'reception_walk_in',
                ],
            ]);

        $this->assertDatabaseHas('walk_in_intakes', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'preferred_dentist_user_id' => $this->dentistA1->id,
            'arrival_day' => $today,
            'intake_status' => 'pending_intake',
            'source' => 'reception_walk_in',
        ]);

        // SSE outbox event
        $this->assertDatabaseHas('calendar_change_events', [
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'change_type' => 'walk_in.registered',
        ]);
    }

    public function test_walk_in_links_to_existing_appointment_for_today_if_present(): void
    {
        $today = Carbon::now('Asia/Manila')->format('Y-m-d');

        // Create an open-time appointment for today
        $appt = Appointment::create([
            'tenant_id' => $this->tenantA->id,
            'branch_id' => $this->branchA1->id,
            'patient_id' => $this->patientA1->id,
            'dentist_user_id' => $this->dentistA1->id,
            'scheduling_type' => 'open_time',
            'appointment_day' => $today,
            'status' => 'confirmed',
            'revision' => 1,
        ]);

        // Register walk-in arrival
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
                'notes' => 'Patient checking in for scheduled open-time appointment',
            ]);

        $response->assertStatus(201);

        // Verify walk_in_intakes is linked to the existing appointment!
        $this->assertDatabaseHas('walk_in_intakes', [
            'tenant_id' => $this->tenantA->id,
            'patient_id' => $this->patientA1->id,
            'appointment_id' => $appt->id,
        ]);
    }

    public function test_duplicate_walk_in_arrival_rejected_with_409(): void
    {
        // First arrival succeeds
        $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
            ])
            ->assertStatus(201);

        // Second arrival attempt on the same day must be rejected with 409
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
            ]);

        $response->assertStatus(409)
            ->assertJson([
                'error' => 'duplicate_walk_in',
            ]);
    }

    public function test_idempotent_walk_in_submission_returns_existing_record(): void
    {
        $idempotencyKey = 'idem-walkin-test-'.uniqid();

        // First request
        $res1 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
                'idempotency_key' => $idempotencyKey,
            ]);

        $res1->assertStatus(201);
        $intakeId1 = $res1->json('walk_in.id');

        // Retry with exact same idempotency key
        $res2 = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
                'idempotency_key' => $idempotencyKey,
            ]);

        $res2->assertStatus(201);
        $intakeId2 = $res2->json('walk_in.id');

        $this->assertEquals($intakeId1, $intakeId2);
        $this->assertEquals(1, WalkInIntake::withoutGlobalScopes()->where('idempotency_key', $idempotencyKey)->count());
    }

    public function test_cross_tenant_walk_in_rejected_with_404(): void
    {
        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientB1->id,
            ]);

        $response->assertStatus(404)
            ->assertJson([
                'error' => 'PATIENT_NOT_FOUND',
            ]);
    }

    public function test_cross_branch_walk_in_rejected_with_403(): void
    {
        // Receptionist A2 belongs to Branch A2, trying to perform walk-in for Branch A1
        $response = $this->actingAs($this->receptionistA2)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
            ]);

        $response->assertStatus(403)
            ->assertJson([
                'error' => 'BRANCH_ACCESS_DENIED',
            ]);
    }

    public function test_today_endpoint_returns_active_branch_walk_ins(): void
    {
        // Register walk-in
        $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
            ])
            ->assertStatus(201);

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->getJson('/app/walk-ins/today');

        $response->assertStatus(200)
            ->assertJson([
                'success' => true,
                'count' => 1,
            ]);
    }

    public function test_expired_subscription_blocks_walk_in_with_403(): void
    {
        MockSubscriptionProvider::setMockOverride(
            (int) $this->tenantA->id,
            new TenantEffectiveAccess(
                state: SubscriptionState::EXPIRED,
                planCode: 'trial',
                entitlements: []
            )
        );

        $response = $this->actingAs($this->receptionistA1)
            ->withSession(['active_tenant_id' => $this->tenantA->id])
            ->withHeader('X-Branch-Id', (string) $this->branchA1->id)
            ->postJson('/app/walk-ins', [
                'patient_id' => $this->patientA1->id,
            ]);

        $response->assertStatus(403);
    }

    /**
     * Test: Real forked processes concurrency against MySQL ensures duplicate walk-in arrivals are prevented.
     */
    public function test_real_forked_processes_concurrent_walk_in_intake_prevents_duplicate(): void
    {
        if (! function_exists('pcntl_fork')) {
            $this->markTestSkipped('pcntl extension is not available.');
        }

        $tenantId = $this->tenantA->id;
        $branchId = $this->branchA1->id;
        $patientId = $this->patientA1->id;
        $actorId = $this->receptionistA1->id;

        // Commit setUp() fixtures so forked children on fresh connections can see them
        while (DB::transactionLevel() > 0) {
            DB::commit();
        }
        $this->wasCommitted = true;
        DB::disconnect();

        $pid = pcntl_fork();
        if ($pid == -1) {
            $this->markTestSkipped('Could not fork child process.');
        } elseif ($pid) {
            // Parent process: reconnect fresh PDO
            DB::reconnect();
            $actor = User::find($actorId);
            $tCtx = new TenantContext($tenantId, 'slug', 'name', 'active', $actorId, 'staff');
            $bCtx = new BranchContext($branchId, $tenantId, 'branch', 'active', $actorId, 'staff');
            TenantContext::set($tCtx);
            BranchContext::set($bCtx);
            $action = app(RegisterWalkInArrivalAction::class);

            $parentSuccess = false;
            $parentError = null;
            try {
                $action->execute([
                    'patient_id' => $patientId,
                ], $actor, $tCtx, $bCtx);
                $parentSuccess = true;
            } catch (\Throwable $e) {
                $parentSuccess = false;
                $parentError = $e->getMessage();
            }

            pcntl_waitpid($pid, $childStatus);
            $childExitCode = pcntl_wexitstatus($childStatus);
            $childSuccess = ($childExitCode === 0);

            // Exactly one must succeed, and one must fail with 409 conflict
            $this->assertTrue(
                ($parentSuccess && ! $childSuccess) || (! $parentSuccess && $childSuccess),
                "Exactly one concurrent walk-in registration must succeed. Parent: {$parentSuccess} ({$parentError}), Child: {$childSuccess} (exit: {$childExitCode})"
            );

            // MySQL must contain exactly 1 walk-in intake for this patient today
            $count = WalkInIntake::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $patientId)
                ->count();
            $this->assertSame(1, $count);

            // Clean up test walk-in intake and change events immediately
            WalkInIntake::where('tenant_id', $tenantId)->where('patient_id', $patientId)->forceDelete();
            DB::table('calendar_change_events')->where('tenant_id', $tenantId)->delete();

            // Start a new transaction so tearDown doesn't fail
            DB::beginTransaction();
        } else {
            // Child process: reconnect fresh PDO connection
            DB::reconnect();
            $actor = User::find($actorId);
            $tCtx = new TenantContext($tenantId, 'slug', 'name', 'active', $actorId, 'staff');
            $bCtx = new BranchContext($branchId, $tenantId, 'branch', 'active', $actorId, 'staff');
            TenantContext::set($tCtx);
            BranchContext::set($bCtx);
            $action = app(RegisterWalkInArrivalAction::class);

            try {
                $action->execute([
                    'patient_id' => $patientId,
                ], $actor, $tCtx, $bCtx);
                exit(0); // child succeeded
            } catch (\Throwable $e) {
                exit(1); // child failed with 409 duplicate_walk_in
            }
        }
    }
}
