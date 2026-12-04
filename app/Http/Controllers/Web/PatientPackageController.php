<?php

namespace App\Http\Controllers\Web;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Billing\Actions\EnrollPatientPackageAction;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Domains\Billing\Services\PatientPackageLifecycleService;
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
    public function index(Request $request, int $patientId, PatientPackageLifecycleService $lifecycle): JsonResponse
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

        $eagerRelations = [
            'package',
            'enrolledBy',
            'cancelledBy',
            'voidedBy',
            'payments' => fn ($q) => $q->with(['recordedBy', 'voidedBy', 'invoice', 'paymentTransaction'])->orderBy('id', 'desc'),
        ];

        $allPackages = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->with($eagerRelations)
            ->orderBy('id', 'desc')
            ->get();

        $activePackage = $allPackages->firstWhere('status', PatientPackage::STATUS_ACTIVE);
        $packageHistory = $allPackages
            ->filter(fn (PatientPackage $pp) => $pp->status !== PatientPackage::STATUS_ACTIVE)
            ->values();

        $availablePackages = ClinicPackage::where('tenant_id', $tenantId)
            ->where('status', 'ACTIVE')
            ->orderBy('package_name', 'asc')
            ->get();

        $isReadOnly = $effectiveAccess->isReadOnly();
        $canCancel = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.write', $tenantContext, $branchContext);
        $canVoid = ! $isReadOnly && $this->capabilityResolver->can($user, 'billing.void_invoice', $tenantContext, $branchContext);

        return response()->json([
            'patient_id' => $patient->id,
            'active_package' => $activePackage,
            'package_history' => $packageHistory,
            'available_packages' => $availablePackages,
            'membership_history' => $lifecycle->buildMembershipHistory($allPackages),
            'permissions' => [
                'can_cancel' => $canCancel,
                'can_void' => $canVoid,
            ],
        ]);
    }

    /**
     * Cancel an active patient package membership (retains all historical payments & invoices).
     */
    public function cancel(Request $request, int $patientPackageId, PatientPackageLifecycleService $lifecycle): JsonResponse
    {
        $existingPackage = $this->authorizePackageMutation(
            $request,
            $patientPackageId,
            'billing.write',
            'Insufficient capability to cancel patient package memberships.',
            'READ_ONLY_MODE: Cancelling patient packages is disabled while the subscription is in read-only mode.'
        );

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $lifecycle->cancel(
            (int) $existingPackage->id,
            (int) $request->user()->id,
            (string) $validated['reason']
        );

        return response()->json([
            'message' => 'Package membership cancelled. Historical payment and invoice records remain preserved.',
            'patient_package' => $updated,
        ]);
    }

    /**
     * Void a mistaken or duplicate patient package enrollment (retains financial audit history without issuing automatic refund).
     */
    public function void(Request $request, int $patientPackageId, PatientPackageLifecycleService $lifecycle): JsonResponse
    {
        $existingPackage = $this->authorizePackageMutation(
            $request,
            $patientPackageId,
            'billing.void_invoice',
            'Insufficient capability to void patient package enrollments.',
            'READ_ONLY_MODE: Voiding patient packages is disabled while the subscription is in read-only mode.'
        );

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $updated = $lifecycle->void(
            (int) $existingPackage->id,
            (int) $request->user()->id,
            (string) $validated['reason']
        );

        return response()->json([
            'message' => 'Package membership voided. Historical payments and invoices were preserved without automatic refund.',
            'patient_package' => $updated,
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

        $idempotencyKey = $request->input('idempotency_key')
            ?? $request->header('Idempotency-Key')
            ?? $request->header('X-Idempotency-Key');

        $payment = $action->execute(
            $patientPackageId,
            (float) $validated['amount'],
            (int) $user->id,
            $validated['remarks'],
            $normalizedMethod,
            isset($validated['visit_id']) ? (int) $validated['visit_id'] : null,
            $idempotencyKey !== null ? (string) $idempotencyKey : null
        );

        $payment->load(['patientPackage.package', 'patientPackage.patient', 'invoice', 'paymentTransaction', 'recordedBy']);

        $pkg = $payment->patientPackage;
        $patient = $pkg?->patient;
        $remainingPkgBal = round((float) ($pkg?->remaining_balance ?? $payment->new_balance ?? 0), 2);
        $receipt = app(\App\Domains\Billing\Services\PaymentReceiptPayloadBuilder::class)->build(
            [],
            [[
                'patient_package_id' => (int) $payment->patient_package_id,
                'package_name' => $pkg?->package?->package_name ?? 'Treatment Package',
                'remarks' => $payment->remarks,
                'amount_paid' => round((float) $payment->amount_paid, 2),
                'previous_balance' => round((float) $payment->previous_balance, 2),
                'remaining_balance' => $remainingPkgBal,
            ]],
            [
                'receipt_number' => $payment->invoice?->invoice_number ?? $payment->paymentTransaction?->payment_number ?? ('PKG-PAY-' . $payment->id),
                'payment_number' => $payment->paymentTransaction?->payment_number,
                'invoice_id' => $payment->invoice_id ? (int) $payment->invoice_id : null,
                'visit_id' => $payment->visit_id ? (int) $payment->visit_id : null,
                'patient_id' => $pkg?->patient_id ? (int) $pkg->patient_id : null,
                'patient_name' => $patient ? trim("{$patient->first_name} {$patient->last_name}") : 'Patient',
                'patient_email' => $patient?->email,
                'doctor_name' => $payment->recordedBy?->name ?? $user->name ?? 'Authorized Clinic Representative',
                'payment_method' => $payment->payment_method,
                'total_billed' => round((float) $payment->amount_paid, 2),
                'remaining_service_balance' => 0.0,
                'remaining_package_balance' => $remainingPkgBal,
                'balance_due' => $remainingPkgBal,
                'payment_status' => $remainingPkgBal <= 0.001 ? 'PAID IN FULL' : 'PARTIALLY PAID',
            ]
        );

        return response()->json([
            'message' => 'Package payment recorded successfully.',
            'payment' => $payment,
            'patient_package' => $payment->patientPackage,
            'show_receipt' => true,
            'receipt' => $receipt,
        ], 201);
    }

    private function authorizePackageMutation(
        Request $request,
        int $patientPackageId,
        string $capability,
        string $capabilityMessage,
        string $readOnlyMessage
    ): PatientPackage {
        $tenantContext = TenantContext::require();
        $branchContext = BranchContext::current();
        $tenantId = (int) $tenantContext->getTenantId();
        $user = $request->user();

        $effectiveAccess = $this->entitlementResolver->resolveForTenant($tenantId);
        $this->assertBillingFeatureAllowed($effectiveAccess);
        if ($effectiveAccess->isReadOnly()) {
            abort(403, $readOnlyMessage);
        }

        if (! $user || ! $this->capabilityResolver->can($user, $capability, $tenantContext, $branchContext)) {
            abort(403, $capabilityMessage);
        }

        $existingPackage = PatientPackage::where('tenant_id', $tenantId)
            ->with('patient')
            ->findOrFail($patientPackageId);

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

        return $existingPackage;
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

