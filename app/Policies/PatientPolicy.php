<?php

namespace App\Policies;

use App\Context\BranchContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Models\User;

class PatientPolicy extends BasePolicy
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver
    ) {}

    /**
     * Determine whether the user can view any patients (patients.list).
     */
    public function viewAny(User $user): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'patients.list',
            $ctx,
            BranchContext::current()
        );
    }

    /**
     * Determine whether the user can view the specific patient.
     * Enforces fail-closed tenant boundary, patient self-access, and active guardian delegations.
     */
    public function view(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        // Strict fail-closed tenant boundary
        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        // Check canonical patients.view capability
        if ($this->capabilityResolver->can($user, 'patients.view', $ctx, BranchContext::current(), $patient)) {
            return true;
        }

        // Check guardian delegated view capability
        return $this->capabilityResolver->can($user, 'patient_portal.delegated_view', $ctx, BranchContext::current(), $patient);
    }

    /**
     * Determine whether the user can create patients.
     */
    public function create(User $user): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'patients.create',
            $ctx,
            BranchContext::current()
        );
    }

    /**
     * Determine whether the user can update the patient record.
     */
    public function update(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        // Strict tenant boundary
        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'patients.edit',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can archive/delete the patient.
     */
    public function delete(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'patients.archive',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can restore an archived patient.
     */
    public function restore(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'patients.restore',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can view clinical records for this patient.
     */
    public function viewClinicalRecords(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        // If patient self-view
        if ($ctx->getRole() === 'patient') {
            return $this->capabilityResolver->can(
                $user,
                'clinical_records.read_own',
                $ctx,
                BranchContext::current(),
                $patient
            );
        }

        return $this->capabilityResolver->can(
            $user,
            'clinical_records.read',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can write clinical records for this patient.
     */
    public function writeClinicalRecords(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'clinical_records.write',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can view the odontogram for this patient.
     */
    public function viewOdontogram(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'odontogram.read',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can write/modify the odontogram for this patient.
     */
    public function writeOdontogram(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'odontogram.write',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can view radiographs/X-rays for this patient.
     */
    public function viewXrays(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'xrays.view',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Determine whether the user can upload radiographs/X-rays for this patient.
     */
    public function uploadXrays(User $user, Patient $patient): bool
    {
        $ctx = $this->verifyContext($user);
        if ($ctx === null) {
            return false;
        }

        if ($ctx->getTenantId() !== (int) $patient->tenant_id) {
            return false;
        }

        return $this->capabilityResolver->can(
            $user,
            'xrays.upload',
            $ctx,
            BranchContext::current(),
            $patient
        );
    }
}
