<?php

namespace App\Domains\Appointment\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\ReminderInstance;
use App\Models\User;
use App\Models\WalkInIntake;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class AppointmentLifecycleService
{
    public const STATUS_PENDING_CONFIRMATION = 'pending_confirmation';

    public const STATUS_CONFIRMED = 'confirmed';

    public const STATUS_CHECKED_IN = 'checked_in';

    public const STATUS_SEATED = 'seated';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUS_NO_SHOW = 'no_show';

    public const STATUS_NEEDS_RESCHEDULE = 'needs_reschedule';

    public const REASON_PATIENT_REQUEST = 'patient_request';

    public const REASON_PATIENT_ILLNESS = 'patient_illness';

    public const REASON_SCHEDULING_CONFLICT = 'scheduling_conflict';

    public const REASON_CLINIC_RESCHEDULED = 'clinic_rescheduled';

    public const REASON_EMERGENCY = 'emergency';

    public const REASON_OTHER = 'other';

    public const VALID_CANCELLATION_REASONS = [
        self::REASON_PATIENT_REQUEST,
        self::REASON_PATIENT_ILLNESS,
        self::REASON_SCHEDULING_CONFLICT,
        self::REASON_CLINIC_RESCHEDULED,
        self::REASON_EMERGENCY,
        self::REASON_OTHER,
    ];

    /**
     * Authoritative State Transition Matrix:
     * Current Status => Allowed Target Statuses
     */
    public const ALLOWED_TRANSITIONS = [
        self::STATUS_PENDING_CONFIRMATION => [
            self::STATUS_CONFIRMED,
            self::STATUS_CANCELLED,
            self::STATUS_NEEDS_RESCHEDULE,
        ],
        self::STATUS_CONFIRMED => [
            self::STATUS_CANCELLED,
            self::STATUS_NO_SHOW,
            self::STATUS_NEEDS_RESCHEDULE,
        ],
        self::STATUS_NEEDS_RESCHEDULE => [
            self::STATUS_CONFIRMED,
            self::STATUS_CANCELLED,
        ],
        // Terminal and Active Clinical States - blocked in S1-07.3 lifecycle service
        self::STATUS_CANCELLED => [],
        self::STATUS_NO_SHOW => [],
        self::STATUS_CHECKED_IN => [],
        self::STATUS_SEATED => [],
        self::STATUS_COMPLETED => [],
    ];

    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly SecurityAuditService $auditService,
        private readonly CalendarChangePublisher $changePublisher
    ) {}

    /**
     * Transition an appointment to a new status according to state machine rules.
     */
    public function transition(
        int $appointmentId,
        string $targetStatus,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext,
        int $expectedRevision,
        ?string $reasonCode = null,
        ?string $notes = null,
        ?string $idempotencyKey = null
    ): Appointment {
        $tenantId = (int) $tenantContext->getTenantId();

        // 1. Subscription Check (Read-only mode blocks lifecycle transitions)
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            throw new HttpResponseException(response()->json([
                'message' => 'Subscription expired. System is running in read-only mode.',
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
            ], 403));
        }

        // 2. Capability Check
        $requiredCapability = ($targetStatus === self::STATUS_CANCELLED)
            ? 'appointments.cancel'
            : 'appointments.manage_status';

        if (! $this->capabilityResolver->can($actor, $requiredCapability, $tenantContext, $branchContext)) {
            throw new HttpResponseException(response()->json([
                'message' => "Unauthorized: User lacks {$requiredCapability} capability.",
                'error' => 'UNAUTHORIZED_CAPABILITY',
            ], 403));
        }

        // 3. Branch Context Validation
        if (! $branchContext) {
            throw new HttpResponseException(response()->json([
                'message' => 'Branch context is required for appointment lifecycle operations.',
                'error' => 'BRANCH_CONTEXT_REQUIRED',
            ], 403));
        }
        $branchId = (int) $branchContext->getBranchId();

        if (! $branchContext->isOrgAdminBypass()) {
            $actorMembership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->first();

            if (! $actorMembership) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Actor is not assigned to the active branch.',
                    'error' => 'ACTOR_BRANCH_MISMATCH',
                ], 403));
            }
        }

        // 4. Input Target Status Validation
        if (! in_array($targetStatus, [
            self::STATUS_CONFIRMED,
            self::STATUS_CANCELLED,
            self::STATUS_NO_SHOW,
            self::STATUS_NEEDS_RESCHEDULE,
        ], true)) {
            throw new HttpResponseException(response()->json([
                'message' => "Target status '{$targetStatus}' is not supported in this lifecycle.",
                'error' => 'INVALID_TARGET_STATUS',
            ], 422));
        }

        // 5. Cancellation Reason Validation
        if ($targetStatus === self::STATUS_CANCELLED) {
            if (! $reasonCode || ! in_array($reasonCode, self::VALID_CANCELLATION_REASONS, true)) {
                throw new HttpResponseException(response()->json([
                    'message' => 'A valid structured cancellation reason is required.',
                    'error' => 'INVALID_CANCELLATION_REASON',
                    'allowed_reasons' => self::VALID_CANCELLATION_REASONS,
                ], 422));
            }
        }

        // Branch timezone resolution
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        // 6. Transactional State Transition & Concurrency Lock
        return DB::transaction(function () use (
            $tenantId,
            $branchId,
            $appointmentId,
            $targetStatus,
            $expectedRevision,
            $reasonCode,
            $notes,
            $idempotencyKey,
            $actor,
            $timezone
        ) {
            // Bounded idempotency: a retried identical request returns the current state, never re-executes.
            $requestHash = hash('sha256', json_encode([
                'appointment_id' => $appointmentId,
                'target_status' => $targetStatus,
                'expected_revision' => $expectedRevision,
                'reason_code' => $reasonCode,
                'notes' => $notes,
            ]));

            if ($idempotencyKey !== null) {
                $existingKey = DB::table('appointment_idempotency_keys')
                    ->where('tenant_id', $tenantId)
                    ->where('user_id', $actor->id)
                    ->where('idempotency_key', $idempotencyKey)
                    ->lockForUpdate()
                    ->first();

                if ($existingKey) {
                    if ($existingKey->request_hash !== $requestHash || (int) $existingKey->appointment_id !== (int) $appointmentId) {
                        throw new HttpResponseException(response()->json([
                            'message' => 'Idempotency key was already used for a different request.',
                            'error' => 'IDEMPOTENCY_KEY_REUSED',
                        ], 422));
                    }

                    $replayed = Appointment::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
                        ->where('id', $appointmentId)
                        ->firstOrFail();
                    $replayed->setAttribute('idempotent_replay', true);

                    return $replayed;
                }
            }

            // Lock target appointment
            $appointment = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $appointmentId)
                ->lockForUpdate()
                ->first();

            if (! $appointment) {
                // Return 404 to prevent existence leak across tenants
                throw new HttpResponseException(response()->json([
                    'message' => 'Appointment not found in active clinic.',
                    'error' => 'APPOINTMENT_NOT_FOUND',
                ], 404));
            }

            // Verify branch scope
            if ($appointment->branch_id !== $branchId) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Appointment belongs to a different clinic branch.',
                    'error' => 'CROSS_BRANCH_MUTATION_DENIED',
                ], 403));
            }

            // Lock branch & dentist profile to prevent racing with concurrent booking or rescheduling
            $lockedBranch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('id', $branchId)
                ->lockForUpdate()
                ->first();

            $dentistProfile = null;
            if ($appointment->dentist_user_id) {
                $dentistProfile = DentistProfile::where('tenant_id', $tenantId)
                    ->where('user_id', $appointment->dentist_user_id)
                    ->lockForUpdate()
                    ->first();
            }

            // Optimistic Concurrency Check
            if ($appointment->revision !== $expectedRevision) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Appointment has been modified by another user. Please refresh and try again.',
                    'error' => 'STALE_REVISION_CONFLICT',
                    'current_revision' => $appointment->revision,
                    'expected_revision' => $expectedRevision,
                ], 409));
            }

            $fromStatus = $appointment->status;

            // State Machine Guard
            $allowedTargets = self::ALLOWED_TRANSITIONS[$fromStatus] ?? [];
            if (! in_array($targetStatus, $allowedTargets, true)) {
                if (in_array($fromStatus, [self::STATUS_CANCELLED, self::STATUS_NO_SHOW], true)) {
                    throw new HttpResponseException(response()->json([
                        'message' => "Cannot transition appointment from terminal state '{$fromStatus}'.",
                        'error' => 'TERMINAL_STATUS_MUTATION_DENIED',
                    ], 422));
                }

                if (in_array($fromStatus, [self::STATUS_CHECKED_IN, self::STATUS_SEATED, self::STATUS_COMPLETED], true)) {
                    throw new HttpResponseException(response()->json([
                        'message' => "Cannot transition appointment with active clinical state '{$fromStatus}'.",
                        'error' => 'CLINICAL_STATE_IMMUTABLE',
                    ], 422));
                }

                throw new HttpResponseException(response()->json([
                    'message' => "Transition from '{$fromStatus}' to '{$targetStatus}' is not permitted.",
                    'error' => 'INVALID_STATUS_TRANSITION',
                    'current_status' => $fromStatus,
                    'allowed_transitions' => $allowedTargets,
                ], 422));
            }

            // Check if already in target status (idempotency safety)
            if ($fromStatus === $targetStatus) {
                return $appointment;
            }

            // 7a. Special Rules for Cancellation Transition
            if ($targetStatus === self::STATUS_CANCELLED) {
                // If patient physically arrived and has an active walk-in intake, cancellation is blocked
                $hasActiveArrival = WalkInIntake::where('tenant_id', $tenantId)
                    ->where('appointment_id', $appointment->id)
                    ->pending()
                    ->exists();

                if ($hasActiveArrival) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'Cannot cancel appointment: patient has physically arrived and has an active intake record. Cancellation-after-arrival requires clinical administrative review.',
                        'error' => 'ACTIVE_ARRIVAL_CANCELLATION_BLOCKED',
                    ], 422));
                }
            }

            // 7b. Special Rules for No-Show Transition
            if ($targetStatus === self::STATUS_NO_SHOW) {
                $now = CarbonImmutable::now($timezone);
                $apptDayStr = $appointment->appointment_day instanceof \DateTimeInterface
                    ? $appointment->appointment_day->format('Y-m-d')
                    : substr((string) $appointment->appointment_day, 0, 10);
                $apptDay = CarbonImmutable::parse($apptDayStr, $timezone)->startOfDay();
                $today = $now->startOfDay();

                // Must be strictly past date or past start time today
                if ($apptDay->greaterThan($today)) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'Cannot mark upcoming future appointment as no-show.',
                        'error' => 'FUTURE_NO_SHOW_DENIED',
                    ], 422));
                }

                if ($apptDay->equalTo($today)) {
                    if ($appointment->scheduling_type === 'fixed_one_hour') {
                        $startTime = CarbonImmutable::parse($appointment->scheduled_start_at, $timezone);
                        if ($startTime->greaterThan($now)) {
                            throw new HttpResponseException(response()->json([
                                'message' => 'Cannot mark appointment as no-show before scheduled start time.',
                                'error' => 'EARLY_NO_SHOW_DENIED',
                            ], 422));
                        }
                    } else {
                        // Open-Time appointments do not have a fixed time slot; same-day no-show is blocked pending approved clinic closure policy
                        throw new HttpResponseException(response()->json([
                            'message' => 'Same-day Open-Time appointments cannot be marked as no-show during active clinic hours without an approved end-of-day closure policy.',
                            'error' => 'OPEN_TIME_SAME_DAY_NO_SHOW_DENIED',
                        ], 422));
                    }
                }

                // Check physical arrival evidence (either direct appointment link or patient arrival on that day at this branch)
                $hasArrival = WalkInIntake::where('tenant_id', $tenantId)
                    ->where(function ($q) use ($appointment, $apptDayStr, $branchId) {
                        $q->where('appointment_id', $appointment->id)
                            ->orWhere(function ($q2) use ($appointment, $apptDayStr, $branchId) {
                                $q2->where('branch_id', $branchId)
                                    ->where('patient_id', $appointment->patient_id)
                                    ->where('arrival_day', $apptDayStr);
                            });
                    })
                    ->exists();

                if ($hasArrival) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'Cannot mark as no-show: physical arrival evidence exists for this patient on the appointment date.',
                        'error' => 'ARRIVAL_ALREADY_REGISTERED',
                    ], 422));
                }
            }

            // 7c. Revalidate branch/dentist/slot availability atomically before confirming
            if ($targetStatus === self::STATUS_CONFIRMED) {
                if (! $lockedBranch || $lockedBranch->status !== 'active') {
                    throw new HttpResponseException(response()->json([
                        'message' => 'Cannot confirm appointment: branch is inactive or unavailable.',
                        'error' => 'BRANCH_UNAVAILABLE',
                    ], 409));
                }

                $apptDayStr = $appointment->appointment_day instanceof \DateTimeInterface
                    ? $appointment->appointment_day->format('Y-m-d')
                    : substr((string) $appointment->appointment_day, 0, 10);

                if ($lockedBranch->getBlockedDateReason($apptDayStr) !== null) {
                    throw new HttpResponseException(response()->json([
                        'message' => "Cannot confirm appointment: branch '{$lockedBranch->name}' is unavailable on {$apptDayStr}.",
                        'error' => 'BRANCH_DATE_BLOCKED',
                    ], 409));
                }

                if ($dentistProfile && is_array($dentistProfile->leave_dates ?? null) && in_array($apptDayStr, $dentistProfile->leave_dates, true)) {
                    throw new HttpResponseException(response()->json([
                        'message' => 'Cannot confirm appointment: assigned dentist is on leave on this date.',
                        'error' => 'DENTIST_ON_LEAVE',
                    ], 409));
                }

                if (
                    $appointment->scheduling_type === 'fixed_one_hour'
                    && $appointment->scheduled_start_at
                    && $appointment->scheduled_end_at
                    && $appointment->dentist_user_id
                ) {
                    $startStr = $appointment->scheduled_start_at->format('Y-m-d H:i:s');
                    $endStr = $appointment->scheduled_end_at->format('Y-m-d H:i:s');

                    if ($lockedBranch->getMaxAppointmentsPerHour() <= 1) {
                        $hasOverlap = Appointment::where('tenant_id', $tenantId)
                            ->where('dentist_user_id', $appointment->dentist_user_id)
                            ->where('id', '!=', $appointment->id)
                            ->openOrInFlight()
                            ->where('scheduled_start_at', '<', $endStr)
                            ->where('scheduled_end_at', '>', $startStr)
                            ->lockForUpdate()
                            ->exists();

                        if ($hasOverlap) {
                            throw new HttpResponseException(response()->json([
                                'message' => 'Cannot confirm appointment: time slot overlaps an existing booking.',
                                'error' => 'overlapping_appointment',
                            ], 409));
                        }
                    } else {
                        app(BranchCapacityService::class)->lockBranchAndAssertHourlyCapacity(
                            tenantId: $tenantId,
                            branchId: $branchId,
                            startDt: CarbonImmutable::parse($startStr, $timezone),
                            endDt: CarbonImmutable::parse($endStr, $timezone),
                            excludeAppointmentId: (int) $appointment->id
                        );
                    }
                }
            }

            // 8. Apply Mutation
            $newRevision = $appointment->revision + 1;
            $appointment->status = $targetStatus;
            $appointment->revision = $newRevision;

            if ($targetStatus === self::STATUS_CANCELLED) {
                $appointment->cancelled_at = now();
                $appointment->cancelled_by_user_id = $actor->id;
                $formattedReason = $reasonCode;
                if ($notes && trim($notes) !== '') {
                    $formattedReason .= ': '.trim($notes);
                }
                $appointment->cancellation_reason = $formattedReason;
            }

            $appointment->save();

            // Revoke obsolete tokens on confirmed/cancelled/reschedule/no-show; invalidate scheduled reminders when deactivated
            app(AppointmentTokenService::class)->revokeActiveTokens((int) $appointment->id);
            if (in_array($targetStatus, [self::STATUS_CANCELLED, self::STATUS_NO_SHOW, self::STATUS_NEEDS_RESCHEDULE, self::STATUS_COMPLETED], true)) {
                AppointmentRescheduleRequest::where('appointment_id', $appointment->id)
                    ->where('status', AppointmentRescheduleRequest::STATUS_PENDING)
                    ->update([
                        'status' => AppointmentRescheduleRequest::STATUS_CANCELLED,
                        'reviewed_by_user_id' => $actor->id,
                        'reviewed_at' => now(),
                        'rejection_reason' => "Appointment transitioned to {$targetStatus}.",
                    ]);
            }
            if (in_array($targetStatus, [self::STATUS_CANCELLED, self::STATUS_NO_SHOW, self::STATUS_NEEDS_RESCHEDULE], true)) {
                ReminderInstance::withoutGlobalScopes()
                    ->where('appointment_id', $appointment->id)
                    ->where('status', 'scheduled')
                    ->update(['status' => 'invalidated']);
            }

            // 9. Persist Appointment Status History Record
            AppointmentStatusHistory::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'appointment_id' => $appointment->id,
                'from_status' => $fromStatus,
                'to_status' => $targetStatus,
                'actor_user_id' => $actor->id,
                'revision' => $newRevision,
                'reason_code' => $reasonCode,
                'notes' => $notes ? trim($notes) : null,
                'created_at' => now(),
            ]);

            // 10. Structured Security Audit Event (ZERO PHI plaintext)
            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $actor->id,
                action: "appointment.{$targetStatus}",
                tenantId: $tenantId,
                resourceType: 'appointment',
                resourceId: $appointment->id,
                context: [
                    'appointment_id' => $appointment->id,
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'dentist_user_id' => $appointment->dentist_user_id,
                    'patient_id' => $appointment->patient_id,
                    'from_status' => $fromStatus,
                    'to_status' => $targetStatus,
                    'revision' => $newRevision,
                    'reason_code' => $reasonCode,
                ]
            );

            // 11. Transactional Outbox for SSE Broadcast (PHI-free)
            $changeType = match ($targetStatus) {
                self::STATUS_CONFIRMED => CalendarChangePublisher::CONFIRMED,
                self::STATUS_CANCELLED => CalendarChangePublisher::CANCELLED,
                self::STATUS_NO_SHOW => CalendarChangePublisher::NO_SHOW,
                default => 'appointment.status_updated',
            };

            $this->changePublisher->record(
                $tenantId,
                $branchId,
                $changeType,
                (int) $appointment->id,
                $newRevision,
                null,
                $appointment->appointment_day instanceof \DateTimeInterface
                    ? $appointment->appointment_day->format('Y-m-d')
                    : (string) $appointment->appointment_day,
                $appointment->dentist_user_id
            );

            if ($idempotencyKey !== null) {
                DB::table('appointment_idempotency_keys')->insert([
                    'tenant_id' => $tenantId,
                    'user_id' => $actor->id,
                    'idempotency_key' => $idempotencyKey,
                    'appointment_id' => $appointment->id,
                    'request_hash' => $requestHash,
                    'created_at' => now(),
                ]);
            }

            // 12. Post-commit transactional email notifications for Confirmed or Cancelled transitions
            if (in_array($targetStatus, [self::STATUS_CONFIRMED, self::STATUS_CANCELLED], true)) {
                app(\App\Domains\Notification\Services\TransactionalEmailService::class)->dispatchAppointmentEmail(
                    $appointment,
                    "appointment.{$targetStatus}",
                    $actor->id
                );
            }

            if (in_array($targetStatus, [self::STATUS_CONFIRMED, self::STATUS_CANCELLED, self::STATUS_NO_SHOW], true)) {
                app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)->dispatchAppointmentEvent(
                    $appointment,
                    "appointment.{$targetStatus}",
                    $actor->id
                );
            }

            return $appointment;
        }, 3);
    }

    /**
     * Confirm an appointment.
     */
    public function confirm(
        int $appointmentId,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext,
        int $expectedRevision,
        ?string $notes = null,
        ?string $idempotencyKey = null
    ): Appointment {
        return $this->transition(
            $appointmentId,
            self::STATUS_CONFIRMED,
            $actor,
            $tenantContext,
            $branchContext,
            $expectedRevision,
            null,
            $notes,
            $idempotencyKey
        );
    }

    /**
     * Cancel an appointment.
     */
    public function cancel(
        int $appointmentId,
        string $reasonCode,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext,
        int $expectedRevision,
        ?string $notes = null,
        ?string $idempotencyKey = null
    ): Appointment {
        return $this->transition(
            $appointmentId,
            self::STATUS_CANCELLED,
            $actor,
            $tenantContext,
            $branchContext,
            $expectedRevision,
            $reasonCode,
            $notes,
            $idempotencyKey
        );
    }

    /**
     * Mark an appointment as No-Show.
     */
    public function markNoShow(
        int $appointmentId,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext,
        int $expectedRevision,
        ?string $notes = null,
        ?string $idempotencyKey = null
    ): Appointment {
        return $this->transition(
            $appointmentId,
            self::STATUS_NO_SHOW,
            $actor,
            $tenantContext,
            $branchContext,
            $expectedRevision,
            null,
            $notes,
            $idempotencyKey
        );
    }
}
