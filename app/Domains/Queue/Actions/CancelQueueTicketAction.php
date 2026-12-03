<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\QueueTicket;
use App\Models\User;
use App\Models\WalkInIntake;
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

            if (! in_array($ticket->status, ['pending', 'waiting', 'called'], true)) {
                throw new DomainException("Cannot cancel a queue ticket that is already {$ticket->status}.");
            }

            $ticket->update([
                'status' => 'cancelled',
                'called_at' => null,
                'cancelled_at' => now(),
                'cancelled_by_user_id' => $actor->id,
                'cancellation_reason' => $reason,
                'revision' => $ticket->revision + 1,
            ]);

            if ($ticket->appointment_id) {
                $appointment = Appointment::where('tenant_id', $ticket->tenant_id)
                    ->where('id', $ticket->appointment_id)
                    ->lockForUpdate()
                    ->first();
                if ($appointment && $appointment->status === 'checked_in') {
                    $newApptRev = (int) $appointment->revision + 1;
                    $appointment->update([
                        'status' => 'confirmed',
                        'revision' => $newApptRev,
                    ]);
                    AppointmentStatusHistory::create([
                        'tenant_id' => $ticket->tenant_id,
                        'branch_id' => $ticket->branch_id,
                        'appointment_id' => $appointment->id,
                        'from_status' => 'checked_in',
                        'to_status' => 'confirmed',
                        'actor_user_id' => $actor->id,
                        'revision' => $newApptRev,
                        'reason_code' => 'QUEUE_TICKET_CANCELLED',
                        'notes' => $reason ?: 'Queue ticket cancelled; appointment returned to confirmed state for re-check-in.',
                        'created_at' => now(),
                    ]);
                }
            }

            if ($ticket->walk_in_intake_id) {
                WalkInIntake::where('tenant_id', $ticket->tenant_id)
                    ->where('id', $ticket->walk_in_intake_id)
                    ->whereIn('intake_status', ['pending_intake', 'queued'])
                    ->update(['intake_status' => 'cancelled']);
            }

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
