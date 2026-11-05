<?php

namespace App\Console\Commands;

use App\Models\DataExport;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

class PruneExpiredExportsCommand extends Command
{
    protected $signature = 'exports:prune-expired';

    protected $description = 'Prune expired clinic data export archives from disk for storage and confidentiality hygiene.';

    public function handle(): int
    {
        $this->info('Starting expired clinic exports cleanup...');

        $expiredExports = DataExport::withoutGlobalScopes()
            ->whereNotNull('archive_path')
            ->where(function ($query) {
                $query->where('expires_at', '<=', now())
                    ->orWhere(function ($q) {
                        $q->whereNull('expires_at')
                            ->where('created_at', '<=', now()->subDays(7));
                    });
            })
            ->get();

        $count = 0;
        foreach ($expiredExports as $export) {
            if ($export->archive_path && Storage::disk('local')->exists($export->archive_path)) {
                Storage::disk('local')->delete($export->archive_path);
                $this->line("Deleted archive: {$export->archive_path}");
            }

            $export->update([
                'archive_path' => null,
                'error_message' => 'Archive pruned after expiration.',
            ]);
            $count++;
        }

        $this->info("Completed. Pruned {$count} expired export archive(s).");

        return self::SUCCESS;
    }
}
