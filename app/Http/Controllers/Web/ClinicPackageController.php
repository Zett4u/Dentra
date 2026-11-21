<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\ArchiveClinicPackageAction;
use App\Domains\Billing\Actions\CreateClinicPackageAction;
use App\Domains\Admin\Services\ClinicAdminWorkspaceService;
use App\Domains\Billing\Actions\UpdateClinicPackageAction;
use App\Domains\Billing\Services\ClinicPackageListingService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\ClinicPackage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class ClinicPackageController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
        private readonly ClinicAdminWorkspaceService $adminWorkspace,
        private readonly ClinicPackageListingService $listingService,
    ) {}

    /**
     * Legacy package listing endpoint (administrator-only).
     *
     * Package management now lives inside the unified "Clinic Packages & Services" console. Authorized Clinic
     * Administrators opening this legacy URL in a browser are redirected there; JSON callers keep the canonical
     * listing contract. Reception and Doctor accounts (even with operational billing capabilities) receive 403.
     */
    public function index(Request $request): JsonResponse|RedirectResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $this->adminWorkspace->assertTenantWideAdmin($user, $tenantId);

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if (! $effectiveAccess->hasFeature('clinic_billing') && ! $effectiveAccess->hasFeature('billing')) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to view clinic packages.');
        }

        if (! $request->wantsJson()) {
            return redirect()->route('app.admin.packages-services', array_merge(
                ['tab' => 'packages'],
                $request->only(['search', 'status', 'payment_type', 'per_page', 'page'])
            ));
        }

        $isReadOnly = $effectiveAccess->isReadOnly();
        $canManagePackages = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext);

        $listing = $this->listingService->listing($request, $tenantId);

        return response()->json([
            'packages' => $listing['packages'],
            'isReadOnly' => $isReadOnly,
            'canManagePackages' => $canManagePackages,
        ]);
    }

    /**
     * Create a new clinic package.
     */
    public function store(Request $request, CreateClinicPackageAction $action): JsonResponse
    {
        $this->authorizePackageWrite($request);

        $validated = $request->validate([
            'package_name' => ['required', 'string', 'max:150'],
            'payment_type' => ['required', 'string', 'in:Installment,Full Payment'],
            'discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'contract_amount' => ['required', 'numeric', 'min:0.01'],
        ]);

        $package = $action->execute($validated, (int) $request->user()->id);

        return response()->json([
            'message' => 'New clinic package created successfully.',
            'package' => $package,
        ], 201);
    }

    /**
     * Update an existing clinic package.
     * Enforces contractual edit-lock rule if package has active patient enrollments.
     */
    public function update(Request $request, int $packageId, UpdateClinicPackageAction $action): JsonResponse
    {
        $tenantId = $this->authorizePackageWrite($request);
        $package = ClinicPackage::where('tenant_id', $tenantId)->findOrFail($packageId);

        $validated = $request->validate([
            'package_name' => ['required', 'string', 'max:150'],
            'payment_type' => ['required', 'string', 'in:Installment,Full Payment'],
            'discount_percent' => ['nullable', 'numeric', 'min:0', 'max:100'],
            'contract_amount' => ['required', 'numeric', 'min:0.01'],
        ]);

        $updated = $action->execute($package, $validated);

        return response()->json([
            'message' => 'Clinic package updated successfully.',
            'package' => $updated,
        ]);
    }

    /**
     * Archive a clinic package.
     */
    public function archive(Request $request, int $packageId, ArchiveClinicPackageAction $action): JsonResponse
    {
        $tenantId = $this->authorizePackageWrite($request);
        $package = ClinicPackage::where('tenant_id', $tenantId)->findOrFail($packageId);

        $archived = $action->execute($package);

        return response()->json([
            'message' => 'Clinic package archived successfully.',
            'package' => $archived,
        ]);
    }

    private function authorizePackageWrite(Request $request): int
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        // Administrator-only: operational billing capability alone never grants package management.
        $this->adminWorkspace->assertTenantWideAdmin($user, $tenantId);

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Clinic package modifications are disabled while the subscription is in read-only mode.');
        }

        if (! $effectiveAccess->hasFeature('clinic_billing') && ! $effectiveAccess->hasFeature('billing')) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to manage clinic packages.');
        }

        return $tenantId;
    }
}

