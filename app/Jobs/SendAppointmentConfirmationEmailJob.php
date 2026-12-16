<?php

namespace App\Jobs;

use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Notification\Services\ClinicEmailIdentityResolver;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Mail\AppointmentConfirmationMail;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\NotificationDelivery;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Illuminate\Support\Testing\Fakes\MailFake;
use Throwable;

class SendAppointmentConfirmationEmailJob implements ShouldBeEncrypted, ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public int $timeout = 30;

    public function __construct(
        public readonly int $appointmentId,
        public readonly int $tokenId,
        public readonly string $rawToken,
        public readonly int $tenantId,
        public readonly ?int $deliveryId = null,
        public readonly bool $isReschedule = false,
        public readonly ?string $rawRescheduleToken = null
    ) {
        $this->onQueue('high');
    }

    /** Must be >= the 60s failed_retryable lease set by markFailedRetryable(), or claimForDispatch() refuses the retry. */
    public function backoff(): int
    {
        return 60;
    }

    public function handle(SecurityAuditService $auditService): void
    {
        $tenant = Tenant::find($this->tenantId);
        if (! $tenant) {
            Log::warning("SendAppointmentConfirmationEmailJob: Tenant {$this->tenantId} not found for appointment {$this->appointmentId}.");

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

            $appointment = Appointment::with(['patient', 'branch', 'dentist', 'tenant'])->find($this->appointmentId);
            if (! $appointment) {
                Log::warning("SendAppointmentConfirmationEmailJob: Appointment {$this->appointmentId} not found for tenant {$this->tenantId}.");

                return;
            }

            if ($appointment->status !== 'pending_confirmation') {
                if ($this->deliveryId) {
                    $staleDelivery = NotificationDelivery::withoutGlobalScopes()
                        ->where('tenant_id', $this->tenantId)
                        ->find($this->deliveryId);
                    if ($staleDelivery && $staleDelivery->status === 'pending') {
                        $claim = NotificationDelivery::claimForDispatch((int) $staleDelivery->id, $this->tenantId);
                        if ($claim) {
                            $claim['delivery']->markFailedTerminal(
                                "Suppressed stale confirmation email: appointment status is '{$appointment->status}'.",
                                $claim['claim_token']
                            );
                        }
                    }
                }

                return;
            }

            $token = AppointmentToken::where('id', $this->tokenId)
                ->where('appointment_id', $this->appointmentId)
                ->active()
                ->first();

            if (! $token) {
                Log::info("SendAppointmentConfirmationEmailJob: Token {$this->tokenId} is no longer active for appointment {$this->appointmentId}.");

                return;
            }

            $resolver = app(ClinicEmailIdentityResolver::class);
            $identity = $resolver->resolve(
                tenant: $appointment->tenant,
                branch: $appointment->branch
            );
            $clinicName = $identity->clinicName;

            $patientEmail = app(TransactionalEmailService::class)->resolvePatientEmail($appointment->patient);
            $idempotencyKey = substr(hash('sha256', "confirm_email|{$this->tenantId}|{$appointment->id}|{$token->id}"), 0, 64);

            $delivery = null;
            if ($this->deliveryId) {
                $delivery = NotificationDelivery::withoutGlobalScopes()
                    ->where('tenant_id', $this->tenantId)
                    ->find($this->deliveryId);
            }

            if (! $delivery) {
                $delivery = NotificationDelivery::updateOrCreate(
                    ['idempotency_key' => $idempotencyKey],
                    [
                        'tenant_id' => $this->tenantId,
                        'branch_id' => (int) $appointment->branch_id,
                        'patient_id' => (int) $appointment->patient_id,
                        'channel' => 'email',
                        'event_type' => 'appointment.confirmation_requested',
                        'recipient_reference' => TransactionalEmailService::maskEmail($patientEmail),
                        'subject_summary' => "Please Confirm Your Upcoming Appointment — {$clinicName}",
                        'resource_type' => 'appointment',
                        'resource_id' => (int) $appointment->id,
                        'triggered_by_user_id' => $token->created_by,
                        'status' => 'pending',
                        'attempt_count' => 0,
                    ]
                );
            }

            $claim = NotificationDelivery::claimForDispatch((int) $delivery->id, $this->tenantId);
            if (! $claim) {
                return;
            }
            $delivery = $claim['delivery'];
            $claimToken = $claim['claim_token'];

            if (! $patientEmail || ! filter_var($patientEmail, FILTER_VALIDATE_EMAIL)) {
                $delivery->markFailedTerminal('Patient has no valid email address.', $claimToken);
                $delivery->markConfirmedFailed('Patient has no valid email address.');
                Log::warning("SendAppointmentConfirmationEmailJob: Patient for appointment {$this->appointmentId} has no valid email address.");

                return;
            }

            $replyToEmail = $identity->replyToEmail;
            $rescheduleUrl = $this->rawRescheduleToken
                ? url("/reschedule-appointment?token={$this->rawRescheduleToken}")
                : null;
            $rescheduleExpiresAtLabel = null;
            $reschedulableStatuses = config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']);
            if ($rescheduleUrl === null
                && $appointment->scheduling_type !== 'open_time'
                && in_array((string) $appointment->status, $reschedulableStatuses, true)
            ) {
                $rescheduleTokenData = app(AppointmentTokenService::class)->createRescheduleToken($appointment, $token->created_by);
                $rescheduleUrl = $rescheduleTokenData['reschedule_url'] ?? null;
                $rescheduleExpiresAtLabel = $rescheduleTokenData['expires_at_label'] ?? null;
            }

            try {
                $sent = Mail::to($patientEmail)->send(new AppointmentConfirmationMail(
                    appointment: $appointment,
                    token: $token,
                    rawToken: $this->rawToken,
                    patientEmail: $patientEmail,
                    replyToEmail: $replyToEmail,
                    isReschedule: $this->isReschedule,
                    rescheduleUrl: $rescheduleUrl,
                    rescheduleExpiresAtLabel: $rescheduleExpiresAtLabel
                ));

                if ($sent === null && ! (Mail::getFacadeRoot() instanceof MailFake)) {
                    $delivery->markFailedTerminal('Outbound email blocked by staging recipient safelist.', $claimToken);
                    $delivery->markConfirmedFailed('Outbound email blocked by staging recipient safelist.');

                    return;
                }

                $msgId = ($sent && method_exists($sent, 'getMessageId')) ? $sent->getMessageId() : null;
                if (! $msgId) {
                    $msgId = 'msg_'.Str::lower(Str::random(20));
                }

                $delivery->markSent($claimToken, $msgId);
            } catch (Throwable $e) {
                $sanitizedError = TransactionalEmailService::sanitizeErrorMessage($e->getMessage());
                $delivery->refresh();
                if (TransactionalEmailService::isPermanentDeliveryFailure($e)) {
                    $reason = 'Permanent delivery failure: '.substr($sanitizedError, 0, 180);
                    $delivery->markFailedTerminal($reason, $claimToken);
                    $delivery->markConfirmedFailed($reason);
                    app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                        ->dispatchTerminalDeliveryFailure($delivery, $reason);

                    return;
                }

                $attempt = max(1, (int) $delivery->attempt_count);
                $backoffSeconds = min(240, 60 * (2 ** ($attempt - 1)));
                $isTerminal = $attempt >= 3;
                $delivery->markFailedRetryable($sanitizedError, $backoffSeconds, $claimToken);
                if ($isTerminal) {
                    $reason = 'Max delivery attempts exceeded: '.substr($sanitizedError, 0, 180);
                    $delivery->markFailedTerminal($reason, $claimToken);
                    $delivery->markConfirmedFailed($reason);
                    app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                        ->dispatchTerminalDeliveryFailure($delivery, $reason);

                    return;
                }
                throw $e;
            }

            $auditService->logSecurityEvent(
                actorType: $token->created_by ? 'user' : 'system',
                actorId: (int) ($token->created_by ?? 0),
                action: 'appointment.confirmation_email_dispatched',
                tenantId: $this->tenantId,
                resourceType: 'appointment',
                resourceId: (int) $appointment->id,
                context: [
                    'appointment_id' => $appointment->id,
                    'token_id' => $token->id,
                    'delivery_id' => $delivery->id,
                    'recipient_masked' => TransactionalEmailService::maskEmail($patientEmail),
                    'sender_name' => $identity->senderName,
                ]
            );
        } finally {
            if ($prevContext) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }
    }
}
