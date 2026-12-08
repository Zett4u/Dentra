<?php

namespace App\Domains\Queue\Actions;

use App\Context\BranchContext;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Queue\Services\QueueNumberService;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\WalkInIntake;
use Carbon\CarbonImmutable;
use DomainException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class CheckInQueueTicketAction
{
    public function __construct(
        private readonly QueueNumberService $queueNumberService,
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Executes the authoritative patient check-in and queue admission workflow.
     * Matches Legacy V1 create_queue_ticket.php while enforcing V2 multi-tenant,
     * concurrency, and data integrity safeguards.
     *
     * @param array{
     *     tenant_id: int,
     *     branch_id: int,
     *     patient_id: int,
     *     dentist_user_id?: ?int,
     *     appointment_id?: ?int,
     *     walk_in_intake_id?: ?int,
     *     is_walk_in?: bool,
     *     queue_type?: string,
     *     idempotency_key?: ?string,
     *     notes?: ?string
     * } $data
     * @return array{ticket: QueueTicket, already_queued: bool, message: string}
     */
    public function execute(array $data, User $actor): array
    {
        $tenantId = (int) $data['tenant_id'];
        $branchId = (int) $data['branch_id'];
        $patientId = (int) $data['patient_id'];
        $dentistUserId = ! empty($data['dentist_user_id']) ? (int) $data['dentist_user_id'] : null;
        $appointmentId = ! empty($data['appointment_id']) ? (int) $data['appointment_id'] : null;
        $walkInIntakeId = ! empty($data['walk_in_intake_id']) ? (int) $data['walk_in_intake_id'] : null;
        $isWalkIn = isset($data['is_walk_in'])
            ? (bool) $data['is_walk_in']
            : (! empty($walkInIntakeId) || empty($appointmentId));
        $queueType = (string) ($data['queue_type'] ?? ($isWalkIn ? 'walk_in' : 'fixed_one_hour'));
        $idempotencyKey = ! empty($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;
        $notes = ! empty($data['notes']) ? trim((string) $data['notes']) : null;

        // 1. Validate Patient & Branch Isolation
        $patient = Patient::where('tenant_id', $tenantId)->find($patientId);
        if (! $patient) {
            throw new DomainException('Patient record not found for this clinic.');
        }

        $branchContext = BranchContext::current();
        $isOrgAdminBypass = $branchContext?->isOrgAdminBypass() ?? false;
        if (! $isOrgAdminBypass) {
            $hasAnyBranchAssignment = PatientBranchAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patientId)
                ->exists();

            if ($hasAnyBranchAssignment) {
                $isAssignedToBranch = PatientBranchAssignment::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('patient_id', $patientId)
                    ->where('branch_id', $branchId)
                    ->exists();

                if (! $isAssignedToBranch) {
                    throw new DomainException('Patient belongs to another clinic branch and cannot be checked in here.');
                }
            }
        }

        return DB::transaction(function () use (
            $tenantId,
            $branchId,
            $patientId,
            $dentistUserId,
            $appointmentId,
            $walkInIntakeId,
            $isWalkIn,
            $queueType,
            $idempotencyKey,
            $notes,
            $actor
        ) {
            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find($branchId);
            $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $today = CarbonImmutable::now($timezone)->toDateString();

            // 2. Idempotency Check
            if ($idempotencyKey) {
                $existingIdempotent = QueueTicket::where('tenant_id', $tenantId)
                    ->where('idempotency_key', $idempotencyKey)
                    ->first();

                if ($existingIdempotent) {
                    if ($existingIdempotent->patient_id !== $patientId ||
                        ($appointmentId && $existingIdempotent->appointment_id !== $appointmentId) ||
                        ($dentistUserId && $existingIdempotent->dentist_user_id !== $dentistUserId)
                    ) {
                        throw ValidationException::withMessages([
                            'idempotency_key' => ['Idempotency key payload mismatch with previously recorded ticket.'],
                        ]);
                    }

                    return [
                        'ticket' => $existingIdempotent,
                        'already_queued' => true,
                        'message' => 'Idempotent replay: Queue ticket already created.',
                    ];
                }
            }

            // 3. Resolve Appointment & Scheduled Dentist
            $appointment = null;
            $scheduledDentistUserId = $dentistUserId;

            if ($appointmentId) {
                $appointment = Appointment::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('id', $appointmentId)
                    ->lockForUpdate()
                    ->first();

                if (! $appointment) {
                    throw new DomainException('Appointment not found or belongs to another branch.');
                }

                if (in_array($appointment->status, ['cancelled', 'completed', 'no_show', 'seated'], true)) {
                    throw new DomainException("Cannot check in an appointment with status '{$appointment->status}'.");
                }

                $scheduledDentistUserId = (int) $appointment->dentist_user_id;

                // If no specific dentist was supplied, default to the appointment's scheduled dentist
                if ($dentistUserId === null) {
                    $dentistUserId = $scheduledDentistUserId;
                }

                // If appointment is open_time, reflect that in queue_type
                if ($appointment->scheduling_type === 'open_time') {
                    $queueType = 'open_time';
                }
            }

            // 4. Validate Dentist Availability (if dentist specified)
            if ($dentistUserId) {
                $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
                $branch = Branch::withoutGlobalScopes()->find($branchId);
                $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited') ? $branch->operations_mode : ($tenant?->operations_mode ?? 'team_based');
                $isSoloPractice = ($effectiveMode === 'solo_practice');

                $targetMembershipRole = strtolower((string) TenantMembership::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('user_id', $dentistUserId)
                    ->where('status', 'active')
                    ->value('role'));

                $allowedRoles = $isSoloPractice ? ['doctor', 'org_owner', 'admin', 'branch_admin'] : ['doctor'];
                if (! in_array($targetMembershipRole, $allowedRoles, true)) {
                    throw new DomainException('Selected user does not hold an active practitioner role in this clinic.');
                }

                if (! DentistProfile::canOperateClinicalWorkflow($tenantId, $dentistUserId, $branchId)) {
                    throw new DomainException('Selected dentist is not verified or active.');
                }

                $dentistProfile = DentistProfile::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('user_id', $dentistUserId)
                    ->where('status', 'active')
                    ->first();

                $dentistQueueStatus = $dentistProfile?->queue_status ?? 'available';
                if ($dentistQueueStatus === 'rest_day') {
                    throw new DomainException('Selected dentist is currently on Rest Day and cannot accept queue check-ins.');
                }
            }

            // 5. Duplicate Active Queue Ticket Protection for Today
            $activeTicket = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $patientId)
                ->where('queue_date', $today)
                ->whereIn('status', ['pending', 'waiting', 'called', 'seated', 'current'])
                ->lockForUpdate()
                ->first();

            if ($activeTicket) {
                $updated = false;

                // If ticket was previously unassigned and dentist is now specified, assign dentist and set waiting
                if ($dentistUserId && empty($activeTicket->dentist_user_id)) {
                    $activeTicket->dentist_user_id = $dentistUserId;
                    $activeTicket->status = 'waiting';
                    $updated = true;
                }

                if ($appointmentId && empty($activeTicket->appointment_id)) {
                    $activeTicket->appointment_id = $appointmentId;
                    $updated = true;
                }

                if ($walkInIntakeId && empty($activeTicket->walk_in_intake_id)) {
                    $activeTicket->walk_in_intake_id = $walkInIntakeId;
                    $updated = true;
                }

                if ($updated) {
                    $activeTicket->revision += 1;
                    $activeTicket->save();

                    $this->calendarChangePublisher->record(
                        tenantId: $tenantId,
                        branchId: $branchId,
                        changeType: CalendarChangePublisher::QUEUE_TICKET_CREATED,
                        appointmentId: $activeTicket->appointment_id,
                        revision: $activeTicket->revision,
                        changeDate: $today,
                        dentistUserId: $activeTicket->dentist_user_id,
                        queueTicketId: $activeTicket->id
                    );
                }

                if ($appointment && $appointment->status !== 'checked_in') {
                    $oldStatus = $appointment->status;
                    $appointment->update([
                        'status' => 'checked_in',
                        'revision' => $appointment->revision + 1,
                    ]);

                    AppointmentStatusHistory::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'appointment_id' => $appointment->id,
                        'from_status' => $oldStatus,
                        'to_status' => 'checked_in',
                        'actor_user_id' => $actor->id,
                        'revision' => $appointment->revision,
                        'reason_code' => 'PATIENT_ARRIVED',
                        'notes' => 'Patient checked in at front desk; linked to existing queue ticket '.$activeTicket->queue_code,
                        'created_at' => now(),
                    ]);

                    app(\App\Domains\Notification\Services\ActionItemService::class)->closeByResource(
                        tenantId: $tenantId,
                        resourceType: 'appointment',
                        resourceId: (int) $appointment->id,
                        terminalStatus: 'completed',
                        actorUserId: (int) $actor->id,
                        note: "Patient checked in (queue {$activeTicket->queue_code}).",
                        itemTypes: ['appointment_confirmation', 'appointment_no_show_followup']
                    );
                }

                return [
                    'ticket' => $activeTicket,
                    'already_queued' => true,
                    'message' => "Patient is already in the queue (Ticket: {$activeTicket->queue_code}).",
                ];
            }

            // 6. Generate Atomic Queue Number & Code
            $numberData = $this->queueNumberService->generateNextNumber(
                $tenantId,
                $branchId,
                $dentistUserId,
                $today
            );

            // 7. Determine initial ticket status (unassigned walk-in = pending, assigned = waiting, or explicit status)
            $initialStatus = ! empty($data['status'])
                ? (string) $data['status']
                : ($dentistUserId ? 'waiting' : 'pending');

            // 8. Create QueueTicket Record
            $ticket = QueueTicket::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'dentist_user_id' => $dentistUserId,
                'scheduled_dentist_user_id' => $scheduledDentistUserId,
                'patient_id' => $patientId,
                'appointment_id' => $appointmentId,
                'walk_in_intake_id' => $walkInIntakeId,
                'queue_date' => $today,
                'queue_number' => $numberData['queue_number'],
                'queue_code' => $numberData['queue_code'],
                'status' => $initialStatus,
                'queue_type' => $queueType,
                'scheduled_start_at' => $appointment?->scheduled_start_at,
                'scheduled_end_at' => $appointment?->scheduled_end_at,
                'is_walk_in' => $isWalkIn,
                'checked_in_by_user_id' => $actor->id,
                'check_in_time' => now(),
                'idempotency_key' => $idempotencyKey,
                'revision' => 1,
                'notes' => $notes,
            ]);

            // 9. Update Appointment status to checked_in (if appointment exists)
            if ($appointment && $appointment->status !== 'checked_in') {
                $oldStatus = $appointment->status;
                $appointment->update([
                    'status' => 'checked_in',
                    'revision' => $appointment->revision + 1,
                ]);

                AppointmentStatusHistory::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'appointment_id' => $appointment->id,
                    'from_status' => $oldStatus,
                    'to_status' => 'checked_in',
                    'actor_user_id' => $actor->id,
                    'revision' => $appointment->revision,
                    'reason_code' => 'PATIENT_ARRIVED',
                    'notes' => 'Patient checked in at front desk; admitted to queue ticket '.$ticket->queue_code,
                    'created_at' => now(),
                ]);

                app(\App\Domains\Notification\Services\ActionItemService::class)->closeByResource(
                    tenantId: $tenantId,
                    resourceType: 'appointment',
                    resourceId: (int) $appointment->id,
                    terminalStatus: 'completed',
                    actorUserId: (int) $actor->id,
                    note: "Patient checked in (queue {$ticket->queue_code}).",
                    itemTypes: ['appointment_confirmation', 'appointment_no_show_followup']
                );
            }

            // 10. Update WalkInIntake status to queued (if walk-in intake exists)
            if ($walkInIntakeId) {
                WalkInIntake::where('tenant_id', $tenantId)
                    ->where('id', $walkInIntakeId)
                    ->where('intake_status', 'pending_intake')
                    ->update([
                        'intake_status' => 'queued',
                        'appointment_id' => $appointmentId,
                    ]);
            }

            // 11. Record Outbox Event for Real-Time Synchronization
            $this->calendarChangePublisher->record(
                tenantId: $tenantId,
                branchId: $branchId,
                changeType: CalendarChangePublisher::QUEUE_TICKET_CREATED,
                appointmentId: $appointmentId,
                revision: $ticket->revision,
                changeDate: $today,
                dentistUserId: $dentistUserId,
                queueTicketId: $ticket->id
            );

            return [
                'ticket' => $ticket,
                'already_queued' => false,
                'message' => "Queue ticket {$ticket->queue_code} created successfully.",
            ];
        });
    }
}
