<?php

namespace App\Jobs\Contracts;

interface TenantAwareJobInterface
{
    /**
     * Get the immutable tenant identifier for the queued job.
     */
    public function getTenantId(): int;
}
