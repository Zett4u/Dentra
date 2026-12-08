<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Domains\Notification\Services\DeliveryExecutionService;
use App\Models\NotificationDelivery;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class ProcessPushDeliveryJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 3;

    public int $timeout = 30;

    public function __construct(
        public readonly int $deliveryId,
        public readonly int $tenantId
    ) {
        $this->onConnection((string) config('notifications.queue_connection', config('queue.default', 'redis')));
        $this->onQueue((string) config('notifications.queue_name', 'notifications'));
        $this->afterCommit();
    }

    /**
     * Bounded retry delays slightly exceeding DeliveryExecutionService exponential lease backoff (60s, 120s).
     *
     * @return array<int, int>
     */
    public function backoff(): array
    {
        return [65, 130];
    }

    public function handle(DeliveryExecutionService $executionService): void
    {
        $claim = NotificationDelivery::claimForDispatch($this->deliveryId, $this->tenantId, 60);
        if (! $claim) {
            return;
        }

        $delivery = $claim['delivery'];
        $claimToken = $claim['claim_token'];

        $executionService->executeClaimedDelivery($delivery, $claimToken, (int) $delivery->attempt_count);

        $delivery->refresh();
        if ($delivery->isFailedRetryable() && $this->attempts() < $this->tries) {
            $delaySeconds = $delivery->lease_expires_at
                ? max(65, now()->diffInSeconds($delivery->lease_expires_at, false) + 5)
                : 65;
            $this->release($delaySeconds);
        }
    }
}
