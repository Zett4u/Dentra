<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\EnrollPatientPackageAction;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Contracts\EntitlementResolver;
use App\Http\Controllers\Controller;
use App\Models\ClinicPackage;
use App\Models\Patient;
use App\Models\PatientPackage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PatientPackageController extends Controller
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly EntitlementResolver $entitlementResolver,
    ) {}

    /**
     * Retrieve patient package status, history, and available packages for enrollment.
     */
    public function index(Request $request, int $patientId): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.view', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to view patient packages.');
        }

        $patient = Patient::where('tenant_id', $tenantId)->findOrFail($patientId);
        $this->assertPatientBranchAccess($patient);

        $activePackage = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->where('status', 'ACTIVE')
            ->with(['package', 'enrolledBy', 'payments' => function ($q) {
                $q->with('recordedBy')->orderBy('id', 'desc');
            }])
            ->first();

        $packageHistory = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->where('status', '!=', 'ACTIVE')
            ->with(['package', 'enrolledBy', 'payments'])
            ->orderBy('id', 'desc')
            ->get();

        $availablePackages = ClinicPackage::where('tenant_id', $tenantId)
            ->where('status', 'ACTIVE')
            ->orderBy('package_name', 'asc')
            ->get();

        return response()->json([
            'patient_id' => $patient->id,
            'active_package' => $activePackage,
            'package_history' => $packageHistory,
            'available_packages' => $availablePackages,
        ]);
    }

    /**
     * Enroll a patient into a clinic package.
     */
    public function enroll(Request $request, int $patientId, EnrollPatientPackageAction $action): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Patient package enrollment is disabled while the subscription is in read-only mode.');
        }

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to enroll patients into clinic packages.');
        }

        $patient = Patient::where('tenant_id', $tenantId)->findOrFail($patientId);
        $this->assertPatientBranchAccess($patient);

        $validated = $request->validate([
            'package_id' => ['required', 'integer'],
            'notes' => ['nullable', 'string', 'max:500'],
            'replace_active' => ['nullable', 'boolean'],
            'replacement_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $enrolled = $action->execute(
            $patientId,
            (int) $validated['package_id'],
            (int) $user->id,
            $validated['notes'] ?? null,
            (bool) ($validated['replace_active'] ?? false),
            $validated['replacement_reason'] ?? null
        );

        $enrolled->load(['package', 'enrolledBy']);

        return response()->json([
            'message' => 'Patient enrolled in package successfully.',
            'patient_package' => $enrolled,
        ], 201);
    }

    /**
     * Record a package installment payment.
     */
    public function recordPayment(Request $request, int $patientPackageId, RecordPackagePaymentAction $action): JsonResponse
    {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Recording package installment payments is disabled while the subscription is in read-only mode.');
        }

        if (! $user || ! $this->capabilityResolver->can($user, 'billing.process_payment', $tenantContext, $branchContext)) {
            abort(403, 'Insufficient capability to record package payments.');
        }

        $existingPackage = PatientPackage::where('tenant_id', $tenantId)
            ->with('patient')
            ->find($patientPackageId);

        if ($existingPackage) {
            $activeBranchId = (int) ($branchContext?->getBranchId() ?? 0);
            if ($activeBranchId > 0 && ! ($branchContext?->isOrgAdminBypass() ?? false)) {
                if ($existingPackage->branch_id !== null) {
                    if ((int) $existingPackage->branch_id !== $activeBranchId) {
                        abort(403, 'Cross-branch patient package access is forbidden.');
                    }
                } elseif ($existingPackage->patient) {
                    $this->assertPatientBranchAccess($existingPackage->patient);
                }
            }
        }

        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01'],
            'remarks' => ['required', 'string', 'max:255'],
            'payment_method' => ['nullable', 'string', 'in:cash,card,credit_card,debit_card,maya,gcash,bank_transfer,check,other'],
            'visit_id' => ['nullable', 'integer'],
        ]);

        $rawMethod = strtolower(trim((string) ($validated['payment_method'] ?? 'cash')));
        $normalizedMethod = match ($rawMethod) {
            'card' => 'card',
            'credit_card' => 'credit_card',
            'debit_card' => 'debit_card',
            'gcash' => 'gcash',
            'maya' => 'other',
            'bank_transfer' => 'bank_transfer',
            'check' => 'check',
            'other' => 'other',
            default => 'cash',
        };

        $payment = $action->execute(
            $patientPackageId,
            (float) $validated['amount'],
            (int) $user->id,
            $validated['remarks'],
            $normalizedMethod,
            isset($validated['visit_id']) ? (int) $validated['visit_id'] : null
        );

        $payment->load(['patientPackage.package', 'invoice', 'paymentTransaction', 'recordedBy']);

        return response()->json([
            'message' => 'Package payment recorded successfully.',
            'payment' => $payment,
            'patient_package' => $payment->patientPackage,
        ], 201);
    }

    private function assertBillingFeatureAllowed(EffectiveAccess $effectiveAccess): void
    {
        if (! $effectiveAccess->hasFeature('clinic_billing') && ! $effectiveAccess->hasFeature('billing')) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }
    }

    private function assertPatientBranchAccess(Patient $patient): void
    {
        $branchCtx = BranchContext::current();
        $activeBranchId = (int) ($branchCtx?->getBranchId() ?? 0);
        if ($activeBranchId <= 0 || ($branchCtx?->isOrgAdminBypass() ?? false)) {
            return;
        }

        $assignedBranchIds = $patient->branchAssignments()
            ->withoutGlobalScopes()
            ->where('tenant_id', $patient->tenant_id)
            ->pluck('branch_id')
            ->map(fn ($id) => (int) $id)
            ->all();

        if (! empty($assignedBranchIds) && ! in_array($activeBranchId, $assignedBranchIds, true)) {
            abort(403, 'Cross-branch patient package access is forbidden.');
        }
    }
}

