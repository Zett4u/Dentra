<?php

namespace App\Domains\Privacy\Services;

use Carbon\CarbonInterface;

class DataRetentionService
{
    /**
     * Default retention periods in days per Gate 4 Section 32.
     * Configurable based on jurisdiction, record type, and tenant policy.
     */
    protected array $retentionDays = [
        'clinical_records' => 2557, // 7 years (7 * 365.25)
        'audit_logs' => 1096,       // 3 years
        'processed_webhooks' => 30, // 30 days
        'notification_logs' => 90,  // 90 days
        'data_exports' => 7,        // 7 days
    ];

    public function __construct(?array $customRetention = null)
    {
        if ($customRetention !== null) {
            $this->retentionDays = array_merge($this->retentionDays, $customRetention);
        }
    }

    /**
     * Get retention period in days for a specific record type.
     */
    public function getRetentionDays(string $recordType): int
    {
        return $this->retentionDays[$recordType] ?? 2557;
    }

    /**
     * Evaluate whether a patient clinical record can be erased under the Philippine DPA,
     * accounting for statutory mandatory retention periods.
     *
     * @return array{can_erase: bool, reason: string, retention_expires_at: CarbonInterface}
     */
    public function evaluatePatientErasure(CarbonInterface $recordDate): array
    {
        $days = $this->getRetentionDays('clinical_records');
        $retentionExpiresAt = $recordDate->copy()->addDays($days);
        $now = now();

        if ($now->lessThan($retentionExpiresAt)) {
            return [
                'can_erase' => false,
                'reason' => 'Erasure denied: Clinical records are subject to mandatory 7-year retention obligations under healthcare standards and DPA lawful basis.',
                'retention_expires_at' => $retentionExpiresAt,
            ];
        }

        return [
            'can_erase' => true,
            'reason' => 'Retention period elapsed; record may be safely pruned or erased.',
            'retention_expires_at' => $retentionExpiresAt,
        ];
    }

    /**
     * Check if an ephemeral record (e.g. data export or webhook idempotency key) is expired and eligible for pruning.
     */
    public function isExpired(string $recordType, CarbonInterface $createdAt): bool
    {
        $days = $this->getRetentionDays($recordType);
        $expiryDate = $createdAt->copy()->addDays($days);

        return now()->greaterThanOrEqualTo($expiryDate);
    }
}
