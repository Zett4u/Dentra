<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\User;
use Carbon\CarbonImmutable;
use DomainException;
use Illuminate\Support\Facades\DB;

class ClaimNextQueuePatientAction
{
    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Atomically claims the next eligible waiting patient using Legacy V1 3-Tier priority:
     * Tier 1: Own currently eligible appointment (due within 15 min window or open-time)
     * Tier 2: Shared eligible pool (alternate doctors' appointments + walk-ins due within window)
     * Tier 3: Shared fallback pool (any checked-in waiting patient in branch today)
     */
    public function execute(
        int $dentistUserId,
        int $tenantId,
        int $branchId,
        User $actor
    ): array {
        // 1. Verify dentist availability
        $profile = DentistProfile::where('tenant_id', $tenantId)
            ->where('user_id', $dentistUserId)
            ->first();

        if ($profile && in_array($profile->queue_status, ['break_time', 'rest_day'], true)) {
            $formattedStatus = ucfirst(str_replace('_', ' ', $profile->queue_status));
            throw new DomainException("Cannot call patient while on {$formattedStatus}.");
        }

        return DB::transaction(function () use ($dentistUserId, $tenantId, $branchId) {
            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find($branchId);
            $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $nowBranch = CarbonImmutable::now($timezone);
            $today = $nowBranch->toDateString();
            $dueWindow = $nowBranch->addMinutes(15)->format('Y-m-d H:i:s');

            // 2. Conclude any previous 'current' ticket for this doctor today
            $previousCurrent = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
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

            // 3. TIER 1: Own appointment that is currently eligible/due
            $candidate = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->whereDate('queue_date', $today)
                ->where('status', 'waiting')
                ->where(function ($q) use ($dentistUserId) {
                    $q->where('dentist_user_id', $dentistUserId)
                        ->orWhere('scheduled_dentist_user_id', $dentistUserId);
                })
                ->where(function ($q) use ($dueWindow) {
                    $q->whereNull('scheduled_start_at')
                        ->orWhere('queue_type', 'open_time')
                        ->orWhere('scheduled_start_at', '<=', $dueWindow);
                })
                ->orderByRaw("
                    CASE 
                        WHEN scheduled_start_at IS NOT NULL AND queue_type != 'open_time' THEN scheduled_start_at 
                        ELSE check_in_time 
                    END ASC
                ")
                ->orderBy('check_in_time', 'asc')
                ->orderBy('queue_number', 'asc')
                ->lockForUpdate()
                ->first();

            // 4. TIER 2: Shared eligible pool (alternate doctors' appointments + walk-ins due within window)
            if (! $candidate) {
                $candidate = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->whereDate('queue_date', $today)
                    ->where('status', 'waiting')
                    ->where(function ($q) use ($dentistUserId) {
                        $q->whereNull('dentist_user_id')
                            ->orWhere('dentist_user_id', '!=', $dentistUserId);
                    })
                    ->where(function ($q) use ($dueWindow) {
                        $q->whereNull('scheduled_start_at')
                            ->orWhere('queue_type', 'open_time')
                            ->orWhere('is_walk_in', true)
                            ->orWhere('scheduled_start_at', '<=', $dueWindow);
                    })
                    ->orderByRaw("
                        CASE 
                            WHEN scheduled_start_at IS NOT NULL AND queue_type != 'open_time' THEN scheduled_start_at 
                            ELSE check_in_time 
                        END ASC
                    ")
                    ->orderBy('check_in_time', 'asc')
                    ->orderBy('queue_number', 'asc')
                    ->lockForUpdate()
                    ->first();
            }

            // 5. TIER 3: Shared fallback pool (any checked-in waiting patient today in branch)
            if (! $candidate) {
                $candidate = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->whereDate('queue_date', $today)
                    ->where('status', 'waiting')
                    ->orderByRaw(
                        'CASE WHEN dentist_user_id = ? OR scheduled_dentist_user_id = ? THEN 1 ELSE 2 END ASC',
                        [$dentistUserId, $dentistUserId]
                    )
                    ->orderBy('check_in_time', 'asc')
                    ->orderBy('queue_number', 'asc')
                    ->lockForUpdate()
                    ->first();
            }

            if (! $candidate) {
                return [
                    'success' => false,
                    'no_patient' => true,
                    'message' => 'No eligible waiting patients in queue.',
                ];
            }

            // 6. Reuse any existing open PatientVisit for this ticket/appointment or create a new one
            $scheduledDoctorId = $candidate->scheduled_dentist_user_id ?: ($candidate->dentist_user_id ?: $dentistUserId);
            $appointmentPurpose = null;
            if ($candidate->appointment_id) {
                $linkedAppt = Appointment::find($candidate->appointment_id);
                $appointmentPurpose = $linkedAppt?->purpose;
            }

            $visit = PatientVisit::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $candidate->patient_id)
                ->where('status', 'open')
                ->where(function ($q) use ($candidate) {
                    $q->where('queue_ticket_id', $candidate->id);
                    if ($candidate->appointment_id) {
                        $q->orWhere('appointment_id', $candidate->appointment_id);
                    }
                    if ($candidate->visit_id) {
                        $q->orWhere('id', $candidate->visit_id);
                    }
                })
                ->lockForUpdate()
                ->first();

            if ($visit) {
                $visit->update([
                    'doctor_id' => $visit->doctor_id ?: $scheduledDoctorId,
                    'treating_doctor_id' => $dentistUserId,
                    'queue_ticket_id' => $candidate->id,
                    'appointment_id' => $candidate->appointment_id ?: $visit->appointment_id,
                    'chief_complaint' => $visit->chief_complaint ?: ($appointmentPurpose ?: null),
                ]);
            } else {
                $visit = PatientVisit::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'patient_id' => $candidate->patient_id,
                    'doctor_id' => $scheduledDoctorId,
                    'treating_doctor_id' => $dentistUserId,
                    'appointment_id' => $candidate->appointment_id,
                    'queue_ticket_id' => $candidate->id,
                    'status' => 'open',
                    'visit_type' => $candidate->is_walk_in ? 'walk_in' : ($candidate->queue_type === 'open_time' ? 'open_time' : 'consultation'),
                    'chief_complaint' => $appointmentPurpose ?: null,
                    'started_at' => now(),
                ]);
            }

            // 7. Update Queue Ticket: set to current and treating doctor, link visit
            $candidate->dentist_user_id = $dentistUserId;
            $candidate->status = 'current';
            $candidate->started_at = now();
            $candidate->visit_id = $visit->id;
            $candidate->revision += 1;
            $candidate->save();

            // 8. Update Dentist Chair Session
            DentistChairSession::updateOrCreate(
                [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'dentist_user_id' => $dentistUserId,
                    'chair_number' => 1,
                ],
                [
                    'status' => 'occupied',
                    'queue_ticket_id' => $candidate->id,
                    'patient_id' => $candidate->patient_id,
                    'visit_id' => $visit->id,
                    'occupied_at' => now(),
                    'released_at' => null,
                ]
            );

            // 9. Emit real-time synchronization event
            $this->calendarChangePublisher->record(
                tenantId: $tenantId,
                branchId: $branchId,
                changeType: CalendarChangePublisher::QUEUE_TICKET_CALLED,
                appointmentId: $candidate->appointment_id,
                revision: $candidate->revision,
                changeDate: $today,
                dentistUserId: $dentistUserId,
                queueTicketId: $candidate->id
            );

            return [
                'success' => true,
                'ticket' => $candidate->load(['patient', 'dentist', 'scheduledDentist']),
                'visit_id' => $visit->id,
                'patient_id' => (int) $candidate->patient_id,
                'chair_id' => 1,
            ];
        });
    }
}
