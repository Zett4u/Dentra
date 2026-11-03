<?php

namespace App\Domains\Subscription\Enums;

enum SubscriptionState: string
{
    case TRIAL = 'trial';
    case ACTIVE = 'active';
    case EXPIRING = 'expiring';
    case GRACE_PERIOD = 'grace_period';
    case EXPIRED = 'expired';
    case SUSPENDED = 'suspended';
    case CANCELLED = 'cancelled';

    /**
     * Operational write access: Grace Period retains full operational access.
     */
    public function allowsOperationalWrites(): bool
    {
        return match ($this) {
            self::TRIAL, self::ACTIVE, self::EXPIRING, self::GRACE_PERIOD => true,
            self::EXPIRED, self::SUSPENDED, self::CANCELLED => false,
        };
    }

    /**
     * Expired and Suspended states provide read-only clinical access.
     */
    public function isReadOnlyMode(): bool
    {
        return match ($this) {
            self::EXPIRED, self::SUSPENDED => true,
            default => false,
        };
    }

    /**
     * Data export is guaranteed in Expired and Suspended states to prevent data hostage scenarios.
     * Cancelled state terminates service and blocks self-service export.
     */
    public function allowsDataExport(): bool
    {
        return match ($this) {
            self::TRIAL, self::ACTIVE, self::EXPIRING, self::GRACE_PERIOD, self::EXPIRED, self::SUSPENDED => true,
            self::CANCELLED => false,
        };
    }

    /**
     * Check if subscription is administratively suspended.
     */
    public function isSuspended(): bool
    {
        return $this === self::SUSPENDED;
    }
}
