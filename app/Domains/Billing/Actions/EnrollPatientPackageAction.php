<?php

namespace App\Domains\Billing\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\ClinicPackage;
use App\Models\Patient;
use App\Models\PatientPackage;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class EnrollPatientPackageAction
{
    /**
     * Enroll a patient in a clinic package.
     * Enforces single active package invariant and snapshots contract terms.
     */
    public function execute(int $patientId, int $packageId, int $userId, ?string $notes = null): PatientPackage
    {
        $tenantId = (int) TenantContext::require()->getTenantId();
        $branchId = (int) BranchContext::require()->getBranchId();

        $patient = Patient::where('tenant_id', $tenantId)->findOrFail($patientId);
        $package = ClinicPackage::where('tenant_id', $tenantId)->findOrFail($packageId);

        if ($package->status !== 'ACTIVE') {
            throw ValidationException::withMessages([
                'package_id' => 'Cannot enroll patient into an archived clinic package.',
            ]);
        }

        return DB::transaction(function () use ($tenantId, $branchId, $patient, $package, $userId, $notes) {
            // One Active Package Rule (Legacy V1 invariant):
            // Deactivate existing active packages for this patient
            PatientPackage::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('status', 'ACTIVE')
                ->update(['status' => 'CANCELLED']);

            $contractAmount = (float)$package->contract_amount;
            $discountPercent = (float)$package->discount_percent;
            $discountAmount = round($contractAmount * ($discountPercent / 100), 2);
            $totalPayable = max(0.00, round($contractAmount - $discountAmount, 2));

            return PatientPackage::create([
                'tenant_id' => $tenantId,
                'branch_id' => $branchId,
                'patient_id' => $patient->id,
                'package_id' => $package->id,
                'contract_amount' => $contractAmount,
                'discount_percent' => $discountPercent,
                'discount_amount' => $discountAmount,
                'total_payable' => $totalPayable,
                'amount_paid' => 0.00,
                'remaining_balance' => $totalPayable,
                'status' => 'ACTIVE',
                'enrolled_by_user_id' => $userId,
                'enrolled_at' => now(),
                'notes' => $notes,
            ]);
        });
    }
}

