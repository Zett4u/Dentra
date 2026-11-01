<?php

namespace App\Domains\Queue\Services;

use App\Models\QueueTicketCounter;

class QueueNumberService
{
    /**
     * Atomically allocates the next sequential queue number and formatted queue code
     * within the active database transaction using row-level locking.
     *
     * Format conventions matching Legacy V1:
     * - Doctor-assigned: DR{dentist_id}-{YYYYMMDD}-{NNN} (e.g. DR1-20261101-001)
     * - Unassigned walk-in: WI-{YYYYMMDD}-{NNN} (e.g. WI-20261101-001)
     *
     * @return array{queue_number: int, queue_code: string}
     */
    public function generateNextNumber(int $tenantId, int $branchId, ?int $dentistUserId, string $date): array
    {
        $prefix = $dentistUserId ? "DR{$dentistUserId}" : 'WI';

        $counter = QueueTicketCounter::where('tenant_id', $tenantId)
            ->where('branch_id', $branchId)
            ->where('prefix', $prefix)
            ->where('counter_date', $date)
            ->lockForUpdate()
            ->first();

        if (! $counter) {
            try {
                $counter = QueueTicketCounter::create([
                    'tenant_id' => $tenantId,
                    'branch_id' => $branchId,
                    'prefix' => $prefix,
                    'counter_date' => $date,
                    'last_number' => 1,
                ]);
                $sequence = 1;
            } catch (\Throwable $e) {
                // In case of concurrent insert on duplicate key, re-fetch and lock
                $counter = QueueTicketCounter::where('tenant_id', $tenantId)
                    ->where('branch_id', $branchId)
                    ->where('prefix', $prefix)
                    ->where('counter_date', $date)
                    ->lockForUpdate()
                    ->firstOrFail();

                $counter->increment('last_number');
                $sequence = (int) $counter->last_number;
            }
        } else {
            $counter->increment('last_number');
            $sequence = (int) $counter->last_number;
        }

        $formattedSequence = str_pad((string) $sequence, 3, '0', STR_PAD_LEFT);
        $compactDate = str_replace('-', '', $date);
        $queueCode = "{$prefix}-{$compactDate}-{$formattedSequence}";

        return [
            'queue_number' => $sequence,
            'queue_code' => $queueCode,
        ];
    }
}
