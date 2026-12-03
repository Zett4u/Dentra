<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\DentistChairSession;
use App\Models\Invoice;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use DomainException;
use Illuminate\Support\Facades\DB;

class RevertQueueTicketAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher,
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Reverts an in-consultation ticket back to the waiting queue and releases the chair.
     * Matches Legacy V1 doctor_revert_visit.php (action_type === 'revert') rules.
     */
    public function execute(
        QueueTicket $ticket,
        User $actor,
        ?string $reason = null
    ): QueueTicket {
        $effectiveAccess = $this->entitlementResolver->resolveForTenant((int) $ticket->tenant_id);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            throw new DomainException('SUBSCRIPTION_EXPIRED_READ_ONLY');
        }

        return DB::transaction(function () use ($ticket, $actor, $reason) {
            $lockedTicket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedTicket->status === 'done') {
                throw new DomainException('Cannot revert a completed visit.');
            }

            if (! in_array($lockedTicket->status, ['called', 'seated', 'current'], true)) {
                throw new DomainException("Only a called, seated, or active consultation ticket can be reverted (current status: '{$lockedTicket->status}').");
            }

            // Handle unfinalized PatientVisit
            if ($lockedTicket->visit_id) {
                $visit = PatientVisit::where('tenant_id', $lockedTicket->tenant_id)
                    ->where('id', $lockedTicket->visit_id)
                    ->lockForUpdate()
                    ->first();

                if ($visit) {
                    if ($visit->status === 'completed') {
                        throw new DomainException('Cannot revert a completed visit.');
                    }

                    // Check if invoices or signed clinical treatments exist
                    $hasInvoices = Invoice::where('tenant_id', $lockedTicket->tenant_id)
                        ->where('visit_id', $visit->id)
                        ->whereNotIn('invoice_status', ['void', 'voided'])
                        ->exists();

                    $hasProcedures = VisitTreatmentLedger::where('tenant_id', $lockedTicket->tenant_id)
                        ->where('visit_id', $visit->id)
                        ->where('is_deleted', false)
                        ->whereNotNull('signed_by_user_id')
                        ->exists();

                    if ($hasInvoices || $hasProcedures) {
                        throw new DomainException('Cannot revert a visit with finalized invoices or signed clinical procedures.');
                    }

                    $visit->update([
                        'status' => 'cancelled',
                        'notes' => trim(($visit->notes ?? '').' [Encounter reverted by doctor: '.($reason ?? 'Returned to waiting queue').']'),
                    ]);
                }
            }

            // Revert linked appointment if present
            if ($lockedTicket->appointment_id) {
                $appointment = Appointment::where('tenant_id', $lockedTicket->tenant_id)
                    ->where('id', $lockedTicket->appointment_id)
                    ->lockForUpdate()
                    ->first();

                if ($appointment && in_array($appointment->status, ['seated', 'in_progress'], true)) {
                    $newRevision = (int) $appointment->revision + 1;
                    $appointment->update([
                        'status' => 'checked_in',
                        'revision' => $newRevision,
                    ]);

                    AppointmentStatusHistory::create([
                        'tenant_id' => $lockedTicket->tenant_id,
                        'branch_id' => $lockedTicket->branch_id,
                        'appointment_id' => $appointment->id,
                        'from_status' => 'seated',
                        'to_status' => 'checked_in',
                        'actor_user_id' => $actor->id,
                        'revision' => $newRevision,
                        'reason_code' => 'VISIT_REVERTED',
                        'notes' => $reason ?? 'Doctor returned consultation back to waiting queue.',
                        'created_at' => now(),
                    ]);
                }
            }

            // Clear Dentist Chair Session
            DentistChairSession::where('tenant_id', $lockedTicket->tenant_id)
                ->where('branch_id', $lockedTicket->branch_id)
                ->where(function ($q) use ($lockedTicket) {
                    $q->where('queue_ticket_id', $lockedTicket->id);
                    if ($lockedTicket->visit_id) {
                        $q->orWhere('visit_id', $lockedTicket->visit_id);
                    }
                })
                ->update([
                    'status' => 'available',
                    'released_at' => now(),
                    'queue_ticket_id' => null,
                    'visit_id' => null,
                    'patient_id' => null,
                ]);

            // Restore original scheduled dentist (or unassign unassigned walk-in)
            $restoredDentistId = $lockedTicket->scheduled_dentist_user_id
                ?: ($lockedTicket->is_walk_in ? null : $lockedTicket->dentist_user_id);

            // Revert ticket state to waiting
            $lockedTicket->update([
                'status' => 'waiting',
                'dentist_user_id' => $restoredDentistId,
                'called_at' => null,
                'seated_at' => null,
                'started_at' => null,
                'visit_id' => null,
                'revision' => (int) $lockedTicket->revision + 1,
            ]);

            $this->calendarChangePublisher->record(
                tenantId: (int) $lockedTicket->tenant_id,
                branchId: (int) $lockedTicket->branch_id,
                changeType: CalendarChangePublisher::QUEUE_STATUS_CHANGED,
                appointmentId: $lockedTicket->appointment_id ? (int) $lockedTicket->appointment_id : null,
                revision: (int) $lockedTicket->revision,
                changeDate: $lockedTicket->queue_date?->toDateString(),
                dentistUserId: $lockedTicket->dentist_user_id ? (int) $lockedTicket->dentist_user_id : null,
                queueTicketId: (int) $lockedTicket->id
            );

            return $lockedTicket;
        });
    }
}

