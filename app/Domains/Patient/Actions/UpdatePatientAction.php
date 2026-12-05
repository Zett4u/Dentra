<?php

namespace App\Domains\Patient\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Patient\Services\PatientProfileService;
use App\Domains\Patient\Services\PhoneNormalizationService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class UpdatePatientAction
{
    public function __construct(
        private readonly PatientCryptoService $cryptoService,
        private readonly PhoneNormalizationService $phoneNormalizer,
        private readonly PatientProfileService $profileService,
        private readonly SecurityAuditService $auditService,
        private readonly CapabilityResolver $capabilityResolver,
    ) {}

    /**
     * Update authorized demographic details of an existing patient record.
     * Enforces fail-closed tenant scoping, field allowlisting, re-encryption on change,
     * deterministic HMAC recalculation, and ISO 27001 / ASVS audit trail.
     *
     * @param  Patient  $patient  Target patient to update
     * @param  array<string, mixed>  $data  Validated demographic update payload
     * @param  User  $actor  Authenticated staff/doctor user
     * @param  TenantContext  $tenantContext  Active tenant context
     * @param  BranchContext|null  $branchContext  Active branch context
     * @return array<string, mixed> Updated read profile payload
     *
     * @throws AuthorizationException
     */
    public function execute(
        Patient $patient,
        array $data,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext = null
    ): array {
        // 1. Strict Fail-Closed Tenant Boundary
        if ((int) $patient->tenant_id !== (int) $tenantContext->getTenantId()) {
            throw new AuthorizationException('Cross-tenant patient update strictly denied.');
        }

        // 2. Resource-Level Authorization Check (patients.edit)
        if (! $this->capabilityResolver->can($actor, 'patients.edit', $tenantContext, $branchContext, $patient)) {
            throw new AuthorizationException('Insufficient capability to edit patient demographic record.');
        }

        $tenantId = (int) $tenantContext->getTenantId();

        return DB::transaction(function () use ($patient, $data, $actor, $tenantId, $tenantContext, $branchContext) {
            // 1. Pessimistic row-level lock for atomic precondition evaluation
            $lockedPatient = Patient::where('id', $patient->id)
                ->where('tenant_id', $tenantId)
                ->whereNull('deleted_at')
                ->lockForUpdate()
                ->firstOrFail();

            if ($lockedPatient->isArchived() || $lockedPatient->isDeceased()) {
                abort(422, 'PATIENT_RECORD_READ_ONLY: Archived or deceased patient demographics cannot be modified.');
            }

            // 2. Concurrency Precondition Validation
            $concurrencyToken = ! empty($data['updated_at']) ? $data['updated_at'] : ($data['expected_updated_at'] ?? null);
            if (! empty($concurrencyToken)) {
                $expected = Carbon::parse((string) $concurrencyToken)->toIso8601String();
                $actual = $lockedPatient->updated_at?->toIso8601String();
                if ($actual !== null && $expected !== $actual) {
                    abort(409, 'CONCURRENCY_CONFLICT: This patient profile was modified by another staff member while you were editing. Please refresh to see the latest information before applying your changes.');
                }
            }

            $changedFields = [];

            // Plaintext demographic fields
            $plaintextAttributes = [
                'first_name',
                'middle_name',
                'last_name',
                'suffix',
                'dob',
                'birth_year',
                'gender',
                'occupation',
                'address',
                'emergency_contact_name',
            ];

            foreach ($plaintextAttributes as $attr) {
                if (array_key_exists($attr, $data)) {
                    $newValue = $data[$attr];

                    if (is_string($newValue)) {
                        $newValue = trim($newValue);
                        if ($newValue === '' && in_array($attr, ['middle_name', 'suffix', 'dob', 'occupation', 'address', 'emergency_contact_name'], true)) {
                            $newValue = null;
                        }
                    }

                    if ($attr === 'birth_year') {
                        $newValue = ($newValue !== null && $newValue !== '') ? (int) $newValue : null;
                    }

                    $currentValue = $lockedPatient->{$attr};
                    if ($currentValue instanceof \DateTimeInterface) {
                        $currentValue = $currentValue->format('Y-m-d');
                    }

                    if ($newValue !== $currentValue) {
                        $lockedPatient->{$attr} = $newValue;
                        $changedFields[] = $attr;
                    }
                }
            }

            // Sensitive Field 1: Phone (AES-256-GCM + HMAC blind index)
            if (array_key_exists('phone', $data)) {
                $rawPhone = $data['phone'] !== null ? trim((string) $data['phone']) : '';
                $currentDecryptedPhone = $lockedPatient->phone_ciphertext
                    ? $this->cryptoService->decryptPhone($lockedPatient->phone_ciphertext)
                    : null;

                if ($rawPhone === '') {
                    if ($lockedPatient->phone_ciphertext !== null) {
                        $lockedPatient->phone_ciphertext = null;
                        $lockedPatient->phone_lookup_hmac = null;
                        $changedFields[] = 'phone';
                    }
                } else {
                    $normalizedNewPhone = $this->phoneNormalizer->normalize($rawPhone, 'PH');
                    if ($normalizedNewPhone !== $currentDecryptedPhone) {
                        $phoneCrypto = $this->cryptoService->encryptPhone($normalizedNewPhone);
                        $lockedPatient->phone_ciphertext = $phoneCrypto['ciphertext'];
                        $lockedPatient->phone_lookup_hmac = $phoneCrypto['hmac'];
                        $changedFields[] = 'phone';
                    }
                }
            }

            // Sensitive Field 2: Email (AES-256-GCM + HMAC blind index)
            if (array_key_exists('email', $data)) {
                $rawEmail = $data['email'] !== null ? strtolower(trim((string) $data['email'])) : '';
                $currentDecryptedEmail = $this->cryptoService->decryptEmail($lockedPatient->email_ciphertext);

                if ($rawEmail === '') {
                    if ($lockedPatient->email_ciphertext !== null) {
                        $lockedPatient->email_ciphertext = null;
                        $lockedPatient->email_lookup_hmac = null;
                        $changedFields[] = 'email';
                    }
                } elseif ($rawEmail !== strtolower((string) $currentDecryptedEmail)) {
                    $emailCrypto = $this->cryptoService->encryptEmail($rawEmail);
                    $lockedPatient->email_ciphertext = $emailCrypto['ciphertext'];
                    $lockedPatient->email_lookup_hmac = $emailCrypto['hmac'];
                    $changedFields[] = 'email';
                }
            }

            // Sensitive Field 3: Emergency Contact Phone (AES-256-GCM)
            if (array_key_exists('emergency_contact_phone', $data)) {
                $rawEmergencyPhone = $data['emergency_contact_phone'] !== null ? trim((string) $data['emergency_contact_phone']) : '';
                $currentDecryptedEmergencyPhone = $this->cryptoService->decryptEmergencyPhone($lockedPatient->emergency_contact_phone_ciphertext);

                if ($rawEmergencyPhone === '') {
                    if ($lockedPatient->emergency_contact_phone_ciphertext !== null) {
                        $lockedPatient->emergency_contact_phone_ciphertext = null;
                        $changedFields[] = 'emergency_contact_phone';
                    }
                } else {
                    $normalizedEmergencyPhone = $this->phoneNormalizer->normalize($rawEmergencyPhone, 'PH');
                    if ($normalizedEmergencyPhone !== $currentDecryptedEmergencyPhone) {
                        $emergencyCrypto = $this->cryptoService->encryptEmergencyPhone($normalizedEmergencyPhone);
                        $lockedPatient->emergency_contact_phone_ciphertext = $emergencyCrypto['ciphertext'];
                        $changedFields[] = 'emergency_contact_phone';
                    }
                }
            }

            // Persist changes if any attributes modified
            if (! empty($changedFields)) {
                try {
                    $lockedPatient->save();

                    // Advance updated_at by at least 1 second to ensure atomic concurrency detection even within the same second
                    $now = now()->startOfSecond();
                    $currentSecond = $lockedPatient->updated_at?->copy()->startOfSecond();
                    if ($currentSecond && $now->lessThanOrEqualTo($currentSecond)) {
                        $now = $currentSecond->copy()->addSecond();
                    }
                    DB::table('patients')->where('id', $lockedPatient->id)->update(['updated_at' => $now]);
                    $lockedPatient->updated_at = $now;
                } catch (UniqueConstraintViolationException $e) {
                    if (str_contains($e->getMessage(), 'uq_patients_tenant_email_hmac')) {
                        throw ValidationException::withMessages([
                            'email' => ['A patient with this email address is already registered in this clinic organization.'],
                        ]);
                    }
                    throw $e;
                }

                // Security Audit: duplicate override event if override was applied
                if (! empty($data['override_duplicate'])) {
                    $this->auditService->logSecurityEvent(
                        actorType: 'user',
                        actorId: (int) $actor->id,
                        action: 'patient.duplicate_override',
                        tenantId: $tenantId,
                        resourceType: 'patient',
                        resourceId: (int) $lockedPatient->id,
                        context: [
                            'override_reason' => (string) ($data['duplicate_override_reason'] ?? ''),
                            'candidate_hash' => (string) ($data['duplicate_candidate_hash'] ?? ''),
                            'branch_id' => $branchContext?->getBranchId(),
                        ]
                    );
                }

                // Security Audit: patient demographic updated event
                $this->auditService->logSecurityEvent(
                    actorType: 'user',
                    actorId: (int) $actor->id,
                    action: 'patient.updated',
                    tenantId: $tenantId,
                    resourceType: 'patient',
                    resourceId: (int) $lockedPatient->id,
                    context: [
                        'chart_number' => (string) $lockedPatient->chart_number,
                        'branch_id' => $branchContext?->getBranchId(),
                        'changed_fields' => $changedFields,
                    ]
                );
            }

            // Return fresh, decrypted, authorized profile payload
            return $this->profileService->getProfile($lockedPatient->fresh(), $actor, $tenantContext, $branchContext);
        });
    }
}
