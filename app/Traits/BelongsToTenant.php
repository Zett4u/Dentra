<?php

namespace App\Traits;

use App\Context\TenantContext;
use App\Models\Tenant;
use App\Scopes\TenantScope;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use RuntimeException;

trait BelongsToTenant
{
    public static function bootBelongsToTenant(): void
    {
        static::addGlobalScope(new TenantScope);

        static::creating(function ($model) {
            $currentContext = TenantContext::current();

            if ($currentContext !== null) {
                if (empty($model->tenant_id)) {
                    $model->tenant_id = $currentContext->getTenantId();
                } elseif ((int) $model->tenant_id !== (int) $currentContext->getTenantId()) {
                    throw new RuntimeException(
                        "Cross-tenant assignment detected: cannot assign tenant_id {$model->tenant_id} when active tenant context is {$currentContext->getTenantId()}."
                    );
                }
            } else {
                if (empty($model->tenant_id)) {
                    throw new RuntimeException('TenantContext is required to create tenant-scoped models. Operation denied (fail-closed).');
                }
            }
        });
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class, 'tenant_id');
    }
}
