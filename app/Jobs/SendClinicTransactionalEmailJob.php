<?php

namespace App\Jobs;

use App\Context\TenantContext;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Mail\ClinicTransactionalMail;
use App\Models\NotificationDelivery;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

class SendClinicTransactionalEmailJob implements ShouldBeEncrypted, ShouldQueue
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
        public readonly ?string $replyToEmail = null,
        public readonly ?int $branchId = null,
        public readonly ?string $logoUrl = null,
        public readonly ?string $clinicAddress = null,
        public readonly ?string $clinicPhone = null,
        ?string $queueName = null
    ) {
        if ($queueName) {
            $this->onQueue($queueName);
        } else {
            $this->onQueue($this->resolveQueueFromSubject($emailSubject));
        }
    }

    private function resolveQueueFromSubject(string $subject): string
    {
        $lower = strtolower($subject);
        if (str_contains($lower, 'receipt') || str_contains($lower, 'invoice') || str_contains($lower, 'payment') || str_contains($lower, 'billing')) {
            return 'billing';
        }
        if (str_contains($lower, 'follow-up') || str_contains($lower, 'recall') || str_contains($lower, 'care')) {
            return 'clinical';
        }
        if (str_contains($lower, 'invitation') || str_contains($lower, 'password') || str_contains($lower, 'security')) {
            return 'high';
        }

        return 'notifications';
    }

    public function handle(SecurityAuditService $auditService): void
    {
        $delivery = NotificationDelivery::withoutGlobalScopes()
            ->where('tenant_id', $this->tenantId)
            ->where('id', $this->deliveryId)
            ->first();

        if (! $delivery) {
            return;
        }

        $tenant = Tenant::withoutGlobalScopes()->find($this->tenantId);
        if (! $tenant) {
            $delivery->markFailedTerminal('Tenant not found for transactional email dispatch.', null);

            return;
        }

        $prevContext = TenantContext::current();
        try {
            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: $tenant->slug ?? 'tenant',
                tenantName: $tenant->name ?? 'Clinic',
                status: $tenant->status ?? 'active',
                userId: 0,
                role: 'system',
                timezone: $tenant->timezone ?? 'Asia/Manila',
                currency: $tenant->currency ?? 'PHP',
                tenant: $tenant
            ));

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
                $resolver = app(ClinicEmailIdentityResolver::class);
                $identity = $resolver->resolve(
                    tenant: $tenant,
                    branch: $this->branchId
                );

                $clinicName = $identity->clinicName;
                $branchName = $identity->branchName ?? $this->branchName;
                $replyToEmail = $this->replyToEmail ?: $identity->replyToEmail;
                $logoUrl = $this->logoUrl ?: $identity->logoUrl;
                $clinicAddress = $this->clinicAddress ?: $identity->clinicAddress;
                $clinicPhone = $this->clinicPhone ?: $identity->clinicPhone;

                $sentMessage = Mail::to($this->recipientEmail)->send(new ClinicTransactionalMail(
                    clinicName: $clinicName,
                    branchName: $branchName,
                    emailSubject: $this->emailSubject,
                    heading: $this->heading,
                    patientFirstName: $this->patientFirstName,
                    introMessage: $this->introMessage,
                    details: $this->details,
                    actionLabel: $this->actionLabel,
                    actionUrl: $this->actionUrl,
                    footerNote: $this->footerNote,
                    replyToEmail: $replyToEmail,
                    replyToName: $identity->replyToName,
                    logoUrl: $logoUrl,
                    clinicAddress: $clinicAddress,
                    clinicPhone: $clinicPhone,
                    tenantId: $this->tenantId,
                    branchId: $this->branchId
                ));

                if ($sentMessage === null && ! (Mail::getFacadeRoot() instanceof \Illuminate\Support\Testing\Fakes\MailFake)) {
                    $delivery->markFailedTerminal('Outbound email blocked by staging recipient safelist.', $claimToken);
                    $delivery->markConfirmedFailed('Outbound email blocked by staging recipient safelist.');

                    return;
                }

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
                        'recipient_masked' => $delivery->recipient_reference,
                        'channel' => 'email',
                        'message_id' => $messageId,
                    ]
                );
            } catch (Throwable $e) {
                $sanitizedError = substr(preg_replace('/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/', '[REDACTED_EMAIL]', $e->getMessage()) ?? 'Delivery error', 0, 240);
                $isTerminal = $delivery->attempt_count >= 3;
                $delivery->markFailedRetryable(error: $sanitizedError, backoffSeconds: 60, claimToken: $claimToken);

                if ($isTerminal) {
                    $delivery->markFailedTerminal('Max delivery attempts exceeded: '.substr($sanitizedError, 0, 180), $claimToken);
                }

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
        } finally {
            if ($prevContext) {
                TenantContext::set($prevContext);
            }
        }
    }
}
