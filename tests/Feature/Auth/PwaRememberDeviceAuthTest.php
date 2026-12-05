<?php

namespace Tests\Feature\Auth;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Cookie;
use Tests\TestCase;

class PwaRememberDeviceAuthTest extends TestCase
{
    use RefreshDatabase;

    private function createClinicStaff(
        string $email,
        string $password = 'ValidPass123!',
        string $role = 'staff',
        string $userStatus = 'active',
        string $membershipStatus = 'active',
        ?Tenant $existingTenant = null,
        ?Branch $existingBranch = null,
    ): array {
        $tenant = $existingTenant ?? Tenant::create([
            'name' => 'Dentra Clinic '.Str::random(4),
            'slug' => 'dentra-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-'.uniqid(),
        ]);

        if (! $existingTenant) {
            TenantSubscription::create([
                'tenant_id' => $tenant->id,
                'plan_code' => 'clinic-pro',
                'status' => SubscriptionState::ACTIVE,
                'subscription_version' => 1,
                'effective_from' => now()->subDay(),
                'expires_at' => now()->addYear(),
                'entitlements' => ['emr' => true, 'clinic_billing' => true, 'queue' => true],
            ]);
        }

        $branch = $existingBranch ?? Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $normalized = WorkforceInvitation::normalizeEmail($email);

        $user = User::create([
            'first_name' => 'Staff',
            'last_name' => ucfirst($role),
            'email' => $normalized,
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac($normalized),
            'password' => Hash::make($password),
            'role' => in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'admin' : $role,
            'status' => $userStatus,
        ]);

        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'status' => $membershipStatus,
            'primary_branch_id' => $branch->id,
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'status' => $membershipStatus,
        ]);

        return compact('tenant', 'branch', 'user', 'membership');
    }

    private function findRememberCookie(TestResponse $response): ?Cookie
    {
        $recallerName = Auth::guard('web')->getRecallerName();
        foreach ($response->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $recallerName) {
                return $cookie;
            }
        }

        return null;
    }

    public function test_normal_login_without_remember_does_not_issue_recaller_cookie(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.norecord@clinic.test');

        $response = $this->post('/login', [
            'email' => 'staff.norecord@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => false,
        ]);

        $response->assertRedirect('/app/staff/dashboard');
        $this->assertNull($this->findRememberCookie($response));
        $this->assertNull($user->fresh()->remember_token);
    }

    public function test_remembered_login_issues_30_day_httponly_cookie_and_survives_session_expiry(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.pwa@clinic.test');

        $loginResponse = $this->post('/login', [
            'email' => 'staff.pwa@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);

        $loginResponse->assertRedirect('/app/staff/dashboard');

        $rememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($rememberCookie, 'Expected Laravel recaller cookie to be set.');
        $this->assertTrue($rememberCookie->isHttpOnly(), 'Remember cookie must be HttpOnly.');
        $this->assertSame(strtolower((string) config('session.same_site', 'lax')), strtolower((string) $rememberCookie->getSameSite()));

        // Strictly capped at 30 days (2,592,000 seconds), never Laravel default 400 days
        $ttlSeconds = $rememberCookie->getExpiresTime() - time();
        $this->assertGreaterThanOrEqual(2580000, $ttlSeconds);
        $this->assertLessThanOrEqual(2592005, $ttlSeconds);

        $user->refresh();
        $this->assertNotEmpty($user->remember_token);

        // Simulate PWA reopen after Laravel session expired (only recaller cookie remains, no session cookie)
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $reopenResponse = $this->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->get('/app/staff/dashboard');

        $reopenResponse->assertOk();
        $this->assertAuthenticatedAs($user);
        $this->assertTrue(Auth::guard('web')->viaRemember());
        $this->assertSame('must-revalidate, no-cache, no-store, private', $reopenResponse->headers->get('Cache-Control'));
    }

    public function test_tampered_remember_cookie_is_rejected_and_redirects_to_login(): void
    {
        $this->createClinicStaff('staff.tamper@clinic.test');
        $recallerName = Auth::guard('web')->getRecallerName();

        $response = $this->withCookie($recallerName, '999999|tampered_token_value|tampered_hash')
            ->get('/app/staff/dashboard');

        $response->assertRedirect('/login');
        $this->assertGuest();
    }

    public function test_explicit_logout_rotates_remember_token_and_invalidates_reused_cookie(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.logout@clinic.test');

        $loginResponse = $this->post('/login', [
            'email' => 'staff.logout@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);

        $rememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($rememberCookie);
        $originalToken = $user->fresh()->remember_token;

        $logoutResponse = $this->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->post('/logout');
        $logoutResponse->assertRedirect('/login');
        $this->assertGuest();

        $expiredCookie = $this->findRememberCookie($logoutResponse);
        $this->assertNotNull($expiredCookie);
        $this->assertLessThan(time(), $expiredCookie->getExpiresTime());

        $this->assertNotSame($originalToken, $user->fresh()->remember_token);

        // Reusing captured old remember cookie after logout must fail
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $replayResponse = $this->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->get('/app/staff/dashboard');

        $replayResponse->assertRedirect('/login');
        $this->assertGuest();
    }

    public function test_password_change_rotates_remember_token_and_invalidates_other_remembered_device(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.pwchange@clinic.test', 'OldPass123!');

        $loginResponse = $this->post('/login', [
            'email' => 'staff.pwchange@clinic.test',
            'password' => 'OldPass123!',
            'remember' => true,
        ]);

        $rememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($rememberCookie);
        $oldToken = $user->fresh()->remember_token;

        $changeResponse = $this->post('/app/profile/password', [
            'current_password' => 'OldPass123!',
            'password' => 'NewStrongPass123!',
            'password_confirmation' => 'NewStrongPass123!',
        ]);

        $changeResponse->assertRedirect();
        $changeResponse->assertSessionHasNoErrors();
        $this->assertNotSame($oldToken, $user->fresh()->remember_token);

        // Another device holding the old remember cookie must be rejected
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $otherDeviceResponse = $this->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->get('/app/staff/dashboard');

        $otherDeviceResponse->assertRedirect('/login');
        $this->assertGuest();
    }

    public function test_password_reset_rotates_remember_token_and_invalidates_remembered_cookie(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.pwreset@clinic.test', 'OldPass123!');

        $loginResponse = $this->post('/login', [
            'email' => 'staff.pwreset@clinic.test',
            'password' => 'OldPass123!',
            'remember' => true,
        ]);

        $rememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($rememberCookie);
        $oldToken = $user->fresh()->remember_token;

        $resetToken = Password::broker()->createToken($user);

        $this->app['auth']->forgetGuards();
        $this->flushSession();

        $resetResponse = $this->post('/reset-password', [
            'token' => $resetToken,
            'email' => 'staff.pwreset@clinic.test',
            'password' => 'ResetPass456!',
            'password_confirmation' => 'ResetPass456!',
        ]);

        $resetResponse->assertRedirect('/login');
        $this->assertNotSame($oldToken, $user->fresh()->remember_token);

        $this->app['auth']->forgetGuards();
        $replayResponse = $this->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->get('/app/staff/dashboard');

        $replayResponse->assertRedirect('/login');
        $this->assertGuest();
    }

    public function test_deactivated_user_is_blocked_even_with_valid_remember_cookie(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.inactive@clinic.test');

        $loginResponse = $this->post('/login', [
            'email' => 'staff.inactive@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);

        $rememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($rememberCookie);

        $user->forceFill(['status' => 'suspended'])->save();

        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $reopenResponse = $this->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->get('/app/staff/dashboard');

        $reopenResponse->assertForbidden();
        $reopenResponse->assertJson(['error' => 'USER_ACCOUNT_INACTIVE']);
    }

    public function test_admin_suspend_and_revoke_invalidate_staff_remembered_access(): void
    {
        ['tenant' => $tenant, 'branch' => $branch, 'user' => $admin] = $this->createClinicStaff('admin.revoker@clinic.test', 'ValidPass123!', 'admin');
        ['user' => $staff] = $this->createClinicStaff('staff.revoked@clinic.test', 'ValidPass123!', 'staff', 'active', 'active', $tenant, $branch);

        // Staff logs in with remember-me
        $loginResponse = $this->post('/login', [
            'email' => 'staff.revoked@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);
        $staffRememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($staffRememberCookie);
        $tokenBeforeSuspend = $staff->fresh()->remember_token;

        // Admin suspends staff member (clear prior staff session first)
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->postJson("/app/foundation/members/{$staff->id}/suspend", ['reason' => 'Device lost'])
            ->assertOk();

        $tokenAfterSuspend = $staff->fresh()->remember_token;
        $this->assertNotSame($tokenBeforeSuspend, $tokenAfterSuspend);

        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->withUnencryptedCookie($staffRememberCookie->getName(), (string) $staffRememberCookie->getValue())
            ->get('/app/staff/dashboard')
            ->assertRedirect('/login');

        // Also verify revokeMember rotates token and blocks
        $staff->tenantMemberships()->update(['status' => 'active']);
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->postJson("/app/foundation/members/{$staff->id}/revoke")
            ->assertOk();

        $this->assertNotSame($tokenAfterSuspend, $staff->fresh()->remember_token);
    }

    public function test_remembered_session_preserves_rbac_and_tenant_isolation(): void
    {
        ['user' => $staff] = $this->createClinicStaff('staff.rbac@clinic.test', 'ValidPass123!', 'staff');

        $loginResponse = $this->post('/login', [
            'email' => 'staff.rbac@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);

        $rememberCookie = $this->findRememberCookie($loginResponse);
        $this->assertNotNull($rememberCookie);

        // Drop session, restore via remember cookie, then try admin-only action
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $adminRouteResponse = $this->withCredentials()
            ->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->postJson('/app/foundation/branches', ['name' => 'Unauthorized Branch']);

        $adminRouteResponse->assertForbidden();

        // Cross-tenant isolation: staff in Tenant A cannot read Tenant B's patients
        ['tenant' => $tenantB] = $this->createClinicStaff('other.admin@clinicb.test', 'ValidPass123!', 'admin');
        $crossTenantResponse = $this->withCredentials()
            ->withUnencryptedCookie($rememberCookie->getName(), (string) $rememberCookie->getValue())
            ->getJson("/api/tenants/{$tenantB->id}/patients");

        $this->assertTrue(in_array($crossTenantResponse->getStatusCode(), [403, 404], true));
    }

    public function test_oidc_sso_flow_honors_remember_flag_with_30_day_cookie(): void
    {
        $keyPair = sodium_crypto_sign_keypair();
        $secretKey = sodium_crypto_sign_secretkey($keyPair);
        $publicKey = sodium_crypto_sign_publickey($keyPair);
        $kid = 'pwa-sso-ed25519-kid';

        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.client_id' => 'dentra_pwa_sso_client',
            'services.xoftware_x.identity_url' => 'https://identity.xoftware.app',
            'services.xoftware_x.issuer' => 'https://identity.xoftware.app',
            'services.xoftware_x.token_url' => 'https://identity.xoftware.app/oauth/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
        ]);
        XoftwareJwtValidator::setJwksKeys([$kid => $publicKey]);

        ['tenant' => $tenant] = $this->createClinicStaff('admin.sso@clinic.test', 'ValidPass123!', 'admin');

        $redirectRes = $this->get('/auth/xoftware-redirect?remember=1');
        $redirectRes->assertRedirect();
        $location = (string) $redirectRes->headers->get('Location');
        parse_str((string) parse_url($location, PHP_URL_QUERY), $query);

        $storedAuth = session('xoftware_oauth');
        $this->assertTrue((bool) ($storedAuth['remember'] ?? false));

        $validator = app(XoftwareJwtValidator::class);
        $hB64 = $validator->base64UrlEncode(json_encode(['alg' => 'EdDSA', 'typ' => 'JWT', 'kid' => $kid]));
        $pB64 = $validator->base64UrlEncode(json_encode([
            'iss' => 'https://identity.xoftware.app',
            'sub' => 'usr_sso_pwa_1',
            'aud' => 'dentra_pwa_sso_client',
            'iat' => now()->timestamp,
            'exp' => now()->timestamp + 3600,
            'nonce' => $query['nonce'],
            'email' => 'new.sso.doctor@clinic.test',
            'name' => 'Dr. SSO PWA',
            'organizations' => [
                ['uuid' => $tenant->xoftware_org_id, 'role' => 'clinic_dentist', 'status' => 'active'],
            ],
        ]));
        $sig = sodium_crypto_sign_detached("{$hB64}.{$pB64}", $secretKey);
        $idToken = "{$hB64}.{$pB64}.".$validator->base64UrlEncode($sig);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::response(['id_token' => $idToken], 200),
        ]);

        $callbackRes = $this->get('/auth/xoftware-callback?code=auth_code_123&state='.$query['state']);
        $callbackRes->assertRedirect('/app/dcc');

        $rememberCookie = $this->findRememberCookie($callbackRes);
        $this->assertNotNull($rememberCookie);
        $ttlSeconds = $rememberCookie->getExpiresTime() - time();
        $this->assertGreaterThanOrEqual(2580000, $ttlSeconds);
        $this->assertLessThanOrEqual(2592005, $ttlSeconds);
    }

    public function test_multi_device_logout_on_device_a_invalidates_device_b_remembered_restore(): void
    {
        ['user' => $user] = $this->createClinicStaff('staff.multidevice@clinic.test');

        // Device A logs in with remember-me
        $deviceALogin = $this->post('/login', [
            'email' => 'staff.multidevice@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);
        $cookieA = $this->findRememberCookie($deviceALogin);
        $this->assertNotNull($cookieA);
        $tokenA = $user->fresh()->remember_token;

        // Device B logs in with remember-me (fresh session, shares single remember_token)
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $deviceBLogin = $this->post('/login', [
            'email' => 'staff.multidevice@clinic.test',
            'password' => 'ValidPass123!',
            'remember' => true,
        ]);
        $cookieB = $this->findRememberCookie($deviceBLogin);
        $this->assertNotNull($cookieB);
        $this->assertSame($tokenA, $user->fresh()->remember_token);

        // Device A explicitly logs out -> rotates remember_token
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->withUnencryptedCookie($cookieA->getName(), (string) $cookieA->getValue())
            ->post('/logout')
            ->assertRedirect('/login');

        $this->assertNotSame($tokenA, $user->fresh()->remember_token);

        // Device B attempts to restore from its remember cookie -> rejected due to single shared token rotation
        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->withUnencryptedCookie($cookieB->getName(), (string) $cookieB->getValue())
            ->get('/app/staff/dashboard')
            ->assertRedirect('/login');
    }

    public function test_database_session_driver_purges_other_device_sessions_on_password_change_and_suspend(): void
    {
        config(['session.driver' => 'database']);
        ['tenant' => $tenant, 'branch' => $branch, 'user' => $admin] = $this->createClinicStaff('admin.dbsess@clinic.test', 'ValidPass123!', 'admin');
        ['user' => $staff] = $this->createClinicStaff('staff.dbsess@clinic.test', 'OldPass123!', 'staff', 'active', 'active', $tenant, $branch);

        $staff->forceFill(['remember_token' => 'initial_token'])->saveQuietly();
        DB::table('sessions')->insert([
            ['id' => 'device_a_current_sess', 'user_id' => $staff->id, 'ip_address' => '127.0.0.1', 'user_agent' => 'PWA-A', 'payload' => base64_encode('a'), 'last_activity' => time()],
            ['id' => 'device_b_other_sess', 'user_id' => $staff->id, 'ip_address' => '127.0.0.2', 'user_agent' => 'PWA-B', 'payload' => base64_encode('b'), 'last_activity' => time()],
        ]);

        // Password change preserves current session (if matching) or purges other DB sessions
        $staff->revokeRememberedAccess('device_a_current_sess');
        $this->assertDatabaseHas('sessions', ['id' => 'device_a_current_sess']);
        $this->assertDatabaseMissing('sessions', ['id' => 'device_b_other_sess']);

        // Admin suspend purges all DB sessions for the target user
        $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->postJson("/app/foundation/members/{$staff->id}/suspend", ['reason' => 'Revoked'])
            ->assertOk();

        $this->assertDatabaseMissing('sessions', ['user_id' => $staff->id]);
    }

    public function test_file_session_driver_blocks_suspended_member_immediately_via_tenant_context(): void
    {
        config(['session.driver' => 'file']);
        ['tenant' => $tenant, 'branch' => $branch, 'user' => $admin] = $this->createClinicStaff('admin.filesess@clinic.test', 'ValidPass123!', 'admin');
        ['user' => $staff] = $this->createClinicStaff('staff.filesess@clinic.test', 'ValidPass123!', 'staff', 'active', 'active', $tenant, $branch);

        // Staff holds an active session, then admin suspends membership
        $this->actingAs($admin)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->postJson("/app/foundation/members/{$staff->id}/suspend", ['reason' => 'Immediate lock'])
            ->assertOk();

        $this->app['auth']->forgetGuards();
        $this->flushSession();
        $this->actingAs($staff)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->get('/app/staff/dashboard')
            ->assertForbidden()
            ->assertJson(['error' => 'TENANT_MEMBERSHIP_REQUIRED']);
    }

    public function test_active_session_on_other_device_is_invalidated_immediately_on_password_change_while_current_session_survives(): void
    {
        config(['session.driver' => 'file']);
        $this->app['session']->forgetDrivers();
        $this->createClinicStaff('staff.filesesspw@clinic.test', 'OldPass123!', 'staff');
        $sessionCookieName = (string) config('session.cookie');

        // Device B logs in and obtains an active file-backed session cookie
        $deviceBLogin = $this->post('/login', [
            'email' => 'staff.filesesspw@clinic.test',
            'password' => 'OldPass123!',
            'remember' => false,
        ]);
        $deviceBLogin->assertRedirect('/app/staff/dashboard');
        $deviceBCookie = null;
        foreach ($deviceBLogin->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $sessionCookieName) {
                $deviceBCookie = $cookie;
                break;
            }
        }
        $this->assertNotNull($deviceBCookie);

        // Device B follows the post-login redirect, establishing its authenticated session hash
        $this->app['auth']->forgetGuards();
        $this->app['session']->forgetDrivers();
        $deviceBAfterRedirect = $this->withUnencryptedCookie($deviceBCookie->getName(), (string) $deviceBCookie->getValue())
            ->get('/app/staff/dashboard');
        $deviceBAfterRedirect->assertOk();
        foreach ($deviceBAfterRedirect->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $sessionCookieName) {
                $deviceBCookie = $cookie;
                break;
            }
        }

        // Device A logs in with a fresh session and changes password
        $this->app['auth']->forgetGuards();
        $this->app['session']->forgetDrivers();
        $deviceALogin = $this->post('/login', [
            'email' => 'staff.filesesspw@clinic.test',
            'password' => 'OldPass123!',
            'remember' => false,
        ]);
        $deviceALogin->assertRedirect('/app/staff/dashboard');
        $deviceACookie = null;
        foreach ($deviceALogin->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $sessionCookieName) {
                $deviceACookie = $cookie;
                break;
            }
        }
        $this->assertNotNull($deviceACookie);

        $this->app['auth']->forgetGuards();
        $this->app['session']->forgetDrivers();
        $pwChangeRes = $this->withUnencryptedCookie($deviceACookie->getName(), (string) $deviceACookie->getValue())
            ->post('/app/profile/password', [
                'current_password' => 'OldPass123!',
                'password' => 'NewStrongPass999!',
                'password_confirmation' => 'NewStrongPass999!',
            ]);
        $pwChangeRes->assertSessionHasNoErrors();
        foreach ($pwChangeRes->headers->getCookies() as $cookie) {
            if ($cookie->getName() === $sessionCookieName) {
                $deviceACookie = $cookie;
                break;
            }
        }

        // Device A's current session stays authenticated
        $this->app['auth']->forgetGuards();
        $this->app['session']->forgetDrivers();
        $this->withUnencryptedCookie($deviceACookie->getName(), (string) $deviceACookie->getValue())
            ->get('/app/staff/dashboard')
            ->assertOk();

        // Device B's active file-backed session cookie is immediately rejected by AuthenticateSession
        $this->app['auth']->forgetGuards();
        $this->app['session']->forgetDrivers();
        $this->withUnencryptedCookie($deviceBCookie->getName(), (string) $deviceBCookie->getValue())
            ->get('/app/staff/dashboard')
            ->assertRedirect('/login');
    }

    public function test_passwordless_oidc_user_passes_authenticate_session_safely(): void
    {
        ['tenant' => $tenant, 'branch' => $branch] = $this->createClinicStaff('admin.oidc@clinic.test', 'ValidPass123!', 'admin');

        $oidcUser = User::create([
            'first_name' => 'Central',
            'last_name' => 'Staff',
            'email' => 'oidc.nopass@clinic.test',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('oidc.nopass@clinic.test'),
            'password' => null,
            'role' => 'staff',
            'status' => 'active',
            'auth_origin' => User::AUTH_ORIGIN_CENTRAL_SSO,
        ]);

        TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $oidcUser->id,
            'role' => 'staff',
            'status' => 'active',
            'primary_branch_id' => $branch->id,
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $oidcUser->id,
            'status' => 'active',
        ]);

        $this->actingAs($oidcUser)
            ->withSession(['active_tenant_id' => $tenant->id, 'active_branch_id' => $branch->id])
            ->get('/app/staff/dashboard')
            ->assertOk();
    }
}
