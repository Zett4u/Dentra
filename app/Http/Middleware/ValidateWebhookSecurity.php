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
            // v1 or v2 key version signature
            $signature = $parsed['v1'] ?? $parsed['v2'] ?? $parsed['v'] ?? $signature;
        }

        if (empty($signature) || empty($timestamp) || empty($webhookId)) {
            return response()->json([
                'error' => 'MISSING_WEBHOOK_HEADERS',
                'message' => 'Missing required webhook security headers (X-Webhook-Signature/X-Xoftware-Signature, X-Webhook-Timestamp, X-Webhook-ID/X-Xoftware-Delivery).',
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
        if (! $this->securityService->verifySignature($webhookId, $rawPayload, $signature, $timestamp)) {
            return response()->json([
                'error' => 'INVALID_WEBHOOK_SIGNATURE',
                'message' => 'Webhook signature is invalid or timestamp has expired (> 300s drift).',
            ], 401);
        }

        return $next($request);
    }
}
