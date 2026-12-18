<?php

declare(strict_types=1);

namespace Tests\Feature\Security;

use App\Domains\Notification\Services\CredentialEncryptionService;
use App\Domains\Platform\Services\PlatformAccountManagementService;
use App\Domains\Reminder\Services\ActionTokenService;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\Concerns\SeedsOperationalClinicSubscription;
use Tests\TestCase;

class Ws1023SecurityHardeningTest extends TestCase
{
    use RefreshDatabase;
    use SeedsOperationalClinicSubscription;

    public function test_redis_or_cache_backed_sessions_are_purged_on_revoke_remembered_access(): void
    {
        $user = User::create([
            'first_name' => 'Session',
            'last_name' => 'Holder',
            'email' => 'session.'.uniqid().'@dentra.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);

        $storeName = (string) (config('session.store') ?: config('cache.default'));
        $store = Cache::store($storeName);
        $oldSid = Str::random(40);
        $currentSid = Str::random(40);

        $store->put($oldSid, serialize(['user_id' => $user->id]), now()->addMinutes(30));
        $store->put($currentSid, serialize(['user_id' => $user->id]), now()->addMinutes(30));
        $user->registerActiveSession($oldSid);
        $user->registerActiveSession($currentSid);

        $revoked = $user->revokeRememberedAccess($currentSid);

        $this->assertGreaterThanOrEqual(1, $revoked);
        $this->assertNull($store->get($oldSid));
        $this->assertNotNull($store->get($currentSid));

        $user->revokeRememberedAccess();
        $this->assertNull($store->get($currentSid));
    }

    public function test_platform_account_management_blocks_password_override_for_central_sso_and_owner_identities(): void
    {
        $operator = User::create([
            'first_name' => 'Platform',
            'last_name' => 'Operator',
            'email' => 'operator.'.uniqid().'@xoftwarex.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'is_platform_operator' => true,
            'status' => 'active',
        ]);

        $ssoUser = User::create([
            'first_name' => 'Central',
            'last_name' => 'User',
            'email' => 'sso.'.uniqid().'@clinic.test',
            'password' => null,
            'auth_origin' => User::AUTH_ORIGIN_CENTRAL_SSO,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $service = app(PlatformAccountManagementService::class);
        $this->assertTrue($service->isCentralIdentity($ssoUser));

        $this->expectException(RuntimeException::class);
        $this->expectExceptionMessage('CENTRAL_IDENTITY_GOVERNED');
        $service->directResetPassword($ssoUser->id, 'NewPass123!', false, true, $operator);
    }

    public function test_push_subscription_blocks_private_loopback_and_internal_ssrf_endpoints(): void
    {
        config([
            'notifications.web_push.enabled' => true,
            'notifications.web_push.vapid.public_key' => str_repeat('A', 65),
            'notifications.web_push.vapid.private_key' => str_repeat('B', 32),
        ]);

        $tenant = Tenant::create([
            'name' => 'Push SSRF Clinic',
            'slug' => 'push-ssrf-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);
        $staff = User::create([
            'first_name' => 'Push',
            'last_name' => 'User',
            'email' => 'push.'.uniqid().'@clinic.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $staff->id,
            'role' => 'staff',
            'status' => 'active',
        ]);

        $keys = [
            'p256dh' => rtrim(strtr(base64_encode(random_bytes(65)), '+/', '-_'), '='),
            'auth' => rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '='),
        ];

        foreach ([
            'https://127.0.0.1/steal',
            'https://169.254.169.254/latest/meta-data',
            'https://10.0.0.15/internal',
            'https://192.168.1.50/router',
            'https://localhost/admin',
            'https://clamav:3310/ping',
            'https://metadata.google.internal/computeMetadata/v1/',
            'https://service.local/hook',
        ] as $ssrfEndpoint) {
            $this->actingAs($staff)
                ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
                ->postJson('/app/notifications/push/subscribe', [
                    'endpoint' => $ssrfEndpoint,
                    'keys' => $keys,
                ])
                ->assertStatus(422);
        }
    }

    public function test_clinical_ledger_rejects_cross_tenant_doctor_id_injection(): void
    {
        $tenantA = Tenant::create([
            'name' => 'Clinic A',
            'slug' => 'clinic-a-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
        ]);
        $branchA = Branch::create([
            'tenant_id' => $tenantA->id,
            'name' => 'Main A',
            'slug' => 'main-a-'.uniqid(),
            'status' => 'active',
            'is_main' => true,
        ]);
        $admin = User::create([
            'first_name' => 'Owner',
            'last_name' => 'A',
            'email' => 'owner.'.uniqid().'@clinica.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'admin',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $admin->id,
            'role' => 'org_owner',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        $doctorA = User::create([
            'first_name' => 'Doc',
            'last_name' => 'Alpha',
            'email' => 'doca.'.uniqid().'@clinica.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
            'joined_at' => now(),
        ]);
        BranchMembership::create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'user_id' => $doctorA->id,
            'role' => 'doctor',
            'status' => 'active',
        ]);
        $profile = DentistProfile::create([
            'tenant_id' => $tenantA->id,
            'user_id' => $doctorA->id,
            'license_number' => 'PRC-123456',
            'specialization' => 'General Dentistry',
            'queue_status' => 'available',
        ]);
        $profile->verify($admin);

        $outsiderDoctor = User::create([
            'first_name' => 'Outsider',
            'last_name' => 'Beta',
            'email' => 'outsider.'.uniqid().'@clinicb.test',
            'password' => bcrypt('Secret123!'),
            'role' => 'doctor',
            'status' => 'active',
        ]);

        $patient = Patient::create([
            'tenant_id' => $tenantA->id,
            'first_name' => 'Ana',
            'last_name' => 'Santos',
            'gender' => 'female',
            'dob' => '1992-05-01',
            'chart_number' => 'CH-7001',
            'status' => 'active',
        ]);
        PatientBranchAssignment::create([
            'tenant_id' => $tenantA->id,
            'patient_id' => $patient->id,
            'branch_id' => $branchA->id,
            'assignment_type' => 'primary',
            'assigned_at' => now(),
        ]);
        $visit = PatientVisit::create([
            'tenant_id' => $tenantA->id,
            'branch_id' => $branchA->id,
            'patient_id' => $patient->id,
            'doctor_id' => $doctorA->id,
            'treating_doctor_id' => $doctorA->id,
            'status' => 'open',
            'visit_type' => 'consultation',
            'started_at' => now(),
        ]);

        $this->actingAs($doctorA)
            ->withSession(['active_tenant_id' => $tenantA->id, 'active_branch_id' => $branchA->id])
            ->postJson("/app/clinical/encounters/{$visit->id}/ledger", [
                'rows' => [[
                    'ledger_date' => now()->format('Y-m-d'),
                    'finding' => 'Oral prophylaxis',
                    'fee' => 1500,
                    'doctor_id' => $outsiderDoctor->id,
                ]],
            ])
            ->assertStatus(422);
    }

    public function test_crypto_and_action_token_services_fail_closed_when_app_key_is_empty(): void
    {
        $prev = config('app.key');
        config(['app.key' => '']);

        try {
            $tokenService = app(ActionTokenService::class);
            try {
                $tokenService->generateToken(1, 1, 1, 'confirm');
                $this->fail('Expected RuntimeException for empty APP_KEY in ActionTokenService.');
            } catch (RuntimeException $e) {
                $this->assertStringContainsString('APP_KEY', $e->getMessage());
            }

            $credService = app(CredentialEncryptionService::class);
            $this->expectException(RuntimeException::class);
            $this->expectExceptionMessage('APP_KEY');
            $credService->encrypt(['secret' => 'x']);
        } finally {
            config(['app.key' => $prev]);
        }
    }

    public function test_security_headers_include_object_src_none_and_base_uri_self(): void
    {
        $res = $this->get('/up');
        $res->assertOk();
        $csp = (string) $res->headers->get('Content-Security-Policy');
        $this->assertStringContainsString("object-src 'none'", $csp);
        $this->assertStringContainsString("base-uri 'self'", $csp);
    }
}
