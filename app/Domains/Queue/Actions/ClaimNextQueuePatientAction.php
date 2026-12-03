<?php

namespace App\Domains\Queue\Actions;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Appointment;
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
        // 1. Fail-closed verification of target practitioner standing and availability
        $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
        $branch = Branch::withoutGlobalScopes()->find($branchId);
        $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited') ? $branch->operations_mode : ($tenant?->operations_mode ?? 'team_based');
        $isSoloPractice = ($effectiveMode === 'solo_practice');

        if (! $isSoloPractice) {
            $hasTenantMembership = TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->exists();

            if (! $hasTenantMembership) {
                throw new DomainException('Practitioner does not hold active membership in this clinic.');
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

            $profile = DentistProfile::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->where('verification_status', 'verified')
                ->first();

            if (! $profile) {
                throw new DomainException('Verified active dentist profile is required to claim patients.');
            }

            if (in_array($profile->queue_status, ['break_time', 'rest_day'], true)) {
                $formattedStatus = ucfirst(str_replace('_', ' ', $profile->queue_status));
                throw new DomainException("Cannot call patient while on {$formattedStatus}.");
            }
        } else {
            $membershipRole = strtolower((string) TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->value('role'));

            if (! in_array($membershipRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true)) {
                throw new DomainException('Non-practitioner staff cannot claim patients in the queue.');
            }

            // In Solo Practice (All-in-One) mode: Ensure dentist profile exists so chair sessions and ticket links are valid
            $profile = DentistProfile::withoutGlobalScopes()->firstOrCreate(
                [
                    'tenant_id' => $tenantId,
                    'user_id' => $dentistUserId,
                ],
                [
                    'license_number' => 'SOLO-PRACTICE',
                    'verification_status' => 'verified',
                    'status' => 'active',
                    'specialization' => 'General Clinical Dentistry',
                    'can_prescribe' => true,
                    'can_supervise' => true,
                    'can_collect_payments' => true,
                    'queue_status' => 'available',
                ]
            );

            if (in_array($profile->queue_status, ['break_time', 'rest_day'], true)) {
                $formattedStatus = ucfirst(str_replace('_', ' ', $profile->queue_status));
                throw new DomainException("Cannot call patient while on {$formattedStatus}.");
            }
        }

        return DB::transaction(function () use ($dentistUserId, $tenantId, $branchId) {
            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find($branchId);
            $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $nowBranch = CarbonImmutable::now($timezone);
            $today = $nowBranch->toDateString();
            $dueWindow = $nowBranch->addMinutes(15)->format('Y-m-d H:i:s');

            // 2. Conclude any open/stale 'current' tickets for this doctor regardless of queue_date
            $previousCurrentTickets = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('dentist_user_id', $dentistUserId)
                ->where('status', 'current')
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
                        ->where('tenant_id', $tenantId)
                        ->where('id', $previousCurrent->visit_id)
                        ->where('status', 'open')
                        ->update([
                            'status' => 'completed',
                            'completed_at' => now(),
                        ]);
                }

                if ($previousCurrent->appointment_id) {
                    $prevAppt = Appointment::withoutGlobalScopes()
                        ->where('tenant_id', $tenantId)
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
                    \App\Models\WalkInIntake::where('tenant_id', $tenantId)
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

            $excludeCurrentlySeated = static function ($q) use ($tenantId, $branchId, $today): void {
                $q->select(DB::raw(1))
                    ->from('queue_tickets as qt_curr')
                    ->whereColumn('qt_curr.patient_id', 'queue_tickets.patient_id')
                    ->where('qt_curr.tenant_id', $tenantId)
                    ->where('qt_curr.branch_id', $branchId)
                    ->where('qt_curr.queue_date', $today)
                    ->whereIn('qt_curr.status', ['seated', 'current']);
            };

            // 3. TIER 1: Own appointment that is currently eligible/due
            $candidate = QueueTicket::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('queue_date', $today)
                ->where('status', 'waiting')
                ->whereNotExists($excludeCurrentlySeated)
                ->where(function ($q) use ($dentistUserId) {
                    $q->where('dentist_user_id', $dentistUserId)
                        ->orWhere('scheduled_dentist_user_id', $dentistUserId);
                })
                ->where(function ($q) use ($dueWindow) {
                    $q->whereNull('scheduled_start_at')
                        ->orWhere('queue_type', 'open_time')
                        ->orWhere('scheduled_start_at', '<=', $dueWindow);
                })
                ->orderByRaw("CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC")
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
                    ->where('queue_date', $today)
                    ->whereIn('status', ['waiting', 'pending'])
                    ->whereNotExists($excludeCurrentlySeated)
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
                    ->orderByRaw("CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC")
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
                    ->where('queue_date', $today)
                    ->whereIn('status', ['waiting', 'pending'])
                    ->whereNotExists($excludeCurrentlySeated)
                    ->orderByRaw(
                        'CASE WHEN dentist_user_id = ? OR scheduled_dentist_user_id = ? THEN 1 ELSE 2 END ASC',
                        [$dentistUserId, $dentistUserId]
                    )
                    ->orderByRaw('CASE WHEN is_walk_in = false THEN 0 ELSE 1 END ASC')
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
            $candidate->called_at = $candidate->called_at ?? now();
            $candidate->seated_at = $candidate->seated_at ?? now();
            $candidate->started_at = now();
            $candidate->visit_id = $visit->id;
            $candidate->revision += 1;
            $candidate->save();

            if ($candidate->appointment_id) {
                $claimedAppt = Appointment::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->where('id', $candidate->appointment_id)
                    ->lockForUpdate()
                    ->first();
                if ($claimedAppt && ! in_array($claimedAppt->status, ['seated', 'completed', 'cancelled', 'no_show'], true)) {
                    $claimedAppt->update([
                        'status' => 'seated',
                        'revision' => (int) $claimedAppt->revision + 1,
                    ]);
                }
            }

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
