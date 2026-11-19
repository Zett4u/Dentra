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
     * Normalize mixed list / associative entitlement payloads (ignoring quota keys like max_users/users)
     * and enforce plan-level Starter denials consistently across all callers.
     */
    public function hasFeature(string $feature): bool
    {
        if (strtolower($this->planCode) === 'clinic-starter' && in_array($feature, ['emr', 'clinic_billing', 'billing', 'queue'], true)) {
            return false;
        }

        if ($this->entitlements === []) {
            return true;
        }

        $stringListFeatures = [];
        $assocFeatures = [];
        $ignoredQuotaKeys = ['users', 'doctors', 'branches', 'patients'];

        foreach ($this->entitlements as $key => $val) {
            if (is_int($key) && is_string($val) && $val !== '') {
                $stringListFeatures[] = $val;
            } elseif (
                is_string($key)
                && ! str_starts_with($key, 'max_')
                && ! in_array($key, $ignoredQuotaKeys, true)
                && ! is_array($val)
            ) {
                $assocFeatures[$key] = (bool) $val;
            }
        }

        if (in_array($feature, $stringListFeatures, true)) {
            return true;
        }

        if (array_key_exists($feature, $assocFeatures)) {
            return $assocFeatures[$feature];
        }

        if ($stringListFeatures !== []) {
            return false;
        }

        // Cross-check billing/clinic_billing alias in associative payloads
        if ($feature === 'clinic_billing' && array_key_exists('billing', $assocFeatures)) {
            return $assocFeatures['billing'];
        }

        if ($feature === 'billing' && array_key_exists('clinic_billing', $assocFeatures)) {
            return $assocFeatures['clinic_billing'];
        }

        return true;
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
