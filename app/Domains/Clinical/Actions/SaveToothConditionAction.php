<?php

namespace App\Domains\Clinical\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\TenantMembership;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\BadRequestHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class SaveToothConditionAction
{
    public const VALID_CONDITIONS = [
        'sound',
        'caries',
        'restored',
        'missing',
        'crown',
        'rct',
        'extraction_indicated',
        'implant',
    ];

    public const VALID_TEETH = [
        11, 12, 13, 14, 15, 16, 17, 18,
        21, 22, 23, 24, 25, 26, 27, 28,
        31, 32, 33, 34, 35, 36, 37, 38,
        41, 42, 43, 44, 45, 46, 47, 48,
    ];

    public function __construct(
        protected GetPatientOdontogramAction $getOdontogramAction
    ) {}

    /**
     * Records or updates tooth condition and surfaces for a patient encounter.
     */
    public function execute(int $patientId, ?int $visitId, User $actor, array $payload): array
    {
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = BranchContext::current()?->getBranchId();

        // 1. Verify Tenant Boundary & Membership
        $membership = TenantMembership::where('tenant_id', $tenantId)
            ->where('user_id', $actor->id)
            ->where('status', 'active')
            ->first();

        if (! $membership) {
            throw new AccessDeniedHttpException('User does not belong to active tenant.');
        }

        // 2. Role authorization (Doctor only or tenant admin)
        if (! in_array($membership->role, ['doctor', 'admin', 'org_owner'], true) && $actor->role !== 'doctor') {
            throw new AccessDeniedHttpException('Only authorized dental practitioners can update tooth conditions.');
        }

        // 3. Verify Patient exists in Tenant
        $patient = Patient::where('id', $patientId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patient) {
            throw new NotFoundHttpException('Patient not found in this tenant.');
        }

        // 4. If Visit provided, verify visit in Tenant
        if ($visitId) {
            $visit = PatientVisit::where('id', $visitId)
                ->where('tenant_id', $tenantId)
                ->first();

            if (! $visit) {
                throw new NotFoundHttpException('Encounter visit not found.');
            }
            if (! $branchId) {
                $branchId = $visit->branch_id;
            }
        }

        // 5. Validate input payload
        $toothNumbers = $payload['tooth_numbers'] ?? [];
        if (! is_array($toothNumbers) || empty($toothNumbers)) {
            if (isset($payload['tooth_number'])) {
                $toothNumbers = [(int) $payload['tooth_number']];
            } else {
                throw new BadRequestHttpException('At least one tooth number must be specified.');
            }
        }

        $condition = strtolower(trim((string) ($payload['condition'] ?? '')));
        if (! in_array($condition, self::VALID_CONDITIONS, true)) {
            throw new BadRequestHttpException('Invalid tooth condition specified: ' . $condition);
        }

        $surfaces = $payload['surfaces'] ?? 'whole';
        if (is_array($surfaces)) {
            $surfaces = empty($surfaces) ? 'whole' : implode(',', array_map('trim', $surfaces));
        }

        $severity = ! empty($payload['severity']) ? trim((string) $payload['severity']) : null;
        $notes = ! empty($payload['notes']) ? trim((string) $payload['notes']) : null;

        // 6. Execute atomic persistence
        DB::transaction(function () use (
            $toothNumbers,
            $condition,
            $surfaces,
            $severity,
            $notes,
            $patientId,
            $visitId,
            $tenantId,
            $branchId,
            $actor
        ) {
            foreach ($toothNumbers as $tooth) {
                $tooth = (int) $tooth;
                if (! in_array($tooth, self::VALID_TEETH, true)) {
                    continue;
                }

                if ($condition === 'sound') {
                    // Mark previous active conditions as inactive
                    PatientToothRecord::where('tenant_id', $tenantId)
                        ->where('patient_id', $patientId)
                        ->where('tooth_number', $tooth)
                        ->where('is_active', true)
                        ->update(['is_active' => false]);

                    // Add healthy record
                    PatientToothRecord::create([
                        'tenant_id'           => $tenantId,
                        'branch_id'           => $branchId,
                        'patient_id'          => $patientId,
                        'visit_id'            => $visitId,
                        'tooth_number'        => $tooth,
                        'surface'             => 'whole',
                        'condition'           => 'sound',
                        'severity'            => null,
                        'notes'               => $notes ?: 'Marked healthy/sound',
                        'recorded_by_user_id' => $actor->id,
                        'recorded_at'         => now(),
                        'is_active'           => true,
                    ]);
                } else {
                    // Deactivate prior whole or same surface records
                    if ($surfaces === 'whole' || in_array($condition, ['missing', 'crown', 'implant'], true)) {
                        PatientToothRecord::where('tenant_id', $tenantId)
                            ->where('patient_id', $patientId)
                            ->where('tooth_number', $tooth)
                            ->where('is_active', true)
                            ->update(['is_active' => false]);
                    }

                    PatientToothRecord::create([
                        'tenant_id'           => $tenantId,
                        'branch_id'           => $branchId,
                        'patient_id'          => $patientId,
                        'visit_id'            => $visitId,
                        'tooth_number'        => $tooth,
                        'surface'             => $surfaces,
                        'condition'           => $condition,
                        'severity'            => $severity,
                        'notes'               => $notes,
                        'recorded_by_user_id' => $actor->id,
                        'recorded_at'         => now(),
                        'is_active'           => true,
                    ]);
                }
            }
        });

        // 7. Re-compile complete odontogram state
        return $this->getOdontogramAction->execute($patientId, $tenantId);
    }
}

