<?php

namespace App\Http\Controllers\Auth;

use App\Domains\Identity\Services\ExternalIdentityService;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Platform\Services\PlatformAuthorizationService;
use App\Exceptions\AccountLinkingRequiredException;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WorkforceInvitation;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class XoftwareOAuthController extends Controller
{
    public function __construct(
        private readonly XoftwareJwtValidator $jwtValidator,
        private readonly ExternalIdentityService $identityService,
        private readonly PlatformAuthorizationService $platformAuthService
    ) {}

    /**
     * Initiate OIDC Authorization Code Flow with PKCE S256.
     * Generates state, nonce, and PKCE verifier, storing them strictly in server session.
     */
    public function redirect(Request $request): RedirectResponse
    {
        if (! config('services.xoftware_x.enabled', false)) {
            return redirect()->route('login')->with('error', 'XOFTWARE_INTEGRATION_DISABLED')
                ->with('error_description', 'Xoftware X central authentication is currently disabled.');
        }

        $identityUrl = rtrim((string) (config('services.xoftware_x.identity_url') ?: config('services.xoftware_x.issuer', '')), '/');
        $clientId = (string) config('services.xoftware_x.client_id');
        $redirectUri = (string) config('services.xoftware_x.redirect_uri');

        if (empty($identityUrl) || empty($clientId) || empty($redirectUri)) {
            Log::error('Xoftware OAuth redirect failed: missing identity_url, client_id, or redirect_uri configuration.');

            return redirect()->route('login')->with('error', 'MISCONFIGURED_INTEGRATION')
                ->with('error_description', 'Identity provider integration is not properly configured.');
        }

        $state = bin2hex(random_bytes(16));
        $nonce = bin2hex(random_bytes(16));

        // RFC 7636 PKCE S256
        $codeVerifier = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $codeChallenge = rtrim(strtr(base64_encode(hash('sha256', $codeVerifier, true)), '+/', '-_'), '=');

        $request->session()->put('xoftware_oauth', [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
        ]);

        $params = [
            'response_type' => 'code',
            'client_id' => $clientId,
            'redirect_uri' => $redirectUri,
            'scope' => 'openid profile email tenant:context',
            'state' => $state,
            'nonce' => $nonce,
            'code_challenge' => $codeChallenge,
            'code_challenge_method' => 'S256',
        ];

        if ($request->filled('provider')) {
            $params['provider'] = (string) $request->input('provider');
        }
        if ($request->filled('login_hint')) {
            $params['login_hint'] = (string) $request->input('login_hint');
        }

        $query = http_build_query($params);

        return redirect("{$identityUrl}/oauth/authorize?{$query}");
    }

    /**
     * Workforce email entry point. Xoftware X Central is the authoritative workforce
     * identity provider, so no password is accepted or verified locally. The email is only
     * forwarded as an OIDC login_hint; Central performs password, MFA, suspension and
     * revocation checks, and the callback enforces tenant membership.
     */
    public function directLogin(Request $request): RedirectResponse
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
        ]);

        return redirect()->route('web.auth.xoftware.redirect', ['login_hint' => $data['email']]);
    }

    /**
     * Handle Authorization Callback, exchange code with PKCE, validate tokens, and establish authenticated session.
     */
    public function callback(Request $request): RedirectResponse
    {
        // Check for error returned by identity provider
        if ($request->filled('error')) {
            $error = (string) $request->query('error');
            $description = (string) $request->query('error_description', 'Authentication was declined or canceled.');
            Log::warning("Xoftware OAuth error callback: {$error} - {$description}");

            return redirect()->route('login')->with('error', $error)->with('error_description', $description);
        }

        $storedAuth = $request->session()->get('xoftware_oauth');
        $state = (string) $request->query('state');
        if (empty($state) || empty($storedAuth['state']) || ! hash_equals($storedAuth['state'], $state)) {
            return redirect()->route('login')->with('error', 'INVALID_OAUTH_STATE')
                ->with('error_description', 'Security verification failed: OAuth state mismatch or expired session.');
        }

        $code = (string) $request->query('code');
        if (empty($code)) {
            return redirect()->route('login')->with('error', 'MISSING_AUTHORIZATION_CODE')
                ->with('error_description', 'No authorization code was returned by the identity provider.');
        }

        $codeVerifier = $storedAuth['code_verifier'] ?? '';
        $expectedNonce = $storedAuth['nonce'] ?? '';
        $request->session()->forget('xoftware_oauth');

        // Backchannel Token Exchange (POST /oauth/token per RFC 7636 Public PKCE)
        $tokenEndpoint = config('services.xoftware_x.token_url');
        $clientId = config('services.xoftware_x.client_id');
        $redirectUri = config('services.xoftware_x.redirect_uri');

        if (empty($tokenEndpoint) || empty($clientId)) {
            return redirect()->route('login')->with('error', 'MISCONFIGURED_INTEGRATION')
                ->with('error_description', 'Token endpoint or client configuration is missing.');
        }

        $formParams = [
            'grant_type' => 'authorization_code',
            'code' => $code,
            'client_id' => $clientId,
            'redirect_uri' => $redirectUri,
            'code_verifier' => $codeVerifier,
        ];

        try {
            $response = Http::asForm()->post($tokenEndpoint, $formParams);
            if (! $response->successful()) {
                Log::error("Xoftware OAuth token exchange failed: HTTP {$response->status()} - {$response->body()}");

                return redirect()->route('login')->with('error', 'TOKEN_EXCHANGE_FAILED')
                    ->with('error_description', 'Could not exchange authorization code for identity tokens.');
            }
        } catch (\Throwable $e) {
            Log::warning("Identity provider backchannel unreachable: {$e->getMessage()}");

            return redirect()->route('login')->with('error', 'IDP_UNREACHABLE')
                ->with('error_description', 'Central identity provider backchannel is unreachable.');
        }

        $idToken = $response->json('id_token');
        if (empty($idToken)) {
            return redirect()->route('login')->with('error', 'MISSING_ID_TOKEN')
                ->with('error_description', 'Token response did not include required ID token.');
        }

        // Validate JWS/JWT
        try {
            $claims = $this->jwtValidator->validate($idToken, $clientId);
        } catch (\Throwable $e) {
            Log::warning("External JWT validation failed: {$e->getMessage()}");

            return redirect()->route('login')->with('error', 'INVALID_TOKEN')
                ->with('error_description', 'Cryptographic verification of identity token failed: '.$e->getMessage());
        }

        // Validate cryptographic nonce
        if (! empty($expectedNonce) && ! empty($claims['nonce']) && ! hash_equals($expectedNonce, (string) $claims['nonce'])) {
            return redirect()->route('login')->with('error', 'NONCE_MISMATCH')
                ->with('error_description', 'Cryptographic nonce mismatch in identity token.');
        }

        // Resolve or provision local User
        try {
            $result = $this->identityService->handleXoftwareLogin($claims);
        } catch (AccountLinkingRequiredException $e) {
            return redirect()->route('login')->with('error', 'ACCOUNT_LINKING_REQUIRED')
                ->with('error_description', $e->getMessage());
        } catch (\Throwable $e) {
            Log::warning("Identity resolution failed: {$e->getMessage()}");

            return redirect()->route('login')->with('error', 'IDENTITY_RESOLUTION_FAILED')
                ->with('error_description', $e->getMessage());
        }

        $user = $result['user'];

        // Platform Operator Access Evaluation (CR-2026-11-10-03 & Zero-PHI Boundary)
        // Resolves authoritative platform authorization from Central claims.
        // Super Admins & Platform Admins with approved capability receive scoped operator sessions.
        $platformAuthResult = $this->platformAuthService->validatePlatformClaims($claims);
        if ($platformAuthResult->isAuthorized()) {
            Auth::guard('web')->login($user);
            $request->session()->regenerate();

            $this->platformAuthService->establishOperatorSession(
                request: $request,
                user: $user,
                authResult: $platformAuthResult,
                sub: (string) $claims['sub']
            );

            return redirect()->route('app.platform.integrations.xoftware');
        }

        // Explicit platform operator claim denial handling
        if (isset($claims['platform_authorization']) && is_array($claims['platform_authorization'])) {
            Log::warning("Platform operator authorization rejected for user {$user->id}: {$platformAuthResult->getDenialReason()}");

            // If user has zero clinical memberships, fail-closed immediately with specific denial reason
            if ($user->tenantMemberships()->where('status', 'active')->count() === 0) {
                return redirect()->route('login')->with('error', $platformAuthResult->getDenialCode() ?? 'PLATFORM_AUTHORIZATION_DENIED')
                    ->with('error_description', $platformAuthResult->getDenialReason() ?? 'Administrative authorization for DENTRA platform operations was denied.');
            }
        }

        // Phase 3: Tenant and Role Resolution (Strict Fail-Closed)
        $resolution = $this->resolveTenantAndRole($user, $claims);
        if (! $resolution['authorized']) {
            Log::warning("SSO user {$user->id} denied access: {$resolution['reason']}");

            return redirect()->route('login')->with('error', 'UNAUTHORIZED_TENANT')
                ->with('error_description', $resolution['message']);
        }

        $tenant = $resolution['tenant'];
        $branch = $resolution['branch'];
        $role = $resolution['role'];

        // Sync local user role (mapped to users.role enum: admin, doctor, staff, patient, system)
        $mappedUserRole = match ($role) {
            'org_owner', 'admin', 'branch_admin' => 'admin',
            'doctor' => 'doctor',
            'system' => 'system',
            'patient' => 'patient',
            default => 'staff',
        };

        if ($user->role !== $mappedUserRole) {
            $user->role = $mappedUserRole;
            $user->save();
        }

        // Establish secure web session with regeneration
        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        $request->session()->put('active_tenant_id', $tenant->id);
        if ($branch) {
            $request->session()->put('active_branch_id', $branch->id);
        }

        // Redirect to role-appropriate workspace (Strict Fail-Closed)
        return match ($role) {
            'doctor' => redirect()->route('app.dcc.index'),
            'staff' => redirect()->route('app.staff.dashboard'),
            'admin', 'org_owner', 'branch_admin' => redirect()->route('app.foundation'),
            default => redirect()->route('login')->with('error', 'UNAUTHORIZED_ROLE')
                ->with('error_description', 'Your assigned role is not authorized to access DENTRA applications.'),
        };
    }

    /**
     * Terminate authenticated session cleanly.
     * Strictly requires POST to prevent accidental GET prefetch logout.
     */
    public function logout(Request $request): RedirectResponse
    {
        if (! $request->isMethod('post')) {
            return redirect()->route('home');
        }

        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return redirect()->route('login')->with('notice', 'logged_out');
    }

    /**
     * Resolve user's authorized Tenant, Branch, and Role from local memberships and OIDC claims.
     * Enforces Phase 3 strict fail-closed: Never automatically grants Staff access as a fallback.
     *
     * @param  array<string, mixed>  $claims
     * @return array{authorized: bool, tenant: ?Tenant, branch: ?Branch, role: ?string, reason?: string, message?: string}
     */
    public function resolveTenantAndRole(User $user, array $claims): array
    {
        $resolvedAuth = null;
        $lastDenialCode = 'NO_AUTHORIZED_TENANT';
        $lastDenialMessage = 'Your Xoftware X account does not hold an active membership in an authorized clinic organization. Please contact your clinic administrator.';

        // 1. Reconcile OIDC claims organizations projection (RFC 7636 / OIDC Core) across active and historical orgs
        $organizations = $claims['organizations'] ?? [];
        if (! is_array($organizations)) {
            $organizations = [];
        }

        // Support historical continuity claims (OD-SUB-2 / Central 2.1 contract)
        $historicalOrgs = $claims['historical_organizations'] ?? [];
        if (is_array($historicalOrgs)) {
            $organizations = array_merge($organizations, $historicalOrgs);
        }

        foreach ($organizations as $org) {
            $orgStatus = (string) ($org['status'] ?? ($org['subscription_status'] ?? 'active'));
            $hasContinuity = ! empty($org['historical_read_continuity']);
            if ($orgStatus !== 'active' && $orgStatus !== 'expired' && ! $hasContinuity) {
                continue;
            }

            $orgUuid = (string) ($org['uuid'] ?? $org['id'] ?? '');
            // Section 2 Invariant: Central's emitted clinical_role must never independently confer local clinical privileges.
            // Only the authoritative organization role ('role') may be evaluated here.
            $orgRole = (string) ($org['role'] ?? '');

            // Section 2 Invariant: Match local tenant strictly by verified immutable Central organization identifier (xoftware_org_id).
            // Never authorize or bind a tenant using only a matching name or a client-provided slug.
            if (empty($orgUuid)) {
                continue;
            }

            $tenant = Tenant::where('xoftware_org_id', $orgUuid)->where('status', '!=', 'closed')->first();

            // P0 Automatic Clinic Onboarding & First Owner Bootstrap:
            // If tenant does not exist in DENTRA, but the authenticated user is an authoritative Organization Owner in Central,
            // verify Central commercial entitlement and automatically provision the initial clinic tenant and owner membership.
            if (! $tenant && in_array($orgRole, ['owner', 'org_owner'], true)) {
                try {
                    $entitlementClient = app(\App\Domains\Subscription\Services\CentralEntitlementClient::class);
                    $assertion = $entitlementClient->assertEntitlements($orgUuid);

                    if ($assertion['authorized'] && in_array($assertion['commercial_status'], ['active', 'trial', 'past_due'], true)) {
                        $provisioningService = app(\App\Domains\Tenant\Services\TenantProvisioningService::class);
                        $orgName = (string) ($org['name'] ?? 'Clinic Organization');
                        $provisionResult = $provisioningService->provisionFromCentralAssertion(
                            organizationUuid: $orgUuid,
                            organizationName: $orgName,
                            ownerUser: $user,
                            assertionData: $assertion
                        );

                        $tenant = $provisionResult['tenant'];
                        $tenantRole = 'org_owner';

                        if ($resolvedAuth === null) {
                            $resolvedAuth = [
                                'authorized' => true,
                                'tenant' => $tenant,
                                'branch' => null,
                                'role' => $tenantRole,
                                'is_new_owner' => $provisionResult['is_new'] ?? false,
                            ];
                        }
                        break;
                    } elseif (! $assertion['authorized']) {
                        $lastDenialCode = 'ERR_NO_CLINIC_ENTITLEMENT';
                        $lastDenialMessage = 'Your Xoftware X organization (' . ($org['name'] ?? 'Zen') . ') does not currently hold an active Clinic X subscription or commercial contract. Please activate your subscription on Xoftware X.';
                    }
                } catch (\Throwable $e) {
                    Log::warning("JIT tenant bootstrap failed for org {$orgUuid}: {$e->getMessage()}");
                }
            }

            if ($tenant) {
                // Respect local revocation or suspension: never silently re-activate a locally suspended/revoked membership via OIDC login
                $existingMembership = TenantMembership::where('tenant_id', $tenant->id)
                    ->where('user_id', $user->id)
                    ->first();

                if ($existingMembership && in_array($existingMembership->status, ['suspended', 'inactive'], true)) {
                    continue;
                }

                // Check if there is a pending local WorkforceInvitation for this user in this tenant
                $claimEmail = (string) ($claims['email'] ?? $user->getEmailAddress() ?? '');
                $pendingInvite = null;
                if ($claimEmail !== '') {
                    $emailHmac = WorkforceInvitation::computeEmailHmac($claimEmail);
                    $pendingInvite = WorkforceInvitation::where('tenant_id', $tenant->id)
                        ->where('email_lookup_hmac', $emailHmac)
                        ->where('status', 'pending')
                        ->orderByDesc('id')
                        ->first();
                }

                // Map central role to local role (invitation role or existing local role takes precedence for non-owners)
                $tenantRole = match ($orgRole) {
                    'owner', 'org_owner' => 'org_owner',
                    'admin', 'tenant_admin' => 'admin',
                    'clinic_dentist', 'dentist', 'doctor' => 'doctor',
                    'staff', 'receptionist', 'member' => 'staff',
                    default => null,
                };

                if ($pendingInvite && $pendingInvite->isPendingValid()) {
                    $tenantRole = $pendingInvite->role;
                } elseif ($existingMembership && $existingMembership->status === 'active' && ! empty($existingMembership->role)) {
                    $tenantRole = $existingMembership->role;
                }

                if ($tenantRole === null) {
                    continue; // Unknown role; fail-closed for this org
                }

                // Provision local tenant membership
                $membership = TenantMembership::updateOrCreate(
                    ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                    [
                        'role' => $tenantRole,
                        'staff_category' => $pendingInvite?->staff_category ?? ($existingMembership?->staff_category ?? $tenantRole),
                        'primary_branch_id' => $pendingInvite?->primary_branch_id ?? $existingMembership?->primary_branch_id,
                        'capability_overrides' => $pendingInvite?->capability_overrides ?? $existingMembership?->capability_overrides,
                        'status' => 'active',
                        'joined_at' => $existingMembership?->joined_at ?? now(),
                    ]
                );

                // Resolve and assign permitted branches
                $branch = null;
                $branchRole = in_array($tenantRole, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $tenantRole;

                if ($pendingInvite && $pendingInvite->isPendingValid() && ! empty($pendingInvite->branch_ids)) {
                    $validBranches = Branch::withoutGlobalScopes()
                        ->where('tenant_id', $tenant->id)
                        ->whereIn('id', $pendingInvite->branch_ids)
                        ->where('status', 'active')
                        ->get();

                    foreach ($validBranches as $b) {
                        BranchMembership::updateOrCreate(
                            ['tenant_id' => $tenant->id, 'branch_id' => $b->id, 'user_id' => $user->id],
                            ['role' => $branchRole, 'status' => 'active']
                        );
                    }
                    $branch = $validBranches->firstWhere('id', $pendingInvite->primary_branch_id) ?? $validBranches->first();
                } else {
                    $existingBranchMembership = $user->branchMemberships()
                        ->where('tenant_id', $tenant->id)
                        ->where('status', 'active')
                        ->first();
                    if ($existingBranchMembership) {
                        $branch = Branch::withoutGlobalScopes()
                            ->where('tenant_id', $tenant->id)
                            ->where('id', $existingBranchMembership->branch_id)
                            ->where('status', 'active')
                            ->first();
                    }
                    if (! $branch) {
                        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('status', 'active')->first();
                        if ($branch) {
                            BranchMembership::updateOrCreate(
                                ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $user->id],
                                ['role' => $branchRole, 'status' => 'active']
                            );
                        }
                    }
                }

                // If doctor: ensure DentistProfile exists in UNVERIFIED state (never auto-verify or invent PRC licenses)
                if ($tenantRole === 'doctor') {
                    $profile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $user->id)->first();
                    if (! $profile) {
                        DentistProfile::create([
                            'tenant_id' => $tenant->id,
                            'user_id' => $user->id,
                            'license_number' => $pendingInvite?->license_number,
                            'specialization' => $pendingInvite?->specialization ?? 'General Clinical Dentistry',
                            'primary_branch_id' => $branch?->id,
                            'queue_status' => 'available',
                            'can_prescribe' => false,
                            'can_supervise' => false,
                        ]);
                    }
                }

                if ($pendingInvite && $pendingInvite->isPendingValid()) {
                    $pendingInvite->update([
                        'status' => 'accepted',
                        'accepted_at' => now(),
                        'accepted_by_user_id' => $user->id,
                    ]);
                }

                if ($resolvedAuth === null) {
                    $resolvedAuth = [
                        'authorized' => true,
                        'tenant' => $tenant,
                        'branch' => $branch,
                        'role' => $tenantRole,
                    ];
                }
            }
        }

        if ($resolvedAuth !== null) {
            return $resolvedAuth;
        }

        // 2. Fall back to existing active local TenantMembership
        $membership = $user->tenantMemberships()->where('status', 'active')->first();
        if ($membership) {
            $tenant = Tenant::where('id', $membership->tenant_id)->where('status', '!=', 'closed')->first();
            if ($tenant) {
                $branchMembership = $user->branchMemberships()
                    ->where('tenant_id', $tenant->id)
                    ->where('status', 'active')
                    ->first();
                $branch = $branchMembership
                    ? Branch::withoutGlobalScopes()->where('id', $branchMembership->branch_id)->where('tenant_id', $tenant->id)->first()
                    : Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('status', 'active')->first();

                return [
                    'authorized' => true,
                    'tenant' => $tenant,
                    'branch' => $branch,
                    'branch_id' => $branch?->id,
                    'role' => $membership->role,
                ];
            }
        }

        // Strict Phase 3 Fail-Closed: Never automatically grant Staff access as a fallback
        return [
            'authorized' => false,
            'tenant' => null,
            'branch' => null,
            'role' => null,
            'reason' => $lastDenialCode,
            'message' => $lastDenialMessage,
        ];
    }

    /**
     * Server-to-server exchange of one-time authorization code for Sanctum session (JSON API).
     * Preserved for backward compatibility with programmatic callers.
     */
    public function exchangeCode(Request $request): JsonResponse
    {
        // 1. Feature flag guard
        if (! config('services.xoftware_x.enabled', false)) {
            return response()->json([
                'error' => 'XOFTWARE_INTEGRATION_DISABLED',
                'message' => 'Xoftware X integration is currently disabled.',
            ], 503);
        }

        $code = (string) $request->input('code');
        $state = (string) $request->input('state');

        if (empty($code)) {
            return response()->json(['error' => 'Missing authorization code.'], 400);
        }

        // 2. Fail-closed credentials verification
        $tokenEndpoint = config('services.xoftware_x.token_url');
        $clientId = config('services.xoftware_x.client_id');
        $clientSecret = config('services.xoftware_x.client_secret');

        if (empty($tokenEndpoint) || empty($clientId) || empty($clientSecret)) {
            Log::error('Xoftware OAuth token exchange failed: missing required client credentials or token URL.');

            return response()->json([
                'error' => 'MISCONFIGURED_INTEGRATION',
                'message' => 'Identity integration is not properly configured.',
            ], 500);
        }

        // 3. Server-to-server exchange: call Xoftware X token endpoint
        try {
            $response = Http::post($tokenEndpoint, [
                'grant_type' => 'authorization_code',
                'code' => $code,
                'client_id' => $clientId,
                'client_secret' => $clientSecret,
            ]);

            if ($response->successful()) {
                $idToken = $response->json('id_token');
            } else {
                return response()->json(['error' => 'Token exchange failed.'], 401);
            }
        } catch (\Throwable $e) {
            Log::warning("Identity provider backchannel unreachable: {$e->getMessage()}");

            return response()->json(['error' => 'Identity provider unreachable.'], 502);
        }

        if (empty($idToken)) {
            return response()->json(['error' => 'Invalid authorization code.'], 401);
        }

        // 4. Validate JWS/JWT
        try {
            $claims = $this->jwtValidator->validate($idToken);
        } catch (\Throwable $e) {
            Log::warning("External JWT validation failed: {$e->getMessage()}");

            return response()->json(['error' => $e->getMessage()], 401);
        }

        // 5. Resolve or provision user
        try {
            $result = $this->identityService->handleXoftwareLogin($claims);
        } catch (AccountLinkingRequiredException $e) {
            return response()->json([
                'error' => 'ACCOUNT_LINKING_REQUIRED',
                'message' => $e->getMessage(),
            ], 409);
        } catch (\Throwable $e) {
            Log::warning("Identity resolution failed: {$e->getMessage()}");

            return response()->json(['error' => $e->getMessage()], 400);
        }

        $user = $result['user'];

        // 6. Issue Sanctum token and discard JWT
        $sanctumToken = $user->createToken('clinic_session')->plainTextToken;

        return response()->json([
            'token' => $sanctumToken,
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
            ],
            'is_new' => $result['is_new'],
        ], 200);
    }
}
