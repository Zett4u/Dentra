<?php

namespace App\Domains\Billing\Services;

use App\Models\Tenant;
use App\Support\ClinicTimezone;
use App\Context\BranchContext;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class TenantSequenceService
{
    /**
     * Atomically generate a contiguous sequential invoice or payment number for the tenant.
     * Format: {PREFIX}-{YYYYMMDD}-{0001}
     * BIR / Auditing Requirement: Non-colliding, tenant-scoped, deterministic sequencing.
     */
    public function nextNumber(int $tenantId, string $type = 'invoice', ?string $timezone = null): string
    {
        $prefix = match ($type) {
            'invoice' => 'INV',
            'payment' => 'PAY',
            default => strtoupper(substr($type, 0, 3)),
        };

        $resolvedTz = ($timezone && ClinicTimezone::isValid($timezone))
            ? $timezone
            : ClinicTimezone::resolve(BranchContext::current()?->getBranch(), $tenantId);
        $dateKey = CarbonImmutable::now($resolvedTz)->format('Ymd');

        return DB::transaction(function () use ($tenantId, $type, $dateKey, $prefix) {
            // Atomically seed the daily counter row before locking to eliminate first-of-day PK races.
            DB::table('tenant_invoice_sequences')->insertOrIgnore([
                'tenant_id' => $tenantId,
                'sequence_type' => $type,
                'date_key' => $dateKey,
                'next_value' => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $row = DB::table('tenant_invoice_sequences')
                ->where('tenant_id', $tenantId)
                ->where('sequence_type', $type)
                ->where('date_key', $dateKey)
                ->lockForUpdate()
                ->first();

            if (! $row) {
                throw new \RuntimeException("Unable to lock tenant_invoice_sequences row for tenant {$tenantId} ({$type}/{$dateKey}).");
            }

            $seqVal = (int) $row->next_value;

            DB::table('tenant_invoice_sequences')
                ->where('tenant_id', $tenantId)
                ->where('sequence_type', $type)
                ->where('date_key', $dateKey)
                ->update([
                    'next_value' => $seqVal + 1,
                    'updated_at' => now(),
                ]);

            $padded = str_pad((string) $seqVal, 4, '0', STR_PAD_LEFT);

            return "{$prefix}-{$dateKey}-{$padded}";
        });
    }

    public function generateNextInvoiceNumber(int $tenantId): string
    {
        return $this->nextNumber($tenantId, 'invoice');
    }

    public function generateNextPaymentNumber(int $tenantId): string
    {
        return $this->nextNumber($tenantId, 'payment');
    }
}

