<?php

namespace App\Domains\Clinical\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\PatientToothRecord;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use App\Models\VisitTreatmentLedger;
use Carbon\CarbonImmutable;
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

    public const VALID_TREATMENT_STATUSES = [
        'existing',
        'proposed',
        'in_progress',
        'completed',
    ];

    public const VALID_TEETH = [
        // Adult / Permanent (32 teeth)
        11, 12, 13, 14, 15, 16, 17, 18,
        21, 22, 23, 24, 25, 26, 27, 28,
        31, 32, 33, 34, 35, 36, 37, 38,
        41, 42, 43, 44, 45, 46, 47, 48,
        // Primary / Deciduous (20 teeth)
        51, 52, 53, 54, 55,
        61, 62, 63, 64, 65,
        71, 72, 73, 74, 75,
        81, 82, 83, 84, 85,
    ];

    public function __construct(
        protected GetPatientOdontogramAction $getOdontogramAction
    ) {}

    /**
     * Records or updates tooth condition, surfaces, and treatment status for a patient encounter,
     * optionally syncing proposed/completed procedures to the Digital Index Card without fabricating receipts.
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

        // 2. Role & Credential Authorization (Verified Dentist strictly required in team mode; waived in Solo Practice mode)
        $tenantContext = TenantContext::current();
        $branchContext = BranchContext::current();
        $tenantOperationsMode = $tenantContext?->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext?->getOperationsMode() ?? ($branchId ? Branch::withoutGlobalScopes()->find((int) $branchId)?->operations_mode : null) ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $membership->role ?: ($tenantContext?->getRole() ?: $actor->role);
        $isSoloClinician = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin', 'doctor'], true);

        if (! $isSoloClinician && ! $actor->isVerifiedDentist($tenantId)) {
            throw new AccessDeniedHttpException('Only verified dental practitioners can update tooth conditions.');
        }

        // 3. Verify Patient exists in Tenant
        $patient = Patient::where('id', $patientId)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patient) {
            throw new NotFoundHttpException('Patient not found in this tenant.');
        }

        if ($patient->isArchived() || $patient->isDeceased()) {
            abort(422, 'PATIENT_RECORD_READ_ONLY: Cannot chart tooth conditions on an archived or deceased patient.');
        }

        // 4. If Visit provided, verify visit in Tenant, Patient match, Branch isolation & open status
        $visit = null;
        if ($visitId) {
            $visit = PatientVisit::where('id', $visitId)
                ->where('tenant_id', $tenantId)
                ->first();

            if (! $visit || (int) $visit->patient_id !== (int) $patientId) {
                throw new NotFoundHttpException('Encounter visit not found for this patient.');
            }
            if ($branchId && ! ($branchContext?->isOrgAdminBypass() ?? false) && (int) $visit->branch_id !== (int) $branchId) {
                throw new AccessDeniedHttpException('Cross-branch clinical encounter access is forbidden.');
            }
            if ($visit->status === 'completed') {
                abort(422, 'Cannot modify odontogram on a completed encounter.');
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
            throw new BadRequestHttpException('Invalid tooth condition specified: '.$condition);
        }

        $treatmentStatus = strtolower(trim((string) ($payload['treatment_status'] ?? 'existing')));
        if (! in_array($treatmentStatus, self::VALID_TREATMENT_STATUSES, true)) {
            $treatmentStatus = 'existing';
        }

        $rawSurfaces = $payload['surfaces'] ?? 'whole';
        $surfaceTokensRaw = is_array($rawSurfaces)
            ? $rawSurfaces
            : explode(',', (string) $rawSurfaces);
        $surfaceTokens = [];
        foreach ($surfaceTokensRaw as $token) {
            $trimmed = trim((string) $token);
            if ($trimmed === '') {
                continue;
            }
            $canonical = match (strtolower($trimmed)) {
                'whole' => 'whole',
                'm', 'mesial' => 'M',
                'd', 'distal' => 'D',
                'o', 'occlusal', 'i', 'incisal' => 'O',
                'b', 'buccal', 'f', 'facial' => 'B',
                'l', 'lingual', 'p', 'palatal' => 'L',
                default => strtoupper($trimmed),
            };
            if (! in_array($canonical, $surfaceTokens, true)) {
                $surfaceTokens[] = $canonical;
            }
        }
        $surfaces = empty($surfaceTokens) ? 'whole' : implode(',', $surfaceTokens);

        $severity = ! empty($payload['severity']) ? trim((string) $payload['severity']) : null;
        $notes = ! empty($payload['notes']) ? trim((string) $payload['notes']) : null;
        $procedureName = ! empty($payload['procedure_name']) ? trim((string) $payload['procedure_name']) : null;
        $syncToLedger = isset($payload['sync_to_ledger']) ? (bool) $payload['sync_to_ledger'] : true;
        $fee = isset($payload['fee']) ? round((float) $payload['fee'], 2) : 0.00;

        // 6. Execute atomic persistence
        DB::transaction(function () use (
            $toothNumbers,
            $condition,
            $treatmentStatus,
            $procedureName,
            $surfaces,
            $severity,
            $notes,
            $syncToLedger,
            $fee,
            $patientId,
            $visitId,
            $tenantId,
            $branchId,
            $actor
        ) {
            foreach ($toothNumbers as $tooth) {
                $tooth = (int) $tooth;
                if (! in_array($tooth, self::VALID_TEETH, true)) {
                    throw new BadRequestHttpException("Invalid FDI tooth number: {$tooth}");
                }

                $dentitionType = $tooth >= 51 ? 'primary' : 'permanent';

                if ($condition === 'sound') {
                    PatientToothRecord::where('tenant_id', $tenantId)
                        ->where('patient_id', $patientId)
                        ->where('tooth_number', $tooth)
                        ->where('is_active', true)
                        ->lockForUpdate()
                        ->update(['is_active' => false]);

                    PatientToothRecord::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'patient_id' => $patientId,
                        'visit_id' => $visitId,
                        'tooth_number' => $tooth,
                        'dentition_type' => $dentitionType,
                        'surface' => 'whole',
                        'condition' => 'sound',
                        'treatment_status' => 'existing',
                        'severity' => null,
                        'notes' => $notes ?: 'Marked healthy/sound',
                        'recorded_by_user_id' => $actor->id,
                        'recorded_at' => now(),
                        'is_active' => true,
                    ]);
                } else {
                    $existingActive = PatientToothRecord::where('tenant_id', $tenantId)
                        ->where('patient_id', $patientId)
                        ->where('tooth_number', $tooth)
                        ->where('visit_id', $visitId)
                        ->where('is_active', true)
                        ->first();

                    $linkedLedgerId = $existingActive?->linked_ledger_id;

                    if ($surfaces === 'whole' || in_array($condition, ['missing', 'crown', 'implant'], true)) {
                        PatientToothRecord::where('tenant_id', $tenantId)
                            ->where('patient_id', $patientId)
                            ->where('tooth_number', $tooth)
                            ->where('is_active', true)
                            ->lockForUpdate()
                            ->update(['is_active' => false]);
                    }

                    if ($syncToLedger && $visitId && $branchId) {
                        $ledgerStatus = match ($treatmentStatus) {
                            'proposed' => 'planned',
                            'completed' => 'completed',
                            default => 'in_progress',
                        };
                        $findingText = $procedureName ?: ucfirst(str_replace('_', ' ', $condition)).($surfaces !== 'whole' ? " ({$surfaces})" : '');
                        $ledgerBranch = Branch::withoutGlobalScopes()
                            ->where('tenant_id', $tenantId)
                            ->find($branchId);
                        $ledgerTimezone = $ledgerBranch?->getTimezone() ?? 'Asia/Manila';

                        if ($linkedLedgerId) {
                            $existingRow = VisitTreatmentLedger::where('id', $linkedLedgerId)
                                ->where('tenant_id', $tenantId)
                                ->where('is_deleted', false)
                                ->first();
                            if ($existingRow) {
                                $existingRow->finding = $findingText;
                                $existingRow->status = $ledgerStatus;
                                if ($notes) {
                                    $existingRow->remarks = $notes;
                                }
                                $existingRow->save();
                            } else {
                                $linkedLedgerId = null;
                            }
                        }

                        if (! $linkedLedgerId) {
                            $ledgerRow = VisitTreatmentLedger::create([
                                'tenant_id' => $tenantId,
                                'branch_id' => $branchId,
                                'patient_id' => $patientId,
                                'doctor_id' => $actor->id,
                                'visit_id' => $visitId,
                                'ledger_date' => CarbonImmutable::now($ledgerTimezone)->toDateString(),
                                'tooth_number' => (string) $tooth,
                                'finding' => $findingText,
                                'remarks' => $notes,
                                'fee' => $fee,
                                'discount_amount' => 0.00,
                                'paid_amount' => 0.00, // Never fabricates a paid receipt from Odontogram charting
                                'status' => $ledgerStatus,
                                'signed_by_user_id' => $actor->id,
                                'sort_order' => 99,
                                'is_deleted' => false,
                            ]);
                            $linkedLedgerId = $ledgerRow->id;
                        }
                    }

                    PatientToothRecord::create([
                        'tenant_id' => $tenantId,
                        'branch_id' => $branchId,
                        'patient_id' => $patientId,
                        'visit_id' => $visitId,
                        'linked_ledger_id' => $linkedLedgerId,
                        'tooth_number' => $tooth,
                        'dentition_type' => $dentitionType,
                        'surface' => $surfaces,
                        'condition' => $condition,
                        'treatment_status' => $treatmentStatus,
                        'procedure_name' => $procedureName,
                        'severity' => $severity,
                        'notes' => $notes,
                        'recorded_by_user_id' => $actor->id,
                        'recorded_at' => now(),
                        'is_active' => true,
                    ]);
                }
            }
        });

        // 7. Re-compile complete odontogram state
        return $this->getOdontogramAction->execute($patientId, $tenantId);
    }
}
