<?php

namespace App\Http\Controllers\Auth;

use App\Domains\Identity\Services\ExternalIdentityService;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Platform\Services\PlatformAuthorizationService;
use App\Domains\Realtime\Services\RedisPubSubPublisher;
use App\Domains\Subscription\Enums\SubscriptionState;
use App\Domains\Subscription\Providers\DatabaseEntitlementResolver;
use App\Domains\Subscription\Services\CentralEntitlementClient;
use App\Domains\Tenant\Services\TenantProvisioningService;
use App\Exceptions\AccountLinkingRequiredException;
use App\Http\Controllers\Controller;
use App\Http\Controllers\Web\FrontendFoundationController;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\CustomRole;
use App\Models\DentistProfile;
use App\Models\PushSubscription;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\TenantSubscription;
use App\Models\User;
use App\Models\WorkforceInvitation;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;

class XoftwareOAuthController extends Controller
{
    public function __construct(
        private readonly XoftwareJwtValidator $jwtValidator,
        private readonly ExternalIdentityService $identityService,
        private readonly PlatformAuthorizationService $platformAuthService,
        private readonly SecurityAuditService $securityAudit
    ) {}

    /**
     * Initiate OIDC Authorization Code Flow with PKCE S256.
     * Generates state, nonce, and PKCE verifier, storing them strictly in server session.
     */
    public function redirect(Request $request): RedirectResponse|Response
    {
        if (! config('services.xoftware_x.enabled', false)) {
            return redirect()->route('login')->with('error', 'XOFTWARE_INTEGRATION_DISABLED')
                ->with('error_description', 'Xoftware X central authentication is currently disabled.');
        }

        $identityUrl = rtrim((string) (config('services.xoftware_x.identity_url') ?: config('services.xoftware_x.issuer', '')), '/');
        $clientId = (string) config('services.xoftware_x.client_id');
        $redirectUri = (string) (config('services.xoftware_x.redirect_uri') ?: route('web.auth.xoftware.callback.get'));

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

        // Capture intended destination for post-authentication redirect
        $intendedRaw = $request->query('redirect_to') ?: $request->session()->get('url.intended');
        $intendedUrl = null;
        if (is_string($intendedRaw) && ! empty($intendedRaw)) {
            $parsedPath = parse_url($intendedRaw, PHP_URL_PATH) ?: $intendedRaw;
            if (str_starts_with($parsedPath, '/app/') && ! str_starts_with($parsedPath, '//')) {
                $query = parse_url($intendedRaw, PHP_URL_QUERY);
                $intendedUrl = $parsedPath.($query ? '?'.$query : '');
            }
        }

        $sessionData = [
            'state' => $state,
            'nonce' => $nonce,
            'code_verifier' => $codeVerifier,
            'remember' => $request->boolean('remember'),
        ];
        if ($intendedUrl) {
            $sessionData['intended_url'] = $intendedUrl;
        }

        // Store multi-tab / rapid-launch states indexed by state hash to prevent concurrent launch clobbering
        $states = $request->session()->get('xoftware_oauth_states', []);
        if (! is_array($states)) {
            $states = [];
        }
        if (count($states) >= 10) {
            $states = array_slice($states, -8, 8, true);
        }
        $states[$state] = $sessionData;

        $request->session()->put('xoftware_oauth_states', $states);
        $request->session()->put('xoftware_oauth', $sessionData);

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
        $authorizeUrl = "{$identityUrl}/oauth/authorize?{$query}";

        if ($request->header('X-Inertia')) {
            return Inertia::location($authorizeUrl);
        }

        return redirect($authorizeUrl);
    }

    /**
     * Hybrid authentication entry point (Option A):
     * - Email-only submissions delegate to Xoftware X Central OIDC (`login_hint`) with zero local session creation.
     * - Password submissions are strictly restricted to active, local-credential workforce accounts in invitable
     *   clinic roles (`admin`, `branch_admin`, `doctor`, `staff`) without Central `external_identities` links.
     *   Central-linked SSO accounts, clinic `org_owner` accounts, `platform_operator` accounts, and `patient`
     *   accounts can never authenticate via local password on this endpoint.
     */
    public function directLogin(Request $request): RedirectResponse|Response
    {
        $data = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['nullable', 'string'],
            'tenant_id' => ['nullable', 'integer'],
            'remember' => ['nullable', 'boolean'],
        ]);

        $remember = $request->boolean('remember');

        if (! empty($data['password'])) {
            $emailNormalized = WorkforceInvitation::normalizeEmail($data['email']);
            $emailHmac = WorkforceInvitation::computeEmailHmac($emailNormalized);
            $emailMasked = TransactionalEmailService::maskEmail($emailNormalized);

            $user = User::withoutGlobalScopes()->where('email_lookup_hmac', $emailHmac)->first();

            if (! $user) {
                Hash::check($data['password'], '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi');
                $this->securityAudit->logSecurityEvent('guest', null, 'auth.local_login.failed', null, 'auth', null, [
                    'reason' => 'unknown_account',
                    'email_masked' => $emailMasked,
                    'ip' => $request->ip(),
                ]);

                return back()->withErrors(['email' => 'Invalid email or password.']);
            }

            if ($user->hasCentralManagedIdentity()) {
                $this->securityAudit->logSecurityEvent('user', (int) $user->id, 'auth.local_login.central_sso_required', null, 'user', (int) $user->id, [
                    'role' => $user->role,
                    'is_platform_operator' => (bool) $user->is_platform_operator,
                    'ip' => $request->ip(),
                ]);

                return back()->withErrors(['email' => 'Invalid email or password.']);
            }

            if (empty($user->password) || ! Hash::check($data['password'], (string) $user->password)) {
                $this->securityAudit->logSecurityEvent('user', (int) $user->id, 'auth.local_login.failed', null, 'user', (int) $user->id, [
                    'reason' => 'invalid_credentials',
                    'ip' => $request->ip(),
                ]);

                return back()->withErrors(['email' => 'Invalid email or password.']);
            }

            if (($user->status ?? 'active') !== 'active') {
                $this->securityAudit->logSecurityEvent('user', (int) $user->id, 'auth.local_login.inactive_user', null, 'user', (int) $user->id, [
                    'status' => $user->status,
                    'ip' => $request->ip(),
                ]);

                return back()->withErrors(['email' => 'Invalid email or password.']);
            }

            $membershipsQuery = $user->tenantMemberships()
                ->with('tenant')
                ->where('status', 'active')
                ->whereNull('revoked_at')
                ->whereIn('role', ['admin', 'branch_admin', 'doctor', 'staff'])
                ->whereHas('tenant', fn ($q) => $q->whereNotIn('status', ['closed']));

            if ($request->filled('tenant_id')) {
                $requestedTenantId = (int) $request->input('tenant_id');
                $membership = (clone $membershipsQuery)->where('tenant_id', $requestedTenantId)->first();
                if (! $membership || ! $membership->tenant) {
                    $this->securityAudit->logSecurityEvent('user', (int) $user->id, 'auth.local_login.cross_tenant_denied', $requestedTenantId > 0 ? $requestedTenantId : null, 'user', (int) $user->id, [
                        'requested_tenant_id' => $requestedTenantId,
                        'ip' => $request->ip(),
                    ]);

                    return back()->withErrors(['email' => 'Invalid email or password.']);
                }
            } else {
                $sessionTenantId = $request->session()->get('active_tenant_id');
                $membership = ($sessionTenantId ? (clone $membershipsQuery)->where('tenant_id', (int) $sessionTenantId)->first() : null)
                    ?? $membershipsQuery->orderBy('id')->first();
                if (! $membership || ! $membership->tenant) {
                    $this->securityAudit->logSecurityEvent('user', (int) $user->id, 'auth.local_login.no_active_membership', null, 'user', (int) $user->id, [
                        'ip' => $request->ip(),
                    ]);

                    return back()->withErrors(['email' => 'Invalid email or password.']);
                }
            }

            if (Hash::needsRehash((string) $user->password)) {
                $user->forceFill(['password' => Hash::make($data['password'])])->saveQuietly();
            }

            $activeBranchId = null;
            if ($membership->primary_branch_id) {
                $validPrimary = Branch::withoutGlobalScopes()
                    ->where('tenant_id', $membership->tenant_id)
                    ->where('id', $membership->primary_branch_id)
                    ->where('status', 'active')
                    ->value('id');
                if ($validPrimary) {
                    $activeBranchId = (int) $validPrimary;
                }
            }
            if ($activeBranchId === null) {
                $validBranch = BranchMembership::where('tenant_id', $membership->tenant_id)
                    ->where('user_id', $user->id)
                    ->where('status', 'active')
                    ->whereHas('branch', fn ($q) => $q->withoutGlobalScopes()->where('tenant_id', $membership->tenant_id)->where('status', 'active'))
                    ->value('branch_id');
                if ($validBranch) {
                    $activeBranchId = (int) $validBranch;
                }
            }

            Auth::guard('web')->login($user, $remember);
            $request->session()->regenerate();
            $request->session()->put('active_tenant_id', (int) $membership->tenant_id);
            if ($activeBranchId !== null) {
                $request->session()->put('active_branch_id', $activeBranchId);
            } else {
                $request->session()->forget('active_branch_id');
            }

            $intendedUrl = $request->session()->pull('url.intended');

            $this->securityAudit->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: 'auth.local_login.succeeded',
                tenantId: (int) $membership->tenant_id,
                resourceType: 'user',
                resourceId: (int) $user->id,
                context: [
                    'role' => $membership->role,
                    'branch_id' => $activeBranchId,
                    'remember' => $remember,
                    'ip' => $request->ip(),
                ]
            );

            return $this->redirectToAuthorizedWorkspace($request, (string) $membership->role, is_string($intendedUrl) ? $intendedUrl : null);
        }

        $ssoTarget = route('web.auth.xoftware.redirect', array_filter([
            'login_hint' => $data['email'],
            'redirect_to' => $request->query('redirect_to') ?: $request->session()->get('url.intended'),
            'remember' => $remember ? '1' : null,
        ]));

        if ($request->header('X-Inertia')) {
            return Inertia::location($ssoTarget);
        }

        return redirect($ssoTarget);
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

        $state = (string) $request->query('state');
        $storedAuth = $this->resolveStoredOAuthState($request, $state);

        if (! $storedAuth) {
            $states = $request->session()->get('xoftware_oauth_states', []);
            Log::warning('Xoftware OAuth state verification failed', [
                'has_stored_auth' => is_array($storedAuth),
                'state_query' => $state,
                'state_stored' => null,
                'active_states_count' => is_array($states) ? count($states) : 0,
            ]);
            $request->session()->forget('xoftware_oauth');

            return redirect()->route('login')->with('error', 'INVALID_OAUTH_STATE')
                ->with('error_description', 'Security verification failed: OAuth state, PKCE verifier, or nonce mismatch.');
        }

        $code = (string) $request->query('code');
        if (empty($code)) {
            $request->session()->forget('xoftware_oauth');

            return redirect()->route('login')->with('error', 'MISSING_AUTHORIZATION_CODE')
                ->with('error_description', 'No authorization code was returned by the identity provider.');
        }

        $codeVerifier = (string) $storedAuth['code_verifier'];
        $expectedNonce = (string) $storedAuth['nonce'];
        $intendedUrl = $storedAuth['intended_url'] ?? $request->session()->get('url.intended');
        $remember = (bool) ($storedAuth['remember'] ?? false);

        // Cleanup used state atomically without clobbering sibling tab transactions
        $this->consumeStoredOAuthState($request, $state);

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

        // Validate cryptographic nonce (always fail closed)
        if (empty($claims['nonce']) || ! hash_equals($expectedNonce, (string) $claims['nonce'])) {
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
            Auth::guard('web')->login($user, $remember);
            $request->session()->regenerate();

            $this->platformAuthService->establishOperatorSession(
                request: $request,
                user: $user,
                authResult: $platformAuthResult,
                sub: (string) $claims['sub']
            );

            // If an intended DENTRA clinic destination was preserved (such as /app/admin/staff):
            if ($intendedUrl && is_string($intendedUrl) && str_starts_with($intendedUrl, '/app/') && ! str_starts_with($intendedUrl, '//')) {
                // If user has clinical memberships, activate active_tenant_id so they can seamlessly view clinic screens
                $activeMembership = $user->tenantMemberships()->where('status', 'active')->first();
                if ($activeMembership) {
                    $request->session()->put('active_tenant_id', (int) $activeMembership->tenant_id);
                    if ($activeMembership->primary_branch_id) {
                        $request->session()->put('active_branch_id', (int) $activeMembership->primary_branch_id);
                    }
                }

                return redirect($intendedUrl);
            }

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
            $denialReason = (string) ($resolution['reason'] ?? 'UNAUTHORIZED_TENANT');
            $topLevelError = in_array($denialReason, ['ERR_SUBSCRIPTION_PAYMENT_REQUIRED', 'ERR_NO_CLINIC_ENTITLEMENT'], true)
                ? $denialReason
                : 'UNAUTHORIZED_TENANT';
            Log::warning("SSO user {$user->id} denied access: {$denialReason}");

            return redirect()->route('login')->with('error', $topLevelError)
                ->with('error_description', $resolution['message'])
                ->with('denial_reason', $denialReason);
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
        Auth::guard('web')->login($user, $remember);
        $request->session()->regenerate();
        $request->session()->put('active_tenant_id', $tenant->id);
        if ($branch) {
            $request->session()->put('active_branch_id', $branch->id);
        }

        try {
            $this->securityAudit->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $user->id,
                action: 'oauth.callback.succeeded',
                tenantId: (int) $tenant->id,
                resourceType: 'user',
                resourceId: (int) $user->id,
                context: [
                    'role' => $role,
                    'branch_id' => $branch?->id,
                    'ip' => $request->ip(),
                    'subject_user_id' => (int) $user->id,
                ],
                subjectUserId: (int) $user->id
            );
        } catch (\Throwable) {
            // Non-blocking audit fallback
        }

        return $this->redirectToAuthorizedWorkspace($request, $role, is_string($intendedUrl) ? $intendedUrl : null);
    }

    /**
     * Resolve safe, role-authorized post-authentication destination inside /app.
     */
    private function redirectToAuthorizedWorkspace(Request $request, string $role, ?string $intendedUrl = null): RedirectResponse
    {
        if ($intendedUrl && is_string($intendedUrl)) {
            $parsedPath = parse_url($intendedUrl, PHP_URL_PATH) ?: '';
            $isAppPath = ($parsedPath === '/app' || str_starts_with($parsedPath, '/app/'))
                && ! str_starts_with($parsedPath, '//');
            $isNonAdminPath = ! str_starts_with($parsedPath, '/app/admin/') && ! str_starts_with($parsedPath, '/app/foundation') && $parsedPath !== '/app/admin';
            $isAuthorizedForIntended = $isAppPath && ! str_starts_with($parsedPath, '/app/platform') && match ($role) {
                'org_owner', 'admin', 'branch_admin' => true,
                'doctor' => $isNonAdminPath,
                'staff' => $isNonAdminPath && ! str_starts_with($parsedPath, '/app/dcc'),
                default => false,
            };

            if ($isAuthorizedForIntended) {
                $query = parse_url($intendedUrl, PHP_URL_QUERY);

                return redirect($parsedPath.($query ? '?'.$query : ''));
            }
        }

        if (FrontendFoundationController::isMobileDevice($request)) {
            return redirect()->route('app.home');
        }

        // Redirect to role-appropriate workspace default (Strict Fail-Closed)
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

        $user = $request->user();
        $activeTenantId = $request->session()->get('active_tenant_id');
        if ($user) {
            try {
                $pushEndpoint = $request->input('push_endpoint');
                if (is_string($pushEndpoint) && trim($pushEndpoint) !== '') {
                    $trimmedEndpoint = trim($pushEndpoint);
                    PushSubscription::query()
                        ->where('user_id', (int) $user->id)
                        ->active()
                        ->get()
                        ->filter(fn ($sub) => hash_equals((string) $sub->endpoint, $trimmedEndpoint))
                        ->each(fn ($sub) => $sub->markRevoked('user_logged_out'));
                }
            } catch (\Throwable) {
                // Non-blocking push cleanup on session termination
            }

            try {
                $this->securityAudit->logSecurityEvent(
                    actorType: 'user',
                    actorId: (int) $user->id,
                    action: 'auth.logout.succeeded',
                    tenantId: is_numeric($activeTenantId) ? (int) $activeTenantId : null,
                    resourceType: 'user',
                    resourceId: (int) $user->id,
                    context: ['ip' => $request->ip()]
                );
            } catch (\Throwable) {
                // Non-blocking audit fallback on session termination
            }
        }

        Auth::guard('web')->logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        if ($user) {
            RedisPubSubPublisher::publish('dentra:sse:revoke', [
                'type' => 'user',
                'id' => (int) $user->id,
                'reason' => 'logged_out',
            ]);
        }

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

        $deniedCentralOrgUuids = [];

        foreach ($organizations as $org) {
            $orgUuid = (string) ($org['uuid'] ?? $org['id'] ?? '');
            $orgStatus = (string) ($org['status'] ?? ($org['subscription_status'] ?? 'active'));
            $hasContinuity = ! empty($org['historical_read_continuity']);
            if ($orgStatus !== 'active' && $orgStatus !== 'expired' && ! $hasContinuity) {
                if ($orgUuid !== '') {
                    $deniedCentralOrgUuids[] = $orgUuid;
                }

                continue;
            }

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
                    $entitlementClient = app(CentralEntitlementClient::class);
                    $assertion = $entitlementClient->assertEntitlements($orgUuid);

                    $assertCommStatus = strtolower(trim((string) ($assertion['commercial_status'] ?? '')));
                    $assertPayStatus = strtolower(trim((string) ($assertion['payment_status'] ?? ($org['payment_status'] ?? ''))));
                    $isPaymentBlocked = in_array($assertCommStatus, ['unpaid', 'pending_payment', 'incomplete', 'payment_failed', 'none', 'free'], true)
                        || in_array($assertPayStatus, ['unpaid', 'pending', 'pending_payment', 'failed', 'incomplete', 'payment_failed'], true);

                    if ($assertion['authorized'] && ! $isPaymentBlocked && in_array($assertCommStatus, ['active', 'trial', 'past_due'], true)) {
                        $provisioningService = app(TenantProvisioningService::class);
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
                    } elseif ($isPaymentBlocked) {
                        $lastDenialCode = 'ERR_SUBSCRIPTION_PAYMENT_REQUIRED';
                        $lastDenialMessage = 'Your Xoftware X organization ('.($org['name'] ?? 'Zen').') has an unpaid or pending subscription checkout. Please complete your subscription payment on Xoftware X to activate DENTRA.';
                    } elseif (! $assertion['authorized']) {
                        $lastDenialCode = 'ERR_NO_CLINIC_ENTITLEMENT';
                        $lastDenialMessage = 'Your Xoftware X organization ('.($org['name'] ?? 'Zen').') does not currently hold an active Clinic X subscription or commercial contract. Please activate your subscription on Xoftware X.';
                    }
                } catch (\Throwable $e) {
                    Log::warning("JIT tenant bootstrap failed for org {$orgUuid}: {$e->getMessage()}");
                }
            }

            if ($tenant) {
                // Reconcile existing tenant subscription state from verified Central OIDC org claim or M2M assertion
                // when subscription record is missing or stale plan_code disagrees with Central claim.
                $this->reconcileExistingTenantSubscriptionFromLogin($tenant, $orgUuid, $org);

                // Respect local revocation or suspension: never silently re-activate a locally suspended/revoked membership via OIDC login
                $existingMembership = TenantMembership::where('tenant_id', $tenant->id)
                    ->where('user_id', $user->id)
                    ->first();

                if (
                    $existingMembership
                    && (
                        in_array($existingMembership->status, ['suspended', 'inactive', 'on_leave'], true)
                        || $existingMembership->revoked_at !== null
                    )
                ) {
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

                $inviteCustomRoleId = null;
                if ($pendingInvite?->custom_role_id) {
                    $activeInviteRole = CustomRole::where('tenant_id', $tenant->id)
                        ->where('id', (int) $pendingInvite->custom_role_id)
                        ->where('status', CustomRole::STATUS_ACTIVE)
                        ->value('id');
                    $inviteCustomRoleId = $activeInviteRole ? (int) $activeInviteRole : null;
                }

                // Provision local tenant membership
                $membership = TenantMembership::updateOrCreate(
                    ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                    [
                        'role' => $tenantRole,
                        'staff_category' => $pendingInvite?->staff_category ?? ($existingMembership?->staff_category ?? $tenantRole),
                        'custom_role_id' => $pendingInvite ? $inviteCustomRoleId : $existingMembership?->custom_role_id,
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
                        // SEC-S7-P1-06: Never silently reactivate deactivated/suspended branch memberships.
                        $hasAnyBranchMembership = $user->branchMemberships()
                            ->where('tenant_id', $tenant->id)
                            ->exists();

                        if ($hasAnyBranchMembership) {
                            $lastDenialCode = 'UNAUTHORIZED_TENANT';
                            $lastDenialMessage = 'Your branch access in this clinic has been deactivated. Please contact your clinic administrator.';

                            continue;
                        }

                        $branch = Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('status', 'active')->first();
                        if ($branch) {
                            BranchMembership::create([
                                'tenant_id' => $tenant->id,
                                'branch_id' => $branch->id,
                                'user_id' => $user->id,
                                'role' => $branchRole,
                                'status' => 'active',
                            ]);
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

        // 2. Fall back to existing active local TenantMembership (never override Central org suspension/revocation)
        $activeMemberships = $user->tenantMemberships()
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->get();

        foreach ($activeMemberships as $membership) {
            $tenant = Tenant::where('id', $membership->tenant_id)
                ->whereNotIn('status', ['closed', 'suspended'])
                ->first();

            if (! $tenant) {
                continue;
            }

            if (! empty($tenant->xoftware_org_id) && in_array((string) $tenant->xoftware_org_id, $deniedCentralOrgUuids, true)) {
                continue;
            }

            $branchMembership = $user->branchMemberships()
                ->where('tenant_id', $tenant->id)
                ->where('status', 'active')
                ->first();

            if (! $branchMembership && $user->branchMemberships()->where('tenant_id', $tenant->id)->exists()) {
                continue;
            }

            $branch = $branchMembership
                ? Branch::withoutGlobalScopes()->where('id', $branchMembership->branch_id)->where('tenant_id', $tenant->id)->where('status', 'active')->first()
                : Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('status', 'active')->first();

            return [
                'authorized' => true,
                'tenant' => $tenant,
                'branch' => $branch,
                'branch_id' => $branch?->id,
                'role' => $membership->role,
            ];
        }

        // 3. Fall back to pending valid WorkforceInvitation matching user email
        $claimEmail = (string) ($claims['email'] ?? $user->getEmailAddress() ?? '');
        if ($claimEmail !== '') {
            $emailHmac = WorkforceInvitation::computeEmailHmac($claimEmail);
            $pendingInvite = WorkforceInvitation::with(['tenant'])
                ->where('email_lookup_hmac', $emailHmac)
                ->where('status', 'pending')
                ->where('expires_at', '>', now())
                ->orderByDesc('id')
                ->first();

            if ($pendingInvite && $pendingInvite->tenant && ! in_array((string) $pendingInvite->tenant->status, ['closed', 'suspended'], true)) {
                $tenant = $pendingInvite->tenant;
                $tenantRole = $pendingInvite->role;
                $branchRole = in_array($tenantRole, ['org_owner', 'admin', 'branch_admin'], true) ? 'branch_admin' : $tenantRole;

                $inviteCustomRoleId = null;
                if ($pendingInvite->custom_role_id) {
                    $activeInviteRole = CustomRole::where('tenant_id', $tenant->id)
                        ->where('id', (int) $pendingInvite->custom_role_id)
                        ->where('status', CustomRole::STATUS_ACTIVE)
                        ->value('id');
                    $inviteCustomRoleId = $activeInviteRole ? (int) $activeInviteRole : null;
                }

                TenantMembership::updateOrCreate(
                    ['tenant_id' => $tenant->id, 'user_id' => $user->id],
                    [
                        'role' => $tenantRole,
                        'staff_category' => $pendingInvite->staff_category ?? $tenantRole,
                        'custom_role_id' => $inviteCustomRoleId,
                        'primary_branch_id' => $pendingInvite->primary_branch_id,
                        'capability_overrides' => $pendingInvite->capability_overrides,
                        'status' => 'active',
                        'joined_at' => now(),
                    ]
                );

                $validBranches = Branch::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->whereIn('id', is_array($pendingInvite->branch_ids) ? $pendingInvite->branch_ids : [])
                    ->where('status', 'active')
                    ->get();

                foreach ($validBranches as $b) {
                    BranchMembership::updateOrCreate(
                        ['tenant_id' => $tenant->id, 'branch_id' => $b->id, 'user_id' => $user->id],
                        ['role' => $branchRole, 'status' => 'active']
                    );
                }

                $branch = $validBranches->firstWhere('id', $pendingInvite->primary_branch_id) ?? $validBranches->first()
                    ?? Branch::withoutGlobalScopes()->where('tenant_id', $tenant->id)->where('status', 'active')->first();

                if ($tenantRole === 'doctor') {
                    $profile = DentistProfile::where('tenant_id', $tenant->id)->where('user_id', $user->id)->first();
                    if (! $profile) {
                        DentistProfile::create([
                            'tenant_id' => $tenant->id,
                            'user_id' => $user->id,
                            'license_number' => $pendingInvite->license_number,
                            'specialization' => $pendingInvite->specialization ?? 'General Clinical Dentistry',
                            'primary_branch_id' => $branch?->id,
                            'queue_status' => 'available',
                            'can_prescribe' => false,
                            'can_supervise' => false,
                        ]);
                    }
                }

                $pendingInvite->update([
                    'status' => 'accepted',
                    'accepted_at' => now(),
                    'accepted_by_user_id' => $user->id,
                ]);

                return [
                    'authorized' => true,
                    'tenant' => $tenant,
                    'branch' => $branch,
                    'branch_id' => $branch?->id,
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
            'reason' => $lastDenialCode,
            'message' => $lastDenialMessage,
        ];
    }

    /**
     * Reconcile an existing tenant's subscription when an authenticated user logs in via Xoftware X OIDC.
     * Prevents existing tenants from remaining stuck on a missing/stale Starter subscription after upgrading to Pro on Xoftware X.
     *
     * @param  array<string, mixed>  $orgClaim
     */
    private function reconcileExistingTenantSubscriptionFromLogin(Tenant $tenant, string $orgUuid, array $orgClaim): void
    {
        try {
            $existingSub = TenantSubscription::where('tenant_id', $tenant->id)
                ->orderByDesc('id')
                ->first();

            $claimPlanCode = $orgClaim['plan_code'] ?? $orgClaim['plan_slug'] ?? $orgClaim['plan'] ?? $orgClaim['tier'] ?? null;
            $claimCommStatus = strtolower(trim((string) ($orgClaim['commercial_status'] ?? $orgClaim['subscription_status'] ?? $orgClaim['status'] ?? '')));
            $claimPayStatus = strtolower(trim((string) ($orgClaim['payment_status'] ?? '')));
            $claimVersion = isset($orgClaim['subscription_version']) && is_numeric($orgClaim['subscription_version'])
                ? (int) $orgClaim['subscription_version']
                : null;

            $isStaleOrRestricted = ($existingSub === null)
                || ($existingSub->last_synced_at === null)
                || $existingSub->last_synced_at->lt(now()->subHours(6))
                || in_array($existingSub->status, [
                    SubscriptionState::EXPIRED,
                    SubscriptionState::SUSPENDED,
                    SubscriptionState::GRACE_PERIOD,
                    SubscriptionState::CANCELLED,
                ], true);

            $needsCentralSync = $isStaleOrRestricted
                || ($claimPlanCode !== null && strtolower((string) $claimPlanCode) !== strtolower((string) $existingSub->plan_code))
                || ($claimCommStatus !== '' && $claimCommStatus !== strtolower((string) $existingSub->status->value));

            if (! $needsCentralSync) {
                return;
            }

            $entitlementClient = app(CentralEntitlementClient::class);
            $assertion = $entitlementClient->assertEntitlements($orgUuid, $isStaleOrRestricted);

            if (! empty($assertion['authorized']) && ! empty($assertion['plan_code']) && $assertion['plan_code'] !== 'none') {
                $commStatus = strtolower(trim((string) ($assertion['commercial_status'] ?? 'active')));
                $payStatus = strtolower(trim((string) ($assertion['payment_status'] ?? $claimPayStatus)));
                $isUnpaidOrFailed = in_array($commStatus, ['unpaid', 'pending_payment', 'incomplete', 'payment_failed', 'none', 'free'], true)
                    || in_array($payStatus, ['unpaid', 'pending', 'pending_payment', 'failed', 'incomplete', 'payment_failed'], true);

                if ($isUnpaidOrFailed) {
                    $subState = SubscriptionState::SUSPENDED;
                } else {
                    $subState = match ($commStatus) {
                        'active' => SubscriptionState::ACTIVE,
                        'trial' => SubscriptionState::TRIAL,
                        'past_due' => SubscriptionState::GRACE_PERIOD,
                        'suspended' => SubscriptionState::SUSPENDED,
                        'expired' => SubscriptionState::EXPIRED,
                        'canceled', 'cancelled' => SubscriptionState::CANCELLED,
                        default => $existingSub?->status ?? SubscriptionState::SUSPENDED,
                    };
                }

                $incomingVersion = isset($assertion['subscription_version']) && is_numeric($assertion['subscription_version'])
                    ? (int) $assertion['subscription_version']
                    : $claimVersion;
                $currentVersion = (int) ($existingSub?->subscription_version ?? 0);

                // DEF-SUB-03: Never overwrite a newer authoritative subscription_version with an older login claim/assertion
                if ($existingSub && $incomingVersion !== null && $incomingVersion < $currentVersion) {
                    return;
                }

                $validUntil = ! empty($assertion['valid_until']) ? Carbon::parse($assertion['valid_until']) : null;
                $entitlements = ! empty($assertion['entitlements']) && is_array($assertion['entitlements'])
                    ? $assertion['entitlements']
                    : ($existingSub?->entitlements ?? []);

                if ($existingSub) {
                    $existingSub->update([
                        'status' => $subState,
                        'plan_code' => (string) $assertion['plan_code'],
                        'subscription_version' => $incomingVersion ?? max(1, $currentVersion),
                        'expires_at' => $validUntil ?? $existingSub->expires_at,
                        'external_subscription_id' => $assertion['subscription_uuid'] ?: $existingSub->external_subscription_id,
                        'entitlements' => $entitlements ?: $existingSub->entitlements,
                        'last_synced_at' => now(),
                    ]);
                } else {
                    $defaultExpiry = $subState === SubscriptionState::TRIAL ? now()->addDays(14) : now()->addYear();
                    TenantSubscription::create([
                        'tenant_id' => $tenant->id,
                        'status' => $subState,
                        'plan_code' => (string) $assertion['plan_code'],
                        'subscription_version' => $incomingVersion ?? 1,
                        'external_subscription_id' => $assertion['subscription_uuid'] ?? (string) Str::uuid(),
                        'effective_from' => now(),
                        'expires_at' => $validUntil ?? $defaultExpiry,
                        'entitlements' => $entitlements,
                        'last_synced_at' => now(),
                    ]);
                }
                DatabaseEntitlementResolver::forgetTenant((int) $tenant->id);
            } elseif ($claimPlanCode !== null && is_string($claimPlanCode) && $claimPlanCode !== '') {
                // DEF-SUB-03: When M2M assertion is offline/unpaired, enforce strict commercial_status, payment_status,
                // and monotonic subscription_version checks before accepting any OIDC org claim fallback.
                $unpaidOrDeniedStates = ['unpaid', 'pending', 'pending_payment', 'incomplete', 'payment_failed', 'failed', 'none', 'free', 'denied'];
                if (in_array($claimCommStatus, $unpaidOrDeniedStates, true) || in_array($claimPayStatus, $unpaidOrDeniedStates, true)) {
                    return;
                }

                // Require an explicit commercial_status in the OIDC org claim to prevent unverified plan_code claims from fabricating paid ACTIVE subscriptions
                $explicitCommercialStatus = strtolower(trim((string) ($orgClaim['commercial_status'] ?? $orgClaim['subscription_status'] ?? '')));
                if (! in_array($explicitCommercialStatus, ['active', 'trial', 'past_due', 'suspended', 'expired', 'cancelled', 'canceled'], true)) {
                    return;
                }

                if ($explicitCommercialStatus === 'active' && $claimPayStatus !== '' && ! in_array($claimPayStatus, ['paid', 'active', 'succeeded', 'settled'], true)) {
                    return;
                }

                $currentVersion = (int) ($existingSub?->subscription_version ?? 0);
                if ($existingSub && ($claimVersion === null || $claimVersion < $currentVersion)) {
                    // Never allow an unversioned or older OIDC token claim to overwrite an existing authoritative subscription state
                    return;
                }

                // REV-MOD01-01: Per the Xoftware X M2M Commercial Authority Contract (CR-2026-11-10-02 & Contract-Boundaries.md),
                // an OIDC identity token is an authentication assertion, NOT an authoritative commercial entitlement assertion.
                // When M2M pairing (CentralEntitlementClient::assertEntitlements) is unavailable or unpaired:
                // 1. Existing legitimate paid subscriptions ($existingSub !== null) are preserved as-is during temporary M2M outages
                //    unless the signed OIDC claim explicitly signals an administrative restriction ('suspended', 'expired', 'cancelled', 'canceled').
                // 2. A missing subscription ($existingSub === null) can NEVER be bootstrapped into a paid SubscriptionState::ACTIVE or GRACE_PERIOD
                //    from an unpaired OIDC claim; it is capped strictly at SubscriptionState::TRIAL (14-day bound) or SubscriptionState::SUSPENDED
                //    until authoritative M2M assertion or a signed Xoftware X webhook succeeds.
                $fallbackState = match ($explicitCommercialStatus) {
                    'active', 'trial', 'past_due' => SubscriptionState::TRIAL,
                    'suspended' => SubscriptionState::SUSPENDED,
                    'expired' => SubscriptionState::EXPIRED,
                    'canceled', 'cancelled' => SubscriptionState::CANCELLED,
                    default => SubscriptionState::SUSPENDED,
                };

                if ($existingSub) {
                    // Preserve existing paid ACTIVE / GRACE_PERIOD subscription when M2M sync is temporarily unavailable;
                    // only apply unpaired claim updates if transitioning to a restricted state or updating within TRIAL.
                    $isRestrictiveTransition = in_array($fallbackState, [
                        SubscriptionState::SUSPENDED,
                        SubscriptionState::EXPIRED,
                        SubscriptionState::CANCELLED,
                    ], true);

                    if ($isRestrictiveTransition || $existingSub->status === SubscriptionState::TRIAL) {
                        $resolvedPlanForFallback = ($fallbackState === SubscriptionState::TRIAL)
                            ? 'trial'
                            : $claimPlanCode;
                        $existingSub->update([
                            'status' => $fallbackState,
                            'plan_code' => $resolvedPlanForFallback,
                            'subscription_version' => $claimVersion ?? max(1, $currentVersion),
                            'last_synced_at' => now(),
                        ]);
                        DatabaseEntitlementResolver::forgetTenant((int) $tenant->id);
                    }
                } elseif (in_array($explicitCommercialStatus, ['suspended', 'expired', 'cancelled', 'canceled'], true)) {
                    // Only persist explicit restrictive states from unpaired claims; never invent an unpaid local 14-day TRIAL.
                    TenantSubscription::create([
                        'tenant_id' => $tenant->id,
                        'status' => $fallbackState,
                        'plan_code' => $claimPlanCode,
                        'subscription_version' => $claimVersion ?? 1,
                        'effective_from' => now(),
                        'expires_at' => now()->subMinute(),
                        'entitlements' => [],
                        'last_synced_at' => now(),
                    ]);
                    DatabaseEntitlementResolver::forgetTenant((int) $tenant->id);
                }
            }
        } catch (\Throwable $e) {
            Log::warning("Subscription reconciliation on OIDC login skipped for tenant {$tenant->id}: {$e->getMessage()}");
        }
    }

    /**
     * Server-to-server exchange of one-time authorization code for Sanctum session (JSON API).
     * Enforces OIDC state, PKCE code_verifier, redirect_uri, client_id aud/azp, nonce,
     * and authoritative tenant/role membership before issuing a Sanctum token (SEC-S6-01).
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

        // 2. Fail-closed public PKCE / client configuration check (client_secret optional for public PKCE)
        $tokenEndpoint = (string) (config('services.xoftware_x.token_url') ?: config('services.xoftware_x.token_endpoint', ''));
        $clientId = (string) config('services.xoftware_x.client_id', '');
        $clientSecret = (string) config('services.xoftware_x.client_secret', '');
        $redirectUri = (string) config('services.xoftware_x.redirect_uri', '');

        if (empty($tokenEndpoint) || empty($clientId) || empty($redirectUri)) {
            Log::error('Xoftware OAuth token exchange failed: missing required client ID, redirect URI, or token URL.');
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.misconfigured', null, 'oauth', null);

            return response()->json([
                'error' => 'MISCONFIGURED_INTEGRATION',
                'message' => 'Identity integration is not properly configured.',
            ], 500);
        }

        // 3. Validate authorization code, session OAuth state (multi-tab aware), PKCE verifier, and nonce (fail closed)
        $code = (string) $request->input('code');
        $state = (string) $request->input('state');

        if (empty($code)) {
            return response()->json(['error' => 'Missing authorization code.'], 400);
        }

        $storedAuth = $request->hasSession() ? $this->resolveStoredOAuthState($request, $state) : null;
        if (! $storedAuth) {
            if ($request->hasSession()) {
                $request->session()->forget('xoftware_oauth');
            }

            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.invalid_state', null, 'oauth', null, [
                'has_session_state' => $request->hasSession() && ! empty($request->session()->get('xoftware_oauth_states', [])),
            ]);

            return response()->json([
                'error' => 'INVALID_OAUTH_STATE',
                'message' => 'Security verification failed: OAuth state, PKCE verifier, or nonce mismatch.',
            ], 400);
        }

        $codeVerifier = (string) $storedAuth['code_verifier'];
        $expectedNonce = (string) $storedAuth['nonce'];
        $intendedUrl = $storedAuth['intended_url'] ?? $request->session()->get('url.intended');
        $this->consumeStoredOAuthState($request, $state);

        // 4. Server-to-server exchange: call Xoftware X token endpoint with RFC 7636 PKCE S256
        $formParams = [
            'grant_type' => 'authorization_code',
            'code' => $code,
            'client_id' => $clientId,
            'redirect_uri' => $redirectUri,
            'code_verifier' => $codeVerifier,
        ];
        if ($clientSecret !== '') {
            $formParams['client_secret'] = $clientSecret;
        }

        try {
            $response = Http::asForm()->post($tokenEndpoint, $formParams);

            if ($response->successful()) {
                $idToken = $response->json('id_token');
            } else {
                $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.token_exchange_failed', null, 'oauth', null, [
                    'status' => $response->status(),
                ]);

                return response()->json(['error' => 'Token exchange failed.'], 401);
            }
        } catch (\Throwable $e) {
            Log::warning("Identity provider backchannel unreachable: {$e->getMessage()}");
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.idp_unreachable', null, 'oauth', null);

            return response()->json(['error' => 'Identity provider unreachable.'], 502);
        }

        if (empty($idToken)) {
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.missing_id_token', null, 'oauth', null);

            return response()->json(['error' => 'Invalid authorization code.'], 401);
        }

        // 5. Validate JWS/JWT bound strictly to expected client_id (aud + azp)
        try {
            $claims = $this->jwtValidator->validate((string) $idToken, $clientId);
        } catch (\Throwable $e) {
            Log::warning("External JWT validation failed: {$e->getMessage()}");
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.invalid_jwt', null, 'oauth', null, [
                'reason' => $e->getMessage(),
            ]);

            return response()->json(['error' => $e->getMessage()], 401);
        }

        // 6. Validate cryptographic nonce (fail closed)
        if (empty($claims['nonce']) || ! hash_equals($expectedNonce, (string) $claims['nonce'])) {
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.nonce_mismatch', null, 'oauth', null);

            return response()->json([
                'error' => 'NONCE_MISMATCH',
                'message' => 'Cryptographic nonce mismatch in identity token.',
            ], 401);
        }

        // 7. Resolve or provision user
        try {
            $result = $this->identityService->handleXoftwareLogin($claims);
        } catch (AccountLinkingRequiredException $e) {
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.account_linking_required', null, 'oauth', null);

            return response()->json([
                'error' => 'ACCOUNT_LINKING_REQUIRED',
                'message' => $e->getMessage(),
            ], 409);
        } catch (\Throwable $e) {
            Log::warning("Identity resolution failed: {$e->getMessage()}");
            $this->securityAudit->logSecurityEvent('guest', null, 'oauth.exchange_code.identity_resolution_failed', null, 'oauth', null);

            return response()->json(['error' => $e->getMessage()], 400);
        }

        $user = $result['user'];

        // 8. Enforce authoritative platform or tenant/role membership (fail closed before minting Sanctum token)
        $platformAuthResult = $this->platformAuthService->validatePlatformClaims($claims);
        $resolvedTenantId = null;

        if (! $platformAuthResult->isAuthorized()) {
            $resolution = $this->resolveTenantAndRole($user, $claims);
            if (! $resolution['authorized']) {
                $denialReason = (string) ($resolution['reason'] ?? 'UNAUTHORIZED_TENANT');
                $topLevelError = in_array($denialReason, ['ERR_SUBSCRIPTION_PAYMENT_REQUIRED', 'ERR_NO_CLINIC_ENTITLEMENT'], true)
                    ? $denialReason
                    : 'UNAUTHORIZED_TENANT';
                $this->securityAudit->logSecurityEvent('user', $user->id, 'oauth.exchange_code.unauthorized_tenant', null, 'user', $user->id, [
                    'reason' => $denialReason,
                ]);

                return response()->json([
                    'error' => $topLevelError,
                    'reason' => $denialReason,
                    'message' => $resolution['message'] ?? 'Your account does not hold an active authorized clinic membership.',
                ], 403);
            }

            $resolvedTenantId = $resolution['tenant']?->id;
        }

        // 9. Issue Sanctum token and audit
        $sanctumToken = $user->createToken('clinic_session')->plainTextToken;

        $this->securityAudit->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $user->id,
            action: 'oauth.exchange_code.succeeded',
            tenantId: $resolvedTenantId,
            resourceType: 'user',
            resourceId: $user->id,
            context: [
                'is_new' => (bool) ($result['is_new'] ?? false),
                'platform_operator' => $platformAuthResult->isAuthorized(),
                'subject_user_id' => (int) $user->id,
            ],
            subjectUserId: (int) $user->id
        );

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

    /**
     * Resolve and validate the session OAuth/PKCE state record by state key without clobbering concurrent tabs.
     *
     * @return array<string, mixed>|null
     */
    private function resolveStoredOAuthState(Request $request, string $state): ?array
    {
        if ($state === '' || ! $request->hasSession()) {
            return null;
        }

        $states = $request->session()->get('xoftware_oauth_states', []);
        $storedAuth = (is_array($states) && isset($states[$state]))
            ? $states[$state]
            : $request->session()->get('xoftware_oauth');

        if (
            ! is_array($storedAuth)
            || empty($storedAuth['state'])
            || ! hash_equals((string) $storedAuth['state'], $state)
            || empty($storedAuth['code_verifier'])
            || empty($storedAuth['nonce'])
        ) {
            return null;
        }

        return $storedAuth;
    }

    /**
     * Consume a single OAuth transaction state after validation so concurrent tabs stay intact.
     */
    private function consumeStoredOAuthState(Request $request, string $state): void
    {
        if (! $request->hasSession()) {
            return;
        }

        $states = $request->session()->get('xoftware_oauth_states', []);
        if (is_array($states) && isset($states[$state])) {
            unset($states[$state]);
            $request->session()->put('xoftware_oauth_states', $states);
        }

        $request->session()->forget('xoftware_oauth');
    }
}
