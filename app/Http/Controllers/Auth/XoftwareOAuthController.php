<?php

namespace App\Http\Controllers\Auth;

use App\Domains\Identity\Services\ExternalIdentityService;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Exceptions\AccountLinkingRequiredException;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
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
        private readonly ExternalIdentityService $identityService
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
     * Direct workforce email & password authentication.
     */
    public function directLogin(Request $request): RedirectResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'string', 'email'],
            'password' => ['required', 'string'],
        ]);

        $user = User::findByEmail($credentials['email']);
        if (! $user || ! Hash::check($credentials['password'], (string) $user->password)) {
            return back()->with('error', 'INVALID_CREDENTIALS')
                ->with('error_description', 'Invalid workforce email or password. If your clinic uses Central SSO, please sign in with Xoftware X or Google.');
        }

        if ($user->status !== 'active') {
            return back()->with('error', 'ACCOUNT_INACTIVE')
                ->with('error_description', 'Your workforce account is currently inactive. Please contact your clinic administrator.');
        }

        $resolution = $this->resolveTenantAndRole($user, []);
        if (! $resolution['authorized']) {
            return back()->with('error', 'UNAUTHORIZED_TENANT')
                ->with('error_description', $resolution['message'] ?? 'No active clinic membership found for this user account.');
        }

        $tenant = $resolution['tenant'];
        $branch = $resolution['branch'];
        $role = $resolution['role'];

        if ($role && $user->role !== $role) {
            $user->role = $role;
            $user->save();
        }

        Auth::guard('web')->login($user);
        $request->session()->regenerate();
        $request->session()->put('active_tenant_id', $tenant->id);
        if ($branch) {
            $request->session()->put('active_branch_id', $branch->id);
        }

        return match ($role) {
            'doctor' => redirect()->route('app.dcc.index'),
            'staff' => redirect()->route('app.staff.dashboard'),
            'admin', 'org_owner', 'branch_admin' => redirect()->route('app.foundation'),
            default => redirect()->route('login')->with('error', 'UNAUTHORIZED_ROLE')
                ->with('error_description', 'Your assigned role is not authorized to access DENTRA applications.'),
        };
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

        // Sync local user role
        if ($role && $user->role !== $role) {
            $user->role = $role;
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
     */
    public function logout(Request $request): RedirectResponse
    {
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
        // 1. Check existing active local TenantMembership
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
                    'role' => $membership->role,
                ];
            }
        }

        // 2. Resolve via OIDC claims organizations projection (RFC 7636 / OIDC Core)
        $organizations = $claims['organizations'] ?? [];
        if (! is_array($organizations)) {
            $organizations = [];
        }

        foreach ($organizations as $org) {
            $orgStatus = (string) ($org['status'] ?? 'active');
            if ($orgStatus !== 'active') {
                continue;
            }

            $orgUuid = (string) ($org['uuid'] ?? $org['id'] ?? '');
            $orgSlug = (string) ($org['slug'] ?? '');
            $orgRole = (string) ($org['role'] ?? $org['clinical_role'] ?? '');

            // Match local tenant by xoftware_org_id, slug, or name
            $tenant = null;
            if (! empty($orgUuid)) {
                $tenant = Tenant::where('xoftware_org_id', $orgUuid)->where('status', '!=', 'closed')->first();
            }
            if (! $tenant && ! empty($orgSlug)) {
                $tenant = Tenant::where('slug', $orgSlug)->where('status', '!=', 'closed')->first();
            }
            if (! $tenant && ! empty($org['name'])) {
                $tenant = Tenant::where('name', $org['name'])->where('status', '!=', 'closed')->first();
            }

            if ($tenant) {
                // If tenant was unmapped, bind xoftware_org_id
                if (empty($tenant->xoftware_org_id) && ! empty($orgUuid)) {
                    $tenant->xoftware_org_id = $orgUuid;
                    $tenant->save();
                }

                // Map central role to local role
                $tenantRole = match ($orgRole) {
                    'owner', 'org_owner' => 'org_owner',
                    'admin', 'tenant_admin' => 'admin',
                    'clinic_dentist', 'dentist', 'doctor' => 'doctor',
                    'staff', 'receptionist', 'member' => 'staff',
                    default => null,
                };

                if ($tenantRole === null) {
                    continue; // Unknown role; fail-closed for this org
                }

                // Provision local tenant membership
                $membership = TenantMembership::updateOrCreate(
                    ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                    ['role' => $tenantRole, 'status' => 'active', 'joined_at' => now()]
                );

                // Resolve and assign branch
                $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('status', 'active')->first();
                if ($branch) {
                    $branchRole = in_array($tenantRole, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $tenantRole;
                    BranchMembership::updateOrCreate(
                        ['tenant_id' => $tenant->id, 'branch_id' => $branch->id, 'user_id' => $user->id],
                        ['role' => $branchRole, 'status' => 'active']
                    );
                }

                // If doctor: ensure DentistProfile exists and is verified
                if ($tenantRole === 'doctor') {
                    $profile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $user->id)->first();
                    if (! $profile) {
                        $profile = DentistProfile::create([
                            'tenant_id' => $tenant->id,
                            'user_id' => $user->id,
                            'license_number' => 'PRC-SSO-'.str_pad((string) $user->id, 5, '0', STR_PAD_LEFT),
                            'specialization' => 'General Clinical Dentistry',
                            'queue_status' => 'available',
                            'can_prescribe' => true,
                            'can_supervise' => true,
                        ]);

                        $adminVerifier = User::where('id', '!=', $user->id)
                            ->whereHas('tenantMemberships', fn ($q) => $q->where('tenant_id', $tenant->id)->whereIn('role', ['admin', 'org_owner'])->where('status', 'active'))
                            ->first();

                        if ($adminVerifier) {
                            $profile->verify($adminVerifier);
                        }
                    }
                }

                return [
                    'authorized' => true,
                    'tenant' => $tenant,
                    'branch' => $branch,
                    'role' => $tenantRole,
                ];
            }
        }

        // Strict Phase 3 Fail-Closed: Never automatically grant Staff access as a fallback
        return [
            'authorized' => false,
            'tenant' => null,
            'branch' => null,
            'role' => null,
            'reason' => 'NO_AUTHORIZED_TENANT',
            'message' => 'Your Xoftware X account does not hold an active membership in an authorized clinic organization. Please contact your clinic administrator.',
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
