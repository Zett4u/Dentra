<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Exceptions\ConsentDeniedException;
use App\Domains\Notification\Exceptions\ConsentWithdrawnException;
use App\Models\CommunicationConsent;
use App\Models\CommunicationConsentEvent;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class ConsentService
{
    /**
     * Assert that consent is currently granted for the patient and channel.
     * Enforced at pre-creation and immediately before provider dispatch.
     *
     * @throws ConsentWithdrawnException
     * @throws ConsentDeniedException
     */
    public function assertConsentGranted(int $tenantId, int $patientId, string $channel): void
    {
        $consent = CommunicationConsent::where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('channel', $channel)
            ->first();

        if ($consent) {
            if ($consent->isWithdrawn()) {
                Log::info("Consent check failed: withdrawn for patient {$patientId} on {$channel}", [
                    'tenant_id' => $tenantId,
                    'patient_id' => $patientId,
                    'channel' => $channel,
                ]);
                throw new ConsentWithdrawnException("Communication consent has been withdrawn for patient {$patientId} on channel {$channel}.");
            }

            if ($consent->isDenied()) {
                Log::info("Consent check failed: denied for patient {$patientId} on {$channel}", [
                    'tenant_id' => $tenantId,
                    'patient_id' => $patientId,
                    'channel' => $channel,
                ]);
                throw new ConsentDeniedException("Communication consent is denied for patient {$patientId} on channel {$channel}.");
            }
        }
    }

    /**
     * Record a consent grant atomically updating state and immutable history.
     */
    public function grantConsent(
        int $tenantId,
        int $patientId,
        string $channel,
        string $source = 'staff_recorded',
        ?int $actorUserId = null,
        ?string $evidenceRef = null,
        ?string $contactValue = null
    ): CommunicationConsent {
        $contactHmac = $this->computeContactHmac($contactValue ?? "patient_{$patientId}");
        $now = now();

        return DB::transaction(function () use ($tenantId, $patientId, $channel, $source, $actorUserId, $evidenceRef, $contactHmac, $now) {
            $event = CommunicationConsentEvent::create([
                'tenant_id' => $tenantId,
                'patient_id' => $patientId,
                'channel' => $channel,
                'event_type' => 'granted',
                'source' => $source,
                'actor_user_id' => $actorUserId,
                'contact_hmac' => $contactHmac,
                'evidence_ref' => $evidenceRef,
                'occurred_at' => $now,
                'created_at' => $now,
            ]);

            return CommunicationConsent::updateOrCreate(
                [
                    'tenant_id' => $tenantId,
                    'patient_id' => $patientId,
                    'channel' => $channel,
                ],
                [
                    'status' => 'granted',
                    'contact_hmac' => $contactHmac,
                    'last_event_id' => $event->id,
                ]
            );
        });
    }

    /**
     * Record a consent withdrawal atomically updating state and immutable history.
     */
    public function withdrawConsent(
        int $tenantId,
        int $patientId,
        string $channel,
        string $source = 'patient_portal',
        ?int $actorUserId = null,
        ?string $evidenceRef = null,
        ?string $contactValue = null
    ): CommunicationConsent {
        $contactHmac = $this->computeContactHmac($contactValue ?? "patient_{$patientId}");
        $now = now();

        return DB::transaction(function () use ($tenantId, $patientId, $channel, $source, $actorUserId, $evidenceRef, $contactHmac, $now) {
            $event = CommunicationConsentEvent::create([
                'tenant_id' => $tenantId,
                'patient_id' => $patientId,
                'channel' => $channel,
                'event_type' => 'withdrawn',
                'source' => $source,
                'actor_user_id' => $actorUserId,
                'contact_hmac' => $contactHmac,
                'evidence_ref' => $evidenceRef,
                'occurred_at' => $now,
                'created_at' => $now,
            ]);

            return CommunicationConsent::updateOrCreate(
                [
                    'tenant_id' => $tenantId,
                    'patient_id' => $patientId,
                    'channel' => $channel,
                ],
                [
                    'status' => 'withdrawn',
                    'contact_hmac' => $contactHmac,
                    'last_event_id' => $event->id,
                ]
            );
        });
    }

    /**
     * Process an asynchronous provider opt-out webhook.
     */
    public function recordProviderOptOut(
        int $tenantId,
        string $channel,
        string $contactHmac,
        ?string $evidenceRef = null
    ): ?CommunicationConsent {
        $consent = CommunicationConsent::where('tenant_id', $tenantId)
            ->where('channel', $channel)
            ->where('contact_hmac', $contactHmac)
            ->first();

        $patientId = $consent ? $consent->patient_id : 0;
        $now = now();

        return DB::transaction(function () use ($tenantId, $patientId, $channel, $contactHmac, $evidenceRef, $now, $consent) {
            $event = CommunicationConsentEvent::create([
                'tenant_id' => $tenantId,
                'patient_id' => $patientId,
                'channel' => $channel,
                'event_type' => 'provider_opt_out',
                'source' => 'provider_opt_out',
                'actor_user_id' => null,
                'contact_hmac' => $contactHmac,
                'evidence_ref' => $evidenceRef,
                'occurred_at' => $now,
                'created_at' => $now,
            ]);

            if ($consent) {
                $consent->update([
                    'status' => 'withdrawn',
                    'last_event_id' => $event->id,
                ]);
                return $consent->fresh();
            }

            return null;
        });
    }

    public function computeContactHmac(?string $contactValue): string
    {
        $normalized = trim(strtolower((string) $contactValue));
        return hash_hmac('sha256', $normalized, (string) config('app.key'));
    }
}
