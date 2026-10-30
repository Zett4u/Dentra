<?php

namespace App\Console\Commands;

use App\Domains\Appointment\Services\CalendarChangePublisher;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class PruneCalendarChangesCommand extends Command
{
    protected $signature = 'calendar:prune-changes';

    protected $description = 'Prune expired calendar SSE outbox rows and idempotency keys (bounded retention).';

    public function handle(CalendarChangePublisher $publisher): int
    {
        $hours = (int) config('calendar_sse.retention_hours', 24);
        $maxBefore = (int) DB::table('calendar_change_events')
            ->where('created_at', '<', now()->subHours($hours))->max('id');

        $deleted = $publisher->prune($hours);

        if ($maxBefore > 0) {
            // Cursors older than this high-water mark can no longer be replayed -> forced resync.
            Cache::forever('calendar_sse.pruned_through', $maxBefore);
        }

        $this->info("Pruned {$deleted} calendar change rows (retention {$hours}h).");

        return self::SUCCESS;
    }
}

