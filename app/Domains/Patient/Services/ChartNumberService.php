<?php

namespace App\Domains\Patient\Services;

use App\Models\Tenant;
use App\Models\TenantChartSequence;
use App\Support\ClinicTimezone;
use App\Context\BranchContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class ChartNumberService
{
    /**
     * Default zero-padding length for the sequence number.
     */
    public const DEFAULT_PADDING = 5;

    /**
     * Generate the next collision-free, sequential, gap-tolerant chart number for a tenant.
     *
     * In accordance with Section 4 and Section 14 Item 19 (Option A: Global per-tenant sequence),
     * this method executes within a database transaction using SELECT ... FOR UPDATE.
     * Transaction rollback will also rollback the increment, guaranteeing numbers are not consumed.
     *
     * @param int $tenantId
     * @param int|null $year Optional year override (defaults to current calendar year)
     * @return string Formatted chart number, e.g., 'ALPHA-2026-00042' or '2026-00042'
     */
    public function generate(int $tenantId, ?int $year = null): string
    {
        if ($year !== null) {
            $regYear = $year;
        } else {
            $resolvedTz = ClinicTimezone::resolve(BranchContext::current()?->getBranch(), $tenantId);
            $regYear = CarbonImmutable::now($resolvedTz)->year;
        }

        return DB::transaction(function () use ($tenantId, $regYear) {
            // Lock the sequence row for the tenant
            $sequence = TenantChartSequence::where('tenant_id', $tenantId)
                ->lockForUpdate()
                ->first();

            if ($sequence === null) {
                // Verify tenant exists
                if (! DB::table('tenants')->where('id', $tenantId)->exists()) {
                    throw new \InvalidArgumentException("Cannot generate chart number: Tenant ID {$tenantId} does not exist.");
                }

                // Initialize sequence if it does not yet exist for the tenant
                try {
                    TenantChartSequence::firstOrCreate(
                        ['tenant_id' => $tenantId],
                        ['prefix' => '', 'next_value' => 1]
                    );
                } catch (\Illuminate\Database\UniqueConstraintViolationException) {
                    // Handled if a concurrent transaction created it simultaneously
                }

                // Re-lock the sequence row
                $sequence = TenantChartSequence::where('tenant_id', $tenantId)
                    ->lockForUpdate()
                    ->first();
            }

            $currentVal = (int) $sequence->next_value;

            // Atomically increment the sequence counter
            $sequence->next_value = $currentVal + 1;
            $sequence->save();

            // Format prefix with delimiter if present
            $rawPrefix = trim($sequence->prefix);
            $prefixPart = '';
            if ($rawPrefix !== '') {
                $prefixPart = rtrim($rawPrefix, '-').'-';
            }

            return sprintf('%s%d-%0'.self::DEFAULT_PADDING.'d', $prefixPart, $regYear, $currentVal);
        });
    }

    /**
     * Retrieve current prefix and next value without incrementing.
     */
    public function peek(int $tenantId): ?TenantChartSequence
    {
        return TenantChartSequence::where('tenant_id', $tenantId)->first();
    }
}
