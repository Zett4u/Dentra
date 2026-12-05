<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientDuplicateDetector;
use App\Domains\Patient\Services\PhoneNormalizationService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Services\Audit\SecurityAuditService;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Cache;
use Illuminate\Validation\Validator;

class StorePatientRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     * Enforces fail-closed authentication, tenant context, and patients.create capability.
     */
    public function authorize(): bool
    {
        $user = $this->user();
        if (! $user || $user->status !== 'active') {
            return false;
        }

        $tenantContext = TenantContext::current();
        if (! $tenantContext || $tenantContext->getUserId() === 0 || $tenantContext->getStatus() === 'closed') {
            return false;
        }

        /** @var CapabilityResolver $resolver */
        $resolver = app(CapabilityResolver::class);

        return $resolver->can(
            $user,
            'patients.create',
            $tenantContext,
            BranchContext::current()
        );
    }

    /**
     * Get the validation rules that apply to the request.
     * Aligned with Section 3.1 patients table schema and Legacy V1 validation rules.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'first_name' => ['required', 'string', 'max:100', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'middle_name' => ['nullable', 'string', 'max:100', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'last_name' => ['required', 'string', 'max:100', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'suffix' => ['nullable', 'string', 'max:30', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'dob' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
            'birth_year' => ['required_without:dob', 'nullable', 'integer', 'min:'.Patient::MIN_BIRTH_YEAR, 'max:'.date('Y')],
            'gender' => ['required', 'string', 'in:male,female,other,prefer_not_to_say'],
            'occupation' => ['nullable', 'string', 'max:150', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'phone' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'string', 'email', 'max:190'],
            'address' => ['nullable', 'string', 'max:1000'],
            'emergency_contact_name' => ['nullable', 'string', 'max:200'],
            'emergency_contact_phone' => ['nullable', 'string', 'max:50'],
            'intake_source' => ['nullable', 'string', 'in:walk_in,referral,online_booking,repeat,other'],
            'branch_id' => ['nullable', 'integer'],
            'idempotency_key' => ['nullable', 'string', 'max:100'],
            'override_duplicate' => ['nullable', 'boolean'],
            'duplicate_override_reason' => ['nullable', 'string', 'max:500'],
            'duplicate_candidate_hash' => ['nullable', 'string', 'max:100'],
        ];
    }

    /**
     * Custom validation messages.
     *
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'first_name.required' => 'First name is required.',
            'first_name.regex' => 'First name contains invalid characters.',
            'last_name.required' => 'Last name is required.',
            'last_name.regex' => 'Last name contains invalid characters.',
            'dob.date_format' => 'Date of birth must be a valid date in YYYY-MM-DD format.',
            'dob.before_or_equal' => 'Date of birth cannot be in the future.',
            'birth_year.required_without' => 'Birth year is required.',
            'birth_year.integer' => 'Birth year must be a 4-digit year.',
            'birth_year.min' => 'Birth year must be '.Patient::MIN_BIRTH_YEAR.' or later.',
            'birth_year.max' => 'Birth year cannot be in the future.',
            'occupation.max' => 'Occupation may not exceed 150 characters.',
            'occupation.regex' => 'Occupation contains invalid characters.',
            'gender.required' => 'Gender selection is required.',
            'gender.in' => 'Selected gender is invalid.',
            'email.email' => 'Please enter a valid email address.',
        ];
    }

    /**
     * Configure after-validation hooks for phone normalization and deterministic email uniqueness.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            // Check if this is an idempotent retry of an already completed request
            $idempotencyKey = $this->input('idempotency_key') ?? $this->header('X-Idempotency-Key');
            $tenantContext = TenantContext::current();
            $tenantId = $tenantContext?->getTenantId();

            if (! empty($idempotencyKey) && $tenantId && Cache::has("patient_reg_idem:{$tenantId}:{$idempotencyKey}")) {
                return; // Allow through to action, which returns the cached patient
            }
            // 1. Validate primary phone normalizability
            if ($this->filled('phone')) {
                try {
                    $normalizer = app(PhoneNormalizationService::class);
                    $normalizer->normalize((string) $this->input('phone'), 'PH');
                } catch (\InvalidArgumentException $e) {
                    $validator->errors()->add(
                        'phone',
                        'Please provide a valid Philippine or international phone number (e.g., 09171234567 or +639171234567).'
                    );
                }
            }

            // 2. Validate emergency contact phone normalizability if supplied
            if ($this->filled('emergency_contact_phone')) {
                try {
                    $normalizer = app(PhoneNormalizationService::class);
                    $normalizer->normalize((string) $this->input('emergency_contact_phone'), 'PH');
                } catch (\InvalidArgumentException $e) {
                    $validator->errors()->add(
                        'emergency_contact_phone',
                        'Please provide a valid emergency contact phone number.'
                    );
                }
            }

            // 3. Evaluate Hard and Soft Duplicates via PatientDuplicateDetector
            if ($tenantContext) {
                /** @var PatientDuplicateDetector $duplicateDetector */
                $duplicateDetector = app(PatientDuplicateDetector::class);
                $duplicateResult = $duplicateDetector->check(
                    tenantId: (int) $tenantId,
                    data: $this->all(),
                    excludePatientId: null,
                    actor: $this->user(),
                    branchContext: BranchContext::current()
                );

                if ($duplicateResult !== null) {
                    if ($duplicateResult['type'] === 'hard') {
                        $validator->errors()->add(
                            $duplicateResult['field'] ?? 'email',
                            $duplicateResult['message']
                        );
                    } elseif ($duplicateResult['type'] === 'soft') {
                        $isOverridden = $this->boolean('override_duplicate');
                        $reason = trim((string) $this->input('duplicate_override_reason', ''));
                        $providedHash = (string) $this->input('duplicate_candidate_hash', '');

                        if ($isOverridden) {
                            if (mb_strlen($reason) < 5) {
                                $validator->errors()->add(
                                    'duplicate_override_reason',
                                    'A valid reason (minimum 5 characters) is required to override duplicate patient detection.'
                                );
                            }

                            if ($providedHash === '' || $providedHash !== $duplicateResult['candidate_hash']) {
                                $validator->errors()->add(
                                    'duplicate',
                                    'Duplicate candidate state has changed. Please review the duplicate warning again.'
                                );
                            }
                        } else {
                            // Emit security audit event for duplicate warning
                            /** @var SecurityAuditService $auditService */
                            $auditService = app(SecurityAuditService::class);
                            $auditService->logSecurityEvent(
                                actorType: 'user',
                                actorId: (int) $this->user()?->id,
                                action: 'patient.duplicate_warning',
                                tenantId: (int) $tenantId,
                                resourceType: 'patient',
                                resourceId: $duplicateResult['candidate_id'],
                                context: [
                                    'match_signal' => $duplicateResult['match_signal'],
                                    'candidate_hash' => $duplicateResult['candidate_hash'],
                                    'can_access_candidate' => $duplicateResult['can_access_candidate'],
                                ]
                            );

                            $validator->errors()->add(
                                'duplicate',
                                'POTENTIAL_DUPLICATE_PATIENT: '.$duplicateResult['match_reason']
                            );
                            $validator->errors()->add(
                                'duplicate_candidate_hash',
                                $duplicateResult['candidate_hash']
                            );
                        }
                    }
                }
            }
        });
    }
}
