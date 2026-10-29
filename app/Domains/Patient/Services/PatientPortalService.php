<?php

namespace App\Domains\Patient\Services;

use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Models\PatientPortalDelegation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class PatientPortalService
{
    /**
     * Transactional Portal Unlink (Section 10.6 & Invariant Rule 6 / Section 14 Item 15).
     *
     * In a single transaction:
     * 1. Nullify user_id on the patient record.
     * 2. Update all active patient_portal_delegations to 'revoked' where dependent_patient_id equals patient ID.
     * 3. Record audit trail with previous user_id.
     */
    public function unlinkUser(Patient $patient, ?int $revokedByUserId = null): void
    {
        DB::transaction(function () use ($patient, $revokedByUserId) {
            $previousUserId = $patient->user_id;

            // 1. Nullify user_id on patient record
            $patient->user_id = null;
            $patient->save();

            // 2. Revoke all active delegations for this dependent patient
            $guardianIds = PatientPortalDelegation::where('dependent_patient_id', $patient->id)
                ->where('status', 'active')
                ->pluck('guardian_user_id')
                ->all();

            PatientPortalDelegation::where('dependent_patient_id', $patient->id)
                ->where('status', 'active')
                ->update([
                    'status' => 'revoked',
                    'revoked_at' => now(),
                    'revoked_by_user_id' => $revokedByUserId,
                ]);

            if (app()->bound(CapabilityResolver::class)) {
                $resolver = app(CapabilityResolver::class);
                $resolver->invalidateTenant((int) $patient->tenant_id);
                if (! empty($previousUserId)) {
                    $resolver->invalidateUser((int) $previousUserId);
                }
                foreach ($guardianIds as $guardianId) {
                    $resolver->invalidateUser((int) $guardianId);
                }
            }

            // 3. Write security audit record
            Log::info('Patient portal user unlinked and delegations auto-revoked.', [
                'action' => 'patient_portal_unlinked',
                'patient_id' => $patient->id,
                'previous_user_id' => $previousUserId,
                'revoked_by_user_id' => $revokedByUserId,
                'tenant_id' => $patient->tenant_id,
                'timestamp' => now()->toIso8601String(),
            ]);
        });
    }
}
