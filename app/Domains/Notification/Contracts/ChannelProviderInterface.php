<?php

namespace App\Domains\Notification\Contracts;

use App\Domains\Notification\DTOs\ProviderResult;
use App\Models\NotificationDelivery;

interface ChannelProviderInterface
{
    /**
     * Send a notification delivery to the underlying external channel provider.
     * Passes delivery's stable idempotency_key where supported.
     * Returns a ProviderResult representing success, retryable failure, or terminal failure.
     */
    public function send(NotificationDelivery $delivery): ProviderResult;
}
