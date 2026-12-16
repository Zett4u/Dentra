<?php

namespace App\Domains\Appointment\Services;

use App\Context\TenantContext;
use App\Models\Appointment;
use App\Models\AppointmentToken;
use App\Models\Branch;
use App\Scopes\TenantScope;
use App\Support\ClinicTimezone;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class AppointmentTokenService
{
    public const CONFIRMATION_TOKEN_TTL_HOURS = 48;

    public const TOKEN_TYPE_CONFIRM = 'confirm';

    public const TOKEN_TYPE_RESCHEDULE = 'reschedule';

    public function resolveBranchTimezone(Appointment $appointment): string
    {
        return ClinicTimezone::resolve($this->resolveBranchSafely($appointment), (int) $appointment->tenant_id);
    }

    public function resolveAppointmentStartInTimezone(Appointment $appointment, ?string $timezone = null): ?CarbonImmutable
    {
        $tz = $timezone ?? $this->resolveBranchTimezone($appointment);

        if ($appointment->scheduled_start_at) {
            $rawStart = $appointment->getRawOriginal('scheduled_start_at');
            if (is_string($rawStart) && trim($rawStart) !== '') {
                return CarbonImmutable::parse($rawStart, $tz);
            }

            return CarbonImmutable::parse($appointment->scheduled_start_at->format('Y-m-d H:i:s'), $tz);
        }

        if ($appointment->appointment_day) {
            $dayStr = $appointment->appointment_day instanceof \DateTimeInterface
                ? $appointment->appointment_day->format('Y-m-d')
                : substr((string) $appointment->appointment_day, 0, 10);

            return CarbonImmutable::parse("{$dayStr} 17:00:00", $tz);
        }

        return null;
    }

    public function resolveRescheduleCutoffMinutes(Appointment $appointment): int
    {
        $configuredCutoff = max(0, (int) config('appointments.reschedule_cutoff_minutes', 0));
        $branchMinAdvance = max(0, (int) ($this->resolveBranchSafely($appointment)?->getMinAdvanceBookingMinutes() ?? 0));

        return max($configuredCutoff, $branchMinAdvance);
    }

    private function resolveBranchSafely(Appointment $appointment): ?Branch
    {
        if ($appointment->relationLoaded('branch')) {
            return $appointment->getRelation('branch');
        }

        if (! $appointment->branch_id || ! $appointment->tenant_id) {
            return null;
        }

        return Branch::withoutGlobalScope(TenantScope::class)
            ->where('tenant_id', (int) $appointment->tenant_id)
            ->find((int) $appointment->branch_id);
    }

    /**
     * Calculate token expiration in UTC (converted back to $now's timezone when explicitly supplied).
     *
     * Confirm tokens: min(now + 48h, appointment_start_in_branch_tz).
     * Reschedule tokens: min(now + reschedule_token_max_days, appointment_start_in_branch_tz - cutoff).
     */
    public function calculateExpiry(
        Appointment $appointment,
        ?CarbonImmutable $now = null,
        string $tokenType = self::TOKEN_TYPE_CONFIRM
    ): CarbonImmutable {
        $branchTimezone = $this->resolveBranchTimezone($appointment);
        $referenceUtc = ($now ?? CarbonImmutable::now('UTC'))->setTimezone('UTC');

        $candidateExpiryUtc = $tokenType === self::TOKEN_TYPE_RESCHEDULE
            ? $referenceUtc->addDays(max(1, (int) config('appointments.reschedule_token_max_days', 30)))
            : $referenceUtc->addHours(self::CONFIRMATION_TOKEN_TTL_HOURS);

        $appointmentBoundUtc = null;
        if ($appointment->scheduling_type === 'open_time') {
            $dayStr = $appointment->appointment_day instanceof \DateTimeInterface
                ? $appointment->appointment_day->format('Y-m-d')
                : substr((string) $appointment->appointment_day, 0, 10);
            if ($dayStr !== '') {
                $appointmentBoundUtc = CarbonImmutable::parse($dayStr, $branchTimezone)->endOfDay()->setTimezone('UTC');
            }
        } else {
            $appointmentStart = $this->resolveAppointmentStartInTimezone($appointment, $branchTimezone);
            if ($appointmentStart !== null) {
                $boundInTz = $tokenType === self::TOKEN_TYPE_RESCHEDULE
                    ? $appointmentStart->subMinutes($this->resolveRescheduleCutoffMinutes($appointment))
                    : $appointmentStart;
                $appointmentBoundUtc = $boundInTz->setTimezone('UTC');
            }
        }

        if ($appointmentBoundUtc !== null && $appointmentBoundUtc->isBefore($candidateExpiryUtc)) {
            $expiresAtUtc = $appointmentBoundUtc;
        } else {
            $expiresAtUtc = $candidateExpiryUtc;
        }

        if ($expiresAtUtc->isBefore($referenceUtc)) {
            $expiresAtUtc = $referenceUtc;
        }

        return $now !== null
            ? $expiresAtUtc->setTimezone($now->getTimezone())
            : $expiresAtUtc;
    }

    /**
     * Create a cryptographically secure confirmation token for an appointment.
     * Older active confirmation tokens for this appointment are revoked.
     */
    public function createConfirmationToken(Appointment $appointment, ?int $createdByUserId = null): array
    {
        return DB::transaction(function () use ($appointment, $createdByUserId) {
            $this->revokeActiveTokens((int) $appointment->id, self::TOKEN_TYPE_CONFIRM, (int) $appointment->tenant_id);

            $rawToken = bin2hex(random_bytes(32));
            $tokenHash = hash('sha256', $rawToken);
            $expiresAtUtc = $this->calculateExpiry($appointment, null, self::TOKEN_TYPE_CONFIRM)->setTimezone('UTC');
            $branchTz = $this->resolveBranchTimezone($appointment);

            $token = AppointmentToken::create([
                'tenant_id' => $appointment->tenant_id,
                'branch_id' => $appointment->branch_id,
                'appointment_id' => $appointment->id,
                'token_hash' => $tokenHash,
                'token_type' => self::TOKEN_TYPE_CONFIRM,
                'expires_at' => $expiresAtUtc,
                'created_by' => $createdByUserId,
            ]);

            return [
                'token_id' => $token->id,
                'raw_token' => $rawToken,
                'expires_at' => $expiresAtUtc->toDateTimeString(),
                'expires_at_label' => $expiresAtUtc->setTimezone($branchTz)->format('M j, Y g:i A'),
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
            $this->revokeActiveTokens((int) $appointment->id, self::TOKEN_TYPE_RESCHEDULE, (int) $appointment->tenant_id);

            $rawToken = bin2hex(random_bytes(32));
            $tokenHash = hash('sha256', $rawToken);
            $expiresAtUtc = $this->calculateExpiry($appointment, null, self::TOKEN_TYPE_RESCHEDULE)->setTimezone('UTC');
            $branchTz = $this->resolveBranchTimezone($appointment);

            $token = AppointmentToken::create([
                'tenant_id' => $appointment->tenant_id,
                'branch_id' => $appointment->branch_id,
                'appointment_id' => $appointment->id,
                'token_hash' => $tokenHash,
                'token_type' => self::TOKEN_TYPE_RESCHEDULE,
                'expires_at' => $expiresAtUtc,
                'created_by' => $createdByUserId,
            ]);

            return [
                'token_id' => $token->id,
                'raw_token' => $rawToken,
                'expires_at' => $expiresAtUtc->toDateTimeString(),
                'expires_at_label' => $expiresAtUtc->setTimezone($branchTz)->format('M j, Y g:i A'),
                'reschedule_url' => url("/reschedule-appointment?token={$rawToken}"),
            ];
        });
    }

    /**
     * Revoke active unused tokens for an appointment.
     */
    public function revokeActiveTokens(int $appointmentId, ?string $tokenType = null, ?int $tenantId = null): void
    {
        $query = AppointmentToken::withoutGlobalScope(TenantScope::class)
            ->where('appointment_id', $appointmentId)
            ->when($tenantId !== null, fn ($q) => $q->where('tenant_id', $tenantId))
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
        return $this->validateTokenByType($rawToken, self::TOKEN_TYPE_CONFIRM);
    }

    /**
     * Validate a raw reschedule token (strictly read-only; never mutates token state).
     */
    public function validateRescheduleToken(string $rawToken): array
    {
        return $this->validateTokenByType($rawToken, self::TOKEN_TYPE_RESCHEDULE);
    }

    /**
     * Shared token validation for confirmation and reschedule public flows.
     */
    private function validateTokenByType(string $rawToken, string $tokenType): array
    {
        $isReschedule = $tokenType === self::TOKEN_TYPE_RESCHEDULE;
        $linkNoun = $isReschedule ? 'reschedule link' : 'confirmation link';

        $rawToken = trim($rawToken);
        if ($rawToken === '') {
            return [
                'valid' => false,
                'error' => 'TOKEN_MISSING',
                'status_code' => 400,
                'message' => "This {$linkNoun} is invalid or no longer available.",
                'token' => null,
                'appointment' => null,
            ];
        }

        $tokenHash = hash('sha256', $rawToken);
        $token = AppointmentToken::with('tenant')
            ->where('token_hash', $tokenHash)
            ->where('token_type', $tokenType)
            ->first();

        if (! $token) {
            return [
                'valid' => false,
                'error' => 'TOKEN_NOT_FOUND',
                'status_code' => 404,
                'message' => "This {$linkNoun} is invalid or no longer available.",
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
                    ->where('branch_id', $token->branch_id)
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

        if ($token->isUsed()) {
            return [
                'valid' => false,
                'error' => 'TOKEN_ALREADY_USED',
                'status_code' => 409,
                'message' => $isReschedule
                    ? 'This reschedule link has already been used for an updated appointment request.'
                    : 'This appointment has already been confirmed.',
                'token' => $token,
                'appointment' => $token->appointment,
            ];
        }

        if ($token->isRevoked()) {
            return [
                'valid' => false,
                'error' => 'TOKEN_REVOKED',
                'status_code' => 410,
                'message' => $isReschedule
                    ? 'This reschedule link is no longer active because the appointment was modified or superseded by a newer link.'
                    : 'This confirmation link is no longer available as the appointment was rescheduled or modified.',
                'token' => $token,
                'appointment' => $token->appointment,
            ];
        }

        if ($token->isExpired()) {
            return [
                'valid' => false,
                'error' => 'TOKEN_EXPIRED',
                'status_code' => 410,
                'message' => $isReschedule
                    ? 'This reschedule link has expired. Please contact the clinic front desk to reschedule.'
                    : 'This confirmation link has expired. Please contact the clinic front desk.',
                'token' => $token,
                'appointment' => $token->appointment,
            ];
        }

        $appointment = $appointment ?? $token->appointment;
        if (! $appointment || ! $appointment->patient || (int) $appointment->patient->tenant_id !== (int) $token->tenant_id) {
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
                'message' => $isReschedule
                    ? 'This appointment has been cancelled and can no longer be rescheduled online.'
                    : 'This appointment has been cancelled.',
                'token' => $token,
                'appointment' => $appointment,
            ];
        }

        if ($isReschedule) {
            $reschedulableStatuses = config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']);
            if (! in_array((string) $appointment->status, $reschedulableStatuses, true)) {
                return [
                    'valid' => false,
                    'error' => 'APPOINTMENT_INVALID_STATE',
                    'status_code' => 422,
                    'message' => 'This appointment can no longer be rescheduled online based on its current status.',
                    'token' => $token,
                    'appointment' => $appointment,
                ];
            }
        }

        $branchTimezone = $this->resolveBranchTimezone($appointment);
        if ($appointment->scheduling_type === 'open_time') {
            $dayStr = $appointment->appointment_day instanceof \DateTimeInterface
                ? $appointment->appointment_day->format('Y-m-d')
                : substr((string) $appointment->appointment_day, 0, 10);
            if ($dayStr !== '' && CarbonImmutable::parse($dayStr, $branchTimezone)->endOfDay()->isPast()) {
                return [
                    'valid' => false,
                    'error' => 'APPOINTMENT_ALREADY_STARTED',
                    'status_code' => 410,
                    'message' => $isReschedule
                        ? 'This appointment date has already passed and can no longer be rescheduled online.'
                        : 'This appointment date has already passed and can no longer be confirmed online.',
                    'token' => $token,
                    'appointment' => $appointment,
                ];
            }
        } else {
            $startInBranchTz = $this->resolveAppointmentStartInTimezone($appointment, $branchTimezone);
            if ($appointment->scheduled_start_at && $startInBranchTz !== null && $startInBranchTz->isPast()) {
                return [
                    'valid' => false,
                    'error' => 'APPOINTMENT_ALREADY_STARTED',
                    'status_code' => 410,
                    'message' => $isReschedule
                        ? 'This appointment has already passed its scheduled start time and can no longer be rescheduled online.'
                        : 'This appointment has already passed its scheduled start time and can no longer be confirmed online.',
                    'token' => $token,
                    'appointment' => $appointment,
                ];
            }

            if ($isReschedule && $startInBranchTz !== null) {
                $cutoffMinutes = $this->resolveRescheduleCutoffMinutes($appointment);
                if ($cutoffMinutes > 0 && CarbonImmutable::now($branchTimezone)->greaterThanOrEqualTo($startInBranchTz->subMinutes($cutoffMinutes))) {
                    return [
                        'valid' => false,
                        'error' => 'RESCHEDULE_CUTOFF_PASSED',
                        'status_code' => 422,
                        'message' => 'The online reschedule window for this appointment has closed. Please contact the clinic front desk.',
                        'token' => $token,
                        'appointment' => $appointment,
                    ];
                }
            }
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
