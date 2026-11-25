<?php

namespace App\Domains\Appointment\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Appointment\Services\CalendarChangePublisher;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Models\Appointment;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\DentistProfile;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\User;
use App\Models\WalkInIntake;
use App\Services\Audit\SecurityAuditService;
use Carbon\CarbonImmutable;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\DB;

class RegisterWalkInArrivalAction
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly SecurityAuditService $auditService,
        private readonly CalendarChangePublisher $changePublisher
    ) {}

    /**
     * Atomically register a physical walk-in arrival at reception.
     *
     * @param  array{
     *     patient_id: int,
     *     preferred_dentist_user_id?: ?int,
     *     notes?: ?string,
     *     idempotency_key?: ?string
     * }  $data
     */
    public function execute(
        array $data,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext
    ): WalkInIntake {
        $tenantId = (int) $tenantContext->getTenantId();

        // 1. Subscription Check (Expired subscription blocks mutations)
        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->getSubscriptionState()->isReadOnlyMode()) {
            throw new HttpResponseException(response()->json([
                'message' => 'Subscription expired. System is running in read-only mode.',
                'error' => 'SUBSCRIPTION_EXPIRED_READ_ONLY',
            ], 403));
        }

        // 2. Capability Check (Staff must have appointment creation or walk-in capability)
        if (! $this->capabilityResolver->can($actor, 'appointments.create', $tenantContext, $branchContext)) {
            throw new HttpResponseException(response()->json([
                'message' => 'Unauthorized: User lacks capability to register walk-ins.',
                'error' => 'UNAUTHORIZED_CAPABILITY',
            ], 403));
        }

        // 3. Branch Context Validation
        if (! $branchContext) {
            throw new HttpResponseException(response()->json([
                'message' => 'Branch context is required for recording walk-in intake.',
                'error' => 'BRANCH_CONTEXT_REQUIRED',
            ], 403));
        }
        $branchId = (int) $branchContext->getBranchId();

        // Check actor branch assignment unless actor has org-admin bypass
        if (! $branchContext->isOrgAdminBypass()) {
            $actorMembership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $actor->id)
                ->where('status', 'active')
                ->first();

            if (! $actorMembership) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Actor is not assigned to the active branch.',
                    'error' => 'ACTOR_BRANCH_MISMATCH',
                ], 403));
            }
        }

        // 4. Patient Validation (Strict Tenant Scoping)
        $patientId = (int) $data['patient_id'];
        $patient = Patient::where('tenant_id', $tenantId)->where('id', $patientId)->first();
        if (! $patient) {
            throw new HttpResponseException(response()->json([
                'message' => 'Patient not found in active clinic.',
                'error' => 'PATIENT_NOT_FOUND',
            ], 404));
        }

        // Check Patient Branch Assignment if branch assignments exist for patient
        $patientAssignmentsCount = PatientBranchAssignment::where('patient_id', $patientId)->count();
        if ($patientAssignmentsCount > 0) {
            $isAssignedToBranch = PatientBranchAssignment::where('patient_id', $patientId)
                ->where('branch_id', $branchId)
                ->exists();

            if (! $isAssignedToBranch && ! $branchContext->isOrgAdminBypass()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Patient is not assigned to the active branch.',
                    'error' => 'PATIENT_BRANCH_MISMATCH',
                ], 403));
            }
        }

        // 5. Preferred Dentist Validation (Optional)
        $preferredDentistUserId = isset($data['preferred_dentist_user_id']) && $data['preferred_dentist_user_id']
            ? (int) $data['preferred_dentist_user_id']
            : null;

        if ($preferredDentistUserId) {
            $dentistUser = User::where('id', $preferredDentistUserId)->first();
            if (! $dentistUser || $dentistUser->status !== 'active') {
                throw new HttpResponseException(response()->json([
                    'message' => 'Preferred dentist not found or inactive.',
                    'error' => 'INVALID_DENTIST_USER',
                ], 422));
            }

            $dentistProfile = DentistProfile::where('tenant_id', $tenantId)
                ->where('user_id', $preferredDentistUserId)
                ->first();

            if (! $dentistProfile || ! $dentistProfile->isVerified()) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Preferred dentist must hold an active, verified credential in this clinic.',
                    'error' => 'DENTIST_NOT_VERIFIED',
                ], 422));
            }

            $dentistBranchMembership = BranchMembership::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('user_id', $preferredDentistUserId)
                ->where('status', 'active')
                ->first();

            if (! $dentistBranchMembership) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Preferred dentist is not assigned to this branch.',
                    'error' => 'DENTIST_NOT_ASSIGNED_TO_BRANCH',
                ], 422));
            }
        }

        // 6. Time and Date Normalization
        $branch = Branch::where('tenant_id', $tenantId)->where('id', $branchId)->first();
        $timezone = $branch?->getTimezone() ?? 'Asia/Manila';

        $now = CarbonImmutable::now($timezone);
        $arrivalDay = $now->format('Y-m-d');
        $arrivedAt = $now->format('Y-m-d H:i:s');

        // 7. Idempotency Check
        $idempotencyKey = isset($data['idempotency_key']) ? trim((string) $data['idempotency_key']) : null;
        if ($idempotencyKey) {
            $existingIntake = WalkInIntake::where('tenant_id', $tenantId)
                ->where('idempotency_key', $idempotencyKey)
                ->first();

            if ($existingIntake) {
                return $existingIntake;
            }
        }

        // 8. Transactional Concurrency Control & Duplicate Arrival Prevention
        return DB::transaction(function () use (
            $tenantId,
            $branchId,
            $patientId,
            $preferredDentistUserId,
            $arrivalDay,
            $arrivedAt,
            $idempotencyKey,
            $data,
            $actor
        ) {
            // Atomically serialize concurrent walk-in intakes for the same patient via row-level lock
            Patient::where('tenant_id', $tenantId)
                ->where('id', $patientId)
                ->lockForUpdate()
                ->first();

            // Check if patient already has a pending walk-in intake for today in this branch
            $existingPendingIntake = WalkInIntake::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $patientId)
                ->where('arrival_day', $arrivalDay)
                ->pending()
                ->lockForUpdate()
                ->first();

            if ($existingPendingIntake) {
                throw new HttpResponseException(response()->json([
                    'message' => 'Patient is already recorded as arrived and waiting in intake today.',
                    'error' => 'duplicate_walk_in',
                    'intake_id' => $existingPendingIntake->id,
                ], 409));
            }

            // Existing appointment correlation: If patient already has an open/in-flight scheduled appointment today, link it
            $existingAppt = Appointment::where('tenant_id', $tenantId)
                ->where('branch_id', $branchId)
                ->where('patient_id', $patientId)
                ->where('appointment_day', $arrivalDay)
                ->openOrInFlight()
                ->lockForUpdate()
                ->first();

            $appointmentId = $existingAppt?->id;

            // 9. Persist WalkInIntake
            $notes = isset($data['notes']) ? trim((string) $data['notes']) : null;
            if ($notes === '') {
                $notes = null;
            }

            $walkIn = WalkInIntake::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_id' => $patientId,
                'appointment_id' => $appointmentId,
                'preferred_dentist_user_id' => $preferredDentistUserId,
                'arrival_day' => $arrivalDay,
                'arrived_at' => $arrivedAt,
                'intake_status' => 'pending_intake',
                'source' => 'reception_walk_in',
                'notes' => $notes,
                'recorded_by_user_id' => $actor->id,
                'idempotency_key' => $idempotencyKey,
            ]);

            // 10. Structured Security Audit Event (ZERO PHI plaintext)
            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: $actor->id,
                action: 'walk_in.arrival_registered',
                tenantId: $tenantId,
                resourceType: 'walk_in_intake',
                resourceId: $walkIn->id,
                context: [
                    'walk_in_id' => $walkIn->id,
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'patient_id' => $patientId,
                    'appointment_id' => $appointmentId,
                    'preferred_dentist_user_id' => $preferredDentistUserId,
                    'arrival_day' => $arrivalDay,
                    'arrived_at' => $arrivedAt,
                ]
            );

            // 11. Outbox record for SSE publication (PHI-free)
            $this->changePublisher->record(
                $tenantId,
                $branchId,
                CalendarChangePublisher::WALK_IN_REGISTERED,
                $appointmentId,
                1,
                null,
                $arrivalDay,
                $preferredDentistUserId
            );

            return $walkIn;
        }, 3);
    }
}
