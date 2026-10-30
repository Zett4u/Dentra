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
        // 1. HARD DUPLICATE: Tenant-scoped Email Collision
        if (! empty($data['email'])) {
            $email = strtolower(trim((string) $data['email']));
            $emailHmac = $this->cryptoService->computeEmailHmac($email);

            $emailQuery = Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->where('email_lookup_hmac', $emailHmac);

            if ($excludePatientId !== null) {
                $emailQuery->where('id', '!=', $excludePatientId);
            }

            if ($emailQuery->exists()) {
                return [
                    'type' => 'hard',
                    'field' => 'email',
                    'code' => 'DUPLICATE_PATIENT_EMAIL',
                    'message' => 'A patient with this email address is already registered in this clinic organization.',
                ];
            }

            // Staff/Doctor Reserved Email Check (exclude patients)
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

        // 2. SOFT DUPLICATE: Phone Blind Index Match or Name + DOB Match
        $candidate = null;
        $matchSignal = null;
        $phoneHmac = null;

        // Signal A: Primary Phone Blind Index Match
        if (! empty($data['phone'])) {
            try {
                $normalizedPhone = $this->phoneNormalizer->normalize((string) $data['phone'], 'PH');
                $phoneHmac = $this->cryptoService->computePhoneHmac($normalizedPhone);

                $phoneQuery = Patient::withoutGlobalScopes()
                    ->where('tenant_id', $tenantId)
                    ->whereNull('deleted_at')
                    ->where('phone_lookup_hmac', $phoneHmac);

                if ($excludePatientId !== null) {
                    $phoneQuery->where('id', '!=', $excludePatientId);
                }

                $candidate = $phoneQuery->first();
                if ($candidate) {
                    $matchSignal = 'phone';
                }
            } catch (\InvalidArgumentException) {
                // Invalid phone format handled by standard form validation
            }
        }

        // Signal B: Name + Date of Birth Match (if no phone match found)
        if (! $candidate && ! empty($data['first_name']) && ! empty($data['last_name']) && ! empty($data['dob'])) {
            $firstName = trim((string) $data['first_name']);
            $lastName = trim((string) $data['last_name']);
            $dob = trim((string) $data['dob']);

            $nameQuery = Patient::withoutGlobalScopes()
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->where('last_name', $lastName)
                ->where('first_name', $firstName)
                ->where('dob', $dob);

            if ($excludePatientId !== null) {
                $nameQuery->where('id', '!=', $excludePatientId);
            }

            $candidate = $nameQuery->first();
            if ($candidate) {
                $matchSignal = 'name_dob';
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
            (string) ($data['dob'] ?? $candidate->dob?->format('Y-m-d') ?? ''),
            (string) ($phoneHmac ?? ''),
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
