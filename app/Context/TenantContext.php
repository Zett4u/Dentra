<?php

namespace App\Context;

use App\Models\Tenant;
use App\Models\TenantMembership;
use App\Models\User;
use RuntimeException;

final class TenantContext
{
    private static ?TenantContext $current = null;

    public function __construct(
        private readonly int $tenantId,
        private readonly string $tenantSlug,
        private readonly string $tenantName,
        private readonly string $status,
        private readonly int $userId,
        private readonly string $role,
        private readonly string $timezone = 'Asia/Manila',
        private readonly string $currency = 'PHP',
        private readonly ?Tenant $tenant = null,
    ) {}

    public static function set(self $context): void
    {
        self::$current = $context;
    }

    public static function current(): ?self
    {
        return self::$current;
    }

    public static function require(): self
    {
        if (self::$current === null) {
            throw new RuntimeException('TenantContext is required but has not been resolved. Operation denied (fail-closed).');
        }

        return self::$current;
    }

    public static function clear(): void
    {
        self::$current = null;
    }

    public static function fromMembership(Tenant $tenant, User $user, TenantMembership $membership): self
    {
        return new self(
            tenantId: (int) $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: $tenant->status,
            userId: (int) $user->id,
            role: $membership->role,
            timezone: $tenant->timezone ?? 'Asia/Manila',
            currency: $tenant->currency ?? 'PHP',
            tenant: $tenant,
        );
    }

    public function getTenantId(): int
    {
        return $this->tenantId;
    }

    public function getTenantSlug(): string
    {
        return $this->tenantSlug;
    }

    public function getTenantName(): string
    {
        return $this->tenantName;
    }

    public function getStatus(): string
    {
        return $this->status;
    }

    public function getUserId(): int
    {
        return $this->userId;
    }

    public function getRole(): string
    {
        return $this->role;
    }

    public function getTimezone(): string
    {
        return $this->timezone;
    }

    public function getCurrency(): string
    {
        return $this->currency;
    }

    public function getTenant(): ?Tenant
    {
        return $this->tenant;
    }

    public function isOrgOwner(): bool
    {
        return $this->role === 'org_owner';
    }

    public function isAdmin(): bool
    {
        return in_array($this->role, ['org_owner', 'admin'], true);
    }

    public function getOperationsMode(): string
    {
        return $this->tenant?->operations_mode ?? 'team_based';
    }
}
