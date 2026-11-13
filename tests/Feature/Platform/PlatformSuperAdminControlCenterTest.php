<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Domains\Platform\Services\PlatformSupportService;
use App\Models\Branch;
use App\Models\ExternalIdentity;
use App\Models\Patient;
use App\Models\SatellitePairingTrust;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PlatformSuperAdminControlCenterTest extends TestCase
{
    use DatabaseTransactions;

    private Tenant $tenant;

    private Branch $branch;

    private User $clinicAdmin;

    private User $platformOperator;

    private string $deploymentUuid;

    protected function setUp(): void
    {
        parent::setUp();

        $this->deploymentUuid = 'dep_test_super_admin_'.uniqid();

        $this->tenant = Tenant::create([
            'name' => 'Smile Dental Center',
            'slug' => 'smile-center-'.uniqid(),
            'status' => 'active',
        ]);

        $this->branch = Branch::create([
            'tenant_id' => $this->tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-branch-'.uniqid(),
            'status' => 'active',
        ]);

        // Regular Clinic Admin (Clinical role with tenant membership)
        $this->clinicAdmin = User::create([
            'first_name' => 'Clinic',
            'last_name' => 'Manager',
            'email' => 'clinic.mgr.'.uniqid().'@example.test',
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

        // Platform Operator (Authenticated via Central OIDC)
        $this->platformOperator = User::create([
            'first_name' => 'Platform',
            'last_name' => 'SuperAdmin',
            'email' => 'superadmin.'.uniqid().'@xoftware.internal',
            'password' => bcrypt('password123'),
            'role' => 'system',
            'status' => 'active',
            'is_platform_operator' => true,
        ]);

        ExternalIdentity::create([
            'user_id' => $this->platformOperator->id,
            'issuer' => 'xoftware_x',
            'subject' => 'usr_superadmin_'.uniqid(),
            'status' => 'active',
            'linked_at' => now(),
        ]);

        $keypair = sodium_crypto_sign_keypair();
        $satSecretKey = sodium_crypto_sign_secretkey($keypair);
        $satPublicKey = sodium_crypto_sign_publickey($keypair);

        SatellitePairingTrust::create([
            'deployment_uuid' => $this->deploymentUuid,
            'deployment_name' => 'Test Satellite Deployment',
            'pairing_status' => 'paired',
            'environment' => 'staging',
            'central_issuer' => 'https://identity.xoftware.app',
            'central_signing_kid' => 'kid:test-1',
            'satellite_public_key' => base64_encode($satPublicKey),
            'satellite_private_key_ciphertext' => Crypt::encryptString(base64_encode($satSecretKey)),
            'paired_at' => now(),
        ]);

        // Central backchannel endpoint mock
        Http::fake([
            '*/api/v1/satellite/operator-status*' => Http::response([
                'data' => [
                    'authorized' => true,
                    'status' => 'active',
                    'mfa_verified' => true,
                    'capability' => 'dentra.platform.manage',
                    'role' => 'platform_super_admin',
                    'deployment_uuid' => $this->deploymentUuid,
                    'environment' => 'testing',
                    'permission_version' => 1,
                ],
            ], 200),
        ]);
    }

    private function operatorSession(): array
    {
        return [
            'platform_operator_auth' => [
                'sub' => 'usr_superadmin_sub',
                'capability' => 'dentra.platform.manage',
                'role' => 'platform_super_admin',
                'deployment_uuid' => $this->deploymentUuid,
                'environment' => 'staging',
                'mfa_verified' => true,
                'verified_at' => now()->timestamp,
            ],
        ];
    }

    public function test_01_guest_is_redirected_to_login_from_platform_overview(): void
    {
        $response = $this->get('/app/platform');
        $response->assertRedirect('/login');
    }

    public function test_02_clinic_admin_is_denied_from_platform_control_center(): void
    {
        $response = $this->actingAs($this->clinicAdmin)
            ->get('/app/platform');

        $response->assertStatus(403);
    }

    public function test_03_platform_operator_can_view_platform_overview(): void
    {
        $response = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform');

        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Platform/Overview')
            ->has('metrics.clinics')
            ->has('metrics.workforce')
            ->has('metrics.recent_security_events')
        );
    }

    public function test_04_platform_operator_can_view_monitoring_and_health(): void
    {
        $response = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/monitoring');

        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Platform/Monitoring')
            ->has('health.database_mysql')
            ->has('health.redis_cache')
            ->has('securityChecks')
        );
    }

    public function test_05_platform_operator_can_create_and_update_incident(): void
    {
        $createRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->postJson('/app/platform/incidents', [
                'title' => 'Redis Queue Latency Spike',
                'category' => 'performance',
                'severity' => 'p1',
                'status' => 'investigating',
                'description' => 'Investigating latency in worker process execution.',
                'impact_summary' => 'Degraded asynchronous notification deliveries',
                'affected_subsystems' => ['queue_worker', 'cache'],
                'initial_update' => 'Investigating latency in worker process execution.',
            ]);

        $createRes->assertStatus(201);
        $createRes->assertJsonPath('success', true);
        $incidentId = $createRes->json('incident.id');
        $this->assertNotNull($incidentId);

        $this->assertDatabaseHas('platform_incidents', [
            'id' => $incidentId,
            'title' => 'Redis Queue Latency Spike',
            'severity' => 'p1',
            'status' => 'investigating',
        ]);

        // Add update and resolve
        $updateRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->patchJson("/app/platform/incidents/{$incidentId}", [
                'status' => 'resolved',
                'update_message' => 'Redis connection pool cleared. Latency normalized to 1.2ms.',
            ]);

        $updateRes->assertStatus(200);
        $this->assertDatabaseHas('platform_incidents', [
            'id' => $incidentId,
            'status' => 'resolved',
        ]);
    }

    public function test_06_platform_operator_can_view_accounts_and_toggle_status(): void
    {
        $targetDoctor = User::create([
            'first_name' => 'Active',
            'last_name' => 'Doctor',
            'email' => 'active.doc.'.uniqid().'@clinic.test',
            'password' => bcrypt('password123'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        TenantMembership::create([
            'tenant_id' => $this->tenant->id,
            'user_id' => $targetDoctor->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);

        // View accounts directory
        $response = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/accounts');

        $response->assertStatus(200);
        $response->assertInertia(fn ($page) => $page
            ->component('Platform/Accounts')
            ->has('accounts.summary')
        );

        // Suspend doctor
        $suspendRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->patchJson("/app/platform/accounts/{$targetDoctor->id}/status", [
                'status' => 'suspended',
                'reason' => 'Account audit pending verification.',
            ]);

        $suspendRes->assertStatus(200);
        $this->assertEquals('suspended', $targetDoctor->fresh()->status);
    }

    public function test_07_platform_operator_cannot_lock_out_last_super_admin(): void
    {
        // Attempt to suspend self (only active super admin)
        $res = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->patchJson("/app/platform/accounts/{$this->platformOperator->id}/status", [
                'status' => 'suspended',
            ]);

        $res->assertStatus(422);
        $this->assertStringContainsString('SELF_MODIFICATION_BLOCKED', (string) $res->json('error'));
    }

    public function test_08_platform_operator_can_view_clinics_directory_and_branch_detail(): void
    {
        $resClinics = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/clinics');

        $resClinics->assertStatus(200);
        $resClinics->assertInertia(fn ($page) => $page
            ->component('Platform/Clinics/Index')
            ->has('clinics')
        );

        $resBranch = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get("/app/platform/clinics/{$this->tenant->id}/branches/{$this->branch->id}");

        $resBranch->assertStatus(200);
        $resBranch->assertInertia(fn ($page) => $page
            ->component('Platform/Clinics/BranchShow')
            ->has('branch.operational_summary')
        );
    }

    public function test_09_platform_operator_can_create_ticket_and_post_internal_note(): void
    {
        $createRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->postJson('/app/platform/support', [
                'tenant_id' => $this->tenant->id,
                'branch_id' => $this->branch->id,
                'subject' => 'Central SSO Token Sync Issue',
                'category' => 'integration',
                'priority' => 'high',
                'initial_message' => 'Initial inquiry about OIDC token rotation schedule.',
            ]);

        $createRes->assertStatus(201);
        $ticketId = $createRes->json('ticket.id');
        $this->assertNotNull($ticketId);

        // Add internal operator note
        $noteRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->postJson("/app/platform/support/{$ticketId}/reply", [
                'message' => 'Internal investigation note: Checked central signing keys. Token valid.',
                'is_internal_note' => true,
            ]);

        $noteRes->assertStatus(200);
        $this->assertDatabaseHas('platform_support_messages', [
            'ticket_id' => $ticketId,
            'is_internal_note' => true,
        ]);

        // Verify clinic user cannot see internal note
        $ticketDetailForClinic = app(PlatformSupportService::class)
            ->getTicketDetail($ticketId, tenantIdScope: $this->tenant->id, isPlatformOperator: false);

        $internalNotesFound = $ticketDetailForClinic['messages']->filter(
            fn ($m) => $m['is_internal_note'] === true
        );
        $this->assertEmpty($internalNotesFound);
    }

    public function test_10_platform_operator_cannot_access_clinical_phi_records(): void
    {
        $patient = Patient::create([
            'tenant_id' => $this->tenant->id,
            'chart_number' => 'CHART-'.uniqid(),
            'first_name' => 'John',
            'last_name' => 'Private',
            'gender' => 'male',
            'date_of_birth' => '1990-01-01',
            'contact_number' => '+639171234567',
            'email' => 'john.private.'.uniqid().'@example.test',
        ]);

        $response = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->getJson("/app/patients/{$patient->id}");

        $this->assertContains($response->status(), [403, 302, 404]);
    }

    public function test_11_platform_operator_can_view_audit_trail_and_settings(): void
    {
        $resAudit = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/audit');

        $resAudit->assertStatus(200);
        $resAudit->assertInertia(fn ($page) => $page
            ->component('Platform/Audit')
            ->has('auditTrail.events')
        );

        $resSettings = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/settings');

        $resSettings->assertStatus(200);
        $resSettings->assertInertia(fn ($page) => $page
            ->component('Platform/Settings')
            ->has('settings.central_issuer')
        );
    }
}
