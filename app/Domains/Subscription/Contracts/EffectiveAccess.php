<?php

namespace App\Domains\Subscription\Contracts;

use App\Domains\Subscription\Enums\SubscriptionState;
use DateTimeInterface;

interface EffectiveAccess
{
    public function getSubscriptionState(): SubscriptionState;

    public function isOperational(): bool;

    public function isReadOnly(): bool;

    public function canExport(): bool;

    public function hasEntitlement(string $featureKey): bool;

    public function hasFeature(string $feature): bool;

    public function getEntitlements(): array;

    public function getPlanCode(): string;

    public function getExpiresAt(): ?DateTimeInterface;

    public function getGracePeriodEndsAt(): ?DateTimeInterface;

    public function getVersion(): ?int;
}
