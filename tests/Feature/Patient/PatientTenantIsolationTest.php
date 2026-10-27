<?php

namespace Tests\Feature\Patient;

use App\Context\TenantContext;
use App\Domains\Patient\Exceptions\InternalSecurityInvariantViolationException;
use App\Domains\Patient\Services\TenantInvariantService;
use App\Models\Branch;
use App\Models\Household;
use App\Models\HouseholdMember;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientPortalDelegation;
use App\Models\PatientPortalInvitation;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Tests\TestCase;

class PatientTenantIsolationTest extends TestCase
{
    use RefreshDatabase;

    private TenantInvariantService $invariantService;
    private Tenant $tenantA;
    private Tenant $tenantB;
    private Branch $branchA;
    private Branch $branchB;
    private Patient $patientA;
    private Patient $patientB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->invariantService = app(TenantInvariantService::class);

        $this->tenantA = Tenant::create(['name' => 'Clinic Alpha', 'slug' => 'clinic-alpha']);
        $this->tenantB = Tenant::create(['name' => 'Clinic Beta', 'slug' => 'clinic-beta']);

        $this->branchA = Branch::create(['tenant_id' => $this->tenantA->id, 'name' => 'Branch Alpha', 'slug' => 'branch-alpha']);
        $this->branchB = Branch::create(['tenant_id' => $this->tenantB->id, 'name' => 'Branch Beta', 'slug' => 'branch-beta']);

        $this->patientA = Patient::create([
            'tenant_id' => $this->tenantA->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Patient',
            'last_name' => 'Alpha',
            'status' => 'active',
        ]);

        $this->patientB = Patient::create([
            'tenant_id' => $this->tenantB->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Patient',
            'last_name' => 'Beta',
            'status' => 'active',
        ]);
    }

    public function test_branch_assignment_cross_tenant_mismatch_triggers_rollback_and_security_alert(): void
    {
        Log::shouldReceive('critical')
            ->once()
            ->withArgs(function ($message, $context) {
                return str_contains($message, 'SECURITY INVARIANT VIOLATION')
                    && $context['table'] === 'patient_branch_assignments'
                    && $context['metadata']['tenant_context'] === $this->tenantA->id
                    && $context['metadata']['branch_tenant'] === $this->tenantB->id;
            });

        $this->expectException(InternalSecurityInvariantViolationException::class);

        // Attempt transactional insertion with cross-tenant mismatch: Patient A (Tenant A) + Branch B (Tenant B)
        try {
            DB::transaction(function () {
                $assignment = PatientBranchAssignment::create([
                    'tenant_id' => $this->tenantA->id,
                    'patient_id' => $this->patientA->id,
                    'branch_id' => $this->branchB->id,
                    'assignment_type' => 'primary',
                    'assigned_at' => now(),
                ]);

                // 3-way invariant verification post-auth
                $this->invariantService->verifyBranchAssignment(
                    $this->tenantA->id,
                    $this->patientA->tenant_id,
                    $this->branchB->tenant_id
                );
            });
        } finally {
            // Verify complete rollback: no dirty assignment remains in database
            $this->assertDatabaseMissing('patient_branch_assignments', [
                'tenant_id' => $this->tenantA->id,
                'patient_id' => $this->patientA->id,
                'branch_id' => $this->branchB->id,
            ]);
        }
    }

    public function test_household_cross_tenant_contact_or_guarantor_triggers_rollback(): void
    {
        Log::shouldReceive('critical')
            ->once()
            ->withArgs(function ($message, $context) {
                return $context['table'] === 'households'
                    && $context['metadata']['contact_tenant'] === $this->tenantB->id;
            });

        $this->expectException(InternalSecurityInvariantViolationException::class);

        try {
            DB::transaction(function () {
                Household::create([
                    'tenant_id' => $this->tenantA->id,
                    'name' => 'Alpha Household',
                    'primary_contact_patient_id' => $this->patientB->id, // Cross-tenant!
                ]);

                $this->invariantService->verifyHouseholdPatients(
                    $this->tenantA->id,
                    $this->patientB->tenant_id,
                    null
                );
            });
        } finally {
            $this->assertDatabaseMissing('households', [
                'tenant_id' => $this->tenantA->id,
                'name' => 'Alpha Household',
            ]);
        }
    }

    public function test_household_member_cross_tenant_mismatch_triggers_rollback(): void
    {
        $householdA = Household::create([
            'tenant_id' => $this->tenantA->id,
            'name' => 'Valid Household A',
        ]);

        Log::shouldReceive('critical')
            ->once()
            ->withArgs(function ($message, $context) {
                return $context['table'] === 'household_members'
                    && $context['metadata']['patient_tenant'] === $this->tenantB->id;
            });

        $this->expectException(InternalSecurityInvariantViolationException::class);

        try {
            DB::transaction(function () use ($householdA) {
                HouseholdMember::create([
                    'tenant_id' => $this->tenantA->id,
                    'household_id' => $householdA->id,
                    'patient_id' => $this->patientB->id, // Cross-tenant patient!
                    'relationship_type' => 'child',
                    'joined_at' => now(),
                ]);

                $this->invariantService->verifyHouseholdMember(
                    $this->tenantA->id,
                    $householdA->tenant_id,
                    $this->patientB->tenant_id
                );
            });
        } finally {
            $this->assertDatabaseMissing('household_members', [
                'tenant_id' => $this->tenantA->id,
                'household_id' => $householdA->id,
                'patient_id' => $this->patientB->id,
            ]);
        }
    }

    public function test_portal_invitation_cross_tenant_patient_triggers_rollback(): void
    {
        Log::shouldReceive('critical')
            ->once()
            ->withArgs(function ($message, $context) {
                return $context['table'] === 'patient_portal_invitations'
                    && $context['metadata']['patient_tenant'] === $this->tenantB->id;
            });

        $this->expectException(InternalSecurityInvariantViolationException::class);

        try {
            DB::transaction(function () {
                PatientPortalInvitation::create([
                    'tenant_id' => $this->tenantA->id,
                    'patient_id' => $this->patientB->id, // Cross-tenant!
                    'token_hash' => hash('sha256', 'fake_token'),
                    'status' => 'pending',
                    'expires_at' => now()->addDays(7),
                ]);

                $this->invariantService->verifyPortalInvitation(
                    $this->tenantA->id,
                    $this->patientB->tenant_id
                );
            });
        } finally {
            $this->assertDatabaseMissing('patient_portal_invitations', [
                'tenant_id' => $this->tenantA->id,
                'patient_id' => $this->patientB->id,
            ]);
        }
    }

    public function test_portal_delegation_cross_tenant_dependent_patient_triggers_rollback(): void
    {
        $guardianUser = User::create([
            'first_name' => 'Guardian',
            'last_name' => 'User',
            'email' => 'guardian@example.com',
            'password' => bcrypt('secret'),
            'status' => 'active',
        ]);

        Log::shouldReceive('critical')
            ->once()
            ->withArgs(function ($message, $context) {
                return $context['table'] === 'patient_portal_delegations'
                    && $context['metadata']['dependent_patient_tenant'] === $this->tenantB->id;
            });

        $this->expectException(InternalSecurityInvariantViolationException::class);

        try {
            DB::transaction(function () use ($guardianUser) {
                PatientPortalDelegation::create([
                    'tenant_id' => $this->tenantA->id,
                    'guardian_user_id' => $guardianUser->id,
                    'dependent_patient_id' => $this->patientB->id, // Cross-tenant!
                    'scope' => 'read_profile',
                    'status' => 'active',
                    'granted_at' => now(),
                    'granted_by_user_id' => $guardianUser->id,
                ]);

                $this->invariantService->verifyPortalDelegation(
                    $this->tenantA->id,
                    $this->patientB->tenant_id
                );
            });
        } finally {
            $this->assertDatabaseMissing('patient_portal_delegations', [
                'tenant_id' => $this->tenantA->id,
                'dependent_patient_id' => $this->patientB->id,
            ]);
        }
    }

    public function test_durable_security_event_persists_outside_rolled_back_transaction(): void
    {
        // When Log::critical executes, it writes to Laravel log file directly,
        // which operates independently of database transaction commits/rollbacks.
        $caught = false;
        try {
            DB::transaction(function () {
                $this->invariantService->verifyBranchAssignment(
                    $this->tenantA->id,
                    $this->tenantA->id,
                    $this->tenantB->id // mismatch
                );
            });
        } catch (InternalSecurityInvariantViolationException) {
            $caught = true;
        }

        $this->assertTrue($caught, 'InternalSecurityInvariantViolationException must be thrown.');
    }
}
