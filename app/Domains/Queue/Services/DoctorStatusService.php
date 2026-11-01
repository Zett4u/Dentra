<?php

namespace App\Domains\Queue\Services;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\DentistProfile;
use App\Models\DentistStatusLog;
use App\Models\QueueTicket;
use App\Models\User;
use DomainException;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class DoctorStatusService
{
    public const VALID_STATUSES = [
        'available',
        'idle',
        'break_time',
        'rest_day',
    ];

    public const ALLOWED_TRANSITIONS = [
        'available' => ['idle', 'break_time', 'rest_day'],
        'idle' => ['available', 'break_time', 'rest_day'],
        'break_time' => ['available', 'idle'],
        'rest_day' => ['available'],
    ];

    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Updates doctor availability status and applies safe queue lifecycle transitions.
     *
     * @throws DomainException
     * @throws InvalidArgumentException
     */
    public function updateStatus(
        int $tenantId,
        int $branchId,
        int $dentistUserId,
        string $newStatus,
        User $actor,
        ?string $notes = null
    ): array {
        if (! in_array($newStatus, self::VALID_STATUSES, true)) {
            throw new InvalidArgumentException("Invalid status option: [{$newStatus}].");
        }

        return DB::transaction(function () use ($tenantId, $branchId, $dentistUserId, $newStatus, $actor, $notes) {
            $profile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->lockForUpdate()
                ->first();

            if (! $profile) {
                throw new DomainException('Dentist profile not found or inactive.');
            }

            $oldStatus = $profile->queue_status ?? 'available';

            if ($oldStatus === $newStatus) {
                return [
                    'dentist_user_id' => $dentistUserId,
                    'old_status' => $oldStatus,
                    'new_status' => $newStatus,
                    'message' => 'Status unchanged.',
                ];
            }

            $allowed = self::ALLOWED_TRANSITIONS[$oldStatus] ?? [];
            if (! in_array($newStatus, $allowed, true)) {
                throw new DomainException("Cannot transition status from '{$oldStatus}' to '{$newStatus}'.");
            }

            $today = now()->toDateString();

            // 1. Clinical safety validation: Block Rest Day if active consultation exists
            if ($newStatus === 'rest_day') {
                $hasActiveConsultation = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->whereDate('queue_date', $today)
                    ->where('status', 'current')
                    ->exists();

                if ($hasActiveConsultation) {
                    throw new DomainException('Cannot set Rest Day. Doctor currently has an active consultation.');
                }
            }

            // 2. Safety Improvement: When transitioning to break_time or idle,
            // DO NOT delete clinical visits. Safely pause/revert active current ticket to waiting.
            if (in_array($newStatus, ['break_time', 'idle'], true)) {
                $currentTickets = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->whereDate('queue_date', $today)
                    ->where('status', 'current')
                    ->lockForUpdate()
                    ->get();

                foreach ($currentTickets as $ticket) {
                    $ticket->update([
                        'status' => 'waiting',
                        'started_at' => null,
                        'notes' => trim(($ticket->notes ?? '')." [Paused: Doctor transitioned to {$newStatus}]"),
                        'revision' => $ticket->revision + 1,
                    ]);

                    $this->calendarChangePublisher->record(
                        tenantId: $tenantId,
                        branchId: $branchId,
                        changeType: CalendarChangePublisher::QUEUE_TICKET_CALLED,
                        appointmentId: $ticket->appointment_id,
                        revision: $ticket->revision,
                        changeDate: $today,
                        dentistUserId: $dentistUserId,
                        queueTicketId: $ticket->id
                    );
                }
            }

            // 3. Persist new status
            $profile->update([
                'queue_status' => $newStatus,
            ]);

            // 4. Record audit log
            DentistStatusLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'dentist_user_id' => $dentistUserId,
                'old_status' => $oldStatus,
                'new_status' => $newStatus,
                'changed_by_user_id' => $actor->id,
                'notes' => $notes,
                'created_at' => now(),
            ]);

            // 5. Publish real-time queue status change notification via outbox
            $this->calendarChangePublisher->record(
                tenantId: $tenantId,
                branchId: $branchId,
                changeType: CalendarChangePublisher::QUEUE_STATUS_CHANGED,
                appointmentId: null,
                revision: null,
                changeDate: $today,
                dentistUserId: $dentistUserId,
                queueTicketId: null
            );

            return [
                'dentist_user_id' => $dentistUserId,
                'old_status' => $oldStatus,
                'new_status' => $newStatus,
                'message' => 'Doctor status updated to '.ucfirst(str_replace('_', ' ', $newStatus)),
            ];
        });
    }
}
