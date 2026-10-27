<?php

namespace App\Observers;

use App\Models\Tenant;
use App\Models\TenantChartSequence;

class TenantObserver
{
    /**
     * Handle the Tenant "created" event.
     *
     * Pre-seeds the TenantChartSequence row synchronously upon Tenant creation.
     * This eliminates MySQL InnoDB index gap locks and deadlocks during concurrent
     * patient registrations by ensuring the sequence row exists before SELECT ... FOR UPDATE.
     */
    public function created(Tenant $tenant): void
    {
        TenantChartSequence::firstOrCreate(
            ['tenant_id' => $tenant->id],
            [
                'prefix' => '',
                'next_value' => 1,
            ]
        );
    }
}
