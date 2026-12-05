<?php

namespace App\Domains\Appointment\Services;

use App\Domains\Realtime\Services\RedisPubSubPublisher;
use Illuminate\Support\Facades\DB;

/**
 * Records privacy-minimized calendar change notifications in a transactional outbox.
 *
 * MUST be called inside the same DB transaction as the appointment mutation:
 * the SSE reader can only see the row after COMMIT, and a rollback discards it.
 * The row never contains patient names, contact details or clinical notes.
 */
class CalendarChangePublisher
{
    public const CREATED = 'appointment.created';

    public const RESCHEDULED = 'appointment.rescheduled';

    public const CONFIRMED = 'appointment.confirmed';

    public const CANCELLED = 'appointment.cancelled';

    public const NO_SHOW = 'appointment.no_show';

    public const WALK_IN_REGISTERED = 'walk_in.registered';

    public const QUEUE_TICKET_CREATED = 'queue.ticket_created';

    public const QUEUE_TICKET_CALLED = 'queue.ticket_called';

    public const QUEUE_TICKET_CANCELLED = 'queue.ticket_cancelled';

    public const QUEUE_TICKET_COMPLETED = 'queue.ticket_completed';

    public const VISIT_COMPLETED = 'clinical.visit_completed';

    public const QUEUE_DENTIST_ASSIGNED = 'queue.dentist_assigned';

    public const QUEUE_STATUS_CHANGED = 'queue.status_changed';

    public function record(
        int $tenantId,
        int $branchId,
        string $changeType,
        ?int $appointmentId,
        ?int $revision,
        ?string $previousDate = null,
        ?string $changeDate = null,
        ?int $dentistUserId = null,
        ?int $queueTicketId = null
    ): int {
        $id = (int) DB::table('calendar_change_events')->insertGetId([
            'tenant_id' => $tenantId,
            'branch_id' => $branchId,
            'change_type' => $changeType,
            'appointment_id' => $appointmentId,
            'appointment_revision' => $revision,
            'previous_date' => $previousDate,
            'change_date' => $changeDate,
            'dentist_user_id' => $dentistUserId,
            'queue_ticket_id' => $queueTicketId,
        ]);

        // Notify connected async SSE gateway subscribers strictly after the transaction commits.
        DB::afterCommit(function () use (
            $id, $tenantId, $branchId, $changeType, $appointmentId, $revision, $previousDate, $changeDate, $dentistUserId, $queueTicketId
        ): void {
            RedisPubSubPublisher::publish("dentra:calendar:tenant:{$tenantId}:branch:{$branchId}", [
                'id' => $id,
                'event' => 'calendar.changed',
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'data' => [
                    'event_id' => (string) $id,
                    'change' => $changeType,
                    'appointment_id' => $appointmentId,
                    'revision' => $revision,
                    'previous_date' => $previousDate,
                    'change_date' => $changeDate,
                    'dentist_user_id' => $dentistUserId,
                    'queue_ticket_id' => $queueTicketId,
                ],
            ]);
        });

        return $id;
    }

    /**
     * Delete outbox and idempotency rows older than the retention window.
     */
    public function prune(int $retentionHours): int
    {
        $cutoff = now()->subHours($retentionHours);

        DB::table('appointment_idempotency_keys')->where('created_at', '<', $cutoff)->delete();

        return DB::table('calendar_change_events')->where('created_at', '<', $cutoff)->delete();
    }
}
