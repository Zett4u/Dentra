<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\QueueTicket;
use App\Models\User;
use DomainException;
use Illuminate\Support\Facades\DB;

class CancelQueueTicketAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Cancels an active waiting or pending queue ticket.
     * Matches Legacy V1 cancel_queue_ticket.php rules.
     */
    public function execute(
        QueueTicket $ticket,
        User $actor,
        ?string $reason = null
    ): QueueTicket {
        return DB::transaction(function () use ($ticket, $actor, $reason) {
            $ticket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! in_array($ticket->status, ['pending', 'waiting'], true)) {
                throw new DomainException("Cannot cancel a queue ticket that is already {$ticket->status}.");
            }

            $ticket->update([
                'status' => 'cancelled',
                'cancelled_at' => now(),
                'cancelled_by_user_id' => $actor->id,
                'cancellation_reason' => $reason,
                'revision' => $ticket->revision + 1,
            ]);

            $this->calendarChangePublisher->record(
                tenantId: $ticket->tenant_id,
                branchId: $ticket->branch_id,
                changeType: CalendarChangePublisher::QUEUE_TICKET_CANCELLED,
                appointmentId: $ticket->appointment_id,
                revision: $ticket->revision,
                changeDate: $ticket->queue_date?->toDateString(),
                dentistUserId: $ticket->dentist_user_id,
                queueTicketId: $ticket->id
            );

            return $ticket;
        });
    }
}
