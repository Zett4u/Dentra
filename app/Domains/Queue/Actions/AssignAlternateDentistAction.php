<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\QueueAssignmentLog;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\User;
use DomainException;
use Illuminate\Support\Facades\DB;

class AssignAlternateDentistAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Assigns or reassigns an alternate/treating dentist to a queue ticket.
     * Preserves the immutable scheduled_dentist_user_id while updating the active queue assignment.
     */
    public function execute(
        QueueTicket $ticket,
        ?int $newDentistUserId,
        User $actor,
        ?string $reason = null
    ): QueueTicket {
        return DB::transaction(function () use ($ticket, $newDentistUserId, $actor, $reason) {
            $ticket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if (in_array($ticket->status, ['current', 'done', 'cancelled'], true)) {
                throw new DomainException("Cannot reassign a {$ticket->status} queue ticket.");
            }

            $originalDentistUserId = $ticket->dentist_user_id;

            if ($newDentistUserId) {
                $tenant = Tenant::withoutGlobalScopes()->find($ticket->tenant_id);
                $branch = Branch::withoutGlobalScopes()->find($ticket->branch_id);
                $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited') ? $branch->operations_mode : ($tenant?->operations_mode ?? 'team_based');
                $isSoloPractice = ($effectiveMode === 'solo_practice');

                // Validate new dentist profile
                $profile = DentistProfile::withoutGlobalScopes()
                    ->where('tenant_id', $ticket->tenant_id)
                    ->where('user_id', $newDentistUserId)
                    ->where('status', 'active')
                    ->when(! $isSoloPractice, fn ($q) => $q->where('verification_status', 'verified'))
                    ->first();

                if (! $profile) {
                    if ($isSoloPractice) {
                        $profile = DentistProfile::withoutGlobalScopes()->firstOrCreate(
                            [
                                'tenant_id' => $ticket->tenant_id,
                                'user_id' => $newDentistUserId,
                            ],
                            [
                                'license_number' => 'SOLO-PRACTICE',
                                'status' => 'active',
                                'specialization' => 'General Clinical Dentistry',
                                'can_prescribe' => true,
                                'can_supervise' => true,
                                'can_collect_payments' => true,
                                'queue_status' => 'available',
                            ]
                        );
                    } else {
                        throw new DomainException('Selected alternate dentist is not verified or active.');
                    }
                }

                // Validate branch authorization when tenant tracks branches
                $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
                    ->where('tenant_id', $ticket->tenant_id)
                    ->exists();

                if ($tenantTracksBranches) {
                    $branchMember = BranchMembership::where('tenant_id', $ticket->tenant_id)
                        ->where('branch_id', $ticket->branch_id)
                        ->where('user_id', $newDentistUserId)
                        ->where('status', 'active')
                        ->exists();

                    if (! $branchMember) {
                        throw new DomainException('Selected alternate dentist is not authorized for this branch.');
                    }
                }

                if (($profile->queue_status ?? 'available') === 'rest_day') {
                    throw new DomainException('Selected alternate dentist is currently on Rest Day.');
                }

                // If scheduled_dentist_user_id is not yet set, preserve original dentist
                if (empty($ticket->scheduled_dentist_user_id) && $originalDentistUserId) {
                    $ticket->scheduled_dentist_user_id = $originalDentistUserId;
                }

                $ticket->dentist_user_id = $newDentistUserId;

                // If ticket was pending (unassigned), advance to waiting
                if ($ticket->status === 'pending') {
                    $ticket->status = 'waiting';
                }
            } else {
                // Unassign doctor (only permitted for walk-in tickets)
                if (! $ticket->is_walk_in && $ticket->queue_type !== 'walk_in') {
                    throw new DomainException('Scheduled appointments must have an assigned dentist.');
                }

                $ticket->dentist_user_id = null;
                $ticket->status = 'pending';
            }

            $ticket->revision += 1;
            $ticket->save();

            // Record assignment log
            QueueAssignmentLog::create([
                'tenant_id' => $ticket->tenant_id,
                'branch_id' => $ticket->branch_id,
                'queue_ticket_id' => $ticket->id,
                'original_dentist_user_id' => $originalDentistUserId,
                'new_dentist_user_id' => $newDentistUserId,
                'assigned_by_user_id' => $actor->id,
                'reason' => $reason,
                'created_at' => now(),
            ]);

            // Emit real-time queue synchronization event
            $this->calendarChangePublisher->record(
                tenantId: $ticket->tenant_id,
                branchId: $ticket->branch_id,
                changeType: CalendarChangePublisher::QUEUE_DENTIST_ASSIGNED,
                appointmentId: $ticket->appointment_id,
                revision: $ticket->revision,
                changeDate: $ticket->queue_date?->toDateString(),
                dentistUserId: $newDentistUserId,
                queueTicketId: $ticket->id
            );

            return $ticket;
        });
    }
}
