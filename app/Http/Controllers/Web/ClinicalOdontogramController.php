<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\GetPatientOdontogramAction;
use App\Domains\Clinical\Actions\SaveToothConditionAction;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\PatientVisit;
use App\Models\Tenant;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ClinicalOdontogramController extends Controller
{
    public function __construct(
        protected GetPatientOdontogramAction $getOdontogramAction,
        protected SaveToothConditionAction $saveToothConditionAction
    ) {}

    /**
     * Retrieve current 32-tooth odontogram state and historical findings.
     */
    public function show(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Branch Isolation
        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical encounter access is forbidden.');
        }

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, false);

        $actor = $request->user();
        $capabilityResolver = app(\App\Domains\Subscription\Contracts\CapabilityResolver::class);

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $canReadOdontogram = $actor && (
            $isSoloPracticeAdmin
            || $actor->isVerifiedDentist($tenantId)
            || $capabilityResolver->can($actor, 'odontogram.read', $tenantContext, $branchContext)
            || $capabilityResolver->can($actor, 'clinical_records.read', $tenantContext, $branchContext)
            || $capabilityResolver->can($actor, 'clinical_records.read_limited', $tenantContext, $branchContext)
        );
        if (! $canReadOdontogram) {
            abort(403, 'UNAUTHORIZED_ODONTOGRAM_READ: Caller is not authorized to view the clinical odontogram.');
        }

        $odontogram = $this->getOdontogramAction->execute($patientVisit->patient_id, $tenantId);

        return response()->json([
            'success'    => true,
            'odontogram' => $odontogram,
        ]);
    }

    /**
     * Record or update conditions for selected teeth.
     */
    public function store(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        // Enforce subscription operational write check (Expired Clinic B)
        $this->assertClinicalWriteAllowed($tenantId);

        $actor = $request->user();

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $capabilityResolver = app(\App\Domains\Subscription\Contracts\CapabilityResolver::class);
        if (! $isSoloPracticeAdmin && (! $actor || ! $actor->isVerifiedDentist($tenantId) || ! $capabilityResolver->can($actor, 'clinical_records.write', $tenantContext, $branchContext))) {
            abort(403, 'UNAUTHORIZED_ODONTOGRAM_WRITE: Only a verified dentist can modify the odontogram.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();
        if ($tenantTracksBranches && $branchId > 0 && ! ($branchContext->isOrgAdminBypass() ?? false) && ! $actor->getActiveBranchMembership($tenantId, $branchId)) {
            abort(403, 'Doctor does not hold active membership in the selected branch.');
        }

        $validSurfaces = ['whole', 'M', 'D', 'O', 'I', 'B', 'F', 'L', 'P', 'mesial', 'distal', 'occlusal', 'incisal', 'buccal', 'facial', 'lingual', 'palatal'];

        $validated = $request->validate([
            'tooth_numbers' => 'required|array|min:1',
            'tooth_numbers.*' => ['required', 'integer', Rule::in(SaveToothConditionAction::VALID_TEETH)],
            'condition' => ['required', 'string', Rule::in(SaveToothConditionAction::VALID_CONDITIONS)],
            'treatment_status' => ['nullable', 'string', Rule::in(SaveToothConditionAction::VALID_TREATMENT_STATUSES)],
            'surfaces' => [
                'nullable',
                function (string $attribute, mixed $value, \Closure $fail) use ($validSurfaces): void {
                    $tokens = is_array($value)
                        ? $value
                        : array_filter(array_map('trim', explode(',', (string) $value)), static fn (string $v) => $v !== '');
                    foreach ($tokens as $token) {
                        if (! in_array($token, $validSurfaces, true)) {
                            $fail("The selected surface '{$token}' is invalid.");
                        }
                    }
                },
            ],
            'severity' => 'nullable|string|max:30',
            'notes' => 'nullable|string|max:1000',
            'procedure_name' => 'nullable|string|max:255',
            'sync_to_ledger' => 'nullable|boolean',
            'fee' => 'nullable|numeric|min:0',
        ]);

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Branch Isolation
        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical encounter access is forbidden.');
        }

        if ($patientVisit->status === 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Cannot modify odontogram on a completed encounter.',
            ], 422);
        }

        $odontogram = $this->saveToothConditionAction->execute(
            $patientVisit->patient_id,
            $patientVisit->id,
            $actor,
            $validated
        );

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'odontogram.condition_recorded',
            tenantId: $tenantId,
            resourceType: 'patient_visit',
            resourceId: $patientVisit->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'tooth_numbers' => $request->input('tooth_numbers'),
                'condition' => $request->input('condition'),
            ]
        );

        return response()->json([
            'success'    => true,
            'odontogram' => $odontogram,
            'message'    => 'Tooth condition recorded successfully.',
        ]);
    }

    /**
     * Clear / reset condition for selected teeth to healthy/sound.
     */
    public function clear(Request $request, int $visit): JsonResponse
    {
        $tenantContext = TenantContext::current();
        if (! $tenantContext) {
            abort(403, 'TENANT_CONTEXT_REQUIRED');
        }

        $branchContext = BranchContext::current();
        if (! $branchContext) {
            abort(403, 'BRANCH_ACCESS_DENIED');
        }

        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) $branchContext->getBranchId();

        // Enforce subscription operational write check (Expired Clinic B)
        $this->assertClinicalWriteAllowed($tenantId);

        $actor = $request->user();

        $tenantOperationsMode = $tenantContext->getOperationsMode() ?? Tenant::withoutGlobalScopes()->find($tenantId)?->operations_mode ?? 'team_based';
        $branchOperationsMode = $branchContext->getOperationsMode() ?? Branch::withoutGlobalScopes()->find($branchId)?->operations_mode ?? 'inherited';
        $effectiveMode = ($branchOperationsMode && $branchOperationsMode !== 'inherited') ? $branchOperationsMode : $tenantOperationsMode;
        $isSoloPractice = ($effectiveMode === 'solo_practice');
        $actorRole = $tenantContext->getRole() ?: $actor->role;
        $isSoloPracticeAdmin = $isSoloPractice && in_array($actorRole, ['org_owner', 'admin', 'branch_admin'], true);

        $capabilityResolver = app(\App\Domains\Subscription\Contracts\CapabilityResolver::class);
        if (! $isSoloPracticeAdmin && (! $actor || ! $actor->isVerifiedDentist($tenantId) || ! $capabilityResolver->can($actor, 'clinical_records.write', $tenantContext, $branchContext))) {
            abort(403, 'UNAUTHORIZED_ODONTOGRAM_WRITE: Only a verified dentist can modify the odontogram.');
        }

        $tenantTracksBranches = BranchMembership::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->exists();
        if ($tenantTracksBranches && $branchId > 0 && ! ($branchContext->isOrgAdminBypass() ?? false) && ! $actor->getActiveBranchMembership($tenantId, $branchId)) {
            abort(403, 'Doctor does not hold active membership in the selected branch.');
        }

        $request->validate([
            'tooth_numbers' => 'required|array|min:1',
            'tooth_numbers.*' => ['required', 'integer', Rule::in(SaveToothConditionAction::VALID_TEETH)],
        ]);

        $patientVisit = PatientVisit::where('id', $visit)
            ->where('tenant_id', $tenantId)
            ->first();

        if (! $patientVisit) {
            throw new NotFoundHttpException('Encounter visit not found.');
        }

        // Branch Isolation
        if (! ($branchContext->isOrgAdminBypass() ?? false) && (int) $patientVisit->branch_id !== $branchId) {
            abort(403, 'Cross-branch clinical encounter access is forbidden.');
        }

        if ($patientVisit->status === 'completed') {
            return response()->json([
                'success' => false,
                'message' => 'Cannot modify odontogram on a completed encounter.',
            ], 422);
        }

        $payload = [
            'tooth_numbers' => $request->input('tooth_numbers'),
            'condition'     => 'sound',
            'notes'         => 'Marked healthy/cleared',
        ];

        $odontogram = $this->saveToothConditionAction->execute(
            $patientVisit->patient_id,
            $patientVisit->id,
            $actor,
            $payload
        );

        app(SecurityAuditService::class)->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'odontogram.cleared',
            tenantId: $tenantId,
            resourceType: 'patient_visit',
            resourceId: $patientVisit->id,
            context: [
                'visit_id' => $patientVisit->id,
                'patient_id' => $patientVisit->patient_id,
                'branch_id' => $patientVisit->branch_id,
                'tooth_numbers' => $request->input('tooth_numbers'),
            ]
        );

        return response()->json([
            'success'    => true,
            'odontogram' => $odontogram,
            'message'    => 'Selected teeth marked healthy.',
        ]);
    }

    private function assertClinicalWriteAllowed(int $tenantId): void
    {
        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, true);
    }
}
