<?php

namespace App\Domains\Appointment\Services;

use App\Context\TenantContext;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use RuntimeException;
use Throwable;

class AppointmentTokenService
{
    public const CONFIRMATION_TOKEN_TTL_HOURS = 48;
    public const TOKEN_TYPE_CONFIRM = 'confirm';
    public const TOKEN_TYPE_RESCHEDULE = 'reschedule';

    /**
     * Calculate token expiration following Legacy V1 business rules and Roadmap S1-07.4.
     * Hard bound: min(now + 48h, appointment_start).
     * If the appointment is already past or at start time, expires immediately (now).
     */
    public function calculateExpiry(Appointment $appointment, ?CarbonImmutable $now = null): CarbonImmutable
    {
        $now = $now ?? CarbonImmutable::now();
        $candidateExpiry = $now->addHours(self::CONFIRMATION_TOKEN_TTL_HOURS);

        $appointmentDateTime = null;
        if ($appointment->scheduled_start_at) {
            $appointmentDateTime = CarbonImmutable::parse($appointment->scheduled_start_at);
        } elseif ($appointment->appointment_day) {
            $appointmentDateTime = CarbonImmutable::parse($appointment->appointment_day)->setTime(17, 0, 0);
        }

        if ($appointmentDateTime && $appointmentDateTime->isBefore($candidateExpiry)) {
            $expiresAt = $appointmentDateTime;
        } else {
            $expiresAt = $candidateExpiry;
        }

        if ($expiresAt->isBefore($now)) {
            $expiresAt = $now;
        }

        return $expiresAt;
    }

    /**
     * Create a cryptographically secure confirmation token for an appointment.
     * Older active confirmation tokens for this appointment are revoked.
     */
    public function createConfirmationToken(Appointment $appointment, ?int $createdByUserId = null): array
    {
        return DB::transaction(function () use ($appointment, $createdByUserId) {
            // Revoke older active confirmation tokens for this appointment
            $this->revokeActiveTokens((int) $appointment->id, self::TOKEN_TYPE_CONFIRM);

            $rawToken = bin2hex(random_bytes(32));
            $tokenHash = hash('sha256', $rawToken);
            $expiresAt = $this->calculateExpiry($appointment);

            $token = AppointmentToken::create([
                'tenant_id' => $appointment->tenant_id,
                'branch_id' => $appointment->branch_id,
                'appointment_id' => $appointment->id,
                'token_hash' => $tokenHash,
                'token_type' => self::TOKEN_TYPE_CONFIRM,
                'expires_at' => $expiresAt,
                'created_by' => $createdByUserId,
            ]);

            return [
                'token_id' => $token->id,
                'raw_token' => $rawToken,
                'expires_at' => $expiresAt->toDateTimeString(),
                'confirmation_url' => url("/confirm-appointment?token={$rawToken}"),
            ];
        });
    }

    /**
     * Create a cryptographically secure reschedule token for an appointment.
     */
    public function createRescheduleToken(Appointment $appointment, ?int $createdByUserId = null): array
    {
        return DB::transaction(function () use ($appointment, $createdByUserId) {
            $this->revokeActiveTokens((int) $appointment->id, self::TOKEN_TYPE_RESCHEDULE);

            $rawToken = bin2hex(random_bytes(32));
            $tokenHash = hash('sha256', $rawToken);
            $expiresAt = $this->calculateExpiry($appointment);

            $token = AppointmentToken::create([
                'tenant_id' => $appointment->tenant_id,
                'branch_id' => $appointment->branch_id,
                'appointment_id' => $appointment->id,
                'token_hash' => $tokenHash,
                'token_type' => self::TOKEN_TYPE_RESCHEDULE,
                'expires_at' => $expiresAt,
                'created_by' => $createdByUserId,
            ]);

            return [
                'token_id' => $token->id,
                'raw_token' => $rawToken,
                'expires_at' => $expiresAt->toDateTimeString(),
                'reschedule_url' => url("/reschedule-appointment?token={$rawToken}"),
            ];
        });
    }

    /**
     * Revoke active unused tokens for an appointment.
     */
    public function revokeActiveTokens(int $appointmentId, ?string $tokenType = null): void
    {
        $query = AppointmentToken::where('appointment_id', $appointmentId)
            ->whereNull('used_at')
            ->whereNull('revoked_at');

        if ($tokenType !== null) {
            $query->where('token_type', $tokenType);
        }

        $query->update(['revoked_at' => CarbonImmutable::now()]);
    }

    /**
     * Validate a raw confirmation token.
     */
    public function validateConfirmationToken(string $rawToken): array
    {
        $rawToken = trim($rawToken);
        if ($rawToken === '') {
            return [
                'valid' => false,
                'error' => 'TOKEN_MISSING',
                'status_code' => 400,
                'message' => 'This confirmation link is invalid or no longer available.',
                'token' => null,
                'appointment' => null,
            ];
        }

        $tokenHash = hash('sha256', $rawToken);
        $token = AppointmentToken::with('tenant')
            ->where('token_hash', $tokenHash)
            ->where('token_type', self::TOKEN_TYPE_CONFIRM)
            ->first();

        if (! $token) {
            return [
                'valid' => false,
                'error' => 'TOKEN_NOT_FOUND',
                'status_code' => 404,
                'message' => 'This confirmation link is invalid or no longer available.',
                'token' => null,
                'appointment' => null,
            ];
        }

        $tenant = $token->tenant;
        $prevContext = TenantContext::current();
        $appointment = null;

        if ($tenant) {
            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: (string) $tenant->slug,
                tenantName: (string) $tenant->name,
                status: (string) $tenant->status,
                userId: 0,
                role: 'guest',
                timezone: $tenant->timezone ?? 'Asia/Manila',
                currency: $tenant->currency ?? 'PHP',
                tenant: $tenant,
            ));

            try {
                $appointment = Appointment::with(['patient', 'dentist', 'branch', 'tenant'])
                    ->where('tenant_id', $token->tenant_id)
                    ->where('id', $token->appointment_id)
                    ->first();
            } finally {
                if ($prevContext !== null) {
                    TenantContext::set($prevContext);
                } else {
                    TenantContext::clear();
                }
            }
        }

        if ($appointment) {
            $token->setRelation('appointment', $appointment);
        }

        if ($token->isRevoked()) {
            return [
                'valid' => false,
                'error' => 'TOKEN_REVOKED',
                'status_code' => 410,
                'message' => 'This confirmation link is no longer available as the appointment was rescheduled or modified.',
                'token' => $token,
                'appointment' => $token->appointment,
            ];
        }

        if ($token->isExpired()) {
            return [
                'valid' => false,
                'error' => 'TOKEN_EXPIRED',
                'status_code' => 410,
                'message' => 'This confirmation link has expired. Please contact the clinic front desk.',
                'token' => $token,
                'appointment' => $token->appointment,
            ];
        }

        if ($token->isUsed()) {
            return [
                'valid' => false,
                'error' => 'TOKEN_ALREADY_USED',
                'status_code' => 409,
                'message' => 'This appointment has already been confirmed.',
                'token' => $token,
                'appointment' => $token->appointment,
            ];
        }

        $appointment = $appointment ?? $token->appointment;
        if (! $appointment) {
            return [
                'valid' => false,
                'error' => 'APPOINTMENT_NOT_FOUND',
                'status_code' => 404,
                'message' => 'The associated appointment could not be located.',
                'token' => $token,
                'appointment' => null,
            ];
        }

        if ($appointment->status === 'cancelled') {
            return [
                'valid' => false,
                'error' => 'APPOINTMENT_CANCELLED',
                'status_code' => 422,
                'message' => 'This appointment has been cancelled.',
                'token' => $token,
                'appointment' => $appointment,
            ];
        }

        if ($appointment->scheduled_start_at && CarbonImmutable::parse($appointment->scheduled_start_at)->isPast()) {
            return [
                'valid' => false,
                'error' => 'APPOINTMENT_ALREADY_STARTED',
                'status_code' => 410,
                'message' => 'This appointment has already passed its scheduled start time and can no longer be confirmed online.',
                'token' => $token,
                'appointment' => $appointment,
            ];
        }

        return [
            'valid' => true,
            'error' => null,
            'status_code' => 200,
            'message' => 'Token is valid.',
            'token' => $token,
            'appointment' => $appointment,
        ];
    }
}
