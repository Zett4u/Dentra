<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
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
     * Calls a patient and promotes the ticket directly to active consultation ('current' / Now Serving),
     * opening or linking a single PatientVisit and occupying the dental chair.
     */
    public function execute(
        QueueTicket $ticket,
        int $dentistUserId,
        User $actor
    ): QueueTicket {
        $this->assertVerifiedAvailablePractitioner($ticket->tenant_id, $ticket->branch_id, $dentistUserId);

        return DB::transaction(function () use ($ticket, $dentistUserId, $actor) {
            $ticket = QueueTicket::where('id', $ticket->id)
                ->where('tenant_id', $ticket->tenant_id)
                ->lockForUpdate()
                ->firstOrFail();

            if ($ticket->status === 'current' && (int) $ticket->dentist_user_id === $dentistUserId && $ticket->visit_id) {
                return $ticket;
            }

            if (in_array($ticket->status, ['called', 'seated', 'current'], true) && $ticket->dentist_user_id && (int) $ticket->dentist_user_id !== $dentistUserId) {
                throw new DomainException("Ticket {$ticket->queue_code} is already in consultation with another dentist.");
            }

            if (! in_array($ticket->status, ['pending', 'waiting', 'called', 'seated'], true)) {
                throw new DomainException("Ticket {$ticket->queue_code} is not eligible to be called (status: {$ticket->status}).");
            }

            $today = $this->resolveBranchToday((int) $ticket->tenant_id, (int) $ticket->branch_id);
            $this->assertNoOtherActiveConsultationToday($ticket, $today);

            // Conclude any open 'current' consultation previously held by this dentist
            $previousCurrentTickets = QueueTicket::where('tenant_id', $ticket->tenant_id)
                ->where('branch_id', $ticket->branch_id)
                ->where('dentist_user_id', $dentistUserId)
                ->where('status', 'current')
                ->where('id', '!=', $ticket->id)
                ->lockForUpdate()
                ->get();

            foreach ($previousCurrentTickets as $previousCurrent) {
                $previousCurrent->update([
                    'status' => 'done',
                    'completed_time' => now(),
                    'revision' => $previousCurrent->revision + 1,
                ]);

                if ($previousCurrent->visit_id) {
                    PatientVisit::withoutGlobalScopes()
                        ->where('tenant_id', $previousCurrent->tenant_id)
                        ->where('id', $previousCurrent->visit_id)
                        ->where('status', 'open')
                        ->update([
                            'status' => 'completed',
                            'completed_at' => now(),
                        ]);
                }

                if ($previousCurrent->appointment_id) {
                    $prevAppt = \App\Models\Appointment::withoutGlobalScopes()
                        ->where('tenant_id', $previousCurrent->tenant_id)
                        ->where('id', $previousCurrent->appointment_id)
                        ->lockForUpdate()
                        ->first();
                    if ($prevAppt && ! in_array($prevAppt->status, ['completed', 'cancelled', 'no_show'], true)) {
                        $prevAppt->update([
                            'status' => 'completed',
                            'revision' => (int) $prevAppt->revision + 1,
                        ]);
                    }
                }

                if ($previousCurrent->walk_in_intake_id) {
                    \App\Models\WalkInIntake::where('tenant_id', $previousCurrent->tenant_id)
                        ->where('id', $previousCurrent->walk_in_intake_id)
                        ->whereIn('intake_status', ['pending_intake', 'queued'])
                        ->update(['intake_status' => 'completed']);
                }

                $this->calendarChangePublisher->record(
                    tenantId: $previousCurrent->tenant_id,
                    branchId: $previousCurrent->branch_id,
                    changeType: CalendarChangePublisher::QUEUE_TICKET_COMPLETED,
                    appointmentId: $previousCurrent->appointment_id,
                    revision: $previousCurrent->revision,
                    changeDate: $today,
                    dentistUserId: $dentistUserId,
                    queueTicketId: $previousCurrent->id
                );
            }

            // Reuse any existing open PatientVisit for this ticket/appointment or create a new one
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

            if (empty($ticket->scheduled_dentist_user_id) && $ticket->dentist_user_id) {
                $ticket->scheduled_dentist_user_id = $ticket->dentist_user_id;
            }

            $ticket->dentist_user_id = $dentistUserId;
            $ticket->status = 'current';
            $ticket->called_at = $ticket->called_at ?? now();
            $ticket->seated_at = $ticket->seated_at ?? now();
            $ticket->started_at = now();
            $ticket->visit_id = $visit->id;
            $ticket->revision += 1;
            $ticket->save();

            $this->markAppointmentSeated($ticket, $actor);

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

    private function assertVerifiedAvailablePractitioner(int $tenantId, int $branchId, int $dentistUserId): void
    {
        $profile = $this->assertVerifiedPractitioner($tenantId, $branchId, $dentistUserId);

        if (in_array($profile->queue_status, ['break_time', 'rest_day'], true)) {
            $formattedStatus = ucfirst(str_replace('_', ' ', $profile->queue_status));
            throw new DomainException("Cannot call patient while on {$formattedStatus}.");
        }
    }

    private function resolveBranchToday(int $tenantId, int $branchId): string
    {
        $branch = Branch::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->find($branchId);
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        return CarbonImmutable::now($timezone)->toDateString();
    }

    private function assertNoOtherActiveConsultationToday(QueueTicket $ticket, string $today): void
    {
        // Only treat same-day seated/current tickets with a non-completed consultation as active conflicts;
        // stale prior-date tickets must never permanently block today's queue operations.
        $otherActive = QueueTicket::where('tenant_id', $ticket->tenant_id)
            ->where('branch_id', $ticket->branch_id)
            ->where('patient_id', $ticket->patient_id)
            ->where('queue_date', $today)
            ->whereIn('status', ['seated', 'current'])
            ->where('id', '!=', $ticket->id)
            ->lockForUpdate()
            ->first();

        if (! $otherActive) {
            return;
        }

        if ($otherActive->visit_id) {
            $visitStatus = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $ticket->tenant_id)
                ->where('id', $otherActive->visit_id)
                ->value('status');
            if ($visitStatus && $visitStatus !== 'open') {
                return;
            }
        }

        throw new DomainException("Patient is already seated in an active consultation (Ticket {$otherActive->queue_code}).");
    }

    private function markAppointmentSeated(QueueTicket $ticket, User $actor): void
    {
        if (! $ticket->appointment_id) {
            return;
        }

        $appt = \App\Models\Appointment::withoutGlobalScopes()
            ->where('tenant_id', $ticket->tenant_id)
            ->where('id', $ticket->appointment_id)
            ->lockForUpdate()
            ->first();

        if ($appt && ! in_array($appt->status, ['seated', 'completed', 'cancelled', 'no_show'], true)) {
            $fromStatus = (string) $appt->status;
            $newRev = (int) $appt->revision + 1;
            $appt->update([
                'status' => 'seated',
                'revision' => $newRev,
            ]);

            \App\Models\AppointmentStatusHistory::create([
                'tenant_id' => $ticket->tenant_id,
                'branch_id' => $ticket->branch_id,
                'appointment_id' => $appt->id,
                'from_status' => $fromStatus,
                'to_status' => 'seated',
                'actor_user_id' => $actor->id,
                'revision' => $newRev,
                'reason_code' => 'PATIENT_SEATED',
                'notes' => "Patient seated for chairside care (Ticket {$ticket->queue_code}).",
                'created_at' => now(),
            ]);
        }
    }

    /**
     * Claims an unassigned walk-in ticket and moves it into the doctor's waiting queue.
     */
    public function acceptWalkIn(
        QueueTicket $ticket,
        int $dentistUserId,
        User $actor
    ): QueueTicket {
        $this->assertVerifiedPractitioner((int) $ticket->tenant_id, (int) $ticket->branch_id, $dentistUserId);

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

    /**
     * Fail-closed verification that the target practitioner holds active clinic/branch membership
     * and a verified active dentist profile.
     */
    private function assertVerifiedPractitioner(int $tenantId, int $branchId, int $dentistUserId): DentistProfile
    {
        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        $branch = Branch::withoutGlobalScopes()->find($branchId);
        $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited') ? $branch->operations_mode : ($tenant?->operations_mode ?? 'team_based');
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        $tenantMembershipRole = strtolower((string) TenantMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->value('role'));

        if ($tenantMembershipRole === '') {
            throw new DomainException('Practitioner does not hold active membership in this clinic.');
        }

        if (! in_array($tenantMembershipRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
            throw new DomainException('Non-practitioner staff cannot manage chair consultations.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        if ($tenantTracksBranches) {
            $hasBranchMembership = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->exists();

            if (! $hasBranchMembership) {
                throw new DomainException('Practitioner does not hold active membership in this branch.');
            }
        }

        if ($isSoloPractice) {
            return DentistProfile::ensureSoloPracticeProfile($tenantId, $dentistUserId, $branchId);
        }

        $profile = DentistProfile::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->where('status', 'active')
            ->where('verification_status', 'verified')
            ->first();

        if (! $profile) {
            throw new DomainException('Verified active dentist profile is required to manage chair consultations.');
        }

        return $profile;
    }
}
