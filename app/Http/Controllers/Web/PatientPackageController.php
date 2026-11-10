<?php

namespace App\Http\Controllers\Web;

use App\Context\TenantContext;
use App\Domains\Billing\Actions\EnrollPatientPackageAction;
use App\Domains\Billing\Actions\RecordPackagePaymentAction;
use App\Http\Controllers\Controller;
use App\Models\ClinicPackage;
use App\Models\Patient;
use App\Models\PatientPackage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PatientPackageController extends Controller
{
    /**
     * Retrieve patient package status, history, and available packages for enrollment.
     */
    public function index(int $patientId): JsonResponse
    {
        $tenantId = (int) TenantContext::require()->getTenantId();
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if (
            $effectiveAccess->getPlanCode() === 'clinic-starter'
            || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))
        ) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }

        $patient = Patient::where('tenant_id', $tenantId)->findOrFail($patientId);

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
        $tenantId = (int) TenantContext::require()->getTenantId();
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if (
            $effectiveAccess->getPlanCode() === 'clinic-starter'
            || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))
        ) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Patient package enrollment is disabled while the subscription is in read-only mode.');
        }

        $validated = $request->validate([
            'package_id' => ['required', 'integer'],
            'notes' => ['nullable', 'string', 'max:500'],
            'replace_active' => ['nullable', 'boolean'],
            'replacement_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $enrolled = $action->execute(
            $patientId,
            (int)$validated['package_id'],
            (int)$request->user()->id,
            $validated['notes'] ?? null,
            (bool)($validated['replace_active'] ?? false),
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
        $tenantId = (int) TenantContext::require()->getTenantId();
        $effectiveAccess = app(\App\Domains\Subscription\Contracts\EntitlementResolver::class)->resolveForTenant($tenantId);
        $entitlements = $effectiveAccess->getEntitlements();
        if (
            $effectiveAccess->getPlanCode() === 'clinic-starter'
            || (is_array($entitlements) && isset($entitlements[0]) && ! in_array('clinic_billing', $entitlements, true) && ! in_array('billing', $entitlements, true))
        ) {
            abort(403, 'PLAN_UPGRADE_REQUIRED: Clinic packages and installment plans require a Pro subscription.');
        }
        if ($effectiveAccess->isReadOnly()) {
            abort(403, 'READ_ONLY_MODE: Recording package installment payments is disabled while the subscription is in read-only mode.');
        }

        $validated = $request->validate([
            'amount' => ['required', 'numeric', 'min:0.01'],
            'remarks' => ['required', 'string', 'max:255'],
            'payment_method' => ['nullable', 'string', 'in:cash,credit_card,debit_card,gcash,bank_transfer,check,other'],
            'visit_id' => ['nullable', 'integer'],
        ]);

        $payment = $action->execute(
            $patientPackageId,
            (float)$validated['amount'],
            (int)$request->user()->id,
            $validated['remarks'],
            $validated['payment_method'] ?? 'cash',
            isset($validated['visit_id']) ? (int)$validated['visit_id'] : null
        );

        $payment->load(['patientPackage.package', 'invoice', 'paymentTransaction', 'recordedBy']);

        return response()->json([
            'message' => 'Package payment recorded successfully.',
            'payment' => $payment,
            'patient_package' => $payment->patientPackage,
        ], 201);
    }
}

