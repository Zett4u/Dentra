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
use Illuminate\Support\Facades\Log;

class AutomatedAppointmentReminderService
{
    /**
     * Automated reminder milestone intervals (in days before the appointment):
     * - 1 week left: 7 days
     * - 3 days left: 3 days
     * - 1 day left: 1 day (tomorrow)
     */
    public const MILESTONES = [
        '1_week_left' => 7,
        '3_days_left' => 3,
        '1_day_left' => 1,
    ];

    public function __construct(
        private readonly TransactionalEmailService $emailService,
        private readonly AppointmentTokenService $tokenService
    ) {}

    /**
     * Evaluate and dispatch automated appointment emails for upcoming appointments at milestones:
     * - 1 week left (7 days)
     * - 3 days left (3 days)
     * - 1 day left (1 day / 24 hours)
     *
     * Dispatches regardless of whether the appointment needs confirmation (status = pending_confirmation)
     * or is already confirmed (status = confirmed).
     *
     * @param  CarbonInterface|string|null  $referenceDate  Optional custom date for testing / evaluation
     * @return int Number of automated emails dispatched
     */
    public function evaluateAutomatedReminders($referenceDate = null): int
    {
        $appointments = Appointment::withoutGlobalScope(TenantScope::class)
            ->with([
                'patient' => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
                'dentist',
                'tenant',
                'branch' => fn ($q) => $q->withoutGlobalScope(TenantScope::class),
            ])
            ->whereIn('status', ['pending_confirmation', 'confirmed', 'needs_reschedule'])
            ->whereNotNull('appointment_day')
            ->get();

        $dispatchedCount = 0;

        foreach ($appointments as $appointment) {
            $tenant = $appointment->tenant;
            if (! $tenant || $tenant->status !== 'active') {
                continue;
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

            // Skip past appointments
            if ($daysUntil < 0) {
                continue;
            }

            // Check if $daysUntil matches one of the milestones (7, 3, or 1 day)
            $matchedMilestone = null;
            foreach (self::MILESTONES as $milestoneName => $offsetDays) {
                if ($daysUntil === (int) $offsetDays) {
                    $matchedMilestone = $milestoneName;
                    break;
                }
            }

            if (! $matchedMilestone) {
                continue;
            }

            $emailStatus = $this->emailService->resolvePatientEmailStatus($appointment->patient);
            $patientEmail = $emailStatus['email'];

            // Deduplication / Idempotency per appointment revision and milestone
            $uniqueKey = "auto_milestone:{$appointment->tenant_id}:{$appointment->id}:v{$appointment->revision}:{$matchedMilestone}:{$apptDay->format('Y-m-d')}";
            $hashedIdempotencyKey = substr(hash('sha256', $uniqueKey), 0, 64);

            $alreadySent = NotificationDelivery::withoutGlobalScope(TenantScope::class)
                ->where('idempotency_key', $hashedIdempotencyKey)
                ->exists();
            if ($alreadySent) {
                continue;
            }

            // Also check ReminderInstance to prevent duplicate dispatches
            $existingInstance = ReminderInstance::withoutGlobalScope(TenantScope::class)
                ->where('appointment_id', $appointment->id)
                ->where('appointment_version', $appointment->revision)
                ->where('rule_id', $matchedMilestone)
                ->whereIn('status', ['completed', 'executing'])
                ->first();

            if ($existingInstance) {
                continue;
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
                    timezone: $timezone,
                    currency: $tenant->currency ?? 'PHP',
                    tenant: $tenant
                ));

                if ($appointment->status === 'pending_confirmation') {
                    $tokenData = $this->tokenService->createConfirmationToken($appointment);
                    $delivery = $this->emailService->dispatchAppointmentEmail(
                        appointment: $appointment,
                        eventType: 'appointment.confirmation_requested',
                        actorUserId: null,
                        confirmationUrl: $tokenData['confirmation_url'] ?? null,
                        milestone: $matchedMilestone,
                        customIdempotencyKey: $uniqueKey
                    );
                } else {
                    $delivery = $this->emailService->dispatchAppointmentEmail(
                        appointment: $appointment,
                        eventType: 'appointment.reminder',
                        actorUserId: null,
                        confirmationUrl: null,
                        milestone: $matchedMilestone,
                        customIdempotencyKey: $uniqueKey
                    );
                }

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
                                'days_until' => $daysUntil,
                                'recipient_email' => $patientEmail,
                                'delivery_id' => $delivery->id,
                                'delivery_status' => $delivery->status,
                                'error' => $delivery->last_error,
                            ],
                        ]
                    );

                    if ($delivery->status === 'pending') {
                        $dispatchedCount++;
                    }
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
        }

        return $dispatchedCount;
    }
}
