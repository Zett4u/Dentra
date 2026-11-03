<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Models\ClinicPackage;
use Illuminate\Validation\ValidationException;

class UpdateClinicPackageAction
{
    /**
     * Update an existing clinic package, strictly enforcing the Manual Page 119 edit-lock rule.
     */
    public function execute(ClinicPackage $package, array $data): ClinicPackage
    {
        $tenantId = (int) TenantContext::require()->getTenantId();

        if ((int)$package->tenant_id !== (int)$tenantId) {
            throw new \RuntimeException('Tenant authorization mismatch.');
        }

        $newName = trim((string)($data['package_name'] ?? $package->package_name));
        $newPaymentType = (string)($data['payment_type'] ?? $package->payment_type);
        $newDiscount = round((float)($data['discount_percent'] ?? $package->discount_percent), 2);
        $newAmount = round((float)($data['contract_amount'] ?? $package->contract_amount), 2);

        if ($newName === '') {
            throw ValidationException::withMessages([
                'package_name' => 'The package name is required.',
            ]);
        }

        if ($newAmount <= 0) {
            throw ValidationException::withMessages([
                'contract_amount' => 'Contract amount must be greater than zero.',
            ]);
        }

        // Manual Page 119 Edit-Lock Invariant:
        // Once a package has been enrolled to any patient, its core contractual financial terms are immutable.
        if ($package->hasActiveEnrollments()) {
            $isContractTermsChanged = (
                abs((float)$package->contract_amount - $newAmount) > 0.001 ||
                abs((float)$package->discount_percent - $newDiscount) > 0.001 ||
                $package->payment_type !== $newPaymentType
            );

            if ($isContractTermsChanged) {
                throw ValidationException::withMessages([
                    'package_id' => 'Editing is disabled for this package because it has already been applied to one or more patients.',
                ]);
            }
        }

        // Case-insensitive name uniqueness check (excluding this package)
        $nameExists = ClinicPackage::where('tenant_id', $tenantId)
            ->where('id', '!=', $package->id)
            ->whereRaw('LOWER(TRIM(package_name)) = ?', [strtolower($newName)])
            ->exists();

        if ($nameExists) {
            throw ValidationException::withMessages([
                'package_name' => "A clinic package with the name '{$newName}' already exists. Package names must be unique.",
            ]);
        }

        $package->package_name = $newName;
        $package->payment_type = $newPaymentType;
        $package->discount_percent = $newDiscount;
        $package->contract_amount = $newAmount;
        $package->save();

        return $package;
    }
}

