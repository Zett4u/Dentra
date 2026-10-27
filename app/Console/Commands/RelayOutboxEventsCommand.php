<?php

namespace App\Console\Commands;

use App\Domains\Realtime\Services\OutboxRelayService;
use Illuminate\Console\Command;

class RelayOutboxEventsCommand extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'realtime:relay-outbox 
                            {--once : Run a single relay batch and exit}
                            {--batch=100 : Number of events to claim per batch}
                            {--lease=60 : Lease duration in seconds}
                            {--sleep=1 : Sleep duration in seconds between empty polls}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Relay unpublished sse_events from MySQL transactional outbox to Redis Streams';

    public function handle(OutboxRelayService $relayService): int
    {
        $batch = (int) $this->option('batch');
        $lease = (int) $this->option('lease');
        $sleep = (int) $this->option('sleep');
        $once = (bool) $this->option('once');

        $this->info("Starting SSE Outbox Relay Worker (batch: {$batch}, lease: {$lease}s)...");

        do {
            $relayed = $relayService->relayBatch($batch, $lease);

            if ($relayed > 0) {
                $this->line("Relayed {$relayed} event(s) to Redis stream.");
            }

            if ($once) {
                break;
            }

            if ($relayed === 0) {
                sleep($sleep);
            }
        } while (true);

        return self::SUCCESS;
    }
}
