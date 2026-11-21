<?php

namespace App\Domains\Export\Contracts;

use App\Models\DataExport;
use App\Models\User;

interface DataExportAuthorization
{
    /**
     * Determine if a user is authorized to initiate a clinic data export.
     */
    public function canRequestExport(User $user, int $tenantId, string $scope = 'business', ?int $branchId = null): bool;

    /**
     * Determine if a user is authorized to download a generated export archive.
     */
    public function canDownloadExport(User $user, DataExport $export): bool;
}
