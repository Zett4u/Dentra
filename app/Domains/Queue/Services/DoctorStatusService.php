<?php

namespace App\Domains\Queue\Services;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\DentistStatusLog;
use App\Models\PatientVisit;
use App\Models\QueueTicket;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use Carbon\CarbonImmutable;
use DomainException;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class DoctorStatusService
{
    public const VALID_STATUSES = [
        'available',
        'idle',
        'break_time',
        'rest_day',
    ];

    public const ALLOWED_TRANSITIONS = [
        'available' => ['idle', 'break_time', 'rest_day'],
        'idle' => ['available', 'break_time', 'rest_day'],
        'break_time' => ['available', 'idle'],
        'rest_day' => ['available'],
    ];

    public function __construct(
        private readonly CalendarChangePublisher $calendarChangePublisher
    ) {}

    /**
     * Updates doctor availability status and applies safe queue lifecycle transitions.
     *
     * @throws DomainException
     * @throws InvalidArgumentException
     */
    public function updateStatus(
        int $tenantId,
        int $branchId,
        int $dentistUserId,
        string $newStatus,
        User $actor,
        ?string $notes = null
    ): array {
        if (! in_array($newStatus, self::VALID_STATUSES, true)) {
            throw new InvalidArgumentException("Invalid status option: [{$newStatus}].");
        }

        return DB::transaction(function () use ($tenantId, $branchId, $dentistUserId, $newStatus, $actor, $notes) {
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

            $tenant = Tenant::withoutGlobalScopes()->find($tenantId);
            $branch = Branch::withoutGlobalScopes()->find($branchId);
            $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited') ? $branch->operations_mode : ($tenant?->operations_mode ?? 'team_based');
            $isSoloPractice = ($effectiveMode === 'solo_practice');

            $targetMembershipRole = strtolower((string) TenantMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->value('role'));

            if (! in_array($targetMembershipRole, $isSoloPractice ? ['org_owner', 'admin', 'branch_admin', 'doctor'] : ['doctor', 'org_owner', 'admin', 'branch_admin'], true)) {
                throw new DomainException('Non-practitioner staff cannot be assigned a dentist chair profile.');
            }

            if (! DentistProfile::canOperateClinicalWorkflow($tenantId, $dentistUserId, $branchId)) {
                throw new DomainException('Verified active dentist profile or All-in-One workflow access not found.');
            }

            $profile = DentistProfile::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('user_id', $dentistUserId)
                ->where('status', 'active')
                ->lockForUpdate()
                ->first();

            if (! $profile) {
                // Option A: Store chair status on an unverified operational record without fabricating PRC credentials
                $profile = DentistProfile::create([
                    'tenant_id' => $tenantId,
                    'user_id' => $dentistUserId,
                    'verification_status' => DentistProfile::STATUS_UNVERIFIED,
                    'status' => 'active',
                    'specialization' => 'General Dentistry',
                    'primary_branch_id' => $branchId,
                    'can_prescribe' => false,
                    'can_supervise' => false,
                    'can_collect_payments' => true,
                    'queue_status' => 'available',
                ]);
            }

            $oldStatus = $profile->queue_status ?? 'available';

            if ($oldStatus === $newStatus) {
                return [
                    'dentist_user_id' => $dentistUserId,
                    'old_status' => $oldStatus,
                    'new_status' => $newStatus,
                    'message' => 'Status unchanged.',
                ];
            }

            $allowed = self::ALLOWED_TRANSITIONS[$oldStatus] ?? [];
            if (! in_array($newStatus, $allowed, true)) {
                throw new DomainException("Cannot transition status from '{$oldStatus}' to '{$newStatus}'.");
            }

            $branch = Branch::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->find($branchId);
            $timezone = $branch?->getTimezone() ?? 'Asia/Manila';
            $today = CarbonImmutable::now($timezone)->toDateString();

            // 1. Clinical safety validation: Block Rest Day if active consultation or occupied chair exists
            if ($newStatus === 'rest_day') {
                $hasActiveConsultation = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->where('queue_date', $today)
                    ->where('status', 'current')
                    ->exists();

                $hasOccupiedChair = DentistChairSession::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->where('status', 'occupied')
                    ->exists();

                if ($hasActiveConsultation) {
                    throw new DomainException('Cannot set Rest Day. Doctor currently has an active consultation.');
                }

                if ($hasOccupiedChair) {
                    throw new DomainException('Cannot set Rest Day. Doctor currently has an occupied chair.');
                }
            }

            // 2. Safety Improvement: When transitioning to break_time or idle,
            // DO NOT delete clinical visits. Safely pause/revert active current ticket to waiting.
            if (in_array($newStatus, ['break_time', 'idle'], true)) {
                $currentTickets = QueueTicket::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->where('queue_date', $today)
                    ->where('status', 'current')
                    ->lockForUpdate()
                    ->get();

                foreach ($currentTickets as $ticket) {
                    if ($ticket->visit_id) {
                        $visit = PatientVisit::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('id', $ticket->visit_id)
                            ->lockForUpdate()
                            ->first();
                        if ($visit && $visit->status === 'open') {
                            $visit->update([
                                'status' => 'interrupted',
                                'notes' => trim(($visit->notes ?? '')." [Interrupted: Doctor transitioned to {$newStatus}]"),
                            ]);
                        }
                    }

                    if ($ticket->appointment_id) {
                        $appt = \App\Models\Appointment::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->where('id', $ticket->appointment_id)
                            ->lockForUpdate()
                            ->first();
                        if ($appt && $appt->status === 'seated') {
                            $appt->update([
                                'status' => 'checked_in',
                                'revision' => (int) $appt->revision + 1,
                            ]);
                        }
                    }

                    $ticket->update([
                        'status' => 'waiting',
                        'started_at' => null,
                        'visit_id' => null,
                        'notes' => trim(($ticket->notes ?? '')." [Paused: Doctor transitioned to {$newStatus}]"),
                        'revision' => $ticket->revision + 1,
                    ]);

                    $this->calendarChangePublisher->record(
                        tenantId: $tenantId,
                        branchId: $branchId,
                        changeType: CalendarChangePublisher::QUEUE_STATUS_CHANGED,
                        appointmentId: $ticket->appointment_id,
                        revision: $ticket->revision,
                        changeDate: $today,
                        dentistUserId: $dentistUserId,
                        queueTicketId: $ticket->id
                    );
                }

                // Release chair session
                DentistChairSession::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('dentist_user_id', $dentistUserId)
                    ->update([
                        'status' => 'available',
                        'queue_ticket_id' => null,
                        'patient_id' => null,
                        'visit_id' => null,
                        'released_at' => now(),
                    ]);
            }

            // 3. Persist new status
            $profile->update([
                'queue_status' => $newStatus,
            ]);

            // 4. Record audit log
            DentistStatusLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'dentist_user_id' => $dentistUserId,
                'old_status' => $oldStatus,
                'new_status' => $newStatus,
                'changed_by_user_id' => $actor->id,
                'notes' => $notes,
                'created_at' => now(),
            ]);

            // 5. Publish real-time queue status change notification via outbox
            $this->calendarChangePublisher->record(
                tenantId: $tenantId,
                branchId: $branchId,
                changeType: CalendarChangePublisher::QUEUE_STATUS_CHANGED,
                appointmentId: null,
                revision: null,
                changeDate: $today,
                dentistUserId: $dentistUserId,
                queueTicketId: null
            );

            return [
                'dentist_user_id' => $dentistUserId,
                'old_status' => $oldStatus,
                'new_status' => $newStatus,
                'message' => 'Doctor status updated to '.ucfirst(str_replace('_', ' ', $newStatus)),
            ];
        });
    }
}
