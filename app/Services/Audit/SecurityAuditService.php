<?php

namespace App\Services\Audit;

use Illuminate\Support\Facades\Log;

class SecurityAuditService
{
    /**
     * PHI and PII fields that must NEVER be written in plaintext to audit/application logs.
     */
    protected const SENSITIVE_FIELDS = [
        'first_name',
        'last_name',
        'middle_name',
        'full_name',
        'email',
        'target_email',
        'owner_email',
        'recipient_email',
        'patient_email',
        'email_address',
        'email_ciphertext',
        'recipient_reference',
        'phone',
        'phone_number',
        'mobile',
        'emergency_contact',
        'emergency_phone',
        'phone_ciphertext',
        'emergency_phone_ciphertext',
        'birth_date',
        'date_of_birth',
        'dob',
        'allergies',
        'medical_alerts',
        'diagnosis',
        'finding',
        'notes',
        'medical_notes',
        'clinical_summary',
        'chief_complaint',
        'subjective',
        'objective',
        'assessment',
        'plan',
        'prescription',
        'clinical_notes',
        'old_value',
        'new_value',
        'address',
        'password',
        'password_confirmation',
        'token',
        'access_token',
        'refresh_token',
        'id_token',
        'secret',
        'api_key',
        'credit_card',
    ];

    /**
     * Explicit metadata keys that are safe even when containing sensitive substrings.
     */
    protected const SAFE_METADATA_KEYS = [
        'email_masked',
        'target_email_masked',
        'owner_email_masked',
        'recipient_masked',
        'phone_masked',
        'token_id',
        'token_type',
        'token_hash',
        'has_email',
        'email_sent',
        'email_verified',
        'webhook_verification_configured',
    ];

    /**
     * Log a high-fidelity, PHI-scrubbed security audit event.
     * Aligned with ISO 27001:2022 A.8.15 & ASVS 5.0.x L2/L3.
     */
    public function logSecurityEvent(
        string $actorType,
        ?int $actorId,
        string $action,
        ?int $tenantId,
        ?string $resourceType = null,
        mixed $resourceId = null,
        array $context = [],
        ?int $subjectUserId = null,
        bool $strict = false
    ): array {
        $sanitizedContext = $this->scrubPhi($context);
        $resolvedSubjectUserId = $subjectUserId
            ?? (isset($context['subject_user_id']) && is_numeric($context['subject_user_id'])
                ? (int) $context['subject_user_id']
                : null);

        $record = [
            'timestamp' => now()->toIso8601String(),
            'actor_type' => $actorType,
            'actor_id' => $actorId,
            'subject_user_id' => $resolvedSubjectUserId,
            'tenant_id' => $tenantId,
            'action' => $action,
            'resource_type' => $resourceType,
            'resource_id' => $resourceId,
            'ip_address' => request()?->ip() ?? '127.0.0.1',
            'context' => $sanitizedContext,
        ];

        Log::info('[SECURITY_AUDIT] ' . json_encode($record));

        try {
            if (\Illuminate\Support\Facades\Schema::hasTable('security_audit_events')) {
                $patientId = null;
                if ($resourceType === 'patient' && is_numeric($resourceId)) {
                    $patientId = (int) $resourceId;
                } elseif (isset($context['patient_id']) && is_numeric($context['patient_id'])) {
                    $patientId = (int) $context['patient_id'];
                }

                $branchId = isset($context['branch_id']) && is_numeric($context['branch_id'])
                    ? (int) $context['branch_id']
                    : (\App\Context\BranchContext::current()?->getBranchId() ?: null);

                $payload = [
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'actor_type' => $actorType,
                    'actor_id' => $actorId,
                    'action' => $action,
                    'resource_type' => $resourceType,
                    'resource_id' => $resourceId !== null ? (string) $resourceId : null,
                    'patient_id' => $patientId,
                    'ip_address' => $record['ip_address'],
                    'context' => $sanitizedContext,
                    'occurred_at' => now(),
                ];

                if (\Illuminate\Support\Facades\Schema::hasColumn('security_audit_events', 'subject_user_id')) {
                    $payload['subject_user_id'] = $resolvedSubjectUserId;
                }

                \App\Models\SecurityAuditEvent::create($payload);
            }
        } catch (\Throwable $e) {
            if ($strict) {
                throw $e;
            }
            // Fail-safe: never disrupt clinical or security flow if DB audit table is unavailable
        }

        return $record;
    }

    /**
     * Recursively scrub sensitive PHI and credentials from context data.
     */
    public function scrubPhi(array $data): array
    {
        $scrubbed = [];

        foreach ($data as $key => $value) {
            $normalizedKey = strtolower((string) $key);

            if ($this->isSensitiveKey($normalizedKey)) {
                $scrubbed[$key] = '[MASKED_PHI]';
            } elseif (is_array($value)) {
                $scrubbed[$key] = $this->scrubPhi($value);
            } else {
                $scrubbed[$key] = $value;
            }
        }

        return $scrubbed;
    }

    private function isSensitiveKey(string $normalizedKey): bool
    {
        if (in_array($normalizedKey, self::SAFE_METADATA_KEYS, true)) {
            return false;
        }

        if (str_ends_with($normalizedKey, '_masked') || str_ends_with($normalizedKey, '_count') || str_ends_with($normalizedKey, '_configured')) {
            return false;
        }

        if (in_array($normalizedKey, self::SENSITIVE_FIELDS, true)) {
            return true;
        }

        foreach (['email', 'phone', 'password', 'secret', 'ciphertext', 'allerg'] as $needle) {
            if (str_contains($normalizedKey, $needle)) {
                return true;
            }
        }

        return false;
    }
}
