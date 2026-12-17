<?php

namespace App\Domains\Subscription\Models;

use App\Domains\Subscription\Contracts\EffectiveAccess;
use App\Domains\Subscription\Enums\SubscriptionState;
use DateTimeInterface;

final class TenantEffectiveAccess implements EffectiveAccess
{
    public function __construct(
        private readonly SubscriptionState $state,
        private readonly string $planCode,
        private readonly array $entitlements = [],
        private readonly ?DateTimeInterface $expiresAt = null,
        private readonly ?DateTimeInterface $gracePeriodEndsAt = null,
        private readonly ?int $version = null,
    ) {}

    public function getSubscriptionState(): SubscriptionState
    {
        return $this->state;
    }

    public function isOperational(): bool
    {
        return $this->state->allowsOperationalWrites();
    }

    public function isReadOnly(): bool
    {
        return $this->state->isReadOnlyMode();
    }

    public function canExport(): bool
    {
        return $this->state->allowsDataExport();
    }

    public function hasEntitlement(string $featureKey): bool
    {
        foreach ($this->entitlements as $key => $val) {
            if (is_int($key) && $val === $featureKey) {
                return true;
            }
        }

        return ! empty($this->entitlements[$featureKey]);
    }

    /**
     * Authoritative plan tier helpers.
     */
    public static function normalizePlanTier(string $planCode): string
    {
        $normalized = strtolower(trim($planCode));

        if (str_contains($normalized, 'enterprise')) {
            return 'enterprise';
        }

        if (str_contains($normalized, 'pro') || str_contains($normalized, 'growth')) {
            return 'pro';
        }

        if (str_contains($normalized, 'starter') || str_contains($normalized, 'basic')) {
            return 'starter';
        }

        if ($normalized === 'trial' || $normalized === 'trial_expired') {
            return $normalized;
        }

        return $normalized;
    }

    public function isStarterPlan(): bool
    {
        return self::normalizePlanTier($this->planCode) === 'starter';
    }

    public function isProOrHigherPlan(): bool
    {
        return in_array(self::normalizePlanTier($this->planCode), ['pro', 'enterprise'], true);
    }

    /**
     * Normalize mixed list / associative entitlement payloads (ignoring quota keys like max_users/users)
     * and enforce plan-level Starter denials and Pro baseline entitlements consistently across all callers.
     */
    public function hasFeature(string $feature): bool
    {
        if ($this->planCode === 'none') {
            return false;
        }

        $tier = self::normalizePlanTier($this->planCode);

        if ($tier === 'starter' && in_array($feature, ['emr', 'clinic_billing', 'billing', 'queue', 'reports', 'data_export'], true)) {
            return false;
        }

        // Deny-by-default when no entitlements are granted (prevents empty-array bypass)
        if ($this->entitlements === []) {
            return false;
        }

        $stringListFeatures = [];
        $assocFeatures = [];
        $ignoredQuotaKeys = [
            'users', 'doctors', 'branches', 'patients',
            'users_limit', 'doctors_limit', 'dentists_limit', 'branches_limit', 'patients_limit',
        ];

        foreach ($this->entitlements as $key => $val) {
            if (is_int($key) && is_string($val) && $val !== '') {
                $stringListFeatures[] = $val;
            } elseif (
                is_string($key)
                && ! str_starts_with($key, 'max_')
                && ! str_ends_with($key, '_limit')
                && ! in_array($key, $ignoredQuotaKeys, true)
                && ! is_array($val)
            ) {
                $assocFeatures[$key] = (bool) $val;
            }
        }

        $featureAliases = match ($feature) {
            'clinic_billing', 'billing' => ['clinic_billing', 'billing'],
            'emr' => ['emr', 'clinical_workspace', 'dcc_enabled', 'odontogram_enabled'],
            'queue' => ['queue', 'emr', 'dcc_enabled', 'standard_operations'],
            'follow_up' => ['follow_up', 'appointments', 'patient_management', 'standard_operations'],
            'patients', 'patient_management' => ['patients', 'patient_management', 'standard_operations'],
            'appointments' => ['appointments', 'standard_operations'],
            'reports' => ['reports', 'analytics_enabled', 'standard_operations'],
            'data_export' => ['data_export', 'export_enabled'],
            default => [$feature],
        };

        // 1. Check explicit associative boolean overrides first (so explicit `false` is always respected)
        foreach ($featureAliases as $alias) {
            if (array_key_exists($alias, $assocFeatures)) {
                return $assocFeatures[$alias];
            }
        }

        // 2. Check string list feature presence across all canonical aliases
        foreach ($featureAliases as $alias) {
            if (in_array($alias, $stringListFeatures, true)) {
                return true;
            }
        }

        // 3. For Pro / Enterprise plans, standard clinical & operational modules are included by default
        // unless explicitly disabled in $assocFeatures above.
        if (in_array($tier, ['pro', 'enterprise'], true)) {
            $proBaselineFeatures = [
                'emr', 'clinic_billing', 'billing', 'queue',
                'appointments', 'patients', 'patient_management',
                'follow_up', 'reports', 'data_export', 'standard_operations',
            ];
            if (in_array($feature, $proBaselineFeatures, true)) {
                return true;
            }
        }

        if ($stringListFeatures !== []) {
            return false;
        }

        return false;
    }

    public function getEntitlements(): array
    {
        return $this->entitlements;
    }

    public function getPlanCode(): string
    {
        return $this->planCode;
    }

    public function getExpiresAt(): ?DateTimeInterface
    {
        return $this->expiresAt;
    }

    public function getGracePeriodEndsAt(): ?DateTimeInterface
    {
        return $this->gracePeriodEndsAt;
    }

    public function getVersion(): ?int
    {
        return $this->version;
    }
}
