<?php

namespace Tests\Feature\Patient;

use App\Domains\Patient\Services\PatientPortalService;
use App\Models\Patient;
use App\Models\PatientPortalDelegation;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class PatientPortalTest extends TestCase
{
    use RefreshDatabase;

    private PatientPortalService $portalService;
    private Tenant $tenant;
    private User $patientUser;
    private User $guardianUser;
    private User $adminUser;
    private Patient $patient;
    private Patient $unrelatedPatient;

    protected function setUp(): void
    {
        parent::setUp();

        $this->portalService = app(PatientPortalService::class);

        $this->tenant = Tenant::create(['name' => 'Portal Test Clinic', 'slug' => 'portal-clinic', 'status' => 'active']);

        $this->patientUser = User::create([
            'first_name' => 'Portal',
            'last_name' => 'Patient',
            'email' => 'portal.patient@test.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->guardianUser = User::create([
            'first_name' => 'Guardian',
            'last_name' => 'User',
            'email' => 'guardian@test.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->adminUser = User::create([
            'first_name' => 'Admin',
            'last_name' => 'Staff',
            'email' => 'admin@test.com',
            'password' => bcrypt('password'),
            'status' => 'active',
        ]);

        $this->patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->patientUser->id,
            'chart_number' => '2026-00001',
            'first_name' => 'Primary',
            'last_name' => 'Patient',
            'status' => 'active',
        ]);

        $this->unrelatedPatient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => '2026-00002',
            'first_name' => 'Unrelated',
            'last_name' => 'Patient',
            'status' => 'active',
        ]);

        \App\Context\TenantContext::set(new \App\Context\TenantContext(
            $this->tenant->id,
            $this->tenant->slug,
            $this->tenant->name,
            'active',
            $this->adminUser->id,
            'admin'
        ));
    }

    public function test_unlink_user_atomically_clears_user_id_and_revokes_delegations(): void
    {
        // Active delegation for this patient
        $delegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenant->id,
            'guardian_user_id' => $this->guardianUser->id,
            'dependent_patient_id' => $this->patient->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->adminUser->id,
        ]);

        // Unrelated delegation for another patient
        $unrelatedDelegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenant->id,
            'guardian_user_id' => $this->guardianUser->id,
            'dependent_patient_id' => $this->unrelatedPatient->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->adminUser->id,
        ]);

        // Execute unlinkUser
        $this->portalService->unlinkUser($this->patient, $this->adminUser->id);

        // 1. Verify patient user_id is null
        $this->patient->refresh();
        $this->assertNull($this->patient->user_id);

        // 2. Verify patient delegation is revoked with audit fields
        $delegation->refresh();
        $this->assertSame('revoked', $delegation->status);
        $this->assertNotNull($delegation->revoked_at);
        $this->assertSame($this->adminUser->id, (int) $delegation->revoked_by_user_id);

        // 3. Verify unrelated delegation is completely untouched
        $unrelatedDelegation->refresh();
        $this->assertSame('active', $unrelatedDelegation->status);
        $this->assertNull($unrelatedDelegation->revoked_at);
        $this->assertNull($unrelatedDelegation->revoked_by_user_id);
    }

    public function test_unlink_user_rollback_leaves_all_state_intact_on_failure(): void
    {
        $delegation = PatientPortalDelegation::create([
            'tenant_id' => $this->tenant->id,
            'guardian_user_id' => $this->guardianUser->id,
            'dependent_patient_id' => $this->patient->id,
            'scope' => 'read_profile',
            'status' => 'active',
            'granted_at' => now(),
            'granted_by_user_id' => $this->adminUser->id,
        ]);

        $initialUserId = $this->patient->user_id;

        // Simulate transaction failure during unlink
        try {
            DB::transaction(function () {
                $this->portalService->unlinkUser($this->patient, $this->adminUser->id);
                throw new \RuntimeException('Simulated post-unlink failure');
            });
        } catch (\RuntimeException) {
            // Expected
        }

        // State must remain completely unchanged
        $this->patient->refresh();
        $this->assertSame($initialUserId, $this->patient->user_id);

        $delegation->refresh();
        $this->assertSame('active', $delegation->status);
        $this->assertNull($delegation->revoked_at);
    }
}
