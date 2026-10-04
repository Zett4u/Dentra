<?php

namespace App\Domains\Export\Services;

use App\Context\TenantContext;
use App\Domains\Export\Contracts\DataExportAuthorization;
use App\Domains\Export\Contracts\TenantDataExport;
use App\Models\Branch;
use App\Models\DataExport;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

class TenantDataExportService implements TenantDataExport
{
    public function __construct(
        private readonly DataExportAuthorization $authorization
    ) {}

    public function requestExport(User $user, TenantContext $tenantContext): DataExport
    {
        $tenantId = $tenantContext->getTenantId();

        if (! $this->authorization->canRequestExport($user, $tenantId)) {
            throw new RuntimeException('Unauthorized data export request. Export denied (fail-closed).');
        }

        return DataExport::create([
            'tenant_id' => $tenantId,
            'requested_by_user_id' => $user->id,
            'status' => 'pending',
        ]);
    }

    public function processExport(DataExport $export): void
    {
        $export->update(['status' => 'processing']);

        try {
            $tenantId = (int) $export->tenant_id;
            $tenant = Tenant::findOrFail($tenantId);
            $branches = Branch::where('tenant_id', $tenantId)->get();

            // Export payload strictly scoped to this tenant
            $payload = [
                'export_version' => '1.0',
                'exported_at' => now()->toIso8601String(),
                'tenant' => [
                    'id' => $tenant->id,
                    'name' => $tenant->name,
                    'slug' => $tenant->slug,
                    'timezone' => $tenant->timezone,
                    'currency' => $tenant->currency,
                ],
                'branches' => $branches->map(fn ($b) => [
                    'id' => $b->id,
                    'name' => $b->name,
                    'slug' => $b->slug,
                    'status' => $b->status,
                ])->toArray(),
                // Future domain tables (patients, visits, appointments, invoices) will be appended here
                'metadata' => [
                    'total_branches' => $branches->count(),
                ],
            ];

            $jsonContent = json_encode($payload, JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR);
            $checksum = hash('sha256', $jsonContent);
            $fileName = "exports/tenant_{$tenantId}/export_{$export->id}_".time().'.json';

            Storage::disk('local')->put($fileName, $jsonContent);

            $export->update([
                'status' => 'completed',
                'archive_path' => $fileName,
                'checksum' => $checksum,
                'file_size_bytes' => strlen($jsonContent),
                'expires_at' => now()->addDays(7),
                'completed_at' => now(),
            ]);
        } catch (\Throwable $e) {
            $export->update([
                'status' => 'failed',
                'error_message' => $e->getMessage(),
            ]);
            throw $e;
        }
    }

    public function getDownloadUrl(DataExport $export): string
    {
        if (! $export->isCompleted() || $export->isExpired()) {
            throw new RuntimeException('Export archive is not ready or has expired.');
        }

        return route('api.exports.download', ['export' => $export->id]);
    }
}
