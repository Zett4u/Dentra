<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\ArchiveClinicPackageAction;
use App\Domains\Billing\Actions\CreateClinicPackageAction;
use App\Domains\Billing\Actions\UpdateClinicPackageAction;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\ClinicPackage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class ClinicPackageController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * List clinic packages with search, status filter, and pagination.
     */
    public function index(Request $request): JsonResponse|Response
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if (
            $effectiveAccess->getPlanCode() === 'clinic-starter'
            || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))
        ) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to view clinic packages.');
        }

        $isReadOnly = $effectiveAccess->isReadOnly();
        $canManagePackages = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext);

        $search = trim((string) $request->query('search', ''));
        $status = strtoupper(trim((string) $request->query('status', 'ALL')));
        $paymentType = trim((string) $request->query('payment_type', 'ALL'));
        $perPage = (int) $request->query('per_page', 15);

        $query = ClinicPackage::where('tenant_id', $tenantId)
            ->with('creator')
            ->withCount('patientPackages');

        if ($search !== '') {
            $query->where('package_name', 'like', "%{$search}%");
        }

        if (in_array($status, ['ACTIVE', 'ARCHIVED'], true)) {
            $query->where('status', $status);
        }

        if (in_array($paymentType, ['Installment', 'Full Payment'], true)) {
            $query->where('payment_type', $paymentType);
        }

        $packages = $query->orderBy('package_name', 'asc')->paginate($perPage);

        if ($request->wantsJson()) {
            return response()->json([
                'packages' => $packages,
                'isReadOnly' => $isReadOnly,
                'canManagePackages' => $canManagePackages,
            ]);
        }

        return Inertia::render('Billing/Packages', [
            'packages' => $packages,
            'filters' => [
                'search' => $search,
                'status' => $status,
                'payment_type' => $paymentType,
            ],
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

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Clinic package modifications are disabled while the subscription is in read-only mode.');
        }

        $entitlements = $effectiveAccess->getEntitlements();
        if (
            $effectiveAccess->getPlanCode() === 'clinic-starter'
            || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))
        ) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to manage clinic packages.');
        }

        return $tenantId;
    }
}

