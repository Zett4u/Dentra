<?php

namespace App\Jobs;

use App\Mail\ClinicTransactionalMail;
use App\Models\NotificationDelivery;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

class SendClinicTransactionalEmailJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    /**
     * @param  array<string, string>  $details
     */
    public function __construct(
        public readonly int $deliveryId,
        public readonly int $tenantId,
        public readonly string $recipientEmail,
        public readonly string $clinicName,
        public readonly string $branchName,
        public readonly string $emailSubject,
        public readonly string $heading,
        public readonly string $patientFirstName,
        public readonly string $introMessage,
        public readonly array $details = [],
        public readonly ?string $actionLabel = null,
        public readonly ?string $actionUrl = null,
        public readonly ?string $footerNote = null,
        public readonly ?string $replyToEmail = null
    ) {}

    public function handle(SecurityAuditService $auditService): void
    {
        $delivery = NotificationDelivery::where('tenant_id', $this->tenantId)
            ->where('id', $this->deliveryId)
            ->first();

        if (! $delivery) {
            return;
        }

        $claimToken = (string) Str::uuid();
        $delivery->update([
            'status' => 'processing',
            'claim_token' => $claimToken,
            'processing_started_at' => now(),
            'lease_expires_at' => now()->addMinutes(5),
            'attempt_count' => (int) $delivery->attempt_count + 1,
        ]);

        if (! filter_var($this->recipientEmail, FILTER_VALIDATE_EMAIL)) {
            $delivery->markFailedTerminal('Invalid recipient email format.', $claimToken);
            $delivery->markConfirmedFailed('Invalid recipient email format.');

            return;
        }

        try {
            $sentMessage = Mail::to($this->recipientEmail)->send(new ClinicTransactionalMail(
                clinicName: $this->clinicName,
                branchName: $this->branchName,
                emailSubject: $this->emailSubject,
                heading: $this->heading,
                patientFirstName: $this->patientFirstName,
                introMessage: $this->introMessage,
                details: $this->details,
                actionLabel: $this->actionLabel,
                actionUrl: $this->actionUrl,
                footerNote: $this->footerNote,
                replyToEmail: $this->replyToEmail
            ));

            $messageId = null;
            if ($sentMessage && method_exists($sentMessage, 'getMessageId')) {
                $messageId = $sentMessage->getMessageId();
            }
            if (! $messageId) {
                $messageId = 'msg_'.Str::lower(Str::random(20));
            }

            $delivery->markSent($claimToken, $messageId);
            $delivery->markDelivered();

            $auditService->logSecurityEvent(
                actorType: $delivery->triggered_by_user_id ? 'user' : 'system',
                actorId: (int) ($delivery->triggered_by_user_id ?? 0),
                action: 'email.transactional_dispatched',
                tenantId: $this->tenantId,
                resourceType: (string) ($delivery->resource_type ?? 'notification_delivery'),
                resourceId: (int) ($delivery->resource_id ?? $delivery->id),
                context: [
                    'delivery_id' => $delivery->id,
                    'event_type' => $delivery->event_type,
                    'provider_message_id' => $messageId,
                    'status' => 'sent',
                    'delivery_outcome' => 'delivered',
                ]
            );
        } catch (Throwable $e) {
            $sanitizedError = substr(preg_replace('/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/', '[REDACTED_EMAIL]', $e->getMessage()) ?? 'Delivery error', 0, 240);
            $delivery->markFailedRetryable($sanitizedError, 60, $claimToken);

            $auditService->logSecurityEvent(
                actorType: 'system',
                actorId: 0,
                action: 'email.transactional_failed',
                tenantId: $this->tenantId,
                resourceType: (string) ($delivery->resource_type ?? 'notification_delivery'),
                resourceId: (int) ($delivery->resource_id ?? $delivery->id),
                context: [
                    'delivery_id' => $delivery->id,
                    'event_type' => $delivery->event_type,
                    'error' => $sanitizedError,
                ]
            );
        }
    }
}

