<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Clinical\Actions\GetProcedureTemplatesAction;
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
        $tenantId = (int) TenantContext::current()->getTenantId();
        $branchId = (int) BranchContext::current()->getBranchId();
        $user = $request->user();
        $doctorId = ($user && in_array($user->role ?? '', ['doctor', 'dentist'])) ? (int) $user->id : null;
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

