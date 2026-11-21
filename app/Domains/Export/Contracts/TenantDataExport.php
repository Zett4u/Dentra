<?php

namespace App\Domains\Export\Contracts;

use App\Context\TenantContext;
use App\Models\DataExport;
use App\Models\User;

interface TenantDataExport
{
    /**
     * Request an asynchronous tenant-scoped data export (business-wide or branch-scoped).
     */
    public function requestExport(User $user, TenantContext $tenantContext, string $scope = 'business', ?int $branchId = null): DataExport;

    /**
     * Execute data gathering and generate archive for a pending export.
     */
    public function processExport(DataExport $export): void;

    /**
     * Generate secure, temporary download URL for the export.
     */
    public function getDownloadUrl(DataExport $export): string;
}
