<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Billing\Services\ClinicPackageListingService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\ProcedureTemplate;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;

/**
 * Unified administrator-only "Clinic Packages & Services" console.
 *
 * ONE page, TWO management sections, EXISTING canonical data sources:
 *  - Clinic Packages            -> `clinic_packages` (ClinicPackage, canonical package actions unchanged)
 *  - Service & Procedure Fees   -> `procedure_templates` (ProcedureTemplate, consumed by DIC Quick Add / Procedure Catalog)
 *
 * No tables are merged or duplicated. Authorization is enforced server-side (tenant-wide Clinic Administrator
 * standing from the tenant membership) on the page and on every catalog mutation.
 */
class ClinicPackagesServicesController extends Controller
{
    public function __construct(
        private readonly ClinicAdminWorkspaceService $adminWorkspace,
        private readonly ClinicPackageListingService $packageListing,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly CapabilityResolver $capabilityResolver,
        private readonly SecurityAuditService $auditService,
    ) {}

    public function index(Request $request): Response
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $this->adminWorkspace->assertTenantWideAdmin($user, $tenantId);
        $ctx = $this->adminWorkspace->resolveContext($user, $tenantId, $branchContext?->getBranchId() ? (int) $branchContext->getBranchId() : null, $request);

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $isReadOnly = $effectiveAccess->isReadOnly() || (bool) ($ctx['is_read_only'] ?? false);
        $packagesLocked = ! $effectiveAccess->hasFeature('clinic_billing') && ! $effectiveAccess->hasFeature('billing');
        if ($packagesLocked) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and services catalog require a Pro subscription.');
        }

        $listing = $packagesLocked
            ? null
            : $this->packageListing->listing($request, $tenantId);

        $canManagePackages = ! $packagesLocked
            && ! $isReadOnly
            && $user !== null
            && $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext);

        $tab = (string) $request->query('tab', 'packages');
        if (! in_array($tab, ['packages', 'services'], true)) {
            $tab = 'packages';
        }

        return Inertia::render('Admin/PackagesServices', [
            'adminPermissions' => $ctx['permissions'],
            'seatGovernance' => $this->adminWorkspace->resolveTenantQuotas($tenantId),
            'activeTab' => $tab,
            'packagesLocked' => $packagesLocked,
            'packages' => $listing['packages'] ?? ['data' => [], 'current_page' => 1, 'last_page' => 1, 'total' => 0, 'per_page' => 15],
            'filters' => $listing['filters'] ?? ['search' => '', 'status' => 'ALL', 'payment_type' => 'ALL'],
            'isReadOnly' => $isReadOnly,
            'canManagePackages' => $canManagePackages,
            'canManageCatalog' => ! $isReadOnly,
            'procedureTemplates' => $this->catalogRows($tenantId),
        ]);
    }

    public function storeService(Request $request): JsonResponse
    {
        $tenantId = $this->authorizeCatalogWrite($request);

        $validated = $this->validateService($request, $tenantId);

        $template = ProcedureTemplate::create([
            'tenant_id' => $tenantId,
            'trigger_keyword' => $this->normalizeKeyword($validated['trigger_keyword']),
            'finding_text' => trim($validated['finding_text']),
            'default_fee' => (float) $validated['default_fee'],
            'clinical_summary' => $validated['clinical_summary'] ?? null,
            'tooth_number_hint' => $validated['tooth_number_hint'] ?? null,
            'is_active' => true,
        ]);

        $this->audit($request, 'clinic.procedure_template.created', $tenantId, $template);

        return response()->json([
            'success' => true,
            'template' => $this->row($template),
            'message' => "Service '{$template->finding_text}' added to the fee catalog.",
        ], 201);
    }

    public function updateService(Request $request, int $templateId): JsonResponse
    {
        $tenantId = $this->authorizeCatalogWrite($request);
        $template = ProcedureTemplate::where('tenant_id', $tenantId)->findOrFail($templateId);

        $validated = $this->validateService($request, $tenantId, $template->id);

        // Only the catalog DEFAULT changes. Fees already recorded on treatment ledger rows / invoices are snapshots
        // and are intentionally never rewritten here.
        $template->update([
            'trigger_keyword' => $this->normalizeKeyword($validated['trigger_keyword']),
            'finding_text' => trim($validated['finding_text']),
            'default_fee' => (float) $validated['default_fee'],
            'clinical_summary' => array_key_exists('clinical_summary', $validated) ? $validated['clinical_summary'] : $template->clinical_summary,
            'tooth_number_hint' => array_key_exists('tooth_number_hint', $validated) ? $validated['tooth_number_hint'] : $template->tooth_number_hint,
        ]);

        $this->audit($request, 'clinic.procedure_template.updated', $tenantId, $template);

        return response()->json([
            'success' => true,
            'template' => $this->row($template->fresh()),
            'message' => "Service '{$template->finding_text}' updated.",
        ]);
    }

    public function destroyService(Request $request, int $templateId): JsonResponse
    {
        $tenantId = $this->authorizeCatalogWrite($request);
        $template = ProcedureTemplate::where('tenant_id', $tenantId)->findOrFail($templateId);

        $name = $template->finding_text;

        $this->audit($request, 'clinic.procedure_template.deleted', $tenantId, $template);

        $template->delete();

        return response()->json([
            'success' => true,
            'message' => "Service '{$name}' deleted from the fee catalog.",
        ]);
    }

    public function setServiceActive(Request $request, int $templateId): JsonResponse
    {
        $tenantId = $this->authorizeCatalogWrite($request);
        $template = ProcedureTemplate::where('tenant_id', $tenantId)->findOrFail($templateId);

        $validated = $request->validate(['is_active' => ['required', 'boolean']]);
        $template->update(['is_active' => (bool) $validated['is_active']]);

        $this->audit(
            $request,
            $template->is_active ? 'clinic.procedure_template.activated' : 'clinic.procedure_template.deactivated',
            $tenantId,
            $template
        );

        return response()->json([
            'success' => true,
            'template' => $this->row($template->fresh()),
            'message' => $template->is_active
                ? "Service '{$template->finding_text}' activated."
                : "Service '{$template->finding_text}' deactivated. It no longer appears in Quick Add or the Procedure Catalog.",
        ]);
    }

    private function authorizeCatalogWrite(Request $request): int
    {
        $tenantContext = TenantContext::require();
        $tenantId = (int) $tenantContext->getTenantId();

        $this->adminWorkspace->assertTenantWideAdmin($request->user(), $tenantId);

        if ($this->entitlementResolver->resolveForTenant($tenantId)->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Service catalog modifications are disabled while the subscription is in read-only mode.');
        }

        return $tenantId;
    }

    /**
     * @return array<string, mixed>
     */
    private function validateService(Request $request, int $tenantId, ?int $ignoreId = null): array
    {
        $request->merge([
            'trigger_keyword' => $this->normalizeKeyword((string) $request->input('trigger_keyword', '')),
        ]);

        return $request->validate([
            'trigger_keyword' => [
                'required', 'string', 'max:60',
                Rule::unique('procedure_templates', 'trigger_keyword')
                    ->where(fn ($q) => $q->where('tenant_id', $tenantId)->whereNull('doctor_id'))
                    ->ignore($ignoreId),
            ],
            'finding_text' => ['required', 'string', 'max:255'],
            'default_fee' => ['required', 'numeric', 'min:0', 'max:99999999.99'],
            'clinical_summary' => ['nullable', 'string', 'max:500'],
            'tooth_number_hint' => ['nullable', 'string', 'max:30'],
        ]);
    }

    private function normalizeKeyword(string $keyword): string
    {
        return strtolower(ltrim(trim($keyword), ':'));
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function catalogRows(int $tenantId): array
    {
        return ProcedureTemplate::where('tenant_id', $tenantId)
            ->orderBy('sort_order')
            ->orderBy('trigger_keyword')
            ->get()
            ->map(fn (ProcedureTemplate $pt) => $this->row($pt))
            ->values()
            ->all();
    }

    /**
     * @return array<string, mixed>
     */
    private function row(ProcedureTemplate $pt): array
    {
        return [
            'id' => (int) $pt->id,
            'trigger_keyword' => $pt->trigger_keyword,
            'finding_text' => $pt->finding_text,
            'default_fee' => (float) $pt->default_fee,
            'clinical_summary' => $pt->clinical_summary,
            'tooth_number_hint' => $pt->tooth_number_hint,
            'is_active' => (bool) $pt->is_active,
            'is_personal' => $pt->doctor_id !== null,
        ];
    }

    private function audit(Request $request, string $action, int $tenantId, ProcedureTemplate $template): void
    {
        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $request->user()->id,
            action: $action,
            tenantId: $tenantId,
            resourceType: 'procedure_template',
            resourceId: (int) $template->id,
            context: [
                'trigger_keyword' => $template->trigger_keyword,
                'default_fee' => (float) $template->default_fee,
                'is_active' => (bool) $template->is_active,
            ]
        );
    }
}
