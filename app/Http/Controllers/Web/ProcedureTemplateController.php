<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\GetProcedureTemplatesAction;
use App\Domains\Clinical\Support\ClinicalPlanGate;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ProcedureTemplateController extends Controller
{
    public function __construct(
        protected GetProcedureTemplatesAction $getTemplatesAction
    ) {}

    /**
     * Retrieve procedure templates for treatment ledger autocomplete and catalog menu.
     * Legacy Parity: /get_procedure_templates.php?q=ext
     */
    public function index(Request $request): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $branchId = (int) ($branchContext?->getBranchId() ?? 0);
        $user = $request->user();

        $effectiveAccess = app(EntitlementResolver::class)->resolveForTenant($tenantId);
        ClinicalPlanGate::assertAllowed($effectiveAccess, false);

        $capabilityResolver = app(CapabilityResolver::class);
        $canReadCatalog = $user && (
            $capabilityResolver->can($user, 'clinical_records.read', $tenantContext, $branchContext)
            || $capabilityResolver->can($user, 'visits.open', $tenantContext, $branchContext)
            || $capabilityResolver->can($user, 'appointments.view', $tenantContext, $branchContext)
        );

        if (! $canReadCatalog) {
            abort(403, 'UNAUTHORIZED_PROCEDURE_CATALOG: Insufficient capability to view the procedure catalog.');
        }

        $role = $tenantContext->getRole() ?: ($user?->role ?? '');
        $doctorId = ($user && in_array($role, ['doctor', 'dentist'], true)) ? (int) $user->id : null;
        $query = $request->query('q');

        $templates = $this->getTemplatesAction->execute(
            tenantId: $tenantId,
            doctorId: $doctorId,
            query: is_string($query) ? $query : null,
            branchId: $branchId > 0 ? $branchId : null
        );

        return response()->json([
            'success' => true,
            'templates' => $templates,
        ]);
    }
}

