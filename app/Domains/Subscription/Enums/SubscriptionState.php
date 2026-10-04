<?php

namespace App\Domains\Subscription\Enums;

enum SubscriptionState: string
{
    case TRIAL = 'trial';
    case ACTIVE = 'active';
    case EXPIRING = 'expiring';
    case GRACE_PERIOD = 'grace_period';
    case EXPIRED = 'expired';
    case CANCELLED = 'cancelled';

    /**
     * Operational write access: Grace Period retains full operational access.
     */
    public function allowsOperationalWrites(): bool
    {
        return match ($this) {
            self::TRIAL, self::ACTIVE, self::EXPIRING, self::GRACE_PERIOD => true,
            self::EXPIRED, self::CANCELLED => false,
        };
    }

    /**
     * Expired state is strictly read-only mode.
     */
    public function isReadOnlyMode(): bool
    {
        return $this === self::EXPIRED;
    }

    /**
     * Data export is guaranteed even in expired state to prevent data hostage scenarios.
     */
    public function allowsDataExport(): bool
    {
        return match ($this) {
            self::TRIAL, self::ACTIVE, self::EXPIRING, self::GRACE_PERIOD, self::EXPIRED => true,
            self::CANCELLED => false,
        };
    }
}
