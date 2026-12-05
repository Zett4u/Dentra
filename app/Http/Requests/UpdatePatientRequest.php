<?php

namespace App\Http\Requests;

use App\Context\BranchContext;
use App\Context\TenantContext;
use App\Domains\Patient\Services\PatientDuplicateDetector;
use App\Domains\Patient\Services\PhoneNormalizationService;
use App\Domains\Subscription\Contracts\CapabilityResolver;
use App\Models\Patient;
use App\Services\Audit\SecurityAuditService;
use Carbon\Carbon;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;
use Symfony\Component\HttpKernel\Exception\HttpException;

class UpdatePatientRequest extends FormRequest
{
    /**
     * Resolve the target patient model instance safely.
     */
    public function getTargetPatient(): Patient
    {
        $patientParam = $this->route('patient');
        $id = $patientParam instanceof Patient ? $patientParam->id : $patientParam;

        $patient = Patient::withoutGlobalScopes()
            ->whereNull('deleted_at')
            ->where('id', $id)
            ->first();

        $tenantContext = TenantContext::current();

        if (! $patient || ! $tenantContext || (int) $patient->tenant_id !== (int) $tenantContext->getTenantId()) {
            abort(404, 'Patient record not found.');
        }

        return $patient;
    }

    /**
     * Determine if the user is authorized to make this request.
     * Enforces fail-closed authentication, tenant context, staff role, and patients.edit capability.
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

        // Patient/guardian accounts are strictly denied on staff demographic edit endpoints
        $effectiveRole = $tenantContext->getRole();
        if (in_array($effectiveRole, ['patient', 'guardian'], true) || in_array($user->role, ['patient', 'guardian'], true)) {
            return false;
        }

        $patient = $this->getTargetPatient();

        /** @var CapabilityResolver $resolver */
        $resolver = app(CapabilityResolver::class);

        return $resolver->can(
            $user,
            'patients.edit',
            $tenantContext,
            BranchContext::current(),
            $patient
        );
    }

    /**
     * Get the validation rules that apply to the request.
     * Enforces strict allowlisting of permitted demographic fields.
     *
     * @return array<string, ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'first_name' => ['sometimes', 'required', 'string', 'max:100', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'middle_name' => ['nullable', 'string', 'max:100', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'last_name' => ['sometimes', 'required', 'string', 'max:100', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'suffix' => ['nullable', 'string', 'max:30', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'dob' => ['nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
            'birth_year' => ['nullable', 'integer', 'min:'.Patient::MIN_BIRTH_YEAR, 'max:'.date('Y')],
            'gender' => ['sometimes', 'required', 'string', 'in:male,female,other,prefer_not_to_say'],
            'occupation' => ['nullable', 'string', 'max:150', 'regex:/^[^\x00-\x1F\x7F<>]*$/u'],
            'phone' => ['nullable', 'string', 'max:50'],
            'email' => ['nullable', 'string', 'email', 'max:190'],
            'address' => ['nullable', 'string', 'max:1000'],
            'emergency_contact_name' => ['nullable', 'string', 'max:200'],
            'emergency_contact_phone' => ['nullable', 'string', 'max:50'],
            'updated_at' => ['nullable', 'string'],
            'expected_updated_at' => ['nullable', 'string'],
            'override_duplicate' => ['nullable', 'boolean'],
            'duplicate_override_reason' => ['nullable', 'string', 'max:500'],
            'duplicate_candidate_hash' => ['nullable', 'string', 'max:100'],

            // Strictly prohibit immutable and out-of-scope fields
            'id' => ['prohibited'],
            'tenant_id' => ['prohibited'],
            'chart_number' => ['prohibited'],
            'user_id' => ['prohibited'],
            'status' => ['prohibited'],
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
            'birth_year.integer' => 'Birth year must be a 4-digit year.',
            'birth_year.min' => 'Birth year must be '.Patient::MIN_BIRTH_YEAR.' or later.',
            'birth_year.max' => 'Birth year cannot be in the future.',
            'occupation.max' => 'Occupation may not exceed 150 characters.',
            'occupation.regex' => 'Occupation contains invalid characters.',
            'gender.required' => 'Gender selection is required.',
            'gender.in' => 'Selected gender is invalid.',
            'email.email' => 'Please enter a valid email address.',
            'chart_number.prohibited' => 'Chart numbers are permanently immutable.',
            'tenant_id.prohibited' => 'Tenant assignment is permanently immutable.',
        ];
    }

    /**
     * Configure after-validation hooks for phone normalizability,
     * optimistic concurrency conflict detection, and duplicate checks.
     */
    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $patient = $this->getTargetPatient();
            $tenantContext = TenantContext::current();
            $tenantId = $tenantContext?->getTenantId();

            // 1. Optimistic Concurrency Precondition Check
            $concurrencyToken = $this->input('updated_at') ?: $this->input('expected_updated_at');
            if (! empty($concurrencyToken)) {
                try {
                    $expected = Carbon::parse((string) $concurrencyToken)->toIso8601String();
                    $actual = $patient->updated_at?->toIso8601String();

                    if ($actual !== null && $expected !== $actual) {
                        abort(409, 'CONCURRENCY_CONFLICT: This patient profile was modified by another staff member while you were editing. Please refresh to see the latest information before applying your changes.');
                    }
                } catch (HttpException $e) {
                    throw $e;
                } catch (\Throwable) {
                    // Invalid date format in updated_at parameter
                }
            }

            // 2. Validate primary phone normalizability if present
            if ($this->has('phone') && ! empty($this->input('phone'))) {
                try {
                    $normalizer = app(PhoneNormalizationService::class);
                    $normalizer->normalize((string) $this->input('phone'), 'PH');
                } catch (\InvalidArgumentException) {
                    $validator->errors()->add(
                        'phone',
                        'Please provide a valid Philippine or international phone number (e.g., 09171234567 or +639171234567).'
                    );
                }
            }

            // 3. Validate emergency contact phone normalizability if supplied
            if ($this->filled('emergency_contact_phone')) {
                try {
                    $normalizer = app(PhoneNormalizationService::class);
                    $normalizer->normalize((string) $this->input('emergency_contact_phone'), 'PH');
                } catch (\InvalidArgumentException) {
                    $validator->errors()->add(
                        'emergency_contact_phone',
                        'Please provide a valid emergency contact phone number.'
                    );
                }
            }

            // 4. Duplicate Patient Detection for Demographic Updates
            if ($tenantId) {
                /** @var PatientDuplicateDetector $duplicateDetector */
                $duplicateDetector = app(PatientDuplicateDetector::class);
                $duplicateResult = $duplicateDetector->check(
                    tenantId: (int) $tenantId,
                    data: array_merge([
                        'first_name' => $patient->first_name,
                        'last_name' => $patient->last_name,
                        'dob' => $patient->dob?->format('Y-m-d'),
                        'birth_year' => $patient->birth_year,
                    ], $this->all()),
                    excludePatientId: (int) $patient->id,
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
