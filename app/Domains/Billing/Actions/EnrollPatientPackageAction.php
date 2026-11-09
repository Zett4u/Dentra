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
     * Prevents silent cancellation of existing active packages by requiring explicit replacement.
     */
    public function execute(
        int $patientId,
        int $packageId,
        int $userId,
        ?string $notes = null,
        bool $replaceActive = false,
        ?string $replacementReason = null
    ): PatientPackage {
        $tenantId = (int) TenantContext::require()->getTenantId();
        $branchId = (int) BranchContext::require()->getBranchId();

        $patient = Patient::where('tenant_id', $tenantId)->findOrFail($patientId);
        $package = ClinicPackage::where('tenant_id', $tenantId)->findOrFail($packageId);

        if ($package->status !== 'ACTIVE') {
            throw ValidationException::withMessages([
                'package_id' => 'Cannot enroll patient into an archived clinic package.',
            ]);
        }

        $existingActive = PatientPackage::where('tenant_id', $tenantId)
            ->where('patient_id', $patient->id)
            ->where('status', 'ACTIVE')
            ->with('package')
            ->first();

        if ($existingActive !== null) {
            if (! $replaceActive) {
                $pkgName = $existingActive->package?->package_name ?? 'Active Package';
                throw ValidationException::withMessages([
                    'package_id' => "Patient already has an active clinic package ('{$pkgName}'). Active packages must be completed or explicitly replaced with an authorized replacement reason.",
                ]);
            }

            if (empty(trim((string) $replacementReason))) {
                throw ValidationException::withMessages([
                    'replacement_reason' => 'A replacement reason is required when superseding an active package.',
                ]);
            }
        }

        return DB::transaction(function () use ($tenantId, $branchId, $patient, $package, $userId, $notes, $existingActive, $replacementReason) {
            if ($existingActive !== null) {
                $existingActive->update([
                    'status' => 'CANCELLED',
                    'notes' => trim(($existingActive->notes ?? '') . " [Replaced: {$replacementReason}]"),
                ]);

                \App\Models\SecurityAuditEvent::create([
                    'tenant_id' => $tenantId,
                    'actor_type' => 'user',
                    'actor_id' => $userId,
                    'action' => 'billing.patient_package.replaced',
                    'resource_type' => 'patient_package',
                    'resource_id' => $existingActive->id,
                    'ip_address' => request()->ip() ?? '127.0.0.1',
                    'context' => [
                        'patient_id' => $patient->id,
                        'previous_package_id' => $existingActive->package_id,
                        'new_package_id' => $package->id,
                        'replacement_reason' => $replacementReason,
                    ],
                ]);
            }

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

