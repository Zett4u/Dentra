<?php

namespace App\Context;

use App\Models\Branch;
use App\Models\BranchMembership;
use App\Models\User;
use RuntimeException;

final class BranchContext
{
    private static ?BranchContext $current = null;

    public function __construct(
        private readonly int $branchId,
        private readonly int $tenantId,
        private readonly string $branchName,
        private readonly string $status,
        private readonly int $userId,
        private readonly string $role,
        private readonly bool $isOrgAdminBypass = false,
        private readonly ?Branch $branch = null,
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
            throw new RuntimeException('BranchContext is required but has not been resolved. Operation denied (fail-closed).');
        }

        return self::$current;
    }

    public static function clear(): void
    {
        self::$current = null;
    }

    public static function fromMembership(Branch $branch, User $user, BranchMembership $membership, bool $isOrgAdminBypass = false): self
    {
        return new self(
            branchId: (int) $branch->id,
            tenantId: (int) $branch->tenant_id,
            branchName: $branch->name,
            status: $branch->status,
            userId: (int) $user->id,
            role: $membership->role,
            isOrgAdminBypass: $isOrgAdminBypass,
            branch: $branch,
        );
    }

    public static function forOrgAdminBypass(Branch $branch, User $user, string $orgRole): self
    {
        return new self(
            branchId: (int) $branch->id,
            tenantId: (int) $branch->tenant_id,
            branchName: $branch->name,
            status: $branch->status,
            userId: (int) $user->id,
            role: $orgRole,
            isOrgAdminBypass: true,
            branch: $branch,
        );
    }

    public function getBranchId(): int
    {
        return $this->branchId;
    }

    public function getTenantId(): int
    {
        return $this->tenantId;
    }

    public function getBranchName(): string
    {
        return $this->branchName;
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

    public function isOrgAdminBypass(): bool
    {
        return $this->isOrgAdminBypass;
    }

    public function getBranch(): ?Branch
    {
        return $this->branch;
    }

    public function getOperationsMode(): ?string
    {
        return $this->branch?->operations_mode;
    }
}
