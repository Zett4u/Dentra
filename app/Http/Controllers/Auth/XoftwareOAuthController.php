<?php

namespace App\Http\Controllers\Auth;

use App\Domains\Identity\Services\ExternalIdentityService;
use App\Domains\Identity\Services\XoftwareJwtValidator;
use App\Exceptions\AccountLinkingRequiredException;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class XoftwareOAuthController extends Controller
{
    public function __construct(
        private readonly XoftwareJwtValidator $jwtValidator,
        private readonly ExternalIdentityService $identityService
    ) {}

    /**
     * Server-to-server exchange of one-time authorization code for Sanctum session.
     * Prevents JWT from appearing in browser URL, history, or referrer headers.
     *
     * Remediated in RI-01:
     * - Feature flag check: rejects requests if Xoftware integration is disabled.
     * - Fail-closed configuration check: requires configured client_id, client_secret, and token_url.
     * - Removed mock_auth_code cache bypass (F2 / TI-35 remediation).
     * - Removed client-supplied tenant_id (F1 / TI-13 remediation).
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
        // Production strictly uses authenticated backchannel HTTP call (no cache backdoor)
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

        // 5. Resolve or provision user (NO dynamic tenant membership from request)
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
