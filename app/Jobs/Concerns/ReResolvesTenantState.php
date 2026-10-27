<?php

namespace App\Jobs\Concerns;

use App\Context\TenantContext;
use App\Models\Tenant;
use RuntimeException;

trait ReResolvesTenantState
{
    /**
     * Immutable tenant ID carried by the job.
     */
    public readonly int $tenantId;

    /**
     * Re-resolve the tenant state server-side from MySQL before establishing TenantContext.
     * Never trusts serialized authorization state.
     *
     * @throws RuntimeException When tenant does not exist or is closed
     */
    public function resolveTenantContext(): TenantContext
    {
        $tenant = Tenant::find($this->tenantId);

        if (! $tenant) {
            throw new RuntimeException("Tenant {$this->tenantId} not found. Worker execution failed closed.");
        }

        if ($tenant->isClosed()) {
            throw new RuntimeException("Tenant {$this->tenantId} is closed. Worker execution failed closed.");
        }

        $context = new TenantContext(
            tenantId: (int) $tenant->id,
            tenantSlug: $tenant->slug,
            tenantName: $tenant->name,
            status: $tenant->status,
            userId: 0,
            role: 'system',
            timezone: $tenant->timezone ?? 'Asia/Manila',
            currency: $tenant->currency ?? 'PHP',
            tenant: $tenant,
        );

        TenantContext::set($context);

        return $context;
    }

    /**
     * Safely execute a worker callback within an isolated TenantContext,
     * ensuring fail-closed cleanup in the finally block.
     *
     * @template T
     * @param callable(TenantContext): T $callback
     * @return T
     */
    public function runInTenantContext(callable $callback): mixed
    {
        $ctx = $this->resolveTenantContext();

        try {
            return $callback($ctx);
        } finally {
            TenantContext::clear();
        }
    }

    public function getTenantId(): int
    {
        return $this->tenantId;
    }
}
