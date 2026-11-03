<?php

namespace App\Domains\Billing\Actions;

use App\Context\TenantContext;
use App\Models\ClinicPackage;
use Illuminate\Validation\ValidationException;

class CreateClinicPackageAction
{
    /**
     * Create a new reusable clinic package for the active tenant.
     */
    public function execute(array $data, int $userId): ClinicPackage
    {
        $tenantId = (int) TenantContext::require()->getTenantId();

        $name = trim((string)($data['package_name'] ?? ''));
        $paymentType = (string)($data['payment_type'] ?? 'Installment');
        $discountPercent = (float)($data['discount_percent'] ?? 0.00);
        $contractAmount = (float)($data['contract_amount'] ?? 0.00);

        if ($name === '') {
            throw ValidationException::withMessages([
                'package_name' => 'The package name is required.',
            ]);
        }

        if ($contractAmount <= 0) {
            throw ValidationException::withMessages([
                'contract_amount' => 'Contract amount must be greater than zero.',
            ]);
        }

        if (!in_array($paymentType, ['Installment', 'Full Payment'], true)) {
            $paymentType = 'Installment';
        }

        // Case-insensitive uniqueness per tenant
        $exists = ClinicPackage::where('tenant_id', $tenantId)
            ->whereRaw('LOWER(TRIM(package_name)) = ?', [strtolower($name)])
            ->exists();

        if ($exists) {
            throw ValidationException::withMessages([
                'package_name' => "A clinic package with the name '{$name}' already exists. Package names must be unique.",
            ]);
        }

        return ClinicPackage::create([
            'tenant_id' => $tenantId,
            'package_name' => $name,
            'payment_type' => $paymentType,
            'discount_percent' => round($discountPercent, 2),
            'contract_amount' => round($contractAmount, 2),
            'status' => 'ACTIVE',
            'created_by' => $userId,
        ]);
    }
}

