<?php

declare(strict_types=1);

namespace App\Domains\Platform\Services;

use App\Models\SatellitePairingTrust;
use App\Models\SecurityAuditEvent;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class PlatformAuthorizationService
{
    public const CAPABILITY_PLATFORM_MANAGE = 'dentra.platform.manage';

    public const VERIFICATION_TTL_SECONDS = 60;

    /**
     * Validate platform authorization claims from OIDC ID Token or UserInfo response.
     *
     * @param  array<string, mixed>  $claims
     */
    public function validatePlatformClaims(array $claims): PlatformAuthorizationResult
    {
        $platformAuth = $claims['platform_authorization'] ?? null;

        if (! is_array($platformAuth)) {
            // Check if convenience flag was set without authoritative payload
            if (! empty($claims['dentra_platform_operator'])) {
                return PlatformAuthorizationResult::denied(
                    'ERR_MISSING_PLATFORM_AUTH',
                    'Token asserts dentra_platform_operator flag but lacks authoritative platform_authorization claim object.'
                );
            }

            return PlatformAuthorizationResult::denied(
                'ERR_NO_PLATFORM_CLAIM',
                'Identity token does not contain platform operator authorization claims.'
            );
        }

        // 1. Authoritative grant check
        if (($platformAuth['authorized'] ?? false) !== true) {
            return PlatformAuthorizationResult::denied(
                $platformAuth['denial_code'] ?? 'ERR_ACCESS_DENIED',
                $platformAuth['denial_reason'] ?? 'Central identity provider explicitly denied platform operator authorization.'
            );
        }

        // 2. Exact capability check
        $capability = (string) ($platformAuth['capability'] ?? '');
        if ($capability !== self::CAPABILITY_PLATFORM_MANAGE) {
            return PlatformAuthorizationResult::denied(
                'ERR_UNAUTHORIZED_CAPABILITY',
                "Unauthorized platform capability [{$capability}]. Required: [".self::CAPABILITY_PLATFORM_MANAGE.'].'
            );
        }

        // 3. Central account status check (fail-closed for suspended or locked accounts)
        $accountStatus = (string) ($platformAuth['account_status'] ?? '');
        if ($accountStatus !== 'active') {
            return PlatformAuthorizationResult::denied(
                'ERR_ACCOUNT_SUSPENDED',
                "Central operator account status [{$accountStatus}] is not active."
            );
        }

        // 4. Multi-Factor Authentication (MFA) assurance check
        if (($platformAuth['mfa_verified'] ?? false) !== true) {
            return PlatformAuthorizationResult::denied(
                'ERR_MFA_REQUIRED',
                'Mandatory multi-factor authentication (MFA) assurance is required for satellite platform operations.'
            );
        }

        // 5. Deployment UUID binding check
        $expectedDeploymentUuid = $this->getDeploymentUuid();
        $tokenDeploymentUuid = (string) ($platformAuth['deployment_uuid'] ?? '');
        if (! empty($expectedDeploymentUuid) && ! empty($tokenDeploymentUuid) && ! hash_equals($expectedDeploymentUuid, $tokenDeploymentUuid)) {
            return PlatformAuthorizationResult::denied(
                'ERR_DEPLOYMENT_MISMATCH',
                "Target deployment UUID mismatch: expected [{$expectedDeploymentUuid}], received [{$tokenDeploymentUuid}]."
            );
        }

        // 6. Environment binding check
        $tokenEnv = strtolower((string) ($platformAuth['environment'] ?? ''));
        $appEnv = strtolower((string) config('app.env', 'production'));
        if (! empty($tokenEnv) && ! app()->environment('local', 'testing') && $tokenEnv !== $appEnv) {
            return PlatformAuthorizationResult::denied(
                'ERR_ENVIRONMENT_MISMATCH',
                "Target environment mismatch: current application is [{$appEnv}], token issued for [{$tokenEnv}]."
            );
        }

        return PlatformAuthorizationResult::authorized(
            capability: $capability,
            role: (string) ($platformAuth['role'] ?? 'platform_super_admin'),
            deploymentUuid: $tokenDeploymentUuid ?: ($expectedDeploymentUuid ?? ''),
            environment: $tokenEnv ?: $appEnv,
            permissionVersion: (int) ($platformAuth['permission_version'] ?? 1),
            mfaVerified: true,
            grantedAt: (string) ($platformAuth['granted_at'] ?? now()->toIso8601String())
        );
    }

    /**
     * Query Central back-channel endpoint for real-time operator status verification.
     * Endpoint: POST /api/v1/satellite/operator-status
     */
    public function verifyBackchannelStatus(string $sub, ?string $deploymentUuid = null): PlatformAuthorizationResult
    {
        $depUuid = $deploymentUuid ?: $this->getDeploymentUuid();
        if (empty($depUuid)) {
            return PlatformAuthorizationResult::denied(
                'ERR_UNASSIGNED_DEPLOYMENT',
                'Satellite deployment UUID is not configured or paired.'
            );
        }

        $centralBaseUrl = rtrim((string) (config('services.xoftware_x.identity_url') ?: config('services.xoftware_x.issuer', '')), '/');
        if (empty($centralBaseUrl)) {
            return PlatformAuthorizationResult::denied(
                'ERR_CENTRAL_UNCONFIGURED',
                'Central identity provider endpoint URL is not configured.'
            );
        }

        $statusUrl = "{$centralBaseUrl}/api/v1/satellite/operator-status";
        $now = now()->timestamp;
        $nonce = bin2hex(random_bytes(16));
        $payload = [
            'deployment_uuid' => $depUuid,
            'sub' => $sub,
        ];

        // Prepare M2M signed headers (per CR-2026-11-10-04 mutual trust specification)
        // Passes explicit single-use cryptographic nonce to prevent replay cache collisions on rapid navigation/refreshes.
        $headers = [
            'Content-Type' => 'application/json',
            'Accept' => 'application/json',
            'X-Satellite-Deployment' => $depUuid,
            'X-Satellite-Timestamp' => (string) $now,
            'X-Satellite-Nonce' => $nonce,
        ];

        $trust = SatellitePairingTrust::current();
        if ($trust && ! empty($trust->satellite_private_key_ciphertext)) {
            try {
                $rawSecretKey = base64_decode(Crypt::decryptString($trust->satellite_private_key_ciphertext), true);
                if ($rawSecretKey !== false && function_exists('sodium_crypto_sign_detached')) {
                    $message = "OPERATOR_STATUS:{$depUuid}:{$sub}:{$now}:{$nonce}";
                    $signature = base64_encode(sodium_crypto_sign_detached($message, $rawSecretKey));
                    $headers['X-Satellite-Signature'] = $signature;
                }
            } catch (\Throwable $e) {
                Log::warning("Could not compute Ed25519 signature for operator status check: {$e->getMessage()}");
            }
        }

        try {
            $response = Http::withHeaders($headers)
                ->timeout(5)
                ->post($statusUrl, $payload);

            if (! $response->successful()) {
                Log::warning("Central operator-status responded with HTTP {$response->status()}: {$response->body()}");

                return PlatformAuthorizationResult::denied(
                    'ERR_CENTRAL_UNAVAILABLE',
                    "Central status verification failed with HTTP {$response->status()}. Access denied fail-closed."
                );
            }

            $json = $response->json();
            $data = $json['data'] ?? [];

            if (($data['authorized'] ?? false) !== true || ($data['status'] ?? '') !== 'active') {
                return PlatformAuthorizationResult::denied(
                    $data['denial_code'] ?? 'ERR_ACCESS_REVOKED',
                    $data['denial_reason'] ?? 'Administrative access to this satellite deployment has been revoked or suspended by Central.'
                );
            }

            if (($data['mfa_verified'] ?? false) !== true) {
                return PlatformAuthorizationResult::denied(
                    'ERR_MFA_REQUIRED',
                    'Central reports multi-factor authentication (MFA) assurance is required.'
                );
            }

            if (($data['capability'] ?? '') !== self::CAPABILITY_PLATFORM_MANAGE) {
                return PlatformAuthorizationResult::denied(
                    'ERR_UNAUTHORIZED_CAPABILITY',
                    'Central reports missing '.self::CAPABILITY_PLATFORM_MANAGE.' capability.'
                );
            }

            return PlatformAuthorizationResult::authorized(
                capability: (string) $data['capability'],
                role: (string) ($data['role'] ?? 'platform_super_admin'),
                deploymentUuid: $depUuid,
                environment: (string) ($data['environment'] ?? config('app.env')),
                permissionVersion: (int) ($data['permission_version'] ?? 1),
                mfaVerified: true,
                grantedAt: (string) ($data['checked_at'] ?? now()->toIso8601String())
            );
        } catch (\Throwable $e) {
            Log::warning("Central operator-status backchannel connection error: {$e->getMessage()}");

            return PlatformAuthorizationResult::denied(
                'ERR_CENTRAL_UNREACHABLE',
                'Central authorization verification endpoint is temporarily unreachable. Access denied fail-closed.'
            );
        }
    }

    /**
     * Establish an authenticated Platform Operator session in server-side session.
     * Enforces Zero-PHI boundary by explicitly clearing tenant and clinical contexts.
     */
    public function establishOperatorSession(
        Request $request,
        User $user,
        PlatformAuthorizationResult $authResult,
        string $sub
    ): void {
        // Enforce Zero-PHI isolation: clear tenant context
        $request->session()->forget(['active_tenant_id', 'active_branch_id']);

        $request->session()->put('platform_operator_auth', [
            'sub' => $sub,
            'capability' => $authResult->getCapability(),
            'role' => $authResult->getRole(),
            'deployment_uuid' => $authResult->getDeploymentUuid(),
            'environment' => $authResult->getEnvironment(),
            'permission_version' => $authResult->getPermissionVersion(),
            'mfa_verified' => true,
            'granted_at' => $authResult->getGrantedAt(),
            'verified_at' => now()->timestamp,
        ]);

        try {
            SecurityAuditEvent::create([
                'tenant_id' => 1,
                'actor_type' => 'user',
                'actor_id' => $user->id,
                'action' => 'platform_operator.sso_authorized',
                'resource_type' => 'platform_operations',
                'resource_id' => (string) $user->id,
                'ip_address' => $request->ip(),
                'occurred_at' => now(),
                'context' => [
                    'sub' => $sub,
                    'role' => $authResult->getRole(),
                    'capability' => $authResult->getCapability(),
                    'deployment_uuid' => $authResult->getDeploymentUuid(),
                    'permission_version' => $authResult->getPermissionVersion(),
                    'ip' => $request->ip(),
                ],
            ]);
        } catch (\Throwable) {
            // Non-blocking fallback for audit events
        }
    }

    /**
     * Revoke or invalidate an active platform operator session and log security audit event.
     */
    public function revokeOperatorSession(
        Request $request,
        string $reason,
        string $code = 'ERR_ACCESS_REVOKED'
    ): void {
        $auth = $request->session()->get('platform_operator_auth');
        $user = $request->user();

        $request->session()->forget('platform_operator_auth');

        try {
            SecurityAuditEvent::create([
                'tenant_id' => 1,
                'actor_type' => 'user',
                'actor_id' => $user?->id,
                'action' => 'platform_operator.session_revoked',
                'resource_type' => 'platform_operations',
                'resource_id' => (string) ($user?->id ?? 0),
                'ip_address' => $request->ip(),
                'occurred_at' => now(),
                'context' => [
                    'sub' => $auth['sub'] ?? 'unknown',
                    'denial_code' => $code,
                    'reason' => $reason,
                    'ip' => $request->ip(),
                ],
            ]);
        } catch (\Throwable) {
            // Non-blocking fallback
        }
    }

    /**
     * Resolve the authoritative deployment UUID.
     */
    public function getDeploymentUuid(): ?string
    {
        return SatellitePairingTrust::current()?->deployment_uuid
            ?: config('services.xoftware_x.deployment_uuid');
    }
}
