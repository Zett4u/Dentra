<?php

namespace App\Jobs;

use App\Mail\AppointmentConfirmationMail;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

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
        if (! $patientEmail) {
            Log::warning("SendAppointmentConfirmationEmailJob: Patient for appointment {$this->appointmentId} has no valid email address.");
            return;
        }

        Mail::to($patientEmail)->send(new AppointmentConfirmationMail(
            appointment: $appointment,
            token: $token,
            rawToken: $this->rawToken,
            patientEmail: $patientEmail
        ));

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
                'expires_at' => $token->expires_at?->toIso8601String(),
            ]
        );
    }
}
