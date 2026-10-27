<?php

namespace App\Domains\Notification\Services;

use App\Domains\Reminder\Services\ReminderEngineService;
use App\Models\NotificationDelivery;
use Illuminate\Support\Facades\Log;

class DeliveryStatusReconciler
{
    public function __construct(
        private readonly ConsentService $consentService,
        private readonly QuotaEnforcementService $quotaService,
        private readonly ReminderEngineService $reminderEngineService
    ) {}

    /**
     * Reconcile delivery status and quotas based on inbound provider webhook event.
     */
    public function reconcile(
        int $tenantId,
        string $channel,
        string $driver,
        string $providerAccountId,
        string $providerMessageId,
        string $eventType,
        ?string $recipientReference = null
    ): void {
        Log::info("Reconciling provider webhook event: {$eventType} for message {$providerMessageId}", [
            'tenant_id' => $tenantId,
            'channel' => $channel,
            'driver' => $driver,
            'provider_account_id' => $providerAccountId,
            'provider_message_id' => $providerMessageId,
            'event_type' => $eventType,
        ]);

        $delivery = NotificationDelivery::where('provider_message_id', $providerMessageId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $delivery) {
            Log::info("No matching delivery record found for message ID {$providerMessageId}");

            // If this is an opt-out event (unsubscribed, bounced, complained) with recipientReference, record it
            if (in_array($eventType, ['bounced', 'complained', 'unsubscribed'], true) && $recipientReference) {
                $contactHmac = $this->consentService->computeContactHmac($recipientReference);
                $this->consentService->recordProviderOptOut(
                    $tenantId,
                    $channel,
                    $contactHmac,
                    "Provider webhook: {$eventType} ({$providerMessageId})"
                );
            }

            return;
        }

        $wasUncertain = $delivery->isUncertain();

        switch ($eventType) {
            case 'delivered':
                $delivery->markDelivered();
                $this->quotaService->recordDeliveryConfirmed($tenantId, $channel);
                break;

            case 'carrier_accepted':
            case 'sent':
                $this->quotaService->recordBillable($tenantId, $channel);
                break;

            case 'failed':
            case 'undelivered':
            case 'confirmed_failed':
                $delivery->markConfirmedFailed("Provider webhook reported failure: {$eventType}");
                // Section 8C & G5-5: If delivery was uncertain, confirmed_failed now allows fallback!
                if ($wasUncertain && $delivery->reminder_instance_id) {
                    Log::info("Uncertain delivery confirmed failed via webhook; triggering fallback for delivery {$delivery->id}");
                    $this->reminderEngineService->triggerChannelFallback($delivery);
                }
                break;

            case 'bounced':
            case 'complained':
            case 'unsubscribed':
                $delivery->update(['delivery_outcome' => $eventType]);
                // Record opt-out asynchronously (Section 6C, G5-8)
                $contact = $recipientReference ?? $delivery->recipient_reference;
                if ($contact) {
                    $contactHmac = $this->consentService->computeContactHmac($contact);
                    $this->consentService->recordProviderOptOut(
                        $tenantId,
                        $channel,
                        $contactHmac,
                        "Provider webhook: {$eventType} ({$providerMessageId})"
                    );
                }
                break;
        }
    }
}
