<?php

namespace App\Services\Support;

use App\Models\Tenant;
use App\Models\TenantSupportAccessGrant;
use App\Models\User;
use App\Services\Audit\SecurityAuditService;
use RuntimeException;

class SupportAccessService
{
    public function __construct(
        private readonly SecurityAuditService $auditService
    ) {}

    /**
     * Issue an explicit, time-bounded support access grant to a tenant for a platform support user.
     * Aligned with ISO 27001:2022 A.8.2 Privileged Access Rights & Gate 4 Section 13.
     */
    public function grantSupportAccess(
        int $tenantId,
        int $supportUserId,
        int $grantedByUserId,
        string $reason,
        int $durationMinutes = 60
    ): TenantSupportAccessGrant {
        $tenant = Tenant::findOrFail($tenantId);
        $supportUser = User::findOrFail($supportUserId);
        $granter = User::findOrFail($grantedByUserId);

        $now = now();
        $expiresAt = $now->copy()->addMinutes($durationMinutes);

        $grant = TenantSupportAccessGrant::create([
            'tenant_id' => $tenant->id,
            'support_user_id' => $supportUser->id,
            'granted_by_user_id' => $granter->id,
            'reason' => $reason,
            'status' => 'active',
            'granted_at' => $now,
            'expires_at' => $expiresAt,
        ]);

        $this->auditService->logSecurityEvent(
            actorType: 'support_admin',
            actorId: $grantedByUserId,
            action: 'support_access.granted',
            tenantId: $tenantId,
            resourceType: 'TenantSupportAccessGrant',
            resourceId: $grant->id,
            context: [
                'target_support_user_id' => $supportUserId,
                'duration_minutes' => $durationMinutes,
                'reason' => $reason,
                'expires_at' => $expiresAt->toIso8601String(),
            ]
        );

        return $grant;
    }

    /**
     * Revoke an active support grant immediately.
     */
    public function revokeSupportAccess(int $grantId, int $revokedByUserId): bool
    {
        $grant = TenantSupportAccessGrant::findOrFail($grantId);

        $grant->update([
            'status' => 'revoked',
            'revoked_at' => now(),
            'revoked_by_user_id' => $revokedByUserId,
        ]);

        $this->auditService->logSecurityEvent(
            actorType: 'support_admin',
            actorId: $revokedByUserId,
            action: 'support_access.revoked',
            tenantId: (int) $grant->tenant_id,
            resourceType: 'TenantSupportAccessGrant',
            resourceId: $grant->id,
            context: [
                'support_user_id' => $grant->support_user_id,
                'revoked_at' => now()->toIso8601String(),
            ]
        );

        return true;
    }

    /**
     * Check if a user currently has an explicit, active, non-expired, non-revoked support grant.
     */
    public function hasActiveSupportGrant(int $tenantId, int $userId): bool
    {
        return TenantSupportAccessGrant::where('tenant_id', $tenantId)
            ->where('support_user_id', $userId)
            ->where('status', 'active')
            ->whereNull('revoked_at')
            ->where('expires_at', '>', now())
            ->exists();
    }

    /**
     * Execute a support operation within explicit boundary checks and audit trail.
     * Fails closed if grant is missing or expired.
     *
     * @template T
     * @param callable(): T $callback
     * @return T
     */
    public function executeWithSupportAccess(int $tenantId, int $userId, string $actionDescription, callable $callback): mixed
    {
        if (! $this->hasActiveSupportGrant($tenantId, $userId)) {
            $this->auditService->logSecurityEvent(
                actorType: 'support_admin',
                actorId: $userId,
                action: 'support_access.denied',
                tenantId: $tenantId,
                context: ['attempted_action' => $actionDescription]
            );

            throw new RuntimeException("Unauthorized support access attempt for tenant {$tenantId} (fail-closed).");
        }

        $this->auditService->logSecurityEvent(
            actorType: 'support_admin',
            actorId: $userId,
            action: 'support_access.executed',
            tenantId: $tenantId,
            context: ['action' => $actionDescription]
        );

        return $callback();
    }
}
