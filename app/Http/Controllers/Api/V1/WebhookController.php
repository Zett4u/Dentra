<?php

namespace App\Http\Controllers\Api\V1;

use App\Domains\Subscription\Enums\SubscriptionState;
use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Models\TenantSubscription;
use App\Services\Webhook\WebhookSecurityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class WebhookController extends Controller
{
    public function __construct(
        private readonly WebhookSecurityService $securityService
    ) {}

    /**
     * Handle incoming Xoftware X webhook with durable MySQL idempotency.
     */
    public function handle(Request $request): JsonResponse
    {
        $webhookId = (string) $request->header('X-Webhook-ID');
        $rawPayload = $request->getContent();
        $payload = json_decode($rawPayload, true) ?? [];

        $eventType = $payload['event_type'] ?? 'unknown';
        $tenantId = isset($payload['tenant_id']) ? (int) $payload['tenant_id'] : null;

        // 1. Fast path: Redis replay optimization
        if (! $this->securityService->checkRedisReplayFilter($webhookId)) {
            return response()->json([
                'status' => 'acknowledged',
                'message' => 'Duplicate webhook detected via replay filter (idempotent response).',
                'webhook_id' => $webhookId,
            ], 200);
        }

        // 2. Authoritative path: Durable MySQL Idempotency Claim
        $claim = $this->securityService->claimDurableWebhook(
            webhookId: $webhookId,
            source: 'xoftware_x',
            eventType: $eventType,
            tenantId: $tenantId,
            rawPayload: $rawPayload
        );

        if ($claim['status'] === 'duplicate') {
            return response()->json([
                'status' => 'acknowledged',
                'message' => 'Webhook already recorded or processed (durable idempotent response).',
                'webhook_id' => $webhookId,
            ], 200);
        }

        if ($claim['status'] === 'in_flight') {
            return response()->json([
                'error' => 'WEBHOOK_IN_FLIGHT',
                'message' => 'Webhook is currently being processed by another worker.',
                'webhook_id' => $webhookId,
            ], 409);
        }

        $event = $claim['event'];

        // 3. Process business mutations in transactional boundary
        try {
            DB::transaction(function () use ($eventType, $payload, $tenantId) {
                $this->processBusinessEvent($eventType, $payload, $tenantId);
            });

            // Mark completed in MySQL idempotency log
            $event->markProcessed();

            // Mark in Redis replay filter so future fast-path checks immediately hit cache
            $this->securityService->markRedisProcessed($webhookId);

            return response()->json([
                'status' => 'processed',
                'message' => 'Webhook successfully processed.',
                'webhook_id' => $webhookId,
                'event_type' => $eventType,
            ], 200);
        } catch (Throwable $e) {
            $event->markFailed($e->getMessage());
            Log::error("Webhook {$webhookId} processing failed: {$e->getMessage()}");

            return response()->json([
                'error' => 'WEBHOOK_PROCESSING_FAILED',
                'message' => 'Internal error occurred during webhook execution.',
            ], 500);
        }
    }

    /**
     * Execute domain state changes according to event type.
     */
    private function processBusinessEvent(string $eventType, array $payload, ?int $tenantId): void
    {
        switch ($eventType) {
            case 'subscription.updated':
                if (! $tenantId || ! isset($payload['status'])) {
                    return;
                }

                // Verify tenant exists before attempting subscription mutation
                $tenant = Tenant::find($tenantId);
                if (! $tenant) {
                    Log::warning("Ignored webhook subscription update for non-existent tenant {$tenantId}");
                    return;
                }

                // Stop raw webhook subscription-status writes: validate against SubscriptionState enum
                $rawStatus = (string) $payload['status'];
                $state = SubscriptionState::tryFrom($rawStatus);
                if (! $state) {
                    $state = match ($rawStatus) {
                        'past_due' => SubscriptionState::GRACE_PERIOD,
                        'suspended' => SubscriptionState::EXPIRED,
                        default => null,
                    };
                }

                if (! $state) {
                    Log::warning("Ignored webhook subscription update with untrusted/unmapped status: '{$rawStatus}' for tenant {$tenantId}");
                    return;
                }

                $existingSub = TenantSubscription::where('tenant_id', $tenantId)->first();
                if ($existingSub) {
                    $existingSub->update([
                        'status' => $state,
                        'plan_code' => $payload['plan_code'] ?? $existingSub->plan_code,
                        'expires_at' => $payload['valid_until'] ?? $payload['expires_at'] ?? $existingSub->expires_at,
                        'last_synced_at' => now(),
                    ]);
                } else {
                    TenantSubscription::create([
                        'tenant_id' => $tenantId,
                        'status' => $state,
                        'plan_code' => $payload['plan_code'] ?? 'trial',
                        'effective_from' => now(),
                        'expires_at' => $payload['valid_until'] ?? $payload['expires_at'] ?? null,
                        'last_synced_at' => now(),
                    ]);
                }
                break;

            case 'tenant.status_changed':
                if ($tenantId && isset($payload['status'])) {
                    $validStatuses = ['active', 'suspended', 'closed'];
                    if (in_array($payload['status'], $validStatuses, true)) {
                        Tenant::where('id', $tenantId)->update(['status' => $payload['status']]);
                    } else {
                        Log::warning("Invalid tenant status '{$payload['status']}' received for tenant {$tenantId}");
                    }
                }
                break;

            case 'tenant.provisioned':
                // Policy OD-ID-2: DENTRA tenants are provisioned ONLY through a verified bootstrap grant
                // or audited administrative migration. Webhooks MUST NOT auto-create tenants from untrusted slugs.
                Log::info("Tenant provisioned webhook received for tenant_id: [{$tenantId}], slug: [" . ($payload['slug'] ?? 'none') . "]. Automatic tenant creation via webhook is rejected by OD-ID-2.");
                break;

            default:
                Log::info("Unhandled webhook event type: {$eventType}");
                break;
        }
    }
}
