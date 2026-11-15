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
        if (array_is_list($this->entitlements)) {
            return in_array($featureKey, $this->entitlements, true);
        }

        return ! empty($this->entitlements[$featureKey]);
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
