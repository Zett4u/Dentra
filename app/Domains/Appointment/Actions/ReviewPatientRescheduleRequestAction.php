<?php

namespace App\Domains\Appointment\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\AppointmentTokenService;
use App\Domains\Notification\Services\ActionItemService;
use App\Domains\Notification\Services\DomainNotificationDispatcher;
use App\Domains\Notification\Services\TransactionalEmailService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\AppointmentRescheduleRequest;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Throwable;

class ReviewPatientRescheduleRequestAction
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly RescheduleAppointmentAction $rescheduleAction,
        private readonly AppointmentTokenService $tokenService,
        private readonly SecurityAuditService $auditService,
        private readonly ActionItemService $actionItemService,
        private readonly TransactionalEmailService $transactionalEmailService,
        private readonly DomainNotificationDispatcher $domainNotificationDispatcher
    ) {}

    /**
     * Clinic-authorized approval of a pending patient reschedule request.
     *
     * Strictly revalidates the requested date, original appointment time, complete duration,
     * minimum 60-minute capacity occupancy, dentist availability, branch hours/breaks/holidays,
     * and patient uniqueness inside DB::transaction(..., 3) using the same deterministic lock order.
     * Preserves the original appointment unchanged if any check fails.
     *
     * @return array{appointment: Appointment, request: AppointmentRescheduleRequest}
     */
    public function approve(
        int $requestId,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext,
        ?string $notes = null
    ): array {
        [$tenantId, $branchId] = $this->authorizeStaffContext($actor, $tenantContext, $branchContext);

        $requestRow = AppointmentRescheduleRequest::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->with(['appointment', 'branch'])
            ->find($requestId);

        if (! $requestRow) {
            $this->fail(404, 'Reschedule request not found in active branch.', 'RESCHEDULE_REQUEST_NOT_FOUND');
        }

        if ($requestRow->status !== AppointmentRescheduleRequest::STATUS_PENDING) {
            $this->fail(409, "Reschedule request has already been {$requestRow->status}.", 'RESCHEDULE_REQUEST_NOT_PENDING');
        }

        $appointment = $requestRow->appointment;
        $branch = $requestRow->branch;
        if (! $appointment || ! $branch) {
            $this->fail(404, 'Associated appointment or branch could not be resolved.', 'APPOINTMENT_NOT_FOUND');
        }

        $timezone = $this->tokenService->resolveBranchTimezone($appointment);
        $isOpenTime = $appointment->scheduling_type === 'open_time';
        $requestedDay = $requestRow->requested_day instanceof \DateTimeInterface
            ? $requestRow->requested_day->format('Y-m-d')
            : substr((string) $requestRow->requested_day, 0, 10);

        $origStartDt = null;
        $targetStartDt = null;
        $actualDuration = null;
        $targetSlotHis = null;

        if (! $isOpenTime) {
            $origStartDt = $this->tokenService->resolveAppointmentStartInTimezone($appointment, $timezone);
            if (! $origStartDt) {
                $this->fail(422, 'Appointment original start time could not be resolved.', 'APPOINTMENT_OPEN_TIME_UNSUPPORTED');
            }

            $actualDuration = max(1, (int) ($appointment->getDurationMinutesResolved() ?? $requestRow->original_duration_minutes ?? 60));

            $rawRequestedStart = $requestRow->getRawOriginal('requested_start_at');
            $targetStartDt = (is_string($rawRequestedStart) && trim($rawRequestedStart) !== '')
                ? CarbonImmutable::parse($rawRequestedStart, $timezone)
                : CarbonImmutable::parse("{$requestedDay} {$origStartDt->format('H:i:s')}", $timezone);
            $targetSlotHis = $targetStartDt->format('H:i:s');
        }

        $windowData = [
            'appointment_day' => $requestedDay,
            'expected_revision' => (int) $requestRow->expected_revision,
        ];
        if (! $isOpenTime) {
            $windowData['selected_slot'] = $targetSlotHis;
            $windowData['duration_minutes'] = $actualDuration;
        }

        $window = $this->rescheduleAction->validateScheduleWindow(
            appointment: $appointment,
            branch: $branch,
            dentistUserId: (int) $appointment->dentist_user_id,
            appointmentDay: $requestedDay,
            data: $windowData,
            isOpenTime: $isOpenTime
        );

        $cleanNotes = $notes !== null && trim($notes) !== '' ? trim($notes) : null;
        $customNote = $isOpenTime
            ? "Approved open-time patient reschedule request #{$requestRow->id}: moved {$requestRow->original_day?->format('Y-m-d')} to {$requestedDay} (Open Time — Visit Anytime)."
                .($cleanNotes ? " Staff note: {$cleanNotes}" : '')
            : "Approved patient reschedule request #{$requestRow->id}: moved {$requestRow->original_day?->format('Y-m-d')} to {$requestedDay} ({$targetStartDt?->format('g:i A')}, {$actualDuration} mins)."
                .($cleanNotes ? " Staff note: {$cleanNotes}" : '');

        $commitData = [
            'appointment_day' => $requestedDay,
            'expected_revision' => (int) $requestRow->expected_revision,
            'approve_to_confirmed' => true,
        ];
        if (! $isOpenTime) {
            $commitData['selected_slot'] = $targetSlotHis;
            $commitData['duration_minutes'] = $actualDuration;
        }

        $updatedAppointment = $this->rescheduleAction->commitReschedule(
            appointment: $appointment,
            branch: $branch,
            sourceBranchId: $branchId,
            dentistUserId: (int) $appointment->dentist_user_id,
            appointmentDay: $requestedDay,
            window: $window,
            data: $commitData,
            actorMeta: [
                'actor_type' => 'user',
                'actor_user_id' => (int) $actor->id,
                'actor_patient_id' => (int) $appointment->patient_id,
                'source' => 'staff_approval',
                'reason_code' => 'patient_reschedule_approved',
                'audit_action' => 'appointment.patient_reschedule_approved',
                'allowed_statuses' => config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']),
                'cancel_pending_requests' => false,
                'custom_note' => $customNote,
            ],
            afterLockedUpdate: function (Appointment $locked) use ($requestRow, $actor, $cleanNotes, $tenantId, $branchId) {
                $lockedRequest = AppointmentRescheduleRequest::where('id', $requestRow->id)
                    ->where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->lockForUpdate()
                    ->first();

                if (! $lockedRequest || $lockedRequest->status !== AppointmentRescheduleRequest::STATUS_PENDING) {
                    $this->fail(409, 'Reschedule request is no longer pending.', 'RESCHEDULE_REQUEST_NOT_PENDING');
                }

                $lockedRequest->update([
                    'status' => AppointmentRescheduleRequest::STATUS_APPROVED,
                    'reviewed_by_user_id' => (int) $actor->id,
                    'reviewed_at' => now(),
                    'rejection_reason' => $cleanNotes,
                ]);

                $this->closeRelatedActionItems($tenantId, $branchId, (int) $locked->id, (int) $actor->id, 'completed', 'Approved patient reschedule request.');
            }
        );

        $freshRequest = $requestRow->fresh();
        $freshAppt = $updatedAppointment->fresh(['patient', 'dentist', 'branch', 'tenant']);

        try {
            $reschedTokenData = $this->tokenService->createRescheduleToken($freshAppt, (int) $actor->id);
            $this->transactionalEmailService->dispatchAppointmentEmail(
                appointment: $freshAppt,
                eventType: 'appointment.confirmed',
                actorUserId: (int) $actor->id,
                customIdempotencyKey: "resched_req_approved:{$tenantId}:{$freshRequest->id}",
                extra: [
                    'previous_schedule' => $isOpenTime
                        ? "{$requestRow->original_day?->format('Y-m-d')} (Open Time — Visit Anytime)"
                        : "{$requestRow->original_day?->format('Y-m-d')} {$origStartDt?->format('g:i A')}",
                    'reschedule_url' => $reschedTokenData['reschedule_url'] ?? null,
                ]
            );
        } catch (Throwable $e) {
            Log::error('Approved reschedule confirmation email dispatch failed post-commit', [
                'appointment_id' => $freshAppt->id,
                'reschedule_request_id' => $freshRequest->id,
                'error' => $e->getMessage(),
            ]);
        }

        try {
            $this->domainNotificationDispatcher->dispatchAppointmentEvent(
                appointment: $freshAppt,
                eventType: 'appointment.rescheduled',
                actorUserId: (int) $actor->id,
                extra: [
                    'source' => 'staff_approval',
                    'reschedule_request_id' => (int) $freshRequest->id,
                ]
            );
        } catch (Throwable $e) {
            Log::error('Approved reschedule notification dispatch failed post-commit', [
                'appointment_id' => $freshAppt->id,
                'reschedule_request_id' => $freshRequest->id,
                'error' => $e->getMessage(),
            ]);
        }

        return [
            'appointment' => $freshAppt,
            'request' => $freshRequest,
        ];
    }

    /**
     * Clinic-authorized rejection of a pending patient reschedule request.
     * Preserves the original appointment unchanged and invites the patient to pick another green date.
     */
    public function reject(
        int $requestId,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext,
        ?string $reason = null
    ): AppointmentRescheduleRequest {
        [$tenantId, $branchId] = $this->authorizeStaffContext($actor, $tenantContext, $branchContext);

        $cleanReason = $reason !== null && trim($reason) !== ''
            ? mb_substr(trim((string) preg_replace('/\s+/', ' ', strip_tags($reason))), 0, 500)
            : 'Requested date is no longer available under clinic schedule rules.';

        /** @var array{request: AppointmentRescheduleRequest, appointment: Appointment} $result */
        $result = DB::transaction(function () use ($requestId, $tenantId, $branchId, $actor, $cleanReason) {
            $requestRow = AppointmentRescheduleRequest::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->find($requestId);

            if (! $requestRow) {
                $this->fail(404, 'Reschedule request not found in active branch.', 'RESCHEDULE_REQUEST_NOT_FOUND');
            }

            if ($requestRow->status !== AppointmentRescheduleRequest::STATUS_PENDING) {
                $this->fail(409, "Reschedule request has already been {$requestRow->status}.", 'RESCHEDULE_REQUEST_NOT_PENDING');
            }

            $appointment = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->lockForUpdate()
                ->find($requestRow->appointment_id);

            if (! $appointment) {
                $this->fail(404, 'Associated appointment not found in active branch.', 'APPOINTMENT_NOT_FOUND');
            }

            $requestRow->update([
                'status' => AppointmentRescheduleRequest::STATUS_REJECTED,
                'reviewed_by_user_id' => (int) $actor->id,
                'reviewed_at' => now(),
                'rejection_reason' => $cleanReason,
            ]);

            $requestedDay = $requestRow->requested_day instanceof \DateTimeInterface
                ? $requestRow->requested_day->format('Y-m-d')
                : substr((string) $requestRow->requested_day, 0, 10);

            AppointmentStatusHistory::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'appointment_id' => (int) $appointment->id,
                'from_status' => (string) $appointment->status,
                'to_status' => (string) $appointment->status,
                'actor_user_id' => (int) $actor->id,
                'actor_type' => 'user',
                'actor_patient_id' => (int) $appointment->patient_id,
                'source' => 'staff_approval',
                'revision' => (int) $appointment->revision,
                'reason_code' => 'patient_reschedule_rejected',
                'notes' => "Declined patient reschedule request #{$requestRow->id} for {$requestedDay}; original appointment preserved. Note: {$cleanReason}",
                'created_at' => now(),
            ]);

            $this->closeRelatedActionItems($tenantId, $branchId, (int) $appointment->id, (int) $actor->id, 'completed', "Declined patient reschedule request: {$cleanReason}");

            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'appointment.patient_reschedule_rejected',
                tenantId: $tenantId,
                resourceType: 'appointment',
                resourceId: (int) $appointment->id,
                context: [
                    'appointment_id' => (int) $appointment->id,
                    'reschedule_request_id' => (int) $requestRow->id,
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'patient_id' => (int) $appointment->patient_id,
                    'requested_day' => $requestedDay,
                ]
            );

            return [
                'request' => $requestRow->fresh(),
                'appointment' => $appointment->fresh(['patient', 'dentist', 'branch', 'tenant']),
            ];
        }, 3);

        $freshAppt = $result['appointment'];
        $freshRequest = $result['request'];
        $timezone = $this->tokenService->resolveBranchTimezone($freshAppt);
        $requestedDayLabel = $freshRequest->requested_day instanceof \DateTimeInterface
            ? CarbonImmutable::parse($freshRequest->requested_day->format('Y-m-d'), $timezone)->format('l, M j, Y')
            : (string) $freshRequest->requested_day;

        try {
            $reschedulable = in_array((string) $freshAppt->status, config('appointments.reschedulable_statuses', ['pending_confirmation', 'confirmed']), true);
            $newTokenData = $reschedulable
                ? $this->tokenService->createRescheduleToken($freshAppt, (int) $actor->id)
                : null;

            $this->transactionalEmailService->dispatchAppointmentEmail(
                appointment: $freshAppt,
                eventType: 'appointment.reschedule_rejected',
                actorUserId: (int) $actor->id,
                customIdempotencyKey: "resched_req_rejected:{$tenantId}:{$freshRequest->id}",
                extra: [
                    'requested_schedule' => $requestedDayLabel,
                    'rejection_reason' => $cleanReason,
                    'reschedule_url' => $newTokenData['reschedule_url'] ?? null,
                ]
            );
        } catch (Throwable $e) {
            Log::error('Rejected reschedule patient email failed post-commit', [
                'appointment_id' => $freshAppt->id,
                'reschedule_request_id' => $freshRequest->id,
                'error' => $e->getMessage(),
            ]);
        }

        return $freshRequest;
    }

    /**
     * @return array{0: int, 1: int}
     */
    private function authorizeStaffContext(User $actor, TenantContext $tenantContext, ?BranchContext $branchContext): array
    {
        $tenantId = (int) $tenantContext->getTenantId();
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            $this->fail(403, 'Subscription expired. System is running in read-only mode.', 'SUBSCRIPTION_EXPIRED_READ_ONLY');
        }

        if (! $branchContext) {
            $this->fail(403, 'Branch context is required for reviewing reschedule requests.', 'BRANCH_CONTEXT_REQUIRED');
        }
        $branchId = (int) $branchContext->getBranchId();

        if (! $this->capabilityResolver->can($actor, 'appointments.reschedule', $tenantContext, $branchContext)
            || ! $this->capabilityResolver->can($actor, 'appointments.manage_status', $tenantContext, $branchContext)) {
            $this->fail(403, 'Unauthorized: User lacks appointment confirmation/reschedule capability.', 'UNAUTHORIZED_CAPABILITY');
        }

        if (! $branchContext->isOrgAdminBypass()) {
            $hasMembership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', (int) $actor->id)
                ->where('status', 'active')
                ->exists();

            if (! $hasMembership) {
                $this->fail(403, 'Actor is not assigned to the active branch.', 'ACTOR_BRANCH_MISMATCH');
            }
        }

        return [$tenantId, $branchId];
    }

    private function closeRelatedActionItems(
        int $tenantId,
        int $branchId,
        int $appointmentId,
        int $actorUserId,
        string $terminalStatus,
        string $note
    ): void {
        $this->actionItemService->closeByResource(
            tenantId: $tenantId,
            resourceType: 'appointment',
            resourceId: $appointmentId,
            terminalStatus: $terminalStatus,
            actorUserId: $actorUserId,
            note: $note,
            itemTypes: ['appointment_reschedule_approval']
        );
    }

    private function fail(int $status, string $message, string $error): never
    {
        throw new HttpResponseException(response()->json([
            'success' => false,
            'message' => $message,
            'error' => $error,
        ], $status));
    }
}
