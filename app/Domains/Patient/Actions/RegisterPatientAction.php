<?php

namespace App\Domains\Patient\Actions;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\ChartNumberService;
use App\Domains\Patient\Services\PatientCryptoService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Branch;
use App\Models\Patient;
use App\Models\PatientBranchAssignment;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

class RegisterPatientAction
{
    public function __construct(
        private readonly ChartNumberService $chartNumberService,
        private readonly PatientCryptoService $cryptoService,
        private readonly SecurityAuditService $auditService,
        private readonly CapabilityResolver $capabilityResolver,
    ) {}

    /**
     * Register a new patient, allocate immutable chart number, encrypt PII,
     * establish primary branch assignment, and log security audit event.
     *
     * @param  array<string, mixed>  $data  Validated patient intake data
     * @param  User  $actor  Authenticated staff/doctor actor
     * @param  TenantContext  $tenantContext  Active tenant context
     * @param  BranchContext|null  $branchContext  Active branch context
     *
     * @throws AuthorizationException
     * @throws InvalidArgumentException
     */
    public function execute(
        array $data,
        User $actor,
        TenantContext $tenantContext,
        ?BranchContext $branchContext = null
    ): Patient {
        // Enforce capabilities: patients.create
        if (! $this->capabilityResolver->can($actor, 'patients.create', $tenantContext, $branchContext)) {
            throw new AuthorizationException('User does not have capability to register patients.');
        }

        $tenantId = $tenantContext->getTenantId();

        // Resolve primary branch ID: from active branch context, or explicit branch_id in data
        $branchId = $branchContext?->getBranchId() ?? ($data['branch_id'] ?? null);

        if (! $branchId) {
            // Fallback to first active branch for the tenant if actor has org admin bypass
            $firstBranch = Branch::where('tenant_id', $tenantId)->where('status', 'active')->first()
                ?? Branch::where('tenant_id', $tenantId)->first();
            $branchId = $firstBranch?->id;
        }

        if (! $branchId) {
            throw new InvalidArgumentException('A valid clinic branch assignment is required to register a patient.');
        }

        // Verify branch belongs to the active tenant
        $branchExists = Branch::where('id', $branchId)
            ->where('tenant_id', $tenantId)
            ->exists();

        if (! $branchExists) {
            throw new InvalidArgumentException('Branch does not belong to the current clinic tenant.');
        }

        // Check for idempotency key to prevent accidental duplicate patient creation from network retries
        $idempotencyKey = $data['idempotency_key'] ?? request()?->header('X-Idempotency-Key');
        $cacheKey = ! empty($idempotencyKey) ? "patient_reg_idem:{$tenantId}:{$idempotencyKey}" : null;

        if ($cacheKey && Cache::has($cacheKey)) {
            $cachedId = Cache::get($cacheKey);
            $cachedPatient = Patient::withoutGlobalScopes()->where('tenant_id', $tenantId)->find($cachedId);
            if ($cachedPatient) {
                return $cachedPatient;
            }
        }

        return DB::transaction(function () use ($data, $actor, $tenantId, $branchId, $cacheKey) {
            // 1. Atomically generate collision-free, gap-tolerant chart number (SELECT ... FOR UPDATE)
            $chartNumber = $this->chartNumberService->generate($tenantId);

            // 2. Encrypt Phone & compute deterministic search HMAC (if provided)
            $phoneCrypto = null;
            if (! empty($data['phone'])) {
                $phoneCrypto = $this->cryptoService->encryptPhone($data['phone']);
            }

            // 3. Encrypt Email & compute deterministic search HMAC (if provided)
            $emailCrypto = null;
            if (! empty($data['email'])) {
                $emailCrypto = $this->cryptoService->encryptEmail($data['email']);
            }

            // 4. Encrypt Emergency Contact Phone (if provided)
            $emergencyPhoneCrypto = null;
            if (! empty($data['emergency_contact_phone'])) {
                $emergencyPhoneCrypto = $this->cryptoService->encryptEmergencyPhone($data['emergency_contact_phone']);
            }

            $dob = ! empty($data['dob']) ? $data['dob'] : null;
            $birthYear = isset($data['birth_year']) && $data['birth_year'] !== ''
                ? (int) $data['birth_year']
                : ($dob ? (int) substr((string) $dob, 0, 4) : null);

            // 5. Create immutable Patient record with concurrency safety
            try {
                $patient = Patient::create([
                    'tenant_id' => $tenantId,
                    'chart_number' => $chartNumber,
                    'first_name' => trim((string) $data['first_name']),
                    'middle_name' => ! empty($data['middle_name']) ? trim((string) $data['middle_name']) : null,
                    'last_name' => trim((string) $data['last_name']),
                    'suffix' => ! empty($data['suffix']) ? trim((string) $data['suffix']) : null,
                    'dob' => $dob,
                    'birth_year' => $birthYear,
                    'gender' => $data['gender'],
                    'occupation' => ! empty($data['occupation']) ? trim((string) $data['occupation']) : null,
                    'phone_ciphertext' => $phoneCrypto ? $phoneCrypto['ciphertext'] : null,
                    'phone_lookup_hmac' => $phoneCrypto ? $phoneCrypto['hmac'] : null,
                    'email_ciphertext' => $emailCrypto ? $emailCrypto['ciphertext'] : null,
                    'email_lookup_hmac' => $emailCrypto ? $emailCrypto['hmac'] : null,
                    'address' => ! empty($data['address']) ? trim((string) $data['address']) : null,
                    'emergency_contact_name' => ! empty($data['emergency_contact_name']) ? trim((string) $data['emergency_contact_name']) : null,
                    'emergency_contact_phone_ciphertext' => $emergencyPhoneCrypto ? $emergencyPhoneCrypto['ciphertext'] : null,
                    'intake_source' => $data['intake_source'] ?? 'walk_in',
                    'status' => 'active',
                ]);
            } catch (UniqueConstraintViolationException $e) {
                if (str_contains($e->getMessage(), 'uq_patients_tenant_email_hmac')) {
                    throw ValidationException::withMessages([
                        'email' => ['A patient with this email address is already registered in this clinic organization.'],
                    ]);
                }
                throw $e;
            }

            // 6. Establish Primary Branch Assignment
            PatientBranchAssignment::create([
                'tenant_id' => $tenantId,
                'patient_id' => $patient->id,
                'branch_id' => $branchId,
                'assignment_type' => 'primary',
                'assigned_at' => now(),
                'assigned_by_user_id' => $actor->id,
                'notes' => 'Initial registration primary branch assignment',
            ]);

            // 7. Record high-fidelity, PHI-scrubbed Security Audit Event
            $this->auditService->logSecurityEvent(
                actorType: 'user',
                actorId: (int) $actor->id,
                action: 'patient.registered',
                tenantId: $tenantId,
                resourceType: 'patient',
                resourceId: $patient->id,
                context: [
                    'chart_number' => $chartNumber,
                    'branch_id' => $branchId,
                    'intake_source' => $patient->intake_source,
                    'has_email' => $emailCrypto !== null,
                    'has_emergency_contact' => ! empty($patient->emergency_contact_name),
                    'was_duplicate_overridden' => ! empty($data['override_duplicate']),
                ]
            );

            // 7b. Emit duplicate override audit event if soft duplicate was overridden
            if (! empty($data['override_duplicate'])) {
                $this->auditService->logSecurityEvent(
                    actorType: 'user',
                    actorId: (int) $actor->id,
                    action: 'patient.duplicate_override',
                    tenantId: $tenantId,
                    resourceType: 'patient',
                    resourceId: $patient->id,
                    context: [
                        'override_reason' => (string) ($data['duplicate_override_reason'] ?? ''),
                        'candidate_hash' => (string) ($data['duplicate_candidate_hash'] ?? ''),
                        'branch_id' => $branchId,
                    ]
                );
            }

            // 8. Cache idempotency key if provided
            if ($cacheKey) {
                Cache::put($cacheKey, $patient->id, now()->addMinutes(15));
            }

            return $patient;
        });
    }
}
