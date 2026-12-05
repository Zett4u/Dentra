<?php

namespace App\Domains\Patient\Services;

use App\Context\BranchContext;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use App\Services\Crypto\CryptoService;

class PatientDuplicateDetector
{
    public function __construct(
        private readonly PatientCryptoService $cryptoService,
        private readonly PhoneNormalizationService $phoneNormalizer,
        private readonly SecurityAuditService $auditService,
    ) {}

    /**
     * Evaluate hard and soft duplicate indicators for patient intake and editing.
     * Enforces fail-closed tenant scoping, privacy-preserving blind index matching,
     * and masked candidate disclosure for unauthorized branches.
     *
     * @param  int  $tenantId  Current tenant context ID
     * @param  array<string, mixed>  $data  Patient intake or update payload
     * @param  int|null  $excludePatientId  Patient ID to exclude (during edit)
     * @param  User|null  $actor  Current authenticated staff/doctor actor
     * @param  BranchContext|null  $branchContext  Active branch context
     * @return array<string, mixed>|null Returns null if no duplicate detected, or warning/error array
     */
    public function check(
        int $tenantId,
        array $data,
        ?int $excludePatientId = null,
        ?User $actor = null,
        ?BranchContext $branchContext = null
    ): ?array {
        // 1. Staff/Doctor Reserved Email Check (family patients MAY share a patient contact email)
        if (! empty($data['email'])) {
            $email = strtolower(trim((string) $data['email']));

            $userCrypto = app(CryptoService::class);
            $userEmailHmac = $userCrypto->computeLookupHmac($email, 'EMAIL_LOOKUP_KEY_V1');
            $staffCollision = User::where('email_lookup_hmac', $userEmailHmac)
                ->where('status', 'active')
                ->whereIn('role', ['staff', 'doctor', 'admin', 'org_owner'])
                ->exists();

            if ($staffCollision) {
                return [
                    'type' => 'hard',
                    'field' => 'email',
                    'code' => 'RESERVED_CLINIC_EMAIL',
                    'message' => 'That email address is reserved for clinic staff or doctor accounts.',
                ];
            }
        }

        // 2. SOFT DUPLICATE: Name + Birth Year / DOB Match (shared family phone/email is allowed without blocking)
        $candidate = null;
        $matchSignal = null;

        if (! empty($data['first_name']) && ! empty($data['last_name']) && (! empty($data['dob']) || ! empty($data['birth_year']))) {
            $firstName = trim((string) $data['first_name']);
            $lastName = trim((string) $data['last_name']);
            $dob = ! empty($data['dob']) ? trim((string) $data['dob']) : null;
            $birthYear = ! empty($data['birth_year']) ? (int) $data['birth_year'] : ($dob ? (int) substr($dob, 0, 4) : null);

            $nameQuery = Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->where('last_name', $lastName)
                ->where('first_name', $firstName)
                ->where(function ($q) use ($dob, $birthYear): void {
                    if ($dob !== null) {
                        $q->where('dob', $dob);
                    }
                    if ($birthYear !== null) {
                        if ($dob !== null) {
                            $q->orWhere('birth_year', $birthYear);
                        } else {
                            $q->where('birth_year', $birthYear)
                                ->orWhereYear('dob', $birthYear);
                        }
                    }
                });

            if ($excludePatientId !== null) {
                $nameQuery->where('id', '!=', $excludePatientId);
            }

            $candidate = $nameQuery->first();
            if ($candidate) {
                $matchSignal = $dob !== null ? 'name_dob' : 'name_birth_year';
            }
        }

        if (! $candidate) {
            return null;
        }

        // 3. Compute Cryptographic Binding Hash for Candidate State
        // Prevents reusing an approved duplicate override if demographic inputs change
        $bindingPayload = implode(':', [
            (int) $candidate->id,
            $tenantId,
            strtolower(trim((string) ($data['first_name'] ?? $candidate->first_name))),
            strtolower(trim((string) ($data['last_name'] ?? $candidate->last_name))),
            (string) ($data['birth_year'] ?? $data['dob'] ?? $candidate->effectiveBirthYear() ?? ''),
        ]);
        $candidateHash = hash('sha256', $bindingPayload);

        // 4. Branch Authorization Evaluation for Candidate Details Minimization
        $canAccessCandidate = false;
        $candidateBranchName = 'Another branch in this clinic';

        $assignment = PatientBranchAssignment::withoutGlobalScopes()
            ->where('tenant_id', $tenantId)
            ->where('patient_id', $candidate->id)
            ->where('assignment_type', 'primary')
            ->with(['branch' => fn ($q) => $q->withoutGlobalScopes()])
            ->first();
        $candidatePrimaryBranch = $assignment?->branch;
        $candidateBranchId = $candidatePrimaryBranch?->id;

        if ($actor !== null) {
            $isOrgAdmin = $branchContext?->isOrgAdminBypass() ?? false;
            $currentBranchId = $branchContext?->getBranchId();

            if ($isOrgAdmin) {
                $canAccessCandidate = true;
                $candidateBranchName = $candidatePrimaryBranch?->name ?? 'Main Branch';
            } elseif ($currentBranchId !== null && $candidateBranchId !== null && (int) $currentBranchId === (int) $candidateBranchId) {
                $canAccessCandidate = true;
                $candidateBranchName = $candidatePrimaryBranch?->name ?? 'Assigned Branch';
            }
        }

        $candidateChartNumber = $canAccessCandidate
            ? (string) $candidate->chart_number
            : 'REDACTED';

        $candidateName = $canAccessCandidate
            ? "{$candidate->last_name}, {$candidate->first_name}"
            : 'REDACTED (Restricted Branch)';

        $matchReason = $matchSignal === 'phone'
            ? 'Matching primary phone number (e.g., family member sharing contact or existing chart).'
            : 'Matching first name, last name, and date of birth.';

        return [
            'type' => 'soft',
            'code' => 'POTENTIAL_DUPLICATE_PATIENT',
            'match_signal' => $matchSignal,
            'match_reason' => $matchReason,
            'candidate_id' => (int) $candidate->id,
            'candidate_chart_number' => $candidateChartNumber,
            'candidate_name' => $candidateName,
            'candidate_branch' => $candidateBranchName,
            'can_access_candidate' => $canAccessCandidate,
            'candidate_hash' => $candidateHash,
        ];
    }
}
