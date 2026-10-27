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
        $signature = $request->header('X-Webhook-Signature');
        $timestamp = $request->header('X-Webhook-Timestamp');
        $webhookId = $request->header('X-Webhook-ID');
        $issuer = $request->header('X-Webhook-Issuer', 'xoftware_x');

        if (empty($signature) || empty($timestamp) || empty($webhookId)) {
            return response()->json([
                'error' => 'MISSING_WEBHOOK_HEADERS',
                'message' => 'Missing required webhook security headers (X-Webhook-Signature, X-Webhook-Timestamp, X-Webhook-ID).',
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
