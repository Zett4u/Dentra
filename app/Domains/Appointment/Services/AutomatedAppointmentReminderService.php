<?php

namespace App\Domains\Appointment\Services;

use App\Context\TenantContext;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Models\Appointment;
use App\Models\NotificationDelivery;
use App\Models\ReminderInstance;
use App\Scopes\TenantScope;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;

class AutomatedAppointmentReminderService
{
    /**
     * Automated reminder milestone intervals (in days before an eligible appointment):
     * - 1 week left: 7 days
     * - 1 day left: 1 day (tomorrow)
     */
    public const MILESTONES = [
        '1_week_left' => 7,
        '1_day_left' => 1,
    ];

    /**
     * Appointment statuses eligible for automated 7-day and 1-day notifications.
     */
    public const ELIGIBLE_STATUSES = [
        'confirmed',
        'pending_confirmation',
    ];

    public function __construct(
        private readonly TransactionalEmailService $emailService,
        private readonly ?AppointmentTokenService $tokenService = null
    ) {}

    /**
     * Evaluate and dispatch automated appointment notifications for upcoming
     * confirmed and pending_confirmation appointments at milestones:
     * - 1 week left (7 days)
     * - 1 day left (1 day / 24 hours)
     *
     * Never dispatches for cancelled, completed, no-show, or stale schedules.
     *
     * @param  CarbonInterface|string|null  $referenceDate  Optional custom date for testing / evaluation
     * @return int Number of automated emails dispatched
     */
    public function evaluateAutomatedReminders($referenceDate = null): int
    {
        if ($referenceDate === null) {
            $lock = Cache::lock('scheduler:automated_appointment_reminders', 300);
            if (! $lock->get()) {
                return 0;
            }

            try {
                return $this->runEvaluation(null);
            } finally {
                $lock->release();
            }
        }

        return $this->runEvaluation($referenceDate);
    }

    private function runEvaluation($referenceDate): int
    {
        $dispatchedCount = 0;

        Appointment::withoutGlobalScope(TenantScope::class)
            ->with([
                'patient' => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
                'dentist',
                'tenant',
                'branch' => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
            ])
            ->whereIn('status', self::ELIGIBLE_STATUSES)
            ->whereNotNull('appointment_day')
            ->chunkById(100, function ($appointments) use ($referenceDate, &$dispatchedCount): void {
                foreach ($appointments as $appointment) {
                    if ($this->processAppointment($appointment, $referenceDate)) {
                        $dispatchedCount++;
                    }
                }
            });

        return $dispatchedCount;
    }

    private function processAppointment(Appointment $appointment, $referenceDate): bool
    {
        $tenant = $appointment->tenant;
        if (! $tenant || $tenant->status !== 'active') {
            return false;
        }

        if (! in_array($appointment->status, self::ELIGIBLE_STATUSES, true)) {
            return false;
        }

        $branch = $appointment->branch;
        $timezone = $branch?->getTimezone() ?? $tenant->timezone ?? 'Asia/Manila';

        $now = $referenceDate
            ? CarbonImmutable::parse($referenceDate, $timezone)->startOfDay()
            : CarbonImmutable::now($timezone)->startOfDay();

        $dayStr = $appointment->appointment_day instanceof \DateTimeInterface
            ? $appointment->appointment_day->format('Y-m-d')
            : substr((string) $appointment->appointment_day, 0, 10);

        $apptDay = CarbonImmutable::parse($dayStr, $timezone)->startOfDay();

        $daysUntil = (int) round($now->diffInDays($apptDay, false));

        // Skip past or non-positive day offsets (future appointments only)
        if ($daysUntil <= 0) {
            return false;
        }

        // Check if $daysUntil matches one of the milestones (7 or 1 day)
        $matchedMilestone = null;
        foreach (self::MILESTONES as $milestoneName => $offsetDays) {
            if ($daysUntil === (int) $offsetDays) {
                $matchedMilestone = $milestoneName;
                break;
            }
        }

        if (! $matchedMilestone) {
            return false;
        }

        $emailStatus = $this->emailService->resolvePatientEmailStatus($appointment->patient);
        $patientEmail = $emailStatus['email'];

        // Deduplication / Idempotency per appointment revision, status, and milestone
        $uniqueKey = "auto_milestone:{$appointment->tenant_id}:{$appointment->id}:v{$appointment->revision}:{$appointment->status}:{$matchedMilestone}:{$apptDay->format('Y-m-d')}";
        $hashedIdempotencyKey = substr(hash('sha256', $uniqueKey), 0, 64);

        $alreadySent = NotificationDelivery::withoutGlobalScope(TenantScope::class)
            ->where('idempotency_key', $hashedIdempotencyKey)
            ->exists();
        if ($alreadySent) {
            return false;
        }

        // Also check ReminderInstance to prevent duplicate dispatches
        $existingInstance = ReminderInstance::withoutGlobalScope(TenantScope::class)
            ->where('appointment_id', $appointment->id)
            ->where('appointment_version', $appointment->revision)
            ->where('rule_id', $matchedMilestone)
            ->whereIn('status', ['completed', 'executing'])
            ->first();

        if ($existingInstance) {
            return false;
        }

        $isPending = $appointment->status === 'pending_confirmation';
        $eventType = $isPending ? 'appointment.confirmation_requested' : 'appointment.reminder';
        $confirmationUrl = null;

        $prevContext = TenantContext::current();
        try {
            TenantContext::set(new TenantContext(
                tenantId: (int) $tenant->id,
                tenantSlug: $tenant->slug ?? 'tenant',
                tenantName: $tenant->name ?? 'Clinic',
                status: $tenant->status ?? 'active',
                userId: 0,
                role: 'system',
                timezone: $timezone,
                currency: $tenant->currency ?? 'PHP',
                tenant: $tenant
            ));

            if ($isPending && $patientEmail && filter_var($patientEmail, FILTER_VALIDATE_EMAIL)) {
                $tokenService = $this->tokenService ?? app(AppointmentTokenService::class);
                $tokenData = $tokenService->createConfirmationToken($appointment, null);
                $confirmationUrl = $tokenData['confirmation_url'] ?? null;
            }

            $delivery = $this->emailService->dispatchAppointmentEmail(
                appointment: $appointment,
                eventType: $eventType,
                actorUserId: null,
                confirmationUrl: $confirmationUrl,
                milestone: $matchedMilestone,
                customIdempotencyKey: $uniqueKey
            );

            if ($delivery) {
                ReminderInstance::withoutGlobalScope(TenantScope::class)->updateOrCreate(
                    [
                        'appointment_id' => $appointment->id,
                        'appointment_version' => $appointment->revision,
                        'rule_id' => $matchedMilestone,
                    ],
                    [
                        'tenant_id' => $appointment->tenant_id,
                        'scheduled_for' => $apptDay,
                        'status' => 'completed',
                        'metadata' => [
                            'milestone' => $matchedMilestone,
                            'appointment_status' => $appointment->status,
                            'event_type' => $eventType,
                            'days_until' => $daysUntil,
                            'recipient_email' => $patientEmail,
                            'delivery_id' => $delivery->id,
                            'delivery_status' => $delivery->status,
                            'error' => $delivery->last_error,
                        ],
                    ]
                );

                return $delivery->status === 'pending';
            }
        } catch (\Throwable $e) {
            Log::warning("Failed to dispatch automated {$matchedMilestone} reminder for appointment #{$appointment->id}: ".$e->getMessage());
        } finally {
            if ($prevContext) {
                TenantContext::set($prevContext);
            } else {
                TenantContext::clear();
            }
        }

        return false;
    }
}
