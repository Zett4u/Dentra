<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\QueueTicket;
use App\Models\User;
use DomainException;
use Illuminate\Support\Facades\DB;

class CallQueuePatientAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Advances a queue ticket to 'current' consultation state for the doctor.
     * Marks any previous 'current' ticket for this doctor as 'done'.
     *
     * In accordance with S1-08 bounded milestone boundaries, actual clinical visit
     * note creation and chair hardware allocation are prepared for S1-09.
     */
    public function execute(
        QueueTicket $ticket,
        int $dentistUserId,
        User $actor
    ): QueueTicket {
        return DB::transaction(function () use ($ticket, $dentistUserId) {
            $ticket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! in_array($ticket->status, ['pending', 'waiting'], true)) {
                throw new DomainException("Ticket {$ticket->queue_code} is not eligible to be called (status: {$ticket->status}).");
            }

            $today = now()->toDateString();

            // 1. Conclude any previous 'current' ticket for this doctor today
            $previousCurrent = QueueTicket::where('tenant_id', $ticket->tenant_id)
                ->where('branch_id', $ticket->branch_id)
                ->where('dentist_user_id', $dentistUserId)
                ->whereDate('queue_date', $today)
                ->where('status', 'current')
                ->lockForUpdate()
                ->first();

            if ($previousCurrent) {
                $previousCurrent->update([
                    'status' => 'done',
                    'completed_time' => now(),
                    'revision' => $previousCurrent->revision + 1,
                ]);

                $this->calendarChangePublisher->record(
                    tenantId: $previousCurrent->tenant_id,
                    branchId: $previousCurrent->branch_id,
                    changeType: CalendarChangePublisher::QUEUE_TICKET_CALLED,
                    appointmentId: $previousCurrent->appointment_id,
                    revision: $previousCurrent->revision,
                    changeDate: $today,
                    dentistUserId: $dentistUserId,
                    queueTicketId: $previousCurrent->id
                );
            }

            // 2. Set this ticket to current and assign to doctor if not yet assigned
            $ticket->dentist_user_id = $dentistUserId;
            $ticket->status = 'current';
            $ticket->started_at = now();
            $ticket->revision += 1;
            $ticket->save();

            // 3. Emit real-time synchronization event
            $this->calendarChangePublisher->record(
                tenantId: $ticket->tenant_id,
                branchId: $ticket->branch_id,
                changeType: CalendarChangePublisher::QUEUE_TICKET_CALLED,
                appointmentId: $ticket->appointment_id,
                revision: $ticket->revision,
                changeDate: $today,
                dentistUserId: $dentistUserId,
                queueTicketId: $ticket->id
            );

            return $ticket;
        });
    }

    /**
     * Claims an unassigned walk-in ticket and moves it into the doctor's waiting queue.
     */
    public function acceptWalkIn(
        QueueTicket $ticket,
        int $dentistUserId,
        User $actor
    ): QueueTicket {
        return DB::transaction(function () use ($ticket, $dentistUserId) {
            $ticket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! in_array($ticket->status, ['pending', 'waiting'], true)) {
                throw new DomainException("Walk-in ticket {$ticket->queue_code} was already claimed or processed.");
            }

            $ticket->dentist_user_id = $dentistUserId;
            $ticket->status = 'waiting';
            $ticket->revision += 1;
            $ticket->save();

            $this->calendarChangePublisher->record(
                tenantId: $ticket->tenant_id,
                branchId: $ticket->branch_id,
                changeType: CalendarChangePublisher::QUEUE_DENTIST_ASSIGNED,
                appointmentId: $ticket->appointment_id,
                revision: $ticket->revision,
                changeDate: $ticket->queue_date?->toDateString(),
                dentistUserId: $dentistUserId,
                queueTicketId: $ticket->id
            );

            return $ticket;
        });
    }
}
