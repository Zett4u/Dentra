<?php

namespace App\Domains\Patient\Services;

use App\Domains\Patient\Exceptions\InternalSecurityInvariantViolationException;
use Illuminate\Support\Facades\Log;

class TenantInvariantService
{
    /**
     * Enforce tenant consistency for Patient Branch Assignments:
     * assignment.tenant_id == patient.tenant_id == branch.tenant_id
     */
    public function verifyBranchAssignment(int $tenantId, int $patientTenantId, int $branchTenantId): void
    {
        if ($tenantId !== $patientTenantId || $tenantId !== $branchTenantId) {
            $this->handleInternalViolation('patient_branch_assignments', [
                'tenant_context' => $tenantId,
                'patient_tenant' => $patientTenantId,
                'branch_tenant' => $branchTenantId,
            ]);
        }
    }

    /**
     * Enforce tenant consistency for Households:
     * household.tenant_id == primary_contact.tenant_id (when non-null)
     * household.tenant_id == billing_guarantor.tenant_id (when non-null)
     */
    public function verifyHouseholdPatients(int $tenantId, ?int $contactTenantId, ?int $guarantorTenantId): void
    {
        if ($contactTenantId !== null && $tenantId !== $contactTenantId) {
            $this->handleInternalViolation('households', [
                'tenant_context' => $tenantId,
                'contact_tenant' => $contactTenantId,
            ]);
        }

        if ($guarantorTenantId !== null && $tenantId !== $guarantorTenantId) {
            $this->handleInternalViolation('households', [
                'tenant_context' => $tenantId,
                'guarantor_tenant' => $guarantorTenantId,
            ]);
        }
    }

    /**
     * Enforce tenant consistency for Household Members:
     * household_members.tenant_id == households.tenant_id == patients.tenant_id
     */
    public function verifyHouseholdMember(int $tenantId, int $householdTenantId, int $patientTenantId): void
    {
        if ($tenantId !== $householdTenantId || $tenantId !== $patientTenantId) {
            $this->handleInternalViolation('household_members', [
                'tenant_context' => $tenantId,
                'household_tenant' => $householdTenantId,
                'patient_tenant' => $patientTenantId,
            ]);
        }
    }

    /**
     * Enforce tenant consistency for Patient Portal Invitations:
     * invitation.tenant_id == patient.tenant_id
     */
    public function verifyPortalInvitation(int $tenantId, int $patientTenantId): void
    {
        if ($tenantId !== $patientTenantId) {
            $this->handleInternalViolation('patient_portal_invitations', [
                'tenant_context' => $tenantId,
                'patient_tenant' => $patientTenantId,
            ]);
        }
    }

    /**
     * Enforce tenant consistency for Patient Portal Delegations:
     * delegation.tenant_id == dependent_patient.tenant_id
     */
    public function verifyPortalDelegation(int $tenantId, int $dependentPatientTenantId): void
    {
        if ($tenantId !== $dependentPatientTenantId) {
            $this->handleInternalViolation('patient_portal_delegations', [
                'tenant_context' => $tenantId,
                'dependent_patient_tenant' => $dependentPatientTenantId,
            ]);
        }
    }

    /**
     * Internal invariant violation handling (Scenario B):
     * Log security alert and throw exception mapped to 500 INTERNAL_SECURITY_INVARIANT_VIOLATION.
     */
    private function handleInternalViolation(string $table, array $metadata): never
    {
        Log::critical('SECURITY INVARIANT VIOLATION: Cross-tenant mismatch detected post-auth.', [
            'action' => 'tenant_invariant_violation',
            'table' => $table,
            'metadata' => $metadata,
            'detected_at' => now()->toIso8601String(),
        ]);

        throw new InternalSecurityInvariantViolationException(
            "Internal security invariant violation detected on table: {$table}."
        );
    }
}
