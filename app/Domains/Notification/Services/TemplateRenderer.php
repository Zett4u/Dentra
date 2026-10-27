<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Exceptions\TemplateNotFoundException;
use App\Domains\Notification\Exceptions\TemplateVariableViolationException;
use App\Models\NotificationTemplate;
use Illuminate\Support\Facades\Log;

class TemplateRenderer
{
    public const FORBIDDEN_VARIABLES = [
        'diagnosis',
        'icd_code',
        'procedure',
        'procedure_code',
        'prescription',
        'medication',
        'dosage',
        'lab_result',
        'test_result',
        'medical_notes',
        'clinical_notes',
        'chart_number',
        'patient_id',
        'doctor_specialty',
        'insurance_amount',
        'billing_amount',
    ];

    /**
     * Render an approved template with allowlisted variables.
     * Enforces template allowlist verification and runs secondary PHI detector.
     *
     * @param array<string, mixed> $variables
     * @throws TemplateVariableViolationException
     * @throws TemplateNotFoundException
     */
    public function render(
        string $templateKey,
        string $channel,
        array $variables,
        ?int $tenantId = null
    ): string {
        // 1. Strictly forbid hardcoded clinical/PHI variable keys
        foreach (array_keys($variables) as $varKey) {
            if (in_array(strtolower($varKey), self::FORBIDDEN_VARIABLES, true)) {
                throw new TemplateVariableViolationException(
                    "Forbidden PHI variable key '{$varKey}' cannot be passed to any external notification channel."
                );
            }
        }

        // 2. Resolve template from database (Tenant-specific preferred over Platform-level)
        $template = NotificationTemplate::forTenantOrPlatform($tenantId, $templateKey, $channel)->first();

        if (! $template) {
            throw new TemplateNotFoundException(
                "No active notification template found for key '{$templateKey}' on channel '{$channel}'."
            );
        }

        // 3. Validate that every supplied variable is in the template's allowed_variables JSON
        $allowed = $template->allowed_variables ?? [];
        foreach (array_keys($variables) as $varKey) {
            if (! in_array($varKey, $allowed, true)) {
                throw new TemplateVariableViolationException(
                    "Variable key '{$varKey}' is not on the approved allowlist for template '{$templateKey}' on channel '{$channel}'."
                );
            }
        }

        // 4. Render template body
        $rendered = $template->body_template;
        foreach ($variables as $key => $value) {
            $rendered = str_replace(
                ['{{'.$key.'}}', '{'.$key.'}'],
                (string) $value,
                $rendered
            );
        }

        // 5. Secondary defense-in-depth PHI scan
        PhiLeakDetector::scan($rendered);

        // 6. Audit logging
        Log::info("Notification template rendered: {$templateKey} ({$channel})", [
            'tenant_id' => $tenantId,
            'template_key' => $templateKey,
            'channel' => $channel,
            'variable_keys_used' => array_keys($variables),
        ]);

        return $rendered;
    }
}
