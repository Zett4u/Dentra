<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\GetPatientOdontogramAction;
use App\Domains\Clinical\Actions\SaveToothConditionAction;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\PatientVisit;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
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

        $request->validate([
            'tooth_numbers' => 'required|array|min:1',
            'tooth_numbers.*' => 'integer',
            'condition' => 'required|string',
            'surfaces' => 'nullable',
            'severity' => 'nullable|string|max:30',
            'notes' => 'nullable|string|max:1000',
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

        $odontogram = $this->saveToothConditionAction->execute(
            $patientVisit->patient_id,
            $patientVisit->id,
            $request->user(),
            $request->all()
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

        $request->validate([
            'tooth_numbers' => 'required|array|min:1',
            'tooth_numbers.*' => 'integer',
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

        $payload = [
            'tooth_numbers' => $request->input('tooth_numbers'),
            'condition'     => 'sound',
            'notes'         => 'Marked healthy/cleared',
        ];

        $odontogram = $this->saveToothConditionAction->execute(
            $patientVisit->patient_id,
            $patientVisit->id,
            $request->user(),
            $payload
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
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Clinical record modifications are disabled while the subscription is in read-only mode.');
        }
    }
}
