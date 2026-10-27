<?php

namespace App\Domains\Notification\Services;

use App\Domains\Notification\Exceptions\PhiLeakDetectedException;
use Illuminate\Support\Facades\Log;

class PhiLeakDetector
{
    private const ICD_PATTERN = '/\b[A-TV-Z][0-9][0-9A-Z](\.[0-9A-Z]{1,4})?\b/i';
    private const DOSAGE_PATTERN = '/\b\d+(\.\d+)?\s*(mg|mcg|ml|tablets?|capsules?)\b/i';
    private const CLINICAL_KEYWORDS = [
        'diagnosis:',
        'diagnosed with',
        'prescribed',
        'prescription:',
        'biopsy',
        'chemotherapy',
        'hypertension',
        'diabetic ketoacidosis',
        'lab result:',
        'pathology report',
    ];

    /**
     * Scan rendered notification body for potential PHI leaks.
     * Acts as defense-in-depth secondary content gate.
     *
     * @throws PhiLeakDetectedException
     */
    public static function scan(string $body): void
    {
        // 1. Check ICD patterns
        if (preg_match(self::ICD_PATTERN, $body, $matches)) {
            self::raiseCriticalAlert("ICD code pattern detected: {$matches[0]}", $body);
            throw new PhiLeakDetectedException("Potential PHI leak detected by secondary gate: ICD pattern ({$matches[0]}).");
        }

        // 2. Check Dosage patterns
        if (preg_match(self::DOSAGE_PATTERN, $body, $matches)) {
            self::raiseCriticalAlert("Dosage pattern detected: {$matches[0]}", $body);
            throw new PhiLeakDetectedException("Potential PHI leak detected by secondary gate: dosage pattern ({$matches[0]}).");
        }

        // 3. Check Clinical keywords
        $lowerBody = strtolower($body);
        foreach (self::CLINICAL_KEYWORDS as $keyword) {
            if (str_contains($lowerBody, $keyword)) {
                self::raiseCriticalAlert("Clinical keyword detected: {$keyword}", $body);
                throw new PhiLeakDetectedException("Potential PHI leak detected by secondary gate: clinical keyword ({$keyword}).");
            }
        }
    }

    private static function raiseCriticalAlert(string $reason, string $body): void
    {
        Log::critical("CRITICAL_PHI_LEAK_BLOCKED: {$reason}");
    }
}
