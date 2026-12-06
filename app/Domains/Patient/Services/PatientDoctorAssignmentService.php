<?php

namespace App\Domains\Patient\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Appointment;
use App\Models\AppointmentStatusHistory;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistChairSession;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientDoctorAssignment;
use App\Models\PatientReleaseLog;
use App\Models\PatientVisit;
use App\Models\QueueAssignmentLog;
use App\Models\QueueTicket;
use App\Models\TenantMembership;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class PatientDoctorAssignmentService
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly SecurityAuditService $auditService,
    ) {}

    public function resolveActorRole(User $actor, TenantContext $tenantCtx): string
    {
        $membership = $actor->getActiveTenantMembership((int) $tenantCtx->getTenantId());

        return (string) ($membership?->role ?? $tenantCtx->getRole() ?? $actor->role ?? 'staff');
    }

    /**
     * List verified doctors active in the current tenant (and active branch when scoped).
     *
     * @return array<int, array<string, mixed>>
     */
    public function listEligibleDoctors(TenantContext $tenantCtx, ?BranchContext $branchCtx = null): array
    {
        $tenantId = (int) $tenantCtx->getTenantId();
        $branchId = $branchCtx?->getBranchId();
        $isOrgAdminBypass = $branchCtx?->isOrgAdminBypass() ?? false;
        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        $tenantOperationsMode = $tenantCtx->getOperationsMode() ?? \App\Models\Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchCtx?->getOperationsMode();
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $allowedRoles = $isSoloPractice ? ['doctor', 'org_owner', 'admin', 'branch_admin'] : ['doctor'];

        $profiles = DentistProfile::where('tenant_id', $tenantId)
            ->where('verification_status', 'verified')
            ->where('status', 'active')
            ->with('user')
            ->get();

        $candidateUserIds = $profiles
            ->map(fn (DentistProfile $p) => $p->user?->id)
            ->filter()
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();

        $activeMembershipsByUser = empty($candidateUserIds)
            ? collect()
            : TenantMembership::where('tenant_id', $tenantId)
                ->whereIn('user_id', $candidateUserIds)
                ->where('status', 'active')
                ->get()
                ->keyBy('user_id');

        $activeBranchUserIds = [];
        if (! empty($candidateUserIds) && $branchId && ! $isOrgAdminBypass && $tenantTracksBranches) {
            $activeBranchUserIds = BranchMembership::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('branch_id', (int) $branchId)
                ->where('status', 'active')
                ->whereIn('user_id', $candidateUserIds)
                ->pluck('user_id')
                ->flip()
                ->all();
        }

        $doctors = [];

        foreach ($profiles as $profile) {
            if (! $profile->isVerified()) {
                continue;
            }

            $user = $profile->user;
            if (! $user || $user->status !== 'active' || $user->deleted_at !== null || $user->role === 'patient') {
                continue;
            }

            $tenantMembership = $activeMembershipsByUser->get((int) $user->id);
            if (! $tenantMembership || ! in_array($tenantMembership->role, $allowedRoles, true)) {
                continue;
            }

            if ($branchId && ! $isOrgAdminBypass && $tenantTracksBranches && ! isset($activeBranchUserIds[(int) $user->id])) {
                continue;
            }

            $doctors[] = [
                'id' => (int) $user->id,
                'name' => User::formatDoctorName($user),
                'full_name' => $user->full_name,
                'specialization' => $profile->specialization ?? 'General Dentistry',
                'license_number' => $profile->license_number,
            ];
        }

        usort($doctors, fn (array $a, array $b) => strcmp($a['name'], $b['name']));

        return $doctors;
    }

    /**
     * Legacy parity: assign an unassigned patient directly to a verified clinic doctor.
     *
     * @return array<string, mixed>
     *
     * @throws AuthorizationException
     * @throws ValidationException
     */
    public function assignDoctor(
        Patient $patient,
        int $doctorId,
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null,
        ?string $reason = null
    ): array {
        $this->assertTenantAndEditCapability($patient, $actor, $tenantCtx, $branchCtx);

        $tenantId = (int) $tenantCtx->getTenantId();
        $actorRole = $this->resolveActorRole($actor, $tenantCtx);

        if ($actorRole === 'doctor' && $doctorId !== (int) $actor->id) {
            throw new AuthorizationException('DOCTORS_CAN_ONLY_SELF_ASSIGN: Doctors may only assign themselves to unassigned patients.');
        }

        $targetBranchId = $this->resolveTargetBranchId($patient, $branchCtx);
        $doctorUser = $this->validateEligibleDoctor($doctorId, $tenantId, $targetBranchId);
        $cleanReason = $reason !== null && trim($reason) !== '' ? trim($reason) : null;
        $today = $this->resolveTodayForBranch($tenantId, $targetBranchId, $tenantCtx);

        $assignment = DB::transaction(function () use ($patient, $tenantId, $targetBranchId, $doctorId, $actor, $cleanReason, $today) {
            Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereKey($patient->id)
                ->lockForUpdate()
                ->firstOrFail();

            $existing = PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('is_active', true)
                ->lockForUpdate()
                ->first();

            if ($existing) {
                abort(409, 'PATIENT_ALREADY_ASSIGNED: This patient is already assigned to a doctor. Use Transfer instead.');
            }

            $created = PatientDoctorAssignment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $targetBranchId,
                'patient_id' => $patient->id,
                'doctor_id' => $doctorId,
                'assigned_by_user_id' => $actor->id,
                'transfer_type' => 'direct_assignment',
                'transfer_reason' => $cleanReason,
                'is_active' => true,
                'assigned_at' => now(),
            ]);

            // Sync today's unassigned active waiting/pending queue tickets for this patient
            $tickets = QueueTicket::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('queue_date', $today)
                ->whereNull('dentist_user_id')
                ->whereIn('status', ['pending', 'waiting'])
                ->lockForUpdate()
                ->get();

            foreach ($tickets as $ticket) {
                $ticket->dentist_user_id = $doctorId;
                $ticket->revision = ((int) $ticket->revision) + 1;
                $ticket->save();

                QueueAssignmentLog::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $ticket->branch_id,
                    'queue_ticket_id' => $ticket->id,
                    'original_dentist_user_id' => null,
                    'new_dentist_user_id' => $doctorId,
                    'assigned_by_user_id' => $actor->id,
                    'reason' => $cleanReason ?: 'Synced from direct doctor assignment',
                    'created_at' => now(),
                ]);
            }

            return $created;
        });

        $doctorName = User::formatDoctorName($doctorUser);

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'patient.doctor_assigned',
            tenantId: $tenantId,
            resourceType: 'patient',
            resourceId: (int) $patient->id,
            context: [
                'patient_id' => (int) $patient->id,
                'chart_number' => (string) $patient->chart_number,
                'branch_id' => $targetBranchId,
                'doctor_id' => $doctorId,
                'doctor_name' => $doctorName,
                'actor_role' => $actorRole,
                'reason' => $cleanReason,
            ]
        );

        return [
            'assignment_id' => (int) $assignment->id,
            'doctor_id' => $doctorId,
            'doctor_name' => $doctorName,
            'assigned_at' => $assignment->assigned_at?->toIso8601String(),
        ];
    }

    /**
     * Legacy parity: transfer an assigned patient to another verified doctor,
     * blocking when patient is currently in service, and re-syncing active appointments + today's waiting queue tickets.
     *
     * @return array<string, mixed>
     *
     * @throws AuthorizationException
     * @throws ValidationException
     */
    public function transferDoctor(
        Patient $patient,
        int $toDoctorId,
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null,
        ?string $reason = null
    ): array {
        $this->assertTenantAndEditCapability($patient, $actor, $tenantCtx, $branchCtx);

        $tenantId = (int) $tenantCtx->getTenantId();
        $actorRole = $this->resolveActorRole($actor, $tenantCtx);
        $targetBranchId = $this->resolveTargetBranchId($patient, $branchCtx);
        $toDoctorUser = $this->validateEligibleDoctor($toDoctorId, $tenantId, $targetBranchId);
        $cleanReason = $reason !== null && trim($reason) !== '' ? trim($reason) : null;
        $today = $this->resolveTodayForBranch($tenantId, $targetBranchId, $tenantCtx);

        $result = DB::transaction(function () use ($patient, $tenantId, $targetBranchId, $toDoctorId, $actor, $actorRole, $cleanReason, $today) {
            Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereKey($patient->id)
                ->lockForUpdate()
                ->firstOrFail();

            $active = PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('is_active', true)
                ->lockForUpdate()
                ->first();

            if (! $active) {
                throw ValidationException::withMessages([
                    'patient_id' => ['This patient is currently Unassigned. Assign a doctor before transferring.'],
                ]);
            }

            if ($actorRole === 'doctor' && (int) $active->doctor_id !== (int) $actor->id) {
                throw new AuthorizationException('DOCTOR_OWNERSHIP_REQUIRED: Doctors may only transfer patients currently assigned to them.');
            }

            if ((int) $active->doctor_id === $toDoctorId) {
                throw ValidationException::withMessages([
                    'doctor_id' => ['Target doctor must be different from the currently assigned doctor.'],
                ]);
            }

            $this->assertNotInService($tenantId, (int) $patient->id, $today);

            $fromDoctorId = (int) $active->doctor_id;

            $active->is_active = false;
            $active->closed_by_user_id = $actor->id;
            $active->closed_at = now();
            $active->save();

            $newAssignment = PatientDoctorAssignment::create([
                'tenant_id' => $tenantId,
                'branch_id' => $targetBranchId ?? $active->branch_id,
                'patient_id' => $patient->id,
                'doctor_id' => $toDoctorId,
                'assigned_by_user_id' => $actor->id,
                'transfer_type' => 'direct_transfer',
                'transfer_reason' => $cleanReason,
                'is_active' => true,
                'assigned_at' => now(),
            ]);

            // Sync future & active today's appointments belonging to previous doctor
            $appointments = Appointment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('dentist_user_id', $fromDoctorId)
                ->where('appointment_day', '>=', $today)
                ->whereIn('status', ['pending_confirmation', 'confirmed', 'needs_reschedule'])
                ->lockForUpdate()
                ->get();

            $syncedAppointments = 0;
            foreach ($appointments as $appt) {
                if (
                    $appt->appointment_day?->toDateString() === $today
                    && $appt->scheduled_end_at !== null
                    && $appt->scheduled_end_at->isPast()
                ) {
                    continue;
                }

                $appt->dentist_user_id = $toDoctorId;
                $appt->revision = ((int) $appt->revision) + 1;
                $appt->save();

                AppointmentStatusHistory::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $appt->branch_id,
                    'appointment_id' => $appt->id,
                    'from_status' => $appt->status,
                    'to_status' => $appt->status,
                    'actor_user_id' => $actor->id,
                    'revision' => $appt->revision,
                    'reason_code' => 'doctor_transfer',
                    'notes' => "Doctor transferred (#{$fromDoctorId} → #{$toDoctorId})".($cleanReason ? " — {$cleanReason}" : ''),
                    'created_at' => now(),
                ]);

                $syncedAppointments++;
            }

            // Sync today's active waiting/pending queue tickets belonging to previous doctor
            $tickets = QueueTicket::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('dentist_user_id', $fromDoctorId)
                ->where('queue_date', $today)
                ->whereIn('status', ['pending', 'waiting'])
                ->lockForUpdate()
                ->get();

            $syncedTickets = 0;
            foreach ($tickets as $ticket) {
                $ticket->dentist_user_id = $toDoctorId;
                $ticket->revision = ((int) $ticket->revision) + 1;
                $ticket->save();

                QueueAssignmentLog::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $ticket->branch_id,
                    'queue_ticket_id' => $ticket->id,
                    'original_dentist_user_id' => $fromDoctorId,
                    'new_dentist_user_id' => $toDoctorId,
                    'assigned_by_user_id' => $actor->id,
                    'reason' => $cleanReason ?: 'Patient transferred to alternate doctor',
                    'created_at' => now(),
                ]);

                $syncedTickets++;
            }

            app(\App\Domains\Notification\Services\ActionItemService::class)
                ->revokeDoctorPatientVisibility($tenantId, (int) $patient->id, $fromDoctorId, (int) $actor->id);

            return [
                'assignment' => $newAssignment,
                'from_doctor_id' => $fromDoctorId,
                'synced_appointments' => $syncedAppointments,
                'synced_tickets' => $syncedTickets,
            ];
        });

        $toDoctorName = User::formatDoctorName($toDoctorUser);

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'patient.doctor_transferred',
            tenantId: $tenantId,
            resourceType: 'patient',
            resourceId: (int) $patient->id,
            context: [
                'patient_id' => (int) $patient->id,
                'chart_number' => (string) $patient->chart_number,
                'branch_id' => $targetBranchId,
                'from_doctor_id' => $result['from_doctor_id'],
                'to_doctor_id' => $toDoctorId,
                'to_doctor_name' => $toDoctorName,
                'synced_appointments' => $result['synced_appointments'],
                'synced_tickets' => $result['synced_tickets'],
                'actor_role' => $actorRole,
                'reason' => $cleanReason,
            ]
        );

        return [
            'assignment_id' => (int) $result['assignment']->id,
            'from_doctor_id' => $result['from_doctor_id'],
            'doctor_id' => $toDoctorId,
            'doctor_name' => $toDoctorName,
            'synced_appointments' => $result['synced_appointments'],
            'synced_tickets' => $result['synced_tickets'],
            'assigned_at' => $result['assignment']->assigned_at?->toIso8601String(),
        ];
    }

    /**
     * Legacy parity: release an assigned patient back to Unassigned with reason log & safety guards.
     *
     * @return array<string, mixed>
     *
     * @throws AuthorizationException
     * @throws ValidationException
     */
    public function releaseDoctor(
        Patient $patient,
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null,
        ?string $reason = null
    ): array {
        $this->assertTenantAndEditCapability($patient, $actor, $tenantCtx, $branchCtx);

        $tenantId = (int) $tenantCtx->getTenantId();
        $actorRole = $this->resolveActorRole($actor, $tenantCtx);
        $cleanReason = trim((string) $reason);

        if ($cleanReason === '') {
            throw ValidationException::withMessages([
                'reason' => ['A release reason is required before returning this patient to Unassigned.'],
            ]);
        }

        $targetBranchId = $this->resolveTargetBranchId($patient, $branchCtx);
        $today = $this->resolveTodayForBranch($tenantId, $targetBranchId, $tenantCtx);

        $releaseLog = DB::transaction(function () use ($patient, $tenantId, $targetBranchId, $actor, $actorRole, $cleanReason, $today) {
            Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereKey($patient->id)
                ->lockForUpdate()
                ->firstOrFail();

            $active = PatientDoctorAssignment::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('is_active', true)
                ->lockForUpdate()
                ->first();

            if (! $active) {
                throw ValidationException::withMessages([
                    'patient_id' => ['This patient is already Unassigned.'],
                ]);
            }

            if ($actorRole === 'doctor' && (int) $active->doctor_id !== (int) $actor->id) {
                throw new AuthorizationException('DOCTOR_OWNERSHIP_REQUIRED: Doctors may only release patients currently assigned to them.');
            }

            $this->assertNotInService($tenantId, (int) $patient->id, $today);
            $this->assertNoActiveFutureAppointments($tenantId, (int) $patient->id, $today);

            $fromDoctorId = (int) $active->doctor_id;

            $active->is_active = false;
            $active->closed_by_user_id = $actor->id;
            $active->closed_at = now();
            $active->transfer_reason = $cleanReason;
            $active->save();

            // Unassign today's waiting/pending queue tickets tied to the released doctor
            $tickets = QueueTicket::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('dentist_user_id', $fromDoctorId)
                ->where('queue_date', $today)
                ->whereIn('status', ['pending', 'waiting'])
                ->lockForUpdate()
                ->get();

            foreach ($tickets as $ticket) {
                $ticket->dentist_user_id = null;
                $ticket->revision = ((int) $ticket->revision) + 1;
                $ticket->save();

                QueueAssignmentLog::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $ticket->branch_id,
                    'queue_ticket_id' => $ticket->id,
                    'original_dentist_user_id' => $fromDoctorId,
                    'new_dentist_user_id' => null,
                    'assigned_by_user_id' => $actor->id,
                    'reason' => "Released from doctor: {$cleanReason}",
                    'created_at' => now(),
                ]);
            }

            app(\App\Domains\Notification\Services\ActionItemService::class)
                ->revokeDoctorPatientVisibility($tenantId, (int) $patient->id, $fromDoctorId, (int) $actor->id);

            return PatientReleaseLog::create([
                'tenant_id' => $tenantId,
                'branch_id' => $targetBranchId ?? $active->branch_id,
                'patient_id' => $patient->id,
                'from_doctor_id' => $fromDoctorId,
                'released_by_user_id' => $actor->id,
                'released_by_role' => $actorRole,
                'reason' => $cleanReason,
                'released_at' => now(),
            ]);
        });

        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'patient.doctor_released',
            tenantId: $tenantId,
            resourceType: 'patient',
            resourceId: (int) $patient->id,
            context: [
                'patient_id' => (int) $patient->id,
                'chart_number' => (string) $patient->chart_number,
                'branch_id' => $targetBranchId,
                'from_doctor_id' => (int) $releaseLog->from_doctor_id,
                'actor_role' => $actorRole,
                'reason' => $cleanReason,
            ]
        );

        return [
            'release_log_id' => (int) $releaseLog->id,
            'from_doctor_id' => (int) $releaseLog->from_doctor_id,
            'released_at' => $releaseLog->released_at?->toIso8601String(),
        ];
    }

    /**
     * @throws AuthorizationException
     */
    private function assertTenantAndEditCapability(
        Patient $patient,
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx
    ): void {
        if ((int) $patient->tenant_id !== (int) $tenantCtx->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        if ($actor->role === 'patient' || $this->resolveActorRole($actor, $tenantCtx) === 'patient') {
            throw new AuthorizationException('Patient accounts cannot modify clinic doctor assignments.');
        }

        if (! $this->capabilityResolver->can($actor, 'patients.edit', $tenantCtx, $branchCtx, $patient)) {
            throw new AuthorizationException('Insufficient capability to modify patient doctor assignment.');
        }
    }

    private function resolveTargetBranchId(Patient $patient, ?BranchContext $branchCtx): ?int
    {
        if ($branchCtx !== null && ! $branchCtx->isOrgAdminBypass()) {
            return (int) $branchCtx->getBranchId();
        }

        $primaryBranchId = $patient->primaryBranchAssignment()->value('branch_id');

        return $primaryBranchId !== null ? (int) $primaryBranchId : ($branchCtx?->getBranchId());
    }

    /**
     * @throws ValidationException
     */
    private function validateEligibleDoctor(int $doctorId, int $tenantId, ?int $branchId): User
    {
        $doctorUser = User::withoutGlobalScopes()
            ->where('id', $doctorId)
            ->where('status', 'active')
            ->whereNull('deleted_at')
            ->first();

        if (! $doctorUser || $doctorUser->role === 'patient') {
            throw ValidationException::withMessages([
                'doctor_id' => ['Selected doctor account does not exist or is inactive.'],
            ]);
        }

        $tenant = \App\Models\Tenant::withoutGlobalScopes()->find($tenantId);
        $branch = $branchId ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($branchId) : null;
        $effectiveMode = ($branch?->operations_mode && $branch->operations_mode !== 'inherited')
            ? $branch->operations_mode
            : ($tenant?->operations_mode ?? 'team_based');
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $allowedRoles = $isSoloPractice ? ['doctor', 'org_owner', 'admin', 'branch_admin'] : ['doctor'];

        $tenantMembership = $doctorUser->getActiveTenantMembership($tenantId);
        if (! $tenantMembership || ! in_array($tenantMembership->role, $allowedRoles, true)) {
            throw ValidationException::withMessages([
                'doctor_id' => ['Selected user does not hold an active doctor membership in this clinic.'],
            ]);
        }

        $profile = $doctorUser->getDentistProfile($tenantId);
        if ($isSoloPractice && in_array($tenantMembership->role, ['org_owner', 'admin', 'branch_admin'], true)) {
            $profile = DentistProfile::ensureSoloPracticeProfile($tenantId, (int) $doctorUser->id, $branchId);
        }
        if (! $profile || ! $profile->isVerified()) {
            throw ValidationException::withMessages([
                'doctor_id' => ['Selected doctor does not have verified clinical credentials in this clinic.'],
            ]);
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();

        if ($branchId && $tenantTracksBranches) {
            $hasBranch = $doctorUser->getActiveBranchMembership($tenantId, $branchId) !== null;
            if (! $hasBranch) {
                throw ValidationException::withMessages([
                    'doctor_id' => ['Selected doctor is not assigned to this clinic branch.'],
                ]);
            }
        }

        return $doctorUser;
    }

    private function resolveTodayForBranch(int $tenantId, ?int $branchId, ?TenantContext $tenantCtx = null): string
    {
        $branch = $branchId
            ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($branchId)
            : null;
        $timezone = $branch?->getTimezone() ?? ($tenantCtx?->getTimezone() ?: 'Asia/Manila');

        return CarbonImmutable::now($timezone)->toDateString();
    }

    private function assertNotInService(int $tenantId, int $patientId, ?string $today = null): void
    {
        $branchId = BranchContext::current()?->getBranchId();
        $branch = $branchId
            ? Branch::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($branchId)
            : null;
        $timezone = $branch?->getTimezone() ?? (TenantContext::current()?->getTimezone() ?: 'Asia/Manila');
        $today = $today ?? CarbonImmutable::now($timezone)->toDateString();
        $branchStartOfTodayUtc = CarbonImmutable::parse("{$today} 00:00:00", $timezone)->utc();

        $chairOccupied = DentistChairSession::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('status', 'occupied')
            ->where(function ($q) use ($today, $branchStartOfTodayUtc) {
                $q->where('occupied_at', '>=', $branchStartOfTodayUtc)
                    ->orWhereHas('queueTicket', fn ($qt) => $qt->withoutGlobalScopes()->where('queue_date', '>=', $today)->whereIn('status', ['current', 'seated']));
            })
            ->exists();

        $currentTicket = QueueTicket::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('queue_date', $today)
            ->whereIn('status', ['current', 'seated'])
            ->exists();

        $openVisit = PatientVisit::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('status', 'open')
            ->whereNull('completed_at')
            ->where(function ($q) use ($today, $branchStartOfTodayUtc) {
                $q->where('started_at', '>=', $branchStartOfTodayUtc)
                    ->orWhereHas('queueTicket', fn ($qt) => $qt->withoutGlobalScopes()->where('queue_date', '>=', $today)->whereIn('status', ['current', 'seated']));
            })
            ->exists();

        if ($chairOccupied || $currentTicket || $openVisit) {
            abort(
                409,
                'PATIENT_IN_SERVICE: This patient is currently in chair or has an open clinical encounter. Complete or finish the active encounter before transferring or releasing.'
            );
        }
    }

    private function assertNoActiveFutureAppointments(int $tenantId, int $patientId, ?string $today = null): void
    {
        $today = $today ?? $this->resolveTodayForBranch($tenantId, BranchContext::current()?->getBranchId(), TenantContext::current());

        $activeAppointments = Appointment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $patientId)
            ->where('appointment_day', '>=', $today)
            ->whereIn('status', ['pending_confirmation', 'confirmed', 'needs_reschedule'])
            ->lockForUpdate()
            ->get();

        foreach ($activeAppointments as $appt) {
            if (
                $appt->appointment_day?->toDateString() === $today
                && $appt->scheduled_end_at !== null
                && $appt->scheduled_end_at->isPast()
            ) {
                continue;
            }

            abort(
                409,
                'ACTIVE_FUTURE_APPOINTMENTS_EXIST: Cannot release patient while active upcoming appointments exist. Cancel or reassign those appointments first.'
            );
        }
    }
}
