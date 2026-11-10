<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Models\Branch;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Tests\TestCase;

class PlatformOperatorIsolationTest extends TestCase
{
    use DatabaseTransactions;

    private Tenant $tenant;
    private Branch $branch;
    private User $clinicAdmin;
    private User $doctor;
    private User $platformOperator;

    protected function setUp(): void
    {
        parent::setUp();

        $this->tenant = Tenant::create([
            'name' => 'Isolation Clinic Group',
            'slug' => 'iso-clinic-' . uniqid(),
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-branch-' . uniqid(),
            'status' => 'active',
        ]);

        // Clinic Admin (Clinical/practice role)
        $this->clinicAdmin = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Admin',
            'email' => 'admin.' . uniqid() . '@clinic.test',
            'password' => bcrypt('password123'),
            'role' => 'admin',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->clinicAdmin->id,
            'role' => 'admin',
            'status' => 'active',
        ]);

        // Doctor (Clinical role)
        $this->doctor = User::create([
            'first_name' => 'Doctor',
            'last_name' => 'Who',
            'email' => 'doctor.' . uniqid() . '@clinic.test',
            'password' => bcrypt('password123'),
            'role' => 'doctor',
            'status' => 'active',
            'is_platform_operator' => false,
        ]);
        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $this->doctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // Pure Platform Operator (Zero clinical roles, no tenant membership)
        $this->platformOperator = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Engineer',
            'email' => 'operator.' . uniqid() . '@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'system',
            'status' => 'active',
            'is_platform_operator' => true,
        ]);
    }

    public function test_clinic_admin_and_doctor_are_blocked_from_platform_operations(): void
    {
        // Clinic Admin attempting to access platform console
        $responseAdmin = $this->actingAs($this->clinicAdmin)
            ->getJson('/app/platform/integrations/xoftware');

        $responseAdmin->assertStatus(403)
            ->assertJsonPath('error', 'PLATFORM_OPERATOR_REQUIRED');

        // Doctor attempting to access platform console
        $responseDoctor = $this->actingAs($this->doctor)
            ->getJson('/app/platform/integrations/xoftware');

        $responseDoctor->assertStatus(403)
            ->assertJsonPath('error', 'PLATFORM_OPERATOR_REQUIRED');
    }

    public function test_platform_operator_cannot_access_clinical_patient_records(): void
    {
        // Platform operator attempting to access patient directory
        $response = $this->actingAs($this->platformOperator)
            ->getJson('/app/patients');

        // Because platform operator has no tenant membership, ResolveTenantContext blocks access
        $this->assertContains($response->status(), [403, 302]);
    }

    public function test_artisan_command_provisions_platform_operator_cleanly(): void
    {
        $email = 'new_operator_' . uniqid() . '@xoftware.internal';

        $this->artisan('dentra:platform-operator:create', [
            '--email' => $email,
            '--name' => 'DevOps Engineer',
            '--password' => 'securePassword123!',
        ])->assertSuccessful();

        $user = User::findByEmail($email);
        $this->assertNotNull($user);
        $this->assertTrue($user->isPlatformOperator());
        $this->assertEquals('DevOps Engineer', $user->name);
    }
}
