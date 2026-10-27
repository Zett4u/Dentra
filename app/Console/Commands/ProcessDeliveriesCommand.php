<?php

namespace App\Console\Commands;

use App\Domains\Notification\Services\DeliveryExecutionService;
use Illuminate\Console\Command;

class ProcessDeliveriesCommand extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'clinic:process-deliveries
                            {--once : Run a single delivery batch and exit}
                            {--batch=100 : Number of deliveries to claim per batch}
                            {--lease=60 : Lease duration in seconds}
                            {--sleep=1 : Sleep duration in seconds between empty polls}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Claim pending and retryable notification deliveries and execute delivery via channel providers';

    public function handle(DeliveryExecutionService $executionService): int
    {
        $batch = (int) $this->option('batch');
        $lease = (int) $this->option('lease');
        $sleep = (int) $this->option('sleep');
        $once = (bool) $this->option('once');

        $this->info("Starting Notification Delivery Worker (batch: {$batch}, lease: {$lease}s)...");

        do {
            $processed = $executionService->processBatch($batch, $lease);

            if ($processed > 0) {
                $this->line("Processed {$processed} delivery record(s).");
            }

            if ($once) {
                break;
            }

            if ($processed === 0) {
                sleep($sleep);
            }
        } while (true);

        return self::SUCCESS;
    }
}
