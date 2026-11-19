<?php

namespace App\Domains\Notification\Services;

use App\Models\CommunicationConsent;
use App\Models\NotificationDelivery;
use App\Models\ProviderDeliveryEvent;
use App\Models\TenantProviderConfig;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use RuntimeException;

class ProviderWebhookProcessor
{
    public function __construct(
        private readonly DeliveryStatusReconciler $reconciler
    ) {}

    /**
     * Ingest and process a provider webhook event with strict idempotency.
     *
     * @param array<string, mixed> $payload
     * @return array{status: string, message: string}
     */
    public function ingest(
        string $channel,
        string $driver,
        string $providerAccountId,
        string $providerMessageId,
        string $eventType,
        array $payload,
        ?string $recipientReference = null,
        ?int $explicitTenantId = null
    ): array {
        // 1. Check idempotency: UNIQUE(provider_account_id, provider_message_id, event_type)
        $existing = ProviderDeliveryEvent::where('provider_account_id', $providerAccountId)
            ->where('provider_message_id', $providerMessageId)
            ->where('event_type', $eventType)
            ->first();

        if ($existing) {
            Log::info("Duplicate provider webhook event ignored idempotently", [
                'provider_account_id' => $providerAccountId,
                'provider_message_id' => $providerMessageId,
                'event_type' => $eventType,
            ]);

            return [
                'status' => 'duplicate',
                'message' => 'Event already processed idempotently.',
            ];
        }

        // 2. Resolve tenant (fail-closed — never fall back to Tenant::first() / tenant 1)
        $tenantId = $explicitTenantId;
        if ($tenantId === null) {
            $config = TenantProviderConfig::where('provider_account_id', $providerAccountId)
                ->where('channel', $channel)
                ->where('driver', $driver)
                ->first()
                ?? TenantProviderConfig::where('provider_account_id', $providerAccountId)->first();

            if ($config) {
                $tenantId = (int) $config->tenant_id;
            } else {
                $delivery = NotificationDelivery::where('provider_message_id', $providerMessageId)->first();
                if ($delivery) {
                    $tenantId = (int) $delivery->tenant_id;
                } elseif ($recipientReference !== null && trim($recipientReference) !== '') {
                    $contactHmac = app(ConsentService::class)->computeContactHmac($recipientReference);
                    $matchingTenantIds = CommunicationConsent::withoutGlobalScopes()
                        ->where('channel', $channel)
                        ->where('contact_hmac', $contactHmac)
                        ->distinct()
                        ->pluck('tenant_id')
                        ->filter()
                        ->values();

                    if ($matchingTenantIds->count() === 1) {
                        $tenantId = (int) $matchingTenantIds->first();
                    }
                }
            }
        }

        if ($tenantId === null || $tenantId <= 0) {
            throw new RuntimeException('Unable to resolve authorized tenant for provider webhook event.');
        }

        $rawPayloadHash = hash('sha256', json_encode($payload));
        $now = now();

        // 3. Persist event atomically
        try {
            DB::statement("
                INSERT INTO provider_delivery_events (
                    tenant_id, channel, driver, provider_account_id,
                    provider_message_id, event_type, raw_payload_hash,
                    processed_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ", [
                $tenantId,
                $channel,
                $driver,
                $providerAccountId,
                $providerMessageId,
                $eventType,
                $rawPayloadHash,
                $now,
                $now,
            ]);
        } catch (QueryException $e) {
            // Check for MySQL 1062 duplicate entry
            if (isset($e->errorInfo[1]) && (int) $e->errorInfo[1] === 1062) {
                return [
                    'status' => 'duplicate',
                    'message' => 'Event already processed idempotently.',
                ];
            }
            throw $e;
        }

        // 4. Reconcile delivery status and quotas
        $this->reconciler->reconcile(
            $tenantId,
            $channel,
            $driver,
            $providerAccountId,
            $providerMessageId,
            $eventType,
            $recipientReference
        );

        return [
            'status' => 'processed',
            'message' => 'Provider event reconciled successfully.',
        ];
    }
}
