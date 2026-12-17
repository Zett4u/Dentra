<?php

namespace Tests\Feature\Auth;

use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\ExternalIdentity;
use App\Models\Patient;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Domains\Subscription\Enums\SubscriptionState;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

class DirectLoginAndLogoutTest extends TestCase
{
    use RefreshDatabase;

    private string $publicKey;

    private string $secretKey;

    private string $kid = 'hybrid-auth-ed25519-kid';

    protected function setUp(): void
    {
        parent::setUp();

        $keyPair = sodium_crypto_sign_keypair();
        $this->secretKey = sodium_crypto_sign_secretkey($keyPair);
        $this->publicKey = sodium_crypto_sign_publickey($keyPair);

        config([
            'services.xoftware_x.enabled' => true,
            'services.xoftware_x.client_id' => 'dentra_hybrid_client',
            'services.xoftware_x.client_secret' => 'hybrid_secret_token_test_123',
            'services.xoftware_x.identity_url' => 'https://identity.xoftware.app',
            'services.xoftware_x.issuer' => 'https://identity.xoftware.app',
            'services.xoftware_x.token_url' => 'https://identity.xoftware.app/oauth/token',
            'services.xoftware_x.redirect_uri' => 'http://localhost/auth/xoftware-callback',
            'services.xoftware_x.jwks_url' => 'https://identity.xoftware.app/.well-known/jwks.json',
        ]);

        XoftwareJwtValidator::setJwksKeys([
            $this->kid => $this->publicKey,
        ]);
    }

    private function createSignedJwt(array $claims, ?string $signingKey = null): string
    {
        $validator = app(XoftwareJwtValidator::class);
        $hB64 = $validator->base64UrlEncode(json_encode([
            'alg' => 'EdDSA',
            'typ' => 'JWT',
            'kid' => $this->kid,
        ]));
        $pB64 = $validator->base64UrlEncode(json_encode(array_merge([
            'iss' => 'https://identity.xoftware.app',
            'sub' => 'usr_oidc_'.uniqid(),
            'aud' => 'dentra_hybrid_client',
            'iat' => now()->timestamp,
            'exp' => now()->timestamp + 3600,
            'name' => 'Dr. Central User',
            'email' => 'central.doctor@clinic.com',
        ], $claims)));

        $sig = sodium_crypto_sign_detached("{$hB64}.{$pB64}", $signingKey ?? $this->secretKey);

        return "{$hB64}.{$pB64}.".$validator->base64UrlEncode($sig);
    }

    private function createClinicUser(
        string $email,
        ?string $password,
        string $role = 'doctor',
        string $userStatus = 'active',
        string $membershipStatus = 'active',
        string $tenantStatus = 'active'
    ): array {
        $tenant = Tenant::create([
            'name' => 'Dentra Dental Clinic',
            'slug' => 'dentra-clinic-'.uniqid(),
            'status' => $tenantStatus,
            'timezone' => 'Asia/Manila',
            'currency' => 'PHP',
            'xoftware_org_id' => 'org-'.uniqid(),
        ]);

        TenantSubscription::create([
            'tenant_id' => $tenant->id,
            'plan_code' => 'clinic-pro',
            'status' => SubscriptionState::ACTIVE,
            'subscription_version' => 1,
            'effective_from' => now()->subDay(),
            'expires_at' => now()->addYear(),
            'entitlements' => ['emr' => true, 'clinic_billing' => true, 'queue' => true],
        ]);

        $branch = Branch::create([
            'tenant_id' => $tenant->id,
            'name' => 'Main Branch',
            'slug' => 'main-01-'.uniqid(),
            'status' => 'active',
            'timezone' => 'Asia/Manila',
        ]);

        $userModelRole = in_array($role, ['org_owner', 'admin', 'branch_admin'], true)
            ? 'admin'
            : (in_array($role, ['doctor', 'staff', 'patient', 'system'], true) ? $role : 'staff');

        $user = User::create([
            'first_name' => 'Dr.',
            'last_name' => ucfirst($role),
            'email' => $email,
            'password' => $password !== null ? Hash::make($password) : null,
            'role' => $userModelRole,
            'status' => $userStatus,
        ]);

        $membership = TenantMembership::create([
            'tenant_id' => $tenant->id,
            'user_id' => $user->id,
            'role' => $role,
            'primary_branch_id' => $branch->id,
            'status' => $membershipStatus,
            'joined_at' => now(),
        ]);

        BranchMembership::create([
            'tenant_id' => $tenant->id,
            'branch_id' => $branch->id,
            'user_id' => $user->id,
            'role' => in_array($role, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $role,
            'status' => $membershipStatus === 'active' ? 'active' : 'inactive',
        ]);

        if ($role === 'doctor') {
            DentistProfile::create([
                'tenant_id' => $tenant->id,
                'user_id' => $user->id,
                'primary_branch_id' => $branch->id,
                'license_number' => 'PRC-777001',
                'specialization' => 'General Dentistry',
                'verification_status' => DentistProfile::STATUS_VERIFIED,
                'verified_at' => now(),
            ]);
        }

        return compact('tenant', 'branch', 'user', 'membership');
    }

    public function test_email_only_entry_delegates_to_central_oidc_and_never_authenticates_locally(): void
    {
        $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');

        $response = $this->post('/login', [
            'email' => 'doctor@clinic.com',
        ]);

        $response->assertRedirect(route('web.auth.xoftware.redirect', ['login_hint' => 'doctor@clinic.com']));
        $this->assertGuest();
    }

    public function test_valid_invited_workforce_account_can_activate_and_authenticate_locally_with_audit_trail(): void
    {
        $ownerCtx = $this->createClinicUser('owner@clinic.com', null, 'org_owner');
        $rawToken = bin2hex(random_bytes(32));

        WorkforceInvitation::create([
            'tenant_id' => $ownerCtx['tenant']->id,
            'invited_by_user_id' => $ownerCtx['user']->id,
            'email' => 'invited.staff@clinic.com',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('invited.staff@clinic.com'),
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$ownerCtx['branch']->id],
            'primary_branch_id' => $ownerCtx['branch']->id,
            'token_hash' => hash('sha256', $rawToken),
            'status' => 'pending',
            'expires_at' => now()->addDays(7),
        ]);

        $setupRes = $this->post('/invitations/workforce/setup', [
            'token' => $rawToken,
            'first_name' => 'Ana',
            'last_name' => 'Reyes',
            'password' => 'WorkforcePass2026!',
            'password_confirmation' => 'WorkforcePass2026!',
        ]);

        $setupRes->assertRedirect(route('home'));
        $this->assertAuthenticated();
        $this->post('/logout')->assertRedirect(route('login'));
        $this->assertGuest();

        $loginRes = $this->post('/login', [
            'email' => 'invited.staff@clinic.com',
            'password' => 'WorkforcePass2026!',
        ]);

        $loginRes->assertRedirect(route('app.staff.dashboard'));
        $this->assertAuthenticated();
        $this->assertSame($ownerCtx['tenant']->id, session('active_tenant_id'));
        $this->assertSame($ownerCtx['branch']->id, session('active_branch_id'));
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'auth.local_login.succeeded',
            'tenant_id' => $ownerCtx['tenant']->id,
        ]);
    }

    public function test_central_oidc_linked_owner_platform_and_patient_accounts_cannot_authenticate_with_local_password(): void
    {
        // 1. Central OIDC-linked doctor even with a local password hash
        $oidcDoctor = $this->createClinicUser('oidc.doc@clinic.com', 'SecurePass123!', 'doctor');
        ExternalIdentity::create([
            'user_id' => $oidcDoctor['user']->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_oidc_linked_doc',
            'linked_at' => now(),
        ]);

        $this->post('/login', ['email' => 'oidc.doc@clinic.com', 'password' => 'SecurePass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // 2. Clinic org_owner must use Central OIDC
        $this->createClinicUser('org.owner@clinic.com', 'SecurePass123!', 'org_owner');
        $this->post('/login', ['email' => 'org.owner@clinic.com', 'password' => 'SecurePass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // 3. Platform operator must use Central SSO
        $platformCtx = $this->createClinicUser('operator@xoftwarex.com', 'SecurePass123!', 'admin');
        $platformCtx['user']->forceFill(['is_platform_operator' => true])->save();
        $this->post('/login', ['email' => 'operator@xoftwarex.com', 'password' => 'SecurePass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // 4. Patient role is isolated from workforce login
        $patientUser = User::create([
            'first_name' => 'Pat',
            'last_name' => 'Ient',
            'email' => 'patient@clinic.com',
            'password' => Hash::make('SecurePass123!'),
            'role' => 'patient',
            'status' => 'active',
        ]);
        $this->post('/login', ['email' => $patientUser->email, 'password' => 'SecurePass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'auth.local_login.central_sso_required',
            'actor_id' => $oidcDoctor['user']->id,
        ]);
    }

    public function test_invalid_local_credentials_and_disabled_or_uninvited_accounts_are_rejected(): void
    {
        $activeStaff = $this->createClinicUser('staff.valid@clinic.com', 'CorrectPass123!', 'staff');

        // Wrong password
        $this->post('/login', ['email' => 'staff.valid@clinic.com', 'password' => 'WrongPass999!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // Unknown / uninvited email
        $this->post('/login', ['email' => 'ghost.uninvited@clinic.com', 'password' => 'CorrectPass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // Disabled user account
        $this->createClinicUser('disabled.staff@clinic.com', 'CorrectPass123!', 'staff', userStatus: 'inactive');
        $this->post('/login', ['email' => 'disabled.staff@clinic.com', 'password' => 'CorrectPass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // Unprovisioned user with no active membership
        User::create([
            'first_name' => 'No',
            'last_name' => 'Clinic',
            'email' => 'orphan.staff@clinic.com',
            'password' => Hash::make('CorrectPass123!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        $this->post('/login', ['email' => 'orphan.staff@clinic.com', 'password' => 'CorrectPass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        // Closed tenant membership rejected
        $this->createClinicUser('closed.clinic@clinic.com', 'CorrectPass123!', 'staff', tenantStatus: 'closed');
        $this->post('/login', ['email' => 'closed.clinic@clinic.com', 'password' => 'CorrectPass123!'])
            ->assertSessionHasErrors('email');
        $this->assertGuest();

        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'auth.local_login.failed',
            'actor_id' => $activeStaff['user']->id,
        ]);
    }

    public function test_cross_tenant_login_and_unauthorized_role_access_are_blocked(): void
    {
        $clinicA = $this->createClinicUser('staff.a@clinic.com', 'SecurePass123!', 'staff');
        $clinicB = $this->createClinicUser('doctor.b@clinic.com', 'SecurePass123!', 'doctor');

        $patientB = Patient::create([
            'tenant_id' => $clinicB['tenant']->id,
            'chart_number' => '2026-99001',
            'first_name' => 'Foreign',
            'last_name' => 'Patient',
            'gender' => 'female',
            'dob' => '1990-05-10',
        ]);

        // 1. Explicit cross-tenant login attempt specifying Tenant B fails closed
        $this->post('/login', [
            'email' => 'staff.a@clinic.com',
            'password' => 'SecurePass123!',
            'tenant_id' => $clinicB['tenant']->id,
        ])->assertSessionHasErrors('email');
        $this->assertGuest();

        // 2. Intended privileged URL (/app/admin/workforce or /app/platform) is stripped for staff login
        $loginRes = $this->withSession(['url.intended' => 'http://localhost/app/admin/workforce'])
            ->post('/login', [
                'email' => 'staff.a@clinic.com',
                'password' => 'SecurePass123!',
            ]);
        $loginRes->assertRedirect(route('app.staff.dashboard'));
        $this->assertAuthenticatedAs($clinicA['user']);

        // 3. Unauthorized role access to Workforce Admin, DCC, Platform, and cross-tenant patient access fail closed
        $this->get('/app/admin/workforce')->assertStatus(403);
        $this->get('/app/dcc')->assertStatus(403);
        $this->get(route('app.platform.index'))->assertStatus(403);
        $this->get("/app/patients/{$patientB->id}")->assertStatus(404);
    }

    public function test_oidc_login_enforces_valid_token_state_nonce_signature_and_expiration(): void
    {
        $ctx = $this->createClinicUser('oidc.owner@clinic.com', null, 'org_owner');
        ExternalIdentity::create([
            'user_id' => $ctx['user']->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_oidc_owner_1',
            'linked_at' => now(),
        ]);

        // 1. Invalid OIDC state fails closed
        $this->withSession(['xoftware_oauth' => ['state' => 'expected-state', 'nonce' => 'n1', 'code_verifier' => 'v1']])
            ->get('/auth/xoftware-callback?code=c1&state=wrong-state')
            ->assertRedirect('/login')
            ->assertSessionHas('error', 'INVALID_OAUTH_STATE');
        $this->assertGuest();

        // 2-5. Mock sequential token responses: bad nonce -> forged signature -> expired token -> valid OIDC token
        $badNonceJwt = $this->createSignedJwt([
            'sub' => 'usr_oidc_owner_1',
            'email' => 'oidc.owner@clinic.com',
            'nonce' => 'tampered-nonce',
        ]);

        $roguePair = sodium_crypto_sign_keypair();
        $rogueSecret = sodium_crypto_sign_secretkey($roguePair);
        $forgedJwt = $this->createSignedJwt([
            'sub' => 'usr_oidc_owner_1',
            'email' => 'oidc.owner@clinic.com',
            'nonce' => 'valid-nonce-sig',
        ], $rogueSecret);

        $expiredJwt = $this->createSignedJwt([
            'sub' => 'usr_oidc_owner_1',
            'email' => 'oidc.owner@clinic.com',
            'nonce' => 'valid-nonce-exp',
            'iat' => now()->timestamp - 7200,
            'exp' => now()->timestamp - 3600,
        ]);

        $validJwt = $this->createSignedJwt([
            'sub' => 'usr_oidc_owner_1',
            'email' => 'oidc.owner@clinic.com',
            'nonce' => 'valid-nonce-ok',
            'organizations' => [
                [
                    'uuid' => $ctx['tenant']->xoftware_org_id,
                    'name' => $ctx['tenant']->name,
                    'role' => 'org_owner',
                    'status' => 'active',
                ],
            ],
        ]);

        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::sequence()
                ->push(['id_token' => $badNonceJwt, 'access_token' => 'at_1', 'token_type' => 'Bearer', 'expires_in' => 3600], 200)
                ->push(['id_token' => $forgedJwt, 'access_token' => 'at_2', 'token_type' => 'Bearer', 'expires_in' => 3600], 200)
                ->push(['id_token' => $expiredJwt, 'access_token' => 'at_3', 'token_type' => 'Bearer', 'expires_in' => 3600], 200)
                ->push(['id_token' => $validJwt, 'access_token' => 'at_4', 'token_type' => 'Bearer', 'expires_in' => 3600], 200),
            '*' => Http::response([], 503),
        ]);

        // 2. Invalid nonce fails closed
        $this->withSession(['xoftware_oauth' => ['state' => 's-nonce', 'nonce' => 'expected-nonce', 'code_verifier' => 'v-nonce']])
            ->get('/auth/xoftware-callback?code=code-nonce&state=s-nonce')
            ->assertRedirect('/login')
            ->assertSessionHas('error', 'NONCE_MISMATCH');
        $this->assertGuest();

        // 3. Invalid signature fails closed
        $this->withSession(['xoftware_oauth' => ['state' => 's-sig', 'nonce' => 'valid-nonce-sig', 'code_verifier' => 'v-sig']])
            ->get('/auth/xoftware-callback?code=code-sig&state=s-sig')
            ->assertRedirect('/login')
            ->assertSessionHas('error');
        $this->assertGuest();

        // 4. Expired token fails closed
        $this->withSession(['xoftware_oauth' => ['state' => 's-exp', 'nonce' => 'valid-nonce-exp', 'code_verifier' => 'v-exp']])
            ->get('/auth/xoftware-callback?code=code-exp&state=s-exp')
            ->assertRedirect('/login')
            ->assertSessionHas('error');
        $this->assertGuest();

        // 5. Valid OIDC login succeeds and establishes tenant session
        $okRes = $this->withSession(['xoftware_oauth' => ['state' => 's-ok', 'nonce' => 'valid-nonce-ok', 'code_verifier' => 'v-ok']])
            ->get('/auth/xoftware-callback?code=code-ok&state=s-ok');

        $okRes->assertStatus(302);
        $this->assertAuthenticatedAs($ctx['user']);
        $this->assertSame($ctx['tenant']->id, session('active_tenant_id'));
    }

    public function test_email_entry_requires_valid_email(): void
    {
        $this->post('/login', ['email' => 'not-an-email'])->assertSessionHasErrors('email');
        $this->assertGuest();
    }

    public function test_logout_terminates_session_records_audit_and_get_logout_does_not_mutate_session(): void
    {
        $ctx = $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');
        $this->actingAs($ctx['user']);
        session(['active_tenant_id' => $ctx['tenant']->id, 'active_branch_id' => $ctx['branch']->id]);

        // GET /logout never logs out user
        $this->get('/logout')->assertRedirect(route('home'));
        $this->assertAuthenticatedAs($ctx['user']);

        // POST /logout invalidates session cleanly
        $response = $this->post('/logout');
        $response->assertRedirect(route('login'));
        $this->assertGuest();
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'auth.logout.succeeded',
            'actor_id' => $ctx['user']->id,
        ]);
    }

    public function test_login_endpoint_is_rate_limited_after_twenty_attempts(): void
    {
        RateLimiter::clear('login');
        for ($i = 0; $i < 20; $i++) {
            $this->from('/login')->post('/login', [
                'email' => "attempt{$i}@clinic.com",
                'password' => 'WrongPass123!',
            ]);
        }

        $throttled = $this->from('/login')->post('/login', [
            'email' => 'attempt21@clinic.com',
            'password' => 'WrongPass123!',
        ]);

        $throttled->assertStatus(429);
        $this->assertGuest();
    }

    public function test_authenticated_responses_include_strict_non_cacheable_headers(): void
    {
        $ctx = $this->createClinicUser('doctor@clinic.com', 'SecurePass123!', 'doctor');
        $this->actingAs($ctx['user']);

        session([
            'active_tenant_id' => $ctx['tenant']->id,
            'active_branch_id' => $ctx['branch']->id,
        ]);

        $response = $this->get('/app/dcc');

        $response->assertHeader('Cache-Control', 'must-revalidate, no-cache, no-store, private');
        $response->assertHeader('Pragma', 'no-cache');
    }

    public function test_low01_invitation_setup_enforces_locked_single_use_expiry_revocation_and_suspended_membership(): void
    {
        $ownerCtx = $this->createClinicUser('owner.inv@clinic.com', null, 'org_owner');

        // 1. Concurrent / sequential double setup on same invitation: 1st succeeds, 2nd is rejected as already accepted
        $rawToken1 = bin2hex(random_bytes(32));
        $inv1 = WorkforceInvitation::create([
            'tenant_id' => $ownerCtx['tenant']->id,
            'invited_by_user_id' => $ownerCtx['user']->id,
            'email' => 'concurrent.doc@clinic.com',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('concurrent.doc@clinic.com'),
            'first_name' => 'Concurrent',
            'last_name' => 'Doctor',
            'role' => 'doctor',
            'staff_category' => 'dentist',
            'branch_ids' => [$ownerCtx['branch']->id],
            'primary_branch_id' => $ownerCtx['branch']->id,
            'token_hash' => hash('sha256', $rawToken1),
            'status' => 'pending',
            'expires_at' => now()->addDays(2),
        ]);

        $this->post('/invitations/workforce/setup', [
            'token' => $rawToken1,
            'first_name' => 'Concurrent',
            'last_name' => 'Doctor',
            'password' => 'SecureDoc2026!',
            'password_confirmation' => 'SecureDoc2026!',
        ])->assertRedirect(route('home'));
        $this->assertAuthenticated();
        $this->post('/logout');

        $this->post('/invitations/workforce/setup', [
            'token' => $rawToken1,
            'first_name' => 'Hijack',
            'last_name' => 'Attempt',
            'password' => 'OtherDoc2026!',
            'password_confirmation' => 'OtherDoc2026!',
        ])->assertRedirect('/login?error=INVITATION_ACCEPTED');
        $this->assertGuest();

        // 2. Expired invitation during setup
        $rawExpired = bin2hex(random_bytes(32));
        $invExpired = WorkforceInvitation::create([
            'tenant_id' => $ownerCtx['tenant']->id,
            'invited_by_user_id' => $ownerCtx['user']->id,
            'email' => 'expired.doc@clinic.com',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('expired.doc@clinic.com'),
            'first_name' => 'Expired',
            'last_name' => 'Doc',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$ownerCtx['branch']->id],
            'primary_branch_id' => $ownerCtx['branch']->id,
            'token_hash' => hash('sha256', $rawExpired),
            'status' => 'pending',
            'expires_at' => now()->subMinute(),
        ]);

        $this->post('/invitations/workforce/setup', [
            'token' => $rawExpired,
            'first_name' => 'Expired',
            'last_name' => 'Doc',
            'password' => 'SecureDoc2026!',
            'password_confirmation' => 'SecureDoc2026!',
        ])->assertRedirect('/login?error=INVITATION_EXPIRED');
        $this->assertSame('expired', $invExpired->fresh()->status);
        $this->assertGuest();

        // 3. Revoked invitation
        $rawRevoked = bin2hex(random_bytes(32));
        WorkforceInvitation::create([
            'tenant_id' => $ownerCtx['tenant']->id,
            'invited_by_user_id' => $ownerCtx['user']->id,
            'email' => 'revoked.doc@clinic.com',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('revoked.doc@clinic.com'),
            'first_name' => 'Revoked',
            'last_name' => 'Doc',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$ownerCtx['branch']->id],
            'primary_branch_id' => $ownerCtx['branch']->id,
            'token_hash' => hash('sha256', $rawRevoked),
            'status' => 'revoked',
            'expires_at' => now()->addDays(2),
        ]);

        $this->post('/invitations/workforce/setup', [
            'token' => $rawRevoked,
            'first_name' => 'Revoked',
            'last_name' => 'Doc',
            'password' => 'SecureDoc2026!',
            'password_confirmation' => 'SecureDoc2026!',
        ])->assertRedirect('/login?error=INVITATION_REVOKED');
        $this->assertGuest();

        // 4. Suspended membership cannot be reactivated via invitation setup
        $suspendedUser = User::create([
            'first_name' => 'Susp',
            'last_name' => 'Staff',
            'email' => 'suspended.member@clinic.com',
            'password' => Hash::make('OldPass2026!'),
            'role' => 'staff',
            'status' => 'active',
        ]);
        TenantMembership::create([
            'tenant_id' => $ownerCtx['tenant']->id,
            'user_id' => $suspendedUser->id,
            'role' => 'staff',
            'primary_branch_id' => $ownerCtx['branch']->id,
            'status' => 'suspended',
            'joined_at' => now(),
        ]);
        $rawSuspended = bin2hex(random_bytes(32));
        WorkforceInvitation::create([
            'tenant_id' => $ownerCtx['tenant']->id,
            'invited_by_user_id' => $ownerCtx['user']->id,
            'email' => 'suspended.member@clinic.com',
            'email_lookup_hmac' => WorkforceInvitation::computeEmailHmac('suspended.member@clinic.com'),
            'first_name' => 'Susp',
            'last_name' => 'Staff',
            'role' => 'staff',
            'staff_category' => 'receptionist',
            'branch_ids' => [$ownerCtx['branch']->id],
            'primary_branch_id' => $ownerCtx['branch']->id,
            'token_hash' => hash('sha256', $rawSuspended),
            'status' => 'pending',
            'expires_at' => now()->addDays(2),
        ]);

        $this->post('/invitations/workforce/setup', [
            'token' => $rawSuspended,
            'first_name' => 'Susp',
            'last_name' => 'Staff',
            'password' => 'NewPass2026!',
            'password_confirmation' => 'NewPass2026!',
        ])->assertRedirect('/login?error=MEMBERSHIP_SUSPENDED');
        $this->assertGuest();
    }

    public function test_low02_password_reset_revalidates_identity_eligibility_and_login_errors_are_uniform(): void
    {
        // 1. Valid invited workforce reset succeeds and cannot be reused
        $staffCtx = $this->createClinicUser('workforce.reset@clinic.com', 'OldPass2026!', 'staff');
        $validToken = \Illuminate\Support\Facades\Password::broker()->createToken($staffCtx['user']);

        $this->post('/reset-password', [
            'token' => $validToken,
            'email' => 'workforce.reset@clinic.com',
            'password' => 'NewWorkforce2026!',
            'password_confirmation' => 'NewWorkforce2026!',
        ])->assertRedirect(route('login'));

        $this->assertTrue(Hash::check('NewWorkforce2026!', (string) $staffCtx['user']->fresh()->password));

        // Reused token fails
        $this->from('/reset-password/'.$validToken)->post('/reset-password', [
            'token' => $validToken,
            'email' => 'workforce.reset@clinic.com',
            'password' => 'AnotherPass2026!',
            'password_confirmation' => 'AnotherPass2026!',
        ])->assertSessionHasErrors('email');

        // 2. OIDC-linked account with pre-issued token (even with populated password hash) is rejected at redemption
        $oidcDoc = $this->createClinicUser('oidc.pretoken@clinic.com', 'AccidentalHash2026!', 'doctor');
        ExternalIdentity::create([
            'user_id' => $oidcDoc['user']->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_pretoken_oidc',
            'linked_at' => now(),
        ]);
        $preToken = \Illuminate\Support\Facades\Password::broker()->createToken($oidcDoc['user']);

        $this->from('/reset-password/'.$preToken)->post('/reset-password', [
            'token' => $preToken,
            'email' => 'oidc.pretoken@clinic.com',
            'password' => 'AttackerReset2026!',
            'password_confirmation' => 'AttackerReset2026!',
        ])->assertSessionHasErrors('email');
        $this->assertTrue(Hash::check('AccidentalHash2026!', (string) $oidcDoc['user']->fresh()->password));
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'auth.password_reset.rejected',
            'actor_id' => $oidcDoc['user']->id,
        ]);

        // 3. org_owner and platform_operator pre-issued tokens rejected
        $ownerCtx = $this->createClinicUser('owner.pretoken@clinic.com', 'OwnerPass2026!', 'org_owner');
        $ownerToken = \Illuminate\Support\Facades\Password::broker()->createToken($ownerCtx['user']);
        $this->from('/reset-password/'.$ownerToken)->post('/reset-password', [
            'token' => $ownerToken,
            'email' => 'owner.pretoken@clinic.com',
            'password' => 'OwnerReset2026!',
            'password_confirmation' => 'OwnerReset2026!',
        ])->assertSessionHasErrors('email');

        $platCtx = $this->createClinicUser('plat.pretoken@clinic.com', 'PlatPass2026!', 'admin');
        $platCtx['user']->forceFill(['is_platform_operator' => true])->save();
        $platToken = \Illuminate\Support\Facades\Password::broker()->createToken($platCtx['user']);
        $this->from('/reset-password/'.$platToken)->post('/reset-password', [
            'token' => $platToken,
            'email' => 'plat.pretoken@clinic.com',
            'password' => 'PlatReset2026!',
            'password_confirmation' => 'PlatReset2026!',
        ])->assertSessionHasErrors('email');

        // 4. Uniform external login error response (unknown vs OIDC vs org_owner vs inactive)
        $unknownErr = $this->post('/login', ['email' => 'missing.user@clinic.com', 'password' => 'TestPass2026!']);
        $oidcErr = $this->post('/login', ['email' => 'oidc.pretoken@clinic.com', 'password' => 'AccidentalHash2026!']);
        $ownerErr = $this->post('/login', ['email' => 'owner.pretoken@clinic.com', 'password' => 'OwnerPass2026!']);
        $unknownErr->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $oidcErr->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $ownerErr->assertSessionHasErrors(['email' => 'Invalid email or password.']);
    }

    public function test_edge_case_7_deleted_external_identity_behavior_with_password_hash_and_null_password(): void
    {
        // Case A: Account with existing password hash + active workforce role whose ExternalIdentity row is deleted
        $hashedDoc = $this->createClinicUser('deleted.id.hashed@clinic.com', 'LegacyHash2026!', 'doctor');
        $ext1 = ExternalIdentity::create([
            'user_id' => $hashedDoc['user']->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_deleted_hashed',
            'linked_at' => now(),
        ]);

        // While linked: local password login blocked
        $this->post('/login', ['email' => 'deleted.id.hashed@clinic.com', 'password' => 'LegacyHash2026!'])
            ->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $this->assertGuest();

        // Delete ExternalIdentity row (fires external_identity.deleted audit marker)
        $ext1->delete();

        // Central identity integrity preserved: missing ExternalIdentity MUST NOT silently downgrade
        // a previously Central-linked account to local password login OR allow local password reset,
        // while OIDC callback still enforces ACCOUNT_LINKING_REQUIRED (no auto-link by email).
        $this->post('/login', ['email' => 'deleted.id.hashed@clinic.com', 'password' => 'LegacyHash2026!'])
            ->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $this->assertGuest();

        $deletedToken = \Illuminate\Support\Facades\Password::broker()->createToken($hashedDoc['user']);
        $this->from('/reset-password/'.$deletedToken)->post('/reset-password', [
            'token' => $deletedToken,
            'email' => 'deleted.id.hashed@clinic.com',
            'password' => 'AttemptDowngrade2026!',
            'password_confirmation' => 'AttemptDowngrade2026!',
        ])->assertSessionHasErrors('email');
        $this->assertTrue(Hash::check('LegacyHash2026!', (string) $hashedDoc['user']->fresh()->password));
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'external_identity.deleted',
            'actor_type' => 'system',
            'actor_id' => null,
            'subject_user_id' => $hashedDoc['user']->id,
        ]);

        $jwtHashed = $this->createSignedJwt([
            'sub' => 'usr_deleted_hashed',
            'email' => 'deleted.id.hashed@clinic.com',
            'nonce' => 'nonce-del-1',
        ]);
        $jwtNull = $this->createSignedJwt([
            'sub' => 'usr_deleted_null',
            'email' => 'deleted.id.null@clinic.com',
            'nonce' => 'nonce-del-2',
        ]);
        Http::fake([
            'https://identity.xoftware.app/oauth/token' => Http::sequence()
                ->push(['id_token' => $jwtHashed, 'access_token' => 'at_d1'], 200)
                ->push(['id_token' => $jwtNull, 'access_token' => 'at_d2'], 200),
        ]);
        $this->withSession(['xoftware_oauth' => ['state' => 's-del-1', 'nonce' => 'nonce-del-1', 'code_verifier' => 'v-del-1']])
            ->get('/auth/xoftware-callback?code=c-del-1&state=s-del-1')
            ->assertRedirect('/login')
            ->assertSessionHas('error', 'ACCOUNT_LINKING_REQUIRED');
        $this->assertGuest();

        // Case B: OIDC-provisioned account with password = null whose ExternalIdentity row is deleted -> fails closed on BOTH local & OIDC
        $nullPassDoc = $this->createClinicUser('deleted.id.null@clinic.com', null, 'doctor');
        $ext2 = ExternalIdentity::create([
            'user_id' => $nullPassDoc['user']->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_deleted_null',
            'linked_at' => now(),
        ]);
        $ext2->delete();

        $this->post('/login', ['email' => 'deleted.id.null@clinic.com', 'password' => 'AnyPass2026!'])
            ->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $this->assertGuest();

        $this->withSession(['xoftware_oauth' => ['state' => 's-del-2', 'nonce' => 'nonce-del-2', 'code_verifier' => 'v-del-2']])
            ->get('/auth/xoftware-callback?code=c-del-2&state=s-del-2')
            ->assertRedirect('/login')
            ->assertSessionHas('error', 'ACCOUNT_LINKING_REQUIRED');
        $this->assertGuest();
    }

    public function test_audit_attribution_separates_actor_and_subject_across_self_admin_and_system_actions(): void
    {
        $service = app(\App\Services\Auth\ExternalIdentityService::class);
        $admin = $this->createClinicUser('local.admin@clinic.com', 'AdminPass2026!', 'admin')['user'];
        $target = $this->createClinicUser('target.doctor@clinic.com', 'DoctorPass2026!', 'doctor')['user'];

        // 1. Self-service linking: actor_id === subject_user_id === target->id
        $this->actingAs($target);
        $linked = $service->linkAccount($target, 'https://identity.xoftware.app', 'usr_attr_self');
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'external_identity.linked',
            'actor_type' => 'user',
            'actor_id' => $target->id,
            'subject_user_id' => $target->id,
            'resource_type' => 'external_identity',
            'resource_id' => (string) $linked->id,
        ]);

        // 2. Administrator-triggered unlinking: actor_id === admin->id, subject_user_id === target->id
        $this->actingAs($admin);
        $unlinked = $service->unlinkAccount($target, 'https://identity.xoftware.app', 'usr_attr_self', $admin);
        $this->assertTrue($unlinked);

        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'external_identity.deleted',
            'actor_type' => 'user',
            'actor_id' => $admin->id,
            'subject_user_id' => $target->id,
            'resource_type' => 'external_identity',
            'resource_id' => (string) $linked->id,
        ]);

        // Critical invariant: admin who performed the unlink MUST NOT be misclassified as Central-managed!
        $this->assertFalse($admin->fresh()->hasCentralManagedIdentity());
        // Target user MUST remain permanently Central-managed!
        $this->assertTrue($target->fresh()->hasCentralManagedIdentity());

        // 3. System/CLI-triggered deletion: actor_type === 'system', actor_id === null, subject_user_id === target->id
        \Illuminate\Support\Facades\Auth::logout();
        $cliIdentity = ExternalIdentity::create([
            'user_id' => $target->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_attr_cli',
            'linked_at' => now(),
        ]);
        $cliIdentity->delete();
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'external_identity.deleted',
            'actor_type' => 'system',
            'actor_id' => null,
            'subject_user_id' => $target->id,
            'resource_id' => (string) $cliIdentity->id,
        ]);
    }

    public function test_unlink_account_rolls_back_if_audit_fails_and_blocks_local_password_fallback(): void
    {
        $service = app(\App\Services\Auth\ExternalIdentityService::class);
        $doc = $this->createClinicUser('unlink.atomic@clinic.com', 'DocPass2026!', 'doctor')['user'];
        $identity = $service->linkAccount($doc, 'https://identity.xoftware.app', 'usr_unlink_atomic');

        // Simulate SecurityAuditService failure during unlink -> must roll back the delete
        $failingAudit = \Mockery::mock(\App\Services\Audit\SecurityAuditService::class);
        $failingAudit->shouldReceive('logSecurityEvent')
            ->once()
            ->andThrow(new \RuntimeException('Simulated audit storage failure'));
        $this->app->instance(\App\Services\Audit\SecurityAuditService::class, $failingAudit);

        try {
            $service->unlinkAccount($doc, 'https://identity.xoftware.app', 'usr_unlink_atomic');
            $this->fail('Expected RuntimeException when strict audit logging fails.');
        } catch (\RuntimeException $e) {
            $this->assertSame('Simulated audit storage failure', $e->getMessage());
        } finally {
            $this->app->forgetInstance(\App\Services\Audit\SecurityAuditService::class);
        }

        // Identity must still exist because transaction rolled back
        $this->assertDatabaseHas('external_identities', ['id' => $identity->id]);

        // Now perform real unlink -> succeeds, logs event, blocks local login & reset
        $this->assertTrue($service->unlinkAccount($doc, 'https://identity.xoftware.app', 'usr_unlink_atomic'));
        $this->assertDatabaseMissing('external_identities', ['id' => $identity->id]);
        $this->assertSame(User::AUTH_ORIGIN_CENTRAL_SSO, $doc->fresh()->auth_origin);

        $this->post('/login', ['email' => 'unlink.atomic@clinic.com', 'password' => 'DocPass2026!'])
            ->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $this->assertGuest();
    }

    public function test_durable_auth_origin_survives_raw_sql_deletion_missing_audit_and_downgrade_attempts(): void
    {
        $doc = $this->createClinicUser('rawsql.central@clinic.com', 'LegacyHash2026!', 'doctor')['user'];
        $identity = ExternalIdentity::create([
            'user_id' => $doc->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_rawsql_central',
            'linked_at' => now(),
        ]);

        // Ensure an audit event exists for this user, then verify raw SQL deletion of external identity succeeds while audit delete is blocked
        app(\App\Services\Audit\SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $doc->id,
            action: 'user.external_identity.linked_probe',
            tenantId: null,
            resourceType: 'external_identity',
            resourceId: $identity->id,
            subjectUserId: (int) $doc->id,
        );
        \Illuminate\Support\Facades\DB::delete('DELETE FROM external_identities WHERE id = ?', [$identity->id]);
        try {
            \Illuminate\Support\Facades\DB::delete('DELETE FROM security_audit_events WHERE actor_id = ? OR subject_user_id = ?', [$doc->id, $doc->id]);
            $this->fail('Expected append-only trigger to reject security_audit_events deletion.');
        } catch (\Illuminate\Database\QueryException $e) {
            $this->assertStringContainsString('AUDIT_IMMUTABLE', $e->getMessage());
        }

        // Durable auth_origin MUST still classify user as Central-managed
        $freshDoc = $doc->fresh();
        $this->assertSame(User::AUTH_ORIGIN_CENTRAL_SSO, $freshDoc->auth_origin);
        $this->assertTrue($freshDoc->hasCentralManagedIdentity());

        // Local login and password reset remain blocked
        $this->post('/login', ['email' => 'rawsql.central@clinic.com', 'password' => 'LegacyHash2026!'])
            ->assertSessionHasErrors(['email' => 'Invalid email or password.']);
        $this->assertGuest();

        // Attempting to downgrade auth_origin via Eloquent throws DomainException
        $this->expectException(\DomainException::class);
        $this->expectExceptionMessage('CENTRAL_IDENTITY_ORIGIN_IMMUTABLE');
        $freshDoc->forceFill(['auth_origin' => User::AUTH_ORIGIN_INVITED_LOCAL])->save();
    }

    public function test_central_managed_user_cannot_change_local_password_via_profile_endpoint(): void
    {
        $central = $this->createClinicUser('central.profile@clinic.com', 'LegacyHash2026!', 'doctor');
        ExternalIdentity::create([
            'user_id' => $central['user']->id,
            'issuer' => 'https://identity.xoftware.app',
            'subject' => 'usr_central_profile_pw',
            'linked_at' => now(),
        ]);

        $this->actingAs($central['user'])
            ->withSession([
                'active_tenant_id' => $central['tenant']->id,
                'active_branch_id' => $central['branch']->id,
            ])
            ->post('/app/profile/password', [
                'current_password' => 'LegacyHash2026!',
                'password' => 'NewLocalPass2026!',
                'password_confirmation' => 'NewLocalPass2026!',
            ])
            ->assertSessionHasErrors('current_password');

        $this->assertTrue(Hash::check('LegacyHash2026!', (string) $central['user']->fresh()->password));
        $this->assertDatabaseHas('security_audit_events', [
            'action' => 'user.password.update_rejected',
            'actor_id' => $central['user']->id,
            'subject_user_id' => $central['user']->id,
        ]);
    }

    public function test_direct_login_redirects_admin_doctor_and_staff_to_app_workspaces_and_preserves_safe_intended_urls(): void
    {
        $admin = $this->createClinicUser('direct.admin@clinic.com', 'ClinicPass2026!', 'admin');
        $doctor = $this->createClinicUser('direct.doctor@clinic.com', 'ClinicPass2026!', 'doctor');
        $staff = $this->createClinicUser('direct.staff@clinic.com', 'ClinicPass2026!', 'staff');

        // 1. Default role destinations land inside /app (never corporate /)
        $this->post('/login', ['email' => 'direct.admin@clinic.com', 'password' => 'ClinicPass2026!'])
            ->assertRedirect(route('app.foundation'));
        $this->post('/logout');

        $this->post('/login', ['email' => 'direct.doctor@clinic.com', 'password' => 'ClinicPass2026!'])
            ->assertRedirect(route('app.dcc.index'));
        $this->post('/logout');

        $this->post('/login', ['email' => 'direct.staff@clinic.com', 'password' => 'ClinicPass2026!'])
            ->assertRedirect(route('app.staff.dashboard'));
        $this->post('/logout');

        // 2. Non-/app intended URL (e.g. corporate homepage /) is ignored in favor of /app workspace
        $this->withSession(['url.intended' => 'http://localhost/'])
            ->post('/login', ['email' => 'direct.doctor@clinic.com', 'password' => 'ClinicPass2026!'])
            ->assertRedirect(route('app.dcc.index'));
        $this->post('/logout');

        // 3. Valid, role-authorized /app intended URL is preserved
        $this->withSession(['url.intended' => 'http://localhost/app/patients?tab=active'])
            ->post('/login', ['email' => 'direct.doctor@clinic.com', 'password' => 'ClinicPass2026!'])
            ->assertRedirect('/app/patients?tab=active');
        $this->post('/logout');

        // 4. Unauthorized /app/admin intended URL for doctor falls back to /app/dcc
        $this->withSession(['url.intended' => 'http://localhost/app/admin'])
            ->post('/login', ['email' => 'direct.doctor@clinic.com', 'password' => 'ClinicPass2026!'])
            ->assertRedirect(route('app.dcc.index'));
    }
}
