<?php

namespace App\Jobs\Middleware;

use App\Context\TenantContext;
use App\Jobs\Contracts\TenantAwareJobInterface;
use App\Models\Tenant;
use Closure;
use RuntimeException;

class ReResolveTenantStateMiddleware
{
    /**
     * Process the queued job by re-resolving the authoritative tenant state from MySQL.
     * Prevents reliance on serialized authorization or stale state, and flushes TenantContext on completion.
     */
    public function handle(object $job, Closure $next): mixed
    {
        if ($job instanceof TenantAwareJobInterface) {
            $tenantId = $job->getTenantId();
            $tenant = Tenant::find($tenantId);

            if (! $tenant) {
                throw new RuntimeException("Worker failed closed: Tenant {$tenantId} does not exist.");
            }

            if ($tenant->isClosed()) {
                throw new RuntimeException("Worker failed closed: Tenant {$tenantId} is closed.");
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

            try {
                return $next($job);
            } finally {
                TenantContext::clear();
            }
        }

        return $next($job);
    }
}
