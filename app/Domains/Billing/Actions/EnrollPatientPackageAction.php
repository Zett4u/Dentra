<?php

namespace App\Domains\Billing\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Models\ClinicPackage;
use App\Models\Patient;
use App\Models\PatientPackage;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class EnrollPatientPackageAction
{
    public function __construct(
        protected ?SecurityAuditService $auditService = null
    ) {}

    /**
     * Enroll a patient in a clinic package.
     * Enforces single active package invariant under DB row locks and snapshots contract terms.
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

        return DB::transaction(function () use (
            $tenantId,
            $branchId,
            $patientId,
            $packageId,
            $userId,
            $notes,
            $replaceActive,
            $replacementReason
        ) {
            // Lock the parent patient row first to serialize concurrent enrollments for the same patient (DB-05)
            $patient = Patient::where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->lockForUpdate()
                ->findOrFail($patientId);

            if ($patient->isArchived() || $patient->isDeceased()) {
                throw ValidationException::withMessages([
                    'patient_id' => 'Cannot enroll an archived or deceased patient into a clinic package.',
                ]);
            }

            $package = ClinicPackage::where('tenant_id', $tenantId)->findOrFail($packageId);

            if ($package->status !== 'ACTIVE') {
                throw ValidationException::withMessages([
                    'package_id' => 'Cannot enroll patient into an archived clinic package.',
                ]);
            }

            $existingActivePackages = PatientPackage::where('tenant_id', $tenantId)
                ->where('patient_id', $patient->id)
                ->where('status', 'ACTIVE')
                ->with('package')
                ->lockForUpdate()
                ->get();

            $existingActive = $existingActivePackages->first();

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

                $audit = $this->auditService ?? app(SecurityAuditService::class);

                $now = now();
                $cleanReplacementReason = mb_substr(trim((string) $replacementReason), 0, 500);
                $structuredCancelReason = mb_substr("Replaced by {$package->package_name}: {$cleanReplacementReason}", 0, 500);

                foreach ($existingActivePackages as $activePackage) {
                    $activePackage->update([
                        'status' => PatientPackage::STATUS_CANCELLED,
                        'cancelled_at' => $now,
                        'cancelled_by_user_id' => $userId,
                        'cancellation_reason' => $structuredCancelReason,
                        'notes' => trim(($activePackage->notes ?? '') . " [Replaced: {$cleanReplacementReason}]"),
                    ]);

                    $audit->logSecurityEvent(
                        actorType: 'user',
                        actorId: $userId,
                        action: 'billing.patient_package.replaced',
                        tenantId: $tenantId,
                        resourceType: 'patient_package',
                        resourceId: (int) $activePackage->id,
                        context: [
                            'branch_id' => $branchId,
                            'patient_id' => (int) $patient->id,
                            'previous_package_id' => (int) $activePackage->package_id,
                            'new_package_id' => (int) $package->id,
                            'replacement_reason' => $replacementReason,
                        ]
                    );
                }
            }

            $contractAmount = (float) $package->contract_amount;
            $discountPercent = (float) $package->discount_percent;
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

