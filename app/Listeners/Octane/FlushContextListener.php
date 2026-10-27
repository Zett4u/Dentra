<?php

namespace App\Listeners\Octane;

use App\Context\BranchContext;
use App\Context\TenantContext;

class FlushContextListener
{
    /**
     * Flush request-scoped static contexts to prevent cross-request state leakage under Octane.
     */
    public function handle(mixed $event = null): void
    {
        TenantContext::clear();
        BranchContext::clear();
    }
}
