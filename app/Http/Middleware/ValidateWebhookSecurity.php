<?php

namespace App\Http\Middleware;

use App\Services\Webhook\WebhookSecurityService;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class ValidateWebhookSecurity
{
    public function __construct(
        private readonly WebhookSecurityService $securityService
    ) {}

    /**
     * Validate incoming webhook cryptographic signature, timestamp freshness, and issuer.
     */
    public function handle(Request $request, Closure $next): Response
    {
        $signature = $request->header('X-Webhook-Signature') ?? $request->header('X-Xoftware-Signature');
        $timestamp = $request->header('X-Webhook-Timestamp');
        $webhookId = $request->header('X-Webhook-ID') ?? $request->header('X-Xoftware-Delivery') ?? (string) ($request->json('id') ?? '');
        $issuer = $request->header('X-Webhook-Issuer') ?? $request->header('X-Xoftware-Issuer') ?? (string) ($request->json('source') ?? 'xoftware_x');

        // Parse t=...,v1=... format from X-Xoftware-Signature if present
        if ($signature && str_contains($signature, 't=') && str_contains($signature, 'v')) {
            $parsed = [];
            foreach (explode(',', $signature) as $part) {
                $kv = explode('=', trim($part), 2);
                if (count($kv) === 2) {
                    $parsed[$kv[0]] = $kv[1];
                }
            }
            if (empty($timestamp) && isset($parsed['t'])) {
                $timestamp = $parsed['t'];
            }
            // Dynamic key version signature (v1, v2, ..., or v)
            $signature = $parsed['v1'] ?? $parsed['v2'] ?? $parsed['v'] ?? collect($parsed)
                ->first(fn ($val, $key) => preg_match('/^v\d*$/', (string) $key) === 1) ?? $signature;
        } elseif (empty($signature) && $request->header('X-Signature-HMAC-SHA256')) {
            $signature = $request->header('X-Signature-HMAC-SHA256');
        }

        // Asymmetric Ed25519 Webhook Signature check
        $ed25519Sig = $request->header('X-Signature-Ed25519') ?? $request->header('X-Xoftware-JWS-Signature');
        $isEd25519 = ! empty($ed25519Sig) || strtoupper((string) $request->header('X-Signature-Algorithm')) === 'ED25519';
        if ($isEd25519 && empty($ed25519Sig)) {
            $ed25519Sig = $signature;
        }

        $activeSig = $isEd25519 ? $ed25519Sig : $signature;

        if (empty($activeSig) || empty($timestamp) || empty($webhookId)) {
            return response()->json([
                'error' => 'MISSING_WEBHOOK_HEADERS',
                'message' => 'Missing required webhook security headers (X-Webhook-Signature/X-Xoftware-Signature/X-Signature-Ed25519, X-Webhook-Timestamp, X-Webhook-ID/X-Xoftware-Delivery).',
            ], 400);
        }

        // 1. Verify issuer
        if (! $this->securityService->verifyIssuer($issuer)) {
            return response()->json([
                'error' => 'INVALID_WEBHOOK_ISSUER',
                'message' => 'The webhook issuer is unauthorized.',
            ], 403);
        }

        // 2. Verify signature and timestamp
        $rawPayload = $request->getContent();
        $isValid = $isEd25519
            ? $this->securityService->verifyEd25519Signature($rawPayload, (string) $activeSig, $timestamp)
            : $this->securityService->verifySignature($webhookId, $rawPayload, (string) $activeSig, $timestamp);

        if (! $isValid) {
            $driftExceeded = is_numeric($timestamp)
                && abs(time() - (int) $timestamp) > WebhookSecurityService::MAX_TIMESTAMP_DRIFT_SECONDS;

            return response()->json([
                'error' => 'INVALID_WEBHOOK_SIGNATURE',
                'reason' => $driftExceeded ? 'timestamp_drift_exceeded' : 'signature_mismatch',
                'message' => $driftExceeded
                    ? 'Webhook timestamp has expired (> 300s drift).'
                    : ($isEd25519 ? 'Webhook Ed25519 signature verification failed.' : 'Webhook HMAC signature verification failed.'),
            ], 401);
        }

        return $next($request);
    }
}
