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
use App\Models\WalkInIntake;
use DomainException;
use Illuminate\Support\Facades\DB;

class MarkQueueNoShowAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher,
        private readonly EntitlementResolver $entitlementResolver
    ) {}

    /**
     * Marks an in-consultation or waiting ticket as no-show and releases the operatory chair.
     * Matches Legacy V1 doctor_revert_visit.php (action_type === 'noshow') rules.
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
                throw new DomainException('Cannot mark a completed visit as no-show.');
            }

            if ($lockedTicket->status === 'cancelled') {
                throw new DomainException('Cannot mark an already cancelled queue ticket as no-show.');
            }

            // Guard against no-showing a visit with active invoices or signed treatments
            if ($lockedTicket->visit_id) {
                $visit = PatientVisit::where('tenant_id', $lockedTicket->tenant_id)
                    ->where('id', $lockedTicket->visit_id)
                    ->lockForUpdate()
                    ->first();

                if ($visit) {
                    if ($visit->status === 'completed') {
                        throw new DomainException('Cannot mark a completed visit as no-show.');
                    }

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
                        throw new DomainException('Cannot mark a visit with finalized invoices or signed clinical procedures as no-show.');
                    }

                    if ($visit->status === 'open') {
                        $visit->update([
                            'status' => 'cancelled',
                            'notes' => trim(($visit->notes ?? '').' [Encounter cancelled: Patient marked no-show]'),
                        ]);
                    }
                }
            }

            // Update linked appointment to no-show
            if ($lockedTicket->appointment_id) {
                $appointment = Appointment::where('tenant_id', $lockedTicket->tenant_id)
                    ->where('id', $lockedTicket->appointment_id)
                    ->lockForUpdate()
                    ->first();

                if ($appointment && ! in_array($appointment->status, ['completed', 'cancelled', 'no_show'], true)) {
                    $fromStatus = (string) $appointment->status;
                    $newRevision = (int) $appointment->revision + 1;
                    $appointment->update([
                        'status' => 'no_show',
                        'revision' => $newRevision,
                    ]);

                    AppointmentStatusHistory::create([
                        'tenant_id' => $lockedTicket->tenant_id,
                        'branch_id' => $lockedTicket->branch_id,
                        'appointment_id' => $appointment->id,
                        'from_status' => $fromStatus,
                        'to_status' => 'no_show',
                        'actor_user_id' => $actor->id,
                        'revision' => $newRevision,
                        'reason_code' => 'NO_SHOW',
                        'notes' => $reason ?? 'Patient marked no-show by doctor from chair session.',
                        'created_at' => now(),
                    ]);

                    app(\App\Domains\Notification\Services\DomainNotificationDispatcher::class)
                        ->dispatchAppointmentEvent($appointment, 'appointment.no_show', (int) $actor->id);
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

            if ($lockedTicket->walk_in_intake_id) {
                WalkInIntake::where('tenant_id', $lockedTicket->tenant_id)
                    ->where('id', $lockedTicket->walk_in_intake_id)
                    ->whereIn('intake_status', ['pending_intake', 'queued'])
                    ->update(['intake_status' => 'cancelled']);
            }

            // Update ticket to cancelled / no_show
            $lockedTicket->update([
                'status' => 'cancelled',
                'cancelled_at' => now(),
                'cancelled_by_user_id' => $actor->id,
                'cancellation_reason' => $reason ?? 'Patient marked no-show in clinic.',
                'completed_time' => now(),
                'revision' => (int) $lockedTicket->revision + 1,
            ]);

            $this->calendarChangePublisher->record(
                tenantId: (int) $lockedTicket->tenant_id,
                branchId: (int) $lockedTicket->branch_id,
                changeType: CalendarChangePublisher::NO_SHOW,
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

