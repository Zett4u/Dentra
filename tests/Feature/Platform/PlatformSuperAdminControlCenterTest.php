<?php

declare(strict_types=1);

namespace Tests\Feature\Platform;

use App\Domains\Platform\Services\PlatformMonitoringService;
use App\Domains\Platform\Services\PlatformSupportService;
use App\Models\Branch;
use App\Models\ExternalIdentity;
use App\Models\Patient;
use App\Models\SatelliteConnectionLog;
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

        // Verify Platform/Support/Index Inertia payload includes counts (all/closed), messages_count, and clinic branches
        $supportList = app(PlatformSupportService::class)->getTickets(tenantIdScope: null);
        $this->assertArrayHasKey('all', $supportList['counts']);
        $this->assertArrayHasKey('closed', $supportList['counts']);
        $this->assertGreaterThanOrEqual(1, $supportList['counts']['all']);
        $listed = collect($supportList['tickets'])->firstWhere('id', $ticketId);
        $this->assertNotNull($listed);
        $this->assertSame(2, $listed['messages_count']);
        $this->assertArrayHasKey('last_reply_at', $listed);
        $firstClinic = collect($supportList['clinics'])->firstWhere('id', $this->tenant->id);
        $this->assertNotNull($firstClinic);
        $this->assertArrayHasKey('branches', $firstClinic);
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
        // Consolidated audit trail in Monitoring
        $resAuditTab = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/monitoring?tab=audit');

        $resAuditTab->assertStatus(200);
        $resAuditTab->assertInertia(fn ($page) => $page
            ->component('Platform/Monitoring')
            ->has('auditTrail')
        );

        // Historical /app/platform/audit safely redirects to monitoring?tab=audit
        $resAuditRedirect = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/audit');
        $resAuditRedirect->assertRedirect('/app/platform/monitoring?tab=audit');

        // Platform Settings
        $resSettings = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/settings');

        $resSettings->assertStatus(200);
        $resSettings->assertInertia(fn ($page) => $page
            ->component('Platform/Settings')
            ->has('settings.central_issuer')
        );

        // Historical /app/platform/connection safely redirects to settings?tab=connection
        $resConnRedirect = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/connection');
        $resConnRedirect->assertRedirect('/app/platform/settings?tab=connection');
    }

    public function test_12_super_admin_invitation_contract_enforces_central_authority(): void
    {
        $response = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->postJson('/app/platform/accounts/super-admin/invite', [
                'email' => 'new.superadmin@staging.xoftwarex.com',
                'first_name' => 'New',
                'last_name' => 'Operator',
                'reason' => 'Authorized platform expansion',
            ]);

        $response->assertStatus(201);
        $response->assertJson([
            'success' => true,
            'data' => [
                'email' => 'new.superadmin@staging.xoftwarex.com',
                'role' => 'platform_admin',
                'status' => 'pending_central_acceptance',
            ],
        ]);

        // Verify audit event recorded with masked email PII and platform-global tenant_id = null
        $this->assertDatabaseHas('security_audit_events', [
            'tenant_id' => null,
            'action' => 'platform.superadmin.invite_initiated',
            'resource_id' => 'ne***n@staging.xoftwarex.com',
        ]);
        $this->assertDatabaseMissing('security_audit_events', [
            'action' => 'platform.superadmin.invite_initiated',
            'resource_id' => 'new.superadmin@staging.xoftwarex.com',
        ]);
    }

    public function test_13_http_telemetry_captures_real_status_codes_and_avoids_zero(): void
    {
        // Seed logs with various HTTP statuses and internal events
        SatelliteConnectionLog::create([
            'event_type' => 'm2m_request_sent',
            'direction' => 'outbound',
            'status' => '200',
            'latency_ms' => 14,
            'endpoint' => '/api/v1/satellite/heartbeat',
            'created_at' => now(),
        ]);

        SatelliteConnectionLog::create([
            'event_type' => 'm2m_request_sent',
            'direction' => 'outbound',
            'status' => '302',
            'latency_ms' => 18,
            'endpoint' => '/auth/redirect',
            'created_at' => now(),
        ]);

        SatelliteConnectionLog::create([
            'event_type' => 'webhook_received',
            'direction' => 'inbound',
            'status' => '401',
            'latency_ms' => 22,
            'endpoint' => '/api/v1/webhooks/xoftware',
            'created_at' => now(),
        ]);

        SatelliteConnectionLog::create([
            'event_type' => 'm2m_request_failed',
            'direction' => 'outbound',
            'status' => '500',
            'latency_ms' => 95,
            'endpoint' => '/api/v1/satellite/assert',
            'created_at' => now(),
        ]);

        SatelliteConnectionLog::create([
            'event_type' => 'diagnostics_run',
            'direction' => 'internal',
            'status' => 'success',
            'latency_ms' => 5,
            'created_at' => now(),
        ]);

        $service = app(PlatformMonitoringService::class);
        $telemetry = $service->getHttpTelemetry();

        $this->assertGreaterThan(0, $telemetry['status_distribution']['2xx']);
        $this->assertGreaterThan(0, $telemetry['status_distribution']['3xx']);
        $this->assertGreaterThan(0, $telemetry['status_distribution']['4xx']);
        $this->assertGreaterThan(0, $telemetry['status_distribution']['5xx']);

        // Assert no event in recent_events has status 0
        foreach ($telemetry['recent_events'] as $evt) {
            $this->assertNotSame(0, $evt['status'], "Event status must never evaluate to numeric 0: {$evt['endpoint']}");
        }
    }

    public function test_14_monitoring_never_fabricates_incidents_when_incident_table_is_empty(): void
    {
        \App\Models\PlatformIncidentUpdate::query()->delete();
        \App\Models\PlatformIncident::query()->delete();

        $this->assertSame(0, \App\Models\PlatformIncident::count());

        $service = app(PlatformMonitoringService::class);
        $incidents = $service->getIncidents();

        $this->assertSame([], $incidents);
        $this->assertSame(0, \App\Models\PlatformIncident::count());
    }

    public function test_15_server_side_audit_pagination_and_redacted_export_scale_beyond_250_rows(): void
    {
        // Append-only trigger prevents deleting setup audit rows; calculate exact delta so total reaches 265
        $baselineCount = \App\Models\SecurityAuditEvent::count();
        $baselineWarnings = \App\Models\SecurityAuditEvent::query()
            ->where(function ($q) {
                $q->where('action', 'like', '%denied%')
                    ->orWhere('action', 'like', '%failed%')
                    ->orWhere('action', 'like', '%blocked%');
            })->count();
        $targetTotal = 265;
        $toInsert = max(1, $targetTotal - $baselineCount);
        $targetWarnings = max(0, 26 - $baselineWarnings);

        $now = now();
        $rows = [];
        for ($i = 1; $i <= $toInsert; $i++) {
            $isWarning = $i <= $targetWarnings;
            $rows[] = [
                'tenant_id' => $this->tenant->id,
                'actor_type' => $i % 5 === 0 ? 'platform_operator' : 'system',
                'actor_id' => $this->platformOperator->id,
                'action' => $isWarning ? 'platform.access.denied_probe' : "platform.test.event_{$i}",
                'resource_type' => 'audit_probe',
                'resource_id' => (string) $i,
                'ip_address' => '127.0.0.1',
                'context' => json_encode([
                    'seq' => $i,
                    'reset_url' => 'https://secret.example/reset?token=SHOULD_BE_REDACTED',
                    'first_name' => 'SecretPatientName',
                ]),
                'occurred_at' => $now->copy()->subMinutes($toInsert - $i),
            ];
        }
        \App\Models\SecurityAuditEvent::insert($rows);

        // Page 1 (per_page = 100)
        $page1Res = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->getJson('/app/platform/monitoring/audit?page=1&per_page=100&sort_by=id&sort_dir=asc');

        $page1Res->assertOk()
            ->assertJsonPath('pagination.total', 265)
            ->assertJsonPath('pagination.current_page', 1)
            ->assertJsonPath('pagination.last_page', 3)
            ->assertJsonCount(100, 'events');

        // Page 3 (items 201..265 -> 65 items, proving no 250-row cutoff!)
        $page3Res = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->getJson('/app/platform/monitoring/audit?page=3&per_page=100&sort_by=id&sort_dir=asc');

        $page3Res->assertOk()
            ->assertJsonPath('pagination.current_page', 3)
            ->assertJsonCount(65, 'events');

        $firstEventOnPage3 = $page3Res->json('events.0');
        $this->assertNotEmpty($firstEventOnPage3['integrity_digest']);
        $this->assertSame('[REDACTED]', $firstEventOnPage3['context']['reset_url']);
        $this->assertSame('[REDACTED]', $firstEventOnPage3['context']['first_name']);

        // Filter by warning severity
        $warningRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->getJson('/app/platform/monitoring/audit?severity=warning&per_page=50');

        $warningRes->assertOk()
            ->assertJsonPath('pagination.total', 26);

        // Redacted CSV export
        $csvRes = $this->actingAs($this->platformOperator)
            ->withSession($this->operatorSession())
            ->get('/app/platform/monitoring/audit/export?severity=warning');

        $csvRes->assertOk();
        $csvContent = $csvRes->streamedContent();
        $this->assertStringContainsString('integrity_digest', $csvContent);
        $this->assertStringNotContainsString('SHOULD_BE_REDACTED', $csvContent);
        $this->assertStringNotContainsString('SecretPatientName', $csvContent);
    }
}
