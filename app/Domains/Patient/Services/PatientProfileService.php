<?php

namespace App\Domains\Patient\Services;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Auth\Access\AuthorizationException;

class PatientProfileService
{
    public function __construct(
        private readonly CapabilityResolver $capabilityResolver,
        private readonly PatientCryptoService $cryptoService,
        private readonly SecurityAuditService $auditService,
    ) {}

    /**
     * Retrieve a sanitized, decrypted, read-only patient profile.
     * Enforces strict fail-closed tenant boundary, resource-level capability check,
     * decrypts contact PII for authorized view, and emits an ISO 27001 / ASVS audit record.
     *
     * @return array<string, mixed>
     *
     * @throws AuthorizationException
     */
    public function getProfile(
        Patient $patient,
        User $actor,
        TenantContext $tenantCtx,
        ?BranchContext $branchCtx = null
    ): array {
        // 1. Strict Fail-Closed Tenant Boundary
        if ((int) $patient->tenant_id !== (int) $tenantCtx->getTenantId()) {
            throw new AuthorizationException('Cross-tenant patient access strictly denied.');
        }

        // 2. Resource-Level Authorization Check (patients.view or delegated view)
        $canView = $this->capabilityResolver->can($actor, 'patients.view', $tenantCtx, $branchCtx, $patient)
            || $this->capabilityResolver->can($actor, 'patient_portal.delegated_view', $tenantCtx, $branchCtx, $patient);

        if (! $canView) {
            throw new AuthorizationException('Unauthorized to view patient profile.');
        }

        // 3. Eager load branch associations safely
        $patient->loadMissing([
            'primaryBranchAssignment.branch',
            'branchAssignments.branch',
        ]);

        // 4. Decrypt PII contact envelopes for authorized view
        $phone = $this->cryptoService->decryptPhone($patient->phone_ciphertext);
        $email = $this->cryptoService->decryptEmail($patient->email_ciphertext);
        $emergencyPhone = $this->cryptoService->decryptEmergencyPhone($patient->emergency_contact_phone_ciphertext);

        // 5. Emit PHI-scrubbed Security Audit Event (ISO 27001 A.8.15 & ASVS L2)
        $this->auditService->logSecurityEvent(
            actorType: 'user',
            actorId: (int) $actor->id,
            action: 'patient.viewed',
            tenantId: (int) $tenantCtx->getTenantId(),
            resourceType: 'patient',
            resourceId: (int) $patient->id,
            context: [
                'chart_number' => (string) $patient->chart_number,
                'branch_id' => $branchCtx?->getBranchId(),
                'actor_role' => $tenantCtx->getRole(),
            ]
        );

        // 6. Format Full Name
        $fullNameParts = array_filter([
            $patient->last_name.',',
            $patient->first_name,
            $patient->middle_name,
            $patient->suffix,
        ]);
        $fullName = implode(' ', $fullNameParts);

        // 7. Format Primary and All Branch Assignments
        $primaryBranch = $patient->primaryBranchAssignment?->branch;

        $branches = $patient->branchAssignments->map(function (PatientBranchAssignment $assignment) {
            return [
                'id' => (int) $assignment->branch_id,
                'name' => (string) ($assignment->branch?->name ?? 'Unknown Branch'),
                'slug' => (string) ($assignment->branch?->slug ?? ''),
                'assignment_type' => (string) $assignment->assignment_type,
                'assigned_at' => $assignment->assigned_at?->toIso8601String(),
            ];
        })->values()->all();

        // 8. Return Sanitized Read-Only Profile Payload
        return [
            'id' => (int) $patient->id,
            'chart_number' => (string) $patient->chart_number,
            'first_name' => (string) $patient->first_name,
            'middle_name' => $patient->middle_name,
            'last_name' => (string) $patient->last_name,
            'suffix' => $patient->suffix,
            'full_name_formatted' => $fullName,
            'date_of_birth' => $patient->dob?->format('Y-m-d') ?? 'N/A',
            'age_years' => $patient->dob ? (int) $patient->dob->age : null,
            'gender' => (string) ($patient->gender ?? 'unspecified'),
            'phone' => $phone ?? '—',
            'email' => $email,
            'address' => $patient->address,
            'emergency_contact_name' => $patient->emergency_contact_name,
            'emergency_contact_phone' => $emergencyPhone,
            'intake_source' => (string) ($patient->intake_source ?? 'walk_in'),
            'status' => (string) $patient->status,
            'is_pediatric' => $patient->dob ? $patient->dob->age < 18 : false,
            'created_at' => $patient->created_at?->toIso8601String(),
            'updated_at' => $patient->updated_at?->toIso8601String(),
            'primary_branch' => $primaryBranch ? [
                'id' => (int) $primaryBranch->id,
                'name' => (string) $primaryBranch->name,
                'slug' => (string) $primaryBranch->slug,
            ] : null,
            'branches' => $branches,
            // Clinical fields remain locked under clinical governance
            'allergies_summary' => null,
            'medical_alerts_summary' => null,
        ];
    }
}
