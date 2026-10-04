<?php

namespace App\Domains\Export\Contracts;

use App\Context\TenantContext;
use App\Models\DataExport;
use App\Models\User;

interface TenantDataExport
{
    /**
     * Request an asynchronous tenant-scoped data export.
     */
    public function requestExport(User $user, TenantContext $tenantContext): DataExport;

    /**
     * Execute data gathering and generate archive for a pending export.
     */
    public function processExport(DataExport $export): void;

    /**
     * Generate secure, temporary download URL for the export.
     */
    public function getDownloadUrl(DataExport $export): string;
}
