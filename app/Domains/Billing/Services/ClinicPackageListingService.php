<?php

namespace App\Domains\Billing\Services;

use App\Models\ClinicPackage;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;

/**
 * Canonical, tenant-scoped clinic package listing (search / status / payment type / pagination).
 *
 * Shared by the legacy package JSON endpoint and the unified administrator-only
 * "Clinic Packages & Services" console so both read the SAME `clinic_packages` source.
 */
class ClinicPackageListingService
{
    /**
     * @return array{packages: LengthAwarePaginator, filters: array{search: string, status: string, payment_type: string}}
     */
    public function listing(Request $request, int $tenantId): array
    {
        $search = trim((string) $request->query('search', ''));
        $status = strtoupper(trim((string) $request->query('status', 'ALL')));
        $paymentType = trim((string) $request->query('payment_type', 'ALL'));
        $perPage = max(1, min(100, (int) $request->query('per_page', 15)));

        $query = ClinicPackage::where('tenant_id', $tenantId)
            ->with('creator')
            ->withCount('patientPackages');

        if ($search !== '') {
            $escapedSearch = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $search);
            $query->whereRaw("package_name LIKE ? ESCAPE '!'", ["%{$escapedSearch}%"]);
        }

        if (in_array($status, ['ACTIVE', 'ARCHIVED'], true)) {
            $query->where('status', $status);
        }

        if (in_array($paymentType, ['Installment', 'Full Payment'], true)) {
            $query->where('payment_type', $paymentType);
        }

        return [
            'packages' => $query->orderBy('package_name', 'asc')->paginate($perPage),
            'filters' => [
                'search' => $search,
                'status' => $status,
                'payment_type' => $paymentType,
            ],
        ];
    }
}
