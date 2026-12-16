<?php

namespace App\Jobs;

use App\Context\TenantContext;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Mail\ClinicTransactionalMail;
use App\Models\Appointment;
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
use Illuminate\Support\Testing\Fakes\MailFake;
use Throwable;

class SendClinicTransactionalEmailJob implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public int $timeout = 30;

    /** Must meet or exceed the 60s failed_retryable lease so claimForDispatch() allows the retry. */
    public function backoff(): int
    {
        return 60;
    }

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
        ?string $queueName = null,
        public readonly ?int $expectedAppointmentRevision = null,
        public readonly ?string $requiredAppointmentStatus = null,
        public readonly ?string $secondaryActionLabel = null,
        public readonly ?string $secondaryActionUrl = null,
        public readonly ?string $secondaryActionNote = null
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
        $claim = NotificationDelivery::claimForDispatch($this->deliveryId, $this->tenantId);
        if (! $claim) {
            return;
        }
        $delivery = $claim['delivery'];
        $claimToken = $claim['claim_token'];

        $tenant = Tenant::withoutGlobalScopes()->find($this->tenantId);
        if (! $tenant) {
            $delivery->markFailedTerminal('Tenant not found for transactional email dispatch.', $claimToken);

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

            if (! filter_var($this->recipientEmail, FILTER_VALIDATE_EMAIL)) {
                $delivery->markFailedTerminal('Invalid recipient email format.', $claimToken);
                $delivery->markConfirmedFailed('Invalid recipient email format.');

                return;
            }

            $requiredStatus = $this->requiredAppointmentStatus
                ?? ($delivery->event_type === 'appointment.reminder' ? 'confirmed' : null);

            // Revalidate appointment status & revision just before dispatch so stale reminders
            // or invalidated notifications never send after cancellation/reschedule.
            if (
                $delivery->resource_type === 'appointment'
                && $delivery->resource_id
                && ($requiredStatus !== null || $this->expectedAppointmentRevision !== null)
            ) {
                $appt = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $this->tenantId)
                    ->find((int) $delivery->resource_id);

                $staleReason = null;
                if (! $appt) {
                    $staleReason = 'Suppressed stale appointment notification: appointment not found.';
                } elseif ($requiredStatus !== null && $appt->status !== $requiredStatus) {
                    $staleReason = "Suppressed stale appointment notification: status is '{$appt->status}', expected '{$requiredStatus}'.";
                } elseif ($this->expectedAppointmentRevision !== null && (int) $appt->revision !== $this->expectedAppointmentRevision) {
                    $staleReason = "Suppressed stale appointment notification: revision {$appt->revision} supersedes {$this->expectedAppointmentRevision}.";
                }

                if ($staleReason !== null) {
                    $delivery->markFailedTerminal($staleReason, $claimToken);

                    return;
                }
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
                    secondaryActionLabel: $this->secondaryActionLabel,
                    secondaryActionUrl: $this->secondaryActionUrl,
                    secondaryActionNote: $this->secondaryActionNote,
                    footerNote: $this->footerNote,
                    replyToEmail: $replyToEmail,
                    replyToName: $identity->replyToName,
                    logoUrl: $logoUrl,
                    clinicAddress: $clinicAddress,
                    clinicPhone: $clinicPhone,
                    tenantId: $this->tenantId,
                    branchId: $this->branchId
                ));

                if ($sentMessage === null && ! (Mail::getFacadeRoot() instanceof MailFake)) {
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
                $sanitizedError = TransactionalEmailService::sanitizeErrorMessage($e->getMessage());
                $delivery->refresh();
                $isPermanent = TransactionalEmailService::isPermanentDeliveryFailure($e);

                if ($isPermanent) {
                    $reason = 'Permanent delivery failure: '.substr($sanitizedError, 0, 180);
                    $delivery->markFailedTerminal($reason, $claimToken);
                    $delivery->markConfirmedFailed($reason);
                    app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                        ->dispatchTerminalDeliveryFailure($delivery, $reason);
                } else {
                    $attempt = max(1, (int) $delivery->attempt_count);
                    $backoffSeconds = min(240, 60 * (2 ** ($attempt - 1)));
                    $isTerminal = $attempt >= $this->tries;
                    // Cushion DB lease (+15s) beyond queue release (+5s) so clinic:process-deliveries cannot steal the retry
                    $delivery->markFailedRetryable(error: $sanitizedError, backoffSeconds: $backoffSeconds + 15, claimToken: $claimToken);

                    if ($isTerminal) {
                        $reason = 'Max delivery attempts exceeded: '.substr($sanitizedError, 0, 180);
                        $delivery->markFailedTerminal($reason, $claimToken);
                        $delivery->markConfirmedFailed($reason);
                        app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                            ->dispatchTerminalDeliveryFailure($delivery, $reason);
                    } elseif ($this->job !== null) {
                        $this->release($backoffSeconds + 5);
                    }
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
            } else {
                TenantContext::clear();
            }
        }
    }
}
