<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Branch;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\User;
use Carbon\CarbonImmutable;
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
     * Creates an authorized PatientVisit encounter record and updates DentistChairSession.
     */
    public function execute(
        QueueTicket $ticket,
        int $dentistUserId,
        User $actor
    ): QueueTicket {
        // 1. Verify dentist availability
        $profile = DentistProfile::where('tenant_id', $ticket->tenant_id)
            ->where('user_id', $dentistUserId)
            ->first();

        if ($profile && in_array($profile->queue_status, ['break_time', 'rest_day'], true)) {
            $formattedStatus = ucfirst(str_replace('_', ' ', $profile->queue_status));
            throw new DomainException("Cannot call patient while on {$formattedStatus}.");
        }

        return DB::transaction(function () use ($ticket, $dentistUserId) {
            $ticket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if (! in_array($ticket->status, ['pending', 'waiting'], true)) {
                throw new DomainException("Ticket {$ticket->queue_code} is not eligible to be called (status: {$ticket->status}).");
            }

            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $ticket->tenant_id)
                ->find($ticket->branch_id);
            $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $today = CarbonImmutable::now($timezone)->toDateString();

            // 2. Conclude any previous 'current' ticket for this doctor today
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

                if ($previousCurrent->visit_id) {
                    PatientVisit::where('id', $previousCurrent->visit_id)->update([
                        'status' => 'completed',
                        'completed_at' => now(),
                    ]);
                }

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

            // 3. Reuse any existing open PatientVisit for this ticket/appointment or create a new one
            $appointmentPurpose = $ticket->appointment_id
                ? \App\Models\Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $ticket->tenant_id)
                    ->where('id', $ticket->appointment_id)
                    ->value('purpose')
                : null;
            $scheduledDoctorId = $ticket->scheduled_dentist_user_id ?: ($ticket->dentist_user_id ?: $dentistUserId);

            $visit = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $ticket->tenant_id)
                ->where('branch_id', $ticket->branch_id)
                ->where('patient_id', $ticket->patient_id)
                ->where('status', 'open')
                ->where(function ($q) use ($ticket) {
                    $q->where('queue_ticket_id', $ticket->id);
                    if ($ticket->appointment_id) {
                        $q->orWhere('appointment_id', $ticket->appointment_id);
                    }
                    if ($ticket->visit_id) {
                        $q->orWhere('id', $ticket->visit_id);
                    }
                })
                ->lockForUpdate()
                ->first();

            if ($visit) {
                $visit->update([
                    'doctor_id' => $visit->doctor_id ?: $scheduledDoctorId,
                    'treating_doctor_id' => $dentistUserId,
                    'queue_ticket_id' => $ticket->id,
                    'appointment_id' => $ticket->appointment_id ?: $visit->appointment_id,
                    'chief_complaint' => $visit->chief_complaint ?: ($appointmentPurpose ?: null),
                ]);
            } else {
                $visit = PatientVisit::create([
                    'tenant_id' => $ticket->tenant_id,
                    'branch_id' => $ticket->branch_id,
                    'patient_id' => $ticket->patient_id,
                    'doctor_id' => $scheduledDoctorId,
                    'treating_doctor_id' => $dentistUserId,
                    'appointment_id' => $ticket->appointment_id,
                    'queue_ticket_id' => $ticket->id,
                    'status' => 'open',
                    'visit_type' => $ticket->is_walk_in ? 'walk_in' : ($ticket->queue_type === 'open_time' ? 'open_time' : 'consultation'),
                    'chief_complaint' => $appointmentPurpose ?: null,
                    'started_at' => now(),
                ]);
            }

            // 4. Set this ticket to current and assign to doctor if not yet assigned
            $ticket->dentist_user_id = $dentistUserId;
            $ticket->status = 'current';
            $ticket->started_at = now();
            $ticket->visit_id = $visit->id;
            $ticket->revision += 1;
            $ticket->save();

            // 5. Update Dentist Chair Session
            DentistChairSession::updateOrCreate(
                [
                    'tenant_id' => $ticket->tenant_id,
                    'branch_id' => $ticket->branch_id,
                    'dentist_user_id' => $dentistUserId,
                    'chair_number' => 1,
                ],
                [
                    'status' => 'occupied',
                    'queue_ticket_id' => $ticket->id,
                    'patient_id' => $ticket->patient_id,
                    'visit_id' => $visit->id,
                    'occupied_at' => now(),
                    'released_at' => null,
                ]
            );

            // 6. Emit real-time synchronization event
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
