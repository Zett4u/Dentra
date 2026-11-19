<?php

namespace App\Jobs;

use App\Context\TenantContext;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Mail\AppointmentConfirmationMail;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\NotificationDelivery;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

class SendAppointmentConfirmationEmailJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public function __construct(
        public readonly int $appointmentId,
        public readonly int $tokenId,
        public readonly string $rawToken,
        public readonly int $tenantId
    ) {}

    public function handle(SecurityAuditService $auditService): void
    {
        $tenant = Tenant::find($this->tenantId);
        if (! $tenant) {
            Log::warning("SendAppointmentConfirmationEmailJob: Tenant {$this->tenantId} not found for appointment {$this->appointmentId}.");
            return;
        }

        $prevContext = TenantContext::current();
        TenantContext::set(new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: (string) $tenant->slug,
            tenantName: (string) $tenant->name,
            status: (string) $tenant->status,
            userId: 0,
            role: 'system',
            timezone: $tenant->timezone ?? 'Asia/Manila',
            currency: $tenant->currency ?? 'PHP',
            tenant: $tenant,
        ));

        try {
            $appointment = Appointment::with(['patient', 'dentist', 'tenant', 'branch'])
                ->where('tenant_id', $this->tenantId)
                ->find($this->appointmentId);

            if (! $appointment) {
                Log::warning("SendAppointmentConfirmationEmailJob: Appointment {$this->appointmentId} not found for tenant {$this->tenantId}.");
                return;
            }

            $token = AppointmentToken::where('tenant_id', $this->tenantId)
                ->where('id', $this->tokenId)
                ->first();

            if (! $token || $token->isRevoked() || $token->isUsed() || $token->isExpired()) {
                Log::info("SendAppointmentConfirmationEmailJob: Token {$this->tokenId} is no longer active for appointment {$this->appointmentId}.");
                return;
            }

            $patientEmail = $appointment->patient?->email;
            $clinicName = $appointment->tenant?->name ?? 'Dental Clinic';
            $idempotencyKey = substr(hash('sha256', "confirm_email|{$this->tenantId}|{$appointment->id}|{$token->id}"), 0, 64);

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
                    'status' => 'processing',
                    'attempt_count' => 1,
                    'processing_started_at' => now(),
                ]
            );

            if (! $patientEmail || ! filter_var($patientEmail, FILTER_VALIDATE_EMAIL)) {
                $delivery->markFailedTerminal('Patient has no valid email address.');
                $delivery->markConfirmedFailed('Patient has no valid email address.');
                Log::warning("SendAppointmentConfirmationEmailJob: Patient for appointment {$this->appointmentId} has no valid email address.");
                return;
            }

            $replyToEmail = app(TransactionalEmailService::class)->resolveReplyToEmail($appointment->branch, $appointment->tenant);

            try {
                $sent = Mail::to($patientEmail)->send(new AppointmentConfirmationMail(
                    appointment: $appointment,
                    token: $token,
                    rawToken: $this->rawToken,
                    patientEmail: $patientEmail,
                    replyToEmail: $replyToEmail
                ));

                $msgId = ($sent && method_exists($sent, 'getMessageId')) ? $sent->getMessageId() : null;
                if (! $msgId) {
                    $msgId = 'msg_'.Str::lower(Str::random(20));
                }

                $delivery->markSent(null, $msgId);
                $delivery->markDelivered();
            } catch (Throwable $e) {
                $delivery->markFailedRetryable(substr($e->getMessage(), 0, 240));
                throw $e;
            }

            $auditService->logSecurityEvent(
                actorType: 'system',
                actorId: 0,
                action: 'appointment.confirmation_email_dispatched',
                tenantId: $this->tenantId,
                resourceType: 'appointment',
                resourceId: $appointment->id,
                context: [
                    'appointment_id' => $appointment->id,
                    'token_id' => $token->id,
                    'delivery_id' => $delivery->id,
                    'expires_at' => $token->expires_at?->toIso8601String(),
                ]
            );
        } finally {
            if ($prevContext !== null) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }
    }
}
